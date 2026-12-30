import type { DeckId } from '../audio/engine';
import { isTapLane, segmentAt, targetAt, type Chart } from '../game/chart';
import { CONTROLS, splitControl, type ControlId } from '../game/controls';
import type { Grade } from '../game/judge';
import { SECTION_NAMES, type TrackInfo, type Waveform } from '../music/types';
import { makeGeometry, polar, shade, type Geometry, type Plate } from './geometry';

/**
 * "platte": Noten laufen in den Rillen einer drehenden Platte. "show": dasselbe mit tieferer Kamera,
 * Scheinwerfern und kräftigeren Treffern. "flach": gerade Bahn, maximal lesbar.
 */
export type HighwayView = 'platte' | 'show' | 'flach';

export interface HighwayState {
  beat: number;
  values: Partial<Record<ControlId, number>>;
  /** Tatsächlicher Track-Beat je Deck, null wenn das Deck steht */
  trackBeats: Record<DeckId, number | null>;
  live: (lane: ControlId) => Grade | null;
}

interface Popup { lane: ControlId; text: string; bad: boolean; born: number }
interface Flash { lane: ControlId; born: number; color: string }
interface Spark { x: number; y: number; vx: number; vy: number; born: number; color: string }

const AHEAD = 17;
const BEHIND = 1.4;
const ALARM = '#D92B12';
const ALARM_BRIGHT = '#FF5A3D';

/** Notenbahn: Die Zeit läuft von hinten auf die Regler zu */
export class Highway {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private top = 0;
  private popups: Popup[] = [];
  private sparks: Spark[] = [];
  private flashes: Flash[] = [];
  private gone = new Set<string>();
  view: HighwayView = 'platte';
  g: Geometry | null = null;
  plate: Plate & { hit: number } = { left: 0, width: 0, hit: 0, strip: 0 };

  constructor(
    private canvas: HTMLCanvasElement,
    private chart: Chart,
    private waves: Map<string, Waveform>,
    private reduced: boolean,
  ) {
    this.ctx = canvas.getContext('2d')!;
  }

  private get flat() {
    return this.view === 'flach';
  }
  private get show() {
    return this.view === 'show';
  }
  private get paper() {
    return this.flat ? '#fff' : '#000';
  }
  private get ink() {
    return this.flat ? '#000' : '#fff';
  }

  /** `top` und `bottom` sind die Höhen der Leisten darüber und darunter, `place` verschiebt die Bahn nach rechts */
  resize(top: number, bottom: number, place = 0.5) {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w;
    this.top = top;
    const n = this.chart.lanes.length;
    const strip = w < 720 ? 28 : Math.min(this.flat ? 150 : 105, w * 0.09);
    const width = Math.min(w - strip * 2, Math.max(Math.min(n, 7) * 104, Math.min(w * 0.5, 620)));
    const left = Math.max(strip, Math.min(w - width - strip, (w - width) * place));
    const hit = h - bottom - (this.flat ? 46 : 40);
    this.plate = { left, width, hit, strip };
    // Hinter der Platte braucht die Crowd Platz
    this.g = makeGeometry(w, h, hit, this.plate, top + (hit - top) * ((w < 720 ? 0.2 : 0.24) + (this.show ? 0.14 : 0)), this.show ? 0.5 : 0.75);
    return this.g;
  }

  laneX(lane: ControlId) {
    const i = this.chart.lanes.indexOf(lane);
    return this.plate.left + ((i + 0.5) * this.plate.width) / this.chart.lanes.length;
  }

