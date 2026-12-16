import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CfgClient, CfgError, LineSplitter, SUPPORTED_PROTO, encodeValue, parseLine } from '../src/lib/cfg.ts';
import { SimBoard, fixtureParams } from './sim.ts';

test('LineSplitter keeps a partial line until its newline arrives', () => {
  const s = new LineSplitter();
  assert.deepEqual(s.push('{"t":"set","na'), []);
  assert.deepEqual(s.push('me":"x"}\r\n{"t"'), ['{"t":"set","name":"x"}']);
  assert.deepEqual(s.push(':"end","n":0}\r\n'), ['{"t":"end","n":0}']);
});

test('parseLine ignores echo and non-JSON lines', () => {
  assert.equal(parseLine('cfg set out1.center 1500'), null);
  assert.equal(parseLine(''), null);
  assert.equal(parseLine('{broken'), null);
  assert.deepEqual(parseLine('{"t":"end","n":1}'), { t: 'end', n: 1 });
  assert.deepEqual(parseLine('> {"t":"end","n":1}'), { t: 'end', n: 1 });
});

test('encodeValue matches what the firmware parses', () => {
  assert.equal(encodeValue({ kind: 'port' }, 'none'), 'none');
  assert.equal(encodeValue({ kind: 'port' }, 'c'), 'c');
  assert.equal(encodeValue({ kind: 'bool' }, true), '1');
  assert.equal(encodeValue({ kind: 'number' }, 1520), '1520');
  assert.equal(encodeValue({ kind: 'enum' }, 3), '3');
});

test('info and params round-trip through echo and 64-byte chunks', async () => {
  const board = new SimBoard();
  const client = new CfgClient(board);
  const info = await client.info();
  assert.equal(info.board, 'matek_h743');
  assert.equal(info.proto, SUPPORTED_PROTO);
  assert.equal(info.unsaved, false);
  const params = await client.params();
  assert.equal(params.length, fixtureParams.length);
  assert.equal(params.length, 47);
});

test('set returns rejections as replies, not exceptions', async () => {
  const board = new SimBoard();
  const client = new CfgClient(board);
  const center = board.get('out1.center');
  const ok = await client.set(center, 1520);
  assert.equal(ok.status, 'ok');
  assert.equal(ok.value, 1520);

  const range = await client.set(center, 3000);
  assert.deepEqual([range.status, range.code, range.min, range.max, range.value], ['rejected', 'range', 500, 2500, 1520]);

  const choice = await client.set(board.get('servo_rate'), 2);
  assert.equal(choice.code, 'choice');

  const claimed = await client.set(board.get('gps.port'), 'e');
  assert.equal(claimed.code, 'port_claimed');

  const unknown = await client.set({ name: 'nosuch', kind: 'number' }, 1);
  assert.deepEqual([unknown.status, unknown.code], ['not_found', 'unknown_param']);
});

test('requests run one at a time, in order', async () => {
  const board = new SimBoard();
  const client = new CfgClient(board);
  const [a, b, c] = await Promise.all([
    client.set(board.get('out1.center'), 1510),
    client.info(),
    client.set(board.get('out1.center'), 1490),
  ]);
  assert.equal(a.value, 1510);
  assert.equal(b.t, 'info');
  assert.equal(c.value, 1490);
  assert.deepEqual(board.writes, ['cfg set out1.center 1510\n', 'cfg info\n', 'cfg set out1.center 1490\n']);
});

test('a silent board times out, and the next request still works', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const board = new SimBoard();
  board.silent = true;
  const client = new CfgClient(board);
  const pending = client.info();
  // the request starts on a later microtask (it's queued); let it arm its timer
  await new Promise((r) => setImmediate(r));
  t.mock.timers.tick(2000);
  await assert.rejects(pending, (e) => e instanceof CfgError && e.code === 'timeout');
  t.mock.timers.reset();

  board.silent = false;
  assert.equal((await client.info()).t, 'info');
});

test('abort fails the pending request with closed', async () => {
  const board = new SimBoard();
  board.silent = true;
  const client = new CfgClient(board);
  const pending = client.info();
  await new Promise((r) => setTimeout(r, 0));
  client.abort();
  await assert.rejects(pending, (e) => e instanceof CfgError && e.code === 'closed');
});
