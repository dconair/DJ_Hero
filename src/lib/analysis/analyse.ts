import type { Section, SectionKind } from '../music/types';

/** Ergebnis der Song-Analyse. Alles lokal gerechnet, nichts verlässt den Browser. */
export interface Analysis {
  bpm: number;
  firstBeat: number;
  camelot: string;
  sections: Section[];
  /** 0 bis 1: Wie klar war das Raster zu erkennen? */
  confidence: number;
}

const RATE = 11025;
const HOP = 64;
const SIZE = 512;

/** Mono, auf ein Viertel der Abtastrate reduziert */
function reduce(left: ArrayLike<number>, right: ArrayLike<number>, rate: number): Float32Array {
  const scale = left instanceof Int16Array ? 1 / 65536 : 0.5;
  const ratio = rate / RATE;
  const out = new Float32Array(Math.floor(left.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const from = Math.floor(i * ratio);
    const to = Math.max(from + 1, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = from; j < to; j++) sum += left[j]! + right[j]!;
    out[i] = (sum * scale) / (to - from);
  }
  return out;
}

/** Reelle FFT über eine komplexe Radix-2, liefert Beträge */
function makeFft(size: number) {
  const bits = Math.log2(size);
  const reverse = new Uint32Array(size);
  for (let i = 0; i < size; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
    reverse[i] = r;
  }
  const cos = Float32Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size));
  const sin = Float32Array.from({ length: size / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / size));
  const window = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  return (signal: Float32Array, at: number, out: Float32Array) => {
    for (let i = 0; i < size; i++) {
      re[reverse[i]!] = (signal[at + i] ?? 0) * window[i]!;
      im[i] = 0;
    }
    for (let half = 1; half < size; half *= 2) {
      const stride = size / (half * 2);
      for (let i = 0; i < size; i += half * 2) {
        for (let k = 0; k < half; k++) {
          const c = cos[k * stride]!;
          const s = sin[k * stride]!;
          const a = i + k;
          const b = a + half;
          const x = re[b]! * c + im[b]! * s;
          const y = im[b]! * c - re[b]! * s;
          re[b] = re[a]! - x;
          im[b] = im[a]! - y;
          re[a] = re[a]! + x;
          im[a] = im[a]! + y;
        }
      }
    }
    for (let i = 0; i < out.length; i++) out[i] = Math.hypot(re[i]!, im[i]!);
  };
}

interface Frames {
  /** Anschlagstärke je Frame: tiefes Band und alles */
  kick: Float32Array;
  onset: Float32Array;
  /** Bandenergien je Frame: Sub, Bass, Mitten, Höhen */
  bands: Float32Array[];
  fps: number;
}

function frames(mono: Float32Array, onProgress: (done: number) => void): Frames {
  const fft = makeFft(SIZE);
  const n = Math.max(1, Math.floor((mono.length - SIZE) / HOP));
  const spectrum = new Float32Array(SIZE / 2);
  let previous = new Float32Array(SIZE / 2);
  const kick = new Float32Array(n);
  const onset = new Float32Array(n);
  const bands = [0, 1, 2, 3].map(() => new Float32Array(n));
  const edges = [130, 330, 2000, 5500].map((hz) => Math.round((hz * SIZE) / RATE));
  for (let f = 0; f < n; f++) {
    fft(mono, f * HOP, spectrum);
    let low = 0;
    let all = 0;
    let band = 0;
    for (let i = 1; i < spectrum.length; i++) {
      while (band < 3 && i > edges[band]!) band++;
      const v = spectrum[i]!;
      bands[band]![f]! += v * v;
      const compressed = Math.log1p(v * 8);
      const rise = compressed - previous[i]!;
      if (rise > 0) {
        all += rise;
        if (i <= edges[0]! + 1) low += rise;
      }
      spectrum[i] = compressed;
    }
    previous = spectrum.slice();
    kick[f] = low;
    onset[f] = all;
    if (f % 4000 === 0) onProgress(f / n);
  }
  return { kick, onset, bands, fps: RATE / HOP };
}

