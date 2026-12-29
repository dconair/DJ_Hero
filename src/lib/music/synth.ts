/** Klangerzeugung für die Übungstracks. Reine Rechenfunktionen, läuft im Worker und in Node. */

export const SR = 44100;
const TAU = Math.PI * 2;

export function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Zustandsvariables Filter, bleibt auch bei schnellen Fahrten stabil */
export class Svf {
  private s1 = 0;
  private s2 = 0;
  private g = 0;
  private k = 1;
  private a1 = 0;
  low = 0;
  band = 0;
  high = 0;
  set(freq: number, q: number) {
    this.g = Math.tan((Math.PI * Math.min(freq, SR * 0.45)) / SR);
    this.k = 1 / q;
    this.a1 = 1 / (1 + this.g * (this.g + this.k));
    return this;
  }
  run(x: number) {
    const v3 = x - this.s2;
    const v1 = this.a1 * (this.s1 + this.g * v3);
    const v2 = this.s2 + this.g * v1;
    this.s1 = 2 * v1 - this.s1;
    this.s2 = 2 * v2 - this.s2;
    this.low = v2;
    this.band = v1;
    this.high = x - this.k * v1 - v2;
    return v2;
  }
}

export interface Shot {
  l: Float32Array;
  r: Float32Array;
}

const frames = (seconds: number) => Math.max(1, Math.round(seconds * SR));

function mono(seconds: number, fn: (t: number, i: number) => number): Shot {
  const l = new Float32Array(frames(seconds));
  for (let i = 0; i < l.length; i++) l[i] = fn(i / SR, i);
  return { l, r: l };
}

function stereo(seconds: number, make: (side: 0 | 1) => (t: number, i: number) => number): Shot {
  const n = frames(seconds);
  const out = { l: new Float32Array(n), r: new Float32Array(n) };
  const a = make(0);
  const b = make(1);
  for (let i = 0; i < n; i++) {
    out.l[i] = a(i / SR, i);
    out.r[i] = b(i / SR, i);
  }
  return out;
}

/** PolyBLEP-Säge gegen hörbares Aliasing */
function saw(phase: number, dt: number) {
  let v = 2 * phase - 1;
  if (phase < dt) {
    const t = phase / dt;
    v -= t + t - t * t - 1;
  } else if (phase > 1 - dt) {
    const t = (phase - 1) / dt;
    v -= t * t + t + t + 1;
  }
  return v;
}

export const midiToHz = (note: number) => 440 * 2 ** ((note - 69) / 12);

export function kick(o: { top: number; base: number; decay: number; drive: number; click: number }): Shot {
  let phase = 0;
  const rnd = random(7);
  return mono(0.42, (t) => {
    const f = o.base + (o.top - o.base) * Math.exp(-t / 0.022) + 24 * Math.exp(-t / 0.09);
    phase += f / SR;
    const body = Math.tanh(o.drive * Math.sin(TAU * phase)) / Math.tanh(o.drive);
    const amp = Math.min(1, t / 0.0008) * Math.exp(-Math.max(0, t - 0.05) / o.decay) * Math.min(1, (0.42 - t) / 0.03);
    return body * amp * 0.95 + (rnd() * 2 - 1) * o.click * Math.exp(-t / 0.0022);
  });
}

export function clap(bright: number): Shot {
  return stereo(0.45, (side) => {
    const rnd = random(31 + side);
    const f = new Svf().set(1150 + bright * 500, 1.1);
    const hp = new Svf().set(520, 0.7);
    return (t) => {
      let e = 0;
      for (const at of [0, 0.011, 0.021]) if (t >= at) e = Math.max(e, Math.exp(-(t - at) / 0.006));
      if (t > 0.026) e = Math.max(e, 0.75 * Math.exp(-(t - 0.026) / 0.075));
      f.run(rnd() * 2 - 1);
      hp.run(f.band);
      return hp.high * e * 1.6;
    };
  });
}

export function hat(decay: number, tone: number): Shot {
  return stereo(Math.min(0.5, decay * 6), (side) => {
    const rnd = random(51 + side);
    const hp = new Svf().set(tone, 0.8);
    const ratios = [1, 1.342, 1.2312, 1.6532, 1.9523, 2.1523];
    return (t) => {
      let metal = 0;
      for (const r of ratios) metal += Math.sin(TAU * 4210 * r * t) > 0 ? 1 : -1;
      hp.run((rnd() * 2 - 1) * 0.75 + metal * 0.07);
      return hp.high * Math.exp(-t / decay) * 0.6;
    };
  });
}

