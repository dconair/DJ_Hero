import type { Analysis } from '../analysis/analyse';
import StudioWorker from './studio.worker?worker&inline';
import type { StudioJob } from './studio.worker';
import type { TrackAudio, TrackInfo, Waveform } from './types';

type JobInput = StudioJob extends infer J ? (J extends { id: number } ? Omit<J, 'id'> : never) : never;

let nextId = 1;

/** Ein Auftrag, ein Worker. So rechnen zwei Tracks auf zwei Kernen gleichzeitig. */
function run<T>(job: JobInput, onProgress?: (done: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new StudioWorker();
    worker.onmessage = (e: MessageEvent<{ progress?: number; result?: T; error?: string }>) => {
      if (e.data.progress !== undefined) return onProgress?.(e.data.progress);
      worker.terminate();
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data.result as T);
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || 'Der Hintergrundprozess ist abgebrochen.'));
    };
    worker.postMessage({ ...job, id: nextId++ });
  });
}

export const renderInWorker = (info: TrackInfo, onProgress?: (done: number) => void) => run<TrackAudio>({ type: 'render', info }, onProgress);
export const analyseInWorker = (left: Float32Array, right: Float32Array, rate: number, onProgress?: (done: number) => void) =>
  run<Analysis>({ type: 'analyse', left, right, rate }, onProgress);
export const waveformInWorker = (audio: { left: Int16Array; right: Int16Array; rate: number }, info: TrackInfo) =>
  run<Waveform>({ type: 'waveform', ...audio, info: { bpm: info.bpm, firstBeat: info.firstBeat, seconds: info.seconds } });
