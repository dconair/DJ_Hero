import type { DeckId } from '../audio/engine';
import { faderGain, crossGain } from '../audio/engine';
import { sectionAt } from '../music/types';
import { laneLabel, segmentAt, targetAt, type Chart, type Clock, type Move, type Tap } from './chart';
import { CONTROLS, splitControl, type ControlId } from './controls';

export type Grade = 'perfekt' | 'gut' | 'knapp' | 'daneben';
export const GRADE_POINTS: Record<Grade, number> = { perfekt: 1, gut: 0.75, knapp: 0.45, daneben: 0 };

export type Difficulty = 'locker' | 'normal' | 'streng';
/** Faktor auf alle Toleranzen */
export const TOLERANCE: Record<Difficulty, number> = { locker: 1.6, normal: 1, streng: 0.65 };

/**
 * Zeitfenster in Millisekunden bei "normal".
 * 30 ms: Versatz zweier Kicks ist ab etwa 20 bis 30 ms hörbar. 150 ms entspricht rund einem Viertel eines Beats.
 */
const TAP_WINDOWS = { perfekt: 30, gut: 75, knapp: 150 };
/** Schnelle Griffe dauern selbst einen Beat, deshalb weitere Fenster */
const QUICK_WINDOWS = { perfekt: 110, gut: 240, knapp: 460 };
/** Abweichung vom Reglerweg, 1 = ganzer Regelweg */
const PATH_WINDOWS = { perfekt: 0.08, gut: 0.16, knapp: 0.3 };

const grade = (off: number, w: Record<'perfekt' | 'gut' | 'knapp', number>, k: number): Grade => {
  const a = Math.abs(off);
  return a <= w.perfekt * k ? 'perfekt' : a <= w.gut * k ? 'gut' : a <= w.knapp * k ? 'knapp' : 'daneben';
};

export interface TapResult { tap: Tap; grade: Grade; offsetMs: number | null }
export interface MoveResult { move: Move; score: number; offsetMs: number | null; grade: Grade; drift: number }
export interface Sample { beat: number; values: Partial<Record<ControlId, number>> }
export interface PhaseSample { beat: number; ms: number }

export interface JudgeEvent { lane: ControlId; grade: Grade; offsetMs: number | null; beat: number }

export interface Finding { beat: number; loss: number; title: string; tip: string; lane?: ControlId }
export interface Category { name: string; score: number }
export interface Report {
  score: number;
  stars: 0 | 1 | 2 | 3;
  categories: Category[];
  findings: Finding[];
  bestStreak: number;
  /** Takte, die beide Decks ohne hörbaren Versatz zusammen gelaufen sind */
  tightBars: number | null;
  taps: TapResult[];
  moves: MoveResult[];
  samples: Sample[];
}

/** Bewertet einen Durchlauf. Kennt weder Audio noch Oberfläche und ist damit voll testbar. */
export class Judge {
  readonly taps: TapResult[] = [];
  readonly moves: MoveResult[] = [];
  readonly samples: Sample[] = [];
  readonly phase: PhaseSample[] = [];
  private phraseSlips: { beat: number; beats: number; deck: DeckId }[] = [];
  private bassClash: number[] = [];
  private silence: number[] = [];
  private open: Tap[];
  private pendingMoves: Move[];
  private lastSample = -1;
  private crossed = new Map<number, number>();
  streak = 0;
  bestStreak = 0;
  private k: number;

  constructor(
    private chart: Chart,
    private clock: Clock,
    difficulty: Difficulty,
    private listen: (e: JudgeEvent) => void = () => {},
    /** Erst ab diesem Beat werten, für das Üben einer einzelnen Stelle */
    from = 0,
  ) {
    this.k = TOLERANCE[difficulty];
    this.open = chart.taps.filter((t) => t.beat >= from);
    this.pendingMoves = chart.moves.filter((m) => m.beat >= from - 0.01);
  }

  private ms(beat: number, target: number) {
    return (this.clock.toTime(beat) - this.clock.toTime(target)) * 1000;
  }

  private count(ok: boolean) {
    this.streak = ok ? this.streak + 1 : 0;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
  }

  /** Halber Abstand zum Nachbarn auf derselben Bahn, höchstens zwei Beats */
  private reach(tap: Tap) {
    const same = this.chart.taps.filter((t) => t.lane === tap.lane && t !== tap);
    return Math.min(2, ...same.map((t) => Math.abs(t.beat - tap.beat) / 2));
  }