/** Gleitenden Mittelwert abziehen, damit laute Stellen nicht dominieren */
function sharpen(x: Float32Array, radius: number) {
  const out = new Float32Array(x.length);
  let sum = 0;
  for (let i = -radius; i < x.length; i++) {
    sum += x[i + radius] ?? 0;
    if (i - radius - 1 >= 0) sum -= x[i - radius - 1]!;
    if (i >= 0) out[i] = Math.max(0, x[i]! - sum / (2 * radius + 1));
  }
  let peak = 0;
  for (const v of out) peak += v;
  const mean = peak / out.length || 1;
  for (let i = 0; i < out.length; i++) out[i] = Math.min(8, out[i]! / mean);
  return out;
}

/** Stärke einer Taktfrequenz im Anschlagsignal, komplex, damit die Phase mitkommt */
function pulse(x: Float32Array, hz: number, fps: number) {
  const w = (2 * Math.PI * hz) / fps;
  const [cw, sw] = [Math.cos(w), Math.sin(w)];
  let c = 1;
  let s = 0;
  let re = 0;
  let im = 0;
  for (let i = 0; i < x.length; i++) {
    re += x[i]! * c;
    im += x[i]! * s;
    const t = c * cw - s * sw;
    s = s * cw + c * sw;
    c = t;
    if ((i & 4095) === 0) {
      const g = 1 / Math.hypot(c, s);
      c *= g;
      s *= g;
    }
  }
  return { re: re / x.length, im: im / x.length, size: Math.hypot(re, im) / x.length };
}

function findTempo(kick: Float32Array, onset: Float32Array, fps: number) {
  // Grobsuche über Autokorrelation, weil sie auch bei Synkopen stabil ist
  const mix = Float32Array.from(kick, (v, i) => v * 1.4 + onset[i]!);
  const lagFrom = Math.floor((fps * 60) / 185);
  const lagTo = Math.ceil((fps * 60) / 68);
  const auto = new Float32Array(lagTo * 4 + 2);
  const stride = 2;
  for (let lag = lagFrom; lag < auto.length; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < mix.length; i += stride) sum += mix[i]! * mix[i + lag]!;
    auto[lag] = sum / ((mix.length - lag) / stride);
  }
  const candidates: { bpm: number; score: number }[] = [];
  for (let lag = lagFrom; lag <= lagTo; lag++) {
    if (auto[lag]! < auto[lag - 1]! || auto[lag]! < auto[lag + 1]!) continue;
    const bpm = (60 * fps) / lag;
    const near = (l: number) => Math.max(auto[Math.round(l) - 1] ?? 0, auto[Math.round(l)] ?? 0, auto[Math.round(l) + 1] ?? 0);
    // Vorwissen: Tanzmusik liegt meist um 125 BPM, das entscheidet zwischen halbem und doppeltem Tempo
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 125) / 0.42) ** 2);
    candidates.push({ bpm, score: (near(lag) + 0.6 * near(lag * 2) + 0.5 * near(lag * 4)) * prior });
  }
  candidates.sort((a, b) => b.score - a.score);
  const rough = candidates[0]?.bpm ?? 125;

  // Feinsuche: Über die ganze Länge summiert trennt der Puls Hundertstel BPM
  const strength = (bpm: number) => {
    const hz = bpm / 60;
    return pulse(kick, hz, fps).size + 0.7 * pulse(onset, hz * 2, fps).size + 0.4 * pulse(onset, hz * 4, fps).size;
  };
  let best = rough;
  for (const [span, step] of [[2.4, 0.1], [0.12, 0.02], [0.02, 0.004]] as const) {
    let top = -1;
    const center = best;
    for (let bpm = center - span; bpm <= center + span + 1e-9; bpm += step) {
      const v = strength(bpm);
      if (v > top) [top, best] = [v, bpm];
    }
  }
  // Produzierte Musik hat fast immer ganze oder halbe BPM
  for (const unit of [1, 0.5]) {
    const snapped = Math.round(best / unit) * unit;
    if (Math.abs(snapped - best) < 0.035 && strength(snapped) > strength(best) * 0.97) {
      best = snapped;
      break;
    }
  }
  return best;
}

