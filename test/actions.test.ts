import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CfgClient } from '../src/lib/cfg.ts';
import { pageActions } from '../src/lib/pages.ts';
import { SimBoard } from '../src/dev/sim.ts';
import { extraParams } from '../src/dev/extraParams.ts';
import { fixtureInfo, fixtureParams } from './sim.ts';

function calibratingSim() {
  const board = new SimBoard(fixtureInfo, [...fixtureParams, ...extraParams(8)]);
  board.info.actions = ['imu.calibrate'];
  return board;
}

test('an action shows on its page only when the board lists it (helm#135)', () => {
  assert.deepEqual(pageActions('sensor-imu', { ...fixtureInfo, actions: ['imu.calibrate'] }), ['imu.calibrate']);
  assert.deepEqual(pageActions('sensor-imu', fixtureInfo), []); // older firmware: no actions
  assert.deepEqual(pageActions('sensor-gps', { ...fixtureInfo, actions: ['imu.calibrate'] }), []);
});

test('cfg imu calibrate: ok saves the calibration, which cfg params then shows', async () => {
  const board = calibratingSim();
  const client = new CfgClient(board);
  assert.equal(board.get('imu.calibrated').value, 0);
  const reply = await client.action('imu.calibrate');
  assert.ok(board.writes.includes('cfg imu calibrate\n'));
  assert.deepEqual(reply, { t: 'calibrate', target: 'imu', status: 'ok' });
  const params = await client.params();
  assert.equal(params.find((p) => p.name === 'imu.calibrated')?.value, 1);
  assert.notEqual(params.find((p) => p.name === 'imu.level.pitch')?.value, 0);
});

test('cfg imu calibrate: a refusal is a reply with its code, and nothing changes', async () => {
  const board = calibratingSim();
  const client = new CfgClient(board);
  board.calibrateResult = 'moving';
  assert.deepEqual(await client.action('imu.calibrate'), {
    t: 'calibrate',
    target: 'imu',
    status: 'rejected',
    code: 'moving',
  });
  board.calibrateResult = 'no_data';
  assert.equal((await client.action('imu.calibrate')).status, 'failed');
  assert.equal(board.get('imu.calibrated').value, 0);
});
