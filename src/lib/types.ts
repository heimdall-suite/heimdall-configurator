// Shapes of heimdall-helm's `cfg` replies (proto 2: set, then save, helm#149).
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
  reset?: string; // why it last started: power-on, software, watchdog, brownout... (board_reset_cause)
  servos: number;
  uart: string;
  i2c: string;
  slots: SlotInfo[];
  stream?: string[]; // groups this build can stream (helm#71); absent on older firmware
  actions?: string[]; // `<target>.<action>` it can run as `cfg <target> <action>` (helm#135)
  unsaved?: boolean; // some setting is set but not saved, by any writer (helm#149)
}

// ---- live data (helm#71: `cfg fields`, `cfg stream`) ----

export type FieldKind = 'number' | 'enum' | 'date' | 'time';

// One streamable value from `cfg fields`.
export interface LiveField {
  t: 'field';
  name: string;
  group: string;
  kind?: FieldKind; // default number
  unit?: string;
  dp?: number; // decimals worth showing, default 0
  choices?: [number, string][];
}

export interface StreamReply {
  t: 'stream';
  status: ReplyStatus;
  code?: string;
  group?: string;
  rates?: Record<string, number>; // effective (clamped) Hz per group
}

export interface RcFrame {
  t: 'rc';
  ch: number[]; // raw, 172..1811 with 992 at center (SBUS/CRSF ticks)
  fs: number; // receiver's own failsafe flag
  lost: number; // frames lost since boot
  age: number; // ms since the last frame
}

export interface OutFrame {
  t: 'out';
  us: number[]; // per physical slot, 0 = no pulses
}

// `telem` line: field name -> value, null when failed or stale.
export type TelemValues = Record<string, number | null>;

export type ReplyStatus = 'ok' | 'rejected' | 'not_found' | 'failed';

export interface SetReply {
  t: 'set';
  name: string;
  status: ReplyStatus;
  code?: string;
  min?: number;
  max?: number;
  value?: ParamValue; // what is set now (unchanged on failure)
  unsaved?: boolean; // as in BoardInfo, after this set
}

// `cfg save` / `cfg revert` (helm#149). `code` when not ok: flash_write
// (save only: the changes stay unsaved) or busy (another save or revert ran).
export interface SaveReply {
  t: 'save' | 'revert';
  status: ReplyStatus;
  code?: string;
  unsaved?: boolean;
}

// `cfg imu calibrate`'s reply (helm#135). `code` when not ok: moving or
// tilted (rejected: try again), no_data, bad_reading or not_saved (failed:
// a save was running, nothing set). An ok result is set, not saved (helm#149).
export interface ActionReply {
  t: string;
  target: string;
  status: ReplyStatus;
  code?: string;
  unsaved?: boolean;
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

// A transport the app can open and close: Web Serial, or the dev simulator.
export interface Connectable extends Transport {
  open(): Promise<void>;
  close(): Promise<void>;
  onClose: ((e: { requested: boolean }) => void) | null;
}