const KEY_PROFILES = {
  major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
};
/** Grundton C = 0 auf Camelot-Nummern */
const CAMELOT_MINOR = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10];
const CAMELOT_MAJOR = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];

function findKey(mono: Float32Array) {
  const size = 8192;
  const fft = makeFft(size);
  const spectrum = new Float32Array(size / 2);
  const chroma = new Float64Array(12);
  const hop = Math.max(size, Math.floor(mono.length / 400));
  for (let at = 0; at + size < mono.length; at += hop) {
    fft(mono, at, spectrum);
    const frame = new Float64Array(12);
    let total = 0;
    let all = 0;
    for (let i = 3; i < spectrum.length - 1; i++) {
      const hz = (i * RATE) / size;
      if (hz < 100 || hz > 1800) continue;
      const v = spectrum[i]!;
      all += v;
      if (v < spectrum[i - 1]! || v < spectrum[i + 1]!) continue; // nur Spitzen, Rauschen fällt weg
      const note = 12 * Math.log2(hz / 440) + 69;
      const off = Math.abs(note - Math.round(note));
      const weight = v * (1 - 1.6 * off);
      if (weight <= 0) continue;
      frame[((Math.round(note) % 12) + 12) % 12]! += weight;
      total += weight;
    }
    // Tonale Stellen (wenige klare Spitzen) wiegen mehr als Drums
    if (total > 0) for (let i = 0; i < 12; i++) chroma[i]! += (frame[i]! / total) * (total / all) ** 3;
  }
  const mean = (x: ArrayLike<number>) => Array.from(x).reduce((a, b) => a + b, 0) / x.length;
  const cm = mean(chroma);
  let best = { score: -2, key: '8A' };
  for (const [mode, profile] of Object.entries(KEY_PROFILES)) {
    const pm = mean(profile);
    for (let root = 0; root < 12; root++) {
      let xy = 0;
      let xx = 0;
      let yy = 0;
      for (let i = 0; i < 12; i++) {
        const x = chroma[(root + i) % 12]! - cm;
        const y = profile[i]! - pm;
        xy += x * y;
        xx += x * x;
        yy += y * y;
      }
      const score = xy / Math.sqrt(xx * yy || 1) + (mode === 'minor' ? 0.04 : 0);
      if (score > best.score) best = { score, key: mode === 'minor' ? `${CAMELOT_MINOR[root]}A` : `${CAMELOT_MAJOR[root]}B` };
    }
  }
  return best.key;
}

/** Merkmale je Beat: vier Bandenergien (logarithmisch) und Kick-Stärke */
function perBeat(f: Frames, kick: Float32Array, bpm: number, offset: number) {
  const beatFrames = (60 / bpm) * f.fps;
  const n = Math.max(0, Math.floor((kick.length - offset * f.fps) / beatFrames));
  const rows: number[][] = [];
  for (let b = 0; b < n; b++) {
    const from = Math.max(0, Math.round(offset * f.fps + b * beatFrames));
    const to = Math.min(kick.length, Math.round(from + beatFrames));
    const row = f.bands.map((band) => {
      let sum = 0;
      for (let i = from; i < to; i++) sum += band[i]!;
      return Math.log10(1e-4 + sum / Math.max(1, to - from));
    });
    let hit = 0;
    const slack = Math.round(f.fps * 0.045);
    for (let i = Math.max(0, from - slack); i < Math.min(kick.length, from + slack); i++) hit = Math.max(hit, kick[i]!);
    row.push(hit);
    // Bass zwischen den Kicks: Damit zählt eine nackte Bassdrum nicht als Bassline
    let gap = 0;
    const [gapFrom, gapTo] = [Math.round(from + beatFrames * 0.42), Math.round(from + beatFrames * 0.92)];
    for (let i = gapFrom; i < gapTo; i++) gap += (f.bands[0]![i] ?? 0) + (f.bands[1]![i] ?? 0);
    row.push(Math.log10(1e-4 + gap / Math.max(1, gapTo - gapFrom)));
    rows.push(row);
  }
  return rows;
}