export function shaker(): Shot {
  return stereo(0.12, (side) => {
    const rnd = random(71 + side);
    const f = new Svf().set(6200, 1.4);
    return (t) => {
      f.run(rnd() * 2 - 1);
      return f.band * Math.min(1, t / 0.018) * Math.exp(-Math.max(0, t - 0.018) / 0.026) * 0.75;
    };
  });
}

export function conga(freq: number, decay: number): Shot {
  let phase = 0;
  const rnd = random(freq | 0);
  return mono(decay * 5, (t) => {
    phase += (freq * (1 + 0.35 * Math.exp(-t / 0.012))) / SR;
    return Math.sin(TAU * phase) * Math.exp(-t / decay) * 0.7 + (rnd() * 2 - 1) * 0.22 * Math.exp(-t / 0.004);
  });
}

export function rim(): Shot {
  const f = new Svf().set(1750, 6);
  return mono(0.09, (t, i) => {
    f.run(i < 3 ? 1 : 0);
    return f.band * 9 * Math.exp(-t / 0.02);
  });
}

export function snare(pitch: number): Shot {
  const rnd = random(91);
  const hp = new Svf().set(1400, 0.8);
  let phase = 0;
  return mono(0.22, (t) => {
    phase += (185 * pitch * (1 + 0.5 * Math.exp(-t / 0.01))) / SR;
    hp.run(rnd() * 2 - 1);
    return Math.sin(TAU * phase) * Math.exp(-t / 0.05) * 0.55 + hp.high * Math.exp(-t / 0.06) * 0.5;
  });
}

export function crash(): Shot {
  return stereo(2.6, (side) => {
    const rnd = random(111 + side);
    const hp = new Svf().set(3600, 0.7);
    return (t) => {
      hp.run(rnd() * 2 - 1);
      return hp.high * (0.5 * Math.exp(-t / 0.7) + 0.35 * Math.exp(-t / 0.08)) * 0.55;
    };
  });
}

export type BassKind = 'rund' | 'roll' | 'saeure' | 'grollen';

export function bass(kind: BassKind, note: number, seconds: number, accent: number): Shot {
  const hz = midiToHz(note);
  const dt = hz / SR;
  const f = new Svf();
  const f2 = new Svf();
  let p = 0;
  const total = seconds + 0.03;
  return mono(total, (t, i) => {
    p += dt;
    if (p >= 1) p -= 1;
    const sub = Math.sin(TAU * p);
    const s = saw(p, dt);
    const amp = Math.min(1, t / 0.004) * Math.min(1, (total - t) / 0.03);
    if (kind === 'rund') {
      if (i % 16 === 0) f.set(170 + 520 * accent * Math.exp(-t / 0.09), 0.9);
      return (sub * 0.62 + f.run(s) * 0.5) * amp * (0.75 + 0.25 * Math.exp(-t / 0.12));
    }
    if (kind === 'roll') {
      if (i % 16 === 0) f.set(150 + 1500 * accent * Math.exp(-t / 0.055), 1.8);
      const sq = p < 0.5 ? 0.8 : -0.8;
      return (sub * 0.6 + Math.tanh(f.run(sq * 0.6 + s * 0.5) * 1.5) * 0.42) * amp * (0.6 + 0.4 * Math.exp(-t / 0.1));
    }
    if (kind === 'saeure') {
      if (i % 8 === 0) {
        f.set(210 + 2300 * accent * Math.exp(-t / 0.085), 5.5);
        f2.set(210 + 2300 * accent * Math.exp(-t / 0.085), 0.8);
      }
      return (sub * 0.42 + Math.tanh(f2.run(f.run(s)) * 1.6) * 0.42) * amp;
    }
    // Grollen: dumpfer Techno-Unterbau
    if (i % 16 === 0) f.set(130 + 160 * accent, 0.8);
    return (sub * 0.7 + f.run(s) * 0.55) * amp * Math.min(1, t / 0.03);
  });
}

