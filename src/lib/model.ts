// Board-agnostic view model: groups the params a board reports and applies
// edits. Nothing here knows limits or allowed values; those come from the
// firmware's `cfg params` metadata, and the board has the final say.
import type { BoardInfo, Param, ParamValue, SetReply } from './types.ts';

const OUT_RE = /^out(\d+)\.(min|center|max|reversed)$/;
const UINT32_MAX = 4294967295;

// Display order of groups. Params with an unknown prefix land in `other`,
// so new firmware params show up without a configurator update.
export const GROUP_ORDER = ['servo', 'input', 'telemetry', 'gps', 'mag', 'other'] as const;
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

export interface Slot {
  index: number;
  label: string;
  src: string;
  passthrough: boolean;
  channel: number | null;
  fields: Param[];
}

// Output slots that physically exist on this board, with their params.
export function buildSlots(info: BoardInfo, params: Param[]): Slot[] {
  const byName = new Map(params.map((p) => [p.name, p]));
  return info.slots.slice(0, info.servos).map((slot) => {
    const passthrough = /^ch\d+$/.test(slot.src);
    return {
      index: slot.i,
      label: slot.label,
      src: slot.src,
      passthrough,
      channel: passthrough ? Number(slot.src.slice(2)) : null,
      fields: (['min', 'center', 'max', 'reversed'] as const)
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

export function isValidDraft(param: Param, raw: string): boolean {
  return param.kind === 'number' ? /^\d+$/.test(raw.trim()) : true;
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
