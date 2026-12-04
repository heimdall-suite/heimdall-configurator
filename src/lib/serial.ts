// Web Serial transport: opens a port and turns its byte stream into lines.
// Works for both helm boards: matek_h743's native USB CDC port and
// afroflight32's USB-to-serial chip both run the CLI at 115200 baud.
import { LineSplitter } from './cfg.ts';
import type { Connectable } from './types.ts';

export const BAUD_RATE = 115200;

export function serialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

export class WebSerialTransport implements Connectable {
  onLine: ((line: string) => void) | null = null;
  onClose: ((e: { requested: boolean }) => void) | null = null;

  readonly port: SerialPort;
  #reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  #closing = false;
  #readLoop: Promise<void> | null = null;
  #encoder = new TextEncoder();

  constructor(port: SerialPort) {
    this.port = port;
  }

  async open(): Promise<void> {
    await this.port.open({ baudRate: BAUD_RATE });
    // Some USB-serial chips only pass data once DTR is asserted.
    try {
      await this.port.setSignals({ dataTerminalReady: true, requestToSend: true });
    } catch {
      /* not supported by every driver; harmless */
    }
    this.#readLoop = this.#read();
  }

  async write(text: string): Promise<void> {
    const writable = this.port.writable;
    if (!writable) throw new Error('port is not open');
    const writer = writable.getWriter();
    try {
      await writer.write(this.#encoder.encode(text));
    } finally {
      writer.releaseLock();
    }
  }

  async close(): Promise<void> {
    this.#closing = true;
    try {
      await this.#reader?.cancel();
    } catch {
      /* already gone */
    }
    await this.#readLoop;
    try {
      await this.port.close();
    } catch {
      /* already closed, e.g. after a USB disconnect */
    }
  }

  async #read(): Promise<void> {
    const decoder = new TextDecoder();
    const splitter = new LineSplitter();
    // `readable` is replaced after a recoverable error (framing/parity) and
    // becomes null when the device is gone (unplug or USB re-enumeration).
    while (this.port.readable && !this.#closing) {
      const reader = this.port.readable.getReader();
      this.#reader = reader;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          for (const line of splitter.push(decoder.decode(value, { stream: true }))) this.onLine?.(line);
        }
      } catch {
        /* fall through: retry if the port is still readable */
      } finally {
        reader.releaseLock();
        this.#reader = null;
      }
    }
    this.onClose?.({ requested: this.#closing });
  }
}
