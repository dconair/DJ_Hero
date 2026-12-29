import { describe, expect, it } from 'vitest';
import { DeckKernel } from '../src/lib/audio/deck-kernel.js';

const RATE = 1000;

/** Rampe als Testsignal: der Samplewert verrät die Leseposition */
function deck(length = 10_000) {
  const ramp = Float32Array.from({ length }, (_, i) => i);
  const kernel = new DeckKernel(RATE);
  kernel.push({ type: 'load', left: ramp, right: ramp, trackRate: RATE });
  return kernel;
}

function run(kernel: DeckKernel, frames: number, from = 0) {
  const l = new Float32Array(frames);
  kernel.process(l, new Float32Array(frames), from);
  return l;
}

describe('Deck-Kernel', () => {
  it('startet exakt auf dem geplanten Frame', () => {
    const k = deck();
    k.push({ type: 'play', pos: 1, at: 100 });
    run(k, 100);
    expect(k.playing).toBe(false);
    run(k, 400, 100);
    expect(k.pos).toBeCloseTo(1400, 5);
  });

  it('holt einen zu spät angekommenen Start samplegenau auf', () => {
    const [pünktlich, spät] = [deck(), deck()];
    for (const k of [pünktlich, spät]) k.push({ type: 'tempo', value: 1.02 });
    pünktlich.push({ type: 'play', pos: 1, at: 100 });
    run(pünktlich, 500);
    run(spät, 260);
    spät.push({ type: 'play', pos: 1, at: 100 });
    run(spät, 240, 260);
    expect(spät.pos).toBeCloseTo(pünktlich.pos, 6);
  });

  it('läuft mit geändertem Tempo entsprechend schneller', () => {
    const k = deck();
    k.push({ type: 'tempo', value: 1.05 });
    k.push({ type: 'play', pos: 1 });
    run(k, 1000);
    expect(k.pos).toBeCloseTo(2050, 3);
  });

  it('hält im Loop die Phase', () => {
    const k = deck();
    k.push({ type: 'play', pos: 1 });
    k.push({ type: 'loop', on: true, start: 1, end: 1.5 });
    run(k, 1700);
    expect(k.pos).toBeCloseTo(1200, 3);
    k.push({ type: 'loop', on: false });
    run(k, 1000, 1700);
    expect(k.pos).toBeCloseTo(2200, 3);
  });

  it('dreht beim Backspin rückwärts und stoppt', () => {
    const k = deck();
    k.push({ type: 'play', pos: 6 });
    run(k, 100);
    const before = k.pos;
    k.push({ type: 'spin', seconds: 1 });
    run(k, 1200, 100);
    expect(k.pos).toBeLessThan(before - 500);
    expect(k.playing).toBe(false);
  });

  it('sortiert geplante Befehle nach Zeit und verwirft sie bei clear', () => {
    const k = deck();
    k.push({ type: 'pause', at: 300 });
    k.push({ type: 'play', pos: 1, at: 100 });
    run(k, 1000);
    expect(k.pos).toBeCloseTo(1200, 3);
    k.push({ type: 'play', at: 2000 });
    k.push({ type: 'clear' });
    run(k, 2000, 1000);
    expect(k.playing).toBe(false);
  });
});
