import type { DeckId } from '../audio/engine';
import { totalBars, type TrackInfo } from '../music/types';
import { CONTROLS, isTap, laneOrder, NEUTRAL, splitControl, type ControlId, type DeckControl, type Role } from './controls';
import type { InAnchor, OutAnchor, Recipe, Step } from './recipes';

/** Taste, die zu einem Zeitpunkt gedrückt werden soll. Zeiten in Beats ab Chart-Beginn. */
export interface Tap {
  id: number;
  lane: ControlId;
  beat: number;
  transition: number;
}

/** Reglerweg. `quick` sind schnelle Griffe, bei denen der Zeitpunkt zählt. */
export interface Move {
  id: number;
  lane: ControlId;
  beat: number;
  dur: number;
  from: number;
  to: number;
  quick: boolean;
  transition: number;
}

/** Was auf einem Deck läuft: ab `beat` steht der Track auf Track-Beat `trackBeat` */
export interface Segment {
  deck: DeckId;
  track: TrackInfo;
  beat: number;
  until: number;
  trackBeat: number;
  /** true: der Spieler muss das Deck selbst starten */
  byPlayer: boolean;
}

export interface Cue { beat: number; text: string }
export interface ChartTransition { recipe: Recipe; out: DeckId; in: DeckId; beat: number; from: number; to: number; outTrack: TrackInfo; inTrack: TrackInfo }

export interface Chart {
  beats: number;
  lanes: ControlId[];
  taps: Tap[];
  moves: Move[];
  cues: Cue[];
  segments: Segment[];
  transitions: ChartTransition[];
  /** Reglerstellung bei Chart-Beginn für alle Regler am Mixer */
  start: Partial<Record<ControlId, number>>;
  tempo: { beat: number; bpm: number }[];
  manual: boolean;
}

/** Tempofader-Bereich wie ab Werk am FLX4 mit rekordbox */
export const TEMPO_RANGE = 0.06;
export const tempoToRate = (value: number) => 1 + (value - 0.5) * 2 * TEMPO_RANGE;
export const rateToTempo = (rate: number) => 0.5 + (rate - 1) / (2 * TEMPO_RANGE);

export const PHRASE = 32;
const LEAD = 16;

const lastOf = (track: TrackInfo, test: (s: TrackInfo['sections'][number]) => boolean) => [...track.sections].reverse().find(test);

/** Takt im alten Track, auf dem die Übergabe sitzt */
export function outBar(track: TrackInfo, anchor: OutAnchor, bars: number) {
  const outro = lastOf(track, (s) => s.kind === 'outro')?.startBar ?? Math.max(0, Math.floor((totalBars(track) - 16) / 8) * 8);
  const lastDrop = lastOf(track, (s) => s.kind === 'drop')?.startBar ?? Math.max(8, outro - 16);
  const groove = track.sections.find((s) => s.bass)?.startBar ?? 8;
  const base = { outro, lastDrop, groove: Math.max(8, groove) }[anchor];
  return Math.max(4, base + bars);
}

/** Takt im neuen Track, der auf der Übergabe liegen soll */
export function inBar(track: TrackInfo, anchor: InAnchor, bars: number) {
  const firstBass = track.sections.find((s) => s.bass)?.startBar ?? 0;
  const drop = track.sections.find((s) => s.kind === 'drop')?.startBar ?? firstBass;
  return Math.max(0, { start: 0, firstBass, drop }[anchor] + bars);
}

const roleLane = (role: Role, out: DeckId, control: DeckControl): ControlId => `${role === 'out' ? out : ((3 - out) as DeckId)}.${control}`;

export interface PlannedTransition { recipe: Recipe; out: TrackInfo; in: TrackInfo }

/**
 * Baut aus einer Kette von Übergängen einen spielbaren Ablauf.
 * Die Decks wechseln sich ab: Der neue Track ist beim nächsten Übergang der alte.
 */
