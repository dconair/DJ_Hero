import { totalBars, type Section, type SectionKind, type TrackAudio, type TrackInfo } from './types';
import { WaveformBuilder } from './waveform';
import {
  bass, chord, clap, conga, crash, hat, kick, organ, pluck, random, Reverb, rim, shaker, snare, SR, Svf, voice,
  type BassKind, type Shot, type Vowel,
} from './synth';

/** [Sechzehntel im Zweitakt-Muster, Halbtöne zum Grundton, Länge in Sechzehnteln, Akzent 0..1] */
type Note = [step: number, semi: number, length: number, accent: number];

interface Recipe {
  info: Omit<TrackInfo, 'sections' | 'seconds' | 'firstBeat' | 'origin' | 'template'>;
  form: [SectionKind, number][];
  root: number;
  kick: Parameters<typeof kick>[0];
  clapBright: number;
  hatTone: number;
  swing: number;
  bassKind: BassKind;
  bass: Note[];
  /** Akkorde je Takt als Halbtöne über dem Grundton */
  chords: number[][];
  chordSteps: number[];
  chordSound: 'stab' | 'orgel' | 'flaeche';
  lead: Note[];
  leadSound: 'pluck' | 'stimme';
  vowels: Vowel[];
  perc: 'conga' | 'rim' | 'shaker';
  ride: boolean;
  mix: { bass: number; chords: number; lead: number; pad: number };
}

/** Aufbau in Takten: Groove, Break und Drop variieren, Intro und Outro bleiben zum Mixen lang */
const form = (groove: number, pause: number, drop: number): [SectionKind, number][] => [
  ['intro', 16], ['groove', groove], ['break', pause], ['build', 8], ['drop', drop], ['outro', 16],
];

/**
 * Sechs eigene Übungstracks. BPM und Tonarten sind so gewählt, dass es passende
 * und absichtlich unpassende Paare gibt.
 */
