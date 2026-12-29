import type { DeckId } from '../audio/engine';
import { isTapLane, segmentAt, targetAt, type Chart } from '../game/chart';
import { CONTROLS, splitControl, type ControlId } from '../game/controls';
import type { Grade } from '../game/judge';
import { SECTION_NAMES, type TrackInfo, type Waveform } from '../music/types';

export type HighwayView = 'flach' | 'gekippt';

export interface HighwayState {
  beat: number;
  values: Partial<Record<ControlId, number>>;
  /** Tatsächlicher Track-Beat je Deck, null wenn das Deck steht */
  trackBeats: Record<DeckId, number | null>;
  /** Anteil des rechten Decks am Mix, 0 bis 1 */
  share: number;
  live: (lane: ControlId) => Grade | null;
}

interface Popup { lane: ControlId; text: string; bad: boolean; born: number }

const AHEAD = 17;
const BEHIND = 1.6;
const INK = '#000';
const PAPER = '#fff';
const ALARM = '#D92B12';

/** Notenbahn: Zeit läuft von oben auf die Regler zu */
export class Highway {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private popups: Popup[] = [];
  view: HighwayView = 'flach';
  /** Lage der weißen Platte, damit die Bedienelemente darunter bündig sitzen */
  plate = { left: 0, width: 0, hit: 0, strip: 0 };

