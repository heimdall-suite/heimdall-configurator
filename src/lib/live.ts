// Live data from the board (helm#71): a session that subscribes, keeps the
// stream alive and unsubscribes, plus the pure helpers the Live page renders
// with. As with params, the board describes its values (`cfg fields`) and
// this only lays them out: no field names are known here.
import { CfgError, type CfgClient } from './cfg.ts';
import type { CfgMessage, LiveField, OutFrame, RcFrame, TelemValues } from './types.ts';
import type { Translator } from './i18n.ts';

// Hz per group. rc/out at the firmware's most (25, CFG_STREAM_MAX_HZ) for
// "move a stick, see it"; telemetry changes slowly, and 5 Hz of a full line
// still fits afroflight32's 115200 baud next to them (20 Hz would not).
export const RATES: Record<string, number> = { rc: 25, out: 25, telem: 5 };

// The board stops ~2 s after the last cfg command; ping well inside that.
export const PING_MS = 1000;

// A group with nothing newer than this is shown as waiting.
export const STALE_MS = 1500;

export interface LiveData {
  rc: RcFrame | null;
  out: OutFrame | null;
  telem: TelemValues | null;
  at: Partial<Record<'rc' | 'out' | 'telem', number>>; // when each last arrived
}

export const EMPTY_LIVE: LiveData = { rc: null, out: null, telem: null, at: {} };

const isNums = (x: unknown): x is number[] => Array.isArray(x) && x.every((v) => typeof v === 'number');

// Folds one stream line into the data. Malformed lines are dropped, never
// half-applied, so a garbled line costs one frame and nothing else.
export function applyStream(data: LiveData, msg: CfgMessage, now: number): LiveData {
  if (msg.t === 'rc') {
    if (!isNums(msg.ch)) return data;
    const num = (v: unknown) => (typeof v === 'number' ? v : 0);
    const rc: RcFrame = { t: 'rc', ch: msg.ch, fs: num(msg.fs), lost: num(msg.lost), age: num(msg.age) };
    return { ...data, rc, at: { ...data.at, rc: now } };
  }
  if (msg.t === 'out') {
    if (!isNums(msg.us)) return data;
    return { ...data, out: { t: 'out', us: msg.us }, at: { ...data.at, out: now } };
  }
  if (msg.t === 'telem') {
    const telem: TelemValues = {};
    for (const [k, v] of Object.entries(msg)) {
      if (k !== 't' && (typeof v === 'number' || v === null)) telem[k] = v;
    }
    return { ...data, telem, at: { ...data.at, telem: now } };
  }
  return data;
}

export function isStale(data: LiveData, group: keyof LiveData['at'], now: number): boolean {
  const at = data.at[group];
  return at === undefined || now - at > STALE_MS;
}

// The board's uptime (`sys.up`, s) while telem is fresh, for rxState: a
// frozen one beside a growing rc age would turn a lost link into none.
export function uptime(data: LiveData, now: number): number | null {
  const up = data.telem?.['sys.up'];
  return typeof up === 'number' && !isStale(data, 'telem', now) ? up : null;
}

export interface FieldGroup {
  id: string;
  fields: LiveField[];
}

// Groups in the order the board lists them, fields in catalogue order.
export function groupFields(fields: LiveField[]): FieldGroup[] {
  const groups = new Map<string, LiveField[]>();
  for (const f of fields) {
    const list = groups.get(f.group) ?? [];
    list.push(f);
    groups.set(f.group, list);
  }
  return [...groups].map(([id, list]) => ({ id, fields: list }));
}

// ---- receiver and outputs ----

// SBUS/CRSF ticks: 172 = -100 %, 992 = 0, 1811 = +100 %, as a transmitter shows them.
export const RC_MIN = 172;
export const RC_MID = 992;
export const RC_MAX = 1811;

export function rcPercent(raw: number): number {
  return Math.round(((raw - RC_MID) / (RC_MAX - RC_MID)) * 100);
}

export type RxState = 'ok' | 'failsafe' | 'no_frames' | 'none';

// Same reading as `diag rx`: a receiver in failsafe still sends frames (age
// stays low) with its failsafe bit set; a dead link sends nothing.
// `age` counts from boot until the first frame, so with the uptime (`sys.up`,
// whole seconds) a link that never came up reads as no receiver at all. A
// receiver lost within those first seconds reads the same.
export const NO_FRAMES_MS = 500;
const NEVER_SLACK_S = 2; // sys.up is whole seconds, and rc and telem arrive apart
export function rxState(rc: RcFrame, upS?: number | null): RxState {
  if (rc.age > NO_FRAMES_MS) {
    return upS != null && rc.age / 1000 >= upS - NEVER_SLACK_S ? 'none' : 'no_frames';
  }
  return rc.fs ? 'failsafe' : 'ok';
}

// ---- formatting a catalogue value ----

const DASH = '–';

