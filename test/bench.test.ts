import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { benchBoardUrl, parseBenchAddress } from '../src/lib/bench.ts';
import { CfgClient, CfgError } from '../src/lib/cfg.ts';
import { WebSocketTransport } from '../src/lib/websocket.ts';
import { SimBoard, fixtureParams } from './sim.ts';

test('bench address: a bare name means wss', () => {
  assert.deepEqual(parseBenchAddress(' bench.example.com ', true), { url: 'wss://bench.example.com/' });
  assert.deepEqual(parseBenchAddress('bench.example.com:8443', true), { url: 'wss://bench.example.com:8443/' });
  assert.deepEqual(parseBenchAddress('https://bench.example.com/b', true), { url: 'wss://bench.example.com/b' });
  // A token pasted along with it doesn't end up in there twice.
  assert.deepEqual(parseBenchAddress('wss://bench.example.com/?token=naze', true), { url: 'wss://bench.example.com/' });
  assert.equal(benchBoardUrl('wss://bench.example.com/', 'nexus'), 'wss://bench.example.com/?token=nexus');
});

test('bench address: plain ws only from an http page, or to this computer', () => {
  assert.deepEqual(parseBenchAddress('ws://10.0.0.5:8080', false), { url: 'ws://10.0.0.5:8080/' });
  assert.deepEqual(parseBenchAddress('ws://10.0.0.5:8080', true), { error: 'bench.insecure' });
  assert.deepEqual(parseBenchAddress('ws://localhost:8080', true), { url: 'ws://localhost:8080/' });
});

test('bench address: rejects what it can’t use', () => {
  for (const s of ['', '  ', 'ftp://x', 'wss://', 'two words', 'wss://user:pw@host']) {
    assert.deepEqual(parseBenchAddress(s, true), { error: 'bench.bad_address' }, s);
  }
});

// A minimal WebSocket server standing in for websockify: binary frames, each
// holding whatever bytes the board sent.
interface Bridge {
  url: string;
  requests: string[];
  drop(): void;
}

function frame(payload: Buffer, opcode = 2): Buffer {
  assert.ok(payload.length < 126);
  return Buffer.concat([Buffer.from([0x80 | opcode, payload.length]), payload]);
}

async function startBridge(t: TestContext, onText: (text: string, send: (b: Buffer) => void) => void): Promise<Bridge> {
  const sockets = new Set<Duplex>();
  const requests: string[] = [];
  const server = createServer();
  server.on('upgrade', (req, socket) => {
    requests.push(req.url ?? '');
    sockets.add(socket);
    socket.on('error', () => {});
    const accept = createHash('sha1')
      .update(`${req.headers['sec-websocket-key'] ?? ''}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    let buf = Buffer.alloc(0);
    socket.on('data', (d: Buffer) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 6) {
        const len = buf[1] & 0x7f;
        if (buf.length < 6 + len) return;
        const mask = buf.subarray(2, 6);
        const data = Buffer.from(buf.subarray(6, 6 + len).map((b, i) => b ^ mask[i % 4]));
        const opcode = buf[0] & 0x0f;
        buf = buf.subarray(6 + len);
        if (opcode === 8) {
          socket.end(frame(data, 8));
          return;
        }
        assert.equal(opcode, 2, 'the client sends binary frames');
        onText(data.toString(), (b) => {
          for (let i = 0; i < b.length; i += 64) socket.write(frame(b.subarray(i, i + 64)));
        });
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    for (const s of sockets) s.destroy();
    server.close();
  });
  return {
    url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    requests,
    drop: () => sockets.forEach((s) => s.destroy()),
  };
}

test('websocket: info and params through a bridge, for the chosen board', async (t) => {
  const sim = new SimBoard();
  let send: (b: Buffer) => void = () => {};
  sim.onLine = (line) => send(Buffer.from(`${line}\r\n`));
  const bridge = await startBridge(t, (text, s) => {
    send = s;
    void sim.write(text);
  });
  const transport = new WebSocketTransport(benchBoardUrl(bridge.url, 'matek'));
  const client = new CfgClient(transport);
  let closed: boolean | null = null;
  transport.onClose = ({ requested }) => (closed = requested);
  await transport.open();
  assert.deepEqual(bridge.requests, ['/?token=matek']);
  assert.equal((await client.info()).board, 'matek_h743');
  assert.equal((await client.params()).length, fixtureParams.length);
  await transport.close();
  assert.equal(closed, true);
  await assert.rejects(transport.write('x'));
});

test('websocket: a character split between frames survives', async (t) => {
  const bridge = await startBridge(t, (_text, send) => {
    const b = Buffer.from('22 °C\r\n');
    send(b.subarray(0, 4)); // ends inside the two-byte degree sign
    send(b.subarray(4));
  });
  const transport = new WebSocketTransport(bridge.url);
  const line = new Promise<string>((r) => (transport.onLine = r));
  await transport.open();
  await transport.write('x');
  assert.equal(await line, '22 °C');
  await transport.close();
});

test('websocket: the board going away fails the request and reports it', async (t) => {
  const bridge = await startBridge(t, () => bridge.drop());
  const transport = new WebSocketTransport(bridge.url);
  const client = new CfgClient(transport);
  let requested: boolean | null = null;
  transport.onClose = (e) => {
    requested = e.requested;
    client.abort();
  };
  await transport.open();
  await assert.rejects(client.info(), (e) => e instanceof CfgError && e.code === 'closed');
  assert.equal(requested, false);
});

test('websocket: nobody listening rejects open', async () => {
  const transport = new WebSocketTransport('ws://127.0.0.1:1/');
  let closes = 0;
  transport.onClose = () => closes++;
  await assert.rejects(transport.open());
  assert.equal(closes, 0);
});
