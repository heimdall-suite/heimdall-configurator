// Failsafe (helm#66): what every output does when its source has nothing
// valid, the receiver's signal lost or in failsafe. One table for all
// outputs, a live test (turn the transmitter off and watch), and what the
// functions do. The board's settings are out<N>.fs and out<N>.fs_value.
import { useI18n } from '@/i18n/context.tsx';
import type { Board } from '@/hooks/useBoard.ts';
import type { Live } from '@/hooks/useLive.ts';
import { isStale, rxState, uptime } from '@/lib/live.ts';
import { FUNCTIONS, anyDirty, buildSlots, currentNumber, type Slot } from '@/lib/model.ts';
import type { Translator } from '@/lib/i18n.ts';
import type { Param } from '@/lib/types.ts';
import { cn } from '@/lib/utils.ts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card.tsx';
import { Alert, Table, TableCell, TableHead, TableRow } from './ui/misc.tsx';
import { ParamCell } from './Sections.tsx';
import { Bar, LiveCard, RxPill } from './Live.tsx';
import { choiceLabel, sourceLabel, unitLabel } from './labels.ts';

const FS_VALUE = 2; // out<N>.fs: 0 hold, 1 no pulses, 2 set value

const fsParams = (slot: Slot) => ({
  fs: slot.fields.find((p) => p.name === `out${slot.index}.fs`),
  value: slot.fields.find((p) => p.name === `out${slot.index}.fs_value`),
});

// "Hold", "No pulses", "Set value 1100 µs": what a slot's written setting does.
export function failsafeText(i18n: Translator, slot: Slot): string | null {
  const { fs, value } = fsParams(slot);
  if (!fs) return null;
  const v = Number(fs.value);
  const label = choiceLabel(i18n, fs, v, fs.choices?.find(([c]) => c === v)?.[1] ?? String(v));
  return v === FS_VALUE && value ? `${label} ${i18n.formatNumber(Number(value.value))} ${unitLabel(i18n, 'us')}` : label;
}