// yymmdd / hhmmss as plain numbers (helm telemetry.h); null if not a real date.
function splitSix(n: number): [number, number, number] | null {
  if (!Number.isInteger(n) || n < 0 || n > 999999) return null;
  return [Math.floor(n / 10000), Math.floor(n / 100) % 100, n % 100];
}

export function formatField(i18n: Translator, f: LiveField, value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const kind = f.kind ?? 'number';
  if (kind === 'enum') {
    const label = f.choices?.find(([v]) => v === value)?.[1] ?? String(value);
    return i18n.t(`live.choice.${f.name}.${value}`, {}, label);
  }
  if (kind === 'date') {
    const p = splitSix(value);
    if (!p) return DASH;
    const d = new Date(Date.UTC(2000 + p[0], p[1] - 1, p[2]));
    if (d.getUTCMonth() !== p[1] - 1) return DASH;
    return new Intl.DateTimeFormat(i18n.locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(d);
  }
  if (kind === 'time') {
    const p = splitSix(value);
    if (!p || p[0] > 23 || p[1] > 59 || p[2] > 60) return DASH;
    const d = new Date(Date.UTC(2000, 0, 1, p[0], p[1], Math.min(p[2], 59)));
    const time = new Intl.DateTimeFormat(i18n.locale, { timeStyle: 'medium', timeZone: 'UTC', hourCycle: 'h23' }).format(d);
    return i18n.t('live.utc', { time });
  }
  const dp = Math.max(0, Math.min(10, f.dp ?? 0));
  return new Intl.NumberFormat(i18n.locale, { minimumFractionDigits: dp, maximumFractionDigits: dp, useGrouping: false }).format(
    value,
  );
}

// ---- the session ----

type Client = Pick<CfgClient, 'mode' | 'fields' | 'stream' | 'streamOff' | 'ping' | 'onStream'>;

export interface SessionOptions {
  groups: string[]; // what to stream, from what `cfg info` offers
  rates?: Record<string, number>; // Hz per group where a page needs other than RATES
  onChange: (data: LiveData) => void;
  onFields?: (fields: LiveField[]) => void;
  now?: () => number;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (id: unknown) => void;
}

// One subscription, from start() to stop(). The board stops by itself ~2 s
// after the pings end, so a crashed tab can't leave it streaming.
export class LiveSession {
  #client: Client;
  #opt: Required<SessionOptions>;
  #data: LiveData = EMPTY_LIVE;
  #timer: unknown = null;
  #stopped = false;
  #pinging = false;
  #handler: ((msg: CfgMessage) => void) | null = null;

  constructor(client: Client, opt: SessionOptions) {
    this.#client = client;
    this.#opt = {
      onFields: () => {},
      now: () => performance.now(),
      setInterval: (fn, ms) => setInterval(fn, ms),
      clearInterval: (id) => clearInterval(id as ReturnType<typeof setInterval>),
      rates: {},
      ...opt,
    };
  }

  get data(): LiveData {
    return this.#data;
  }

  async start(): Promise<void> {
    const c = this.#client;
    const offered = this.#opt.groups.filter((g) => g in RATES);
    await c.mode();
    if (this.#stopped) return;
    if (offered.includes('telem')) {
      const fields = await c.fields();
      if (this.#stopped) return;
      this.#opt.onFields(fields);
    }
    this.#handler = (msg) => {
      if (this.#stopped) return;
      this.#data = applyStream(this.#data, msg, this.#opt.now());
      this.#opt.onChange(this.#data);
    };
    c.onStream = this.#handler;
    // One ping at a time: while the board doesn't answer, a ping waits up to
    // 2 s for its reply, and queuing one a second behind it would pile up.
    this.#timer = this.#opt.setInterval(() => {
      if (this.#pinging) return;
      this.#pinging = true;
      void c
        .ping()
        .catch(() => {})
        .finally(() => (this.#pinging = false));
    }, PING_MS);
    // One command per rate: rc,out together, telem on its own.
    const byRate = new Map<number, string[]>();
    for (const g of offered) {
      const hz = this.#opt.rates[g] ?? RATES[g];
      byRate.set(hz, [...(byRate.get(hz) ?? []), g]);
    }
    for (const [hz, groups] of byRate) {
      if (this.#stopped) return;
      const reply = await c.stream(groups, hz);
      // Otherwise the page would just wait for data that never comes.
      if (reply.status !== 'ok') {
        throw new CfgError('stream_rejected', `${reply.code ?? reply.status} ${reply.group ?? ''}`);
      }
    }
  }

  // Safe to call at any point, also while start() is still running.
  async stop(): Promise<void> {
    if (this.#stopped) return;
    this.#stopped = true;
    if (this.#timer !== null) this.#opt.clearInterval(this.#timer);
    this.#timer = null;
    if (this.#client.onStream === this.#handler) this.#client.onStream = null;
    try {
      await this.#client.streamOff();
    } catch {
      /* gone or rebooting: it stops by itself without pings */
    }
  }
}
