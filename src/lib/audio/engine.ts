import type { TrackAudio } from '../music/types';
import { createDecks, type DeckNode } from './deck-node';

export type DeckId = 1 | 2;
export type ChannelParam = 'low' | 'mid' | 'high' | 'filter' | 'fader';

interface Channel {
  deck: DeckNode;
  low: GainNode;
  mid: GainNode;
  high: GainNode;
  lowpass: BiquadFilterNode;
  highpass: BiquadFilterNode;
  fader: GainNode;
  cross: GainNode;
  cue: GainNode;
  echoSend: GainNode;
  echoDelay: DelayNode;
  meter: AnalyserNode;
}

const SMOOTH = 0.006;
/** Web Audio erwartet Q bei Hoch- und Tiefpass in dB. -3 dB ist Butterworth, zwei in Reihe ergeben eine flache Weiche. */
const BUTTERWORTH = -3.0103;

/** EQ wie am Gerät: links ganz raus, 12 Uhr neutral, rechts +6 dB */
export const eqGain = (v: number) => (v <= 0.5 ? (v * 2) ** 2 : 1 + (v - 0.5) * 2);
/** Kanalfader mit leicht gebogener Kennlinie */
export const faderGain = (v: number) => v ** 1.6;
/** Crossfader: in der Mitte beide voll, an den Rändern hart */
export const crossGain = (v: number, deck: DeckId) => {
  const other = deck === 1 ? v : 1 - v;
  return other <= 0.5 ? 1 : Math.max(0, Math.cos((other - 0.5) * Math.PI));
};

/** Zwei Decks und ein Zweikanal-Mixer auf Web Audio */
export class Engine {
  readonly ctx: AudioContext;
  private channels!: [Channel, Channel];
  private master!: GainNode;
  /** true, wenn das Ausgabegerät vier Kanäle anbietet (Vorhören über 3/4) */
  hasCueOutput = false;
  /** Manueller Ausgleich in Sekunden, etwa für Bluetooth-Lautsprecher */
  offset = 0;

