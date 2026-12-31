import { Fragment, useEffect, useState } from 'react';
import { useI18n } from '@/i18n/context.tsx';
import { LOCALES, isLocale } from '@/lib/i18n.ts';
import { buildGroups } from '@/lib/model.ts';
import {
  DEFAULT_PAGE,
  dirtyByPage,
  fnOfPage,
  navSection,
  isPageId,
  pageDef,
  pageActions,
  pageFieldGroups,
  settingsGroupOf,
  pageRates,
  pageStream,
  visiblePages,
  type PageId,
} from '@/lib/pages.ts';
import { serialSupported } from '@/lib/serial.ts';
import { cn } from '@/lib/utils.ts';
import { useBoard, type Board } from '@/hooks/useBoard.ts';
import { useLive, usePageVisible, type Live } from '@/hooks/useLive.ts';
import { Button } from './components/ui/button.tsx';
import { Checkbox, NativeSelect } from './components/ui/form.tsx';
import { Alert } from './components/ui/misc.tsx';
import { GroupCard, OutputsCard } from './components/Sections.tsx';
import { OutputsLive, ReceiverLive } from './components/Live.tsx';
import { LiveGroupCard, LiveGroupGrid } from './components/LiveGroup.tsx';
import { FunctionPage } from './components/FunctionPage.tsx';
import { FailsafePage } from './components/FailsafePage.tsx';
import { ActionCard } from './components/Actions.tsx';
import { BenchCard } from './components/BenchCard.tsx';
import { StatusBar } from './components/StatusBar.tsx';
import { pageLabel } from './components/labels.ts';

export function App() {
  const i18n = useI18n();
  const board = useBoard();
  const [showHidden, setShowHidden] = useState(false);
  const [wanted, setWanted] = useHashPage();
  const supported = serialSupported();
  const visible = usePageVisible();
  // Which pages exist depends on the field catalogue, which the live session
  // fetches; the session depends on the page. The catalogue from the last
  // session breaks the loop (visiblePages guesses before there is one).
  const [fields, setFields] = useState<Live['fields']>([]);
  const pages = board.info
    ? visiblePages(board.info, board.params, fields, {
        showHidden,
        drafts: board.drafts,
      })
    : [];
  const page: PageId = pages.includes(wanted)
    ? wanted
    : pages.includes(DEFAULT_PAGE)
      ? DEFAULT_PAGE
      : (pages[0] ?? DEFAULT_PAGE);
  const live = useLive(board, visible && board.info ? pageStream(page, board.info.stream) : [], pageRates(page));
  useEffect(() => setFields(live.fields), [live.fields]);

  // `npm run dev` only: ?sim connects to the simulated board, ?sim=live also opens Telemetry.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const sim = new URLSearchParams(location.search).get('sim');
    if (sim === null) return;
    if (sim === 'live') setWanted('telemetry');
    void board.connectSim();
  }, []);

  // Warn before leaving with edits not applied, or applied but not saved
  // (the board keeps those until it reboots, but they're easy to forget).
  const leaveWarning = board.dirtyCount > 0 || board.unsaved;
  useEffect(() => {
    if (!leaveWarning) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [leaveWarning]);

  return (
    // A flex column, so the sticky action bar sits at the bottom of a short page
    // and takes its own room on a long one, however tall its status row gets.
    <div className={cn('flex min-h-dvh flex-col', !board.info && 'pb-8')}>
      <Header board={board} supported={supported} />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-4">
        <Notices board={board} />
        {!board.info ? (
          <>
            <Empty>{i18n.t(supported ? 'conn.hint' : 'browser.unsupported')}</Empty>
            <BenchCard board={board} />
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Identity board={board} />
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <Checkbox checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
                {i18n.t('settings.show_hidden')}
              </label>
            </div>
            <div className="flex flex-col gap-4 md:grid md:grid-cols-[10rem_minmax(0,1fr)] md:items-start md:gap-6">
              <PageNav pages={pages} current={page} dirty={dirtyByPage(board.params, board.drafts)} />
              <section aria-labelledby="page-title" className="flex min-w-0 flex-col gap-4">
                <h2 id="page-title" className="sr-only">
                  {pageLabel(i18n, page)}
                </h2>
                <Page page={page} board={board} live={live} showHidden={showHidden} />
              </section>
            </div>
          </>
        )}
      </main>
      {board.info && <ActionBar board={board} live={live} />}
    </div>
  );
}