const RECIPES: Recipe[] = [
  {
    info: { id: 'kellertreppe', title: 'Kellertreppe', subtitle: 'Deep House', bpm: 122, camelot: '8A', color: '#FF8A3D' },
    form: form(16, 16, 16),
    root: 33,
    kick: { top: 170, base: 47, decay: 0.12, drive: 1.6, click: 0.12 },
    clapBright: 0.2, hatTone: 7200, swing: 0.16,
    bassKind: 'rund',
    bass: [[2, 0, 3, 0.8], [6, 0, 2, 0.5], [10, 12, 1, 0.9], [11, 7, 2, 0.6], [14, 3, 2, 0.7], [18, -4, 3, 0.8], [22, -4, 2, 0.5], [26, 8, 1, 0.9], [27, 3, 2, 0.6], [30, -2, 2, 0.8]],
    chords: [[0, 7, 10, 15, 19], [-4, 3, 8, 12, 19], [5, 8, 12, 15, 24], [-5, 7, 10, 14, 22]],
    chordSteps: [3, 10], chordSound: 'stab',
    lead: [[0, 24, 2, 0.8], [6, 27, 2, 0.6], [12, 31, 3, 0.7], [20, 29, 2, 0.6], [26, 27, 4, 0.8]],
    leadSound: 'stimme', vowels: ['o', 'a', 'o', 'u', 'o'],
    perc: 'conga', ride: false,
    mix: { bass: 0.8, chords: 0.5, lead: 0.42, pad: 0.34 },
  },
  {
    info: { id: 'seitenlicht', title: 'Seitenlicht', subtitle: 'House', bpm: 124, camelot: '9A', color: '#FFD02E' },
    form: form(24, 8, 16),
    root: 28,
    kick: { top: 190, base: 49, decay: 0.11, drive: 1.8, click: 0.18 },
    clapBright: 0.6, hatTone: 8000, swing: 0.1,
    bassKind: 'rund',
    bass: [[0, 12, 2, 0.4], [3, 0, 3, 0.9], [7, 12, 1, 0.6], [10, 0, 2, 0.8], [13, 10, 3, 0.7], [19, 3, 3, 0.9], [23, 15, 1, 0.6], [26, 5, 2, 0.8], [29, 7, 3, 0.8]],
    chords: [[12, 19, 22, 27], [15, 19, 22, 31], [17, 20, 24, 29], [14, 19, 22, 26]],
    chordSteps: [2, 6, 10, 14], chordSound: 'orgel',
    lead: [[0, 36, 1, 0.9], [3, 39, 1, 0.7], [6, 43, 1, 0.8], [9, 46, 1, 0.6], [12, 43, 1, 0.8], [16, 41, 1, 0.9], [19, 39, 1, 0.7], [22, 43, 1, 0.8], [27, 34, 2, 0.8]],
    leadSound: 'pluck', vowels: ['a'],
    perc: 'shaker', ride: true,
    mix: { bass: 0.8, chords: 0.5, lead: 0.4, pad: 0.36 },
  },
  {
    info: { id: 'hinterhof', title: 'Hinterhof', subtitle: 'Tech House', bpm: 126, camelot: '8A', color: '#8FC1FF' },
    form: form(16, 8, 16),
    root: 33,
    kick: { top: 210, base: 50, decay: 0.1, drive: 2.2, click: 0.25 },
    clapBright: 0.9, hatTone: 8800, swing: 0.2,
    bassKind: 'roll',
    bass: [[2, 0, 1, 1], [3, 0, 1, 0.5], [6, 0, 1, 0.9], [7, 3, 1, 0.6], [10, 0, 1, 1], [11, 0, 1, 0.5], [14, -2, 1, 0.9], [15, -2, 1, 0.6], [18, 0, 1, 1], [19, 0, 1, 0.5], [22, 5, 1, 0.9], [23, 3, 1, 0.7], [26, 0, 1, 1], [27, 12, 1, 0.8], [30, 7, 1, 0.9], [31, 3, 1, 0.7]],
    chords: [[12, 15, 19], [12, 15, 19], [12, 15, 19], [10, 14, 17]],
    chordSteps: [6], chordSound: 'stab',
    lead: [[4, 24, 1, 1], [7, 24, 1, 0.7], [10, 27, 2, 0.9], [20, 24, 1, 1], [23, 22, 1, 0.8], [26, 24, 3, 0.9]],
    leadSound: 'stimme', vowels: ['e', 'a', 'e', 'e', 'o', 'a'],
    perc: 'conga', ride: false,
    mix: { bass: 0.78, chords: 0.36, lead: 0.5, pad: 0.26 },
  },
  {
    info: { id: 'waschkueche', title: 'Waschküche', subtitle: 'Acid House', bpm: 127, camelot: '7A', color: '#4FD1B8' },
    form: form(16, 8, 24),
    root: 26,
    kick: { top: 200, base: 49, decay: 0.11, drive: 2, click: 0.2 },
    clapBright: 0.7, hatTone: 8400, swing: 0.06,
    bassKind: 'saeure',
    bass: [[1, 12, 1, 0.5], [2, 12, 1, 1], [5, 12, 1, 0.4], [6, 24, 1, 0.9], [7, 15, 1, 0.5], [10, 12, 1, 1], [11, 22, 1, 0.6], [13, 12, 1, 0.4], [14, 17, 2, 0.8], [17, 12, 1, 0.5], [18, 12, 1, 1], [21, 24, 1, 0.7], [22, 19, 1, 0.9], [25, 12, 1, 0.5], [26, 10, 1, 1], [29, 12, 1, 0.6], [30, 15, 2, 0.9]],
    chords: [[12, 19, 24], [12, 19, 24], [15, 20, 24], [10, 17, 22]],
    chordSteps: [0, 3], chordSound: 'stab',
    lead: [[8, 36, 1, 0.8], [11, 39, 1, 0.7], [14, 36, 1, 0.8], [24, 43, 1, 0.8], [27, 41, 1, 0.7], [30, 39, 1, 0.8]],
    leadSound: 'pluck', vowels: ['a'],
    perc: 'rim', ride: false,
    mix: { bass: 0.72, chords: 0.36, lead: 0.36, pad: 0.3 },
  },
  {
    info: { id: 'umspannwerk', title: 'Umspannwerk', subtitle: 'Techno', bpm: 130, camelot: '8A', color: '#C9C2B4' },
    form: form(32, 8, 16),
    root: 33,
    kick: { top: 150, base: 46, decay: 0.15, drive: 3, click: 0.1 },
    clapBright: 0.1, hatTone: 9200, swing: 0,
    bassKind: 'grollen',
    bass: [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15].flatMap((s): Note[] => [[s, 0, 1, s % 4 === 2 ? 1 : 0.5], [s + 16, s > 8 ? 1 : 0, 1, s % 4 === 2 ? 1 : 0.5]]),
    chords: [[12, 13, 19], [12, 13, 19], [12, 15, 19], [12, 13, 19]],
    chordSteps: [3, 9, 14], chordSound: 'stab',
    lead: [[2, 36, 1, 1], [5, 37, 1, 0.7], [8, 36, 1, 0.8], [18, 36, 1, 1], [21, 43, 1, 0.7], [24, 37, 1, 0.8]],
    leadSound: 'pluck', vowels: ['u'],
    perc: 'rim', ride: true,
    mix: { bass: 0.66, chords: 0.3, lead: 0.3, pad: 0.3 },
  },
  {
    info: { id: 'nachtbus', title: 'Nachtbus', subtitle: 'Melodic House', bpm: 124, camelot: '5A', color: '#F59AC1' },
    form: form(16, 16, 24),
    root: 24,
    kick: { top: 180, base: 48, decay: 0.12, drive: 1.7, click: 0.15 },
    clapBright: 0.4, hatTone: 7600, swing: 0.04,
    bassKind: 'rund',
    bass: [[2, 12, 2, 0.8], [6, 12, 2, 0.6], [10, 12, 2, 0.8], [14, 12, 2, 0.6], [18, 8, 2, 0.8], [22, 8, 2, 0.6], [26, 10, 2, 0.8], [30, 10, 2, 0.6]],
    chords: [[24, 27, 31, 34], [24, 27, 31, 36], [20, 24, 27, 34], [22, 26, 29, 36]],
    chordSteps: [0], chordSound: 'flaeche',
    lead: [0, 3, 6, 8, 11, 14, 16, 19, 22, 24, 27, 30].map((s, i): Note => [s, [36, 43, 39, 48, 46, 43, 44, 43, 39, 46, 41, 38][i]!, 1, 0.7 + (i % 3) * 0.1]),
    leadSound: 'pluck', vowels: ['a'],
    perc: 'shaker', ride: false,
    mix: { bass: 0.8, chords: 0.4, lead: 0.42, pad: 0.4 },
  },
];

