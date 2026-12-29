import { targetAt, type Chart } from './chart';
import type { ControlId } from './controls';

/** Spielt einen Chart fehlerfrei vor. Dient als "Vormachen" und als Referenz in den Tests. */
export class Bot {
  private next = 0;
  constructor(private chart: Chart) {}

  /** Alle Handgriffe bis zu diesem Beat */
  until(beat: number): { taps: { lane: ControlId; beat: number }[]; values: Partial<Record<ControlId, number>> } {
    const taps: { lane: ControlId; beat: number }[] = [];
    while (this.next < this.chart.taps.length && this.chart.taps[this.next]!.beat <= beat) {
      const t = this.chart.taps[this.next++]!;
      taps.push({ lane: t.lane, beat: t.beat });
    }
    const values: Partial<Record<ControlId, number>> = {};
    for (const lane of new Set([...Object.keys(this.chart.start), ...this.chart.lanes]) as Set<ControlId>) values[lane] = targetAt(this.chart, lane, beat);
    return { taps, values };
  }
}