// The page in the URL hash (#outputs), so reload and back/forward keep it.
function readHash(): PageId {
  const h = location.hash.slice(1);
  if (h === 'sensors') return 'sensor-gps'; // the one Sensors page, before subpages
  return isPageId(h) ? h : DEFAULT_PAGE;
}

function useHashPage(): [PageId, (p: PageId) => void] {
  const [page, setPage] = useState(readHash);
  useEffect(() => {
    const on = () => {
      setPage(readHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return [page, (p) => (location.hash = p)];
}

function PageNav({
  pages,
  current,
  dirty,
}: {
  pages: PageId[];
  current: PageId;
  dirty: Partial<Record<PageId, number>>;
}) {
  const i18n = useI18n();
  return (
    <nav aria-label={i18n.t('page.label')} className="-mx-4 overflow-x-auto px-4 md:sticky md:top-4 md:mx-0 md:px-0">
      <ul className="flex gap-1 border-b md:flex-col md:border-b-0">
        {pages.map((p, i) => {
          const n = dirty[p] ?? 0;
          const active = p === current;
          const section = navSection(p);
          const first = section !== null && section !== navSection(pages[i - 1] ?? 'other');
          return (
            <Fragment key={p}>
              {first && (
                <li
                  aria-hidden="true"
                  className="hidden px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground md:block"
                >
                  {i18n.t(`page.${section}`)}
                </li>
              )}
              <li>
                <a
                  href={`#${p}`}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex items-center gap-2 px-3 py-2 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                    '-mb-px border-b-2 md:mb-0 md:rounded-md md:border-b-0',
                    section && 'md:pl-6',
                    active
                      ? 'border-primary text-foreground md:bg-muted'
                      : 'border-transparent text-muted-foreground hover:text-foreground md:hover:bg-muted/50',
                  )}
                >
                  {pageLabel(i18n, p)}
                  {n > 0 && (
                    <span
                      className="ml-auto rounded-full bg-primary px-1.5 text-xs leading-5 text-primary-foreground tabular-nums"
                      title={i18n.t('page.dirty', { n })}
                    >
                      <span aria-hidden="true">{n}</span>
                      <span className="sr-only">{i18n.t('page.dirty', { n })}</span>
                    </span>
                  )}
                </a>
              </li>
            </Fragment>
          );
        })}
      </ul>
    </nav>
  );
}

// One page: its settings, each with what the board reports live for it
// beside it on wide screens (GPS settings | GPS live), then the live views
// that have no settings of their own.
function Page({ page, board, live, showHidden }: { page: PageId; board: Board; live: Live; showHidden: boolean }) {
  const i18n = useI18n();
  const info = board.info;
  if (!info) return null;
  const fn = fnOfPage(page);
  if (fn) return <FunctionPage fn={fn} board={board} live={live} showHidden={showHidden} />;
  if (page === 'failsafe') return <FailsafePage board={board} live={live} />;
  const def = pageDef(page);
  const offered = new Set(info.stream ?? []);
  const groups = buildGroups(board.params, { showHidden }).filter((g) => def.params.includes(g.id));
  const fieldGroups = offered.has('telem') ? pageFieldGroups(page, live.fields) : [];
  const rc = def.stream.includes('rc') && offered.has('rc');
  // The receiver's channels go beside its settings (move a stick, see it):
  // the first group that no live field group already sits beside.
  const paired = (id: string) => fieldGroups.some((x) => settingsGroupOf(x.id) === id);
  const rcBeside = rc ? (groups.find((g) => !paired(g.id))?.id ?? null) : null;
  return (
    <>
      {live.error && <Alert variant="destructive">{i18n.t(live.error)}</Alert>}
      {pageActions(page, info).map((a) => (
        <ActionCard key={a} id={a} board={board} />
      ))}
      {def.outputs && <OutputsCard info={info} board={board} />}
      {groups.map((g) => {
        const fg = fieldGroups.find((x) => settingsGroupOf(x.id) === g.id);
        const beside = fg ? (
          <LiveGroupCard group={fg} live={live} marked />
        ) : g.id === rcBeside ? (
          <ReceiverLive board={board} live={live} />
        ) : null;
        if (!beside) return <GroupCard key={g.id} group={g} board={board} />;
        return (
          <div key={g.id} className="grid items-start gap-4 lg:grid-cols-2">
            <GroupCard group={g} board={board} />
            {/* Stays in view while long settings scroll past. */}
            <div className="lg:sticky lg:top-4">{beside}</div>
          </div>
        );
      })}
      {rc && !rcBeside && <ReceiverLive board={board} live={live} />}
      {def.stream.includes('out') && offered.has('out') && <OutputsLive info={info} board={board} live={live} />}
      <LiveGroupGrid groups={fieldGroups.filter((x) => !groups.some((g) => g.id === settingsGroupOf(x.id)))} live={live} />
    </>
  );
}

function Header({ board, supported }: { board: Board; supported: boolean }) {
  const i18n = useI18n();
  const connected = board.info != null;
  const busy = board.status === 'connecting' || board.status === 'rebooting';
  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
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
            disabled={(!connected && !supported) || busy || board.writing || board.saving !== null}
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
  // Board and firmware are in the status bar.
  const items: [string, string][] = [['board.servos', i18n.formatNumber(board.info.servos)]];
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
            // The board won't reboot with anything unsaved, so this saves first.
            <Button
              size="sm"
              disabled={board.writing || board.acting !== null || board.saving !== null || board.dirtyCount > 0}
              title={board.dirtyCount > 0 ? i18n.t('reboot.blocked') : undefined}
              onClick={() => void board.reboot()}
            >
              {i18n.t(board.unsaved ? 'reboot.save_button' : 'reboot.button')}
            </Button>
          )}
        </Alert>
      )}
    </>
  );
}

