import { useEffect, useState } from 'react';
import { useI18n } from '@/i18n/context.tsx';
import { LOCALES, isLocale } from '@/lib/i18n.ts';
import { buildGroups } from '@/lib/model.ts';
import { serialSupported } from '@/lib/serial.ts';
import { cn } from '@/lib/utils.ts';
import { useBoard, type Board } from '@/hooks/useBoard.ts';
import { useLive, usePageVisible } from '@/hooks/useLive.ts';
import { Button } from './components/ui/button.tsx';
import { Checkbox, NativeSelect } from './components/ui/form.tsx';
import { Alert } from './components/ui/misc.tsx';
import { GroupCard, OutputsCard } from './components/Sections.tsx';
import { LivePage } from './components/Live.tsx';

export function App() {
  const i18n = useI18n();
  const board = useBoard();
  const [showHidden, setShowHidden] = useState(false);
  const [tab, setTab] = useState<Tab>('settings');
  const supported = serialSupported();
  const hasLive = (board.info?.stream?.length ?? 0) > 0;
  const view: Tab = hasLive ? tab : 'settings'; // older firmware: no Live page
  const visible = usePageVisible();
  const live = useLive(board, view === 'live' && visible);

  // `npm run dev` only: ?sim connects to the simulated board, ?sim=live also opens the Live page.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const sim = new URLSearchParams(location.search).get('sim');
    if (sim === null) return;
    if (sim === 'live') setTab('live');
    void board.connectSim();
  }, []);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (board.dirtyCount === 0) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [board.dirtyCount]);

  return (
    <div className={cn('min-h-dvh', view === 'settings' && board.info ? 'pb-32 sm:pb-20' : 'pb-8')}>
      <Header board={board} supported={supported} />
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-4">
        <Notices board={board} />
        {!supported && !board.info ? (
          <Empty>{i18n.t('browser.unsupported')}</Empty>
        ) : !board.info ? (
          <Empty>{i18n.t('conn.hint')}</Empty>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Identity board={board} />
              {view === 'settings' && (
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Checkbox checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
                  {i18n.t('settings.show_hidden')}
                </label>
              )}
            </div>
            {hasLive && <Tabs value={view} onChange={setTab} />}
            {view === 'live' ? (
              <div id="panel-live" role="tabpanel" aria-labelledby="tab-live" className="flex flex-col gap-4">
                <LivePage board={board} live={live} />
              </div>
            ) : (
              <div
                id="panel-settings"
                role={hasLive ? 'tabpanel' : undefined}
                aria-labelledby={hasLive ? 'tab-settings' : undefined}
                className="flex flex-col gap-4"
              >
                <OutputsCard info={board.info} board={board} />
                {buildGroups(board.params, { showHidden }).map((g) => (
                  <GroupCard key={g.id} group={g} board={board} />
                ))}
              </div>
            )}
          </>
        )}
      </main>
      {board.info && view === 'settings' && <ActionBar board={board} />}
    </div>
  );
}

type Tab = 'settings' | 'live';
const TABS: Tab[] = ['settings', 'live'];

