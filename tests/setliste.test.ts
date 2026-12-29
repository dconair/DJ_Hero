import { describe, expect, it } from 'vitest';
import { parseLine } from '../src/lib/views/songs';

describe('Setliste einlesen', () => {
  it.each([
    ['Interpret - Titel, 126, 8A', 'Interpret - Titel', 126, '8A'],
    ['1. Interpret - Titel (Extended Mix) 127,5 BPM 11b', 'Interpret - Titel (Extended Mix)', 127.5, '11B'],
    ['Band\tSong 99 Lieder\t124\t4A', 'Band Song 99 Lieder', 124, '4A'],
    ['Nur ein Titel', 'Nur ein Titel', null, null],
    ['Titel 2024 | 128', 'Titel 2024', 128, null],
  ])('%s', (line, title, bpm, camelot) => expect(parseLine(line)).toEqual({ title, bpm, camelot }));
  it('überspringt Leerzeilen', () => expect(parseLine('   ')).toBeNull());
});
