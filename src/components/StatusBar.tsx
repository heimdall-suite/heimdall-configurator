// The board at a glance, on every page: which board and firmware, why it last
// started when that wasn't normal, uptime, CPU load, temperatures and the
// receiver. Sits in the bottom bar above Save. On a phone it folds away
// behind a button; from md up it's always shown.
import { useState } from 'react';
import { useI18n } from '@/i18n/context.tsx';
import type { Board } from '@/hooks/useBoard.ts';
import type { Live } from '@/hooks/useLive.ts';
import { formatField, isStale, uptime } from '@/lib/live.ts';
import { formatDuration, statusFields, unexpectedReset } from '@/lib/status.ts';
import type { LiveField } from '@/lib/types.ts';
import { cn } from '@/lib/utils.ts';
import { RxPill } from './Live.tsx';
import { fieldLabel, unitLabel } from './labels.ts';

export function StatusBar({ board, live }: { board: Board; live: Live }) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const info = board.info;
  if (!info) return null;
  const telem = live.data.telem;
  const telemStale = isStale(live.data, 'telem', live.now);
  const rc = live.data.rc && !isStale(live.data, 'rc', live.now) ? live.data.rc : null;
  const hasRc = info.stream?.includes('rc') ?? false;
  const badReset = unexpectedReset(info.reset);

  return (
    <div className="border-b text-xs">
      <button
        type="button"
        className="flex w-full items-center gap-2 py-1.5 text-muted-foreground md:hidden"
        aria-expanded={open}
        aria-controls="status-items"
        onClick={() => setOpen((o) => !o)}
      >
        {i18n.t('status.title')}
        {badReset && <span className="size-2 rounded-full bg-warning" aria-hidden="true" />}
        <svg
          viewBox="0 0 16 16"
          className={cn('size-4 motion-safe:transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        >
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
        </svg>
      </button>
      <dl
        id="status-items"
        aria-label={i18n.t('status.title')}
        className={cn('flex-wrap items-center gap-x-4 gap-y-1 pb-2 md:flex md:py-1.5', open ? 'flex' : 'hidden')}
      >
        <Item label={i18n.t('board.board')}>{info.board}</Item>
        <Item label={i18n.t('board.fw')}>{info.fw}</Item>
        {badReset && (
          <Item label={i18n.t('status.reset')} title={i18n.t('status.reset.help')} warn>
            {info.reset}
          </Item>
        )}
        {statusFields(live.fields).map((f) => (
          <Item key={f.name} label={statusLabel(i18n, f)} muted={telemStale}>
            {value(i18n, f, telem?.[f.name])}
          </Item>
        ))}
        {hasRc && (
          <div className="flex items-center gap-1.5">
            <dt className="text-muted-foreground">{i18n.t('status.rx')}</dt>
            <dd>
              {rc ? (
                <RxPill rc={rc} up={uptime(live.data, live.now)} />
              ) : (
                <span className="text-muted-foreground">–</span>
              )}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

function Item({
  label,
  title,
  warn = false,
  muted = false,
  children,
}: {
  label: string;
  title?: string;
  warn?: boolean;
  muted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('flex gap-1.5', warn && 'rounded-md bg-warning/20 px-1.5')} title={title}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn('font-mono tabular-nums', muted && 'text-muted-foreground')}>{children}</dd>
    </div>
  );
}

// Short names where the bar has them (CPU, IMU, Load), else the field's own.
function statusLabel(i18n: ReturnType<typeof useI18n>, f: LiveField): string {
  return i18n.t(`status.field.${f.name}`, {}, fieldLabel(i18n, f));
}

function value(i18n: ReturnType<typeof useI18n>, f: LiveField, v: number | null | undefined): string {
  if (typeof v !== 'number') return '–';
  if (f.unit === 's') return formatDuration(v);
  const text = formatField(i18n, f, v);
  return f.unit ? `${text} ${unitLabel(i18n, f.unit)}` : text;
}