export function FailsafePage({ board, live }: { board: Board; live: Live }) {
  const i18n = useI18n();
  const info = board.info;
  if (!info) return null;
  const slots = buildSlots(info, board.params, board.drafts);
  const offered = new Set(info.stream ?? []);
  const functions = FUNCTIONS.filter((fn) => slots.some((s) => s.src === fn) && i18n.has(`fs.fn.${fn}`));
  return (
    <>
      {live.error && <Alert variant="destructive">{i18n.t(live.error)}</Alert>}
      {offered.has('rc') && offered.has('out') && <FailsafeTest slots={slots} board={board} live={live} />}
      <Card aria-labelledby="fs-outputs">
        <CardHeader>
          <CardTitle id="fs-outputs">{i18n.t('fs.out.title')}</CardTitle>
          <CardDescription>{i18n.t('fs.out.help')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Alert variant="warning">{i18n.t('fs.throttle')}</Alert>
          <Table>
            <thead>
              <TableRow>
                <TableHead scope="col">{i18n.t('outputs.col.slot')}</TableHead>
                <TableHead scope="col">{i18n.t('outputs.col.source')}</TableHead>
                <TableHead scope="col">{i18n.t('fs.col.action')}</TableHead>
                <TableHead scope="col">
                  {i18n.t('fs.col.value')} <span className="font-normal">({unitLabel(i18n, 'us')})</span>
                </TableHead>
              </TableRow>
            </thead>
            <tbody>
              {slots.map((slot) => (
                <FailsafeRow key={slot.index} slot={slot} board={board} />
              ))}
            </tbody>
          </Table>
        </CardContent>
      </Card>
      {functions.length > 0 && (
        <Card aria-labelledby="fs-functions">
          <CardHeader>
            <CardTitle id="fs-functions">{i18n.t('fs.fn.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-2 text-sm">
              {functions.map((fn) => (
                <li key={fn}>
                  <span className="font-medium">{i18n.t(`src.function.${fn}`, {}, fn)}:</span> {i18n.t(`fs.fn.${fn}`)}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </>
  );
}

function FailsafeRow({ slot, board }: { slot: Slot; board: Board }) {
  const i18n = useI18n();
  const { fs, value } = fsParams(slot);
  const muted = (text: string, span = 1) => (
    <TableCell colSpan={span} className="align-middle text-muted-foreground italic">
      {text}
    </TableCell>
  );
  return (
    <TableRow>
      <TableHead scope="row" className="text-foreground">
        {slot.label}
      </TableHead>
      <TableCell className="align-middle whitespace-nowrap">{sourceLabel(i18n, slot)}</TableCell>
      {slot.kind === 'off' && !anyDirty([fs, value], board.drafts) ? (
        muted(i18n.t('fs.off'), 2)
      ) : (
        <>
          <ParamCell param={fs} board={board} />
          {fs && value && (currentNumber(fs, board.drafts) === FS_VALUE || anyDirty([value], board.drafts)) ? (
            <ValueCell param={value} slot={slot} board={board} />
          ) : (
            muted(i18n.t('fs.value.unused'))
          )}
        </>
      )}
    </TableRow>
  );
}

// The pulse for "set value". On a function output the board keeps it within
// that output's min..max; say so, since it's easy to set one outside.
function ValueCell({ param, slot, board }: { param: Param; slot: Slot; board: Board }) {
  const i18n = useI18n();
  const range = (f: string) => {
    const p = slot.fields.find((x) => x.name === `out${slot.index}.${f}`);
    return p ? currentNumber(p, board.drafts) : null;
  };
  const [min, max] = [range('min'), range('max')];
  const v = currentNumber(param, board.drafts);
  const clamped = slot.kind === 'function' && min !== null && max !== null && (v < min || v > max);
  return (
    <TableCell>
      <ParamCell param={param} board={board} />
      {clamped && (
        <p className="mt-1 text-xs text-muted-foreground">
          {i18n.t('fs.value.clamped', { min: i18n.formatNumber(min), max: i18n.formatNumber(max) })}
        </p>
      )}
    </TableCell>
  );
}

// Turn the transmitter off and watch: the status changes and every output
// goes to its failsafe. All from the board, with its written settings.
function FailsafeTest({ slots, board, live }: { slots: Slot[]; board: Board; live: Live }) {
  const i18n = useI18n();
  const rc = live.data.rc;
  const lost = rc ? rxState(rc) !== 'ok' : false;
  const up = uptime(live.data, live.now);
  const shown = slots.filter((s) => s.kind !== 'off');
  // The written source, not an unwritten choice: that's what the board runs.
  const written = buildSlots(board.info!, board.params);
  return (
    <LiveCard
      id="fs-test"
      title={i18n.t('fs.check')}
      description={i18n.t('fs.check.help')}
      status={rc ? <RxPill rc={rc} up={up} /> : undefined}
      stale={isStale(live.data, 'rc', live.now)}
    >
      <p
        className={cn(
          'mb-4 rounded-md px-3 py-2 text-sm',
          lost ? 'bg-warning/20 text-foreground' : 'bg-success/10 text-muted-foreground',
        )}
        aria-live="polite"
      >
        {i18n.t(lost ? 'fs.now.lost' : 'fs.now.ok')}
      </p>
      <div className="grid grid-cols-[minmax(7rem,11rem)_1fr_6rem] items-center gap-x-3 gap-y-3 text-sm">
        {shown.map((s) => {
          const w = written.find((x) => x.index === s.index) ?? s;
          const us = live.data.out?.us[s.index];
          const { fs, value } = fsParams(w);
          const mark = fs && value && Number(fs.value) === FS_VALUE ? [Number(value.value)] : [];
          const label = `${s.label} · ${sourceLabel(i18n, w)}`;
          const text = us === undefined ? '–' : us === 0 ? i18n.t('fs.live.nopulse') : `${i18n.formatNumber(us)} ${unitLabel(i18n, 'us')}`;
          return (
            <div key={s.index} className="contents">
              <span className="text-muted-foreground">
                {label}
                <span className="block text-xs">{failsafeText(i18n, w)}</span>
              </span>
              {us === 0 ? (
                <span className="h-2.5 rounded-full border border-dashed" aria-hidden="true" />
              ) : (
                <Bar value={us ?? 1500} min={800} mid={1500} max={2200} marks={mark} label={label} valueText={text} />
              )}
              <span className="text-right font-mono tabular-nums">{text}</span>
            </div>
          );
        })}
      </div>
    </LiveCard>
  );
}
