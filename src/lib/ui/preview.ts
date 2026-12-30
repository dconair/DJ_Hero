import type { Chart } from '../game/chart';
import { segmentAt, targetAt } from '../game/chart';
import type { ControlId } from '../game/controls';
import { crossGain, faderGain, type DeckId } from '../audio/engine';
import { sectionAt, type Waveform } from '../music/types';
import { Highway } from './highway';
import { reducedMotion } from './motion';
import { Scene } from './scene';

/** Stumme Vorschau: spielt einen Übergang fehlerfrei in der Bühne ab, in Schleife */
export function preview(host: HTMLElement, chart: Chart, waves: Map<string, Waveform>): () => void {
  const canvas = document.createElement('canvas');
  canvas.className = 'layer';
  canvas.setAttribute('aria-hidden', 'true');
  host.append(canvas);
  const still = reducedMotion();
  const scene = new Scene(host, still);
  const highway = new Highway(canvas, chart, waves, still);
  highway.view = scene.ok ? 'platte' : 'flach';
  const t = chart.transitions[0]!;
  const first = Math.min(...chart.taps.map((x) => x.beat), ...chart.moves.map((x) => x.beat));
  const begin = Math.max(0, first - 7);
  const length = chart.beats - begin;
  const done = new Set<number>();
  const start = performance.now();
  let frame = 0;
  let visible = true;
  let hype = 0.8;

  const draw = () => {
    const beat = begin + (still ? 6 : (((performance.now() - start) / 1000) * chart.tempo[0]!.bpm) / 60 % length);
    if (beat < begin + 0.5 && done.size) {
      done.clear();
      highway.reset();
    }
    const values: Partial<Record<ControlId, number>> = {};
    for (const lane of new Set([...chart.lanes, ...(Object.keys(chart.start) as ControlId[])])) values[lane] = targetAt(chart, lane, beat);
    const on = (deck: DeckId) => {
      const s = segmentAt(chart, deck, beat);
      return s && beat >= s.beat && beat < s.until ? s.trackBeat + beat - s.beat : null;
    };
    const trackBeats = { 1: on(1), 2: on(2) };
    const loud = (deck: DeckId) => (trackBeats[deck] === null ? 0 : faderGain(values[`${deck}.fader`] ?? 1) * crossGain(values.crossfader ?? 0.5, deck));
    const [a, b] = [loud(1), loud(2)];
    const share = a + b < 0.02 ? 0 : b / (a + b);
    for (const tap of chart.taps) {
      if (tap.beat > beat || tap.beat < beat - 0.5 || done.has(tap.id)) continue;
      done.add(tap.id);
      highway.popup(tap.lane, 'Perfekt', false, tap.beat);
      scene.hit(highway.laneX(tap.lane), false);
    }
    const parts = ([1, 2] as const).map((deck) => ({ seg: segmentAt(chart, deck, beat), tb: trackBeats[deck] }));
    const energy = parts.reduce((sum, p, i) => sum + (p.seg && p.tb !== null ? (sectionAt(p.seg.track, Math.floor(p.tb / 4))?.energy ?? 0) : 0) * (i ? share : 1 - share), 0);
    hype += (0.45 + 0.5 * energy - hype) * 0.03;
    if (scene.ok) {
      scene.draw({
        beat, share, hype, energy,
        colors: [t.outTrack.color, t.inTrack.color], titles: [t.outTrack.title, t.inTrack.title],
        level: (back) => {
          let sum = 0;
          parts.forEach(({ seg, tb }, i) => {
            if (!seg || tb === null) return;
            const wave = waves.get(seg.track.id);
            const at = tb - back;
            // Bis die Tracks gebaut sind, pulsiert die Wand im Tempo
            sum += (i ? share : 1 - share) * (wave ? ((wave.low[Math.floor(at * wave.perBeat)] ?? 0) * 0.72 + (wave.mid[Math.floor(at * wave.perBeat)] ?? 0) * 0.4) / 255 : Math.exp(-(((at % 1) + 1) % 1) * 3) * 0.8);
          });
          return Math.min(1, sum);
        },
      });
    }
    highway.draw({ beat, values, trackBeats, live: () => null });
  };
  const loop = () => {
    frame = requestAnimationFrame(loop);
    if (visible && !document.hidden) draw();
  };
  const layout = () => {
    if (!host.clientWidth) return;
    const g = highway.resize(0, 0);
    if (scene.ok) scene.resize(g);
    draw();
  };
  const size = new ResizeObserver(layout);
  size.observe(host);
  const seen = new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting));
  seen.observe(host);
  void document.fonts.ready.then(layout);
  if (!still) loop();
  return () => {
    cancelAnimationFrame(frame);
    size.disconnect();
    seen.disconnect();
    scene.dispose();
    canvas.remove();
  };
}