function buildSections(parts: Recipe['form']): Section[] {
  const energy: Record<SectionKind, number> = { intro: 0.45, groove: 0.8, break: 0.35, build: 0.6, drop: 1, outro: 0.5 };
  let startBar = 0;
  return parts.map(([kind, bars]) => {
    const section: Section = {
      kind, startBar, bars,
      drums: kind !== 'break' && kind !== 'build',
      bass: kind === 'groove' || kind === 'drop',
      energy: energy[kind],
    };
    startBar += bars;
    return section;
  });
}

/** Vorlauf, damit der erste Kick nicht am Dateianfang klebt */
const LEAD_IN = 0.05;

function describe(r: Recipe, bpm: number): Pick<TrackInfo, 'sections' | 'firstBeat' | 'seconds' | 'template'> {
  const bars = r.form.reduce((sum, [, n]) => sum + n, 0);
  return { sections: buildSections(r.form), firstBeat: LEAD_IN, seconds: LEAD_IN + (bars * 240) / bpm + 1.5, template: r.info.id };
}

export const PRACTICE_TRACKS: TrackInfo[] = RECIPES.map((r) => ({ ...r.info, ...describe(r, r.info.bpm), origin: 'uebung' }));

/** Grundton der Molltonart je Camelot-Nummer als Halbton über C */
const CAMELOT_ROOT = [8, 3, 10, 5, 0, 7, 2, 9, 4, 11, 6, 1];

/** Tiefster passender Basston zwischen C1 und H1. Dur wird über die parallele Molltonart gespielt. */
export function camelotRoot(camelot: string) {
  const n = Number.parseInt(camelot, 10);
  return 24 + (CAMELOT_ROOT[n - 1] ?? 9);
}

/**
 * Übungs-Double: ein eigener Track mit gleicher BPM und Tonart wie ein Song,
 * dessen Audio die App nicht benutzen darf (zum Beispiel aus Spotify).
 */
export function makeDouble(o: { id: string; title: string; bpm: number; camelot: string; index: number }): TrackInfo {
  const byTempo = [...RECIPES].sort((a, b) => Math.abs(a.info.bpm - o.bpm) - Math.abs(b.info.bpm - o.bpm));
  const r = byTempo[o.index % 3]!; // benachbarte Songs sollen verschieden klingen
  return { id: o.id, title: o.title, subtitle: 'Übungs-Double', bpm: o.bpm, camelot: o.camelot, color: RECIPES[o.index % RECIPES.length]!.info.color, ...describe(r, o.bpm), origin: 'double' };
}

