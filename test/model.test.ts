import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CfgClient } from '../src/lib/cfg.ts';
import { buildGroups, buildSlots, fieldKey, groupOf, needsReboot, portOptions, sourceKind, srcName, writeEdits } from '../src/lib/model.ts';
import { SimBoard, fixtureInfo, fixtureParams } from './sim.ts';
import type { Param, ReplyStatus, SetReply } from '../src/lib/types.ts';

const param = (name: string): Param => {
  const p = fixtureParams.find((q) => q.name === name);
  assert.ok(p, name);
  return p;
};
const reply = (name: string, status: ReplyStatus): [string, SetReply] => [name, { t: 'set', name, status }];

test('groupOf / fieldKey', () => {
  assert.equal(groupOf('out3.center'), 'outputs');
  assert.equal(groupOf('servo_rate'), 'servo');
  assert.equal(groupOf('gps.port'), 'gps');
  assert.equal(groupOf('test_counter'), 'other');
  assert.equal(groupOf('future.thing'), 'other');
  assert.equal(fieldKey('out7.reversed'), 'out.reversed');
  assert.equal(fieldKey('gps.port'), 'gps.port');
});

test('buildSlots follows cfg info: count, labels, passthrough vs function', () => {
  const slots = buildSlots(fixtureInfo, fixtureParams);
  assert.equal(slots.length, 8);
  assert.deepEqual(slots.map((s) => s.label), ['S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10']);
  assert.equal(slots[0].kind, 'channel');
  assert.equal(slots[0].channel, 1);
  assert.equal(slots[0].srcParam, null); // fixture predates helm#72: source comes from cfg info
  assert.equal(slots[1].kind, 'function');
  assert.equal(slots[1].src, 'pitch');
  assert.deepEqual(slots[1].fields.map((p) => p.name), ['out1.min', 'out1.center', 'out1.max', 'out1.reversed']);

  // afroflight32 has 6 outputs: the param table still has 8, info decides
  const six = buildSlots({ ...fixtureInfo, servos: 6 }, fixtureParams);
  assert.equal(six.length, 6);
});

test('buildSlots reads out<N>.src (helm#72) and follows unsaved drafts', () => {
  const src = (i: number, value: number): Param => ({
    t: 'param', name: `out${i}.src`, kind: 'enum', value, default: value, apply: 'reboot',
    choices: [[0, 'off'], [1, 'CH1'], [32, 'Pitch']],
  });
  const params = [...fixtureParams, src(0, 32), src(1, 0), src(2, 5)];
  const slots = buildSlots(fixtureInfo, params);
  assert.deepEqual(slots.slice(0, 3).map((s) => [s.src, s.kind]), [['pitch', 'function'], ['off', 'off'], ['ch5', 'channel']]);
  assert.equal(slots[0].srcParam?.name, 'out0.src');

  const drafted = buildSlots(fixtureInfo, params, { 'out1.src': '1' });
  assert.deepEqual([drafted[1].src, drafted[1].kind, drafted[1].channel], ['ch1', 'channel', 1]);
});

test('srcName / sourceKind', () => {
  assert.deepEqual([0, 1, 16, 32, 33].map(srcName), ['off', 'ch1', 'ch16', 'pitch', 'fn33']);
  assert.deepEqual(['off', 'ch3', 'pitch'].map(sourceKind), ['off', 'channel', 'function']);
});

test('pitch.* routing params get their own group', () => {
  assert.equal(groupOf('pitch.mode.ch'), 'pitch');
  assert.equal(groupOf('out3.src'), 'outputs');
  assert.equal(fieldKey('out3.src'), 'out.src');
});

test('buildGroups hides hidden params unless asked', () => {
  const shown = buildGroups(fixtureParams);
  const names = shown.flatMap((g) => g.params.map((p) => p.name));
  assert.ok(!names.includes('test_counter'));
  assert.ok(!names.includes('input_mode'));
  assert.ok(!names.some((n) => n.startsWith('mag.')));
  assert.ok(!names.some((n) => n.startsWith('out')));
  assert.deepEqual(shown.map((g) => g.id), ['servo', 'input', 'telemetry', 'gps']);

  const all = buildGroups(fixtureParams, { showHidden: true });
  assert.deepEqual(all.map((g) => g.id), ['servo', 'input', 'telemetry', 'gps', 'mag', 'other']);
});

test('portOptions come from the transport letters in cfg info', () => {
  const gps = param('gps.port');
  const mag = param('mag.port');
  assert.deepEqual(portOptions(gps, fixtureInfo), ['none', 'a', 'b', 'c', 'd', 'e', 'f', 'g']);
  assert.deepEqual(portOptions(mag, fixtureInfo), ['none', 'h', 'i']);
});

test('writeEdits retries order rejections once the other field has moved', async () => {
  const board = new SimBoard();
  const client = new CfgClient(board);
  // raise center past the current max: center first fails with `order`
  const edits = [
    { param: board.get('out1.center'), value: 2100 },
    { param: board.get('out1.max'), value: 2200 },
  ];
  const replies = await writeEdits(client, edits);
  assert.equal(replies.get('out1.center')?.status, 'ok');
  assert.equal(replies.get('out1.max')?.status, 'ok');
  assert.equal(board.get('out1.center').value, 2100);
  assert.equal(board.get('out1.max').value, 2200);
});

test('writeEdits stops retrying when nothing makes progress', async () => {
  const board = new SimBoard();
  const client = new CfgClient(board);
  const replies = await writeEdits(client, [{ param: board.get('out1.min'), value: 1900 + 200 }]);
  assert.equal(replies.get('out1.min')?.code, 'order');
  assert.equal(board.writes.length, 1);
});

test('needsReboot only for successfully written reboot params', () => {
  const params = fixtureParams;
  assert.equal(needsReboot(params, new Map([reply('servo_rate', 'ok')])), true);
  assert.equal(needsReboot(params, new Map([reply('servo_rate', 'rejected')])), false);
  assert.equal(needsReboot(params, new Map([reply('out1.center', 'ok')])), false);
});
