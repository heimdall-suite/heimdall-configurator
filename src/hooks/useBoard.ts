// Connection, loading, writing, saving and rebooting a board, as one React hook.
//
// Set, then save (helm#149): Apply sends the form's edits with `cfg set`,
// which changes the board's live values only; Save (`cfg save`) keeps
// them through a reboot and Discard (`cfg revert`) drops them. The board
// reports `unsaved` in its replies, for changes from any writer (the CLI,
// a radio), not only this app.
import { useRef, useState } from 'react';
import { CfgClient, CfgError, SUPPORTED_PROTO } from '@/lib/cfg.ts';
import { benchBoardUrl, type BenchToken } from '@/lib/bench.ts';
import { WebSerialTransport } from '@/lib/serial.ts';
import { WebSocketTransport } from '@/lib/websocket.ts';
import { draftValue, isDirty, isValidDraft, needsReboot, writeEdits, type Edit } from '@/lib/model.ts';
import type { ActionReply, BoardInfo, Connectable, Param, SaveReply, SetReply } from '@/lib/types.ts';
import type { Args } from '@/lib/i18n.ts';
import { sleep } from '@/lib/utils.ts';

export type Status = 'idle' | 'connecting' | 'connected' | 'rebooting';

export interface Notice {
  kind: 'info' | 'error';
  key: string;
  args?: Args;
}

interface Connection {
  transport: Connectable;
  client: CfgClient;
}

interface Loaded {
  info: BoardInfo;
  params: Param[];
}

function omit<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
}

async function load(client: CfgClient): Promise<Loaded> {
  // The first command after opening can get lost while the port settles.
  let info: BoardInfo;
  for (let attempt = 0; ; attempt++) {
    try {
      info = await client.info();
      break;
    } catch (e) {
      if (!(e instanceof CfgError) || e.code !== 'timeout' || attempt >= 1) throw e;
    }
  }
  if (info.proto !== SUPPORTED_PROTO) {
    const err = new CfgError('proto') as CfgError & { args?: Args };
    err.args = { proto: info.proto, supported: SUPPORTED_PROTO };
    throw err;
  }
  return { info, params: await client.params() };
}

function loadErrorNotice(e: unknown): Notice {
  if (e instanceof CfgError && e.code === 'proto') {
    return { kind: 'error', key: 'conn.proto_mismatch', args: (e as CfgError & { args?: Args }).args };
  }
  if (e instanceof CfgError && (e.code === 'timeout' || e.code === 'unknown_command')) {
    return { kind: 'error', key: 'conn.not_helm' };
  }
  return { kind: 'error', key: 'error.closed' };
}

// After a reboot, matek_h743's native USB port disappears and comes back
// (the browser keeps the permission); find it again by USB IDs.
async function waitForPort(usb: SerialPortInfo, timeoutMs: number): Promise<SerialPort | null> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    await sleep(500);
    const ports = await navigator.serial.getPorts();
    const match = ports.find((p) => {
      const i = p.getInfo();
      return i.usbVendorId === usb.usbVendorId && i.usbProductId === usb.usbProductId && !p.readable;
    });
    if (match) return match;
  }
  return null;
}