/**
 * Phrasenanfang: Teilt man den Track an der richtigen Stelle in Blöcke, sind die Blöcke in sich
 * am gleichmäßigsten. Geprüft werden alle 32 Möglichkeiten mit Blöcken aus 8 und 4 Takten.
 */
function findPhrase(rows: number[][]) {
  const scale = [1, 1, 1, 0.7, 0.1, 0.5];
  const spread = (size: number, phase: number) => {
    let cost = 0;
    for (let from = phase % size; from + size <= rows.length; from += size) {
      for (let k = 0; k < 6; k++) {
        let sum = 0;
        let square = 0;
        for (let i = from; i < from + size; i++) {
          const v = rows[i]![k]! * scale[k]!;
          sum += v;
          square += v * v;
        }
        cost += square - (sum * sum) / size;
      }
    }
    // Reste am Anfang und Ende nicht bevorzugen
    return cost / Math.max(1, Math.floor((rows.length - (phase % size)) / size));
  };
  let best = 0;
  let lowest = Infinity;
  for (let p = 0; p < 32; p++) {
    const cost = spread(32, p) + spread(16, p);
    if (cost < lowest) [lowest, best] = [cost, p];
  }
  return best;
}

/**
 * Exakter Kick-Einsatz: Alle Beats übereinandergelegt mittelt alles weg, was nicht
 * auf dem Raster liegt. Der steilste Anstieg ist der Einsatz.
 */
function refineOffset(mono: Float32Array, bpm: number, offset: number) {
  const beat = 60 / bpm;
  const block = 11; // 1 ms
  const reach = 70;
  const fold = new Float64Array(reach * 2 + 1);
  let lp = 0;
  const smooth = new Float32Array(mono.length);
  for (let i = 0; i < mono.length; i++) {
    lp += (mono[i]! - lp) * 0.3; // unter etwa 600 Hz, dort sitzt der Körper der Kick
    smooth[i] = lp;
  }
  const count = Math.floor((mono.length / RATE - offset) / beat) - 1;
  for (let b = 1; b < count; b++) {
    const center = (offset + b * beat) * RATE;
    for (let k = -reach; k <= reach; k++) {
      const from = Math.round(center + k * block);
      let peak = 0;
      for (let i = from; i < from + block; i++) peak = Math.max(peak, Math.abs(smooth[i] ?? 0));
      fold[k + reach]! += peak;
    }
  }
  let best = 0;
  let steep = -1;
  for (let k = 4; k < fold.length - 4; k++) {
    const rise = fold[k + 3]! + fold[k + 2]! + fold[k + 1]! - fold[k - 1]! - fold[k - 2]! - fold[k - 3]!;
    if (rise > steep) [steep, best] = [rise, k];
  }
  return offset + (best - reach) / 1000;
}

