// A function's page (Pitch, ...): everything that makes it work in one place.
// Inputs (which receiver channels drive it), the outputs it drives with a
// preview of their response, its PID gains, and what it reports live.
// Sections come from param names (model.ts fnSection), not from a list here.
import { useI18n } from '@/i18n/context.tsx';
import type { Board } from '@/hooks/useBoard.ts';
import type { Live } from '@/hooks/useLive.ts';
import { RC_MAX, RC_MID, RC_MIN, formatField, isStale, rcPercent, uptime } from '@/lib/live.ts';
import { buildSlots, currentNumber, fnSection, groupOf, type Slot } from '@/lib/model.ts';
import type { LiveField, Param } from '@/lib/types.ts';
import { cn } from '@/lib/utils.ts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card.tsx';
import { Alert } from './ui/misc.tsx';
import { ParamField, SlotTrimTable } from './Sections.tsx';
import { Bar, FieldRow, LiveCard, RxPill } from './Live.tsx';
import { fieldLabel, paramLabel, unitLabel } from './labels.ts';
import { failsafeText } from './FailsafePage.tsx';

export function FunctionPage({ fn, board, live, showHidden }: { fn: string; board: Board; live: Live; showHidden: boolean }) {
  const i18n = useI18n();
  const info = board.info;
  if (!info) return null;
  const name = i18n.t(`src.function.${fn}`, {}, fn);
  const params = board.params.filter((p) => groupOf(p.name) === fn && (showHidden || !p.hidden));
  const of = (s: string) => params.filter((p) => fnSection(p.name) === s);
  const slots = buildSlots(info, board.params, board.drafts).filter((s) => s.src === fn);
  const offered = new Set(info.stream ?? []);
  const general = of('general');
  return (
    <>
      {live.error && <Alert variant="destructive">{i18n.t(live.error)}</Alert>}
      {(offered.has('rc') || offered.has('telem')) && (
        <LiveCheck fn={fn} name={name} inputs={of('inputs')} slots={slots} board={board} live={live} />
      )}
      {of('inputs').length > 0 && (
        <Section id="inputs" title={i18n.t('fn.inputs')} help={i18n.t('fn.inputs.help', { fn: name })}>
          {of('inputs').map((p) => (
            <ParamField key={p.name} param={p} board={board} />
          ))}
        </Section>
      )}
      <Section id="outputs" title={i18n.t('fn.outputs')} help={i18n.t('fn.outputs.help', { fn: name })}>
        {slots.length === 0 ? (
          <p className="text-sm text-muted-foreground">{i18n.t('fn.outputs.none', { fn: name })}</p>
        ) : (
          <div className="flex flex-col gap-6">
            <SlotTrimTable slots={slots} board={board} />
            <FailsafeNote slots={slots} />
            <div>
              <h4 className="text-sm font-medium">{i18n.t('fn.preview')}</h4>
              <p className="mb-3 text-xs text-muted-foreground">{i18n.t('fn.preview.help')}</p>
              <div className="grid gap-4 sm:grid-cols-2">
                {slots.map((s) => (
                  <ResponsePreview key={s.index} fn={fn} slot={s} board={board} live={live} />
                ))}
              </div>
            </div>
          </div>
        )}
      </Section>
      <Section id="pid" title={i18n.t('fn.pid')} help={of('pid').length > 0 ? i18n.t('fn.pid.help') : undefined}>
        {of('pid').length === 0 ? (
          <p className="text-sm text-muted-foreground">{i18n.t('fn.pid.none', { fn: name })}</p>
        ) : (
          of('pid').map((p) => <ParamField key={p.name} param={p} board={board} />)
        )}
      </Section>
      {general.length > 0 && (
        <Section id="general" title={i18n.t('fn.general')}>
          {general.map((p) => (
            <ParamField key={p.name} param={p} board={board} />
          ))}
        </Section>
      )}
    </>
  );
}

