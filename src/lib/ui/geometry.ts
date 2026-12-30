/**
 * Blick des DJs auf eine liegende Platte.
 * Ebene: X nach rechts, Y nach hinten, Einheit sind Bildpunkte auf Höhe der Trefferlinie (Y = 0).
 */
export interface Geometry {
  w: number;
  h: number;
  /** Trefferlinie in Bildpunkten von oben */
  hit: number;
  /** Fluchtpunkt */
  cx: number;
  f: number;
  sin: number;
  cos: number;
  /** Plattenmitte, Radius, Label */
  recX: number;
  radius: number;
  label: number;
  /** Bogenmaß je Beat */
  turn: number;
  /** Bildhöhe der hinteren Plattenkante */
  horizon: number;
}

export interface Plate { left: number; width: number; strip: number }

export function makeGeometry(w: number, h: number, hit: number, plate: Plate, top: number, lens = 0.75): Geometry {
  // Bahnen und beide Wellenformen liegen zwischen Label und Plattenrand
  const band = plate.width + plate.strip * 2;
  const radius = band / 0.605;
  const inner = radius * 0.365;
  const f = radius * lens; // kleiner = weitwinkliger, mehr Tiefe
  const wanted = Math.max(0.24, Math.min(0.6, (hit - top) / radius));
  let low = 0.4;
  let high = 1.35;
  for (let i = 0; i < 24; i++) {
    const t = (low + high) / 2;
    if ((Math.sin(t) * f) / (f + radius * Math.cos(t)) < wanted) low = t;
    else high = t;
  }
  const sin = Math.sin(low);
  const cos = Math.cos(low);
  return {
    w, h, hit, cx: w / 2, f, sin, cos, radius, label: radius * 0.335,
    recX: plate.left - inner - plate.strip, turn: 0.108,
    horizon: hit - (radius * sin * f) / (f + radius * cos),
  };
}

/** Punkt der Plattenebene in Bildpunkte, `lift` hebt ihn über die Platte */
export function project(g: Geometry, x: number, y: number, lift = 0): [number, number] {
  const s = g.f / Math.max(g.f * 0.2, g.f + y * g.cos);
  return [g.cx + (x - g.cx) * s, g.hit - y * g.sin * s - lift * g.cos * s];
}

export const polar = (g: Geometry, r: number, angle: number, lift = 0) => project(g, g.recX + r * Math.cos(angle), r * Math.sin(angle), lift);

export const rgb = (hex: string): [number, number, number] => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const shade = (hex: string, k: number) => `rgb(${rgb(hex).map((v) => Math.round(v * k)).join(' ')})`;
