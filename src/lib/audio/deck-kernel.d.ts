export type KernelCommand =
  | { type: 'load'; left: Int16Array | Float32Array; right: Int16Array | Float32Array; trackRate: number; pos?: number; at?: number }
  | { type: 'play'; pos?: number; at?: number }
  | { type: 'pause'; pos?: number; at?: number }
  | { type: 'seek'; pos: number; at?: number }
  | { type: 'tempo'; value: number; at?: number }
  | { type: 'nudge'; value: number; at?: number }
  | { type: 'scratch'; on: boolean; rate?: number; at?: number }
  | { type: 'spin'; seconds: number; at?: number }
  | { type: 'loop'; on: boolean; start?: number; end?: number; at?: number }
  | { type: 'clear' };

export interface KernelState {
  frame: number;
  pos: number;
  rate: number;
  playing: boolean;
  looping: boolean;
}

export class DeckKernel {
  constructor(sampleRate: number);
  pos: number;
  playing: boolean;
  push(command: KernelCommand): void;
  process(outL: Float32Array, outR: Float32Array, frame: number): void;
  state(frame: number): KernelState;
}