  private constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 44100 });
  }

  static async create() {
    const engine = new Engine();
    await engine.build();
    return engine;
  }

  private async build() {
    const { ctx } = this;
    const decks = await createDecks(ctx);
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 2;
    limiter.ratio.value = 16;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    this.master.connect(limiter);

    const cueBus = ctx.createGain();
    if (ctx.destination.maxChannelCount >= 4) {
      this.hasCueOutput = true;
      ctx.destination.channelCount = 4;
      ctx.destination.channelCountMode = 'explicit';
      ctx.destination.channelInterpretation = 'discrete';
      const merger = ctx.createChannelMerger(4);
      const masterSplit = ctx.createChannelSplitter(2);
      const cueSplit = ctx.createChannelSplitter(2);
      limiter.connect(masterSplit);
      cueBus.connect(cueSplit);
      masterSplit.connect(merger, 0, 0);
      masterSplit.connect(merger, 1, 1);
      cueSplit.connect(merger, 0, 2);
      cueSplit.connect(merger, 1, 3);
      merger.connect(ctx.destination);
    } else {
      limiter.connect(ctx.destination);
    }
    this.channels = decks.map((deck) => this.buildChannel(deck, cueBus)) as [Channel, Channel];
  }

  private buildChannel(deck: DeckNode, cueBus: AudioNode): Channel {
    const { ctx } = this;
    const biquad = (type: BiquadFilterType, frequency: number, q = BUTTERWORTH) =>
      new BiquadFilterNode(ctx, { type, frequency, Q: q });
    const chain = (...nodes: AudioNode[]) => nodes.reduce((a, b) => (a.connect(b), b));
    const [low, mid, high] = [ctx.createGain(), ctx.createGain(), ctx.createGain()] as const;
    // Dreiband-Isolator mit steilen Weichen: "Bass raus" heißt wirklich raus
    chain(deck.output, biquad('lowpass', 210), biquad('lowpass', 210), low);
    chain(deck.output, biquad('highpass', 210), biquad('highpass', 210), biquad('lowpass', 2500), biquad('lowpass', 2500), mid);
    chain(deck.output, biquad('highpass', 2500), biquad('highpass', 2500), high);
    const lowpass = biquad('lowpass', 20000);
    const highpass = biquad('highpass', 10);
    for (const band of [low, mid, high]) band.connect(lowpass);
    lowpass.connect(highpass);
    const fader = ctx.createGain();
    const cross = ctx.createGain();
    chain(highpass, fader, cross, this.master);
    const cue = ctx.createGain();
    cue.gain.value = 0;
    chain(highpass, cue, cueBus);
    // Echo hinter dem Fader, damit die Fahne nach dem Zuziehen weiterklingt
    const echoSend = ctx.createGain();
    echoSend.gain.value = 0;
    const echoDelay = new DelayNode(ctx, { maxDelayTime: 2, delayTime: 0.5 });
    const feedback = ctx.createGain();
    feedback.gain.value = 0.62;
    const wet = ctx.createGain();
    wet.gain.value = 0.8;
    chain(cross, echoSend, echoDelay, biquad('highpass', 240), biquad('lowpass', 5200), feedback, echoDelay);
    chain(echoDelay, wet, this.master);
    const meter = new AnalyserNode(ctx, { fftSize: 512 });
    cross.connect(meter);
    return { deck, low, mid, high, lowpass, highpass, fader, cross, cue, echoSend, echoDelay, meter };
  }

  private channel(deck: DeckId) {
    return this.channels[deck - 1]!;
  }

  private frame(at?: number) {
    return at === undefined ? 0 : Math.round(at * this.ctx.sampleRate);
  }

  load(deck: DeckId, audio: TrackAudio, pos: number, at?: number) {
    this.channel(deck).deck.send({ type: 'load', left: audio.left, right: audio.right, trackRate: audio.rate, pos, at: this.frame(at) });
  }
  play(deck: DeckId, pos?: number, at?: number) {
    this.channel(deck).deck.send({ type: 'play', pos, at: this.frame(at) });
  }
  pause(deck: DeckId, pos?: number, at?: number) {
    this.channel(deck).deck.send({ type: 'pause', pos, at: this.frame(at) });
  }
  seek(deck: DeckId, pos: number, at?: number) {
    this.channel(deck).deck.send({ type: 'seek', pos, at: this.frame(at) });
  }
  tempo(deck: DeckId, value: number, at?: number) {
    this.channel(deck).deck.send({ type: 'tempo', value, at: this.frame(at) });
  }
  nudge(deck: DeckId, value: number) {
    this.channel(deck).deck.send({ type: 'nudge', value });
  }
  scratch(deck: DeckId, on: boolean, rate = 0) {
    this.channel(deck).deck.send({ type: 'scratch', on, rate });
  }
  spin(deck: DeckId, seconds: number, at?: number) {
    this.channel(deck).deck.send({ type: 'spin', seconds, at: this.frame(at) });
  }
  loop(deck: DeckId, range: { start: number; end: number } | null, at?: number) {
    this.channel(deck).deck.send(range ? { type: 'loop', on: true, ...range, at: this.frame(at) } : { type: 'loop', on: false, at: this.frame(at) });
  }
  /** Geplante, noch nicht ausgeführte Befehle verwerfen */
  clear(deck: DeckId) {
    this.channel(deck).deck.send({ type: 'clear' });
  }

  set(deck: DeckId, param: ChannelParam, value: number) {
    const c = this.channel(deck);
    const now = this.ctx.currentTime;
    if (param === 'fader') c.fader.gain.setTargetAtTime(faderGain(value), now, SMOOTH);
    else if (param === 'filter') {
      const amount = Math.abs(value - 0.5) < 0.03 ? 0 : (value - 0.5) * 2;
      c.lowpass.frequency.setTargetAtTime(amount < 0 ? 20000 * (110 / 20000) ** -amount : 20000, now, SMOOTH);
      c.highpass.frequency.setTargetAtTime(amount > 0 ? 20 * (6500 / 20) ** amount : 10, now, SMOOTH);
      const q = BUTTERWORTH + Math.abs(amount) * 9; // zum Rand hin leicht resonant, wie am Gerät
      c.lowpass.Q.setTargetAtTime(q, now, SMOOTH);
      c.highpass.Q.setTargetAtTime(q, now, SMOOTH);
    } else c[param].gain.setTargetAtTime(eqGain(value), now, SMOOTH);
  }

  crossfader(value: number) {
    const now = this.ctx.currentTime;
    for (const deck of [1, 2] as const) this.channel(deck).cross.gain.setTargetAtTime(crossGain(value, deck), now, 0.003);
  }

  echo(deck: DeckId, on: boolean, beatSeconds: number) {
    const c = this.channel(deck);
    c.echoDelay.delayTime.setTargetAtTime(Math.min(1.9, beatSeconds * 0.75), this.ctx.currentTime, 0.001);
    c.echoSend.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, SMOOTH);
  }

  headphone(deck: DeckId, on: boolean) {
    this.channel(deck).cue.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, SMOOTH);
  }

  volume(value: number) {
    this.master.gain.setTargetAtTime(value, this.ctx.currentTime, 0.02);
  }

  /** Trackposition in Sekunden zum angegebenen Zeitpunkt der Audio-Uhr */
  position(deck: DeckId, time = this.ctx.currentTime) {
    const s = this.channel(deck).deck.state;
    return s.pos + s.rate * (time - s.frame / this.ctx.sampleRate);
  }
  state(deck: DeckId) {
    return this.channel(deck).deck.state;
  }

  level(deck: DeckId) {
    const { meter } = this.channel(deck);
    const data = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += v * v;
    return Math.sqrt(sum / data.length);
  }

  /**
   * Zeitpunkt der Audio-Uhr, den man bei `performanceTime` gerade HÖRT.
   * Darauf bezieht sich jede Bewertung, sonst würde die Ausgabelatenz bestraft.
   */
  heardAt(performanceTime = performance.now()) {
    return this.outputTime(performanceTime) - this.offset;
  }

  private outputTime(performanceTime: number) {
    const { ctx } = this;
    const stamp = ctx.getOutputTimestamp?.();
    if (stamp?.contextTime && stamp.performanceTime) {
      const heard = stamp.contextTime + (performanceTime - stamp.performanceTime) / 1000;
      if (Math.abs(heard - ctx.currentTime) < 0.6) return heard;
    }
    const latency = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    return ctx.currentTime - latency + (performanceTime - performance.now()) / 1000;
  }

  resume() {
    return this.ctx.resume();
  }

  /** Ausgabegerät wählen (Chrome/Edge). Liefert false, wenn nicht unterstützt. */
  async setOutput(deviceId: string) {
    const ctx = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (!ctx.setSinkId) return false;
    await ctx.setSinkId(deviceId);
    return true;
  }
}
