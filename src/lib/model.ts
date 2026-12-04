// Board-agnostic view model: groups the params a board reports and applies
// edits. Nothing here knows limits or allowed values; those come from the
// firmware's `cfg params` metadata, and the board has the final say.
import type { BoardInfo, Param, ParamValue, SetReply } from './types.ts';

const OUT_RE = /^out(\d+)\.(min|center|max|reversed|src|fs|fs_value)$/;

// Failsafe per output (helm#66): what it does without a valid source, and the
// pulse for "set value". Edited on the Failsafe page.
export const isFailsafeParam = (name: string): boolean => /^out\d+\.(fs|fs_value)$/.test(name);
const UINT32_MAX = 4294967295;

// Display order of groups. Params with an unknown prefix land in `other`,
// so new firmware params show up without a configurator update.
export const GROUP_ORDER = ['servo', 'pitch', 'input', 'telemetry', 'gps', 'mag', 'imu', 'att', 'battery', 'other'] as const;
export type GroupId = (typeof GROUP_ORDER)[number];

export function groupOf(name: string): GroupId | 'outputs' {
  if (OUT_RE.test(name)) return 'outputs';
  if (name === 'servo_rate') return 'servo';
  const dot = name.indexOf('.');
  const prefix = dot > 0 ? name.slice(0, dot) : '';
  return (GROUP_ORDER as readonly string[]).includes(prefix) ? (prefix as GroupId) : 'other';
}

// Key for translated field names: `out3.center` -> `out.center`.
export function fieldKey(name: string): string {
  const m = OUT_RE.exec(name);
  return m ? `out.${m[2]}` : name;
}

// `out<N>.src` values (helm#72): 0 = off, 1..16 = passthrough CHn, 32+ = a function.
export const SRC_FUNCTIONS: Record<number, string> = { 32: 'pitch' };

export type SourceKind = 'off' | 'channel' | 'function';

// What drives a slot, as `cfg info` names it: "off", "ch<N>" or a function name.
export function srcName(value: number): string {
  if (value === 0) return 'off';
  if (value >= 1 && value <= 16) return `ch${value}`;
  return SRC_FUNCTIONS[value] ?? `fn${value}`;
}

export function sourceKind(src: string): SourceKind {
  if (src === 'off') return 'off';
  return /^ch\d+$/.test(src) ? 'channel' : 'function';
}

export interface Slot {
  index: number;
  label: string;
  src: string; // "off" | "ch<N>" | a function name
  kind: SourceKind;
  channel: number | null;
  srcParam: Param | null; // out<N>.src, on firmware with configurable mapping
  fields: Param[]; // min/center/max/reversed, then fs/fs_value (failsafe) where the firmware has them
}

// Output slots that physically exist on this board, with their params.
// With configurable mapping (helm#72) the source comes from `out<N>.src`;
// pass the user's unsaved choices in `drafts` so the row follows the
// dropdown at once. Older firmware only reports it in `cfg info`.
export function buildSlots(info: BoardInfo, params: Param[], drafts: Record<string, string> = {}): Slot[] {
  const byName = new Map(params.map((p) => [p.name, p]));
  return info.slots.slice(0, info.servos).map((slot) => {
    const srcParam = byName.get(`out${slot.i}.src`) ?? null;
    const raw = srcParam ? (drafts[srcParam.name] ?? String(srcParam.value)) : null;
    const src = raw !== null && /^\d+$/.test(raw) ? srcName(Number(raw)) : slot.src;
    const kind = sourceKind(src);
    return {
      index: slot.i,
      label: slot.label,
      src,
      kind,
      channel: kind === 'channel' ? Number(src.slice(2)) : null,
      srcParam,
      fields: (['min', 'center', 'max', 'reversed', 'fs', 'fs_value'] as const)
        .map((f) => byName.get(`out${slot.i}.${f}`))
        .filter((p): p is Param => Boolean(p)),
    };
  });
}

export interface Group {
  id: GroupId;
  params: Param[];
}

