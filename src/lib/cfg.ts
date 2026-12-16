// Client for heimdall-helm's machine interface (`cfg`).
// The transport only moves text; this turns it into request/response calls,
// one request in flight at a time (the board's CLI is single-threaded anyway).
import type {
  ActionReply,
  BoardInfo,
  CfgMessage,
  LiveField,
  Param,
  ParamValue,
  SaveReply,
  SetReply,
  StreamReply,
  Transport,
} from './types.ts';

// 2: `cfg set` no longer saves; `cfg save` / `cfg revert`, and `unsaved` in
// the replies (helm#149). A protocol 1 board saves on every set; this
// client would never save there, nor offer to, so it refuses those.
export const SUPPORTED_PROTO = 2;

// `cfg save` erases and writes flash before it replies (about a second on
// matek_h743), so it gets a generous limit, as does calibrate (~2-3 s).
const TIMEOUT_MS = { info: 2000, params: 5000, set: 2000, save: 5000, short: 2000, action: 6000 };

// Line types the board pushes unasked while a stream runs (helm#71). They
// never answer a request, so they bypass the request/response pairing.
export const STREAM_TYPES: ReadonlySet<string> = new Set(['rc', 'out', 'telem']);

export type CfgErrorCode = 'timeout' | 'closed' | 'unknown_command' | 'bad_reply' | 'proto' | 'stream_rejected';

export class CfgError extends Error {
  readonly code: CfgErrorCode;
  constructor(code: CfgErrorCode, message?: string) {
    super(message ?? code);
    this.code = code;
  }
}

// Splits decoded text into lines. Chunks can end mid-line (USB packets are
// 64 bytes), so the tail is kept until its newline arrives.
export class LineSplitter {
  #buf = '';
  push(text: string): string[] {
    this.#buf += text;
    const parts = this.#buf.split(/\r?\n/);
    this.#buf = parts.pop() ?? '';
    return parts;
  }
}

// The shell echoes typed input, so only lines carrying a JSON object count.
// Searching for `{"t"` also tolerates anything printed in front of it.
export function parseLine(line: string): CfgMessage | null {
  const i = line.indexOf('{"t"');
  if (i < 0) return null;
  try {
    const msg: unknown = JSON.parse(line.slice(i));
    return msg && typeof msg === 'object' && typeof (msg as CfgMessage).t === 'string' ? (msg as CfgMessage) : null;
  } catch {
    return null;
  }
}

// Wire encoding for `cfg set`: ports are a letter or "none", everything else
// an integer (negative only where the param's min is, helm#75).
export function encodeValue(param: Pick<Param, 'kind'>, value: ParamValue | boolean): string {
  if (param.kind === 'port') return String(value);
  if (param.kind === 'bool') return value && value !== '0' ? '1' : '0';
  return String(Math.trunc(Number(value)));
}

type Collector<T> = (msg: CfgMessage) => { done: T } | undefined;

interface Waiter {
  feed(msg: CfgMessage): void;
  fail(err: Error): void;
}

export class CfgClient {
  #transport: Transport;
  #waiter: Waiter | null = null;
  #queue: Promise<unknown> = Promise.resolve();
  // Receives stream lines (`rc`, `out`, `telem`) as they arrive.
  onStream: ((msg: CfgMessage) => void) | null = null;

  constructor(transport: Transport) {
    this.#transport = transport;
    transport.onLine = (line) => this.#onLine(line);
  }

