// Live data while the Live page is on screen: subscribes when it's shown,
// unsubscribes when it's left, hidden, or the board goes away.
import { useEffect, useState } from 'react';
import { CfgError } from '@/lib/cfg.ts';
import { EMPTY_LIVE, LiveSession, type LiveData } from '@/lib/live.ts';
import type { LiveField } from '@/lib/types.ts';
import type { Board } from './useBoard.ts';

export interface Live {
  data: LiveData;
  fields: LiveField[];
  now: number; // for staleness; ticks while live even when nothing arrives
  error: string | null; // i18n key
}

// Whether the tab is visible: hidden tabs get their timers throttled, the
// pings stop, and the board would stop on its own anyway.
export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return visible;
}

export function useLive(board: Board, active: boolean): Live {
  const [data, setData] = useState<LiveData>(EMPTY_LIVE);
  const [fields, setFields] = useState<LiveField[]>([]);
  const [now, setNow] = useState(() => performance.now());
  const [error, setError] = useState<string | null>(null);
  const client = board.client();
  const groups = board.info?.stream;
  const run = active && board.status === 'connected' && client !== null && (groups?.length ?? 0) > 0;

  useEffect(() => {
    if (!run || !client || !groups) return;
    // At most one render per animation frame, however fast lines arrive.
    let frame = 0;
    let latest = EMPTY_LIVE;
    const session = new LiveSession(client, {
      groups,
      onFields: setFields,
      onChange: (d) => {
        latest = d;
        if (!frame) {
          frame = requestAnimationFrame(() => {
            frame = 0;
            setData(latest);
          });
        }
      },
    });
    const tick = setInterval(() => setNow(performance.now()), 500);
    setError(null);
    session.start().catch((e: unknown) => setError(`error.${e instanceof CfgError ? e.code : 'closed'}`));
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(tick);
      void session.stop();
      setData(EMPTY_LIVE);
    };
  }, [run, client, groups]);

  return { data, fields, now, error };
}
