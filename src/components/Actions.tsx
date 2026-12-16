// Board actions (helm#135): things the board does when asked, other than
// taking a setting. A page lists the ones it hosts (pages.ts); the button
// shows only where `cfg info` lists the action.
import { useI18n } from '@/i18n/context.tsx';
import type { Board } from '@/hooks/useBoard.ts';
import { Button } from './ui/button.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card.tsx';
import { Alert } from './ui/misc.tsx';
import { cn } from '@/lib/utils.ts';

// `imu.calibrate` -> `action.imu.calibrate.*` keys.
const key = (id: string, part: string) => `action.${id}.${part}`;

export function ActionCard({ id, board }: { id: string; board: Board }) {
  const i18n = useI18n();
  const running = board.acting === id;
  const busy = board.acting !== null || board.writing || board.saving !== null || board.status !== 'connected';
  const reply = board.actionReplies[id];
  // Calibrated already? The board says so in a param named like the target.
  const done = board.params.find((p) => p.name === `${id.split('.')[0]}.calibrated`);
  const state = done ? (Number(done.value) ? 'state.yes' : 'state.no') : null;

  let result: { variant: 'success' | 'warning' | 'destructive'; text: string } | null = null;
  if (reply && 'error' in reply) result = { variant: 'destructive', text: i18n.t(reply.error) };
  else if (reply?.status === 'ok') result = { variant: 'success', text: i18n.t(key(id, 'ok')) };
  else if (reply) {
    const code = reply.code ?? 'failed';
    const text = i18n.t(key(id, `code.${code}`), {}, i18n.t(key(id, 'code.other'), { code }));
    result = { variant: reply.status === 'rejected' ? 'warning' : 'destructive', text };
  }

  return (
    <Card aria-labelledby={`action-${id}`}>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle id={`action-${id}`}>{i18n.t(key(id, 'title'))}</CardTitle>
          {state && (
            <span
              className={cn(
                'rounded-md px-2 py-0.5 text-xs font-medium',
                state === 'state.yes' ? 'bg-success/15 text-success' : 'bg-warning/20 text-foreground',
              )}
            >
              {i18n.t(key(id, state))}
            </span>
          )}
        </div>
        <CardDescription>{i18n.t(key(id, 'help'))}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-3">
        <Button disabled={busy} onClick={() => void board.runAction(id)}>
          {i18n.t(key(id, running ? 'running' : 'button'))}
        </Button>
        <div aria-live="polite" className="w-full empty:hidden">
          {result && !running && <Alert variant={result.variant}>{result.text}</Alert>}
        </div>
      </CardContent>
    </Card>
  );
}
