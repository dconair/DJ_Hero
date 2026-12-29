import { describe, expect, it } from 'vitest';
import type { DeckId } from '../src/lib/audio/engine';
import { Bot } from '../src/lib/game/bot';
import { buildChart, makeClock, PHRASE, segmentAt, type Chart } from '../src/lib/game/chart';
import type { ControlId } from '../src/lib/game/controls';
import { LESSONS } from '../src/lib/game/curriculum';
import { Judge, type Difficulty } from '../src/lib/game/judge';
import { keyFit, orderSet, suggest } from '../src/lib/game/planner';
import { RECIPES, recipe, type RecipeId } from '../src/lib/game/recipes';
import { totalBars, type TrackInfo } from '../src/lib/music/types';
import { PRACTICE_TRACKS } from '../src/lib/music/tracks';

const track = (id: string) => PRACTICE_TRACKS.find((t) => t.id === id)!;

interface Hands {
  /** Verspätung aller Tasten in Beats */
  tapLate?: number;
  /** Verspätung aller Regler in Beats */
  handLate?: number;
  skip?: (lane: ControlId) => boolean;
  /** Phasenversatz des neuen Decks in Beats */
  offset?: number;
  freeze?: (lane: ControlId) => boolean;
}

/** Spielt einen Chart ohne Audio durch */
function play(chart: Chart, hands: Hands = {}, difficulty: Difficulty = 'normal') {
  const judge = new Judge(chart, makeClock(chart), difficulty);
  const bot = new Bot(chart);
  const late = new Bot(chart);
  for (let beat = 0; beat <= chart.beats + 2; beat += 1 / 16) {
    for (const t of bot.until(beat - (hands.tapLate ?? 0)).taps) if (!hands.skip?.(t.lane)) judge.tap(t.lane, beat);
    const values = late.until(beat - (hands.handLate ?? 0)).values;
    for (const lane of Object.keys(values) as ControlId[]) if (hands.freeze?.(lane)) values[lane] = chart.start[lane];
    judge.sample(beat, values);
    judge.missed(beat);
    const at = (deck: DeckId) => {
      const s = segmentAt(chart, deck, beat);
      return s && beat >= s.beat && beat <= s.until ? s.trackBeat + beat - s.beat - (s.byPlayer ? (hands.offset ?? 0) : 0) : null;
    };
    judge.decks(beat, { 1: at(1), 2: at(2) }, values, { 1: false, 2: false });
  }
  return judge.report();
}

const single = (id: RecipeId, out = 'hinterhof', into = 'waschkueche') => buildChart([{ recipe: recipe(id), out: track(out), in: track(into) }]);

describe('Chart', () => {
  it.each(RECIPES.map((r) => r.id))('%s: Übergabe liegt in beiden Tracks auf einer Phrasengrenze', (id) => {
    const chart = single(id);
    const t = chart.transitions[0]!;
    const out = chart.segments.find((s) => !s.byPlayer)!;
    expect((out.trackBeat + t.beat - out.beat) % (id === 'loopout' ? 16 : PHRASE)).toBe(0);
    for (const s of chart.segments.filter((x) => x.byPlayer)) {
      expect(Math.abs((s.trackBeat + t.beat - s.beat) % PHRASE)).toBe(0);
      expect(s.trackBeat).toBeGreaterThanOrEqual(0);
    }
  });

  it.each(LESSONS)('Lektion $recipe passt in ihre Tracks', ({ recipe: id, out, in: into }) => {
    const chart = buildChart([{ recipe: recipe(id), out: track(out), in: track(into) }]);
    for (const s of chart.segments) {
      expect(s.trackBeat).toBeGreaterThanOrEqual(0);
      if (id !== 'loopout') expect(s.trackBeat + s.until - s.beat).toBeLessThanOrEqual(totalBars(s.track) * 4 + 8);
    }
    expect(Math.abs(track(out).bpm / track(into).bpm - 1)).toBeLessThanOrEqual(recipe(id).maxTempoGap);
  });

  it('verkettet ein Set und wechselt die Decks', () => {
    const [a, b, c, d] = ['kellertreppe', 'seitenlicht', 'hinterhof', 'waschkueche'].map(track) as [TrackInfo, TrackInfo, TrackInfo, TrackInfo];
    const chart = buildChart([{ recipe: recipe('blend'), out: a, in: b }, { recipe: recipe('bassswap'), out: b, in: c }, { recipe: recipe('cut'), out: c, in: d }]);
    expect(chart.transitions.map((t) => t.out)).toEqual([1, 2, 1]);
    for (let i = 1; i < 3; i++) {
      const before = chart.segments.findLast((s) => s.deck === chart.transitions[i]!.out && s.beat < chart.transitions[i]!.from)!;
      const after = chart.segments.find((s) => s.deck === chart.transitions[i]!.out && s.beat === chart.transitions[i]!.from)!;
      expect(after.track.id).toBe(before.track.id);
      // Der Sprung im laufenden Track ist ein Vielfaches einer Phrase, also unauffällig
      const natural = before.trackBeat + after.beat - before.beat;
      expect(Math.abs((after.trackBeat - natural) % PHRASE)).toBe(0);
    }
    expect(play(chart).score).toBeGreaterThanOrEqual(95);
  });

  it('rechnet Beats und Zeit auch über Tempowechsel verlustfrei um', () => {
    const chart = buildChart([{ recipe: recipe('cut'), out: track('kellertreppe'), in: track('hinterhof') }, { recipe: recipe('cut'), out: track('hinterhof'), in: track('umspannwerk') }]);
    const clock = makeClock(chart, 0.9);
    for (const beat of [0, 10.5, 70, 100, 140]) expect(clock.toBeat(clock.toTime(beat))).toBeCloseTo(beat, 6);
  });
});

