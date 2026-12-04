// Localized labels for things the firmware names in English.
import { fieldKey, srcName, type Slot } from '@/lib/model.ts';
import type { Translator } from '@/lib/i18n.ts';
import type { LiveField, Param, SetReply } from '@/lib/types.ts';

export function paramLabel(i18n: Translator, p: Param): string {
  return i18n.t(`param.${fieldKey(p.name)}`, {}, p.name);
}

export function paramHelp(i18n: Translator, p: Param): string | null {
  const key = `param.${fieldKey(p.name)}.help`;
  return i18n.has(key) ? i18n.t(key) : null;
}

export function unitLabel(i18n: Translator, unit: string): string {
  return i18n.t(`unit.${unit}`, {}, unit);
}

// Firmware choice labels are English; translate by param + value where a key
// exists (all `*.source` params share one set), else keep the firmware's.
export function choiceLabel(i18n: Translator, p: Param, value: number, fwLabel: string): string {
  const own = `choice.${p.name}.${value}`;
  if (i18n.has(own)) return i18n.t(own);
  const shared = `choice.${fieldKey(p.name)}.${value}`; // out<N>.fs -> choice.out.fs.<v>
  if (i18n.has(shared)) return i18n.t(shared);
  if (p.name.endsWith('.source')) return i18n.t(`choice.source.${value}`, {}, fwLabel);
  // Routing (helm#72): `out<N>.src` and function-input `<fn>.<input>.ch`.
  const isSrc = /^out\d+\.src$/.test(p.name);
  if (isSrc || p.name.endsWith('.ch')) {
    if (value === 0) return i18n.t(isSrc ? 'src.off' : 'src.none');
    if (value >= 1 && value <= 16) return i18n.t('src.channel', { n: value });
    return i18n.t(`src.function.${srcName(value)}`, {}, fwLabel);
  }
  return fwLabel;
}

export function portLabel(i18n: Translator, letter: string): string {
  return letter === 'none' ? i18n.t('port.none') : i18n.t('port.letter', { letter: letter.toUpperCase() });
}

export function sourceLabel(i18n: Translator, slot: Slot): string {
  if (slot.kind === 'off') return i18n.t('src.off');
  return slot.kind === 'channel'
    ? i18n.t('src.channel', { n: slot.channel ?? '?' })
    : i18n.t(`src.function.${slot.src}`, {}, slot.src);
}

// The board's status/code -> a localized message (helm .docs/cli.md, "Status and codes").
export function replyText(i18n: Translator, p: Param, reply: SetReply): string {
  if (reply.status === 'ok') return i18n.t('field.saved');
  const code = reply.code ?? reply.status;
  if (code === 'range' && reply.min != null && reply.max != null) {
    const args = { min: i18n.formatNumber(reply.min), max: i18n.formatNumber(reply.max) };
    return p.unit ? i18n.t('error.range.unit', { ...args, unit: unitLabel(i18n, p.unit) }) : i18n.t('error.range', args);
  }
  return i18n.t(`error.${code}`, {}, i18n.t('error.generic', { code }));
}

// Live values (helm#71 `cfg fields`): the board's names, translated where a
// key exists, so a field new firmware adds shows up untranslated, not missing.
export function fieldLabel(i18n: Translator, f: LiveField): string {
  return i18n.t(`live.field.${f.name}`, {}, f.name);
}

export function liveGroupLabel(i18n: Translator, group: string): string {
  return i18n.t(`live.group.${group}`, {}, group);
}

// Nav and heading name of a page: a function page is named after its function.
export function pageLabel(i18n: Translator, page: string): string {
  if (page.startsWith('fn-')) return i18n.t(`src.function.${page.slice(3)}`, {}, page.slice(3));
  if (page.startsWith('sensor-')) return i18n.t(`page.sensor.${page.slice(7)}`, {}, page.slice(7));
  return i18n.t(`page.${page}`);
}