export function chord(notes: number[], seconds: number, o: { cutoff: number; env: number; decay: number; attack: number; detune: number }): Shot {
  const total = seconds + 0.12;
  return stereo(total, (side) => {
    const rnd = random(notes[0]! * 13 + side);
    const voices = notes.flatMap((n) =>
      [-1, 1].map((d) => ({ dt: (midiToHz(n) * 2 ** ((d * o.detune * (side ? 1.13 : 0.9)) / 1200)) / SR, p: rnd() })),
    );
    const f = new Svf();
    const hp = new Svf().set(190, 0.7);
    return (t, i) => {
      let x = 0;
      for (const v of voices) {
        v.p += v.dt;
        if (v.p >= 1) v.p -= 1;
        x += saw(v.p, v.dt);
      }
      if (i % 16 === 0) f.set(o.cutoff + o.env * Math.exp(-t / o.decay), 0.9);
      hp.run(f.run(x / Math.sqrt(voices.length)));
      const amp = Math.min(1, t / o.attack) * Math.min(1, (total - t) / 0.12);
      return hp.high * amp * 0.5;
    };
  });
}

/** Orgelartiger Klang aus Sinus-Teiltönen */
export function organ(notes: number[], seconds: number): Shot {
  const total = seconds + 0.06;
  return stereo(total, (side) => (t) => {
    let x = 0;
    for (const n of notes) {
      const w = TAU * midiToHz(n) * t * (side ? 1.0006 : 0.9994);
      x += Math.sin(w) + 0.5 * Math.sin(2 * w) + 0.28 * Math.sin(3 * w) + 0.12 * Math.sin(5 * w);
    }
    const amp = Math.min(1, t / 0.003) * Math.min(1, (total - t) / 0.06) * (0.55 + 0.45 * Math.exp(-t / 0.08));
    return (x / notes.length) * amp * 0.42;
  });
}

export function pluck(note: number, bright: number): Shot {
  const hz = midiToHz(note);
  return stereo(0.7, (side) => {
    const w = TAU * hz * (side ? 1.0012 : 0.9988);
    return (t) =>
      Math.sin(w * t + bright * Math.exp(-t / 0.07) * Math.sin(2 * w * t)) *
      Math.min(1, t / 0.002) * Math.exp(-t / 0.17) * Math.min(1, (0.7 - t) / 0.05) * 0.5;
  });
}

const VOWELS = { a: [760, 1180, 2600], o: [520, 880, 2500], e: [480, 1900, 2550], u: [340, 760, 2300] } as const;
export type Vowel = keyof typeof VOWELS;

/** Gesungener Vokal aus Säge und drei Formanten, als wiedererkennbare Stimme eines Tracks */
export function voice(note: number, vowel: Vowel, seconds: number): Shot {
  const total = seconds + 0.09;
  return stereo(total, (side) => {
    const formants = VOWELS[vowel].map((f, i) => new Svf().set(f * (side ? 1.015 : 0.985), 9 - i));
    const rnd = random(note + side);
    let p = 0;
    return (t) => {
      const hz = midiToHz(note) * (1 + 0.007 * Math.sin(TAU * 5.4 * t) * Math.min(1, t / 0.2) - 0.04 * Math.exp(-t / 0.03));
      const dt = hz / SR;
      p += dt;
      if (p >= 1) p -= 1;
      const src = saw(p, dt) * 0.8 + (rnd() * 2 - 1) * 0.06;
      let y = 0;
      formants.forEach((f, i) => {
        f.run(src);
        y += f.band * [0.34, 0.24, 0.1][i]!;
      });
      return y * Math.min(1, t / 0.012) * Math.min(1, (total - t) / 0.09);
    };
  });
}

/** Kompakter Hall: vier gedämpfte Kammfilter und zwei Allpässe je Seite */
export class Reverb {
  private combs: { buf: Float32Array; i: number; lp: number }[][];
  private passes: { buf: Float32Array; i: number }[][];
  constructor(private feedback: number, private damp: number) {
    const make = (n: number) => new Float32Array(n);
    this.combs = [0, 23].map((s) => [1557, 1617, 1491, 1422].map((n) => ({ buf: make(n + s), i: 0, lp: 0 })));
    this.passes = [0, 23].map((s) => [556, 225].map((n) => ({ buf: make(n + s), i: 0 })));
  }
  run(x: number, side: 0 | 1) {
    let y = 0;
    for (const c of this.combs[side]!) {
      const out = c.buf[c.i]!;
      c.lp = out * (1 - this.damp) + c.lp * this.damp;
      c.buf[c.i] = x + c.lp * this.feedback;
      if (++c.i >= c.buf.length) c.i = 0;
      y += out;
    }
    y *= 0.25;
    for (const a of this.passes[side]!) {
      const d = a.buf[a.i]!;
      a.buf[a.i] = y + d * 0.5;
      y = d - y * 0.5;
      if (++a.i >= a.buf.length) a.i = 0;
    }
    return y;
  }
}
