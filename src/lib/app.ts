import { Engine, type DeckId } from './audio/engine';
import type { PlannedTransition } from './game/chart';
import type { ControlId, DeckControl, DeviceModel } from './game/controls';
import type { Difficulty } from './game/judge';
import { Library } from './library';
import { MidiManager, type MidiStatus } from './midi/manager';
import type { MidiAction } from './midi/profiles';
import type { HighwayView } from './ui/highway';
import { $, $$ } from './ui/dom';
import { rise, wipe } from './ui/motion';
import { controllerView } from './views/controller';
import { learnView } from './views/learn';
import { mixView } from './views/mix';
import { playView } from './views/play';
import { readyView } from './views/ready';
import { setView } from './views/set';
import { songsView } from './views/songs';

export interface Settings {
  difficulty: Difficulty;
  speed: number;
  view: HighwayView;
  device: DeviceModel;
  /** Ausgleich in Millisekunden, positiv = Ton kommt später an als berechnet */
  offset: number;
}

/** Was als Nächstes gespielt wird */
export interface Program {
  plan: PlannedTransition[];
  title: string;
  /** Schlüssel für den Bestwert */
  key: string;
  lesson?: number;
  back: Route;
}

export type Route = 'lernen' | 'mixen' | 'set' | 'songs' | 'controller' | 'bereit' | 'spiel';
export type View = (root: HTMLElement, app: App) => (() => void) | void;

const VIEWS: Record<Route, View> = { lernen: learnView, mixen: mixView, set: setView, songs: songsView, controller: controllerView, bereit: readyView, spiel: playView };
const ORDER: Route[] = ['lernen', 'mixen', 'set', 'songs', 'controller', 'bereit', 'spiel'];

/** Kleine Merkhilfe im Browser. Fehlt der Speicher, läuft alles mit Standardwerten. */
export const memory = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(`eins.${key}`);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(`eins.${key}`, JSON.stringify(value));
    } catch {
      // Speicher gesperrt: Einstellungen gelten nur für diese Sitzung
    }
  },
};

export type InputListener = (id: ControlId | `${DeckId}.${DeckControl | 'cue' | 'headphone' | 'load'}`, value: number | boolean, time: number) => void;
export type TurnListener = (deck: DeckId, ticks: number, touched: boolean, time: number) => void;

export class App {
  readonly library = new Library();
  readonly midi: MidiManager;
  settings: Settings = { difficulty: 'locker', speed: 1, view: 'platte', device: 'ddj400', offset: 0, ...memory.get<Partial<Settings>>('einstellungen', {}) };
  scores = memory.get<Record<string, { score: number; stars: number }>>('bestwerte', {});
  program: Program | null = null;
  demo = false;
  practiceFrom: number | undefined;
  /** Letzte bekannte Stellung der echten Regler */
  hardware: Partial<Record<ControlId, number>> = {};
  onInput: InputListener | null = null;
  onTurn: TurnListener | null = null;
  onMidiStatus: ((s: MidiStatus) => void) | null = null;
  private engine: Promise<Engine> | null = null;
  private touched: Record<DeckId, boolean> = { 1: false, 2: false };
  private cleanup: (() => void) | void = undefined;
  private route: Route | null = null;

  constructor(private root: HTMLElement) {
    if (this.settings.view !== 'flach') this.settings.view = 'platte';
    this.midi = new MidiManager(
      (action, time) => this.midiAction(action, time),
      (status) => {
        if (status.state === 'verbunden' && status.model) this.save({ device: status.model });
        this.onMidiStatus?.(status);
      },
    );
  }

  get connected() {
    return this.midi.status.state === 'verbunden';
  }

  private midiAction(a: MidiAction, time: number) {
    if (a.type === 'value') {
      if (a.control === 'depth') return;
      const id = (a.deck ? `${a.deck}.${a.control}` : 'crossfader') as ControlId;
      this.hardware[id] = a.value;
      this.onInput?.(id, a.value, time);
    } else if (a.type === 'button') {
      if (a.control === 'touch') this.touched[a.deck] = a.down;
      else if (a.control !== 'shift' && a.control !== 'double') this.onInput?.(`${a.deck}.${a.control}` as ControlId, a.down, time);
    } else if (a.type === 'turn') this.onTurn?.(a.deck, a.ticks, a.surface === 'teller' && this.touched[a.deck], time);
  }

  /** Erst nach einem Klick aufrufen, vorher darf der Browser keinen Ton ausgeben */
  audio() {
    this.engine ??= Engine.create().then((e) => {
      e.offset = this.settings.offset / 1000;
      return e;
    });
    return this.engine;
  }

  save(change: Partial<Settings>) {
    Object.assign(this.settings, change);
    memory.set('einstellungen', this.settings);
    if (change.offset !== undefined) void this.engine?.then((e) => (e.offset = change.offset! / 1000));
  }

  record(key: string, score: number, stars: number) {
    const best = this.scores[key];
    if (best && best.score >= score) return false;
    this.scores[key] = { score, stars };
    memory.set('bestwerte', this.scores);
    return !!best;
  }

  prepare(program: Program) {
    this.program = program;
    this.practiceFrom = undefined;
    this.demo = false;
    this.go('bereit');
  }

  go(route: Route) {
    const plain = !['bereit', 'spiel'].includes(route);
    if (plain && location.hash.slice(1) !== route) {
      location.hash = route; // hashchange zeigt die Ansicht
      return;
    }
    void this.show(route);
  }

  async show(route: Route) {
    if ((route === 'bereit' || route === 'spiel') && !this.program) route = 'lernen';
    this.cleanup?.();
    this.onInput = this.onTurn = this.onMidiStatus = null;
    const previous = $$('main', this.root).at(-1) ?? null;
    const next = document.createElement('main');
    next.className = `view view-${route}`;
    next.tabIndex = -1;
    const forward = !this.route || ORDER.indexOf(route) >= ORDER.indexOf(this.route);
    this.root.append(next);
    this.route = route;
    document.body.dataset.route = route;
    for (const link of $$<HTMLAnchorElement>('nav a')) {
      const own = link.hash.slice(1) === route || (['bereit', 'spiel'].includes(route) && link.hash.slice(1) === this.program?.back);
      if (own) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    this.cleanup = VIEWS[route](next, this);
    scrollTo(0, 0);
    if (previous) next.focus({ preventScroll: true });
    rise(next, previous ? 0.3 : 0.05);
    await wipe(next, previous, forward ? 1 : -1);
  }

  async start() {
    const fromHash = () => {
      const wanted = location.hash.slice(1) as Route;
      return ['lernen', 'mixen', 'set', 'songs', 'controller'].includes(wanted) ? wanted : 'lernen';
    };
    addEventListener('hashchange', () => void this.show(fromHash()));
    await this.library.restore();
    void this.midi.resume();
    $('.boot', this.root)?.remove();
    await this.show(fromHash());
  }
}
