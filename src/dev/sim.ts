// A simulated helm board, for tests and for `npm run dev` without hardware.
// Answers `cfg` like the firmware: validates `cfg set` like heimdall-helm
// lib/params, echoes input like the shell (until `cfg mode`), and delivers
// output in 64-byte chunks like USB packets. Set then save (helm#149):
// `cfg set` and calibrate change RAM only, `cfg save` keeps them, `cfg
// revert` drops them, and `reboot` is refused while anything is unsaved.
//
// Live data follows the helm#71 proposal (rc/out/telem groups, `cfg fields`,
// keepalive). The firmware isn't written yet: `SIM_FIELDS` and the stream
// line shapes are the spec, not a capture. Match them to helm's
// .docs/cli.md once it lands.
import { LineSplitter } from '../lib/cfg.ts';
import { srcName } from '../lib/model.ts';
import type { BoardInfo, Connectable, LiveField, Param, ParamValue, SaveReply, SetReply, StreamReply } from '../lib/types.ts';

export const SIM_FIELDS: LiveField[] = [
  { t: 'field', name: 'batt.v', group: 'battery', unit: 'V', dp: 2 },
  { t: 'field', name: 'batt.a', group: 'battery', unit: 'A', dp: 1 },
  { t: 'field', name: 'gps.lat', group: 'gps', unit: 'deg', dp: 6 },
  { t: 'field', name: 'gps.lon', group: 'gps', unit: 'deg', dp: 6 },
  { t: 'field', name: 'gps.alt', group: 'gps', unit: 'm', dp: 1 },
  { t: 'field', name: 'gps.spd', group: 'gps', unit: 'm/s', dp: 1 },
  { t: 'field', name: 'gps.sats', group: 'gps' },
  { t: 'field', name: 'gps.date', group: 'gps', kind: 'date' },
  { t: 'field', name: 'gps.time', group: 'gps', kind: 'time' },
  { t: 'field', name: 'baro.p', group: 'baro', unit: 'Pa' },
  { t: 'field', name: 'temp.cpu', group: 'temp', unit: 'degC', dp: 1 },
  { t: 'field', name: 'temp.imu', group: 'temp', unit: 'degC', dp: 1 },
  { t: 'field', name: 'temp.baro', group: 'temp', unit: 'degC', dp: 1 },
  {
    t: 'field',
    name: 'pitch.mode',
    group: 'pitch',
    kind: 'enum',
    choices: [
      [0, 'OFF'],
      [1, 'LIMIT'],
      [2, 'ACTIVE'],
    ],
  },
  // helm#49: null until the estimate has settled.
  { t: 'field', name: 'att.pitch', group: 'attitude', unit: 'deg', dp: 1 },
  { t: 'field', name: 'att.roll', group: 'attitude', unit: 'deg', dp: 1 },
  { t: 'field', name: 'sys.up', group: 'sys', unit: 's' },
  { t: 'field', name: 'sys.awake', group: 'sys', unit: '%', dp: 1 }, // helm#133: the rest it sleeps
];

const GROUPS = ['rc', 'out', 'telem'] as const;
// The simulated chip's tilt in the hull, in degrees: what calibration removes.
const ATT_OFFSET = { pitch: 4, roll: -3 };
type Group = (typeof GROUPS)[number];
const KEEPALIVE_MS = 2000;

export interface SimOptions {
  live?: boolean; // firmware with helm#71: `stream` in info, cfg mode/fields/stream/ping
  realtime?: boolean; // tick on its own timer (the dev page); tests call tick()
}

export class SimBoard implements Connectable {
  onLine: ((line: string) => void) | null = null;
  onClose: ((e: { requested: boolean }) => void) | null = null;
  writes: string[] = [];
  silent = false;
  info: BoardInfo;
  params: Param[];
  fields: LiveField[] = structuredClone(SIM_FIELDS);
  // What the receiver is doing; tests and the dev page flip it.
  rx: 'ok' | 'failsafe' | 'no_frames' = 'ok';
  now: () => number = () => performance.now();

