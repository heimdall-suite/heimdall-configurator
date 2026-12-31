// The bench: boards on a Raspberry Pi, reached over the network instead of
// USB. The address is each user's own, typed in and kept in this browser.

// The bridge picks the board by `?token=`; the names are its token file's.
export const BENCH_BOARDS = [
  { token: 'matek', board: 'matek_h743' },
  { token: 'nexus', board: 'nexus_xr' },
  { token: 'naze', board: 'afroflight32' },
] as const;

export type BenchToken = (typeof BENCH_BOARDS)[number]['token'];

export function isBenchToken(s: unknown): s is BenchToken {
  return BENCH_BOARDS.some((b) => b.token === s);
}

function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

export type BenchAddress = { url: string } | { error: 'bench.bad_address' | 'bench.insecure' };

// Accepts what people paste: a bare host name, or a ws(s)/http(s) address.
// A bare name means wss. `securePage`: an https page can't open ws:// to
// anything but this computer; the browser would block it without saying why.
export function parseBenchAddress(text: string, securePage: boolean): BenchAddress {
  const s = text.trim();
  if (s === '') return { error: 'bench.bad_address' };
  let u: URL;
  try {
    u = new URL(s.includes('://') ? s : `wss://${s}`);
  } catch {
    return { error: 'bench.bad_address' };
  }
  const secure = u.protocol === 'wss:' || u.protocol === 'https:';
  if (!secure && u.protocol !== 'ws:' && u.protocol !== 'http:') return { error: 'bench.bad_address' };
  if (u.username || u.password) return { error: 'bench.bad_address' };
  if (!secure && securePage && !isLoopback(u.hostname)) return { error: 'bench.insecure' };
  return { url: `${secure ? 'wss' : 'ws'}://${u.host}${u.pathname}` };
}

export function benchBoardUrl(url: string, token: BenchToken): string {
  return `${url}?token=${token}`;
}

const KEY_ADDRESS = 'bench.address';
const KEY_BOARD = 'bench.board';

export function loadBench(): { address: string; token: BenchToken } {
  try {
    const token = localStorage.getItem(KEY_BOARD);
    return {
      address: localStorage.getItem(KEY_ADDRESS) ?? '',
      token: isBenchToken(token) ? token : BENCH_BOARDS[0].token,
    };
  } catch {
    return { address: '', token: BENCH_BOARDS[0].token }; // storage blocked
  }
}

export function saveBench(address: string, token: BenchToken): void {
  try {
    localStorage.setItem(KEY_ADDRESS, address);
    localStorage.setItem(KEY_BOARD, token);
  } catch {
    /* storage blocked: it just isn't remembered */
  }
}
