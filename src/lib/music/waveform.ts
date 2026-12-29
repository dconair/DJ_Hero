import type { TrackInfo, Waveform } from './types';

const PER_BEAT = 16;

/** Drei Bänder je Sechzehntel-Schlag. Einpolige Filter reichen für die Anzeige. */
export class WaveformBuilder {
  private result: Waveform | null = null;
  constructor(private rate: number, private track: Pick<TrackInfo, 'bpm' | 'firstBeat' | 'seconds'>) {}

  push(left: Int16Array | Float32Array, right: Int16Array | Float32Array) {
    const scale = left instanceof Int16Array ? 1 / 32768 : 1;
    const { bpm, firstBeat, seconds } = this.track;
    const binSize = (this.rate * 60) / bpm / PER_BEAT;
    const bins = Math.max(1, Math.ceil(((seconds - firstBeat) * bpm * PER_BEAT) / 60));
    const bands = [new Float32Array(bins), new Float32Array(bins), new Float32Array(bins)] as const;
    const a = 1 - Math.exp((-2 * Math.PI * 180) / this.rate);
    const b = 1 - Math.exp((-2 * Math.PI * 2600) / this.rate);
    let lp1 = 0;
    let lp2 = 0;
    let bin = 0;
    const start = Math.max(0, Math.round(firstBeat * this.rate));
    let limit = start + binSize;
    for (let i = start; i < left.length && bin < bins; i++) {
      const x = (left[i]! + right[i]!) * 0.5 * scale;
      lp1 += (x - lp1) * a;
      lp2 += (x - lp2) * b;
      const low = Math.abs(lp1);
      const mid = Math.abs(lp2 - lp1);
      const high = Math.abs(x - lp2);
      if (low > bands[0][bin]!) bands[0][bin] = low;
      if (mid > bands[1][bin]!) bands[1][bin] = mid;
      if (high > bands[2][bin]!) bands[2][bin] = high;
      if (i >= limit) {
        bin++;
        limit += binSize;
      }
    }
    const pack = (band: Float32Array) => {
      let max = 1e-6;
      for (const v of band) if (v > max) max = v;
      return Uint8Array.from(band, (v) => Math.round(255 * Math.min(1, v / max)));
    };
    this.result = { perBeat: PER_BEAT, low: pack(bands[0]), mid: pack(bands[1]), high: pack(bands[2]) };
  }

  finish(): Waveform {
    if (!this.result) throw new Error('Erst push() aufrufen');
    return this.result;
  }
}