function Section({ id, title, help, children }: { id: string; title: string; help?: string; children: React.ReactNode }) {
  return (
    <Card aria-labelledby={`fn-${id}`}>
      <CardHeader>
        <CardTitle id={`fn-${id}`}>{title}</CardTitle>
        {help && <CardDescription>{help}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

// ---- live check: transmitter on, flip the switches, watch the board follow ----

// Everything here is what the board reports, using its written settings (a
// changed input channel applies after a restart), so it shows what the
// firmware really does, not what the configurator expects.
function LiveCheck({
  fn,
  name,
  inputs,
  slots,
  board,
  live,
}: {
  fn: string;
  name: string;
  inputs: Param[];
  slots: Slot[];
  board: Board;
  live: Live;
}) {
  const i18n = useI18n();
  const rc = live.data.rc;
  const telem = live.data.telem;
  const telemStale = isStale(live.data, 'telem', live.now);
  const fields = live.fields.filter((f) => f.group === fn);
  const modeField = fields.find((f) => f.name === `${fn}.mode` && f.kind === 'enum');
  const rest = fields.filter((f) => f !== modeField);
  const offered = new Set(board.info?.stream ?? []);
  return (
    <LiveCard
      id={`check-${fn}`}
      title={i18n.t('fn.live')}
      description={i18n.t('fn.live.help', { fn: name })}
      status={rc ? <RxPill rc={rc} up={uptime(live.data, live.now)} /> : undefined}
      stale={isStale(live.data, 'rc', live.now) && telemStale}
    >
      <div className="grid grid-cols-[minmax(7rem,11rem)_1fr_4.5rem] items-center gap-x-3 gap-y-3 text-sm">
        {modeField && (
          <>
            <span className="font-medium">{fieldLabel(i18n, modeField)}</span>
            <ModeSwitch field={modeField} value={telem?.[modeField.name]} stale={telemStale} />
            <span />
          </>
        )}
        {offered.has('rc') && inputs.map((p) => <ChannelRow key={p.name} param={p} live={live} />)}
        {offered.has('out') && slots.map((s) => <OutputRow key={s.index} slot={s} live={live} />)}
      </div>
      {rest.length > 0 && (
        <dl className="mt-4 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 border-t pt-3 text-sm">
          {rest.map((f) => (
            <FieldRow key={f.name} field={f} value={telem?.[f.name]} />
          ))}
        </dl>
      )}
    </LiveCard>
  );
}

// The board's mode as a switch: every position, the current one lit.
function ModeSwitch({ field, value, stale }: { field: LiveField; value: number | null | undefined; stale: boolean }) {
  const i18n = useI18n();
  const current = value == null ? null : formatField(i18n, field, value);
  return (
    <div className={cn('flex flex-wrap items-center gap-3', stale && 'opacity-50')}>
      <div aria-hidden="true" className="flex w-fit overflow-hidden rounded-md border">
        {(field.choices ?? []).map(([v]) => (
          <span
            key={v}
            className={cn(
              'border-l px-3 py-1 text-xs font-medium transition-colors first:border-l-0',
              value === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground',
            )}
          >
            {formatField(i18n, field, v)}
          </span>
        ))}
      </div>
      <span className="sr-only" aria-live="polite">
        {current ?? '–'}
      </span>
    </div>
  );
}

function ChannelRow({ param, live }: { param: Param; live: Live }) {
  const i18n = useI18n();
  const label = paramLabel(i18n, param);
  const ch = Number(param.value);
  if (!(ch >= 1 && ch <= 16)) {
    return (
      <>
        <span className="text-muted-foreground">{label}</span>
        <span className="text-muted-foreground italic">{i18n.t('src.none')}</span>
        <span />
      </>
    );
  }
  const raw = live.data.rc?.ch[ch - 1];
  const pct = raw === undefined ? '–' : `${i18n.formatNumber(rcPercent(raw))} %`;
  const chName = i18n.t('src.channel', { n: ch });
  return (
    <>
      <span className="text-muted-foreground">
        {label} <span className="text-xs">({chName})</span>
      </span>
      <Bar value={raw ?? RC_MID} min={RC_MIN} mid={RC_MID} max={RC_MAX} label={`${label}, ${chName}`} valueText={pct} />
      <span className="text-right font-mono tabular-nums">{pct}</span>
    </>
  );
}

// An output's pulse around its own center, with its min and max marked.
function OutputRow({ slot, live }: { slot: Slot; live: Live }) {
  const i18n = useI18n();
  const written = (f: string, fallback: number) => {
    const p = slot.fields.find((x) => x.name === `out${slot.index}.${f}`);
    return p ? Number(p.value) : fallback;
  };
  const us = live.data.out?.us[slot.index];
  const unit = unitLabel(i18n, 'us');
  const text = us === undefined ? '–' : `${i18n.formatNumber(us)} ${unit}`;
  const label = i18n.t('fn.live.output', { slot: slot.label });
  return (
    <>
      <span className="text-muted-foreground">{label}</span>
      <Bar
        value={us ?? written('center', 1500)}
        min={800}
        mid={written('center', 1500)}
        max={2200}
        marks={[written('min', 1000), written('max', 2000)]}
        label={label}
        valueText={text}
      />
      <span className="text-right font-mono tabular-nums">{text}</span>
    </>
  );
}

// ---- preview: output pulse against target input ----

const W = 320;
const H = 200;
const PAD = { l: 44, r: 10, t: 10, b: 30 };
const US_LO = 800;
const US_HI = 2200;
const x = (pct: number) => PAD.l + ((pct + 100) / 200) * (W - PAD.l - PAD.r);
const y = (us: number) => PAD.t + ((US_HI - Math.max(US_LO, Math.min(US_HI, us))) / (US_HI - US_LO)) * (H - PAD.t - PAD.b);

// Same mapping as helm lib/output: -100 % -> min, 0 -> center, +100 % -> max,
// mirrored when reversed.
function curve(t: { min: number; center: number; max: number; reversed: boolean }): string {
  const [lo, hi] = t.reversed ? [t.max, t.min] : [t.min, t.max];
  return `${x(-100)},${y(lo)} ${x(0)},${y(t.center)} ${x(100)},${y(hi)}`;
}

function ResponsePreview({ fn, slot, board, live }: { fn: string; slot: Slot; board: Board; live: Live }) {
  const i18n = useI18n();
  const field = (f: string) => slot.fields.find((p) => p.name === `out${slot.index}.${f}`);
  const read = (f: string, drafts: Record<string, string>, fallback: number) => {
    const p = field(f);
    return p ? currentNumber(p, drafts) : fallback;
  };
  const trims = (drafts: Record<string, string>) => ({
    min: read('min', drafts, 1000),
    center: read('center', drafts, 1500),
    max: read('max', drafts, 2000),
    reversed: read('reversed', drafts, 0) === 1,
  });
  const now = trims(board.drafts);
  const saved = trims({});
  const changed = JSON.stringify(now) !== JSON.stringify(saved);

  // Where the board is: the target channel's position and this output's pulse.
  const target = board.params.find((p) => p.name === `${fn}.target.ch`);
  const ch = target ? currentNumber(target, {}) : 0; // the board uses the written channel
  const raw = ch >= 1 && ch <= 16 ? live.data.rc?.ch[ch - 1] : undefined;
  const us = live.data.out?.us[slot.index];
  const fresh = !isStale(live.data, 'rc', live.now) && !isStale(live.data, 'out', live.now);
  const dot = fresh && raw !== undefined && us !== undefined && us > 0 ? { px: x(rcPercent(raw)), py: y(us) } : null;

  const label = i18n.t('fn.preview.label', { slot: slot.label });
  return (
    <figure className="rounded-lg border p-3">
      <figcaption className="mb-1 flex items-center justify-between text-sm font-medium">
        {slot.label}
        {changed && (
          <span className="flex items-center gap-3 text-xs font-normal text-muted-foreground">
            <span className="flex items-center gap-1">
              <svg width="16" height="4" aria-hidden="true">
                <line x1="0" y1="2" x2="16" y2="2" className="stroke-primary" strokeWidth="2" />
              </svg>
              {i18n.t('fn.preview.draft')}
            </span>
            <span className="flex items-center gap-1">
              <svg width="16" height="4" aria-hidden="true">
                <line x1="0" y1="2" x2="16" y2="2" className="stroke-muted-foreground" strokeWidth="2" strokeDasharray="3 3" />
              </svg>
              {i18n.t('fn.preview.saved')}
            </span>
          </span>
        )}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="w-full text-[10px]">
        {[1000, 1500, 2000].map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="stroke-border" />
            <text x={PAD.l - 6} y={y(v)} dy="0.32em" textAnchor="end" className="fill-muted-foreground font-mono">
              {i18n.formatNumber(v)}
            </text>
          </g>
        ))}
        {[-100, 0, 100].map((v) => (
          <g key={v}>
            <line x1={x(v)} x2={x(v)} y1={PAD.t} y2={H - PAD.b} className="stroke-border" />
            <text x={x(v)} y={H - PAD.b + 14} textAnchor="middle" className="fill-muted-foreground font-mono">
              {i18n.formatNumber(v)}
            </text>
          </g>
        ))}
        <text x={(PAD.l + W - PAD.r) / 2} y={H - 2} textAnchor="middle" className="fill-muted-foreground">
          {i18n.t('fn.preview.x')}
        </text>
        {changed && (
          <polyline points={curve(saved)} fill="none" className="stroke-muted-foreground" strokeWidth="1.5" strokeDasharray="4 4" />
        )}
        <polyline points={curve(now)} fill="none" className="stroke-primary" strokeWidth="2" />
        {dot && <circle cx={dot.px} cy={dot.py} r="4.5" className="fill-warning stroke-card" strokeWidth="1.5" />}
      </svg>
    </figure>
  );
}

// What this function's outputs do on signal loss, set on the Failsafe page.
function FailsafeNote({ slots }: { slots: Slot[] }) {
  const i18n = useI18n();
  const list = slots
    .map((s) => {
      const t = failsafeText(i18n, s);
      return t && `${s.label} ${t}`;
    })
    .filter(Boolean)
    .join(', ');
  if (!list) return null;
  return (
    <p className="text-sm text-muted-foreground">
      {i18n.t('fn.failsafe', { list })}{' '}
      <a href="#failsafe" className="underline underline-offset-2 hover:text-foreground">
        {i18n.t('fn.failsafe.link')}
      </a>
    </p>
  );
}
