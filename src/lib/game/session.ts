import type { ChannelParam, DeckId, Engine } from '../audio/engine';
import { beatToSeconds, secondsToBeat, type TrackAudio } from '../music/types';
import { Bot } from './bot';
import { makeClock, segmentAt, targetAt, tempoToRate, type Chart, type Clock, type Segment } from './chart';
import { isTap, splitControl, type ControlId, type DeckControl } from './controls';
import { Judge, type Difficulty, type JudgeEvent, type Report } from './judge';

export interface SessionOptions {
  difficulty: Difficulty;
  /** Übetempo, 1 = Original */
  speed: number;
  /** Die App spielt selbst */
  demo: boolean;
  /** Einstieg mitten im Chart, für "Ab hier üben" */
  from?: number;
  onJudge?: (e: JudgeEvent) => void;
  onEnd?: (report: Report) => void;
}

interface DeckRun { segment: Segment | null; slip: number; loop: { start: number; beats: number } | null }

const LOOKAHEAD = 0.12;

/** Verbindet Chart, Audio, Eingaben und Bewertung zu einem Durchlauf */
export class Session {
  readonly clock: Clock;
  readonly judge: Judge;
  readonly values: Partial<Record<ControlId, number>> = {};
  /** Hilft die App beim Starten auf den Beat? Bei "streng" und Beatmatching nicht. */
  readonly quantize: boolean;
  private bot: Bot | null;
  private startTime = 0;
  private pending: { beat: number; run: (time: number) => void }[] = [];
  private decks: Record<DeckId, DeckRun> = { 1: { segment: null, slip: 0, loop: null }, 2: { segment: null, slip: 0, loop: null } };
  private from: number;
  private over = false;
  private padStop = 0;
  paused = false;

  constructor(
    private engine: Engine,
    readonly chart: Chart,
    private audio: Map<string, TrackAudio>,
    readonly options: SessionOptions,
  ) {
    this.clock = makeClock(chart, options.speed);
    this.from = options.from ?? 0;
    this.quantize = options.demo || (!chart.manual && options.difficulty !== 'streng');
    this.judge = new Judge(chart, this.clock, options.difficulty, options.onJudge, this.from);
    this.bot = options.demo ? new Bot(chart) : null;
    this.bot?.until(this.from - 0.01);
  }

  async start() {
    const { engine, chart, from } = this;
    await engine.resume();
    for (const deck of [1, 2] as const) {
      engine.clear(deck);
      engine.pause(deck);
      engine.nudge(deck, 0);
      engine.scratch(deck, false);
      engine.echo(deck, false, 0.5);
    }
    const lanes = new Set([...(Object.keys(chart.start) as ControlId[]), ...chart.lanes]);
    for (const lane of lanes) if (!isTap(splitControl(lane).control)) this.apply(lane, targetAt(chart, lane, from));
    this.startTime = engine.ctx.currentTime + 0.35 - this.clock.toTime(from);

    for (const deck of [1, 2] as const) {
      const list = chart.segments.filter((s) => s.deck === deck);
      list.forEach((segment, i) => {
        const previous = list[i - 1];
        if (segment.until <= from) return;
        const running = !segment.byPlayer || segment.beat < from; // beim Einstieg mittendrin läuft das Deck schon
        const begin = Math.max(segment.beat, from);
        if (!segment.byPlayer && previous && previous.track.id === segment.track.id && begin > from) {
          // Nahtloser Sprung innerhalb desselben Tracks
          this.at(begin, (time) => {
            this.follow(deck, segment);
            engine.seek(deck, this.cue(segment, begin), time);
            engine.tempo(deck, this.rate(segment, begin), time);
          });
          return;
        }
        // Das Deck wird frei, sobald der vorige Übergang vorbei ist
        this.at(previous ? Math.max(from, previous.until) : from, (time) => {
          const same = this.decks[deck].segment?.track.id === segment.track.id;
          this.decks[deck] = { segment: null, slip: 0, loop: null };
          engine.loop(deck, null, time);
          if (same) engine.pause(deck, this.cue(segment, begin), time);
          else engine.load(deck, this.audio.get(segment.track.id)!, this.cue(segment, begin), time);
          engine.echo(deck, false, 0.5);
          engine.tempo(deck, this.rate(segment, begin), time);
        });
        if (running) {
          this.at(begin, (time) => {
            this.follow(deck, segment);
            engine.play(deck, this.cue(segment, begin), time);
          });
        }
      });
    }
    this.pending.sort((a, b) => a.beat - b.beat);
  }

