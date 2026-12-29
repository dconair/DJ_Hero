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

  constructor(
    private onAction: (action: MidiAction, time: number) => void,
    private onStatus: (status: MidiStatus) => void,
  ) {}

  private set(status: MidiStatus) {
    this.status = status;
    this.onStatus(status);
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
      const action = e.data && this.decoder.decode(e.data);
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