  machineMode = false;
  rates: Partial<Record<Group, number>> = {};
  #due: Partial<Record<Group, number>> = {};
  #lastCmd = 0;
  #lastFrame = 0;
  #lost = 0;
  #t0 = 0; // set by open(); tests drive `now` from 0
  #split = new LineSplitter();
  #out = '';
  #timer: ReturnType<typeof setInterval> | null = null;
  #realtime: boolean;

  // What flash holds, and whether RAM has changes it doesn't (helm#149).
  // Like the firmware, the flag is set by any successful set, even to the
  // value already saved; tests set it to fake a change from the radio.
  saved: Map<string, ParamValue>;
  unsaved = false;
  // What the next `cfg save` answers; tests set it.
  saveResult: 'ok' | 'flash_write' | 'busy' = 'ok';
  rebooted = 0; // reboots that happened, not refused ones

  constructor(info: BoardInfo, params: Param[], { live = false, realtime = false }: SimOptions = {}) {
    this.info = structuredClone(info);
    this.params = structuredClone(params);
    this.info.proto = 2;
    if (live) this.info.stream = [...GROUPS];
    this.#realtime = realtime;
    this.saved = new Map(this.params.map((p) => [p.name, p.value]));
  }

  get(name: string): Param {
    const p = this.params.find((q) => q.name === name);
    if (!p) throw new Error(`no param ${name} in fixture`);
    return p;
  }

  get streaming(): boolean {
    return Object.keys(this.rates).length > 0;
  }

