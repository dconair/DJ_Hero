import { totalBars, type TrackInfo } from '../music/types';
import { inBar, outBar } from './chart';
import { RECIPES, type Recipe } from './recipes';

export type KeyFit = 'gleich' | 'passt' | 'energie' | 'reibt';

/** Abstand auf dem Camelot-Rad */
export function keyFit(a: string, b: string): KeyFit | null {
  const parse = (k: string) => /^(\d{1,2})([AB])$/.exec(k);
  const [x, y] = [parse(a), parse(b)];
  if (!x || !y) return null;
  const step = (Number(y[1]) - Number(x[1]) + 12) % 12;
  const same = x[2] === y[2];
  if (step === 0) return same ? 'gleich' : 'passt';
  if (same && (step === 1 || step === 11)) return 'passt';
  if (same && step === 2) return 'energie';
  return 'reibt';
}

export const KEY_TEXT: Record<KeyFit, string> = {
  gleich: 'Gleiche Tonart',
  passt: 'Tonarten passen',
  energie: 'Tonart hebt die Energie',
  reibt: 'Tonarten reiben sich',
};

/** Nötige Tempoänderung des neuen Tracks, z. B. 0.033 für +3,3 % */
export const tempoGap = (out: Pick<TrackInfo, 'bpm'>, into: Pick<TrackInfo, 'bpm'>) => out.bpm / into.bpm - 1;

export interface Suggestion { recipe: Recipe; fit: number; reason: string }

/** Bewertet jeden Übergang für ein Songpaar und begründet die Einschätzung */
export function suggest(out: TrackInfo, into: TrackInfo): Suggestion[] {
  const gap = Math.abs(tempoGap(out, into));
  const key = keyFit(out.camelot, into.camelot);
  const outro = out.sections.findLast((s) => s.kind === 'outro');
  const intro = into.sections.find((s) => s.kind === 'intro');
  const longMix = !!outro && outro.bars >= 16 && !!intro && intro.bars >= 8;
  const drops = out.sections.some((s) => s.kind === 'drop') && into.sections.some((s) => s.kind === 'drop');
  const percent = `${(gap * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`;

  return RECIPES.filter((r) => r.id !== 'eins').map((recipe) => {
    let fit = 0.6;
    const why: string[] = [];
    if (gap > recipe.maxTempoGap) {
      fit -= 0.6;
      why.push(`Das Tempo liegt ${percent} auseinander, das ist hier zu viel.`);
    }
    if (recipe.overlap) {
      if (key === 'reibt') {
        fit -= 0.3;
        why.push('Die Tonarten reiben sich, wenn beide länger zusammen laufen.');
      } else if (key) {
        fit += 0.15;
        why.push(`${KEY_TEXT[key]}, beide dürfen lange zusammen laufen.`);
      }
      if (longMix) fit += 0.1;
      else if (recipe.outAt.anchor === 'outro' && recipe.id !== 'loopout') {
        fit -= 0.2;
        why.push('Intro oder Outro ist dafür kurz.');
      }
    } else if (key === 'reibt' || gap > 0.06) {
      fit += 0.2;
      why.push('Kurzer Wechsel, darum stören Tempo und Tonart nicht.');
    }
    if (recipe.inAt.anchor === 'drop') {
      if (drops) why.push('Beide Tracks haben einen klaren Drop.');
      else {
        fit -= 0.4;
        why.push('Es fehlt ein erkannter Drop.');
      }
    }
    if (recipe.id === 'bassswap' && gap <= 0.06 && key !== 'reibt') {
      fit += 0.1;
      why.push('Ein Bass zur Zeit hält den Mix sauber.');
    }
    if (recipe.id === 'loopout' && outro && outro.bars < 16) {
      fit += 0.25;
      why.push('Das Outro ist kurz, die Schleife verschafft dir Zeit.');
    }
    if (recipe.id === 'echo' && gap > 0.06) {
      fit += 0.2;
      why.push('Das Echo überbrückt den Temposprung.');
    }
    if (recipe.manual) fit -= 0.15;
    fit -= (recipe.level - 1) * 0.04;
    const room = totalBars(into) - inBar(into, recipe.inAt.anchor, recipe.inAt.bars) >= recipe.end / 4 && outBar(out, recipe.outAt.anchor, recipe.outAt.bars) >= 4;
    if (!room) {
      fit -= 0.5;
      why.push('Der Track ist dafür zu kurz.');
    }
    return { recipe, fit: Math.max(0, Math.min(1, fit)), reason: why.slice(0, 2).join(' ') };
  }).sort((a, b) => b.fit - a.fit);
}

/** Güte eines Songpaars, unabhängig vom Übergang. Höher ist besser. */
const pairScore = (a: TrackInfo, b: TrackInfo) => {
  const key = keyFit(a.camelot, b.camelot);
  const keyPoints = key === 'gleich' || key === 'passt' ? 1 : key === 'energie' ? 0.8 : key === null ? 0.5 : 0;
  const gap = Math.abs(tempoGap(a, b));
  const slower = b.bpm < a.bpm - 1 ? 0.15 : 0; // Sets werden eher schneller
  return keyPoints - Math.min(1.2, gap * 14) - slower;
};

/** Reihenfolge vorschlagen: bis 8 Tracks exakt, darüber der jeweils beste Nachbar */
export function orderSet<T extends TrackInfo>(tracks: T[]): T[] {
  if (tracks.length < 3) return [...tracks];
  let best: T[] = [];
  let bestScore = -Infinity;
  if (tracks.length <= 8) {
    const walk = (path: T[], rest: T[], score: number) => {
      if (!rest.length) {
        if (score > bestScore) [best, bestScore] = [path, score];
        return;
      }
      rest.forEach((t, i) => {
        const last = path[path.length - 1];
        walk([...path, t], [...rest.slice(0, i), ...rest.slice(i + 1)], score + (last ? pairScore(last, t) : -t.bpm / 1000));
      });
    };
    walk([], tracks, 0);
    return best;
  }
  const rest = [...tracks].sort((a, b) => a.bpm - b.bpm);
  best = [rest.shift()!];
  while (rest.length) {
    const last = best[best.length - 1]!;
    rest.sort((a, b) => pairScore(last, b) - pairScore(last, a));
    best.push(rest.shift()!);
  }
  return best;
}