export function useBoard() {
  const [status, setStatus] = useState<Status>('idle');
  const [info, setInfo] = useState<BoardInfo | null>(null);
  const [params, setParams] = useState<Param[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({}); // name -> form text
  const [replies, setReplies] = useState<Record<string, SetReply>>({}); // last write result per param
  const [notice, setNotice] = useState<Notice | null>(null);
  // The board has set-but-unsaved changes (its `unsaved`, from the last reply).
  const [unsaved, setUnsaved] = useState(false);
  // A reboot-only setting was applied: since the last save (it needs Save,
  // then a reboot), or saved already (it needs a reboot).
  const [rebootUnsaved, setRebootUnsaved] = useState(false);
  const [rebootSaved, setRebootSaved] = useState(false);
  const [writing, setWriting] = useState(false);
  // `cfg save` or `cfg revert` running.
  const [saving, setSaving] = useState<'save' | 'revert' | null>(null);
  // An action running (`imu.calibrate`), and each action's last reply.
  const [acting, setActing] = useState<string | null>(null);
  const [actionReplies, setActionReplies] = useState<Record<string, ActionReply | { error: string }>>({});
  const conn = useRef<Connection | null>(null);
  const rebootWait = useRef<(() => void) | null>(null);

  function clearBoard() {
    conn.current = null;
    setInfo(null);
    setParams([]);
    setDrafts({});
    setReplies({});
    setUnsaved(false);
    setRebootUnsaved(false);
    setRebootSaved(false);
    setActionReplies({});
  }

  function applyLoaded(l: Loaded) {
    setInfo(l.info);
    setParams(l.params);
    setDrafts({});
    setReplies({});
    setUnsaved(l.info.unsaved === true);
  }

  // Every reply that carries it says where the board stands now.
  function noteUnsaved(reply: { unsaved?: boolean }) {
    if (typeof reply.unsaved === 'boolean') setUnsaved(reply.unsaved);
  }

  // `quiet`: one of several tries after a reboot, so a failure leaves the
  // screen alone; the caller says how it ended.
  async function openTransport(transport: Connectable, { quiet = false } = {}): Promise<boolean> {
    if (!quiet) {
      setStatus('connecting');
      setNotice(null);
    }
    try {
      await transport.open();
    } catch {
      if (quiet) return false;
      setStatus('idle');
      setNotice({
        kind: 'error',
        key: transport instanceof WebSocketTransport ? 'bench.open_failed' : 'conn.open_failed',
      });
      return false;
    }
    let loaded = false;
    const client = new CfgClient(transport);
    const c: Connection = { transport, client };
    conn.current = c;
    transport.onClose = ({ requested }) => {
      client.abort();
      if (conn.current !== c) return; // an older connection
      if (rebootWait.current) {
        rebootWait.current();
        return;
      }
      if (!requested && (loaded || !quiet)) {
        clearBoard();
        setStatus('idle');
        setNotice({ kind: 'error', key: 'conn.lost' });
      }
    };
    try {
      await transport.write('\n'); // clear anything half-typed in the shell
      applyLoaded(await load(client));
      loaded = true;
      setStatus('connected');
      return true;
    } catch (e) {
      if (quiet) {
        conn.current = null;
      } else {
        clearBoard();
        setStatus('idle');
        setNotice(loadErrorNotice(e));
      }
      await transport.close();
      return false;
    }
  }

  async function connect() {
    let port: SerialPort;
    try {
      port = await navigator.serial.requestPort();
    } catch {
      return; // picker cancelled
    }
    await openTransport(new WebSerialTransport(port));
  }

  async function connectBench(url: string, token: BenchToken) {
    await openTransport(new WebSocketTransport(benchBoardUrl(url, token)));
  }

  // The bridge drops the connection when the board leaves USB, and refuses
  // or drops new ones until it's back.
  async function reopenBench(url: string, timeoutMs: number): Promise<boolean> {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      await sleep(1000);
      if (await openTransport(new WebSocketTransport(url), { quiet: true })) return true;
    }
    return false;
  }

  // `npm run dev` only: a simulated board with live data, no hardware needed.
  async function connectSim() {
    if (!import.meta.env.DEV) return;
    const { createDevBoard } = await import('@/dev/devBoard.ts');
    await openTransport(createDevBoard());
  }

  async function disconnect() {
    const c = conn.current;
    clearBoard();
    setStatus('idle');
    setNotice(null);
    await c?.transport.close();
  }

  function setDraft(param: Param, raw: string) {
    setDrafts((d) => (raw === String(param.value) ? omit(d, param.name) : { ...d, [param.name]: raw }));
    setReplies((r) => omit(r, param.name));
  }

  function revert() {
    setDrafts({});
    setReplies({});
  }

  // Applies the form's edits (`cfg set`): live at once, kept only after Save.
  async function write() {
    const c = conn.current;
    if (!c || writing || acting || saving) return;
    const edits: Edit[] = [];
    for (const [name, raw] of Object.entries(drafts)) {
      const p = params.find((q) => q.name === name);
      if (p && isDirty(p, raw) && isValidDraft(p, raw)) edits.push({ param: p, value: draftValue(p, raw) });
    }
    if (edits.length === 0) return;

    setWriting(true);
    setNotice(null);
    setReplies({});
    let result = new Map<string, SetReply>();
    let errorNotice: Notice | null = null;
    try {
      result = await writeEdits(c.client, edits, {
        onReply: (p, reply) => {
          noteUnsaved(reply);
          setReplies((r) => ({ ...r, [p.name]: reply }));
          const stored = reply.value;
          if (stored !== undefined) setParams((ps) => ps.map((q) => (q.name === p.name ? { ...q, value: stored } : q)));
          if (reply.status === 'ok') setDrafts((d) => omit(d, p.name));
        },
      });
    } catch (e) {
      errorNotice = { kind: 'error', key: `error.${e instanceof CfgError ? e.code : 'closed'}` };
    }
    setWriting(false);
    const anyFailed = [...result.values()].some((r) => r.status !== 'ok');
    setNotice(errorNotice ?? (anyFailed ? { kind: 'error', key: 'write.partial' } : { kind: 'info', key: 'write.done' }));
    if (needsReboot(params, result)) setRebootUnsaved(true);
  }

  // `cfg save`: keeps every pending change, whoever made it. True when saved.
  async function save(): Promise<boolean> {
    const c = conn.current;
    if (!c || writing || acting || saving || status !== 'connected') return false;
    setSaving('save');
    setNotice(null);
    const reply = await saveCommand(c, 'save');
    setSaving(null);
    if (!reply) return false;
    if (reply.status === 'ok') {
      if (rebootUnsaved) setRebootSaved(true);
      setRebootUnsaved(false);
      setReplies({}); // "applied" marks are stale once it's saved
      setNotice({ kind: 'info', key: 'save.done' });
      return true;
    }
    setNotice({ kind: 'error', key: `error.${reply.code ?? 'generic'}`, args: { code: reply.status } });
    return false;
  }

  // `cfg revert`: drops every pending change. The board's values go back to
  // the saved ones, so they're read again; the form's own edits stay.
  async function discard() {
    const c = conn.current;
    if (!c || writing || acting || saving || status !== 'connected') return;
    setSaving('revert');
    setNotice(null);
    const reply = await saveCommand(c, 'revert');
    let fresh: Param[] | null = null;
    if (reply?.status === 'ok') {
      try {
        fresh = await c.client.params();
      } catch {
        /* the notice below still says it was reverted; a reconnect reloads */
      }
    }
    setSaving(null);
    if (!reply || conn.current !== c) return;
    if (reply.status === 'ok') {
      if (fresh) setParams(fresh);
      setReplies({});
      setActionReplies({});
      setRebootUnsaved(false);
      setNotice({ kind: 'info', key: 'discard.done' });
    } else {
      setNotice({ kind: 'error', key: `error.${reply.code ?? 'generic'}`, args: { code: reply.status } });
    }
  }

  // Sends `cfg save`/`cfg revert`; null (with the notice set) when there was no reply.
  async function saveCommand(c: Connection, verb: 'save' | 'revert'): Promise<SaveReply | null> {
    try {
      const reply = await (verb === 'save' ? c.client.save() : c.client.revert());
      if (conn.current === c) noteUnsaved(reply);
      return reply;
    } catch (e) {
      if (conn.current === c) setNotice({ kind: 'error', key: `error.${e instanceof CfgError ? e.code : 'closed'}` });
      return null;
    }
  }

  // Runs a board action. Calibration sets params (imu.gyro.*, imu.level.*,
  // imu.calibrated) on the board, unsaved until Save, so they're read again;
  // an unwritten edit to one of those would undo it, so those drafts go.
  async function runAction(id: string) {
    const c = conn.current;
    if (!c || acting || writing || saving || status !== 'connected') return;
    setActing(id);
    setActionReplies((r) => omit(r, id));
    // Disconnected, or another board, by the time a reply comes: not its result.
    const same = () => conn.current === c;
    try {
      const reply = await c.client.action(id);
      if (same()) {
        noteUnsaved(reply);
        setActionReplies((r) => ({ ...r, [id]: reply }));
      }
      if (reply.status === 'ok') {
        const fresh = await c.client.params();
        const prefix = `${id.split('.')[0]}.`;
        if (same()) {
          setParams(fresh);
          setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([n]) => !n.startsWith(prefix))));
        }
      }
    } catch (e) {
      const error = `error.${e instanceof CfgError ? e.code : 'closed'}`;
      if (same()) setActionReplies((r) => ({ ...r, [id]: { error } }));
    }
    setActing(null);
  }

  // The board refuses to reboot while anything is unsaved (helm#149), so
  // this saves first; the button says so. If the save fails, no reboot.
  async function reboot() {
    const c = conn.current;
    if (!c || status === 'rebooting' || acting || writing || saving) return;
    if (unsaved && !(await save())) return;
    setStatus('rebooting');
    setNotice(null);
    const usb = c.transport instanceof WebSerialTransport ? c.transport.port.getInfo() : null;
    const closed = new Promise<void>((resolve) => (rebootWait.current = resolve));
    let ok = false;
    // A board that answers `unsaved: true` straight after never rebooted: it
    // refused, as something (a radio) set a value after the save. A fresh
    // boot has nothing pending.
    let refused = false;
    try {
      await c.client.reboot();
      const portWentAway = await Promise.race([closed.then(() => true), sleep(2500).then(() => false)]);
      rebootWait.current = null;
      if (portWentAway && c.transport instanceof WebSocketTransport) {
        conn.current = null;
        ok = await reopenBench(c.transport.url, 20000);
      } else if (portWentAway && usb) {
        // matek_h743: native USB re-enumerates.
        conn.current = null;
        await c.transport.close();
        const port = await waitForPort(usb, 15000);
        if (port) {
          await sleep(300);
          ok = await openTransport(new WebSerialTransport(port));
        }
      } else {
        // afroflight32: the USB-serial chip stays connected while the board resets behind it.
        for (let i = 0; i < 6 && !ok; i++) {
          await sleep(1000);
          try {
            const loaded = await load(c.client);
            applyLoaded(loaded);
            refused = loaded.info.unsaved === true;
            ok = !refused;
            if (refused) break;
          } catch {
            /* still booting */
          }
        }
      }
    } catch {
      ok = false;
    }
    rebootWait.current = null;
    if (ok) {
      setRebootUnsaved(false);
      setRebootSaved(false);
      setStatus('connected');
      setNotice({ kind: 'info', key: 'reboot.done' });
    } else {
      if (conn.current) setStatus('connected');
      else {
        clearBoard();
        setStatus('idle');
      }
      setNotice({ kind: 'error', key: refused ? 'reboot.refused' : 'reboot.failed' });
    }
  }

  const rebootNeeded = rebootUnsaved || rebootSaved;
  const dirtyCount = params.filter((p) => isDirty(p, drafts[p.name])).length;
  const invalidCount = params.filter((p) => drafts[p.name] !== undefined && !isValidDraft(p, drafts[p.name])).length;

  return {
    status,
    info,
    params,
    drafts,
    replies,
    notice,
    rebootNeeded,
    unsaved,
    saving,
    writing,
    acting,
    actionReplies,
    dirtyCount,
    invalidCount,
    client: () => conn.current?.client ?? null,
    connect,
    connectBench,
    connectSim,
    disconnect,
    setDraft,
    revert,
    write,
    save,
    discard,
    reboot,
    runAction,
  };
}

export type Board = ReturnType<typeof useBoard>;
