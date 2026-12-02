// The simulated board (src/dev/sim.ts) loaded with the fixtures captured off
// a real matek_h743.
import { readFileSync } from 'node:fs';
import { SimBoard as Sim, type SimOptions } from '../src/dev/sim.ts';
import type { BoardInfo, Param } from '../src/lib/types.ts';

const here = new URL('.', import.meta.url);
export const fixtureInfo: BoardInfo = JSON.parse(readFileSync(new URL('fixtures/info_h743.json', here), 'utf8'));
export const fixtureParams: Param[] = readFileSync(new URL('fixtures/params_h743.jsonl', here), 'utf8')
  .split(/\r?\n/)
  .filter((l) => l.startsWith('{'))
  .map((l) => JSON.parse(l))
  .filter((m) => m.t === 'param');

export class SimBoard extends Sim {
  constructor(opt: SimOptions = {}) {
    super(fixtureInfo, fixtureParams, opt);
  }
}