  async open(): Promise<void> {
    this.#t0 = this.now();
    if (this.#realtime) this.#timer = setInterval(() => this.tick(), 10);
  }

  async close(): Promise<void> {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    this.onClose?.({ requested: true });
  }

  async write(text: string): Promise<void> {
    this.writes.push(text);
    for (const line of this.#split.push(text.replace(/\n/g, '\r\n'))) {
      if (!this.machineMode) this.#out += line + '\r\n'; // shell echo
      if (!this.silent) this.#handle(line.trim());
    }
    this.#flush();
  }

  // A line as if the firmware printed it, e.g. a future stream type.
  inject(line: string): void {
    this.#out += line + '\r\n';
    this.#flush();
  }

  // Emits whatever stream lines are due, and stops streaming when the host
  // has gone quiet (helm#71: no cfg command for ~2 s).
  tick(): void {
    const now = this.now();
    if (this.streaming && now - this.#lastCmd > KEEPALIVE_MS) {
      this.rates = {};
      this.#due = {};
    }
    for (const g of GROUPS) {
      const hz = this.rates[g];
      if (!hz) continue;
      const due = this.#due[g] ?? now;
      if (now < due) continue;
      this.#json(this.frame(g, now));
      this.#due[g] = Math.max(due + 1000 / hz, now);
    }
    this.#flush();
  }

  // ---- what the board would send ----

  frame(g: Group, now = this.now()): object {
    const t = (now - this.#t0) / 1000;
    if (g === 'rc') return this.#rc(t, now);
    if (g === 'out') return { t: 'out', us: this.#outputs(this.#channels(t)) };
    return { t: 'telem', ...this.#telem(t) };
  }

  #channels(t: number): number[] {
    const ch = new Array<number>(16).fill(992);
    for (let i = 0; i < 4; i++) ch[i] = Math.round(992 + 819 * Math.sin((2 * Math.PI * t) / 4 + (i * Math.PI) / 2));
    ch[8] = [172, 992, 1811][((Math.floor(t / 3) % 3) + 3) % 3]; // CH9: pitch mode switch
    ch[11] = Math.round(992 + 600 * Math.sin((2 * Math.PI * t) / 6)); // CH12: pitch target
    return ch;
  }

  #rc(t: number, now: number) {
    if (this.rx !== 'no_frames') this.#lastFrame = now;
    if (this.rx === 'ok' && Math.floor(t * 20) % 140 === 0) this.#lost++;
    return {
      t: 'rc',
      ch: this.#channels(t),
      fs: this.rx === 'ok' ? 0 : 1,
      lost: this.#lost,
      age: Math.round(now - this.#lastFrame) + 4,
    };
  }

  #num(name: string, fallback: number): number {
    const p = this.params.find((q) => q.name === name);
    return p ? Number(p.value) : fallback;
  }

  // Last pulse each slot sent with a valid source, for failsafe "hold".
  #lastGood: number[] = [];

  // µs per physical slot after mapping, trim and reverse, and each slot's own
  // failsafe while the link is down (helm lib/output resolve_slot).
  #outputs(ch: number[]): number[] {
    return this.info.slots.slice(0, this.info.servos).map((slot) => {
      const srcParam = this.params.find((q) => q.name === `out${slot.i}.src`);
      const src = srcParam ? srcName(Number(srcParam.value)) : slot.src;
      if (src === 'off') return 0;
      const m = /^ch(\d+)$/.exec(src);
      const [min, center, max] = ['min', 'center', 'max'].map((f) => this.#num(`out${slot.i}.${f}`, 1500));
      if (this.rx !== 'ok') {
        const fs = this.#num(`out${slot.i}.fs`, 0);
        const value = this.#num(`out${slot.i}.fs_value`, 1500);
        if (fs === 2) return m ? value : Math.max(min, Math.min(max, value)); // kept within travel on a function
        return fs === 1 ? 0 : (this.#lastGood[slot.i] ?? 0);
      }
      let us: number;
      if (m) us = Math.round(1500 + (ch[Number(m[1]) - 1] - 992) * 0.625);
      else {
        const target = this.#num('pitch.target.ch', 12);
        const raw = target >= 1 && target <= 16 ? ch[target - 1] : 992;
        let d = Math.max(-1, Math.min(1, (raw - 992) / 819));
        if (this.#num(`out${slot.i}.reversed`, 0)) d = -d;
        us = Math.round(d >= 0 ? center + d * (max - center) : center + d * (center - min));
      }
      this.#lastGood[slot.i] = us;
      return us;
    });
  }

  #telem(t: number): Record<string, number | null> {
    const fix = t > 8; // no fix for the first seconds, like a cold start
    const d = new Date(Date.UTC(2026, 11, 2, 12, 0, 0) + t * 1000);
    const six = (a: number, b: number, c: number) => a * 10000 + b * 100 + c;
    const mode = this.#channels(t)[this.#num('pitch.mode.ch', 9) - 1] ?? 992; // follows the mapping
    const all: Record<string, number | null> = {
      'batt.v': 12.6 - 0.002 * t + 0.03 * Math.sin(t),
      'batt.a': 1.4 + 0.5 * Math.sin(t / 3),
      'gps.lat': fix ? 55.6 + 0.0001 * Math.sin(t / 20) : null,
      'gps.lon': fix ? 12.8 + 0.0001 * Math.cos(t / 20) : null,
      'gps.alt': fix ? 1.2 + 0.2 * Math.sin(t / 7) : null,
      'gps.spd': fix ? 3.1 + 0.4 * Math.sin(t / 5) : null,
      'gps.sats': fix ? 11 : 4,
      'gps.date': six(d.getUTCFullYear() % 100, d.getUTCMonth() + 1, d.getUTCDate()),
      'gps.time': six(d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()),
      'baro.p': Math.round(101325 + 20 * Math.sin(t / 10)),
      'temp.cpu': 41.2 + 0.3 * Math.sin(t / 30),
      'temp.imu': 37.4,
      'temp.baro': null, // a FAILED chip
      'pitch.mode': this.rx !== 'ok' ? 0 : mode < 600 ? 0 : mode < 1400 ? 1 : 2, // forced Off in failsafe
      // A boat on a swell: slow pitch, a bigger, slower roll. Settles after 2 s.
      // Until calibrated, level is the chip's: off by ATT_OFFSET.
      'att.pitch': t < 2 ? null : 3 + 4 * Math.sin(t / 1.7) + 1.5 * Math.sin(t * 1.3) + ATT_OFFSET.pitch - this.#num('imu.level.pitch', 0) / 100,
      'att.roll': t < 2 ? null : 9 * Math.sin(t / 2.9) + 2 * Math.sin(t * 0.9) + ATT_OFFSET.roll - this.#num('imu.level.roll', 0) / 100,
      'sys.up': Math.floor(t),
      'sys.awake': 3 + 0.4 * Math.sin(t / 4),
    };
    // Only what the catalogue lists, like the firmware.
    return Object.fromEntries(this.fields.map((f) => [f.name, all[f.name] ?? null]));
  }

  // ---- command handling ----

  #json(obj: object) {
    this.#out += JSON.stringify(obj) + '\r\n';
  }

  #flush() {
    const out = this.#out;
    this.#out = '';
    if (!out) return;
    const split = new LineSplitter();
    // deliver asynchronously in 64-byte pieces, like USB full-speed packets
    for (let i = 0; i < out.length; i += 64) {
      const chunk = out.slice(i, i + 64);
      setTimeout(() => {
        for (const l of split.push(chunk)) this.onLine?.(l);
      }, 0);
    }
  }

  #handle(line: string) {
    if (line === '') return;
    const [cmd, sub, name, value] = line.split(/\s+/);
    if (cmd === 'reboot') return this.#reboot();
    if (cmd !== 'cfg') {
      this.#out += `unknown command: ${cmd}\r\n`;
      return;
    }
    this.#lastCmd = this.now();
    const live = this.info.stream !== undefined;
    if (sub === 'info') return this.#json({ ...this.info, unsaved: this.unsaved });
    if (sub === 'params') {
      for (const p of this.params) this.#json(p);
      return this.#json({ t: 'end', n: this.params.length });
    }
    if (sub === 'set') return this.#json({ ...this.#set(name ?? '', value ?? ''), unsaved: this.unsaved });
    if (sub === 'save' && name === undefined) return this.#json(this.#save());
    if (sub === 'revert' && name === undefined) return this.#json(this.#revert());
    if (live && sub === 'mode') {
      this.machineMode = true;
      return this.#json({ t: 'mode', status: 'ok' });
    }
    if (live && sub === 'fields') {
      for (const f of this.fields) this.#json(f);
      return this.#json({ t: 'end', n: this.fields.length });
    }
    if (live && sub === 'ping') return this.#json({ t: 'pong' });
    if (live && sub === 'stream') return this.#json(this.#stream(name ?? '', value));
    if (sub === 'imu' && name === 'calibrate' && this.info.actions?.includes('imu.calibrate')) return this.#calibrate();
    return this.#json({ t: 'error', status: 'not_found', code: 'unknown_command' });
  }