  /** Taste gedrückt. Liefert das Ergebnis oder null, wenn gerade nichts dran war. */
  tap(lane: ControlId, beat: number): TapResult | null {
    let best: Tap | null = null;
    for (const t of this.open) {
      if (t.lane !== lane || Math.abs(t.beat - beat) > this.reach(t)) continue;
      if (!best || Math.abs(t.beat - beat) < Math.abs(best.beat - beat)) best = t;
    }
    if (!best) return null;
    this.open.splice(this.open.indexOf(best), 1);
    const offsetMs = this.ms(beat, best.beat);
    const result: TapResult = { tap: best, grade: grade(offsetMs, TAP_WINDOWS, this.k), offsetMs };
    this.taps.push(result);
    this.count(result.grade !== 'daneben');
    this.listen({ lane, grade: result.grade, offsetMs, beat: best.beat });
    return result;
  }

  /** Verpasste Tasten einsammeln. Gibt sie zurück, damit das Spiel aushelfen kann. */
  missed(beat: number): Tap[] {
    const late = this.open.filter((t) => beat > t.beat + this.reach(t));
    for (const tap of late) {
      this.open.splice(this.open.indexOf(tap), 1);
      this.taps.push({ tap, grade: 'daneben', offsetMs: null });
      this.count(false);
      this.listen({ lane: tap.lane, grade: 'daneben', offsetMs: null, beat: tap.beat });
    }
    return late;
  }

  /** Reglerstellung abtasten, viermal je Beat */
  sample(beat: number, values: Partial<Record<ControlId, number>>) {
    const slot = Math.floor(beat * 4);
    if (slot <= this.lastSample || beat < 0) return;
    const previous = this.samples[this.samples.length - 1];
    this.lastSample = slot;
    this.samples.push({ beat, values: { ...values } });

    for (const m of [...this.pendingMoves]) {
      const now = values[m.lane];
      if (now === undefined) continue;
      if (m.quick && beat >= m.beat - 2 && !this.crossed.has(m.id)) {
        // Zeitpunkt, an dem die Hälfte des Wegs überschritten wird
        const middle = (m.from + m.to) / 2;
        const before = previous?.values[m.lane] ?? now;
        const up = m.to > m.from;
        if (up ? now >= middle : now <= middle) {
          const span = now - before;
          const part = previous && Math.abs(span) > 1e-6 ? Math.max(0, Math.min(1, (middle - before) / span)) : 1;
          const at = previous && (up ? before < middle : before > middle) ? previous.beat + (beat - previous.beat) * part : beat;
          this.crossed.set(m.id, at);
        }
      }
      if (beat >= m.beat + m.dur + (m.quick ? 1.5 : 0.5)) {
        this.pendingMoves.splice(this.pendingMoves.indexOf(m), 1);
        this.finishMove(m, now);
      }
    }
  }

  private finishMove(m: Move, now: number) {
    let result: MoveResult;
    if (m.quick) {
      const at = this.crossed.get(m.id);
      const offsetMs = at === undefined ? null : this.ms(at, m.beat + m.dur / 2);
      let g: Grade = offsetMs === null ? 'daneben' : grade(offsetMs, QUICK_WINDOWS, this.k);
      const drift = now - m.to;
      if (g !== 'daneben' && Math.abs(drift) > 0.2) g = 'knapp'; // nicht bis zum Anschlag gezogen
      result = { move: m, score: GRADE_POINTS[g], offsetMs, grade: g, drift };
    } else {
      const inside = this.samples.filter((s) => s.beat >= m.beat && s.beat <= m.beat + m.dur + 0.5);
      let sum = 0;
      let drift = 0;
      for (const s of inside) {
        const v = s.values[m.lane] ?? m.from;
        // Ein halber Beat Vor- oder Nachlauf ist kein Fehler
        let best = Infinity;
        for (const shift of [-0.5, -0.25, 0, 0.25, 0.5]) {
          const d = v - targetAt(this.chart, m.lane, s.beat + shift);
          if (Math.abs(d) < Math.abs(best)) best = d;
        }
        sum += GRADE_POINTS[grade(best, PATH_WINDOWS, this.k)];
        drift += best;
      }
      const n = Math.max(1, inside.length);
      const score = sum / n;
      const g: Grade = score >= 0.85 ? 'perfekt' : score >= 0.6 ? 'gut' : score >= 0.35 ? 'knapp' : 'daneben';
      result = { move: m, score, offsetMs: null, grade: g, drift: drift / n };
    }
    this.moves.push(result);
    this.count(result.grade !== 'daneben');
    this.listen({ lane: m.lane, grade: result.grade, offsetMs: result.offsetMs, beat: m.beat + m.dur });
  }

