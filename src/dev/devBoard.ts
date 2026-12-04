// `npm run dev` only (loaded with a dynamic import behind import.meta.env.DEV,
// so it isn't in the production build): a simulated board with live data,
// from the same fixtures the tests use.
import infoText from '../../test/fixtures/info_h743.json?raw';
import paramsText from '../../test/fixtures/params_h743.jsonl?raw';
import type { BoardInfo, Param } from '../lib/types.ts';
import { SimBoard } from './sim.ts';
import { extraParams } from './extraParams.ts';

export function createDevBoard(): SimBoard {
  const info = JSON.parse(infoText) as BoardInfo;
  const params = paramsText
    .split(/\r?\n/)
    .filter((l) => l.startsWith('{'))
    .map((l) => JSON.parse(l) as Param)
    .filter((m) => m.t === 'param');
  // Bring the capture up to current helm main (out<N>.src/fs, pitch inputs, imu.*).
  const have = new Set(params.map((p) => p.name));
  params.push(...extraParams(info.servos).filter((p) => !have.has(p.name)));
  const board = new SimBoard(info, params, { live: true, realtime: true });
  board.info.actions = ['imu.calibrate']; // helm#135
  // Show every receiver state now and then: 34 s ok, 3 s failsafe, 3 s silent.
  const cycle = setInterval(() => {
    const s = (performance.now() / 1000) % 40;
    board.rx = s < 34 ? 'ok' : s < 37 ? 'failsafe' : 'no_frames';
  }, 250);
  const close = board.close.bind(board);
  board.close = () => {
    clearInterval(cycle); // or each reconnect would add one
    return close();
  };
  return board;
}
