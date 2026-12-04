import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CfgClient, CfgError } from '../src/lib/cfg.ts';
import {
  EMPTY_LIVE,
  LiveSession,
  applyStream,
  formatField,
  groupFields,
  isStale,
  rcPercent,
  rxState,
  uptime,
  type LiveData,
} from '../src/lib/live.ts';
import { createTranslator } from '../src/lib/i18n.ts';
import { SIM_FIELDS } from '../src/dev/sim.ts';
import en from '../src/i18n/en.ts';
import type { CfgMessage, LiveField, RcFrame } from '../src/lib/types.ts';
import { SimBoard } from './sim.ts';

const settle = () => new Promise((r) => setTimeout(r, 5));

// A sim whose clock the test moves.
function clockedSim() {
  const board = new SimBoard({ live: true });
  let t = 0;
  board.now = () => t;
  return { board, advance: (ms: number) => ((t += ms), board.tick()) };
}

const noTimers = { setInterval: () => 0, clearInterval: () => {} };

test('stream lines bypass requests; a set during a stream still gets its reply', async () => {
  const { board, advance } = clockedSim();
  const client = new CfgClient(board);
  const seen: string[] = [];
  client.onStream = (m) => seen.push(m.t);
  await client.mode();
  await client.stream(['rc', 'out'], 20);
  advance(1);
  const pending = client.set(board.get('out1.center'), 1520);
  advance(60);
  const reply = await pending;
  await settle();
  assert.equal(reply.status, 'ok');
  assert.ok(seen.includes('rc') && seen.includes('out'), seen.join());
});

test('cfg mode turns the echo off', async () => {
  const { board } = clockedSim();
  const client = new CfgClient(board);
  const lines: string[] = [];
  const prev = board.onLine;
  board.onLine = (l) => (lines.push(l), prev?.(l));
  await client.mode();
  lines.length = 0;
  await client.ping();
  assert.deepEqual(lines, ['{"t":"pong"}']);
});

test('fields returns the catalogue in board order and checks the count', async () => {
  const { board } = clockedSim();
  const client = new CfgClient(board);
  const fields = await client.fields();
  assert.deepEqual(
    fields.map((f) => f.name),
    SIM_FIELDS.map((f) => f.name),
  );
  board.inject('{"t":"end","n":3}'); // a stray end with no request: ignored
  await settle();
  assert.equal((await client.ping()) as unknown, undefined);
});

test('stream rejects unknown groups and clamps the rate', async () => {
  const { board } = clockedSim();
  const client = new CfgClient(board);
  const bad = await client.stream(['link'], 5);
  assert.deepEqual([bad.status, bad.code, bad.group], ['rejected', 'unknown_group', 'link']);
  const fast = await client.stream(['rc'], 100);
  assert.deepEqual(fast.rates, { rc: 25 });
  assert.deepEqual((await client.streamOff()).rates, {});
});

test('older firmware: cfg mode is an unknown command', async () => {
  const board = new SimBoard(); // no live support
  const client = new CfgClient(board);
  assert.equal((await client.info()).stream, undefined);
  await assert.rejects(client.mode(), (e) => e instanceof CfgError && e.code === 'unknown_command');
});

test('session: subscribes per rate, collects data, unsubscribes on stop', async () => {
  const { board, advance } = clockedSim();
  const client = new CfgClient(board);
  let data: LiveData = EMPTY_LIVE;
  let fields: LiveField[] = [];
  const session = new LiveSession(client, {
    groups: ['rc', 'out', 'telem', 'future'],
    onChange: (d) => (data = d),
    onFields: (f) => (fields = f),
    ...noTimers,
  });
  await session.start();
  assert.equal(board.machineMode, true);
  assert.deepEqual(board.rates, { rc: 25, out: 25, telem: 5 });
  assert.ok(board.writes.includes('cfg stream rc,out 25\n'));
  assert.ok(board.writes.includes('cfg stream telem 5\n'));
  assert.equal(fields.length, SIM_FIELDS.length);

  advance(1);
  await settle();
  assert.equal(data.rc?.ch.length, 16);
  assert.equal(data.out?.us.length, 8);
  assert.equal(data.telem?.['temp.baro'], null); // FAILED stays null, not 0
  assert.equal(typeof data.telem?.['batt.v'], 'number');

  await session.stop();
  assert.deepEqual(board.rates, {});
  assert.equal(client.onStream, null);
});

