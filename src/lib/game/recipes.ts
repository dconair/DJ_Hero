import type { DeckControl, Role } from './controls';

/** "match" steht für die Tempo-Stellung, bei der beide Decks gleich schnell laufen */
export type Target = number | 'match';

export type Step =
  /** Taste drücken */
  | { do: 'tap'; role: Role; control: DeckControl; at: number; say?: string }
  /** Regler bewegen: `dur` in Beats, 0 bis 2 Beats zählt als schneller Griff */
  | { do: 'move'; role: Role; control: DeckControl; at: number; dur: number; to: Target; say?: string }
  /** Crossfader zur Seite der Rolle */
  | { do: 'cross'; role: Role; at: number; say?: string };

export type OutAnchor = 'outro' | 'lastDrop' | 'groove';
export type InAnchor = 'start' | 'firstBass' | 'drop';

export type RecipeId =
  | 'eins' | 'cut' | 'blend' | 'bassswap' | 'beatmatch' | 'filter' | 'echo' | 'loopout' | 'eqmix'
  | 'backspin' | 'dropswap' | 'looproll' | 'doubledrop' | 'cuedrum';

export interface Recipe {
  id: RecipeId;
  name: string;
  /** Ein Satz: was passiert */
  what: string;
  /** Warum es funktioniert */
  why: string;
  /** Wofür man ihn nimmt */
  when: string;
  level: 1 | 2 | 3;
  /** Beat 0 ist die Phrasengrenze, auf der die Übergabe sitzt. Schritte davor sind negativ. */
  steps: Step[];
  /** Ende des Übergangs in Beats */
  end: number;
  start: { out: Partial<Record<DeckControl, number>>; in: Partial<Record<DeckControl, number>> };
  outAt: { anchor: OutAnchor; bars: number };
  inAt: { anchor: InAnchor; bars: number };
  /** Ohne Sync: Tempo von Hand */
  manual?: boolean;
  /** Größter Tempounterschied, bei dem der Übergang noch funktioniert */
  maxTempoGap: number;
  /** Laufen beide Tracks länger zusammen? Dann zählt die Tonart. */
  overlap: boolean;
}

const tap = (role: Role, control: DeckControl, at: number, say?: string): Step => ({ do: 'tap', role, control, at, say });
const move = (role: Role, control: DeckControl, at: number, dur: number, to: Target, say?: string): Step => ({ do: 'move', role, control, at, dur, to, say });

