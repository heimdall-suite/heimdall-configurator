// Shapes of heimdall-helm's `cfg` replies (proto 1).
// Source of truth: heimdall-helm/.docs/cli.md -> "Machine interface (`cfg`)".

export type ParamKind = 'number' | 'bool' | 'enum' | 'port';
export type ParamValue = number | string; // ports are a letter or "none"

export interface Param {
  t: 'param';
  name: string;
  kind: ParamKind;
  value: ParamValue;
  default: ParamValue;
  min?: number;
  max?: number;
  unit?: string;
  choices?: [number, string][];
  transport?: 'uart' | 'i2c';
  apply: 'live' | 'reboot';
  hidden?: boolean;
}

export interface SlotInfo {
  i: number;
  label: string;
  src: string; // "ch<N>" (passthrough) or a function name ("pitch")
}

export interface BoardInfo {
  t: 'info';
  proto: number;
  board: string;
  fw: string;
  servos: number;
  uart: string;
  i2c: string;
  slots: SlotInfo[];
}

export type ReplyStatus = 'ok' | 'rejected' | 'not_found' | 'failed';

export interface SetReply {
  t: 'set';
  name: string;
  status: ReplyStatus;
  code?: string;
  min?: number;
  max?: number;
  value?: ParamValue; // what the board stores now (unchanged on failure)
}

export interface CfgMessage {
  t: string;
  [key: string]: unknown;
}

// Anything that moves lines of text: Web Serial in the app, a simulated board in tests.
export interface Transport {
  write(text: string): Promise<void>;
  onLine: ((line: string) => void) | null;
}
