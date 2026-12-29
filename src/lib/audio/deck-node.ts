import { DeckKernel, type KernelCommand, type KernelState } from './deck-kernel.js';
import kernelSource from './deck-kernel.js?raw';

/** Quelltext des Kernels plus Worklet-Hülle, geladen über eine Blob-URL */
const WORKLET = `${kernelSource.replace('export class', 'class')}
registerProcessor('deck', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.kernel = new DeckKernel(sampleRate);
    this.blocks = 0;
    this.port.onmessage = (e) => this.kernel.push(e.data);
  }
  process(_, [out]) {
    this.kernel.process(out[0], out[1] ?? out[0], currentFrame);
    if (++this.blocks % 4 === 0) this.port.postMessage(this.kernel.state(currentFrame + out[0].length));
    return true;
  }
});`;

const ready = new WeakMap<BaseAudioContext, Promise<boolean>>();

function loadWorklet(ctx: AudioContext) {
  let promise = ready.get(ctx);
  if (!promise) {
    promise = (async () => {
      if (!ctx.audioWorklet) return false;
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      try {
        await ctx.audioWorklet.addModule(url);
        return true;
      } catch {
        return false; // z. B. durch eine strenge Content-Security-Policy
      } finally {
        URL.revokeObjectURL(url);
      }
    })();
    ready.set(ctx, promise);
  }
  return promise;
}

export interface DeckNode {
  output: AudioNode;
  send(command: KernelCommand): void;
  state: KernelState;
}

export async function createDeckNode(ctx: AudioContext): Promise<DeckNode> {
  const idle: KernelState = { frame: 0, pos: 0, rate: 0, playing: false, looping: false };
  if (await loadWorklet(ctx)) {
    const node = new AudioWorkletNode(ctx, 'deck', { numberOfInputs: 0, outputChannelCount: [2] });
    const deck: DeckNode = { output: node, state: idle, send: (c) => node.port.postMessage(c) };
    node.port.onmessage = (e: MessageEvent<KernelState>) => (deck.state = e.data);
    return deck;
  }
  // Ersatz ohne Worklet: gleicher Kernel im Haupt-Thread
  const kernel = new DeckKernel(ctx.sampleRate);
  const node = ctx.createScriptProcessor(1024, 0, 2);
  const deck: DeckNode = { output: node, state: idle, send: (c) => kernel.push(c) };
  node.onaudioprocess = (e) => {
    const frame = Math.round(e.playbackTime * ctx.sampleRate);
    kernel.process(e.outputBuffer.getChannelData(0), e.outputBuffer.getChannelData(1), frame);
    deck.state = kernel.state(frame + 1024);
  };
  return deck;
}
