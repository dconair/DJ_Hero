import type { TrackInfo } from '../music/types';
import { esc, number } from '../ui/dom';

/** Auswahlliste aller Tracks, eigene zuerst */
export function trackOptions(tracks: TrackInfo[], selected: string) {
  const group = (label: string, list: TrackInfo[]) =>
    list.length ? `<optgroup label="${label}">${list.map((t) => `<option value="${esc(t.id)}"${t.id === selected ? ' selected' : ''}>${esc(t.title)} (${number(t.bpm)} BPM, ${esc(t.camelot)})</option>`).join('')}</optgroup>` : '';
  return group('Meine Songs', tracks.filter((t) => t.origin !== 'uebung')) + group('Übungstracks', tracks.filter((t) => t.origin === 'uebung'));
}

/** Aufbau eines Tracks als Balken: Höhe ist Energie */
export function structure(track: TrackInfo) {
  const total = track.sections.reduce((n, s) => n + s.bars, 0) || 1;
  return `<div class="structure" role="img" aria-label="Aufbau: ${track.sections.map((s) => `${s.bars} Takte ${s.kind}`).join(', ')}">${track.sections
    .map((s) => `<i style="width:${(s.bars / total) * 100}%;height:${Math.round(22 + s.energy * 78)}%"></i>`)
    .join('')}</div>`;
}
