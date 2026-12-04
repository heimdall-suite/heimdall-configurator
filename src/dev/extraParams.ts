// Params that heimdall-helm `main` has but the matek_h743 fixture capture
// predates (lib/params/params.c), so the simulated board looks like current
// firmware. Plus the Pitch PID gains as proposed for helm#50, which the
// firmware does not have yet: names and ranges are a guess (0-255 integer
// gains, as the issue plans), there to show the PID section in dev.
import type { Param } from '../lib/types.ts';

const CHANNELS: [number, string][] = Array.from({ length: 16 }, (_, i) => [i + 1, `CH${i + 1}`]);

function param(p: Omit<Param, 't' | 'default'> & { default?: Param['default'] }): Param {
  return { t: 'param', default: p.value, ...p };
}

const SRC_DEFAULTS = [1, 32, 3, 4, 5, 6, 7, 8]; // out1 is Pitch, the rest CH<N>

export function extraParams(servos: number): Param[] {
  const out: Param[] = [];
  for (let i = 0; i < servos; i++) {
    out.push(
      param({
        name: `out${i}.src`,
        kind: 'enum',
        value: SRC_DEFAULTS[i] ?? i + 1,
        choices: [[0, 'off'], ...CHANNELS, [32, 'Pitch']],
        apply: 'reboot',
      }),
    );
  }
  for (let i = 0; i < servos; i++) {
    out.push(
      param({
        name: `out${i}.fs`,
        kind: 'enum',
        value: 0,
        choices: [
          [0, 'hold'],
          [1, 'no pulses'],
          [2, 'value'],
        ],
        apply: 'live',
      }),
    );
  }
  for (let i = 0; i < servos; i++) {
    out.push(param({ name: `out${i}.fs_value`, kind: 'number', value: 1500, min: 500, max: 2500, unit: 'us', apply: 'live' }));
  }
  out.push(
    param({ name: 'pitch.mode.ch', kind: 'enum', value: 9, choices: [[0, 'none'], ...CHANNELS], apply: 'reboot' }),
    param({ name: 'pitch.target.ch', kind: 'enum', value: 12, choices: [[0, 'none'], ...CHANNELS], apply: 'reboot' }),
    // helm#50 proposal, not in firmware yet.
    param({ name: 'pitch.pid.p', kind: 'number', value: 40, min: 0, max: 255, apply: 'live' }),
    param({ name: 'pitch.pid.i', kind: 'number', value: 20, min: 0, max: 255, apply: 'live' }),
    param({ name: 'pitch.pid.d', kind: 'number', value: 10, min: 0, max: 255, apply: 'live' }),
    param({
      name: 'imu.mount',
      kind: 'enum',
      value: 0,
      choices: [
        [0, '0'],
        [1, '90'],
        [2, '180'],
        [3, '270'],
      ],
      apply: 'reboot',
    }),
    ...(['x', 'y', 'z'] as const).map((a) =>
      param({ name: `imu.gyro.${a}`, kind: 'number', value: 0, min: -20000, max: 20000, unit: 'mdps', apply: 'reboot' }),
    ),
    ...(['pitch', 'roll'] as const).map((a) =>
      param({ name: `imu.level.${a}`, kind: 'number', value: 0, min: -3000, max: 3000, unit: 'cdeg', apply: 'reboot' }),
    ),
    param({ name: 'imu.calibrated', kind: 'bool', value: 0, apply: 'reboot' }),
    // Which input telemetry calls the battery; per board (matek_h743: VBAT only).
    param({ name: 'battery.input', kind: 'enum', value: 0, choices: [[0, 'VBAT']], apply: 'live' }),
    // helm#49, lib/params/params.c.
    param({ name: 'att.tau', kind: 'number', value: 5000, min: 100, max: 60000, unit: 'ms', apply: 'live' }),
    param({ name: 'att.lowpass', kind: 'number', value: 40, min: 1, max: 500, unit: 'Hz', apply: 'live' }),
    param({ name: 'att.accel.full', kind: 'number', value: 100, min: 0, max: 2000, unit: 'mg', apply: 'live' }),
    param({ name: 'att.accel.zero', kind: 'number', value: 300, min: 0, max: 2000, unit: 'mg', apply: 'live' }),
    param({ name: 'att.turn.full', kind: 'number', value: 5, min: 0, max: 1000, unit: 'dps', apply: 'live' }),
    param({ name: 'att.turn.zero', kind: 'number', value: 30, min: 0, max: 1000, unit: 'dps', apply: 'live' }),
  );
  return out;
}
