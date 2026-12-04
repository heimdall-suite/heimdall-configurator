// The configurator's pages: one per area of the board, plus one per function
// (Pitch, ...), each holding that area's settings and its live view side by
// side ("move the stick, see the channel" next to the receiver settings).
// Params land on a page by their group (model.ts); live field groups
// (`cfg fields`) land on the page whose params share their name, so `gps`
// values sit with the GPS settings, and everything else goes to Telemetry.
import { FUNCTIONS, buildSlots, groupOf, isDirty, isFailsafeParam, type GroupId } from './model.ts';
import { groupFields, type FieldGroup } from './live.ts';
import type { BoardInfo, LiveField, Param } from './types.ts';

type AreaId = 'receiver' | 'outputs' | 'failsafe' | 'sensors' | 'telemetry' | 'other';
export type PageId = AreaId | `fn-${string}`;

export interface PageDef {
  id: PageId;
  params: string[]; // param groups shown here, in this order
  outputs?: boolean; // the output slot table
  failsafe?: boolean; // out<N>.fs/fs_value, per output
  stream: string[]; // fast stream groups the page shows (telem comes on every page)
}

const AREAS: readonly PageDef[] = [
  { id: 'receiver', params: ['input'], stream: ['rc'] },
  { id: 'outputs', params: ['servo'], outputs: true, stream: ['out'] },
  { id: 'failsafe', params: [], failsafe: true, stream: ['rc', 'out'] }, // the test needs both
  { id: 'sensors', params: ['gps', 'mag', 'imu', 'att'], stream: [] },
  { id: 'telemetry', params: ['telemetry', 'battery'], stream: [] },
  { id: 'other', params: ['other'], stream: [] },
];

export const DEFAULT_PAGE: PageId = 'outputs';

export const fnPage = (fn: string): PageId => `fn-${fn}`;
export const fnOfPage = (page: PageId): string | null => (page.startsWith('fn-') ? page.slice(3) : null);

// Nav order: the areas, with the function pages after Outputs (Failsafe
// follows them: it covers every output and function).
function allPages(): PageDef[] {
  const fns: PageDef[] = FUNCTIONS.map((fn) => ({ id: fnPage(fn), params: [fn], stream: ['rc', 'out'] }));
  return [...AREAS.slice(0, 2), ...fns, ...AREAS.slice(2)];
}

export function isPageId(s: string): s is PageId {
  return allPages().some((p) => p.id === s);
}

export function pageDef(id: PageId): PageDef {
  return allPages().find((p) => p.id === id) ?? AREAS[1];
}

// Which page a param is edited on. A function's output trims stay on Outputs
// (the function page shows them too, but they're counted once).
export function pageOfParam(name: string): PageId {
  const g: GroupId | 'outputs' = groupOf(name);
  if (isFailsafeParam(name)) return 'failsafe';
  if (g === 'outputs') return 'outputs';
  return allPages().find((p) => p.params.includes(g))?.id ?? 'other';
}

// The settings group a live field group belongs with, where the names
// differ: the firmware streams `attitude`, its settings are `att.*`.
const FIELD_SETTINGS: Record<string, string> = { attitude: 'att' };
export const settingsGroupOf = (group: string): string => FIELD_SETTINGS[group] ?? group;

// Which page shows a live field group.
export function pageOfFieldGroup(group: string): PageId {
  const settings = settingsGroupOf(group);
  return allPages().find((p) => p.params.includes(settings))?.id ?? 'telemetry';
}

export function pageFieldGroups(page: PageId, fields: LiveField[]): FieldGroup[] {
  return groupFields(fields).filter((g) => pageOfFieldGroup(g.id) === page);
}

// Stream groups to subscribe while `page` is shown: its own fast groups, plus
// telem (5 Hz, cheap) so its field cards fill in. Only what the board offers.
export function pageStream(page: PageId, offered: string[] = []): string[] {
  const own = pageDef(page).stream;
  return offered.filter((g) => own.includes(g) || g === 'telem');
}

// Rates other than the defaults (live.ts RATES). A function page checks the
// mode switch against the board's reported mode, which comes with telem:
// 10 Hz keeps that within ~100 ms of the channel bars. Sensors has the
// horizon, which needs 10 Hz to move smoothly.
export function pageRates(page: PageId): Record<string, number> {
  return fnOfPage(page) || page === 'sensors' ? { telem: 10 } : {};
}

// Pages with something on them for this board, in nav order. Before the
// field catalogue is known, Telemetry shows whenever the board streams telem.
// A function shows when it has params, drives an output, or reports values.
export function visiblePages(
  info: BoardInfo,
  params: Param[],
  fields: LiveField[],
  { showHidden = false, drafts = {} as Record<string, string> } = {},
): PageId[] {
  const offered = new Set(info.stream ?? []);
  const shown = params.filter((p) => showHidden || !p.hidden);
  const driven = new Set(buildSlots(info, params, drafts).map((s) => s.src));
  return allPages()
    .filter((p) => {
      if (p.outputs && info.servos > 0) return true;
      if (p.failsafe) return params.some((x) => isFailsafeParam(x.name)); // firmware before helm#66: none
      if (p.stream.length > 0 && !fnOfPage(p.id) && p.stream.some((g) => offered.has(g))) return true;
      if (shown.some((x) => pageOfParam(x.name) === p.id)) return true;
      const fn = fnOfPage(p.id);
      if (fn && driven.has(fn)) return true;
      if (!offered.has('telem')) return false;
      if (p.id === 'telemetry' && fields.length === 0) return true;
      return pageFieldGroups(p.id, fields).length > 0;
    })
    .map((p) => p.id);
}

// Unwritten edits per page, for the nav.
export function dirtyByPage(params: Param[], drafts: Record<string, string>): Partial<Record<PageId, number>> {
  const out: Partial<Record<PageId, number>> = {};
  for (const p of params) {
    if (!isDirty(p, drafts[p.name])) continue;
    const page = pageOfParam(p.name);
    out[page] = (out[page] ?? 0) + 1;
  }
  return out;
}