export function buildChart(plan: PlannedTransition[]): Chart {
  const chart: Chart = { beats: 0, lanes: [], taps: [], moves: [], cues: [], segments: [], transitions: [], start: {}, tempo: [], manual: plan.some((p) => p.recipe.manual) };
  const lanes = new Set<ControlId>();
  const value = new Map<ControlId, number>();
  let id = 0;
  let cursor = 0; // Beat, ab dem der laufende Track neu positioniert werden darf
  let outDeck: DeckId = 1;

  for (const deck of [1, 2] as const) for (const [control, v] of Object.entries(NEUTRAL)) if (control !== 'crossfader') value.set(`${deck}.${control as DeckControl}`, v!);
  value.set('crossfader', 0.5);

  plan.forEach((p, index) => {
    const { recipe } = p;
    const inDeck = (3 - outDeck) as DeckId;
    const first = Math.min(0, ...recipe.steps.map((s) => s.at));
    const tOut = outBar(p.out, recipe.outAt.anchor, recipe.outAt.bars) * 4;
    const tIn = inBar(p.in, recipe.inAt.anchor, recipe.inAt.bars) * 4;
    // Vorlauf auf ganze Phrasen, damit der Sprung im laufenden Track nicht auffällt
    const wanted = LEAD - first;
    const lead = Math.min(tOut, index === 0 ? Math.ceil(wanted / 4) * 4 : Math.ceil(wanted / PHRASE) * PHRASE);
    const beat = cursor + lead;
    const from = cursor;
    const end = beat + recipe.end;

    if (index === 0) chart.tempo.push({ beat: 0, bpm: p.out.bpm });
    else {
      chart.tempo.push({ beat: cursor, bpm: p.out.bpm });
      const running = chart.segments.findLast((s) => s.deck === outDeck);
      if (running) running.until = cursor;
    }
    chart.segments.push({ deck: outDeck, track: p.out, beat: cursor, until: end, trackBeat: tOut - lead, byPlayer: false });

    // Reglerstellung zu Beginn dieses Übergangs
    const setStart = (lane: ControlId, v: number) => {
      const before = value.get(lane);
      if (index === 0) chart.start[lane] = v;
      else if (before !== undefined && Math.abs(before - v) > 0.01) {
        // Zwischen zwei Übergängen stellt der Spieler die Regler in Ruhe zurück
        chart.moves.push({ id: id++, lane, beat: cursor - 6, dur: 4, from: before, to: v, quick: false, transition: index });
        lanes.add(lane);
      }
      value.set(lane, v);
    };
    for (const [role, deck] of [['out', outDeck], ['in', inDeck]] as const) {
      for (const control of ['fader', 'filter', 'low', 'mid', 'high', 'tempo'] as const) {
        const neutral = control === 'fader' ? (role === 'out' ? 1 : 0) : 0.5;
        setStart(`${deck}.${control}`, recipe.start[role][control] ?? neutral);
      }
    }
    const usesCross = recipe.steps.some((s) => s.do === 'cross');
    setStart('crossfader', usesCross ? (outDeck === 1 ? 0 : 1) : 0.5);

    const playSteps = recipe.steps.filter((s): s is Extract<Step, { do: 'tap' }> => s.do === 'tap' && s.role === 'in' && (s.control === 'play' || s.control === 'pad4'));
    playSteps.forEach((s, i) => {
      const next = playSteps[i + 1];
      // Drill "Auf die Eins": gleicher Startpunkt bei jeder Wiederholung
      const trackBeat = playSteps.length > 1 ? tIn : tIn + s.at;
      chart.segments.push({ deck: inDeck, track: p.in, beat: beat + s.at, until: next ? beat + next.at - 8 : end, trackBeat, byPlayer: true });
    });

    for (const s of recipe.steps) {
      const at = beat + s.at;
      if (s.say) chart.cues.push({ beat: at, text: s.say });
      if (s.do === 'tap') {
        const lane = roleLane(s.role, outDeck, s.control);
        lanes.add(lane);
        chart.taps.push({ id: id++, lane, beat: at, transition: index });
        continue;
      }
      const lane: ControlId = s.do === 'cross' ? 'crossfader' : roleLane(s.role, outDeck, s.control);
      const dur = s.do === 'cross' ? 1 : s.dur;
      const side = s.do === 'cross' ? (s.role === 'out' ? outDeck : inDeck) : 0;
      let to: number;
      if (s.do === 'cross') to = side === 1 ? 0 : 1;
      else if (s.to === 'match') to = rateToTempo(p.out.bpm / p.in.bpm);
      else to = s.to;
      const start = value.get(lane) ?? 0.5;
      lanes.add(lane);
      chart.moves.push({ id: id++, lane, beat: at, dur, from: start, to, quick: dur <= 2, transition: index });
      value.set(lane, to);
    }

    chart.transitions.push({ recipe, out: outDeck, in: inDeck, beat, from, to: end, outTrack: p.out, inTrack: p.in });
    // Ende auf eine Phrase der Übergabe runden, dort springt der neue Track zum nächsten Übergang
    cursor = beat + Math.ceil((recipe.end + 8) / PHRASE) * PHRASE;
    const last = chart.segments[chart.segments.length - 1]!;
    last.until = index === plan.length - 1 ? end : cursor;
    chart.beats = end;
    outDeck = inDeck;
  });

  chart.lanes = [...lanes].sort((a, b) => laneOrder(a) - laneOrder(b));
  chart.taps.sort((a, b) => a.beat - b.beat);
  chart.moves.sort((a, b) => a.beat - b.beat);
  chart.cues.sort((a, b) => a.beat - b.beat);
  return chart;
}