function Tabs({ value, onChange }: { value: Tab; onChange: (t: Tab) => void }) {
  const i18n = useI18n();
  // Arrow keys move between tabs (WAI-ARIA tabs pattern).
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const next = TABS[(TABS.indexOf(value) + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    onChange(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  return (
    <div role="tablist" aria-label={i18n.t('tab.label')} className="flex gap-1 border-b" onKeyDown={onKeyDown}>
      {TABS.map((t) => (
        <button
          key={t}
          id={`tab-${t}`}
          type="button"
          role="tab"
          aria-selected={value === t}
          aria-controls={`panel-${t}`}
          tabIndex={value === t ? 0 : -1}
          onClick={() => onChange(t)}
          className={cn(
            '-mb-px border-b-2 px-3 py-2 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
            value === t ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {i18n.t(`tab.${t}`)}
        </button>
      ))}
    </div>
  );
}

function Header({ board, supported }: { board: Board; supported: boolean }) {
  const i18n = useI18n();
  const connected = board.info != null;
  const busy = board.status === 'connecting' || board.status === 'rebooting';
  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <img src="./icon.svg" alt="" width={32} height={32} />
          <div>
            <h1 className="text-base font-semibold">{i18n.t('app.title')}</h1>
            <p className="text-xs text-muted-foreground">{i18n.t('app.tagline')}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <NativeSelect
            aria-label={i18n.t('lang.label')}
            value={i18n.locale}
            onChange={(e) => isLocale(e.target.value) && i18n.setLocale(e.target.value)}
            className="min-w-0"
          >
            {LOCALES.map((l) => (
              <option key={l} value={l}>
                {i18n.t(`lang.${l}`)}
              </option>
            ))}
          </NativeSelect>
          {import.meta.env.DEV && !connected && (
            <Button variant="outline" disabled={busy} onClick={() => void board.connectSim()}>
              {i18n.t('conn.simulator')}
            </Button>
          )}
          <Button
            variant={connected ? 'outline' : 'default'}
            disabled={!supported || busy || board.writing}
            onClick={() => void (connected ? board.disconnect() : board.connect())}
          >
            {i18n.t(board.status === 'connecting' ? 'conn.connecting' : connected ? 'conn.disconnect' : 'conn.connect')}
          </Button>
        </div>
      </div>
    </header>
  );
}

function Identity({ board }: { board: Board }) {
  const i18n = useI18n();
  if (!board.info) return null;
  const items: [string, string][] = [
    ['board.board', board.info.board],
    ['board.fw', board.info.fw],
    ['board.servos', i18n.formatNumber(board.info.servos)],
  ];
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
      {items.map(([k, v]) => (
        <div key={k} className="flex gap-1.5">
          <dt className="text-muted-foreground">{i18n.t(k)}</dt>
          <dd className="font-mono">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Notices({ board }: { board: Board }) {
  const i18n = useI18n();
  const n = board.notice;
  const rebooting = board.status === 'rebooting';
  return (
    <>
      {n && <Alert variant={n.kind === 'error' ? 'destructive' : 'success'}>{i18n.t(n.key, n.args)}</Alert>}
      {(board.rebootNeeded || rebooting) && (
        <Alert variant="warning">
          <span>{i18n.t(rebooting ? 'reboot.rebooting' : 'reboot.needed')}</span>
          {!rebooting && (
            <Button
              size="sm"
              disabled={board.writing || board.dirtyCount > 0}
              title={board.dirtyCount > 0 ? i18n.t('reboot.blocked') : undefined}
              onClick={() => void board.reboot()}
            >
              {i18n.t('reboot.button')}
            </Button>
          )}
        </Alert>
      )}
    </>
  );
}

function ActionBar({ board }: { board: Board }) {
  const i18n = useI18n();
  const n = board.dirtyCount;
  const label = n === 0 ? i18n.t('changes.none') : n === 1 ? i18n.t('changes.count.one') : i18n.t('changes.count', { n });
  const busy = board.writing || board.status !== 'connected';
  return (
    <footer className="fixed inset-x-0 bottom-0 border-t bg-card/95 backdrop-blur">
      <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-sm text-muted-foreground" aria-live="polite">
          {label}
        </span>
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1 sm:flex-none" disabled={n === 0 || busy} onClick={board.revert}>
            {i18n.t('action.revert')}
          </Button>
          <Button
            className="flex-1 sm:flex-none"
            disabled={n === 0 || board.invalidCount > 0 || busy}
            onClick={() => void board.write()}
          >
            {i18n.t(board.writing ? 'action.writing' : 'action.write')}
          </Button>
        </div>
      </div>
    </footer>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-16 text-center text-muted-foreground">{children}</p>;
}
