// Artificial horizon for the attitude estimator (helm#49): a round
// instrument whose sky and ground roll and pitch behind a fixed symbol.
// Signs as the firmware's: pitch bow up positive, roll right side down
// positive. Drawn here (no dependency), with fixed instrument colours in
// both themes, like a real gauge.
import { useId } from 'react';
import { useI18n } from '@/i18n/context.tsx';
import type { Live } from '@/hooks/useLive.ts';
import { isStale, type FieldGroup } from '@/lib/live.ts';
import { C, R, PX_PER_DEG, horizonTransform } from '@/lib/horizon.ts';
import { cn } from '@/lib/utils.ts';
import { FieldRow, LiveCard } from './Live.tsx';
import { liveGroupLabel } from './labels.ts';

const LADDER = [-50, -40, -30, -20, -10, -5, 5, 10, 20, 30, 40, 50];
const LADDER_R = R - 18; // inside the roll marks and the pointer
const ROLL_MARKS = [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60];

export function Horizon({ pitch, roll, className }: { pitch: number | null; roll: number | null; className?: string }) {
  const i18n = useI18n();
  const known = pitch !== null && roll !== null;
  const deg = (v: number) => `${i18n.formatNumber(Math.round(v * 10) / 10)}°`;
  const label = known ? i18n.t('horizon.label', { pitch: deg(pitch), roll: deg(roll) }) : i18n.t('horizon.settling');
  const id = useId();
  const motion = cn(
    'motion-safe:transition-transform motion-safe:duration-100 motion-safe:ease-linear',
    !known && 'opacity-40',
  );
  // Units of the view box: transform-box view-box makes 1px one unit there.
  const style = {
    transform: horizonTransform(known ? pitch : 0, known ? roll : 0),
    transformBox: 'view-box',
    transformOrigin: `${C}px ${C}px`,
  } as const;
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label={label} className={cn('block', className)}>
      <defs>
        <clipPath id={`${id}-window`}>
          <circle cx={C} cy={C} r={R} />
        </clipPath>
        {/* The ladder stays clear of the roll scale. */}
        <clipPath id={`${id}-ladder`}>
          <circle cx={C} cy={C} r={LADDER_R} />
        </clipPath>
      </defs>
      <circle cx={C} cy={C} r={98} fill="#1f2328" stroke="#5b636d" strokeWidth={1.5} />
      <g clipPath={`url(#${id}-window)`}>
        <g style={style} className={motion}>
          <rect x={-200} y={-400} width={600} height={400 + C} fill="#3a86c8" />
          <rect x={-200} y={C} width={600} height={500} fill="#8b5a2b" />
          <line x1={-200} y1={C} x2={400} y2={C} stroke="#fff" strokeWidth={1.5} />
          {ROLL_MARKS.map((d) => (
            <line
              key={d}
              x1={C}
              y1={C - R}
              x2={C}
              y2={C - R + (d % 30 === 0 ? 12 : 7)}
              stroke="#fff"
              strokeWidth={d === 0 ? 2.5 : 1.5}
              transform={`rotate(${d} ${C} ${C})`}
            />
          ))}
        </g>
      </g>
      <g clipPath={`url(#${id}-ladder)`}>
        <g style={style} className={motion}>
          {LADDER.map((d) => {
            const y = C - d * PX_PER_DEG;
            const half = d % 10 === 0 ? 22 : 10;
            return (
              <g key={d} stroke="#fff" fill="#fff" strokeWidth={1.2}>
                <line x1={C - half} y1={y} x2={C + half} y2={y} />
                {d % 10 === 0 && (
                  <>
                    <text x={C - half - 4} y={y + 3} fontSize={9} textAnchor="end" stroke="none">
                      {Math.abs(d)}
                    </text>
                    <text x={C + half + 4} y={y + 3} fontSize={9} stroke="none">
                      {Math.abs(d)}
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </g>
      </g>
      {/* Fixed: the roll pointer and the boat. */}
      <path d={`M ${C} ${C - R + 14} l -6 10 h 12 z`} fill="#f5b400" />
      <g fill="none" stroke="#f5b400" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
        <path d={`M ${C - 52} ${C} H ${C - 20} l 10 9`} />
        <path d={`M ${C + 52} ${C} H ${C + 20} l -10 9`} />
      </g>
      <circle cx={C} cy={C} r={3.5} fill="#f5b400" />
      <circle cx={C} cy={C} r={R} fill="none" stroke="#000" strokeOpacity={0.35} strokeWidth={2} />
      {!known && (
        <text x={C} y={C + 40} fontSize={11} fill="#fff" textAnchor="middle" aria-hidden="true">
          {i18n.t('horizon.settling')}
        </text>
      )}
    </svg>
  );
}

// The `attitude` field group's card: the horizon, with the numbers below.
export function AttitudeCard({ group, live, marked }: { group: FieldGroup; live: Live; marked: boolean }) {
  const i18n = useI18n();
  const values = live.data.telem;
  const value = (name: string) => {
    const v = values?.[name];
    return typeof v === 'number' ? v : null;
  };
  const name = liveGroupLabel(i18n, group.id);
  return (
    <LiveCard
      id={`g-${group.id}`}
      title={marked ? i18n.t('live.card', { name }) : name}
      description={i18n.t('horizon.help')}
      stale={isStale(live.data, 'telem', live.now)}
    >
      <Horizon pitch={value('att.pitch')} roll={value('att.roll')} className="mx-auto mb-4 w-full max-w-64" />
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
        {group.fields.map((f) => (
          <FieldRow key={f.name} field={f} value={values?.[f.name]} />
        ))}
      </dl>
    </LiveCard>
  );
}
