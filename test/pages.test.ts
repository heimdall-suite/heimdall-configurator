import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dirtyByPage,
  pageFieldGroups,
  pageOfFieldGroup,
  pageOfParam,
  pageRates,
  pageStream,
  navSection,
  settingsGroupOf,
  visiblePages,
} from '../src/lib/pages.ts';
import { SIM_FIELDS } from '../src/dev/sim.ts';
import { horizonTransform } from '../src/lib/horizon.ts';
import { extraParams } from '../src/dev/extraParams.ts';
import { currentNumber, fnSection, isValidDraft } from '../src/lib/model.ts';
import { fixtureInfo, fixtureParams } from './sim.ts';

const info = fixtureInfo;
const params = fixtureParams;
const live = { ...info, stream: ['rc', 'out', 'telem'] };

test('every param lands on a page by its group', () => {
  assert.equal(pageOfParam('out3.center'), 'outputs');
  assert.equal(pageOfParam('out3.src'), 'outputs');
  assert.equal(pageOfParam('servo_rate'), 'outputs');
  assert.equal(pageOfParam('input.protocol'), 'receiver');
  assert.equal(pageOfParam('pitch.target.ch'), 'fn-pitch');
  assert.equal(pageOfParam('gps.port'), 'sensor-gps');
  assert.equal(pageOfParam('mag.source'), 'sensor-mag');
  assert.equal(pageOfParam('imu.level.pitch'), 'sensor-imu');
  assert.equal(pageOfParam('out1.fs'), 'failsafe');
  assert.equal(pageOfParam('out1.fs_value'), 'failsafe');
  assert.equal(pageOfParam('telemetry.port'), 'telemetry');
  assert.equal(pageOfParam('battery.input'), 'telemetry'); // beside the live Battery card
  assert.equal(pageOfParam('test_counter'), 'other');
  assert.equal(pageOfParam('future.thing'), 'other');
});

test('live field groups sit with the settings of the same name, the rest on Telemetry', () => {
  assert.equal(pageOfFieldGroup('pitch'), 'fn-pitch');
  assert.equal(pageOfFieldGroup('gps'), 'sensor-gps');
  assert.equal(pageOfFieldGroup('baro'), 'sensor-baro'); // live only, no settings
  assert.equal(pageOfFieldGroup('battery'), 'telemetry');
  assert.equal(pageOfFieldGroup('wind'), 'telemetry'); // unknown to this build
  assert.deepEqual(
    pageFieldGroups('telemetry', SIM_FIELDS).map((g) => g.id),
    ['battery', 'temp', 'sys'], // baro has a sensor page
  );
});

test('each page streams its own group plus telem, and only what the board offers', () => {
  assert.deepEqual(pageStream('receiver', live.stream), ['rc', 'telem']);
  assert.deepEqual(pageStream('outputs', live.stream), ['out', 'telem']);
  assert.deepEqual(pageStream('sensor-gps', live.stream), ['telem']);
  assert.deepEqual(pageStream('fn-pitch', live.stream), ['rc', 'out', 'telem']); // the preview's live dot
  assert.deepEqual(pageRates('fn-pitch'), { telem: 10 }); // mode follows the switch within ~100 ms
  assert.deepEqual(pageRates('telemetry'), {});
  assert.deepEqual(pageStream('receiver', ['out']), []);
  assert.deepEqual(pageStream('receiver', undefined), []);
});

