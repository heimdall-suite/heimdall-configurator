// The status row (components/StatusBar.tsx): what to show about the board on
// every page. Like the Telemetry page, it follows the board's own catalogue:
// whatever it lists in these groups shows, in this order, and a board without
// a sensor (afroflight32 has no CPU temperature) leaves it out.
import type { LiveField } from './types.ts';

export const STATUS_GROUPS = ['sys', 'temp'] as const;

export function statusFields(fields: LiveField[]): LiveField[] {
  return STATUS_GROUPS.flatMap((g) => fields.filter((f) => f.group === g));
}

// Resets worth a warning (helm board_reset_cause()): the board restarted on
// its own. Power-on, software (reboot, dfu) and the reset pin are normal.
const UNEXPECTED_RESETS: ReadonlySet<string> = new Set(['watchdog', 'window watchdog', 'brownout', 'low power']);

export function unexpectedReset(reset: string | undefined): boolean {
  return reset !== undefined && UNEXPECTED_RESETS.has(reset);
}

// Uptime as 1:02:03, or 2:03 under an hour.
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