// Non-output params grouped for display. Hidden params (legacy, test, or not
// yet used by the firmware) are left out unless asked for.
export function buildGroups(params: Param[], { showHidden = false } = {}): Group[] {
  const groups = new Map<GroupId, Param[]>();
  for (const p of params) {
    const g = groupOf(p.name);
    if (g === 'outputs') continue;
    if (p.hidden && !showHidden) continue;
    const list = groups.get(g) ?? [];
    list.push(p);
    groups.set(g, list);
  }
  return GROUP_ORDER.filter((g) => groups.has(g)).map((id) => ({ id, params: groups.get(id) ?? [] }));
}

// Values a port param may take on this board: "none" plus the letters
// `cfg info` lists for its transport.
export function portOptions(param: Param, info: BoardInfo): string[] {
  const letters = param.transport ? info[param.transport] : '';
  return ['none', ...letters.split('')];
}

// Only show a range when it's a real one (not the full uint32 span).
export function hasRange(param: Param): boolean {
  return param.kind === 'number' && param.min != null && param.max != null && param.max < UINT32_MAX;
}

// ---- drafts: what the user typed, kept as form text until written ----

// A whole number; negative only where the board's minimum is (imu.* trims,
// helm#75). Anything else the board would refuse on write.
export function isValidDraft(param: Param, raw: string): boolean {
  if (param.kind !== 'number') return true;
  const negativeOk = param.min != null && param.min < 0;
  return (negativeOk ? /^-?\d+$/ : /^\d+$/).test(raw.trim());
}

// Whether any of `params` holds an unsaved edit. A row that hides fields (a
// slot switched off, failsafe not "set value") still shows them while one
// does, so an edit that would be written is never out of sight.
export function anyDirty(params: (Param | undefined)[], drafts: Record<string, string>): boolean {
  return params.some((p) => p !== undefined && isDirty(p, drafts[p.name]));
}

// What the form holds for a param right now: the draft if it's a valid
// number, else the board's value. For previews of unwritten edits.
export function currentNumber(param: Param, drafts: Record<string, string>): number {
  const raw = drafts[param.name];
  if (raw !== undefined && isValidDraft(param, raw) && raw.trim() !== '') return Number(raw.trim());
  return Number(param.value);
}

// ---- functions (out<N>.src >= 32): their params, by section ----

export const FUNCTIONS: readonly string[] = Object.values(SRC_FUNCTIONS);

// `<fn>.<input>.ch` picks a receiver channel; `<fn>.pid.*` are gains; the
// rest are the function's own settings. Names follow the firmware, so a new
// input or gain shows up in the right section without a configurator update.
export type FnSection = 'inputs' | 'pid' | 'general';
export function fnSection(name: string): FnSection {
  if (/^\w+\.\w+\.ch$/.test(name)) return 'inputs';
  if (/^\w+\.pid\./.test(name)) return 'pid';
  return 'general';
}

export function draftValue(param: Param, raw: string): ParamValue {
  return param.kind === 'port' ? raw : Number(raw.trim());
}

export function isDirty(param: Param, raw: string | undefined): boolean {
  return raw !== undefined && raw.trim() !== String(param.value);
}

// ---- writing ----

export interface Edit {
  param: Param;
  value: ParamValue;
}

interface Setter {
  set(param: Param, value: ParamValue): Promise<SetReply>;
}

// Sends edits in order. A min/center/max change can be rejected with `order`
// until another field of the same slot has moved (raising both center and
// max needs max first), so `order` rejections are retried while other
// writes still make progress.
export async function writeEdits(
  client: Setter,
  edits: Edit[],
  { onReply }: { onReply?: (param: Param, reply: SetReply) => void } = {},
): Promise<Map<string, SetReply>> {
  const replies = new Map<string, SetReply>();
  let pending = [...edits];
  for (let pass = 0; pending.length > 0 && pass < 4; pass++) {
    const retry: Edit[] = [];
    let progress = false;
    for (const edit of pending) {
      const reply = await client.set(edit.param, edit.value);
      replies.set(edit.param.name, reply);
      onReply?.(edit.param, reply);
      if (reply.status === 'ok') progress = true;
      else if (reply.code === 'order') retry.push(edit);
    }
    pending = retry;
    if (!progress) break;
  }
  return replies;
}

// True when a written param only takes effect after a reboot.
export function needsReboot(params: Param[], replies: Map<string, SetReply>): boolean {
  return params.some((p) => p.apply === 'reboot' && replies.get(p.name)?.status === 'ok');
}
