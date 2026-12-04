// Live views (helm#71): receiver channels, output pulses, and one card per
// group of the board's catalogue (`cfg fields`). Each page puts the ones
// that belong to it next to its settings; field layout comes from the board.
import type { ReactNode } from 'react';
import { useI18n } from '@/i18n/context.tsx';
import type { Board } from '@/hooks/useBoard.ts';
import type { Live } from '@/hooks/useLive.ts';
import {
  RC_MAX,
  RC_MID,
  RC_MIN,
  formatField,
  isStale,
  rcPercent,
  rxState,
  type FieldGroup,
  type LiveData,
} from '@/lib/live.ts';
import { buildSlots } from '@/lib/model.ts';
import type { Translator } from '@/lib/i18n.ts';
import type { BoardInfo, LiveField, RcFrame } from '@/lib/types.ts';
import { cn } from '@/lib/utils.ts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card.tsx';
import { Badge, Table, TableCell, TableHead, TableRow } from './ui/misc.tsx';
import { fieldLabel, liveGroupLabel, sourceLabel, unitLabel } from './labels.ts';

// Output bars span a little past the usual servo range.
const US_MIN = 800;
const US_MID = 1500;
const US_MAX = 2200;

export function ReceiverLive({ board, live }: { board: Board; live: Live }) {
  return <ReceiverCard board={board} data={live.data} stale={isStale(live.data, 'rc', live.now)} />;
}

export function OutputsLive({ info, board, live }: { info: BoardInfo; board: Board; live: Live }) {
  return <OutputsLiveCard info={info} board={board} data={live.data} stale={isStale(live.data, 'out', live.now)} />;
}

export function FieldCards({ groups, live }: { groups: FieldGroup[]; live: Live }) {
  if (groups.length === 0) return null;
  const stale = isStale(live.data, 'telem', live.now);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {groups.map((g) => (
        <FieldCard key={g.id} group={g} values={live.data.telem} stale={stale} marked={false} />
      ))}
    </div>
  );
}

// One group's live card beside the settings of the same name: "GPS (live)".
export function SettingsFieldCard({ group, live }: { group: FieldGroup; live: Live }) {
  return <FieldCard group={group} values={live.data.telem} stale={isStale(live.data, 'telem', live.now)} marked />;
}

export function LiveCard({
  id,
  title,
  description,
  status,
  stale,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  status?: ReactNode;
  stale: boolean;
  children: ReactNode;
}) {
  const i18n = useI18n();
  return (
    <Card aria-labelledby={`live-${id}`}>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle id={`live-${id}`}>{title}</CardTitle>
          {stale ? <Badge>{i18n.t('live.waiting')}</Badge> : status}
        </div>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className={cn('transition-opacity', stale && 'opacity-50')}>{children}</CardContent>
    </Card>
  );
}

// A horizontal bar filled from `mid` towards `value`, with optional ticks.
export function Bar({
  value,
  min,
  mid,
  max,
  label,
  valueText,
  marks = [],
}: {
  value: number;
  min: number;
  mid: number;
  max: number;
  label: string;
  valueText: string;
  marks?: number[];
}) {
  const pos = (v: number) => ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * 100;
  const a = pos(Math.min(mid, value));
  const b = pos(Math.max(mid, value));
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={valueText}
      className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted"
    >
      <div className="absolute inset-y-0 bg-primary" style={{ left: `${a}%`, width: `${Math.max(b - a, 0.5)}%` }} />
      <div className="absolute inset-y-0 w-px bg-foreground/30" style={{ left: `${pos(mid)}%` }} />
      {marks.map((m, i) => (
        <div key={i} className="absolute inset-y-0 w-0.5 bg-warning" style={{ left: `${pos(m)}%` }} />
      ))}
    </div>
  );
}

