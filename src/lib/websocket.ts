// WebSocket transport: a board's CLI through a bridge (websockify) that
// passes the bytes on unchanged, in binary frames.
import { LineSplitter } from './cfg.ts';
import type { Connectable } from './types.ts';

const OPEN_TIMEOUT_MS = 8000;
const CLOSE_TIMEOUT_MS = 1000;

export class WebSocketTransport implements Connectable {
  onLine: ((line: string) => void) | null = null;
  onClose: ((e: { requested: boolean }) => void) | null = null;

  readonly url: string;
  #ws: WebSocket | null = null;
  #closing = false;
  #closed: Promise<void> = Promise.resolve();
  #encoder = new TextEncoder();

  constructor(url: string) {
    this.url = url;
  }

  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      ws.binaryType = 'arraybuffer';
      let opened = false;
      const timer = setTimeout(() => {
        reject(new Error('timed out'));
        ws.close();
      }, OPEN_TIMEOUT_MS);
      this.#closed = new Promise((done) => {
        ws.addEventListener('close', () => {
          clearTimeout(timer);
          this.#ws = null;
          done();
          if (opened) this.onClose?.({ requested: this.#closing });
          else reject(new Error('could not connect'));
        });
      });
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        opened = true;
        this.#ws = ws;
        resolve();
      });
      const decoder = new TextDecoder();
      const splitter = new LineSplitter();
      ws.addEventListener('message', (e: MessageEvent<unknown>) => {
        const text =
          e.data instanceof ArrayBuffer ? decoder.decode(e.data, { stream: true }) : typeof e.data === 'string' ? e.data : '';
        for (const line of splitter.push(text)) this.onLine?.(line);
      });
    });
  }

  async write(text: string): Promise<void> {
    if (this.#ws?.readyState !== WebSocket.OPEN) throw new Error('not connected');
    this.#ws.send(this.#encoder.encode(text));
  }

  async close(): Promise<void> {
    this.#closing = true;
    if (!this.#ws) return;
    this.#ws.close();
    // A peer that's gone never answers the close; don't wait for it.
    await Promise.race([this.#closed, new Promise((r) => setTimeout(r, CLOSE_TIMEOUT_MS))]);
  }
}
