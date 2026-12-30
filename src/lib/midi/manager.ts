import { splitControl, type ControlId, type DeviceModel } from '../game/controls';
import { led, MidiDecoder, PROFILES, type MidiAction, type Profile } from './profiles';

export type MidiStatus =
  | { state: 'aus' }
  | { state: 'fehlt' } // Browser kann kein Web MIDI
  | { state: 'gesperrt' } // Freigabe verweigert oder Seite eingebettet
  | { state: 'wartet' } // Freigabe da, kein bekannter Controller
  | { state: 'verbunden'; name: string; model: DeviceModel | null };

/** Hält die Verbindung zum Controller und meldet Aktionen samt Zeitstempel */
export class MidiManager {
  status: MidiStatus = { state: 'aus' };
  profile: Profile | null = null;
  private access: MIDIAccess | null = null;
  private input: MIDIInput | null = null;
  private output: MIDIOutput | null = null;
  private decoder = new MidiDecoder();
  private timer: ReturnType<typeof setInterval> | undefined;
  private sysex = false;
  /** Die letzten Rohdaten, für die Fehlersuche am echten Gerät */
  readonly log: { time: number; bytes: number[]; known: boolean }[] = [];

  constructor(
    private onAction: (action: MidiAction, time: number) => void,
    private onStatus: (status: MidiStatus) => void,
  ) {}

  private set(status: MidiStatus) {
    this.status = status;
    this.onStatus(status);
  }

  /** War der Zugriff schon erlaubt, verbindet die App beim Öffnen ohne Nachfrage */
  async resume() {
    try {
      const { state } = await navigator.permissions.query({ name: 'midi', sysex: true } as unknown as PermissionDescriptor);
      if (state === 'granted') await this.connect();
    } catch {
      // Der Browser kennt die Abfrage nicht, dann bleibt es beim Knopf
    }
  }

  /** Zusammenfassung zum Kopieren: Gerät, Ports und die letzten Nachrichten, gleiche Regler zusammengefasst */
  describe(): string {
    const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
    const ports = [...(this.access?.inputs.values() ?? [])].map((i) => `${i.name} (${i.manufacturer || 'ohne Hersteller'})`);
    const seen = new Map<string, { count: number; first: number; last: number; min: number; max: number; known: boolean }>();
    for (const { bytes: [status = 0, d1 = 0, d2 = 0], known, time } of this.log) {
      const key = `${hex(status)} ${hex(d1)}`;
      const s = seen.get(key) ?? { count: 0, first: time, last: time, min: d2, max: d2, known };
      seen.set(key, { ...s, count: s.count + 1, last: time, min: Math.min(s.min, d2), max: Math.max(s.max, d2) });
    }
    return [
      `Status: ${this.status.state}${this.status.state === 'verbunden' ? `, ${this.status.name}` : ''}`,
      `Profil: ${this.profile?.id ?? 'keins'}, SysEx: ${this.sysex ? 'ja' : 'nein'}`,
      `Ports: ${ports.join('; ') || 'keine'}`,
      'Nachrichten (Status, Data1, Anzahl, Wertebereich):',
      ...[...seen].map(([key, s]) => `${key}  x${s.count}  ${hex(s.min)}-${hex(s.max)}${s.known ? '' : '  unbekannt'}`),
    ].join('\n');
  }

  async connect() {
    if (!('requestMIDIAccess' in navigator)) return this.set({ state: 'fehlt' });
    try {
      // Mit SysEx kann der Controller seine Reglerstellungen melden. Ohne geht es auch.
      this.access = await navigator.requestMIDIAccess({ sysex: true });
      this.sysex = true;
    } catch {
      try {
        this.access = await navigator.requestMIDIAccess();
      } catch {
        return this.set({ state: 'gesperrt' });
      }
    }
    this.access.onstatechange = () => this.pick();
    this.pick();
  }

  private pick() {
    const inputs = [...(this.access?.inputs.values() ?? [])].filter((i) => i.state === 'connected');
    const outputs = [...(this.access?.outputs.values() ?? [])].filter((o) => o.state === 'connected');
    const of = (p: Profile) => inputs.find((i) => p.match.test(i.name ?? ''));
    const profile = PROFILES.find(of) ?? null;
    const input = profile ? of(profile)! : inputs[0];
    if (input && input === this.input) return;
    if (this.input) this.input.onmidimessage = null;
    clearInterval(this.timer);
    this.input = input ?? null;
    this.profile = profile;
    this.decoder = new MidiDecoder(profile?.id);
    if (!input) return this.set({ state: 'wartet' });
    this.output = outputs.find((o) => (profile ? profile.match.test(o.name ?? '') : o.name === input.name)) ?? null;
    input.onmidimessage = (e) => {
      if (!e.data) return;
      const action = this.decoder.decode(e.data);
      this.log.push({ time: e.timeStamp, bytes: [...e.data], known: !!action });
      if (this.log.length > 400) this.log.shift();
      if (action) this.onAction(action, e.timeStamp);
    };
    this.set({ state: 'verbunden', name: profile?.name ?? input.name ?? 'Controller', model: profile?.id ?? null });
    for (const deck of [1, 2] as const) this.send(led.hotCueMode(deck));
    this.queryPositions();
    if (profile?.keepAlive && this.sysex) this.timer = setInterval(() => this.send(profile.keepAlive!), 200);
  }

  /** Fragt alle Reglerstellungen ab. Die Antwort kommt als normale Reglerbewegung. */
  queryPositions() {
    if (this.profile && this.sysex) this.send(this.profile.query);
  }

  /** Leuchtet auf, sobald eine Taste gleich dran ist */
  light(lane: ControlId, on: boolean) {
    const { deck, control } = splitControl(lane);
    if (!deck || !this.profile) return;
    if (control === 'play') this.send(led.play(deck, on));
    else if (control === 'loop') this.send(led.loop(deck, on, this.profile.id));
    else if (control.startsWith('pad')) this.send(led.pad(deck, Number(control.slice(3)), on));
  }

  send(message: number[]) {
    try {
      this.output?.send(message);
    } catch {
      // Gerät gerade abgezogen oder SysEx nicht erlaubt: LEDs sind verzichtbar
    }
  }
}