/** Sollwert eines Reglers zu einem Beat */
export function targetAt(chart: Chart, lane: ControlId, beat: number) {
  let v = chart.start[lane] ?? 0.5;
  for (const m of chart.moves) {
    if (m.lane !== lane) continue;
    if (beat < m.beat) break;
    v = beat >= m.beat + m.dur ? m.to : m.from + ((m.to - m.from) * (beat - m.beat)) / m.dur;
  }
  return v;
}

/** Tempo-Verlauf: Umrechnung zwischen Beats und Sekunden ab Chart-Beginn */
export function makeClock(chart: Chart, speed = 1) {
  const points = chart.tempo.map((t) => ({ beat: t.beat, bpm: t.bpm * speed, time: 0 }));
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    points[i]!.time = a.time + ((points[i]!.beat - a.beat) * 60) / a.bpm;
  }
  return {
    bpmAt: (beat: number) => (points.findLast((p) => beat >= p.beat) ?? points[0]!).bpm,
    toTime(beat: number) {
      const p = points.findLast((q) => beat >= q.beat) ?? points[0]!;
      return p.time + ((beat - p.beat) * 60) / p.bpm;
    },
    toBeat(time: number) {
      const p = points.findLast((q) => time >= q.time) ?? points[0]!;
      return p.beat + ((time - p.time) * p.bpm) / 60;
    },
  };
}
export type Clock = ReturnType<typeof makeClock>;

/** Welcher Track liegt zu diesem Beat laut Plan auf dem Deck? */
export const segmentAt = (chart: Chart, deck: DeckId, beat: number) =>
  chart.segments.findLast((s) => s.deck === deck && beat >= s.beat) ?? chart.segments.find((s) => s.deck === deck);

export const laneLabel = (id: ControlId) => {
  const { deck, control } = splitControl(id);
  // Pads tragen schon eine Nummer, eine zweite würde nur verwirren
  return deck && !control.startsWith('pad') ? `${CONTROLS[control].name} ${deck}` : CONTROLS[control].name;
};

export const isTapLane = (id: ControlId) => isTap(splitControl(id).control);
