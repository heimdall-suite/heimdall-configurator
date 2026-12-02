// Svenska. The type makes the compiler require every English key.
import type { MessageKey } from './en.ts';
const sv: Record<MessageKey, string> = {
  'app.title': 'Heimdall Configurator',
  'app.tagline': 'Inställningar för Heimdall Suite-enheter, via USB',

  'lang.label': 'Språk',
  'lang.en': 'English',
  'lang.sv': 'Svenska',

  'browser.unsupported':
    'Den här webbläsaren kan inte prata med USB-serieenheter. Använd Chrome eller Edge på en dator.',

  'conn.connect': 'Anslut',
  'conn.disconnect': 'Koppla från',
  'conn.connecting': 'Ansluter…',
  'conn.hint': 'Koppla in kortet med USB, tryck på Anslut och välj dess port.',
  'conn.lost': 'Kortet kopplades från.',
  'conn.not_helm':
    'Inget svar från kortet. Är det ett Heimdall Helm-kort med firmware som har cfg-gränssnittet (helm#69 eller nyare)?',
  'conn.proto_mismatch':
    'Kortet använder protokollversion {proto}, men konfiguratorn stöder version {supported}. Uppdatera konfiguratorn eller firmware.',
  'conn.open_failed': 'Kunde inte öppna porten. Använder ett annat program (en terminal eller PlatformIO) den?',

  'board.board': 'Kort',
  'board.fw': 'Firmware',
  'board.servos': 'Utgångar',

  'settings.show_hidden': 'Visa dolda inställningar',

  'group.outputs': 'Utgångar',
  'group.servo': 'Servon',
  'group.input': 'Mottagaringång',
  'group.telemetry': 'Telemetri',
  'group.gps': 'GPS',
  'group.pitch': 'Pitch',
  'group.mag': 'Kompass',
  'group.other': 'Övrigt',

  'outputs.help':
    'Välj vad som styr varje utgång: en mottagarkanal, en funktion som Pitch, eller av. En ny källa gäller efter omstart. Trim och reversering gäller bara funktionsutgångar; kanalutgångar skickar mottagarkanalen oförändrad, så ställ in ändlägen, subtrim och reversering i sändaren.',
  'outputs.col.slot': 'Utgång',
  'outputs.col.source': 'Källa',
  'outputs.passthrough_note': 'Ställs in i sändaren',
  'outputs.off_note': 'Inga pulser',
  'src.channel': 'K{n}',
  'src.function.pitch': 'Pitch',
  'src.off': 'Av',
  'src.none': 'Ingen',

  'param.out.min': 'Min',
  'param.out.center': 'Mitt',
  'param.out.max': 'Max',
  'param.out.reversed': 'Reverserad',
  'param.out.src': 'Källa',
  'param.pitch.mode.ch': 'Lägeskanal',
  'param.pitch.mode.ch.help': 'En 3-lägesbrytare: av, begränsad, aktiv.',
  'param.pitch.target.ch': 'Målkanal',
  'param.servo_rate': 'Servouppdatering',
  'param.servo_rate.help': 'Gäller alla utgångar. Analoga servon behöver 50 Hz; högre takt är bara för digitala servon.',
  'param.input.port': 'Port',
  'param.input.protocol': 'Protokoll',
  'param.input.source': 'Källa',
  'param.telemetry.port': 'Port',
  'param.telemetry.protocol': 'Protokoll',
  'param.telemetry.source': 'Källa',
  'param.gps.port': 'Port',
  'param.gps.protocol': 'Protokoll',
  'param.gps.source': 'Källa',
  'param.mag.port': 'Port',
  'param.mag.protocol': 'Protokoll',
  'param.mag.source': 'Källa',
  'param.test_counter': 'Testräknare',
  'param.input_mode': 'Ingångsläge (äldre)',

  'choice.source.0': 'Ingen',
  'choice.source.1': 'Direkt',
  'choice.source.2': 'Inbyggd',

  'port.none': 'Ingen',
  'port.letter': 'Port {letter}',

  'unit.us': 'µs',
  'apply.reboot': 'efter omstart',
  'apply.reboot.title': 'Gäller efter att kortet startats om',

  'changes.none': 'Inga osparade ändringar',
  'changes.count': '{n} osparade ändringar',
  'changes.count.one': '1 osparad ändring',
  'action.write': 'Skriv till kortet',
  'action.writing': 'Skriver…',
  'action.revert': 'Ångra',
  'write.done': 'Sparat.',
  'write.partial': 'Några ändringar sparades inte. Se de markerade fälten.',

  'field.invalid_number': 'Ange ett heltal.',
  'field.saved': 'Sparat',

  'reboot.needed': 'Vissa sparade ändringar gäller först efter omstart.',
  'reboot.button': 'Starta om nu',
  'reboot.blocked': 'Skriv eller ångra dina osparade ändringar först.',
  'reboot.rebooting': 'Startar om…',
  'reboot.done': 'Kortet startade om och är anslutet igen.',
  'reboot.failed': 'Kortet kom inte tillbaka. Koppla ur det, koppla in det igen och tryck på Anslut.',

  'error.range': 'Utanför intervallet: {min}–{max}',
  'error.range.unit': 'Utanför intervallet: {min}–{max} {unit}',
  'error.order': 'Måste hålla min ≤ mitt ≤ max.',
  'error.bool': 'Måste vara på eller av.',
  'error.choice': 'Inte ett av de tillåtna värdena.',
  'error.format': 'Kortet kunde inte läsa värdet.',
  'error.port_missing': 'Kortet har inte den porten.',
  'error.port_claimed': 'Porten används redan av något annat.',
  'error.unknown_param':
    'Kortet känner inte till inställningen. Konfiguratorn och firmware kan vara i otakt: anslut igen för att läsa om.',
  'error.unknown_command': 'Kortet förstod inte kommandot. Är firmware uppdaterad?',
  'error.flash_write': 'Kortet kunde inte spara värdet. Inget ändrades.',
  'error.timeout': 'Inget svar från kortet.',
  'error.closed': 'Anslutningen bröts.',
  'error.bad_reply': 'Kortet skickade ett oväntat svar.',
  'error.generic': 'Fel: {code}',
};

export default sv;
