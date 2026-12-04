// Live data for the page on screen: subscribes to the groups it shows,
// re-subscribes when the page changes, and unsubscribes when the tab is
// hidden or the board goes away.
import { useEffect, useState } from 'react';
import { CfgError } from '@/lib/cfg.ts';
import { EMPTY_LIVE, LiveSession, type LiveData } from '@/lib/live.ts';
import type { LiveField } from '@/lib/types.ts';
import type { Board } from './useBoard.ts';

export interface Live {
  data: LiveData;
  fields: LiveField[]; // the board's catalogue; kept between pages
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

// Streams `groups` (none: nothing) while the board is connected, at the
// default rates unless `rates` says otherwise.
export function useLive(board: Board, groups: string[], rates: Record<string, number> = {}): Live {
  const [data, setData] = useState<LiveData>(EMPTY_LIVE);
  const [fields, setFields] = useState<LiveField[]>([]);
  const [now, setNow] = useState(() => performance.now());
  const [error, setError] = useState<string | null>(null);
  const client = board.client();
  const on = board.status === 'connected' && client !== null && groups.length > 0;
  const key = on ? JSON.stringify([groups, rates]) : '';

  // A new board (or a reboot) may list other fields.
  useEffect(() => setFields([]), [client]);

  useEffect(() => {
    if (!key || !client) return;
    // At most one render per animation frame, however fast lines arrive.
    let frame = 0;
    let latest = EMPTY_LIVE;
    const [streamGroups, streamRates] = JSON.parse(key) as [string[], Record<string, number>];
    const session = new LiveSession(client, {
      groups: streamGroups,
      rates: streamRates,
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
    let current = true; // false once the page moved on: its errors aren't this page's
    setError(null);
    session.start().catch((e: unknown) => {
      if (current) setError(`error.${e instanceof CfgError ? e.code : 'closed'}`);
    });
    return () => {
      current = false;
      cancelAnimationFrame(frame);
      clearInterval(tick);
      void session.stop();
      setData(EMPTY_LIVE);
    };
  }, [key, client]);

  return { data, fields, now, error };
}