  /** Aktuelle Güte einer Reglerstellung für die Live-Anzeige, auch zwischen den Bewegungen */
  liveGrade(lane: ControlId, beat: number, value: number): Grade | null {
    const off = value - targetAt(this.chart, lane, beat);
    const moves = this.chart.moves.filter((m) => m.lane === lane);
    if (moves.some((m) => !m.quick && beat >= m.beat && beat <= m.beat + m.dur)) return grade(off, PATH_WINDOWS, this.k);
    // Rund um einen schnellen Griff darf der Regler unterwegs sein
    if (moves.some((m) => m.quick && Math.abs(beat - m.beat - m.dur / 2) < 1.5)) return null;
    return Math.abs(off) > 0.2 * this.k ? 'daneben' : null;
  }

  /**
   * Lage der Decks zueinander.
   * `trackBeats` sind die tatsächlichen Track-Beats, null heißt: Deck steht.
   */
  decks(beat: number, trackBeats: Record<DeckId, number | null>, values: Partial<Record<ControlId, number>>, looping: Record<DeckId, boolean>) {
    this.deckCalls++;
    const loud = (deck: DeckId) => {
      if (trackBeats[deck] === null) return 0;
      return faderGain(values[`${deck}.fader`] ?? 1) * crossGain(values.crossfader ?? 0.5, deck);
    };
    const [a, b] = [loud(1), loud(2)];
    const [t1, t2] = [trackBeats[1], trackBeats[2]];
    if (t1 !== null && t2 !== null) {
      let diff = (((t1 - t2) % 1) + 1) % 1;
      if (diff > 0.5) diff -= 1;
      this.phase.push({ beat, ms: (diff * 60_000) / this.clock.bpmAt(beat) });
    }
    // Phrase: weicht die Position des neuen Tracks um ganze Beats vom Plan ab?
    for (const deck of [1, 2] as const) {
      const seg = segmentAt(this.chart, deck, beat);
      const t = trackBeats[deck];
      if (!seg?.byPlayer || t === null || looping[deck] || beat < seg.beat + 2 || beat > seg.until) continue;
      const slip = Math.round(t - (seg.trackBeat + (beat - seg.beat)));
      const known = this.phraseSlips.findLast((s) => s.deck === deck && s.beat >= seg.beat);
      if (slip !== 0 && !known) this.phraseSlips.push({ beat: seg.beat, beats: slip, deck });
    }
    const bass = (deck: DeckId, level: number) => {
      const t = trackBeats[deck];
      const seg = segmentAt(this.chart, deck, beat);
      if (t === null || !seg) return 0;
      const part = sectionAt(seg.track, Math.floor(t / 4));
      if (!part || !(part.drums || part.bass)) return 0;
      const filter = values[`${deck}.filter`] ?? 0.5;
      return level * Math.min(1, (values[`${deck}.low`] ?? 0.5) * 2) * (filter > 0.62 ? 0.2 : 1);
    };
    if (bass(1, a) > 0.45 && bass(2, b) > 0.45 && !this.plannedClash(beat)) this.bassClash.push(beat);
    if (a < 0.05 && b < 0.05 && beat > 1 && !this.plannedSilence(beat)) this.silence.push(beat);
  }

  /** Beim Fader-Blend überlappen sich reine Drum-Teile absichtlich */
  private planned(beat: number) {
    const v = (lane: ControlId) => targetAt(this.chart, lane, beat);
    const level = (deck: DeckId) => {
      const seg = this.chart.segments.findLast((s) => s.deck === deck && beat >= s.beat && beat < s.until);
      return seg ? faderGain(v(`${deck}.fader`)) * crossGain(v('crossfader'), deck) : 0;
    };
    return { v, a: level(1), b: level(2) };
  }
  private plannedClash(beat: number) {
    const { v, a, b } = this.planned(beat);
    return a * v('1.low') * 2 > 0.3 && b * v('2.low') * 2 > 0.3;
  }
  private plannedSilence(beat: number) {
    const { a, b } = this.planned(beat);
    return a < 0.1 && b < 0.1;
  }

