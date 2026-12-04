import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, statusFields, unexpectedReset } from '../src/lib/status.ts';
import { SIM_FIELDS } from '../src/dev/sim.ts';
import type { LiveField } from '../src/lib/types.ts';

test('status bar: sys then temp fields, in the board order, nothing else', () => {
  assert.deepEqual(
    statusFields(SIM_FIELDS).map((f) => f.name),
    ['sys.up', 'sys.awake', 'temp.cpu', 'temp.imu', 'temp.baro'],
  );
  // afroflight32: no CPU temperature listed, so none shown
  const noCpu: LiveField[] = SIM_FIELDS.filter((f) => f.name !== 'temp.cpu');
  assert.ok(!statusFields(noCpu).some((f) => f.name === 'temp.cpu'));
  assert.deepEqual(statusFields([]), []);
});

test('status bar: only resets the board did on its own are flagged', () => {
  for (const r of ['watchdog', 'window watchdog', 'brownout', 'low power']) assert.ok(unexpectedReset(r), r);
  for (const r of ['power-on', 'software', 'reset pin', 'unknown', undefined])
    assert.ok(!unexpectedReset(r), String(r));
});

test('uptime reads as m:ss, then h:mm:ss', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(75.9), '1:15');
  assert.equal(formatDuration(3723), '1:02:03');
  assert.equal(formatDuration(-4), '0:00');
});