function ReceiverCard({ board, data, stale }: { board: Board; data: LiveData; stale: boolean }) {
  const i18n = useI18n();
  const rc = data.rc;
  const usedBy = channelUse(board, i18n);
  const status = rc ? (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <RxPill rc={rc} />
      <span className="text-muted-foreground">{i18n.t('live.rx.lost', { n: i18n.formatNumber(rc.lost) })}</span>
    </div>
  ) : undefined;
  const channels = rc?.ch ?? new Array<number>(16).fill(RC_MID);
  return (
    <LiveCard
      id="rc"
      title={i18n.t('live.rc.title')}
      description={i18n.t('live.rc.help')}
      status={status}
      stale={stale}
    >
      <div className="@container">
        <div className="grid gap-x-8 gap-y-2 @2xl:grid-cols-2">
          {channels.map((raw, i) => {
            const name = i18n.t('src.channel', { n: i + 1 });
            const pct = `${i18n.formatNumber(rcPercent(raw))} %`;
            return (
              <div key={i} className="grid h-6 grid-cols-[6.5rem_1fr_3.5rem] items-center gap-3 text-sm">
                <span className="flex min-w-0 items-baseline gap-1.5">
                  <span className="font-medium">{name}</span>
                  {usedBy[i + 1] && <span className="truncate text-xs text-muted-foreground">{usedBy[i + 1]}</span>}
                </span>
                <Bar value={raw} min={RC_MIN} mid={RC_MID} max={RC_MAX} label={name} valueText={pct} />
                <span className="text-right font-mono tabular-nums" title={String(raw)}>
                  {pct}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </LiveCard>
  );
}

// What each receiver channel drives, so "which stick is CH3?" answers itself:
// output slots fed straight from it, and function inputs (`pitch.mode.ch`).
function channelUse(board: Board, i18n: Translator): Record<number, string> {
  const use: Record<number, string[]> = {};
  const add = (ch: number, what: string) => (use[ch] ??= []).push(what);
  if (board.info) {
    for (const s of buildSlots(board.info, board.params)) if (s.channel) add(s.channel, s.label);
  }
  for (const p of board.params) {
    const m = /^(\w+)\.(\w+)\.ch$/.exec(p.name);
    if (m && typeof p.value === 'number' && p.value >= 1 && p.value <= 16) {
      add(p.value, i18n.t(`live.use.${m[1]}.${m[2]}`, {}, `${m[1]} ${m[2]}`));
    }
  }
  return Object.fromEntries(Object.entries(use).map(([k, v]) => [k, v.join(', ')]));
}

function OutputsLiveCard({
  info,
  board,
  data,
  stale,
}: {
  info: BoardInfo;
  board: Board;
  data: LiveData;
  stale: boolean;
}) {
  const i18n = useI18n();
  const slots = buildSlots(info, board.params);
  const us = i18n.t('unit.us');
  return (
    <LiveCard id="out" title={i18n.t('live.out.title')} description={i18n.t('live.out.help')} stale={stale}>
      <Table>
        <thead>
          <TableRow>
            <TableHead scope="col">{i18n.t('outputs.col.slot')}</TableHead>
            <TableHead scope="col">{i18n.t('outputs.col.source')}</TableHead>
            <TableHead scope="col" className="w-full">
              <span className="sr-only">{i18n.t('live.out.pulse')}</span>
            </TableHead>
            <TableHead scope="col" className="text-right">
              {i18n.t('live.out.pulse')} ({us})
            </TableHead>
          </TableRow>
        </thead>
        <tbody>
          {slots.map((slot) => {
            const v = data.out?.us[slot.index];
            const marks =
              slot.kind === 'function'
                ? slot.fields
                    .filter((p) => p.name.endsWith('.min') || p.name.endsWith('.max'))
                    .map((p) => Number(p.value))
                : [];
            const off = slot.kind === 'off' || v === 0;
            return (
              <TableRow key={slot.index}>
                <TableHead scope="row" className="text-foreground">
                  {slot.label}
                </TableHead>
                <TableCell className="whitespace-nowrap">{sourceLabel(i18n, slot)}</TableCell>
                <TableCell className="align-middle">
                  {off ? (
                    <span className="text-muted-foreground italic">{i18n.t('outputs.off_note')}</span>
                  ) : (
                    <Bar
                      value={v ?? US_MID}
                      min={US_MIN}
                      mid={US_MID}
                      max={US_MAX}
                      marks={marks}
                      label={slot.label}
                      valueText={v === undefined ? '–' : `${i18n.formatNumber(v)} ${us}`}
                    />
                  )}
                </TableCell>
                <TableCell className="text-right font-mono tabular-nums">
                  {v === undefined || off ? '–' : i18n.formatNumber(v)}
                </TableCell>
              </TableRow>
            );
          })}
        </tbody>
      </Table>
    </LiveCard>
  );
}

function FieldCard({
  group,
  values,
  stale,
  marked,
}: {
  group: FieldGroup;
  values: LiveData['telem'];
  stale: boolean;
  marked: boolean;
}) {
  const i18n = useI18n();
  const name = liveGroupLabel(i18n, group.id);
  return (
    <LiveCard id={`g-${group.id}`} title={marked ? i18n.t('live.card', { name }) : name} stale={stale}>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
        {group.fields.map((f) => (
          <FieldRow key={f.name} field={f} value={values?.[f.name]} />
        ))}
      </dl>
    </LiveCard>
  );
}

export function FieldRow({ field: f, value }: { field: LiveField; value: number | null | undefined }) {
  const i18n = useI18n();
  const missing = value === null;
  return (
    <>
      <dt className="text-muted-foreground">{fieldLabel(i18n, f)}</dt>
      <dd className="text-right font-mono tabular-nums" title={missing ? i18n.t('live.no_value') : undefined}>
        {formatField(i18n, f, value)}
        {f.unit && !missing && value !== undefined && (
          <span className="ml-1 text-muted-foreground">{unitLabel(i18n, f.unit)}</span>
        )}
      </dd>
    </>
  );
}

// Receiving / failsafe / no frames, as `diag rx` tells them apart.
export function RxPill({ rc }: { rc: RcFrame }) {
  const i18n = useI18n();
  const state = rxState(rc);
  return (
    <span
      className={cn(
        'rounded-md px-2 py-0.5 text-xs font-medium',
        state === 'ok' && 'bg-success/15 text-success',
        state === 'failsafe' && 'bg-warning/20 text-foreground',
        state === 'no_frames' && 'bg-destructive/15 text-destructive',
      )}
    >
      {state === 'no_frames'
        ? i18n.t('live.rx.no_frames', {
            s: i18n.formatNumber(Math.round(rc.age / 100) / 10),
          })
        : i18n.t(`live.rx.${state}`)}
    </span>
  );
}
