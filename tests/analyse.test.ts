import { describe, expect, it } from 'vitest';
import { analyse } from '../src/lib/analysis/analyse';
import { camelotRoot, makeDouble, PRACTICE_TRACKS, renderTrack } from '../src/lib/music/tracks';
import { totalBars } from '../src/lib/music/types';

describe('Song-Analyse an einem Track mit bekannter Lösung', () => {
  it('findet BPM, Eins, Tonart und Aufbau, auch wenn die Datei mitten im Takt beginnt', () => {
    const info = PRACTICE_TRACKS.find((t) => t.id === 'hinterhof')!;
    const audio = renderTrack(info);
    const cut = 31_000; // Anfang abschneiden: Die Eins liegt dann an krummer Stelle
    const a = analyse(audio.left.subarray(cut), audio.right.subarray(cut), audio.rate);
    expect(a.bpm).toBe(126);
    const beats = ((a.firstBeat - info.firstBeat + cut / audio.rate) * info.bpm) / 60;
    expect(Math.abs(beats - Math.round(beats / 32) * 32)).toBeLessThan(0.006); // unter 3 ms
    expect(a.camelot).toBe('8A');
    expect(a.sections.map((s) => s.kind)).toEqual(['intro', 'groove', 'break', 'build', 'drop', 'outro']);
  }, 30_000);
});

describe('Übungs-Double', () => {
  it('übernimmt BPM und Tonart', () => {
    const d = makeDouble({ id: 'x', title: 'Song aus der Playlist', bpm: 128.5, camelot: '4A', index: 0 });
    expect(d.bpm).toBe(128.5);
    expect(camelotRoot('4A')).toBe(29); // F1
    expect(camelotRoot('8B')).toBe(33); // C-Dur läuft über a-Moll
    expect(d.seconds).toBeCloseTo((totalBars(d) * 240) / 128.5 + 1.55, 2);
  });

  it('klingt bei Nachbarn im Set verschieden', () => {
    const at = (index: number) => makeDouble({ id: 'x', title: 'x', bpm: 126, camelot: '8A', index }).template;
    expect(new Set([at(0), at(1), at(2)]).size).toBe(3);
  });
});
