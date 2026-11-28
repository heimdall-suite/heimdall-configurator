// One editable param, rendered from the metadata the board reported.
import { useI18n } from '@/i18n/context.tsx';
import { isDirty, isValidDraft, portOptions } from '@/lib/model.ts';
import type { Param } from '@/lib/types.ts';
import { cn } from '@/lib/utils.ts';
import type { Board } from '@/hooks/useBoard.ts';
import { Checkbox, Input, NativeSelect } from './ui/form.tsx';
import { choiceLabel, paramLabel, portLabel, replyText } from './labels.ts';

const dirtyRing = 'border-warning ring-[3px] ring-warning/25';

export function controlId(p: Param): string {
  return `param-${p.name}`;
}

export function ParamControl({ param: p, board, labelled = true }: { param: Param; board: Board; labelled?: boolean }) {
  const i18n = useI18n();
  const raw = board.drafts[p.name] ?? String(p.value);
  const dirty = isDirty(p, board.drafts[p.name]);
  const reply = board.replies[p.name];
  const invalid = !isValidDraft(p, raw) || (reply != null && reply.status !== 'ok');
  const common = {
    id: controlId(p),
    disabled: board.writing || board.status !== 'connected',
    'aria-label': labelled ? undefined : paramLabel(i18n, p),
    'aria-invalid': invalid || undefined,
    'aria-describedby': `${controlId(p)}-msg`,
  };

  if (p.kind === 'bool') {
    return (
      <Checkbox
        {...common}
        checked={raw === '1'}
        onChange={(e) => board.setDraft(p, e.target.checked ? '1' : '0')}
        className={cn(dirty && 'outline-2 outline-offset-2 outline-warning')}
      />
    );
  }

  if (p.kind === 'enum' || p.kind === 'port') {
    const options: [string, string][] =
      p.kind === 'enum'
        ? (p.choices ?? []).map(([v, label]) => [String(v), choiceLabel(i18n, p, v, label)])
        : board.info
          ? portOptions(p, board.info).map((v) => [v, portLabel(i18n, v)])
          : [];
    if (!options.some(([v]) => v === raw)) options.push([raw, raw]);
    return (
      <NativeSelect {...common} value={raw} onChange={(e) => board.setDraft(p, e.target.value)} className={cn(dirty && dirtyRing)}>
        {options.map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </NativeSelect>
    );
  }

  return (
    <Input
      {...common}
      type="number"
      inputMode="numeric"
      step={1}
      min={p.min}
      max={p.max}
      value={raw}
      onChange={(e) => board.setDraft(p, e.target.value)}
      className={cn(dirty && !invalid && dirtyRing)}
    />
  );
}

// The line under a control: local input problems, or the board's reply.
export function ParamMessage({ param: p, board }: { param: Param; board: Board }) {
  const i18n = useI18n();
  const raw = board.drafts[p.name];
  const reply = board.replies[p.name];
  let text: string | null = null;
  let ok = false;
  if (raw !== undefined && !isValidDraft(p, raw)) text = i18n.t('field.invalid_number');
  else if (reply) {
    text = replyText(i18n, p, reply);
    ok = reply.status === 'ok';
  }
  return (
    <p id={`${controlId(p)}-msg`} aria-live="polite" className={cn('mt-1 text-xs empty:hidden', ok ? 'text-success' : 'text-destructive')}>
      {text}
    </p>
  );
}