function ActionBar({ board, live }: { board: Board; live: Live }) {
  const i18n = useI18n();
  const n = board.dirtyCount;
  const label =
    n === 0 ? i18n.t('changes.none') : n === 1 ? i18n.t('changes.count.one') : i18n.t('changes.count', { n });
  // Not during an action: calibration rewrites imu.* on the board, and a
  // write of an older edit behind it would undo that.
  const busy = board.writing || board.acting !== null || board.saving !== null || board.status !== 'connected';
  return (
    <footer className="sticky bottom-0 border-t bg-card/95 backdrop-blur">
      <div className="mx-auto max-w-6xl px-4">
        <StatusBar board={board} live={live} />
      </div>
      {/* The board's own pending changes (helm#149): applied, from here, the
          CLI or a radio, and lost at a reboot unless saved. */}
      {board.unsaved && (
        <div className="border-t bg-warning/15">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-sm" aria-live="polite">
              {i18n.t('save.pending')}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="flex-1 sm:flex-none"
                disabled={busy}
                title={i18n.t('save.discard.title')}
                onClick={() => void board.discard()}
              >
                {i18n.t(board.saving === 'revert' ? 'save.discarding' : 'save.discard')}
              </Button>
              <Button size="sm" className="flex-1 sm:flex-none" disabled={busy} onClick={() => void board.save()}>
                {i18n.t(board.saving === 'save' ? 'save.saving' : 'save.button')}
              </Button>
            </div>
          </div>
        </div>
      )}
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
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
