// Set, then save (helm#149, cfg protocol 2): `cfg set` changes RAM only,
// `cfg save` keeps it, `cfg revert` drops it, and replies carry `unsaved`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CfgClient } from '../src/lib/cfg.ts';
import { SimBoard } from './sim.ts';

test('cfg set changes the value but not what is saved, and says so', async () => {
  const board = new SimBoard();
  const client = new CfgClient(board);
  assert.equal((await client.info()).unsaved, false);
  const ok = await client.set(board.get('out1.center'), 1520);
  assert.deepEqual([ok.status, ok.value, ok.unsaved], ['ok', 1520, true]);
  assert.equal(board.saved.get('out1.center'), 1500);
  // A rejection still says where the board stands.
  const range = await client.set(board.get('out1.center'), 3000);
  assert.deepEqual([range.status, range.unsaved], ['rejected', true]);
  assert.equal((await client.info()).unsaved, true);
});

test('cfg save keeps every pending change', async () => {
  const board = new SimBoard();
  const client = new CfgClient(board);
  await client.set(board.get('out1.center'), 1520);
  assert.deepEqual(await client.save(), { t: 'save', status: 'ok', unsaved: false });
  assert.equal(board.saved.get('out1.center'), 1520);
  assert.equal((await client.info()).unsaved, false);
});

test('cfg revert drops every pending change, and the values go back', async () => {
  const board = new SimBoard();
  const client = new CfgClient(board);
  await client.set(board.get('out1.center'), 1520);
  assert.deepEqual(await client.revert(), { t: 'revert', status: 'ok', unsaved: false });
  const params = await client.params();
  assert.equal(params.find((p) => p.name === 'out1.center')?.value, 1500);
});

test('a failed save is a reply, and the changes stay unsaved', async () => {
  const board = new SimBoard();
  const client = new CfgClient(board);
  await client.set(board.get('out1.center'), 1520);
  board.saveResult = 'flash_write';
  assert.deepEqual(await client.save(), { t: 'save', status: 'failed', code: 'flash_write', unsaved: true });
  board.saveResult = 'busy';
  assert.equal((await client.save()).code, 'busy');
  assert.equal(board.saved.get('out1.center'), 1500);
  board.saveResult = 'ok';
  assert.equal((await client.save()).status, 'ok');
});

test('reboot is refused while anything is unsaved, and goes ahead after a save', async () => {
  const board = new SimBoard();
  const client = new CfgClient(board);
  await client.set(board.get('servo_rate'), 1);
  await client.reboot();
  assert.equal(board.rebooted, 0);
  // Still answering, unlike a board that's resetting.
  assert.equal((await client.info()).unsaved, true);
  await client.save();
  await client.reboot();
  assert.equal(board.rebooted, 1);
});
