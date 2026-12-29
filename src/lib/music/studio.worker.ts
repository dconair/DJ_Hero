import { analyse } from '../analysis/analyse';
import { renderTrack } from './tracks';
import type { TrackInfo } from './types';
import { WaveformBuilder } from './waveform';

export type StudioJob =
  | { id: number; type: 'render'; info: TrackInfo }
  | { id: number; type: 'analyse'; left: Float32Array; right: Float32Array; rate: number }
  | { id: number; type: 'waveform'; left: Int16Array; right: Int16Array; rate: number; info: Pick<TrackInfo, 'bpm' | 'firstBeat' | 'seconds'> };

const post = (message: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(message, transfer);

self.onmessage = (e: MessageEvent<StudioJob>) => {
  const job = e.data;
  const progress = (done: number) => post({ id: job.id, progress: done });
  try {
    if (job.type === 'render') {
      const audio = renderTrack(job.info, progress);
      post({ id: job.id, result: audio }, [audio.left.buffer, audio.right.buffer]);
    } else if (job.type === 'analyse') {
      post({ id: job.id, result: analyse(job.left, job.right, job.rate, progress) });
    } else {
      const builder = new WaveformBuilder(job.rate, job.info);
      builder.push(job.left, job.right);
      post({ id: job.id, result: builder.finish() });
    }
  } catch (error) {
    post({ id: job.id, error: error instanceof Error ? error.message : String(error) });
  }
};