test('pages with nothing on them stay out of the nav', () => {
  // Older firmware: no stream; mag and the `other` params are all hidden. S4
  // is driven by Pitch, so Pitch gets a page even without pitch params.
  assert.deepEqual(visiblePages(info, params, []), ['receiver', 'outputs', 'fn-pitch', 'sensor-gps', 'telemetry']);
  assert.deepEqual(visiblePages(info, params, [], { showHidden: true }), [
    'receiver',
    'outputs',
    'fn-pitch',
    'sensor-gps',
    'sensor-mag', // hidden params: only with "show hidden"
    'telemetry',
    'other',
  ]);
  // No output on Pitch, no pitch params, no stream: no Pitch page.
  const noPitch = { ...info, slots: info.slots.map((s) => ({ ...s, src: 'ch1' })) };
  assert.deepEqual(visiblePages(noPitch, params, []), ['receiver', 'outputs', 'sensor-gps', 'telemetry']);
  // ... until an unwritten source choice puts one on it (current firmware).
  const withSrc = [...params, ...extraParams(8)];
  const unmapped = Object.fromEntries(withSrc.filter((p) => p.name.endsWith('.src')).map((p) => [p.name, '1']));
  const noPitchParams = withSrc.filter((p) => !p.name.startsWith('pitch.'));
  assert.ok(!visiblePages(noPitch, noPitchParams, [], { drafts: unmapped }).includes('fn-pitch'));
  assert.ok(visiblePages(noPitch, noPitchParams, [], { drafts: { ...unmapped, 'out5.src': '32' } }).includes('fn-pitch'));
});

test('unsaved edits are counted per page', () => {
  const drafts = { 'out0.center': '1510', 'out1.min': '1000', 'gps.port': 'none', 'input.protocol': '0' };
  // Fixture values: out0.center 1550, out1.min 1000, gps.port c, input.protocol 0.
  assert.deepEqual(dirtyByPage(params, drafts), { outputs: 1, 'sensor-gps': 1 });
});

test('function params split into inputs, PID and the rest by name', () => {
  assert.deepEqual(
    ['pitch.mode.ch', 'pitch.target.ch', 'pitch.pid.p', 'pitch.pid.d', 'pitch.limit'].map(fnSection),
    ['inputs', 'inputs', 'pid', 'pid', 'general'],
  );
});

test('previews read the form: valid drafts, else the board value; negatives allowed', () => {
  const p = extraParams(8).find((x) => x.name === 'imu.level.pitch')!;
  assert.equal(currentNumber(p, {}), 0);
  assert.equal(currentNumber(p, { 'imu.level.pitch': '-150' }), -150);
  assert.equal(currentNumber(p, { 'imu.level.pitch': '12x' }), 0);
  assert.equal(isValidDraft(p, '-150'), true);
});

test('Failsafe gets a page once the firmware has out<N>.fs (helm#66)', () => {
  assert.ok(!visiblePages(info, params, []).includes('failsafe'));
  const pages = visiblePages(info, [...params, ...extraParams(8)], []);
  assert.deepEqual(pages.slice(0, 4), ['receiver', 'outputs', 'fn-pitch', 'failsafe']);
  assert.deepEqual(pageStream('failsafe', live.stream), ['rc', 'out', 'telem']);
});

test('attitude sits on the IMU page with the att.* settings, at 10 Hz for the horizon', () => {
  assert.equal(pageOfParam('att.tau'), 'sensor-imu');
  assert.equal(pageOfFieldGroup('attitude'), 'sensor-imu');
  assert.equal(settingsGroupOf('attitude'), 'imu'); // first on the IMU page
  assert.equal(settingsGroupOf('gps'), 'gps');
  assert.deepEqual(pageRates('sensor-imu'), { telem: 10 });
  assert.deepEqual(pageRates('sensor-gps'), {});
  assert.ok(!pageFieldGroups('telemetry', SIM_FIELDS).some((g) => g.id === 'attitude'));
});

test('horizon: rolls against the boat, drops as the bow comes up, clamps pitch', () => {
  assert.equal(horizonTransform(0, 0), 'rotate(0deg) translateY(0px)');
  assert.equal(horizonTransform(10, 15), 'rotate(-15deg) translateY(20px)');
  assert.equal(horizonTransform(-90, -5), 'rotate(5deg) translateY(-120px)');
});

test('each sensor has its own page, under a Sensors heading like the functions', () => {
  const all = visiblePages(live, [...params, ...extraParams(8)], SIM_FIELDS, { showHidden: true });
  assert.deepEqual(
    all.filter((p) => navSection(p) === 'sensors'),
    ['sensor-gps', 'sensor-mag', 'sensor-imu', 'sensor-baro'],
  );
  assert.equal(navSection('fn-pitch'), 'functions');
  assert.equal(navSection('telemetry'), null);
  // The barometer has no settings: no page without its live values.
  assert.ok(!visiblePages(info, params, []).includes('sensor-baro'));
});
