import type { DeckId } from '../audio/engine';

/** Rolle im Übergang: "out" läuft aus, "in" kommt rein */
export type Role = 'out' | 'in';

export type DeckControl =
  | 'play' | 'sync' | 'jog' | 'tempo' | 'loop' | 'halve' | 'echo'
  | 'pad1' | 'pad2' | 'pad3' | 'pad4'
  | 'fader' | 'filter' | 'low' | 'mid' | 'high';

/** Unterstützte Geräte. Der DDJ-400 ist der Vorgänger des DDJ-FLX4. */
export type DeviceModel = 'ddj400' | 'flx4';

/** Eindeutige Adresse eines Bedienelements, z. B. "2.low" oder "crossfader" */
export type ControlId = `${DeckId}.${DeckControl}` | 'crossfader';

export const isTap = (control: DeckControl | 'crossfader') =>
  ['play', 'sync', 'jog', 'loop', 'halve', 'echo', 'pad1', 'pad2', 'pad3', 'pad4'].includes(control);

export const splitControl = (id: ControlId): { deck: DeckId | 0; control: DeckControl | 'crossfader' } => {
  if (id === 'crossfader') return { deck: 0, control: 'crossfader' };
  return { deck: Number(id[0]) as DeckId, control: id.slice(2) as DeckControl };
};

interface ControlInfo {
  /** Kurzname in der App */
  name: string;
  /** Beschriftung am Gerät (DDJ-400), falls abweichend auch am FLX4 */
  device: string;
  flx4?: string;
  /** Reglerart für die Darstellung */
  shape: 'knopf' | 'poti' | 'fader' | 'quer' | 'teller' | 'pad';
  /** Mittelstellung ist neutral */
  center?: boolean;
}

export const CONTROLS: Record<DeckControl | 'crossfader', ControlInfo> = {
  play: { name: 'Play', device: 'PLAY/PAUSE', shape: 'knopf' },
  sync: { name: 'Sync', device: 'BEAT SYNC', shape: 'knopf' },
  jog: { name: 'Backspin', device: 'JOGWHEEL', shape: 'teller' },
  tempo: { name: 'Tempo', device: 'TEMPO', shape: 'fader', center: true },
  loop: { name: 'Loop', device: 'LOOP IN', flx4: '4 BEAT/EXIT', shape: 'knopf' },
  halve: { name: 'Halbieren', device: 'CUE/LOOP CALL ◄', shape: 'knopf' },
  echo: { name: 'Echo', device: 'BEAT FX ON/OFF', shape: 'knopf' },
  pad1: { name: 'Pad 1', device: 'HOT CUE 1', shape: 'pad' },
  pad2: { name: 'Pad 2', device: 'HOT CUE 2', shape: 'pad' },
  pad3: { name: 'Pad 3', device: 'HOT CUE 3', shape: 'pad' },
  pad4: { name: 'Pad 4', device: 'HOT CUE 4', shape: 'pad' },
  fader: { name: 'Lautstärke', device: 'Kanalfader', shape: 'fader' },
  filter: { name: 'Filter', device: 'FILTER', flx4: 'CFX', shape: 'poti', center: true },
  low: { name: 'Bass', device: 'LOW', shape: 'poti', center: true },
  mid: { name: 'Mitten', device: 'MID', shape: 'poti', center: true },
  high: { name: 'Höhen', device: 'HI', shape: 'poti', center: true },
  crossfader: { name: 'Crossfader', device: 'CROSSFADER', shape: 'quer', center: true },
};

export const deviceName = (control: DeckControl | 'crossfader', model: DeviceModel) =>
  (model === 'flx4' && CONTROLS[control].flx4) || CONTROLS[control].device;

/** Neutralstellung vor jedem Durchlauf */
export const NEUTRAL: Partial<Record<DeckControl | 'crossfader', number>> = {
  tempo: 0.5, fader: 0, filter: 0.5, low: 0.5, mid: 0.5, high: 0.5, crossfader: 0.5,
};

/** Reihenfolge der Bahnen folgt dem Gerät: Deck 1 außen links, Mixer mittig, Deck 2 gespiegelt */
const ORDER: DeckControl[] = ['jog', 'loop', 'halve', 'pad1', 'pad2', 'pad3', 'pad4', 'sync', 'play', 'tempo', 'echo', 'high', 'mid', 'low', 'filter', 'fader'];
export const laneOrder = (id: ControlId) => {
  const { deck, control } = splitControl(id);
  if (deck === 0) return 0;
  const distance = ORDER.length - ORDER.indexOf(control as DeckControl);
  return deck === 1 ? -distance : distance;
};