test('session: stop while start is still running leaves nothing subscribed', async () => {
  const { board } = clockedSim();
  const client = new CfgClient(board);
  const session = new LiveSession(client, { groups: ['rc', 'out', 'telem'], onChange: () => {}, ...noTimers });
  const starting = session.start();
  await session.stop();
  await starting;
  await settle();
  assert.deepEqual(board.rates, {});
  assert.equal(client.onStream, null);
});

test('session: a late stop does not unhook a newer session', async () => {
  const { board } = clockedSim();
  const client = new CfgClient(board);
  const a = new LiveSession(client, { groups: ['rc'], onChange: () => {}, ...noTimers });
  await a.start();
  const b = new LiveSession(client, { groups: ['rc'], onChange: () => {}, ...noTimers });
  await b.start();
  await a.stop();
  assert.notEqual(client.onStream, null);
  await b.stop();
});

test('session pings on its timer, and the board stops ~2 s after the pings end', async () => {
  const { board, advance } = clockedSim();
  const client = new CfgClient(board);
  let ping: (() => void) | null = null;
  const session = new LiveSession(client, {
    groups: ['rc'],
    onChange: () => {},
    setInterval: (fn) => ((ping = fn), 1),
    clearInterval: () => {},
  });
  await session.start();
  for (let i = 0; i < 5; i++) {
    advance(1000);
    ping!();
    await settle();
  }
  assert.deepEqual(board.rates, { rc: 25 }, 'kept alive by pings');
  advance(2100); // the tab died: no more pings, no stream off
  assert.deepEqual(board.rates, {});
});

test('sim outputs follow the params: reversing a function slot mirrors its pulse', async () => {
  const { board } = clockedSim();
  const client = new CfgClient(board);
  // slot 1 is Pitch (CH12 by default), which the sim swings around center.
  const at = 1500; // ms into the sweep: CH12 well off center
  const before = (board.frame('out', at) as { us: number[] }).us[1];
  await client.set(board.get('out1.reversed'), 1);
  const after = (board.frame('out', at) as { us: number[] }).us[1];
  const center = Number(board.get('out1.center').value);
  assert.notEqual(before, center);
  assert.ok(Math.abs(before - center - (center - after)) <= 1, `${before} vs ${after} around ${center}`);
});

test('applyStream drops malformed frames and keeps nulls', () => {
  const now = 100;
  const bad: CfgMessage = { t: 'rc', ch: 'nope' };
  assert.equal(applyStream(EMPTY_LIVE, bad, now), EMPTY_LIVE);
  assert.equal(applyStream(EMPTY_LIVE, { t: 'out', us: [1, 'x'] }, now), EMPTY_LIVE);
  assert.equal(applyStream(EMPTY_LIVE, { t: 'scope', v: [1] }, now), EMPTY_LIVE);
  const d = applyStream(EMPTY_LIVE, { t: 'telem', 'gps.lat': null, 'batt.v': 12.1, junk: 'x' }, now);
  assert.deepEqual(d.telem, { 'gps.lat': null, 'batt.v': 12.1 });
  assert.equal(d.at.telem, now);
  assert.equal(isStale(d, 'telem', now + 1000), false);
  assert.equal(isStale(d, 'telem', now + 2000), true);
  assert.equal(isStale(d, 'rc', now), true);
});

test('rxState tells failsafe from no frames, like diag rx', () => {
  const rc = (fs: number, age: number): RcFrame => ({ t: 'rc', ch: [], fs, lost: 0, age });
  assert.equal(rxState(rc(0, 5)), 'ok');
  assert.equal(rxState(rc(1, 5)), 'failsafe');
  assert.equal(rxState(rc(1, 900)), 'no_frames');
  // No frame since boot: age keeps pace with the uptime.
  assert.equal(rxState(rc(1, 9_542_300), 9541), 'none');
  assert.equal(rxState(rc(1, 9_000), 9541), 'no_frames'); // lost 9 s ago
  assert.equal(rxState(rc(0, 5), 3), 'ok'); // a frame early on is no frame lost
  const d = applyStream(EMPTY_LIVE, { t: 'telem', 'sys.up': 9541 }, 1000);
  assert.equal(uptime(d, 1500), 9541);
  assert.equal(uptime(d, 5000), null); // stale: frozen, so not to be compared
  assert.equal(rcPercent(172), -100);
  assert.equal(rcPercent(992), 0);
  assert.equal(rcPercent(1811), 100);
});