describe('Bewertung', () => {
  it.each(RECIPES.map((r) => r.id))('%s: fehlerfrei gespielt gibt es drei Sterne', (id) => {
    const lesson = LESSONS.find((l) => l.recipe === id)!;
    const report = play(single(id, lesson.out, lesson.in), {}, 'streng');
    expect(report.findings).toEqual([]);
    expect(report.score).toBeGreaterThanOrEqual(97);
    expect(report.stars).toBe(3);
  });

  it('erkennt zu spätes Drücken und sagt, wie viel', () => {
    const report = play(single('cut'), { tapLate: 0.2 }); // rund 95 ms bei 126 BPM
    const tap = report.taps[0]!;
    expect(tap.offsetMs).toBeGreaterThan(85);
    expect(tap.offsetMs).toBeLessThan(130);
    expect(report.findings[0]!.title).toMatch(/Play auf Deck 2 \d+ ms zu spät/);
  });

  it('meldet zwei Bässe, wenn der Tausch ausbleibt', () => {
    const report = play(single('bassswap'), { freeze: (l) => l === '1.low' });
    const titles = report.findings.map((f) => f.title).join(' | ');
    expect(titles).toContain('Bass 1 nicht bewegt');
    expect(titles).toContain('zwei Bässe');
    expect(report.score).toBeLessThan(90);
  });

  it('meldet Stille, wenn der neue Fader zu bleibt', () => {
    const report = play(single('blend'), { freeze: (l) => l === '2.fader' });
    expect(report.findings.some((f) => f.title.includes('Stille'))).toBe(true);
  });

  it('unterscheidet verschobene Phrase von verschobenem Beat', () => {
    const phrase = play(single('blend'), { offset: 4 });
    expect(phrase.findings.some((f) => f.title === 'Phrase um 1 Takt verschoben')).toBe(true);
    expect(phrase.findings.some((f) => f.title.includes('auseinander'))).toBe(false);
    const beat = play(single('blend'), { offset: 0.2 });
    expect(beat.findings.some((f) => f.title.includes('auseinander'))).toBe(true);
  });

  it('wertet Nichtstun mit null Sternen, bricht aber nicht ab', () => {
    const report = play(single('bassswap'), { skip: () => true, freeze: () => true });
    expect(report.stars).toBe(0);
    expect(report.score).toBeLessThan(45);
  });

  it('ist bei "locker" gnädiger als bei "streng"', () => {
    const chart = single('bassswap');
    const at = (d: Difficulty) => play(chart, { tapLate: 0.125, handLate: 0.75 }, d).score;
    expect(at('locker')).toBeGreaterThan(at('normal'));
    expect(at('normal')).toBeGreaterThan(at('streng'));
  });

  it('warnt live, solange ein Regler nach der Bewegung falsch stehen bleibt', () => {
    const chart = single('blend');
    const judge = new Judge(chart, makeClock(chart), 'normal');
    const after = chart.transitions[0]!.beat + 40;
    expect(judge.liveGrade('2.fader', after, 0)).toBe('daneben');
    expect(judge.liveGrade('2.fader', after, 1)).toBeNull();
  });

  it('nimmt jeden Druck höchstens einmal an', () => {
    const chart = single('cuedrum');
    const judge = new Judge(chart, makeClock(chart), 'normal');
    const first = chart.taps[0]!;
    expect(judge.tap(first.lane, first.beat)?.grade).toBe('perfekt');
    expect(judge.tap(first.lane, first.beat + 0.1)).toBeNull();
  });
});

describe('Planer', () => {
  it('kennt die Camelot-Regeln', () => {
    expect(keyFit('8A', '8A')).toBe('gleich');
    expect(keyFit('8A', '9A')).toBe('passt');
    expect(keyFit('12A', '1A')).toBe('passt');
    expect(keyFit('8A', '8B')).toBe('passt');
    expect(keyFit('8A', '10A')).toBe('energie');
    expect(keyFit('8A', '5A')).toBe('reibt');
  });

  it('empfiehlt bei passenden Tracks den Bass-Swap', () => {
    expect(suggest(track('seitenlicht'), track('hinterhof'))[0]!.recipe.id).toBe('bassswap');
  });

  it('empfiehlt bei großem Temposprung einen kurzen Wechsel', () => {
    const slow = { ...track('kellertreppe'), bpm: 100 };
    const best = suggest(slow, track('umspannwerk'))[0]!;
    expect(best.recipe.overlap).toBe(false);
    expect(best.recipe.maxTempoGap).toBeGreaterThanOrEqual(0.2);
  });

  it('sortiert ein Set ohne Tonart-Bruch, wenn es geht', () => {
    const order = orderSet(['umspannwerk', 'seitenlicht', 'hinterhof', 'waschkueche', 'kellertreppe'].map(track));
    expect(order).toHaveLength(5);
    const clashes = order.slice(1).filter((t, i) => keyFit(order[i]!.camelot, t.camelot) === 'reibt').length;
    expect(clashes).toBeLessThanOrEqual(1);
  });
});
