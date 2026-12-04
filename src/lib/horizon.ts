// Geometry of the artificial horizon (components/Horizon.tsx), in its
// 200 x 200 view box. Signs as the firmware's (helm#49): pitch bow up
// positive, roll right side down positive.
export const C = 100; // centre
export const R = 88; // the window's radius
export const PX_PER_DEG = 2; // pitch scale: ±40° reaches the window's edge
export const PITCH_LIMIT = 60; // drawn no further; the numbers say the rest

// Where the horizon goes: turned against the roll (the boat leans right,
// the horizon leans left), moved down as the bow comes up. A CSS transform
// about the centre, so a transition between frames turns it smoothly.
export function horizonTransform(pitch: number, roll: number): string {
  const p = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch));
  return `rotate(${-roll}deg) translateY(${p * PX_PER_DEG}px)`;
}
