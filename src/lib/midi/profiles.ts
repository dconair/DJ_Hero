import type { DeckControl, DeviceModel } from '../game/controls';

/** Bedeutung einer eingehenden MIDI-Nachricht */
export type MidiAction =
  | { type: 'button'; deck: 1 | 2; control: DeckControl | 'cue' | 'headphone' | 'shift' | 'touch' | 'double' | 'load'; down: boolean }
  | { type: 'value'; deck: 0 | 1 | 2; control: 'fader' | 'filter' | 'low' | 'mid' | 'high' | 'tempo' | 'crossfader' | 'depth'; value: number }
  | { type: 'turn'; deck: 1 | 2; surface: 'teller' | 'rand'; ticks: number }
  | { type: 'browse'; ticks: number };

export interface Profile {
  id: DeviceModel;
  name: string;
  match: RegExp;
  /** SysEx, mit dem das Gerät alle Reglerstellungen meldet. Inoffiziell, aber an Hardware belegt. */
  query: number[];
  /** Nur FLX4: verhindert laut Mixxx, dass das Gerät in den Bluetooth-Modus fällt */
  keepAlive?: number[];
}

/**
 * Quellen: "DDJ-FLX4 MIDI Message List" Ver 1.0 und "DDJ-400 MIDI Message List" (AlphaTheta),
 * gegengeprüft mit den Mappings von Mixxx. Transport, Mixer und Pads sind bei beiden byteidentisch.
 */
export const PROFILES: Profile[] = [
  {
    id: 'flx4', name: 'DDJ-FLX4', match: /flx4/i,
    query: [0xf0, 0x00, 0x40, 0x05, 0x00, 0x00, 0x04, 0x05, 0x00, 0x03, 0x01, 0xf7],
    keepAlive: [0xf0, 0x00, 0x40, 0x05, 0x00, 0x00, 0x04, 0x05, 0x00, 0x50, 0x02, 0xf7],
  },
  { id: 'ddj400', name: 'DDJ-400', match: /ddj-?400/i, query: [0xf0, 0x00, 0x40, 0x05, 0x00, 0x00, 0x02, 0x06, 0x00, 0x03, 0x01, 0xf7] },
];

const DECK_NOTES: Record<number, Extract<MidiAction, { type: 'button' }>['control']> = {
  0x0b: 'play', 0x0c: 'cue', 0x58: 'sync', 0x3f: 'shift', 0x36: 'touch',
  0x51: 'halve', 0x53: 'double', 0x54: 'headphone',
};
const DECK_VALUES: Record<number, Extract<MidiAction, { type: 'value' }>['control']> = {
  0x00: 'tempo', 0x07: 'high', 0x0b: 'mid', 0x0f: 'low', 0x13: 'fader',
};

/**
 * 4-Beat-Loop: Der FLX4 hat eine eigene Taste (0x4D). Beim DDJ-400 hält man LOOP IN gedrückt.
 * Gewertet wird dort schon das Drücken (0x10), weil ab da die Schleife zählt.
 */
const LOOP_NOTE: Record<DeviceModel, number> = { flx4: 0x4d, ddj400: 0x10 };

/** Übersetzt Rohdaten in Aktionen. Hält MSB-Werte, weil Regler mit 14 Bit in zwei Nachrichten kommen. */
export class MidiDecoder {
  private msb = new Map<number, number>();
  constructor(private model: DeviceModel = 'ddj400') {}

  decode(data: ArrayLike<number>): MidiAction | null {
    const status = data[0] ?? 0;
    const d1 = data[1] ?? 0;
    const d2 = data[2] ?? 0;
    const kind = status & 0xf0;
    const channel = status & 0x0f;

    if (kind === 0x90 || kind === 0x80) {
      const down = kind === 0x90 && d2 > 0;
      if (channel <= 1) {
        const control = d1 === LOOP_NOTE[this.model] ? 'loop' : DECK_NOTES[d1];
        return control ? { type: 'button', deck: (channel + 1) as 1 | 2, control, down } : null;
      }
      // Pads im Hot-Cue-Modus: Deck 1 auf Kanal 8, Deck 2 auf Kanal 10
      if ((channel === 7 || channel === 9) && d1 < 4) {
        return { type: 'button', deck: channel === 7 ? 1 : 2, control: `pad${(d1 + 1) as 1 | 2 | 3 | 4}`, down };
      }
      // Beat FX: Kanal 5, beim FLX4 mit Kanalwahl CH2 auf Kanal 6
      if ((channel === 4 || channel === 5) && d1 === 0x47) return { type: 'button', deck: channel === 4 ? 1 : 2, control: 'echo', down };
      if (channel === 6 && (d1 === 0x46 || d1 === 0x47)) return { type: 'button', deck: d1 === 0x46 ? 1 : 2, control: 'load', down };
      return null;
    }

    if (kind !== 0xb0) return null;
    if (channel <= 1) {
      const deck = (channel + 1) as 1 | 2;
      if (d1 === 0x22 || d1 === 0x23) return { type: 'turn', deck, surface: 'teller', ticks: d2 - 0x40 };
      if (d1 === 0x21) return { type: 'turn', deck, surface: 'rand', ticks: d2 - 0x40 };
      const control = DECK_VALUES[d1 & 0x1f];
      return control && d1 < 0x40 ? this.value(status, d1, d2, deck, control) : null;
    }
    if (channel === 6) {
      if (d1 === 0x40) return { type: 'browse', ticks: d2 < 0x40 ? d2 : d2 - 0x80 };
      const mixer = { 0x17: [1, 'filter'], 0x18: [2, 'filter'], 0x1f: [0, 'crossfader'] } as const;
      const hit = mixer[(d1 & 0x1f) as keyof typeof mixer];
      return hit && d1 < 0x40 ? this.value(status, d1, d2, hit[0], hit[1]) : null;
    }
    if (channel === 4 && (d1 & 0x1f) === 0x02 && d1 < 0x40) return this.value(status, d1, d2, 0, 'depth');
    return null;
  }

  private value(status: number, d1: number, d2: number, deck: 0 | 1 | 2, control: Extract<MidiAction, { type: 'value' }>['control']): MidiAction {
    const key = (status << 8) | (d1 & 0x1f);
    if (d1 < 0x20) {
      this.msb.set(key, d2);
      return { type: 'value', deck, control, value: d2 / 127 };
    }
    const high = this.msb.get(key) ?? 0;
    return { type: 'value', deck, control, value: ((high << 7) | d2) / 16383 };
  }
}

/** LED-Nachrichten: gleiche Adresse wie die Eingabe, 0x7F an, 0x00 aus */
export const led = {
  play: (deck: 1 | 2, on: boolean) => [0x8f + deck, 0x0b, on ? 0x7f : 0],
  cue: (deck: 1 | 2, on: boolean) => [0x8f + deck, 0x0c, on ? 0x7f : 0],
  sync: (deck: 1 | 2, on: boolean) => [0x8f + deck, 0x58, on ? 0x7f : 0],
  pad: (deck: 1 | 2, pad: number, on: boolean) => [deck === 1 ? 0x97 : 0x99, pad - 1, on ? 0x7f : 0],
  loop: (deck: 1 | 2, on: boolean, model: DeviceModel) => [0x8f + deck, LOOP_NOTE[model], on ? 0x7f : 0],
  /** Der FLX4 wechselt den Pad-Modus erst, wenn der Rechner die LED der Modustaste setzt */
  hotCueMode: (deck: 1 | 2) => [0x8f + deck, 0x1b, 0x7f],
};