  /** Urteil anzeigen. `beat` ist die getroffene Note, sie verschwindet damit von der Bahn. */
  popup(lane: ControlId, text: string, bad: boolean, beat?: number) {
    if (!bad && beat !== undefined) this.gone.add(`${lane}@${beat}`);
    this.popups = this.popups.filter((p) => p.lane !== lane);
    this.popups.push({ lane, text, bad, born: performance.now() });
    if (bad || this.reduced || this.flat) return;
    const x = this.laneX(lane);
    const { deck } = splitControl(lane);
    const color = deck ? this.color(deck, 0) : '#fff';
    if (this.show) this.flashes.push({ lane, born: performance.now(), color });
    const count = this.show ? 26 : 14;
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI * (0.1 + (0.8 * i) / (count - 1));
      const speed = (this.show ? 380 : 260) + ((i * 97) % 190);
      this.sparks.push({ x, y: this.plate.hit, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, born: performance.now(), color: i % 3 ? color : '#fff' });
    }
  }

  /** Getroffene Noten wieder einblenden, für Wiederholungen */
  reset() {
    this.gone.clear();
  }

  /** Bahn-Koordinate in Bildpunkte. `d` sind Beats bis zur Trefferlinie, `lift` Höhe über der Platte. */
  private p(x: number, d: number, lift = 0): [number, number] {
    const { hit } = this.plate;
    if (this.flat) return [x, hit - (d * (hit - this.top)) / AHEAD];
    const g = this.g!;
    return polar(g, x - g.recX, d * g.turn, lift);
  }

  private trace(points: [number, number, number?][], close = false) {
    const { ctx } = this;
    ctx.beginPath();
    points.forEach(([x, d, lift], i) => (i ? ctx.lineTo(...this.p(x, d, lift)) : ctx.moveTo(...this.p(x, d, lift))));
    if (close) ctx.closePath();
  }

  private line(points: [number, number][], width: number, color: string) {
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = width;
    this.trace(points);
    this.ctx.stroke();
  }

  private polygon(points: [number, number, number?][], fill: string) {
    this.ctx.fillStyle = fill;
    this.trace(points, true);
    this.ctx.fill();
  }

  /** Stützstellen entlang der Zeit, eng genug für die Krümmung */
  private arc(x: number, from: number, to: number): [number, number][] {
    const steps = this.flat ? 1 : Math.max(1, Math.ceil(Math.abs(to - from) * 2));
    return Array.from({ length: steps + 1 }, (_, i) => [x, from + ((to - from) * i) / steps]);
  }

  private color(deck: DeckId, beat: number) {
    return segmentAt(this.chart, deck, beat)?.track.color ?? '#ddd';
  }

  draw(state: HighwayState) {
    if (!this.g) return; // erst nach dem ersten Layout
    const { ctx, plate, chart, flat } = this;
    const { beat } = state;
    const right = plate.left + plate.width;
    const laneWidth = plate.width / chart.lanes.length;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // Untergrund der Bahnen: auf der Platte abgedunkelt, damit Reflexe nie die Noten stören
    this.polygon([...this.arc(plate.left, -BEHIND, AHEAD), ...this.arc(right, AHEAD, -BEHIND)], flat ? '#fff' : 'rgba(0,0,0,.6)');
    this.strip(1, plate.left, -1, state);
    this.strip(2, right, 1, state);

    const origin = chart.transitions.findLast((t) => beat >= t.from)?.beat ?? chart.transitions[0]!.beat;
    for (let b = Math.ceil(beat - BEHIND); b < beat + AHEAD; b++) {
      const rel = Math.round(b - origin);
      const phrase = ((rel % 32) + 32) % 32 === 0;
      const bar = ((rel % 4) + 4) % 4 === 0;
      const d = b - beat;
      if (phrase) this.line([[plate.left, d], [right, d]], 5, this.ink);
      else this.line([[plate.left, d], [right, d]], bar ? 1.6 : 1, flat ? (bar ? '#8c8c8c' : '#dedede') : bar ? 'rgba(255,255,255,.5)' : 'rgba(255,255,255,.17)');
    }
    for (let i = 0; i <= chart.lanes.length; i++) {
      this.line(this.arc(plate.left + i * laneWidth, -BEHIND, AHEAD), i % chart.lanes.length ? 1 : 2, flat ? '#c4c4c4' : `rgba(255,255,255,${i % chart.lanes.length ? 0.32 : 0.75})`);
    }

    chart.lanes.forEach((lane, i) => {
      if (!isTapLane(lane)) this.path(lane, plate.left + i * laneWidth, laneWidth, state);
    });
    this.drawFlashes(laneWidth);
    this.hitLine(state, laneWidth);
    this.tonearm(state);
    this.taps(laneWidth, beat);
    this.drawSparks();
    this.drawPopups(laneWidth);
  }

  private hitLine(state: HighwayState, laneWidth: number) {
    const { ctx, plate, chart } = this;
    ctx.fillStyle = this.ink;
    ctx.fillRect(plate.left - (this.flat ? 0 : 6), plate.hit - 3, plate.width + (this.flat ? 0 : 12), 6);
    chart.lanes.forEach((lane, i) => {
      const x = plate.left + i * laneWidth;
      const { deck } = splitControl(lane);
      if (isTapLane(lane)) {
        if (this.flat) return;
        // Zielrahmen: Hier landet der Klotz
        const pad = laneWidth * 0.08;
        ctx.strokeStyle = this.ink;
        ctx.lineWidth = 3;
        this.trace([[x + pad, -0.34], [x + pad, 0.34], [x + laneWidth - pad, 0.34], [x + laneWidth - pad, -0.34]], true);
        ctx.stroke();
        return;
      }
      const v = state.values[lane] ?? 0.5;
      const pad = laneWidth * 0.1;
      const mx = x + pad + v * (laneWidth - pad * 2);
      const live = state.live(lane);
      const off = live === 'daneben' || live === 'knapp';
      for (const [r, color] of [[14, off ? (this.flat ? ALARM : ALARM_BRIGHT) : this.ink], [7, off ? this.paper : deck ? this.color(deck, state.beat) : this.paper]] as const) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(mx, plate.hit, r, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  /** Tonarm: Seine Nadel sitzt genau auf der Trefferlinie, dort wird die Platte gelesen */
  private tonearm(state: HighwayState) {
    const { ctx, plate, w } = this;
    const from = plate.left + plate.width + plate.strip + 14;
    if (this.flat || w - from < 150) return;
    const y = plate.hit;
    const base = { x: Math.min(w - 74, from + 250), y: y - (y - this.g!.horizon) * 0.62 };
    const curve = (dx: number, dy: number) => {
      ctx.beginPath();
      ctx.moveTo(from + 20 + dx, y - 64 + dy);
      ctx.bezierCurveTo(from + 66 + dx, y - 190 + dy, base.x - 96 + dx, base.y + 120 + dy, base.x + dx, base.y + dy);
      ctx.stroke();
    };
    const disc = (r: number, fill: string, dy = 0) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(base.x, base.y + dy, r, r * 0.66, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    disc(66, '#000', 10);
    disc(62, '#2e2e2e');
    disc(54, '#4a4a4a');
    disc(50, '#1c1c1c');
    ctx.lineCap = 'round';
    for (const [width, color, dx, dy] of [[19, 'rgba(0,0,0,.55)', 9, 16], [15, '#6f6f6f', 0, 0], [10, '#bdbdbd', -1.5, -1], [3, '#fff', -3.5, -2]] as const) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      curve(dx, dy);
    }
    disc(25, '#8f8f8f', 3);
    disc(24, '#d6d6d6');
    disc(9, '#4a4a4a');
    // Headshell mit System in der Farbe des laufenden Tracks
    ctx.save();
    ctx.translate(from + 14, y - 40);
    ctx.rotate(0.36);
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.fillRect(-9, -26, 34, 76);
    ctx.fillStyle = '#bdbdbd';
    ctx.fillRect(-15, -34, 30, 70);
    ctx.fillStyle = '#fff';
    ctx.fillRect(-15, -34, 5, 70);
    ctx.fillStyle = '#000';
    ctx.fillRect(-9, -16, 18, 48);
    ctx.fillStyle = this.color(1, state.beat);
    ctx.fillRect(-9, 8, 18, 32);
    ctx.restore();
  }

  /** Tasten als Klötze, von hinten nach vorn gezeichnet */
  private taps(width: number, beat: number) {
    const { ctx, chart, plate } = this;
    const half = this.flat ? 0.42 : 0.33;
    const lift = this.flat ? 0 : Math.min(26, width * 0.22) * (this.show ? 1.5 : 1);
    const visible = chart.taps.filter((t) => t.beat - beat < AHEAD - 0.4 && t.beat - beat > -BEHIND && !this.gone.has(`${t.lane}@${t.beat}`)).sort((a, b) => b.beat - a.beat);
    for (const t of visible) {
      const d = t.beat - beat;
      const { deck, control } = splitControl(t.lane);
      const color = deck ? this.color(deck, beat) : '#fff';
      const x = plate.left + chart.lanes.indexOf(t.lane) * width;
      const pad = width * 0.08;
      const [l, r] = [x + pad, x + width - pad];
      if (this.flat) {
        this.polygon([[l, d - half], [l, d + half], [r, d + half], [r, d - half]], '#000');
        const [, y1] = this.p(l, d + half);
        const [, y2] = this.p(l, d - half);
        ctx.fillStyle = color;
        ctx.fillRect(l + 3, y1 + 3, r - l - 6, y2 - y1 - 6);
        this.label(CONTROLS[control].name, (l + r) / 2, (y1 + y2) / 2 + 1, Math.min(20, (y2 - y1) * 0.62, width * 0.24));
        continue;
      }
      // Stirnseite und Seitenfläche dunkler, Oberseite in voller Farbe
      this.polygon([[l, d - half, 0], [r, d - half, 0], [r, d - half, lift], [l, d - half, lift]], shade(color, 0.42));
      this.polygon([[l, d - half, 0], [l, d + half, 0], [l, d + half, lift], [l, d - half, lift]], shade(color, 0.62));
      this.polygon([[l, d - half, lift], [r, d - half, lift], [r, d + half, lift], [l, d + half, lift]], color);
      if (this.show) {
        // Helle Kante vorn, damit sich der Klotz auch in Bewegung vom Untergrund löst
        this.trace([[l, d - half, lift], [r, d - half, lift]]);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      const a = this.p(l, d, lift);
      const b = this.p(r, d, lift);
      const scale = Math.hypot(b[0] - a[0], b[1] - a[1]) / (r - l);
      const size = Math.min(19, width * 0.2) * scale;
      if (size > 8) {
        ctx.save();
        ctx.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        ctx.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
        ctx.scale(1, 0.82);
        this.label(CONTROLS[control].name, 0, 1, size);
        ctx.restore();
      }
    }
  }

  private label(text: string, x: number, y: number, size: number) {
    if (size < 8) return;
    const { ctx } = this;
    ctx.fillStyle = '#000';
    ctx.font = `${size}px Millimetre`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }

  private path(lane: ControlId, x: number, width: number, state: HighwayState) {
    const { beat } = state;
    const { deck, control } = splitControl(lane);
    const pad = width * 0.1;
    const at = (v: number) => x + pad + v * (width - pad * 2);
    // Filter, Crossfader und Tempo haben eine neutrale Mitte, alles andere füllt von links
    const base = control === 'filter' || control === 'crossfader' || control === 'tempo' ? 0.5 : 0;
    const from = Math.max(beat - BEHIND, 0);
    const to = Math.min(beat + AHEAD, this.chart.beats);
    if (to <= from) return;
    const stops = new Set<number>([from, to]);
    for (let b = Math.ceil(from * 2) / 2; b < to; b += 0.5) stops.add(b);
    for (const m of this.chart.moves) if (m.lane === lane) for (const b of [m.beat, m.beat + m.dur]) if (b > from && b < to) stops.add(b);
    const points = [...stops].sort((a, z) => a - z).map((b): [number, number] => [at(targetAt(this.chart, lane, b)), b - beat]);
    const fill = deck ? this.color(deck, beat) : this.flat ? '#b9b9b9' : '#d8d8d8';
    this.polygon([...points, ...this.arc(at(base), to - beat, from - beat)], fill);
    if (base) this.line(this.arc(at(0.5), from - beat, to - beat), 1, this.flat ? '#8c8c8c' : 'rgba(255,255,255,.6)');
    this.ctx.lineJoin = 'round';
    this.line(points, 3, this.ink);
  }

  /** Wellenform am Rand der Bahnen, auf der Platte liegt sie in der Rille */
  private strip(deck: DeckId, x: number, side: -1 | 1, state: HighwayState) {
    const { ctx, plate } = this;
    const segment = segmentAt(this.chart, deck, state.beat);
    const wave = segment && this.waves.get(segment.track.id);
    if (!segment || !wave) return;
    const real = state.trackBeats[deck];
    const now = real ?? segment.trackBeat + state.beat - segment.beat;
    const { perBeat } = wave;
    const width = plate.strip - 6;
    const waiting = real === null;
    ctx.globalAlpha = waiting ? 0.35 : 1;
    // Wartet das Deck noch, beginnt die Wellenform erst am Cue-Punkt
    const first = Math.max(0, Math.floor((now - BEHIND) * perBeat), waiting ? Math.round(segment.trackBeat * perBeat) : 0);
    const last = Math.min(wave.low.length - 1, Math.ceil((now + AHEAD) * perBeat));
    if (last > first) {
      const color = segment.track.color;
      const layers = this.flat ? ([[wave.mid, 'rgba(0,0,0,.28)', 1], [wave.low, '#000', 0.86]] as const) : ([[wave.mid, shade(color, 0.42), 1], [wave.low, color, 0.86]] as const);
      for (const [band, fill, scale] of layers) {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(...this.p(x, first / perBeat - now));
        for (let i = first; i <= last; i++) ctx.lineTo(...this.p(x + side * (band[i]! / 255) * width * scale, i / perBeat - now));
        for (const [px, d] of this.arc(x, last / perBeat - now, first / perBeat - now)) ctx.lineTo(...this.p(px, d));
        ctx.closePath();
        ctx.fill();
      }
      this.sections(segment.track, now, x, side, waiting ? segment.trackBeat : -Infinity);
    }
    ctx.globalAlpha = 1;
  }

  private sections(track: TrackInfo, now: number, x: number, side: -1 | 1, from: number) {
    const { ctx, plate } = this;
    if (plate.strip < 60) return;
    for (const s of track.sections) {
      const d = s.startBar * 4 - now;
      if (d < 0 || d > AHEAD * 0.8 || s.startBar * 4 < from) continue;
      const outer = x + side * plate.strip;
      this.line([[x, d], [outer, d]], 4, this.ink);
      const a = this.p(side < 0 ? outer : x, d);
      const b = this.p(side < 0 ? x : outer, d);
      const name = SECTION_NAMES[s.kind];
      ctx.save();
      ctx.translate(...(side < 0 ? a : b));
      if (!this.flat) ctx.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
      ctx.font = '18px Millimetre';
      ctx.textBaseline = 'bottom';
      const wide = ctx.measureText(name).width + 14;
      ctx.fillStyle = this.ink;
      ctx.fillRect(side < 0 ? 0 : -wide, -28, wide, 28);
      ctx.fillStyle = this.flat ? track.color : '#000';
      ctx.fillText(name, side < 0 ? 7 : 7 - wide, -3);
      ctx.restore();
    }
  }

  /** Treffer leuchtet die ganze Bahn nach hinten aus */
  private drawFlashes(width: number) {
    const now = performance.now();
    this.flashes = this.flashes.filter((f) => now - f.born < 420);
    for (const f of this.flashes) {
      const t = (now - f.born) / 420;
      const x = this.plate.left + this.chart.lanes.indexOf(f.lane) * width;
      this.ctx.globalAlpha = 0.75 * (1 - t) ** 2;
      this.polygon([...this.arc(x, -BEHIND, 9), ...this.arc(x + width, 9, -BEHIND)], f.color);
      this.ctx.globalAlpha = 1;
    }
  }

  private drawSparks() {
    const { ctx } = this;
    const now = performance.now();
    this.sparks = this.sparks.filter((s) => now - s.born < 420);
    ctx.lineCap = 'butt';
    for (const s of this.sparks) {
      const t = (now - s.born) / 1000;
      const at = (k: number): [number, number] => [s.x + s.vx * k, s.y + s.vy * k + 700 * k * k];
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 4 * (1 - t / 0.42);
      ctx.beginPath();
      ctx.moveTo(...at(Math.max(0, t - 0.05)));
      ctx.lineTo(...at(t));
      ctx.stroke();
    }
  }

  private drawPopups(laneWidth: number) {
    const { ctx, plate } = this;
    const now = performance.now();
    this.popups = this.popups.filter((p) => now - p.born < 950);
    for (const p of this.popups) {
      const t = (now - p.born) / 950;
      const enter = this.reduced ? 1 : 1 - (1 - Math.min(1, t * 6)) ** 3;
      const size = Math.min(21, laneWidth * 0.19);
      ctx.font = `${size}px Millimetre`;
      const wide = Math.max(ctx.measureText(p.text).width + 18, laneWidth * 0.6);
      const x = this.laneX(p.lane);
      const height = size + 15;
      const y = plate.hit - 30;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x - wide / 2, y - height * enter, wide, height * enter); // maskierter Einschub von unten
      ctx.clip();
      ctx.fillStyle = p.bad ? ALARM : this.ink;
      ctx.fillRect(x - wide / 2, y - height, wide, height);
      ctx.fillStyle = p.bad ? '#fff' : this.paper;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.text, x, y - height / 2 + 1 + height * (1 - enter));
      ctx.restore();
    }
  }
}
