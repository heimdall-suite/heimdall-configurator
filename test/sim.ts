// A simulated helm board for tests: answers `cfg` commands from the real
// fixture captured off matek_h743, validates like the firmware does
// (heimdall-helm lib/params), echoes input like the shell, and delivers
// output in 64-byte chunks like USB packets.
import { readFileSync } from 'node:fs';
import { LineSplitter } from '../src/lib/cfg.ts';
import type { BoardInfo, Param, SetReply, Transport } from '../src/lib/types.ts';

const here = new URL('.', import.meta.url);
export const fixtureInfo: BoardInfo = JSON.parse(readFileSync(new URL('fixtures/info_h743.json', here), 'utf8'));
export const fixtureParams: Param[] = readFileSync(new URL('fixtures/params_h743.jsonl', here), 'utf8')
  .split(/\r?\n/)
  .filter((l) => l.startsWith('{'))
  .map((l) => JSON.parse(l))
  .filter((m) => m.t === 'param');

export class SimBoard implements Transport {
  onLine: ((line: string) => void) | null = null;
  writes: string[] = [];
  silent = false;
  info: BoardInfo = structuredClone(fixtureInfo);
  params: Param[] = structuredClone(fixtureParams);
  #split = new LineSplitter();
  #out = '';

  get(name: string): Param {
    const p = this.params.find((q) => q.name === name);
    if (!p) throw new Error(`no param ${name} in fixture`);
    return p;
  }

  async write(text: string): Promise<void> {
    this.writes.push(text);
    for (const line of this.#split.push(text.replace(/\n/g, '\r\n'))) {
      this.#out += line + '\r\n'; // shell echo
      if (!this.silent) this.#handle(line.trim());
    }
    this.#flush();
  }

  #json(obj: object) {
    this.#out += JSON.stringify(obj) + '\r\n';
  }

  #flush() {
    const out = this.#out;
    this.#out = '';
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
    if (cmd !== 'cfg') {
      this.#out += `unknown command: ${cmd}\r\n`;
      return;
    }
    if (sub === 'info') return this.#json(this.info);
    if (sub === 'params') {
      for (const p of this.params) this.#json(p);
      return this.#json({ t: 'end', n: this.params.length });
    }
    if (sub === 'set') return this.#json(this.#set(name ?? '', value ?? ''));
    return this.#json({ t: 'error', status: 'not_found', code: 'unknown_command' });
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
      return { t: 'set', name, status: 'ok', value: p.value };
    }
    if (!/^\d+$/.test(raw)) return reject('format');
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
    return { t: 'set', name, status: 'ok', value: v };
  }
}
