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

const idle: KernelState = { frame: 0, pos: 0, rate: 0, playing: false, looping: false };

function workletDeck(ctx: AudioContext): DeckNode {
  const node = new AudioWorkletNode(ctx, 'deck', { numberOfInputs: 0, outputChannelCount: [2] });
  const deck: DeckNode = { output: node, state: idle, send: (c) => node.port.postMessage(c) };
  node.port.onmessage = (e: MessageEvent<KernelState>) => (deck.state = e.data);
  return deck;
}

/**
 * Ersatz ohne Worklet: gleicher Kernel im Haupt-Thread. Beide Decks teilen sich einen Block
 * und einen eigenen Frame-Zähler, weil `playbackTime` in Chrome um einige Millisekunden schwankt.
 */
function scriptDecks(ctx: AudioContext): [DeckNode, DeckNode] {
  const size = 1024;
  const node = ctx.createScriptProcessor(size, 0, 4);
  const split = ctx.createChannelSplitter(4);
  node.connect(split);
  const kernels = [new DeckKernel(ctx.sampleRate), new DeckKernel(ctx.sampleRate)] as const;
  const decks = kernels.map((kernel, i): DeckNode => {
    const output = ctx.createChannelMerger(2);
    split.connect(output, i * 2, 0);
    split.connect(output, i * 2 + 1, 1);
    return { output, state: idle, send: (c) => kernel.push(c) };
  }) as [DeckNode, DeckNode];
  let frame = -1;
  node.onaudioprocess = (e) => {
    const reported = Math.round(e.playbackTime * ctx.sampleRate);
    if (frame < 0 || Math.abs(reported - frame) > size * 4) frame = reported;
    kernels.forEach((kernel, i) => {
      kernel.process(e.outputBuffer.getChannelData(i * 2), e.outputBuffer.getChannelData(i * 2 + 1), frame);
      decks[i]!.state = kernel.state(frame + size);
    });
    frame += size;
  };
  return decks;
}

export async function createDecks(ctx: AudioContext): Promise<[DeckNode, DeckNode]> {
  return (await loadWorklet(ctx)) ? [workletDeck(ctx), workletDeck(ctx)] : scriptDecks(ctx);
}