  private at(beat: number, run: (time: number) => void) {
    this.pending.push({ beat, run });
  }
  private follow(deck: DeckId, segment: Segment) {
    this.decks[deck] = { segment, slip: 0, loop: null };
  }
  private cue(segment: Segment, beat: number) {
    return beatToSeconds(segment.track, segment.trackBeat + beat - segment.beat);
  }
  private rate(segment: Segment, beat: number) {
    if (this.chart.manual && segment.byPlayer && !this.options.demo) return tempoToRate(this.values[`${segment.deck}.tempo`] ?? 0.5) * this.options.speed;
    return this.clock.bpmAt(beat) / segment.track.bpm;
  }

  /** Chart-Beat, den man gerade hört */
  beat(performanceTime?: number) {
    return this.clock.toBeat(this.engine.heardAt(performanceTime) - this.startTime);
  }
  private audioBeat(time = this.engine.ctx.currentTime) {
    return this.clock.toBeat(time - this.startTime);
  }
  private timeOf(beat: number) {
    return this.startTime + this.clock.toTime(beat);
  }

  /** Track-Beat, der auf dem Deck gerade zu hören ist. Steht das Deck, kommt null. */
  trackBeat(deck: DeckId): number | null {
    const segment = this.decks[deck].segment;
    if (!segment || !this.engine.state(deck).playing) return null;
    return secondsToBeat(segment.track, this.engine.position(deck, this.engine.heardAt()));
  }

  /** Versatz des zweiten Decks zum ersten in Beats, -0.5 bis 0.5 */
  get phaseOffset(): number | null {
    const [a, b] = [this.trackBeat(1), this.trackBeat(2)];
    if (a === null || b === null) return null;
    const d = (((b - a) % 1) + 1) % 1;
    return d > 0.5 ? d - 1 : d;
  }

  /** Muss in jedem Bild aufgerufen werden */
  tick() {
    if (this.over || this.paused) return;
    const soon = this.audioBeat(this.engine.ctx.currentTime + LOOKAHEAD);
    while (this.pending.length && this.pending[0]!.beat <= soon) {
      const job = this.pending.shift()!;
      job.run(Math.max(this.engine.ctx.currentTime, this.timeOf(job.beat)));
    }
    const beat = this.beat();
    if (this.bot) {
      const { taps } = this.bot.until(soon);
      for (const t of taps) this.fire(t.lane, t.beat);
      for (const lane of Object.keys(this.values) as ControlId[]) this.apply(lane, targetAt(this.chart, lane, beat));
    }
    if (beat >= this.from) {
      this.judge.sample(beat, this.values);
      for (const tap of this.judge.missed(beat)) this.rescue(tap.lane, tap.beat);
      this.judge.decks(beat, { 1: this.trackBeat(1), 2: this.trackBeat(2) }, this.values, { 1: !!this.decks[1].loop, 2: !!this.decks[2].loop });
    }
    if (beat > this.chart.beats + 1) this.finish();
  }

  private finish() {
    this.over = true;
    const report = this.judge.report();
    this.stop();
    this.options.onEnd?.(report);
  }

  /** Taste gedrückt, egal ob Controller, Tastatur oder Bildschirm */
  press(lane: ControlId, performanceTime?: number) {
    if (this.over || this.paused || this.options.demo) return;
    this.fire(lane, this.beat(performanceTime));
  }

  private fire(lane: ControlId, beat: number) {
    const result = this.judge.tap(lane, beat);
    const { deck, control } = splitControl(lane);
    if (!deck) return;
    // Außerhalb der Noten passiert bei Play nichts, damit ein Fehlgriff den Mix nicht abwürgt
    if (!result && control === 'play') return;
    this.act(deck, control as DeckControl, beat, result?.tap.beat ?? beat);
  }

  /** Verpasst: Die App springt ein, damit der Übergang weiterläuft */
  private rescue(lane: ControlId, beat: number) {
    const { deck, control } = splitControl(lane);
    if (!deck || control === 'pad1' || control === 'pad2' || control === 'jog') return;
    this.act(deck, control as DeckControl, beat, beat);
  }

