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

test('cfg imu calibrate: ok sets the calibration, unsaved, and cfg params then shows it', async () => {
  const board = calibratingSim();
  const client = new CfgClient(board);
  assert.equal(board.get('imu.calibrated').value, 0);
  const reply = await client.action('imu.calibrate');
  assert.ok(board.writes.includes('cfg imu calibrate\n'));
  assert.deepEqual(reply, { t: 'calibrate', target: 'imu', status: 'ok', unsaved: true }); // helm#149: Save keeps it
  const params = await client.params();
  assert.equal(params.find((p) => p.name === 'imu.calibrated')?.value, 1);
  assert.notEqual(params.find((p) => p.name === 'imu.level.pitch')?.value, 0);
  assert.equal(board.saved.get('imu.calibrated'), 0);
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
    unsaved: false,
  });
  board.calibrateResult = 'no_data';
  assert.equal((await client.action('imu.calibrate')).status, 'failed');
  board.calibrateResult = 'not_saved'; // helm#149: a save was running
  assert.deepEqual(
    [(await client.action('imu.calibrate')).status, board.unsaved],
    ['failed', false],
  );
  assert.equal(board.get('imu.calibrated').value, 0);
});
