import type { RecipeId } from './recipes';

export interface Lesson {
  recipe: RecipeId;
  /** Lernziel in einem Satz */
  goal: string;
  out: string;
  in: string;
}

/** Reihenfolge nach gängigen Anfängerkursen: erst zählen, dann Fader, dann EQ, zuletzt Show */
export const LESSONS: Lesson[] = [
  { recipe: 'eins', goal: 'Die Eins hören und treffen', out: 'hinterhof', in: 'kellertreppe' },
  { recipe: 'cut', goal: 'Sauber schneiden', out: 'kellertreppe', in: 'hinterhof' },
  { recipe: 'blend', goal: 'Zwei Tracks übereinanderlegen', out: 'kellertreppe', in: 'seitenlicht' },
  { recipe: 'bassswap', goal: 'Den Bass übergeben', out: 'seitenlicht', in: 'hinterhof' },
  { recipe: 'filter', goal: 'Platz schaffen mit dem Filter', out: 'hinterhof', in: 'waschkueche' },
  { recipe: 'loopout', goal: 'Zeit gewinnen mit einer Schleife', out: 'waschkueche', in: 'hinterhof' },
  { recipe: 'echo', goal: 'Aus jedem Track rauskommen', out: 'nachtbus', in: 'umspannwerk' },
  { recipe: 'beatmatch', goal: 'Tempo von Hand angleichen', out: 'hinterhof', in: 'seitenlicht' },
  { recipe: 'eqmix', goal: 'Unhörbar übergeben', out: 'hinterhof', in: 'umspannwerk' },
  { recipe: 'backspin', goal: 'Ein Ausrufezeichen setzen', out: 'umspannwerk', in: 'waschkueche' },
  { recipe: 'looproll', goal: 'Druck aufbauen vor dem Drop', out: 'kellertreppe', in: 'hinterhof' },
  { recipe: 'dropswap', goal: 'Einen Drop gegen einen anderen tauschen', out: 'hinterhof', in: 'waschkueche' },
  { recipe: 'doubledrop', goal: 'Zwei Drops auf einmal', out: 'hinterhof', in: 'umspannwerk' },
  { recipe: 'cuedrum', goal: 'Mit den Pads trommeln', out: 'seitenlicht', in: 'hinterhof' },
];

export const STAR_GOALS = [55, 75, 90] as const;