export const RECIPES: Recipe[] = [
  {
    id: 'eins', name: 'Auf die Eins', level: 1,
    what: 'Du startest den zweiten Track genau auf der ersten Zählzeit.',
    why: 'Clubmusik denkt in Blöcken aus 8 Takten. Startet der neue Track auf der Eins eines Blocks, laufen beide Songs in derselben Phase.',
    when: 'Grundlage für alles andere.',
    start: { out: { fader: 1 }, in: { fader: 1, low: 0 } },
    steps: [
      tap('in', 'play', 0, 'Play auf die Eins'), tap('in', 'play', 32, 'Noch mal auf die Eins'),
      tap('in', 'play', 64, 'Und wieder'), tap('in', 'play', 96, 'Letztes Mal'),
    ],
    end: 112, outAt: { anchor: 'groove', bars: 0 }, inAt: { anchor: 'start', bars: 0 }, maxTempoGap: 0.08, overlap: false,
  },
  {
    id: 'cut', name: 'Cut', level: 1,
    what: 'Harter Schnitt: Auf der Eins ist der alte Track weg und der neue da.',
    why: 'Der Schnitt wirkt sauber, weil er genau dort sitzt, wo das Ohr ohnehin etwas Neues erwartet.',
    when: 'Hip-Hop, Pop, große Energiesprünge, Tracks mit verschiedener Tonart.',
    start: { out: { fader: 1 }, in: { fader: 1 } },
    steps: [tap('in', 'play', 0, 'Play und Fader zu'), move('out', 'fader', -0.5, 1, 0)],
    end: 16, outAt: { anchor: 'outro', bars: 0 }, inAt: { anchor: 'firstBass', bars: 0 }, maxTempoGap: 0.2, overlap: false,
  },
  {
    id: 'blend', name: 'Fader-Blend', level: 1,
    what: 'Du ziehst den neuen Track über 8 Takte rein und danach den alten über 8 Takte raus.',
    why: 'Intro und Outro bestehen fast nur aus Drums. Deshalb kommen sich die beiden nicht in die Quere.',
    when: 'House und Techno, wenn beide Tracks lange Intros und Outros haben.',
    start: { out: { fader: 1 }, in: { fader: 0 } },
    steps: [
      tap('in', 'play', 0, 'Play auf die Eins'),
      move('in', 'fader', 0, 32, 1, 'Neuen Track langsam hochziehen'),
      move('out', 'fader', 32, 32, 0, 'Alten Track langsam rausziehen'),
    ],
    end: 72, outAt: { anchor: 'outro', bars: 0 }, inAt: { anchor: 'start', bars: 0 }, maxTempoGap: 0.06, overlap: true,
  },
  {
    id: 'bassswap', name: 'Bass-Swap', level: 1,
    what: 'Der neue Track kommt ohne Bass rein. Auf der Eins tauschst du die Bässe mit einem Griff.',
    why: 'Zwei Bässe gleichzeitig klingen matschig. Es darf immer nur einer den Keller haben.',
    when: 'Der Standard für House, Tech House und Techno.',
    start: { out: { fader: 1 }, in: { fader: 0, low: 0 } },
    steps: [
      tap('in', 'play', 0, 'Play auf die Eins'),
      move('in', 'fader', 0, 24, 1, 'Neuen Track ohne Bass reinholen'),
      move('out', 'low', 31.5, 1, 0, 'Bässe tauschen'),
      move('in', 'low', 31.5, 1, 0.5),
      move('out', 'fader', 32, 32, 0, 'Alten Track rausziehen'),
    ],
    end: 72, outAt: { anchor: 'lastDrop', bars: 0 }, inAt: { anchor: 'firstBass', bars: -8 }, maxTempoGap: 0.06, overlap: true,
  },
  {
    id: 'beatmatch', name: 'Beatmatching von Hand', level: 2, manual: true,
    what: 'Ohne Sync: Tempo mit dem Schieber angleichen, dann mit dem Jogwheel auf der Eins halten.',
    why: 'Der Schieber behebt das Auseinanderlaufen. Das Jogwheel verschiebt nur die Position.',
    when: 'Wenn Sync versagt oder du nach Gehör spielen willst.',
    start: { out: { fader: 1 }, in: { fader: 1, low: 0, tempo: 0.5 } },
    steps: [
      move('in', 'tempo', -16, 12, 'match', 'Tempo angleichen'),
      tap('in', 'play', 0, 'Play auf die Eins'),
    ],
    end: 64, outAt: { anchor: 'groove', bars: 0 }, inAt: { anchor: 'start', bars: 0 }, maxTempoGap: 0.055, overlap: true,
  },
  {
    id: 'filter', name: 'Filter-Fahrt', level: 2,
    what: 'Du drehst dem alten Track mit dem Filter den Bass weg, bis nur noch Höhen übrig sind.',
    why: 'Der Filter nimmt zuerst den Bass. So macht der alte Track Platz, ohne leiser zu wirken.',
    when: 'Für Spannung vor einem neuen Groove, in fast jedem Genre.',
    start: { out: { fader: 1 }, in: { fader: 0 } },
    steps: [
      tap('in', 'play', 0, 'Play auf die Eins'),
      move('in', 'fader', 0, 24, 1, 'Neuen Track hochziehen'),
      move('out', 'filter', 0, 31, 0.92, 'Filter nach rechts drehen'),
      move('out', 'fader', 31.5, 1, 0, 'Alten Track zu'),
    ],
    end: 48, outAt: { anchor: 'outro', bars: -8 }, inAt: { anchor: 'firstBass', bars: -8 }, maxTempoGap: 0.06, overlap: true,
  },
  {
    id: 'echo', name: 'Echo-Out', level: 2,
    what: 'Echo an, Fader zu, die Fahne klingt aus. Dann startet der neue Track.',
    why: 'Das Echo füllt die Lücke. Tempo und Tonart des neuen Tracks sind dadurch fast egal.',
    when: 'Bei Tempo- oder Genrewechsel, oder als Rettung.',
    start: { out: { fader: 1 }, in: { fader: 1 } },
    steps: [
      tap('out', 'echo', -8, 'Echo an'),
      move('out', 'fader', -4.5, 1, 0, 'Fader zu'),
      tap('in', 'play', 0, 'Play auf die Eins'),
    ],
    end: 16, outAt: { anchor: 'outro', bars: 0 }, inAt: { anchor: 'firstBass', bars: 0 }, maxTempoGap: 1, overlap: false,
  },
  {
    id: 'loopout', name: 'Loop-Out', level: 2,
    what: 'Du hältst den alten Track in einer 4-Beat-Schleife fest und mischst in Ruhe.',
    why: 'Die Schleife verlängert das Outro, so lange du willst. Kein Zeitdruck mehr.',
    when: 'Wenn das Outro zu kurz ist oder plötzlich endet.',
    start: { out: { fader: 1 }, in: { fader: 0, low: 0 } },
    steps: [
      tap('out', 'loop', 0, 'Loop an und Play'), tap('in', 'play', 0),
      move('in', 'fader', 0, 24, 1, 'Neuen Track reinholen'),
      move('out', 'low', 31.5, 1, 0, 'Bässe tauschen'), move('in', 'low', 31.5, 1, 0.5),
      move('out', 'fader', 32, 16, 0, 'Loop rausziehen'),
    ],
    end: 56, outAt: { anchor: 'outro', bars: 4 }, inAt: { anchor: 'firstBass', bars: -8 }, maxTempoGap: 0.06, overlap: true,
  },
  {
    id: 'eqmix', name: 'EQ-Mix', level: 2,
    what: 'Du übergibst erst die Höhen, dann den Bass. Die Fader kommen zuletzt.',
    why: 'Jeder Frequenzbereich gehört immer nur einem Track. Der Wechsel ist kaum zu hören.',
    when: 'Für lange, unauffällige Übergänge im Techno und Minimal.',
    start: { out: { fader: 1 }, in: { fader: 1, low: 0, high: 0 } },
    steps: [
      tap('in', 'play', 0, 'Play auf die Eins'),
      move('in', 'high', 0, 16, 0.5, 'Neue Höhen rein'),
      move('out', 'high', 16, 12, 0.1, 'Alte Höhen raus'),
      move('out', 'low', 31.5, 1, 0, 'Bässe tauschen'), move('in', 'low', 31.5, 1, 0.5),
      move('out', 'fader', 40, 24, 0, 'Alten Track rausziehen'),
    ],
    end: 72, outAt: { anchor: 'lastDrop', bars: 0 }, inAt: { anchor: 'firstBass', bars: -8 }, maxTempoGap: 0.06, overlap: true,
  },
  {
    id: 'backspin', name: 'Backspin', level: 2,
    what: 'Du reißt den alten Track rückwärts weg und startest den neuen auf der Eins.',
    why: 'Das Zurückdrehen kündigt den Wechsel an. Danach darf alles kommen.',
    when: 'Als Ausrufezeichen, höchstens ein- oder zweimal pro Set.',
    start: { out: { fader: 1 }, in: { fader: 1 } },
    steps: [
      tap('out', 'jog', -2, 'Jogwheel zurückreißen'),
      tap('in', 'play', 0, 'Play, alter Fader zu'), move('out', 'fader', -0.5, 1, 0),
    ],
    end: 16, outAt: { anchor: 'outro', bars: 0 }, inAt: { anchor: 'drop', bars: 0 }, maxTempoGap: 1, overlap: false,
  },
  {
    id: 'dropswap', name: 'Drop-Swap', level: 3,
    what: 'Beide Build-ups laufen gleich. Zum Drop reißt du den Crossfader rüber, dann kurz zurück.',
    why: 'Alle erwarten den Drop des ersten Tracks und bekommen einen anderen. Das ist der Showeffekt schneller Tech-House-Sets.',
    when: 'Wenn beide Tracks einen klaren Drop haben und ähnlich schnell sind.',
    start: { out: { fader: 1 }, in: { fader: 1 } },
    steps: [
      tap('in', 'play', -32, 'Zweiten Track stumm mitstarten'),
      { do: 'cross', role: 'in', at: -0.5, say: 'Drop: Crossfader rüber' },
      { do: 'cross', role: 'out', at: 27.5, say: 'Kurz zurück' },
      { do: 'cross', role: 'in', at: 31.5, say: 'Und wieder rüber' },
    ],
    end: 48, outAt: { anchor: 'lastDrop', bars: 0 }, inAt: { anchor: 'drop', bars: 0 }, maxTempoGap: 0.05, overlap: false,
  },
  {
    id: 'looproll', name: 'Loop-Roll in den Drop', level: 3,
    what: 'Du loopst das Ende des Build-ups und halbierst die Schleife, bis der neue Drop einschlägt.',
    why: 'Immer kürzere Schleifen bauen Druck auf. Der Drop löst ihn.',
    when: 'Um einen Drop größer zu machen, als er ist.',
    start: { out: { fader: 1 }, in: { fader: 1 } },
    steps: [
      tap('out', 'loop', -16, 'Loop an'), tap('out', 'halve', -8, 'Halbieren'), tap('out', 'halve', -4, 'Halbieren'), tap('out', 'halve', -2, 'Halbieren'),
      tap('in', 'play', 0, 'Drop: Play, alter Fader zu'), move('out', 'fader', -0.5, 1, 0),
    ],
    end: 16, outAt: { anchor: 'lastDrop', bars: 0 }, inAt: { anchor: 'drop', bars: 0 }, maxTempoGap: 0.12, overlap: false,
  },
  {
    id: 'doubledrop', name: 'Double Drop', level: 3,
    what: 'Beide Tracks droppen gleichzeitig. Den Bass bekommt erst der alte, dann der neue.',
    why: 'Zwei Drops übereinander klingen riesig, aber nur mit einem Bass und passender Tonart.',
    when: 'Höhepunkt eines Sets, bei gleicher oder benachbarter Tonart.',
    start: { out: { fader: 1 }, in: { fader: 0, low: 0 } },
    steps: [
      tap('in', 'play', -32, 'Zweiten Track mitstarten'),
      move('in', 'fader', -32, 28, 1, 'Ohne Bass hochziehen'),
      move('out', 'low', 31.5, 1, 0, 'Bässe tauschen'), move('in', 'low', 31.5, 1, 0.5),
      move('out', 'fader', 32, 24, 0, 'Alten Track rausziehen'),
    ],
    end: 64, outAt: { anchor: 'lastDrop', bars: 0 }, inAt: { anchor: 'drop', bars: 0 }, maxTempoGap: 0.05, overlap: true,
  },
  {
    id: 'cuedrum', name: 'Cue-Drumming', level: 3,
    what: 'Du trommelst mit den Pads auf dem neuen Track und lässt ihn auf Pad 4 droppen.',
    why: 'Pad 1 liegt auf der Kick, Pad 2 auf der Clap. So wird der Controller zum Instrument.',
    when: 'Als Showeinlage über einem Build-up.',
    start: { out: { fader: 1 }, in: { fader: 1 } },
    steps: [
      ...([[-16, 1], [-14, 2], [-12, 1], [-10, 2], [-8, 1], [-7, 1], [-6, 2], [-4, 1], [-3, 1], [-2, 2], [-1, 2]] as const).map(([at, pad], i) =>
        tap('in', `pad${pad}`, at, i === 0 ? 'Kick auf Pad 1, Clap auf Pad 2' : i === 4 ? 'Dichter werden' : undefined)),
      tap('in', 'pad4', 0, 'Pad 4: Drop'), move('out', 'fader', -0.5, 1, 0),
    ],
    end: 16, outAt: { anchor: 'lastDrop', bars: 0 }, inAt: { anchor: 'drop', bars: 0 }, maxTempoGap: 0.12, overlap: false,
  },
];

export const recipe = (id: RecipeId) => {
  const found = RECIPES.find((r) => r.id === id);
  if (!found) throw new Error(`Unbekannter Übergang: ${id}`);
  return found;
};