  /** Zwischenstand in Prozent */
  get running() {
    const all = [...this.taps.map((t) => GRADE_POINTS[t.grade]), ...this.moves.map((m) => m.score)];
    return all.length ? all.reduce((x, y) => x + y, 0) / all.length : 1;
  }

  report(): Report {
    const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
    const categories: { name: string; score: number; weight: number }[] = [];
    const timing = [...this.taps.map((t) => GRADE_POINTS[t.grade]), ...this.moves.filter((m) => m.move.quick).map((m) => m.score)];
    if (timing.length) categories.push({ name: 'Timing', score: mean(timing), weight: 0.4 });
    const slow = this.moves.filter((m) => !m.move.quick);
    if (slow.length) {
      const total = slow.reduce((s, m) => s + m.move.dur, 0);
      categories.push({ name: 'Regler', score: slow.reduce((s, m) => s + m.score * m.move.dur, 0) / total, weight: 0.3 });
    }

    // In Phase: Anteil der Zeit ohne hörbaren Versatz
    const limit = 28 * this.k;
    let tightBars: number | null = null;
    if (this.phase.length > 8) {
      const quality = this.phase.map((p) => (Math.abs(p.ms) <= limit ? 1 : Math.max(0, 1 - (Math.abs(p.ms) - limit) / 90)));
      let slipLoss = 0;
      for (const s of this.phraseSlips) slipLoss += Math.min(0.5, 0.15 + Math.abs(s.beats) * 0.08);
      categories.push({ name: 'Phase', score: Math.max(0, mean(quality) - slipLoss), weight: 0.2 });
      let run = 0;
      let best = 0;
      for (let i = 1; i < this.phase.length; i++) {
        const step = this.phase[i]!.beat - this.phase[i - 1]!.beat;
        run = Math.abs(this.phase[i]!.ms) <= limit && step < 2 ? run + step : 0;
        best = Math.max(best, run);
      }
      tightBars = Math.floor(best / 4 + 0.1);
    }
    const beatsOf = (list: number[]) => list.length / Math.max(1, this.density());
    const clash = beatsOf(this.bassClash);
    const gap = beatsOf(this.silence);
    categories.push({ name: 'Klang', score: Math.max(0, 1 - clash / 16 - gap / 8), weight: 0.1 });

    const weight = categories.reduce((s, c) => s + c.weight, 0);
    const score = Math.round((100 * categories.reduce((s, c) => s + c.score * c.weight, 0)) / weight);
    return {
      score,
      stars: score >= 90 ? 3 : score >= 75 ? 2 : score >= 55 ? 1 : 0,
      categories: categories.map(({ name, score: s }) => ({ name, score: Math.round(s * 100) })),
      findings: this.findings(clash, gap),
      bestStreak: this.bestStreak,
      tightBars,
      taps: this.taps, moves: this.moves, samples: this.samples,
    };
  }

  /** Wie oft decks() je Beat aufgerufen wurde */
  private density() {
    const first = this.samples[0]?.beat ?? 0;
    const last = this.samples[this.samples.length - 1]?.beat ?? 1;
    return this.deckCalls ? this.deckCalls / Math.max(1, last - first) : 4;
  }
  private deckCalls = 0;

