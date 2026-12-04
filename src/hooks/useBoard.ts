// Connection, loading, writing and rebooting a board, as one React hook.
import { useRef, useState } from 'react';
import { CfgClient, CfgError, SUPPORTED_PROTO } from '@/lib/cfg.ts';
import { WebSerialTransport } from '@/lib/serial.ts';
import { draftValue, isDirty, isValidDraft, needsReboot, writeEdits, type Edit } from '@/lib/model.ts';
import type { ActionReply, BoardInfo, Connectable, Param, SetReply } from '@/lib/types.ts';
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
  const [rebootNeeded, setRebootNeeded] = useState(false);
  const [writing, setWriting] = useState(false);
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
    setRebootNeeded(false);
    setActionReplies({});
  }

  function applyLoaded(l: Loaded) {
    setInfo(l.info);
    setParams(l.params);
    setDrafts({});
    setReplies({});
  }

  async function openTransport(transport: Connectable): Promise<boolean> {
    setStatus('connecting');
    setNotice(null);
    try {
      await transport.open();
    } catch {
      setStatus('idle');
      setNotice({ kind: 'error', key: 'conn.open_failed' });
      return false;
    }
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
      if (!requested) {
        clearBoard();
        setStatus('idle');
        setNotice({ kind: 'error', key: 'conn.lost' });
      }
    };
    try {
      await transport.write('\n'); // clear anything half-typed in the shell
      applyLoaded(await load(client));
      setStatus('connected');
      return true;
    } catch (e) {
      clearBoard();
      setStatus('idle');
      setNotice(loadErrorNotice(e));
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

  async function write() {
    const c = conn.current;
    if (!c || writing || acting) return;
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
    if (needsReboot(params, result)) setRebootNeeded(true);
  }

  // Runs a board action. Calibration rewrites params (imu.gyro.*, imu.level.*,
  // imu.calibrated) on the board, so they're read again; an unwritten edit to
  // one of those would undo it, so those drafts go.
  async function runAction(id: string) {
    const c = conn.current;
    if (!c || acting || writing || status !== 'connected') return;
    setActing(id);
    setActionReplies((r) => omit(r, id));
    // Disconnected, or another board, by the time a reply comes: not its result.
    const same = () => conn.current === c;
    try {
      const reply = await c.client.action(id);
      if (same()) setActionReplies((r) => ({ ...r, [id]: reply }));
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

  async function reboot() {
    const c = conn.current;
    if (!c || status === 'rebooting' || acting) return;
    setStatus('rebooting');
    setNotice(null);
    const usb = c.transport instanceof WebSerialTransport ? c.transport.port.getInfo() : null;
    const closed = new Promise<void>((resolve) => (rebootWait.current = resolve));
    let ok = false;
    try {
      await c.client.reboot();
      const portWentAway = await Promise.race([closed.then(() => true), sleep(2500).then(() => false)]);
      rebootWait.current = null;
      if (portWentAway && usb) {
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
            applyLoaded(await load(c.client));
            ok = true;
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
      setRebootNeeded(false);
      setStatus('connected');
      setNotice({ kind: 'info', key: 'reboot.done' });
    } else {
      if (conn.current) setStatus('connected');
      else {
        clearBoard();
        setStatus('idle');
      }
      setNotice({ kind: 'error', key: 'reboot.failed' });
    }
  }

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
    writing,
    acting,
    actionReplies,
    dirtyCount,
    invalidCount,
    client: () => conn.current?.client ?? null,
    connect,
    connectSim,
    disconnect,
    setDraft,
    revert,
    write,
    reboot,
    runAction,
  };
}

export type Board = ReturnType<typeof useBoard>;