  constructor(
    private canvas: HTMLCanvasElement,
    private chart: Chart,
    private waves: Map<string, Waveform>,
    private reduced: boolean,
  ) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w;
    this.h = h;
    const n = this.chart.lanes.length;
    const strip = w < 720 ? 30 : Math.min(150, w * 0.11);
    const width = Math.min(w - strip * 2, Math.max(n * 104, Math.min(w * 0.5, 620)));
    this.plate = { left: (w - width) / 2, width, hit: h - 46, strip };
    return this.plate;
  }

  popup(lane: ControlId, text: string, bad: boolean) {
    this.popups = this.popups.filter((p) => p.lane !== lane);
    this.popups.push({ lane, text, bad, born: performance.now() });
  }

  /** Bahn-Koordinate in Bildpunkte. `d` sind Beats bis zur Trefferlinie. */
  private p(x: number, d: number): [number, number] {
    const { hit } = this.plate;
    if (this.view === 'flach' || d <= 0) {
      const perBeat = d >= 0 ? hit / AHEAD : (this.h - hit) / BEHIND;
      return [x, hit - d * perBeat];
    }
    const k = 0.105;
    const s = 1 / (1 + k * d);
    const end = 1 / (1 + k * AHEAD);
    const center = this.w / 2;
    return [center + (x - center) * s, hit - ((1 - s) / (1 - end)) * hit];
  }

  private line(x1: number, x2: number, d: number, width: number, color: string) {
    const { ctx } = this;
    const [ax, ay] = this.p(x1, d);
    const [bx, by] = this.p(x2, d);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }

  private polygon(points: [number, number][], fill: string) {
    const { ctx } = this;
    ctx.fillStyle = fill;
    ctx.beginPath();
    points.forEach(([x, d], i) => {
      const [px, py] = this.p(x, d);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
  }

  private color(deck: DeckId, beat: number) {
    return segmentAt(this.chart, deck, beat)?.track.color ?? '#ddd';
  }

  draw(state: HighwayState) {
    const { ctx, w, h, plate, chart } = this;
    const { beat } = state;
    const right = plate.left + plate.width;
    const laneWidth = plate.width / chart.lanes.length;
    ctx.clearRect(0, 0, w, h);

    // Farbfelder: Der Mix schiebt die Farbe des neuen Tracks herein
    ctx.fillStyle = this.color(1, beat);
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = this.color(2, beat);
    const edge = w * (1 - state.share);
    ctx.fillRect(edge, 0, w - edge, h);

    this.strip(1, plate.left, -1, state);
    this.strip(2, right, 1, state);

    this.polygon([[plate.left, -BEHIND], [plate.left, AHEAD], [right, AHEAD], [right, -BEHIND]], PAPER);

    // Taktraster, Phrasen als kräftige Linie
    const origin = chart.transitions.findLast((t) => beat >= t.from)?.beat ?? chart.transitions[0]!.beat;
    for (let b = Math.ceil(beat - BEHIND); b < beat + AHEAD; b++) {
      const rel = Math.round(b - origin);
      const phrase = ((rel % 32) + 32) % 32 === 0;
      const bar = ((rel % 4) + 4) % 4 === 0;
      this.line(plate.left, right, b - beat, phrase ? 5 : bar ? 1.5 : 1, phrase ? INK : bar ? '#8c8c8c' : '#dedede');
    }
    for (let i = 1; i < chart.lanes.length; i++) {
      const x = plate.left + i * laneWidth;
      const [ax, ay] = this.p(x, AHEAD);
      const [bx, by] = this.p(x, -BEHIND);
      ctx.strokeStyle = '#c4c4c4';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(...this.p(x, 0));
      ctx.lineTo(bx, by);
      ctx.stroke();
    }

    chart.lanes.forEach((lane, i) => {
      const x = plate.left + i * laneWidth;
      if (isTapLane(lane)) this.taps(lane, x, laneWidth, beat);
      else this.path(lane, x, laneWidth, state);
    });

    // Trefferlinie und Ist-Stellung
    ctx.fillStyle = INK;
    ctx.fillRect(plate.left, plate.hit - 3, plate.width, 6);
    chart.lanes.forEach((lane, i) => {
      const x = plate.left + i * laneWidth;
      const deck = splitControl(lane).deck;
      if (isTapLane(lane)) return;
      const v = state.values[lane] ?? 0.5;
      const pad = laneWidth * 0.1;
      const mx = x + pad + v * (laneWidth - pad * 2);
      const live = state.live(lane);
      ctx.fillStyle = live === 'daneben' || live === 'knapp' ? ALARM : INK;
      ctx.beginPath();
      ctx.arc(mx, plate.hit, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = live === 'daneben' || live === 'knapp' ? PAPER : deck ? this.color(deck, beat) : PAPER;
      ctx.beginPath();
      ctx.arc(mx, plate.hit, 6, 0, Math.PI * 2);
      ctx.fill();
    });

    this.drawPopups(laneWidth);
  }

  private taps(lane: ControlId, x: number, width: number, beat: number) {
    const { deck, control } = splitControl(lane);
    const { ctx } = this;
    const fill = deck ? this.color(deck, beat) : PAPER;
    const half = 0.42;
    for (const t of this.chart.taps) {
      const d = t.beat - beat;
      if (t.lane !== lane || d > AHEAD || d < -BEHIND) continue;
      const pad = width * 0.08;
      const box: [number, number][] = [[x + pad, d - half], [x + pad, d + half], [x + width - pad, d + half], [x + width - pad, d - half]];
      this.polygon(box, INK);
      const [, top] = this.p(x, d + half);
      const [, bottom] = this.p(x, d - half);
      const inset = 3;
      const [lx] = this.p(x + pad, d);
      const [rx] = this.p(x + width - pad, d);
      ctx.fillStyle = fill;
      ctx.fillRect(lx + inset, top + inset, rx - lx - inset * 2, bottom - top - inset * 2);
      const size = Math.min(20, (bottom - top) * 0.62, width * 0.24);
      if (size > 9) {
        ctx.fillStyle = INK;
        ctx.font = `${size}px Millimetre`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(CONTROLS[control].name, (lx + rx) / 2, (top + bottom) / 2 + 1);
      }
    }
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
    const points: [number, number][] = [];
    const stops = new Set<number>([from, to]);
    for (let b = Math.ceil(from * 2) / 2; b < to; b += 0.5) stops.add(b);
    for (const m of this.chart.moves) if (m.lane === lane) for (const b of [m.beat, m.beat + m.dur]) if (b > from && b < to) stops.add(b);
    for (const b of [...stops].sort((a, z) => a - z)) points.push([at(targetAt(this.chart, lane, b)), b - beat]);
    const fill = deck ? this.color(deck, beat) : '#b9b9b9';
    this.polygon([[at(base), from - beat], ...points, [at(base), to - beat]], fill);
    if (base) {
      const { ctx } = this;
      ctx.strokeStyle = '#8c8c8c';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(...this.p(at(0.5), from - beat));
      ctx.lineTo(...this.p(at(0.5), 0));
      ctx.lineTo(...this.p(at(0.5), to - beat));
      ctx.stroke();
    }
    const { ctx } = this;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    points.forEach(([px, d], i) => (i ? ctx.lineTo(...this.p(px, d)) : ctx.moveTo(...this.p(px, d))));
    ctx.stroke();
  }

  /** Senkrechte Wellenform am Rand, wächst von der Platte nach außen */
  private strip(deck: DeckId, x: number, side: -1 | 1, state: HighwayState) {
    const { ctx, plate } = this;
    const segment = segmentAt(this.chart, deck, state.beat);
    if (!segment) return;
    const wave = this.waves.get(segment.track.id);
    if (!wave) return;
    const real = state.trackBeats[deck];
    const planned = segment.trackBeat + state.beat - segment.beat;
    const now = real ?? planned;
    const { perBeat } = wave;
    const width = plate.strip - 6;
    const waiting = real === null;
    ctx.globalAlpha = waiting ? 0.28 : 1;
    const first = Math.floor((now - BEHIND) * perBeat);
    const last = Math.ceil((now + AHEAD) * perBeat);
    const every = this.view === 'gekippt' ? 2 : 1;
    for (const [band, color, scale] of [[wave.mid, 'rgba(0,0,0,.34)', 1], [wave.low, INK, 0.82], [wave.high, PAPER, 0.3]] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = first; i < last; i += every) {
        const d = i / perBeat - now;
        // Wartet das Deck noch, beginnt die Wellenform erst am Cue-Punkt
        if (i < 0 || i >= band.length || (waiting && i / perBeat < segment.trackBeat)) continue;
        const v = (band[i]! / 255) * width * scale;
        if (v < 0.6) continue;
        const [ax, ay] = this.p(x, d);
        const [bx, by] = this.p(x + side * v, d + (0.82 * every) / perBeat);
        const [, cy] = this.p(x, d + (0.82 * every) / perBeat);
        ctx.rect(Math.min(ax, bx), Math.min(by, cy), Math.abs(bx - ax), Math.max(1, ay - cy));
      }
      ctx.fill();
    }
    ctx.globalAlpha = waiting ? 0.45 : 1;
    this.sections(segment.track, now, x, side, waiting ? segment.trackBeat : -Infinity);
    ctx.globalAlpha = 1;
  }

  private sections(track: TrackInfo, now: number, x: number, side: -1 | 1, from: number) {
    const { ctx, plate } = this;
    if (plate.strip < 60) return;
    for (const s of track.sections) {
      const d = s.startBar * 4 - now;
      if (d < 0 || d > AHEAD || s.startBar * 4 < from) continue;
      this.line(x, x + side * plate.strip, d, 4, INK);
      const [px, py] = this.p(x + side * plate.strip, d);
      const name = SECTION_NAMES[s.kind];
      ctx.font = '19px Millimetre';
      ctx.textAlign = side < 0 ? 'left' : 'right';
      ctx.textBaseline = 'bottom';
      const wide = ctx.measureText(name).width;
      ctx.fillStyle = INK;
      ctx.fillRect(side < 0 ? px : px - wide - 14, py - 28, wide + 14, 28);
      ctx.fillStyle = track.color;
      ctx.fillText(name, side < 0 ? px + 7 : px - 7, py - 3);
    }
  }

  private drawPopups(laneWidth: number) {
    const { ctx, plate } = this;
    const now = performance.now();
    this.popups = this.popups.filter((p) => now - p.born < 950);
    for (const p of this.popups) {
      const i = this.chart.lanes.indexOf(p.lane);
      if (i < 0) continue;
      const t = (now - p.born) / 950;
      const enter = this.reduced ? 1 : 1 - (1 - Math.min(1, t * 6)) ** 3;
      const size = Math.min(19, laneWidth * 0.185);
      ctx.font = `${size}px Millimetre`;
      const wide = Math.max(ctx.measureText(p.text).width + 16, laneWidth * 0.6);
      const x = plate.left + (i + 0.5) * laneWidth;
      const height = size + 14;
      const y = plate.hit - 26;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x - wide / 2, y - height * enter, wide, height * enter); // maskierter Einschub von unten
      ctx.clip();
      ctx.fillStyle = p.bad ? ALARM : INK;
      ctx.fillRect(x - wide / 2, y - height, wide, height);
      ctx.fillStyle = PAPER;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.text, x, y - height / 2 + 1 + height * (1 - enter));
      ctx.restore();
    }
  }
}