  // What the next `cfg imu calibrate` answers; tests and the dev page set it.
  calibrateResult: 'ok' | 'moving' | 'tilted' | 'no_data' | 'not_saved' = 'ok';

  #save(): SaveReply {
    if (this.saveResult !== 'ok') {
      return { t: 'save', status: 'failed', code: this.saveResult, unsaved: this.unsaved };
    }
    this.saved = new Map(this.params.map((p) => [p.name, p.value]));
    this.unsaved = false;
    return { t: 'save', status: 'ok', unsaved: false };
  }

  #revert(): SaveReply {
    for (const p of this.params) p.value = this.saved.get(p.name) ?? p.value;
    this.unsaved = false;
    return { t: 'revert', status: 'ok', unsaved: false };
  }

  // Like helm#135: blocks ~2 s (realtime only), then sets a gyro bias and
  // the level that zeroes the attitude's built-in offset; a save keeps them.
  #calibrate() {
    const done = () => {
      const code = this.calibrateResult;
      if (code === 'ok') {
        const set = (n: string, v: number) => {
          const p = this.params.find((q) => q.name === n);
          if (p) p.value = v;
        };
        set('imu.gyro.x', 120);
        set('imu.gyro.y', -85);
        set('imu.gyro.z', 40);
        set('imu.level.pitch', ATT_OFFSET.pitch * 100);
        set('imu.level.roll', ATT_OFFSET.roll * 100);
        set('imu.calibrated', 1);
        this.unsaved = true;
      }
      const status = code === 'ok' ? 'ok' : code === 'no_data' || code === 'not_saved' ? 'failed' : 'rejected';
      this.#json({ t: 'calibrate', target: 'imu', status, ...(code === 'ok' ? {} : { code }), unsaved: this.unsaved });
      this.#lastCmd = this.now();
      this.#flush();
    };
    if (this.#realtime) setTimeout(done, 2000);
    else done();
  }

  #stream(groupArg: string, rateArg: string | undefined): StreamReply {
    if (groupArg === 'off') {
      this.rates = {};
      this.#due = {};
    } else {
      const groups = groupArg.split(',');
      const bad = groups.find((g) => !(GROUPS as readonly string[]).includes(g));
      if (bad !== undefined) return { t: 'stream', status: 'rejected', code: 'unknown_group', group: bad };
      if (!/^\d+$/.test(rateArg ?? '')) return { t: 'stream', status: 'rejected', code: 'format' };
      const hz = Number(rateArg);
      for (const g of groups as Group[]) {
        if (hz === 0) {
          delete this.rates[g];
          delete this.#due[g];
        } else this.rates[g] = Math.min(25, Math.max(1, hz));
      }
    }
    return { t: 'stream', status: 'ok', rates: { ...this.rates } };
  }

  // Back after a moment with streams off and the shell in human mode, like
  // afroflight32 (its USB-serial chip stays connected through a reset).
  // Refused, in plain text, while anything is unsaved (helm#149).
  #reboot() {
    if (this.unsaved) {
      this.#out += 'unsaved changes: param save keeps them, param revert drops them; then reboot\r\n';
      return;
    }
    this.rebooted++;
    this.rates = {};
    this.#due = {};
    this.machineMode = false;
    this.silent = true;
    setTimeout(() => {
      this.silent = false;
      this.#t0 = this.now();
    }, 1500);
  }

  #set(name: string, raw: string): SetReply {
    const p = this.params.find((q) => q.name === name);
    if (!p) return { t: 'set', name, status: 'not_found', code: 'unknown_param' };
    const reject = (code: string, extra: Partial<SetReply> = {}): SetReply => ({
      t: 'set',
      name,
      status: 'rejected',
      code,
      ...extra,
      value: p.value,
    });
    if (p.kind === 'port') {
      const letters = p.transport ? this.info[p.transport] : '';
      if (raw !== 'none' && !/^[a-i]$/.test(raw)) return reject('format');
      if (raw !== 'none' && !letters.includes(raw)) return reject('port_missing');
      if (raw !== 'none' && this.params.some((q) => q !== p && q.kind === 'port' && q.value === raw)) {
        return reject('port_claimed');
      }
      p.value = raw;
      this.unsaved = true;
      return { t: 'set', name, status: 'ok', value: p.value };
    }
    if (!/^-?\d+$/.test(raw)) return reject('format');
    const v = Number(raw);
    if (p.kind === 'number' && (v < (p.min ?? 0) || v > (p.max ?? Infinity))) return reject('range', { min: p.min, max: p.max });
    if (p.kind === 'bool' && v > 1) return reject('bool');
    if (p.kind === 'enum' && !(p.choices ?? []).some(([c]) => c === v)) return reject('choice');
    const m = /^out(\d+)\.(min|center|max)$/.exec(name);
    if (m) {
      const at = (f: string) => (f === m[2] ? v : Number(this.get(`out${m[1]}.${f}`).value));
      if (!(at('min') <= at('center') && at('center') <= at('max'))) return reject('order');
    }
    p.value = v;
    this.unsaved = true;
    return { t: 'set', name, status: 'ok', value: v };
  }
}
