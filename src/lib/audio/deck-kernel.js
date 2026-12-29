/**
 * Deck-Kernel: spielt einen Track samplegenau ab.
 * Bewusst reines JS ohne Importe: dieselbe Datei läuft im AudioWorklet
 * (als Quelltext eingebettet), im ScriptProcessor-Ersatz und in den Tests.
 *
 * Positionen sind Sekunden im Track, Zeitpunkte sind Frames des AudioContext.
 */
export class DeckKernel {
  /** @param {number} sampleRate Abtastrate des AudioContext */
  constructor(sampleRate) {
    this.sampleRate = sampleRate;
    this.left = null;
    this.right = null;
    this.length = 0;
    this.trackRate = sampleRate;
    this.pos = 0; // in Track-Samples
    this.playing = false;
    this.tempo = 1;
    this.nudge = 0;
    this.scratching = false;
    this.scratchRate = 0;
    this.rate = 0; // geglättete Ist-Geschwindigkeit
    this.spin = 0; // verbleibende Frames eines Backspins
    this.spinLength = 1;
    this.loop = null; // { start, end } in Track-Samples
    this.gain = 0;
    this.ghostPos = 0;
    this.ghostGain = 0;
    this.ghostRate = 0;
    this.queue = [];
    this.fade = Math.max(16, Math.round(sampleRate * 0.0025));
  }

  /** Befehl annehmen. `at` fehlt oder liegt in der Vergangenheit: sofort. */
  push(command) {
    if (command.type === 'clear') {
      this.queue.length = 0;
      return;
    }
    const at = command.at ?? 0;
    let i = this.queue.length;
    while (i > 0 && (this.queue[i - 1].at ?? 0) > at) i--;
    this.queue.splice(i, 0, command);
  }

  /** Harte Positionssprünge knacken. Die alte Stelle blendet kurz aus. */
  jump(samplePos) {
    if (this.gain > 0.001) {
      this.ghostPos = this.pos;
      this.ghostGain = this.gain;
      this.ghostRate = this.rate;
    }
    this.gain = 0;
    this.pos = samplePos;
  }

  /**
   * `late` sind Frames, um die der Befehl zu spät ankommt. Start und Sprung holen das auf,
   * damit beide Decks auch bei träger Nachrichtenübergabe samplegenau zusammenbleiben.
   */
  apply(c, late = 0) {
    const catchUp = late * this.tempo * (this.trackRate / this.sampleRate);
    const toSamples = (seconds) => seconds * this.trackRate;
    switch (c.type) {
      case 'load':
        this.left = c.left;
        this.right = c.right;
        this.length = c.left.length;
        this.trackRate = c.trackRate;
        this.playing = false;
        this.loop = null;
        this.spin = 0;
        this.scratching = false;
        this.nudge = 0;
        this.rate = 0;
        this.gain = 0;
        this.ghostGain = 0;
        this.pos = toSamples(c.pos ?? 0);
        break;
      case 'play':
        if (c.pos !== undefined) this.jump(toSamples(c.pos) + catchUp);
        if (!this.playing) this.rate = this.tempo;
        this.playing = true;
        break;
      case 'pause':
        this.playing = false;
        this.spin = 0;
        if (c.pos !== undefined) this.jump(toSamples(c.pos));
        break;
      case 'seek':
        this.jump(toSamples(c.pos) + catchUp);
        break;
      case 'tempo':
        this.tempo = c.value;
        break;
      case 'nudge':
        this.nudge = c.value;
        break;
      case 'scratch':
        this.scratching = c.on;
        this.scratchRate = c.rate ?? 0;
        break;
      case 'spin':
        this.spinLength = Math.max(1, Math.round(c.seconds * this.sampleRate));
        this.spin = this.spinLength;
        break;
      case 'loop':
        this.loop = c.on ? { start: toSamples(c.start), end: toSamples(c.end) } : null;
        break;
    }
  }

  /** Zielgeschwindigkeit vor der Glättung */
  targetRate() {
    if (this.spin > 0) {
      const done = 1 - this.spin / this.spinLength;
      return -5.5 * Math.pow(1 - done, 1.6);
    }
    if (this.scratching) return this.scratchRate;
    return this.playing ? this.tempo * (1 + this.nudge) : 0;
  }

  /** Kubische Interpolation, damit Tempoänderungen sauber klingen */
  read(buffer, p) {
    const i = Math.floor(p);
    if (i < 1 || i + 2 >= this.length) return 0;
    const t = p - i;
    const a = buffer[i - 1];
    const b = buffer[i];
    const c = buffer[i + 1];
    const d = buffer[i + 2];
    const c1 = 0.5 * (c - a);
    const c2 = a - 2.5 * b + 2 * c - 0.5 * d;
    const c3 = 0.5 * (d - a) + 1.5 * (b - c);
    return ((c3 * t + c2) * t + c1) * t + b;
  }

  /** Füllt einen Block. `frame` ist der absolute Frame des ersten Samples. */
  process(outL, outR, frame) {
    const n = outL.length;
    const scale = this.left instanceof Int16Array ? 1 / 32768 : 1;
    const step = this.trackRate / this.sampleRate;
    const fadeStep = 1 / this.fade;
    for (let i = 0; i < n; i++) {
      while (this.queue.length && (this.queue[0].at ?? 0) <= frame + i) {
        const command = this.queue.shift();
        this.apply(command, command.at > 0 ? frame + i - command.at : 0);
      }
      if (!this.left) {
        outL[i] = 0;
        outR[i] = 0;
        continue;
      }
      const target = this.targetRate();
      const special = this.spin > 0 || this.scratching;
      // Tempo greift sofort, Scratch und Backspin bekommen Plattenteller-Trägheit
      this.rate = special ? this.rate + (target - this.rate) * 0.004 : target;
      if (this.spin > 0) {
        this.spin--;
        if (this.spin === 0) {
          this.playing = false;
          this.rate = 0;
        }
      }
      const audible = this.playing || special;
      this.gain = audible ? Math.min(1, this.gain + fadeStep) : Math.max(0, this.gain - fadeStep);

      let l = 0;
      let r = 0;
      if (this.gain > 0) {
        l = this.read(this.left, this.pos) * this.gain;
        r = this.read(this.right, this.pos) * this.gain;
      }
      if (this.ghostGain > 0) {
        l += this.read(this.left, this.ghostPos) * this.ghostGain;
        r += this.read(this.right, this.ghostPos) * this.ghostGain;
        this.ghostPos += this.ghostRate * step;
        this.ghostGain = Math.max(0, this.ghostGain - fadeStep);
      }
      outL[i] = l * scale;
      outR[i] = r * scale;

      if (audible) {
        this.pos += this.rate * step;
        const loop = this.loop;
        if (loop && loop.end > loop.start && this.rate > 0 && this.pos >= loop.end) {
          // Loop-Naht ebenfalls weich, Restphase bleibt erhalten
          this.jump(loop.start + ((this.pos - loop.start) % (loop.end - loop.start)));
        }
        if (this.pos < 0) this.pos = 0;
        if (this.pos >= this.length) {
          this.pos = this.length;
          this.playing = false;
        }
      }
    }
  }

  /** Momentaufnahme für den Haupt-Thread */
  state(frame) {
    return {
      frame,
      pos: this.pos / this.trackRate,
      rate: this.playing || this.scratching || this.spin > 0 ? this.rate : 0,
      playing: this.playing,
      looping: !!this.loop,
    };
  }
}
