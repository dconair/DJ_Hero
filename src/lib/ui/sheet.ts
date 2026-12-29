import { isTapLane, laneLabel, targetAt, type Chart } from '../game/chart';
import { splitControl, type ControlId } from '../game/controls';
import type { Report } from '../game/judge';
import { esc } from './dom';

/** Takt eines Beats aus Sicht des Spielers, gezählt ab der Übergabe-Phrase */
export function barText(chart: Chart, beat: number) {
  const t = chart.transitions.findLast((x) => beat >= x.from - 0.01) ?? chart.transitions[0]!;
  const bar = Math.floor((beat - t.beat) / 4 + 0.13);
  const prefix = chart.transitions.length > 1 ? `Übergang ${chart.transitions.indexOf(t) + 1}, ` : '';
  if (bar >= 0) return `${prefix}Takt ${bar + 1}`;
  return `${prefix}${-bar} ${bar === -1 ? 'Takt' : 'Takte'} davor`;
}

const laneColor = (chart: Chart, lane: ControlId) => {
  const { deck } = splitControl(lane);
  return (deck && chart.segments.find((s) => s.deck === deck)?.track.color) || '#b9b9b9';
};

/** Ablauf eines Übergangs als Partitur: eine Zeile je Bedienelement, Zeit von links nach rechts */
export function sheet(chart: Chart, report?: Report) {
  const first = Math.min(...chart.taps.map((t) => t.beat), ...chart.moves.map((m) => m.beat));
  const from = report ? 0 : Math.max(0, first - 4);
  const to = chart.beats;
  const span = to - from;
  const x = (beat: number) => (((beat - from) / span) * 1000).toFixed(1);
  const grid: string[] = [];
  const origin = chart.transitions[0]!.beat;
  for (let b = Math.ceil(from / 4) * 4; b <= to; b += 4) {
    const phrase = (((b - origin) % 32) + 32) % 32 === 0;
    grid.push(`<line x1="${x(b)}" x2="${x(b)}" y1="0" y2="100" class="${phrase ? 's-phrase' : 's-bar'}"/>`);
  }
  const rows = chart.lanes.map((lane) => {
    const color = laneColor(chart, lane);
    let body = '';
    if (isTapLane(lane)) {
      for (const t of chart.taps.filter((q) => q.lane === lane)) {
        const result = report?.taps.find((r) => r.tap.id === t.id);
        const bad = result && (result.grade === 'daneben' || result.grade === 'knapp');
        body += `<rect x="${(+x(t.beat) - 4).toFixed(1)}" y="14" width="${Math.max(9, 1000 / span).toFixed(1)}" height="72" fill="${color}" class="s-tap${bad ? ' is-bad' : ''}"/>`;
      }
    } else {
      const { control } = splitControl(lane);
      const base = control === 'filter' || control === 'crossfader' || control === 'tempo' ? 50 : 100;
      const y = (v: number) => (94 - v * 88).toFixed(1);
      const beats = new Set<number>([from, to]);
      for (const m of chart.moves) if (m.lane === lane) [m.beat, m.beat + m.dur].forEach((b) => b > from && b < to && beats.add(b));
      const points = [...beats].sort((a, b) => a - b).map((b) => `${x(b)},${y(targetAt(chart, lane, b))}`);
      body += `<polygon points="${x(from)},${base} ${points.join(' ')} ${x(to)},${base}" fill="${color}"/>`;
      body += `<polyline points="${points.join(' ')}" class="${report ? 's-target' : 's-line'}"/>`;
      if (report) {
        const played = report.samples.filter((s) => s.values[lane] !== undefined && s.beat >= from).map((s) => `${x(s.beat)},${y(s.values[lane]!)}`);
        body += `<polyline points="${played.join(' ')}" class="s-line"/>`;
      }
    }
    return `<div class="sheet-row"><span>${esc(laneLabel(lane))}</span><svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">${grid.join('')}${body}</svg></div>`;
  });
  // Fehlermarken nach Zeit sortiert, mit Mindestabstand, damit sie sich nicht verdecken
  let edge = -Infinity;
  const marks = report
    ? `<div class="sheet-row sheet-marks" aria-hidden="true"><span></span><div>${report.findings.slice(0, 3).map((f, i) => ({ i, left: ((f.beat - from) / span) * 100 })).sort((a, b) => a.left - b.left).map(({ i, left }) => {
        edge = Math.max(left, edge + 4.5);
        return `<b style="left:${Math.min(99, edge).toFixed(1)}%">${i + 1}</b>`;
      }).join('')}</div></div>`
    : '';
  return `<div class="sheet">${marks}${rows.join('')}</div>`;
}