function findSections(rows: number[][]): Section[] {
  const blocks = Math.max(1, Math.floor(rows.length / 32));
  const stats = Array.from({ length: blocks }, (_, i) => {
    const part = rows.slice(i * 32, (i + 1) * 32);
    const avg = (k: number) => part.reduce((s, r) => s + r[k]!, 0) / part.length;
    const kicks = part.map((r) => r[4]!).sort((a, b) => a - b);
    return { low: 10 ** avg(0) + 10 ** avg(1), total: 10 ** avg(0) + 10 ** avg(1) + 10 ** avg(2) + 10 ** avg(3), bassline: 10 ** avg(5), kick: kicks[Math.floor(kicks.length * 0.4)]! };
  });
  const high = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length * 0.8)] || 1;
  const topLow = high(stats.map((s) => s.low));
  const topBass = high(stats.map((s) => s.bassline));
  const topKick = high(stats.map((s) => s.kick));
  const topAll = high(stats.map((s) => s.total));
  const flags = stats.map((s) => ({
    drums: s.kick > topKick * 0.45 && s.low > topLow * 0.2,
    bass: s.bassline > topBass * 0.3 && s.total > topAll * 0.3,
    energy: Math.min(1, Math.sqrt(s.total / topAll)),
  }));
  const full = flags.map((f) => f.drums && f.bass);
  const first = full.indexOf(true);
  const last = full.lastIndexOf(true);
  let sawBreak = false;
  const kinds: SectionKind[] = flags.map((f, i) => {
    if (first < 0) return i < blocks / 2 ? 'intro' : 'outro';
    if (i < first) return 'intro';
    if (i > last) return 'outro';
    if (!f.drums) {
      sawBreak = true;
      return full[i + 1] ? 'build' : 'break';
    }
    return sawBreak ? 'drop' : 'groove';
  });
  // Ohne Break gibt es keinen Drop: dann gilt der lauteste Teil als Höhepunkt
  if (!kinds.includes('drop') && first >= 0) {
    let peak = first;
    for (let i = first; i <= last; i++) if (flags[i]!.energy > flags[peak]!.energy + 0.05) peak = i;
    if (peak > first) for (let i = peak; i <= last; i++) if (kinds[i] === 'groove') kinds[i] = 'drop';
  }
  const sections: Section[] = [];
  kinds.forEach((kind, i) => {
    const open = sections[sections.length - 1];
    if (open?.kind === kind) {
      open.bars += 8;
      open.energy = Math.max(open.energy, flags[i]!.energy);
      open.bass ||= flags[i]!.bass && flags[i]!.drums;
      open.drums ||= flags[i]!.drums;
    } else sections.push({ kind, startBar: i * 8, bars: 8, drums: flags[i]!.drums, bass: flags[i]!.bass && flags[i]!.drums, energy: flags[i]!.energy });
  });
  return sections;
}

export function analyse(left: ArrayLike<number>, right: ArrayLike<number>, rate: number, onProgress: (done: number) => void = () => {}): Analysis {
  const mono = reduce(left, right, rate);
  const f = frames(mono, (d) => onProgress(d * 0.6));
  const kick = sharpen(f.kick, Math.round(f.fps * 0.25));
  const onset = sharpen(f.onset, Math.round(f.fps * 0.25));
  const bpm = findTempo(kick, onset, f.fps);
  onProgress(0.85);
  const beat = 60 / bpm;
  const p = pulse(kick, bpm / 60, f.fps);
  let mean = 0;
  for (const v of kick) mean += v;
  const confidence = Math.min(1, p.size / (mean / kick.length) / 0.7);
  // Phase des Pulses in Sekunden, zurückgerechnet auf den hörbaren Einsatz
  let offset = (Math.atan2(p.im, p.re) / (2 * Math.PI)) * beat + SIZE / 2 / RATE;
  offset = refineOffset(mono, bpm, ((offset % beat) + beat) % beat);
  offset = ((offset % beat) + beat) % beat;
  if (offset > beat - 0.012) offset -= beat;
  const rows = perBeat(f, kick, bpm, offset);
  const phrase = findPhrase(rows);
  const firstBeat = offset + phrase * beat;
  const sections = findSections(rows.slice(phrase));
  const camelot = findKey(mono);
  onProgress(1);
  return { bpm: Math.round(bpm * 1000) / 1000, firstBeat, camelot, sections, confidence };
}