  info(): Promise<BoardInfo> {
    return this.#request('cfg info', TIMEOUT_MS.info, (msg) =>
      msg.t === 'info' ? { done: msg as unknown as BoardInfo } : undefined,
    );
  }

  // The param list in firmware table order.
  params(): Promise<Param[]> {
    const list: Param[] = [];
    return this.#request('cfg params', TIMEOUT_MS.params, (msg) => {
      if (msg.t === 'param') {
        list.push(msg as unknown as Param);
        return undefined;
      }
      if (msg.t === 'end') {
        if (msg.n !== list.length) throw new CfgError('bad_reply', `expected ${String(msg.n)} params, got ${list.length}`);
        return { done: list };
      }
      return undefined;
    });
  }

  // The board's reply; a rejection is a normal reply, not an exception.
  set(param: Pick<Param, 'name' | 'kind'>, value: ParamValue): Promise<SetReply> {
    const name = param.name;
    return this.#request(`cfg set ${name} ${encodeValue(param, value)}`, TIMEOUT_MS.set, (msg) =>
      msg.t === 'set' && msg.name === name ? { done: msg as unknown as SetReply } : undefined,
    );
  }

  // Writes every pending change to flash, whoever made it (helm#149).
  // `flash_write` and `busy` are replies, not exceptions.
  save(): Promise<SaveReply> {
    return this.#saveCommand('save');
  }

  // Drops every pending change: the board's values go back to the saved ones.
  revert(): Promise<SaveReply> {
    return this.#saveCommand('revert');
  }

  #saveCommand(verb: 'save' | 'revert'): Promise<SaveReply> {
    return this.#request(`cfg ${verb}`, TIMEOUT_MS.save, (msg) =>
      msg.t === verb ? { done: msg as unknown as SaveReply } : undefined,
    );
  }

  // ---- live data (helm#71) ----

  // Machine mode for this session: no echo, no prompt, so stream lines never
  // split a reply. Replies {"t":"mode","status":"ok"}.
  mode(): Promise<void> {
    return this.#request('cfg mode', TIMEOUT_MS.short, (msg) => (msg.t === 'mode' ? { done: undefined } : undefined));
  }

  // The catalogue of streamable values, in firmware order.
  fields(): Promise<LiveField[]> {
    const list: LiveField[] = [];
    let n = 0;
    return this.#request('cfg fields', TIMEOUT_MS.params, (msg) => {
      if (msg.t === 'field') {
        n++;
        if (typeof msg.name === 'string' && typeof msg.group === 'string') list.push(msg as unknown as LiveField);
        return undefined;
      }
      if (msg.t === 'end') {
        if (msg.n !== n) throw new CfgError('bad_reply', `expected ${String(msg.n)} fields, got ${n}`);
        return { done: list };
      }
      return undefined;
    });
  }

  // Sets `groups` to `hz` (0 stops them); other groups keep their rate.
  stream(groups: string[], hz: number): Promise<StreamReply> {
    return this.#streamCommand(`cfg stream ${groups.join(',')} ${Math.round(hz)}`);
  }

  streamOff(): Promise<StreamReply> {
    return this.#streamCommand('cfg stream off');
  }

  // Keepalive: without a cfg command for ~2 s the board stops streaming.
  ping(): Promise<void> {
    return this.#request('cfg ping', TIMEOUT_MS.short, (msg) => (msg.t === 'pong' ? { done: undefined } : undefined));
  }

  #streamCommand(command: string): Promise<StreamReply> {
    return this.#request(command, TIMEOUT_MS.short, (msg) =>
      msg.t === 'stream' ? { done: msg as unknown as StreamReply } : undefined,
    );
  }

  // An action the board lists in `cfg info`'s `actions`, as `<target>.<action>`
  // (helm#135): `imu.calibrate` sends `cfg imu calibrate`. A refusal is a
  // normal reply, not an exception.
  action(id: string): Promise<ActionReply> {
    const [target, verb] = id.split('.');
    return this.#request(`cfg ${target} ${verb}`, TIMEOUT_MS.action, (msg) =>
      msg.t === verb && msg.target === target ? { done: msg as unknown as ActionReply } : undefined,
    );
  }

  // Fire and forget: the board resets ~100 ms later and never replies in JSON.
  // While anything is unsaved it refuses, in plain text (helm#149): save first.
  reboot(): Promise<void> {
    return this.#enqueue(() => this.#transport.write('reboot\n'));
  }

  // Fails the pending request, e.g. when the port went away.
  abort(code: CfgErrorCode = 'closed'): void {
    this.#waiter?.fail(new CfgError(code));
  }

  #enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn, fn);
    this.#queue = run.catch(() => {});
    return run;
  }

  #request<T>(command: string, timeoutMs: number, collect: Collector<T>): Promise<T> {
    return this.#enqueue(
      () =>
        new Promise<T>((resolve, reject) => {
          const finish = (err: Error | null, value?: T) => {
            clearTimeout(timer);
            this.#waiter = null;
            if (err) reject(err);
            else resolve(value as T);
          };
          const timer = setTimeout(() => finish(new CfgError('timeout', `no reply to "${command}"`)), timeoutMs);
          this.#waiter = {
            feed: (msg) => {
              if (msg.t === 'error') {
                finish(new CfgError(msg.code === 'unknown_command' ? 'unknown_command' : 'bad_reply'));
                return;
              }
              try {
                const r = collect(msg);
                if (r) finish(null, r.done);
              } catch (e) {
                finish(e as Error);
              }
            },
            fail: (err) => finish(err),
          };
          this.#transport.write(command + '\n').catch((e: Error) => finish(new CfgError('closed', e.message)));
        }),
    );
  }

  #onLine(line: string): void {
    const msg = parseLine(line);
    if (!msg) return;
    if (STREAM_TYPES.has(msg.t)) this.onStream?.(msg);
    else this.#waiter?.feed(msg);
  }
}