  private act(deck: DeckId, control: DeckControl, beat: number, planned: number) {
    const { engine } = this;
    const now = engine.ctx.currentTime;
    if (control === 'play' || control === 'pad4') {
      const segment = this.chart.segments.find((s) => s.deck === deck && s.byPlayer && Math.abs(s.beat - planned) < 0.01) ?? segmentAt(this.chart, deck, beat);
      if (!segment) return;
      this.follow(deck, segment);
      engine.loop(deck, null);
      engine.tempo(deck, this.rate(segment, beat));
      // Mit Quantize rastet der Start auf den nächsten Beat, ganze Beats Versatz bleiben hörbar
      const startBeat = this.quantize ? segment.beat + Math.round(beat - segment.beat) : beat;
      const startTime = this.timeOf(startBeat);
      const cue = beatToSeconds(segment.track, segment.trackBeat);
      if (startTime >= now) engine.play(deck, cue, startTime);
      else engine.play(deck, cue + (now - startTime) * this.rate(segment, beat));
      return;
    }
    const run = this.decks[deck];
    if (control === 'loop' && run.segment) {
      if (run.loop) {
        run.loop = null;
        engine.loop(deck, null);
        return;
      }
      const start = Math.round(secondsToBeat(run.segment.track, engine.position(deck, engine.heardAt())));
      run.loop = { start, beats: 4 };
      this.sendLoop(deck);
    } else if (control === 'halve' && run.loop) {
      run.loop.beats = Math.max(0.25, run.loop.beats / 2);
      this.sendLoop(deck);
    } else if (control === 'echo') {
      engine.echo(deck, true, 60 / this.clock.bpmAt(beat));
    } else if (control === 'jog') {
      engine.spin(deck, 1.05, Math.max(now, this.timeOf(planned)));
    } else if (control === 'pad1' || control === 'pad2') {
      const segment = this.chart.segments.find((s) => s.deck === deck && s.byPlayer);
      if (!segment) return;
      // Pad 1 liegt auf einer Kick, Pad 2 auf der Clap einen Beat später
      const drums = segment.track.sections.find((s) => s.drums);
      const bar = drums ? drums.startBar + Math.floor(drums.bars / 2) : 0;
      const at = this.quantize ? Math.max(now, this.timeOf(planned)) : now;
      engine.tempo(deck, this.rate(segment, beat));
      engine.play(deck, beatToSeconds(segment.track, bar * 4 + (control === 'pad2' ? 1 : 0)), at);
      const stop = at + (60 / this.clock.bpmAt(beat)) * 0.8;
      const token = ++this.padStop;
      setTimeout(() => {
        if (token === this.padStop && !this.over) engine.pause(deck);
      }, Math.max(0, (stop - now) * 1000));
    }
    if (control !== 'pad1' && control !== 'pad2') this.padStop++;
  }

  private sendLoop(deck: DeckId) {
    const { segment, loop } = this.decks[deck];
    if (!segment || !loop) return;
    this.engine.loop(deck, { start: beatToSeconds(segment.track, loop.start), end: beatToSeconds(segment.track, loop.start + loop.beats) });
  }

  /** Regler bewegt */
  move(lane: ControlId, value: number) {
    if (this.options.demo || this.over) return;
    this.apply(lane, Math.max(0, Math.min(1, value)));
  }

  private apply(lane: ControlId, value: number) {
    if (this.values[lane] === value) return;
    this.values[lane] = value;
    const { deck, control } = splitControl(lane);
    if (!deck) return this.engine.crossfader(value);
    if (control === 'tempo') {
      const segment = this.decks[deck].segment ?? this.chart.segments.find((s) => s.deck === deck && s.byPlayer);
      if (this.chart.manual && segment?.byPlayer) this.engine.tempo(deck, tempoToRate(value) * this.options.speed);
      return;
    }
    this.engine.set(deck, control as ChannelParam, value);
  }

  /** Jogwheel-Rand: kurz schneller oder langsamer */
  nudge(deck: DeckId, amount: number) {
    if (!this.options.demo) this.engine.nudge(deck, Math.max(-0.12, Math.min(0.12, amount)));
  }

  async pause() {
    this.paused = true;
    await this.engine.ctx.suspend();
  }
  async resume() {
    await this.engine.resume();
    this.paused = false;
  }

  stop() {
    this.over = true;
    this.padStop++;
    for (const deck of [1, 2] as const) {
      this.engine.clear(deck);
      this.engine.pause(deck);
      this.engine.nudge(deck, 0);
      this.engine.echo(deck, false, 0.5);
    }
    if (this.paused) void this.engine.resume();
  }
}
