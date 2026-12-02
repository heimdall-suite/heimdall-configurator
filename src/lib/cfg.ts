// Client for heimdall-helm's machine interface (`cfg`).
// The transport only moves text; this turns it into request/response calls,
// one request in flight at a time (the board's CLI is single-threaded anyway).
import type { BoardInfo, CfgMessage, Param, ParamValue, SetReply, Transport } from './types.ts';

export const SUPPORTED_PROTO = 1;

// A `cfg set` erases a flash page before it replies (a few hundred ms on
// matek_h743), so writes get a generous limit.
const TIMEOUT_MS = { info: 2000, params: 5000, set: 5000 };

export type CfgErrorCode = 'timeout' | 'closed' | 'unknown_command' | 'bad_reply' | 'proto';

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
// a non-negative integer.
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

  // Fire and forget: the board resets ~100 ms later and never replies in JSON.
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
    if (msg && this.#waiter) this.#waiter.feed(msg);
  }
}
