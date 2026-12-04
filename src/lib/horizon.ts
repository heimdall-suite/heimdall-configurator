// Geometry of the artificial horizon (components/Horizon.tsx), in its
// 200 x 200 view box. Signs as the firmware's (helm#49): pitch bow up
// positive, roll right side down positive.
export const C = 100; // centre
export const R = 88; // the window's radius
export const PX_PER_DEG = 2; // pitch scale: ±40° reaches the window's edge
export const PITCH_LIMIT = 60; // drawn no further; the numbers say the rest

// Where the horizon goes: turned against the roll (the boat leans right,
// the horizon leans left), moved down as the bow comes up. A CSS transform
// about the centre.
export function horizonTransform(pitch: number, roll: number): string {
  const p = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch));
  return `rotate(${-roll}deg) translateY(${p * PX_PER_DEG}px)`;
}

export type Attitude = { pitch: number; roll: number };

// How quickly the drawn horizon catches up with the latest reading. Readings
// come at 25 Hz but in uneven clumps over USB; easing toward the latest one
// on every display frame hides that, for about this much lag.
export const EASE_MS = 50;

// One display frame of easing: `dtMs` after `shown`, toward `target`. Roll
// goes the short way round, so ±180° doesn't spin the whole instrument.
export function easeAttitude(shown: Attitude, target: Attitude, dtMs: number): Attitude {
  const k = 1 - Math.exp(-Math.max(0, dtMs) / EASE_MS);
  const dRoll = ((((target.roll - shown.roll) % 360) + 540) % 360) - 180;
  const roll = shown.roll + dRoll * k;
  return {
    pitch: shown.pitch + (target.pitch - shown.pitch) * k,
    roll: ((((roll + 180) % 360) + 360) % 360) - 180,
  };
}

// Close enough to stop animating: well under a pixel.
export function settled(a: Attitude, b: Attitude): boolean {
  return Math.abs(a.pitch - b.pitch) < 0.05 && Math.abs(a.roll - b.roll) < 0.05;
}