interface Levels {
  kick: number; clap: number; hat: number; open: number; perc: number; ride: number;
  bass: number; chords: number; lead: number; pad: number; cutoff: number;
}

/** Welche Spuren laufen in welchem Takt? Neues passiert immer auf Phrasengrenzen. */
function arrange(kind: SectionKind, bar: number, bars: number): Levels {
  const half = bar >= bars / 2 ? 1 : 0;
  const rise = bars > 1 ? bar / (bars - 1) : 1;
  const none: Levels = { kick: 0, clap: 0, hat: 0, open: 0, perc: 0, ride: 0, bass: 0, chords: 0, lead: 0, pad: 0, cutoff: 1 };
  switch (kind) {
    case 'intro':
      return { ...none, kick: 1, hat: 0.8, clap: half, perc: half * 0.8, open: half * 0.5 };
    case 'groove':
      return { ...none, kick: 1, hat: 0.9, clap: 1, perc: 0.9, open: 0.7, bass: 1, chords: half * 0.8 };
    case 'break':
      return { ...none, chords: 0.5, lead: 0.9, pad: 1, perc: 0.3, cutoff: 0.55 + 0.25 * rise };
    case 'build':
      return { ...none, chords: 0.7, lead: 0.8, pad: 1, hat: 0.5 * rise, cutoff: 0.5 + 0.5 * rise };
    case 'drop':
      return { kick: 1, hat: 1, clap: 1, perc: 1, open: 1, ride: half, bass: 1, chords: 1, lead: half ? 1 : 0.65, pad: 0.4, cutoff: 1 };
    case 'outro':
      return { ...none, kick: 1, clap: 1 - half, hat: 0.9, perc: 0.9 - half * 0.5, open: 0.5 * (1 - half), chords: 0.25 * (1 - half) };
  }
}