test('groupFields keeps the board order', () => {
  const g = groupFields(SIM_FIELDS);
  assert.deepEqual(
    g.map((x) => x.id),
    ['battery', 'gps', 'baro', 'temp', 'pitch', 'attitude', 'sys'],
  );
  assert.deepEqual(
    g[0].fields.map((f) => f.name),
    ['batt.v', 'batt.a'],
  );
});

test('formatField: decimals, missing values, enums, date and time', () => {
  const sv = createTranslator('sv');
  const enT = createTranslator('en');
  const f = (x: Partial<LiveField>): LiveField => ({ t: 'field', name: 'x', group: 'g', ...x });
  assert.equal(formatField(sv, f({ dp: 2 }), 12.345), '12,35');
  assert.equal(formatField(enT, f({ dp: 2 }), 12.345), '12.35');
  assert.equal(formatField(enT, f({}), 101325), '101325');
  assert.equal(formatField(enT, f({}), null), '–');
  assert.equal(formatField(enT, f({}), undefined), '–');
  const mode = SIM_FIELDS.find((x) => x.name === 'pitch.mode')!;
  assert.equal(formatField(sv, mode, 2), 'Aktiv');
  assert.equal(formatField(enT, { ...mode, name: 'other.mode' }, 1), 'LIMIT'); // no key: firmware label
  assert.equal(formatField(enT, mode, 7), '7');
  assert.equal(formatField(enT, f({ kind: 'date' }), 261202), 'Dec 2, 2026');
  assert.equal(formatField(enT, f({ kind: 'date' }), 261340), '–');
  assert.equal(formatField(enT, f({ kind: 'time' }), 93005), '09:30:05 UTC');
  assert.equal(formatField(enT, f({ kind: 'time' }), 250000), '–');
});

test('every field and group the sim streams has an English label', () => {
  for (const f of SIM_FIELDS) {
    assert.ok(`live.field.${f.name}` in en, f.name);
    assert.ok(`live.group.${f.group}` in en, f.group);
  }
});

test('session: a page can ask for another rate per group', async () => {
  const { board } = clockedSim();
  const client = new CfgClient(board);
  const session = new LiveSession(client, { groups: ['rc', 'telem'], rates: { telem: 10 }, onChange: () => {}, ...noTimers });
  await session.start();
  assert.deepEqual(board.rates, { rc: 25, telem: 10 });
  await session.stop();
});

// A client whose replies the test controls.
function stubClient(over: Partial<Record<'stream' | 'ping', (...a: never[]) => Promise<unknown>>> = {}) {
  const calls: string[] = [];
  const client = {
    onStream: null,
    mode: async () => void calls.push('mode'),
    fields: async () => (calls.push('fields'), []),
    stream: async (groups: string[], hz: number) => {
      calls.push(`stream ${groups.join(',')} ${hz}`);
      return { t: 'stream', status: 'ok' };
    },
    streamOff: async () => (calls.push('off'), { t: 'stream', status: 'ok' }),
    ping: async () => void calls.push('ping'),
    ...over,
  };
  return { client: client as unknown as CfgClient, calls };
}

test('session: pings wait for the last one, so they cannot pile up on a silent board', async () => {
  let answer: (() => void) | null = null;
  const { client, calls } = stubClient({
    ping: () => (calls.push('ping'), new Promise<void>((r) => (answer = r))),
  });
  let tick: (() => void) | null = null;
  const session = new LiveSession(client, {
    groups: ['rc'],
    onChange: () => {},
    setInterval: (fn) => ((tick = fn), 1),
    clearInterval: () => {},
  });
  await session.start();
  for (let i = 0; i < 4; i++) tick!(); // four seconds, no answer
  assert.equal(calls.filter((c) => c === 'ping').length, 1);
  answer!();
  await settle();
  tick!();
  assert.equal(calls.filter((c) => c === 'ping').length, 2);
  await session.stop();
});

test('session: a refused stream fails start, so the page can say so', async () => {
  const { client } = stubClient({
    stream: async () => ({ t: 'stream', status: 'rejected', code: 'unknown_group', group: 'rc' }),
  });
  const session = new LiveSession(client, { groups: ['rc'], onChange: () => {}, ...noTimers });
  await assert.rejects(session.start(), (e: unknown) => e instanceof CfgError && e.code === 'stream_rejected');
});