  private findings(clash: number, gap: number): Finding[] {
    const list: Finding[] = [];
    const amount = (ms: number) => {
      const beats = Math.abs(ms) / (60_000 / this.clock.bpmAt(0));
      return beats >= 0.45 ? `${beats.toLocaleString('de-DE', { maximumFractionDigits: 1 })} Beats` : `${Math.round(Math.abs(ms))} ms`;
    };
    for (const t of this.taps) {
      const loss = 1 - GRADE_POINTS[t.grade];
      if (loss < 0.3) continue;
      const { deck, control } = splitControl(t.tap.lane);
      const name = deck ? `${CONTROLS[control].name} auf Deck ${deck}` : CONTROLS[control].name;
      if (t.offsetMs === null) {
        list.push({ beat: t.tap.beat, loss: 1, lane: t.tap.lane, title: `${name} verpasst`, tip: control === 'play' ? 'Zähl die Punktreihe mit: Nach 32 Punkten kommt die Eins.' : `Leg den Finger schon einen Takt vorher auf ${CONTROLS[control].device}.` });
      } else {
        const late = t.offsetMs > 0;
        list.push({
          beat: t.tap.beat, loss: loss * 0.8, lane: t.tap.lane, title: `${name} ${amount(t.offsetMs)} zu ${late ? 'spät' : 'früh'}`,
          tip: late ? 'Drück im Fluss mit der Kick, nicht als Reaktion auf sie.' : 'Warte die vierte Kick ganz ab. Die Eins ist der Schlag danach.',
        });
      }
    }
    for (const m of this.moves) {
      const loss = 1 - m.score;
      if (loss < 0.3) continue;
      const name = laneLabel(m.move.lane);
      if (m.move.quick) {
        const isBass = splitControl(m.move.lane).control === 'low';
        if (m.offsetMs === null) list.push({ beat: m.move.beat, loss: 1, lane: m.move.lane, title: `${name} nicht bewegt`, tip: isBass ? 'Beide Hände an die LOW-Regler, dann gleichzeitig gegeneinander drehen.' : 'Ein Griff bis zum Anschlag, genau auf der Eins.' });
        else if (Math.abs(m.drift) > 0.2) list.push({ beat: m.move.beat, loss, lane: m.move.lane, title: `${name} nicht bis zum Ziel gezogen`, tip: 'Zieh den Regler in einem Zug ganz durch.' });
        else list.push({ beat: m.move.beat, loss, lane: m.move.lane, title: `${name} ${amount(m.offsetMs)} zu ${m.offsetMs > 0 ? 'spät' : 'früh'}`, tip: isBass ? 'Der Tausch gehört auf die Eins der neuen Phrase.' : 'Der Griff gehört genau auf die Eins.' });
      } else {
        const rising = m.move.to > m.move.from;
        const fast = rising ? m.drift > 0 : m.drift < 0;
        list.push({
          beat: m.move.beat, loss: loss * 0.9, lane: m.move.lane, title: `${name} zu ${fast ? 'schnell' : 'langsam'} bewegt`,
          tip: `Der Weg dauert ${Math.round(m.move.dur / 4)} Takte. Nach der Hälfte sollte der Regler halb stehen.`,
        });
      }
    }
    for (const s of this.phraseSlips) {
      const n = Math.abs(s.beats);
      const size = n % 4 === 0 ? `${n / 4} ${n === 4 ? 'Takt' : 'Takte'}` : `${n} ${n === 1 ? 'Beat' : 'Beats'}`;
      list.push({ beat: s.beat, loss: 0.9, lane: `${s.deck}.play`, title: `Phrase um ${size} verschoben`, tip: 'Beide Tracks laufen, aber ihre Blöcke wechseln nicht gleichzeitig. Starte auf der Eins nach 32 Punkten.' });
    }
    const limit = 28 * this.k;
    const off = this.phase.filter((p) => Math.abs(p.ms) > limit);
    if (off.length > this.phase.length * 0.2 && off.length > 8) {
      const first = off[0]!;
      const tail = this.phase.slice(-12);
      const head = this.phase.slice(0, 12);
      const drift = Math.abs(tail.reduce((a, p) => a + p.ms, 0) / tail.length - head.reduce((a, p) => a + p.ms, 0) / head.length);
      list.push({
        beat: first.beat, loss: Math.min(1, off.length / this.phase.length), title: 'Die Kicks laufen auseinander',
        tip: drift > 40 ? 'Der Abstand wächst: Das Tempo stimmt nicht. Erst den Tempofader korrigieren.' : 'Der Abstand bleibt gleich: Das Tempo passt. Mit dem Jogwheel kurz anschieben.',
      });
    }
    // Hing der Fader, sind zwei Bässe nur die Folge davon und kein eigener Fehler
    const stuck = this.moves.some((m) => m.move.quick && m.offsetMs === null && /fader$/.test(m.move.lane));
    if (clash >= 3 && !stuck) {
      const eq = this.chart.lanes.some((l) => l.endsWith('.low'));
      list.push({
        beat: this.bassClash[0]!, loss: Math.min(1, clash / 12), title: `${Math.round(clash)} Beats lang zwei Bässe`,
        tip: eq ? 'Immer nur ein LOW-Regler darf offen sein. Dreh den alten zu, bevor der neue aufgeht.' : 'Der alte Track war noch laut, als der neue schon voll lief. Zieh ihn früher raus.',
      });
    }
    if (gap >= 1) list.push({ beat: this.silence[0]!, loss: Math.min(1, gap / 4), title: `${Math.round(gap)} Beats Stille`, tip: 'Der neue Fader muss offen sein, bevor der alte zu ist.' });
    return list.sort((a, b) => b.loss - a.loss);
  }
}
