// English catalog, and the fallback for every other locale.
// Keys: param.<name> (out<N>.* share param.out.<field>), choice.<param>.<value>,
// error.<code> (status/code from the board's `cfg set` reply, see helm .docs/cli.md).
const en = {
  'app.title': 'Heimdall Configurator',
  'app.tagline': 'Settings for Heimdall Suite devices, over USB',

  'lang.label': 'Language',
  'lang.en': 'English',
  'lang.sv': 'Svenska',

  'browser.unsupported':
    'This browser can’t talk to USB serial devices. Use Chrome or Edge on a desktop computer.',

  'conn.connect': 'Connect',
  'conn.disconnect': 'Disconnect',
  'conn.connecting': 'Connecting…',
  'conn.hint': 'Plug the board in over USB, then press Connect and pick its port.',
  'conn.lost': 'The board disconnected.',
  'conn.not_helm':
    'No reply from the board. Is this a Heimdall Helm board with firmware that has the cfg interface (helm#69 or newer)?',
  'conn.proto_mismatch':
    'This board speaks protocol version {proto}, but this configurator supports version {supported}. Update the configurator or the firmware.',
  'conn.open_failed': 'Couldn’t open the port. Is another program (a terminal or PlatformIO) using it?',

  'board.board': 'Board',
  'board.fw': 'Firmware',
  'board.servos': 'Outputs',

  'settings.show_hidden': 'Show hidden settings',

  'group.outputs': 'Outputs',
  'group.servo': 'Servos',
  'group.input': 'Receiver input',
  'group.telemetry': 'Telemetry',
  'group.gps': 'GPS',
  'group.pitch': 'Pitch',
  'group.mag': 'Compass',
  'group.other': 'Other',

  'outputs.help':
    'Pick what drives each output: a receiver channel, a function such as Pitch, or off. A new source takes effect after a reboot. Trim and reverse only apply to function outputs; channel outputs send the receiver channel as is, so set their endpoints, subtrim and reverse in the transmitter.',
  'outputs.col.slot': 'Output',
  'outputs.col.source': 'Source',
  'outputs.passthrough_note': 'Set in the transmitter',
  'outputs.off_note': 'No pulses',
  'src.channel': 'CH{n}',
  'src.function.pitch': 'Pitch',
  'src.off': 'Off',
  'src.none': 'None',

  'param.out.min': 'Min',
  'param.out.center': 'Center',
  'param.out.max': 'Max',
  'param.out.reversed': 'Reversed',
  'param.out.src': 'Source',
  'param.pitch.mode.ch': 'Mode channel',
  'param.pitch.mode.ch.help': 'A 3-position switch: off, limit, active.',
  'param.pitch.target.ch': 'Target channel',
  'param.servo_rate': 'Servo update rate',
  'param.servo_rate.help': 'Applies to every output. Analog servos need 50 Hz; faster rates are for digital servos only.',
  'param.input.port': 'Port',
  'param.input.protocol': 'Protocol',
  'param.input.source': 'Source',
  'param.telemetry.port': 'Port',
  'param.telemetry.protocol': 'Protocol',
  'param.telemetry.source': 'Source',
  'param.gps.port': 'Port',
  'param.gps.protocol': 'Protocol',
  'param.gps.source': 'Source',
  'param.mag.port': 'Port',
  'param.mag.protocol': 'Protocol',
  'param.mag.source': 'Source',
  'param.test_counter': 'Test counter',
  'param.input_mode': 'Input mode (legacy)',

  'choice.source.0': 'None',
  'choice.source.1': 'Direct',
  'choice.source.2': 'Onboard',

  'port.none': 'None',
  'port.letter': 'Port {letter}',

  'unit.us': 'µs',
  'apply.reboot': 'after reboot',
  'apply.reboot.title': 'Takes effect after the board reboots',

  'changes.none': 'No unsaved changes',
  'changes.count': '{n} unsaved changes',
  'changes.count.one': '1 unsaved change',
  'action.write': 'Write to board',
  'action.writing': 'Writing…',
  'action.revert': 'Revert',
  'write.done': 'Saved.',
  'write.partial': 'Some changes weren’t saved. See the marked fields.',

  'field.invalid_number': 'Enter a whole number.',
  'field.saved': 'Saved',

  'reboot.needed': 'Some saved changes take effect after a reboot.',
  'reboot.button': 'Reboot now',
  'reboot.blocked': 'Write or revert your unsaved changes first.',
  'reboot.rebooting': 'Rebooting…',
  'reboot.done': 'The board rebooted and reconnected.',
  'reboot.failed': 'The board didn’t come back. Unplug it, plug it in again and press Connect.',

  'error.range': 'Out of range: {min}–{max}',
  'error.range.unit': 'Out of range: {min}–{max} {unit}',
  'error.order': 'Must keep min ≤ center ≤ max.',
  'error.bool': 'Must be on or off.',
  'error.choice': 'Not one of the allowed values.',
  'error.format': 'The board couldn’t read that value.',
  'error.port_missing': 'This board doesn’t have that port.',
  'error.port_claimed': 'That port is already used by something else.',
  'error.unknown_param':
    'The board doesn’t know this setting. The configurator and firmware may be out of step: reconnect to reload.',
  'error.unknown_command': 'The board didn’t understand the command. Is the firmware up to date?',
  'error.flash_write': 'The board couldn’t save the value. Nothing was changed.',
  'error.timeout': 'No reply from the board.',
  'error.closed': 'The connection was lost.',
  'error.bad_reply': 'The board sent an unexpected reply.',
  'error.generic': 'Error: {code}',
} as const;

export type MessageKey = keyof typeof en;
export default en;
