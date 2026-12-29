import { analyse, type Analysis } from '../analysis/analyse';
import StudioWorker from './studio.worker?worker&inline';
import type { StudioJob } from './studio.worker';
import { renderTrack } from './tracks';
import type { TrackAudio, TrackInfo, Waveform } from './types';
import { WaveformBuilder } from './waveform';

type JobInput = StudioJob extends infer J ? (J extends { id: number } ? Omit<J, 'id'> : never) : never;

let nextId = 1;

/** Ersatz, wenn der Browser keine Worker aus Blobs zulässt: rechnet im Haupt-Thread, dafür ohne Fortschritt */
async function runHere(job: JobInput): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 30));
  if (job.type === 'render') return renderTrack(job.info);
  if (job.type === 'analyse') return analyse(job.left, job.right, job.rate);
  const builder = new WaveformBuilder(job.rate, job.info);
  builder.push(job.left, job.right);
  return builder.finish();
}

/** Ein Auftrag, ein Worker. So rechnen zwei Tracks auf zwei Kernen gleichzeitig. */
function run<T>(job: JobInput, onProgress?: (done: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const here = () => void runHere(job).then((r) => resolve(r as T), reject);
    let worker: Worker;
    try {
      worker = new StudioWorker();
    } catch {
      return here();
    }
    let answered = false;
    worker.onmessage = (e: MessageEvent<{ progress?: number; result?: T; error?: string }>) => {
      answered = true;
      if (e.data.progress !== undefined) return onProgress?.(e.data.progress);
      worker.terminate();
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data.result as T);
    };
    worker.onerror = (e) => {
      worker.terminate();
      if (answered) reject(new Error(e.message || 'Der Hintergrundprozess ist abgebrochen.'));
      else here();
    };
    worker.postMessage({ ...job, id: nextId++ });
  });
}

export const renderInWorker = (info: TrackInfo, onProgress?: (done: number) => void) => run<TrackAudio>({ type: 'render', info }, onProgress);
export const analyseInWorker = (left: Float32Array, right: Float32Array, rate: number, onProgress?: (done: number) => void) =>
  run<Analysis>({ type: 'analyse', left, right, rate }, onProgress);
export const waveformInWorker = (audio: { left: Int16Array; right: Int16Array; rate: number }, info: TrackInfo) =>
  run<Waveform>({ type: 'waveform', ...audio, info: { bpm: info.bpm, firstBeat: info.firstBeat, seconds: info.seconds } });