/** Rendert einen Übungstrack oder ein Double. `onProgress` meldet 0..1. */
export function renderTrack(info: TrackInfo, onProgress?: (done: number) => void): TrackAudio {
  const template = RECIPES.find((r) => r.info.id === info.template);
  if (!template) throw new Error(`Kein Bauplan für ${info.id}`);
  const recipe = { ...template, root: info.origin === 'double' ? camelotRoot(info.camelot) : template.root };

  const total = Math.ceil(info.seconds * SR);
  const left = new Int16Array(total);
  const right = new Int16Array(total);
  const step = (60 / info.bpm / 4) * SR;
  const barLength = step * 16;
  const tail = SR * 3;
  const offset = Math.round(LEAD_IN * SR);
  const bus = () => ({ l: new Float32Array(Math.ceil(barLength) + tail + 8), r: new Float32Array(Math.ceil(barLength) + tail + 8) });
  const drums = bus();
  const music = bus(); // wird vom Kick weggedrückt
  const low = bus(); // Bass, ebenfalls gedrückt, aber ohne Filterfahrt
  const send = bus();
  const buses = [drums, music, low, send];

  const add = (to: Shot, shot: Shot, at: number, gain: number, pan = 0) => {
    const start = Math.round(at);
    const gl = gain * (1 - Math.max(0, pan));
    const gr = gain * (1 + Math.min(0, pan));
    const n = Math.min(shot.l.length, to.l.length - start);
    for (let i = 0; i < n; i++) {
      to.l[start + i]! += shot.l[i]! * gl;
      to.r[start + i]! += shot.r[i]! * gr;
    }
  };

  const cache = new Map<string, Shot>();
  const once = (key: string, make: () => Shot) => {
    let shot = cache.get(key);
    if (!shot) cache.set(key, (shot = make()));
    return shot;
  };
  const kit = {
    kick: kick(recipe.kick),
    clap: clap(recipe.clapBright),
    hat: hat(0.028, recipe.hatTone),
    open: hat(0.1, recipe.hatTone * 0.92),
    ride: hat(0.16, recipe.hatTone * 0.7),
    shaker: shaker(),
    rim: rim(),
    crash: crash(),
    congaLow: conga(196, 0.09),
    congaHigh: conga(288, 0.06),
  };
  const stepSeconds = step / SR;
  const rnd = random(recipe.root * 97 + Math.round(info.bpm));

  const reverbs = new Reverb(0.8, 0.35);
  const filters = [new Svf(), new Svf()];
  const riser = [new Svf(), new Svf()];
  const riserNoise = random(5);
  const echo = [new Float32Array(Math.round(step * 3)), new Float32Array(Math.round(step * 3))];
  let echoAt = 0;
  let lastKick = -1e9;
  const waveform = new WaveformBuilder(SR, info);

  for (const section of info.sections) {
    for (let bar = 0; bar < section.bars; bar++) {
      const absolute = section.startBar + bar;
      const lv = arrange(section.kind, bar, section.bars);
      const swingAt = (s: number) => s * step + (s % 2 ? recipe.swing * step : 0);
      const lastOfPhrase = (bar + 1) % 8 === 0;
      const kicks: number[] = [];

      for (let s = 0; s < 16; s++) {
        const at = swingAt(s);
        // Am Phrasenende ein kurzer Kick-Aussetzer: hörbares Signal für die nächste Eins
        const hole = lastOfPhrase && s >= 12 && section.kind !== 'outro';
        if (lv.kick && s % 4 === 0 && !hole) {
          add(drums, kit.kick, at, 0.9 * lv.kick);
          kicks.push(at);
        }
        if (lv.clap && (s === 4 || s === 12)) {
          add(drums, kit.clap, at, 0.42 * lv.clap);
          add(send, kit.clap, at, 0.12 * lv.clap);
        }
        if (lv.hat) add(drums, kit.hat, at, lv.hat * (s % 4 === 2 ? 0.26 : s % 2 ? 0.1 + rnd() * 0.05 : 0.15), s % 2 ? 0.25 : -0.15);
        if (lv.open && s % 4 === 2) add(drums, kit.open, at, 0.2 * lv.open, 0.1);
        if (lv.ride && s % 2 === 0) add(drums, kit.ride, at, 0.1 * lv.ride, -0.2);
        if (lv.perc) {
          if (recipe.perc === 'shaker') add(drums, kit.shaker, at, lv.perc * (s % 4 === 0 ? 0.12 : 0.22), 0.35);
          if (recipe.perc === 'rim' && [3, 6, 11, 14].includes(s)) add(drums, kit.rim, at, 0.4 * lv.perc, -0.35);
          if (recipe.perc === 'conga' && [3, 6, 7, 10, 14, 15].includes(s)) {
            const high = s === 6 || s === 14;
            add(drums, high ? kit.congaHigh : kit.congaLow, at, lv.perc * (high ? 0.3 : 0.22), high ? 0.4 : -0.3);
          }
        }
      }

      if (lastOfPhrase && lv.kick) {
        // Fill auf dem letzten Schlag vor der neuen Phrase
        for (let k = 0; k < 4; k++) add(drums, once(`snare${k}`, () => snare(1 + k * 0.08)), (12 + k) * step, 0.16 + k * 0.06);
      }

      const patternHalf = (absolute % 2) * 16;
      if (lv.bass) {
        for (const [s, semi, length, accent] of recipe.bass) {
          if (s < patternHalf || s >= patternHalf + 16) continue;
          const shot = once(`b${semi}|${length}|${accent}`, () => bass(recipe.bassKind, recipe.root + semi, length * stepSeconds * 0.92, accent));
          add(low, shot, swingAt(s - patternHalf), recipe.mix.bass * lv.bass * (0.72 + 0.28 * accent));
        }
      }

      const chordIndex = recipe.chords.length === 4 ? absolute % 4 : 0;
      const notes = recipe.chords[chordIndex]!.map((n) => recipe.root + 12 + n + (recipe.root < 28 ? 12 : 0));
      if (lv.chords) {
        for (const s of recipe.chordSteps) {
          const shot = once(`c${chordIndex}|${recipe.chordSound}`, () =>
            recipe.chordSound === 'orgel'
              ? organ(notes, stepSeconds * 1.4)
              : recipe.chordSound === 'flaeche'
                ? chord(notes, stepSeconds * 14, { cutoff: 900, env: 700, decay: 0.8, attack: 0.03, detune: 9 })
                : chord(notes, stepSeconds * 2.2, { cutoff: 420, env: 2400, decay: 0.1, attack: 0.003, detune: 11 }),
          );
          add(music, shot, swingAt(s), recipe.mix.chords * lv.chords);
          add(send, shot, swingAt(s), recipe.mix.chords * lv.chords * 0.3);
        }
      }
      if (lv.pad) {
        const shot = once(`p${chordIndex}`, () => chord(notes, stepSeconds * 15.5, { cutoff: 1500, env: 0, decay: 1, attack: 0.18, detune: 14 }));
        add(music, shot, 0, recipe.mix.pad * lv.pad);
        add(send, shot, 0, recipe.mix.pad * lv.pad * 0.35);
      }
      if (lv.lead) {
        recipe.lead.forEach(([s, semi, length, accent], i) => {
          if (s < patternHalf || s >= patternHalf + 16) return;
          const note = recipe.root + semi + (recipe.root < 28 ? 12 : 0);
          const shot = once(`l${i}`, () =>
            recipe.leadSound === 'stimme'
              ? voice(note, recipe.vowels[i % recipe.vowels.length]!, length * stepSeconds)
              : pluck(note, 1.2 + accent * 1.6),
          );
          const g = recipe.mix.lead * lv.lead * accent;
          add(music, shot, swingAt(s - patternHalf), g, i % 2 ? 0.2 : -0.2);
          add(send, shot, swingAt(s - patternHalf), g * 0.7);
        });
      }

      if (section.kind === 'build') {
        // Snare-Wirbel verdichtet sich: Viertel, Achtel, Sechzehntel
        const every = bar < 4 ? 4 : bar < 6 ? 2 : 1;
        const stop = lastOfPhrase ? 14 : 16;
        for (let s = 0; s < stop; s += every) {
          const pitch = 1 + Math.floor(((bar * 16 + s) / (section.bars * 16)) * 8) * 0.06;
          add(drums, once(`roll${pitch}`, () => snare(pitch)), s * step, 0.12 + 0.3 * ((bar * 16 + s) / (section.bars * 16)));
        }
      }
      if (bar === 0 && (section.kind === 'drop' || section.kind === 'groove' || section.kind === 'break')) {
        add(drums, kit.crash, 0, section.kind === 'drop' ? 0.5 : 0.32);
        add(send, kit.crash, 0, 0.1);
      }

      // Takt ausgeben: Sidechain, Filterfahrt, Hall, Echo, Sättigung
      const from = Math.round(absolute * barLength);
      const count = Math.round((absolute + 1) * barLength) - from;
      let nextKick = 0;
      const riseStart = bar / section.bars;
      for (let i = 0; i < count; i++) {
        while (nextKick < kicks.length && i >= kicks[nextKick]!) lastKick = from + kicks[nextKick++]!;
        const since = (from + i - lastKick) / SR;
        const duck = 1 - 0.78 * Math.exp(-since / 0.075);
        if (i % 32 === 0) {
          const hz = 260 * 2 ** (lv.cutoff * 6.1);
          for (const f of filters) f.set(hz, 0.8);
        }
        const buildAt = section.kind === 'build' ? riseStart + i / count / section.bars : 0;
        if (buildAt && i % 64 === 0) for (const f of riser) f.set(500 * 2 ** (buildAt * 4), 1.6);
        for (const side of [0, 1] as const) {
          const key = side ? 'r' : 'l';
          const dry = filters[side]!.run(music[key][i]!);
          const e = echo[side]!;
          const echoed = e[echoAt]!;
          e[echoAt] = send[key][i]! + echo[1 - side]![echoAt]! * 0.36;
          let x = drums[key][i]! + dry * duck + low[key][i]! * duck;
          x += reverbs.run(send[key][i]! + echoed * 0.4, side) * 0.55 * (0.4 + 0.6 * duck) + echoed * 0.22 * duck;
          if (buildAt) {
            riser[side]!.run(riserNoise() * 2 - 1);
            const cutOff = lastOfPhrase && i > step * 14 ? 0 : 1; // kurze Stille vor dem Drop
            x = (x + riser[side]!.band * 0.34 * buildAt * buildAt) * (cutOff || 0.25);
          }
          const y = Math.tanh(x * 0.92) * 0.94;
          (side ? right : left)[offset + from + i] = Math.round(y * 32767);
        }
        if (++echoAt >= echo[0]!.length) echoAt = 0;
      }
      for (const b of buses) {
        for (const ch of [b.l, b.r]) {
          ch.copyWithin(0, count);
          ch.fill(0, ch.length - count);
        }
      }
    }
    onProgress?.((section.startBar + section.bars) / totalBars(info));
  }
  waveform.push(left, right);
  return { left, right, rate: SR, waveform: waveform.finish() };
}
