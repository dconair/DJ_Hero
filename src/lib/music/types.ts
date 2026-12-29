export type SectionKind = 'intro' | 'groove' | 'break' | 'build' | 'drop' | 'outro';

/** Ein Songteil, immer in ganzen Takten ab dem ersten Schlag gezählt */
export interface Section {
  kind: SectionKind;
  startBar: number;
  bars: number;
  drums: boolean;
  bass: boolean;
  /** 0 bis 1, relativ zum lautesten Teil des Tracks */
  energy: number;
}

export interface TrackInfo {
  id: string;
  title: string;
  /** Stil bei Übungstracks, Interpret oder Dateiname bei eigenen Songs */
  subtitle: string;
  bpm: number;
  /** Camelot-Notation, z. B. "8A" */
  camelot: string;
  /** Etikettfarbe, trägt schwarze Schrift mit mindestens AA-Kontrast */
  color: string;
  /** Zeitpunkt des ersten Schlags in Sekunden */
  firstBeat: number;
  seconds: number;
  sections: Section[];
  origin: 'uebung' | 'eigen' | 'double';
  /** Übungstrack, nach dessen Bauplan gerendert wird (nur bei Übungstracks und Doubles) */
  template?: string;
}

/** Hüllkurven für die Anzeige, `perBeat` Werte je Schlag ab firstBeat */
export interface Waveform {
  perBeat: number;
  low: Uint8Array;
  mid: Uint8Array;
  high: Uint8Array;
}

export interface TrackAudio {
  left: Int16Array;
  right: Int16Array;
  rate: number;
  waveform: Waveform;
}

export const BEATS_PER_BAR = 4;
export const BARS_PER_PHRASE = 8;

export const beatToSeconds = (track: Pick<TrackInfo, 'bpm' | 'firstBeat'>, beat: number) =>
  track.firstBeat + (beat * 60) / track.bpm;

export const secondsToBeat = (track: Pick<TrackInfo, 'bpm' | 'firstBeat'>, seconds: number) =>
  ((seconds - track.firstBeat) * track.bpm) / 60;

export const totalBars = (track: Pick<TrackInfo, 'sections'>) => {
  const last = track.sections[track.sections.length - 1];
  return last ? last.startBar + last.bars : 0;
};

export const sectionAt = (track: Pick<TrackInfo, 'sections'>, bar: number) =>
  track.sections.find((s) => bar >= s.startBar && bar < s.startBar + s.bars);

export const SECTION_NAMES: Record<SectionKind, string> = {
  intro: 'Intro',
  groove: 'Groove',
  break: 'Break',
  build: 'Build-up',
  drop: 'Drop',
  outro: 'Outro',
};
