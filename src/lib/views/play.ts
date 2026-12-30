import type { App, View } from '../app';
import type { DeckId } from '../audio/engine';
import { crossGain, faderGain } from '../audio/engine';
import { buildChart, isTapLane, laneLabel, segmentAt, type Chart } from '../game/chart';
import { CONTROLS, deviceName, splitControl, type ControlId } from '../game/controls';
import { LESSONS } from '../game/curriculum';
import type { JudgeEvent, Report } from '../game/judge';
import { recipe } from '../game/recipes';
import { Session } from '../game/session';
import { sectionAt, type TrackAudio, type Waveform } from '../music/types';
import { $, $$, esc, number } from '../ui/dom';
import { disc, glyph, stars, updateGlyph } from '../ui/glyphs';
import { Highway } from '../ui/highway';
import { Scene } from '../ui/scene';
import { countUp, growBars, reducedMotion, rise } from '../ui/motion';
import { barText, sheet } from '../ui/sheet';

/** Tastaturspalten: oben öffnet, unten schließt. Beschriftung für deutsche Tastaturen. */
const KEYS: [up: string, down: string, label: [string, string]][] = [
  ['KeyQ', 'KeyA', ['Q', 'A']], ['KeyW', 'KeyS', ['W', 'S']], ['KeyE', 'KeyD', ['E', 'D']], ['KeyR', 'KeyF', ['R', 'F']],
  ['KeyT', 'KeyG', ['T', 'G']], ['KeyY', 'KeyH', ['Z', 'H']], ['KeyU', 'KeyJ', ['U', 'J']], ['KeyI', 'KeyK', ['I', 'K']],
];

export const playView: View = (root, app) => {
  let stop = runGame(root, app);
  return () => stop();

  function runGame(host: HTMLElement, a: App): () => void {
    const program = a.program!;
    const chart = buildChart(program.plan);
    let session: Session | null = null;
    let frame = 0;
    let alive = true;
    const quiet = reducedMotion();
    const columns = chart.lanes.length;

    host.innerHTML = `
      <div class="stage is-${a.settings.view === 'flach' ? 'flach' : 'platte'}" style="--n:${columns}">
        ${a.settings.view === 'flach' ? '<div class="tint"></div>' : ''}
        <header class="hud">
          <div class="hud-track" data-deck="1"></div>
          <div class="hud-call" role="status" aria-live="off"><strong></strong><b></b></div>
          <div class="hud-track" data-deck="2"></div>
        </header>
        <div class="phase" aria-hidden="true"><div class="dots" data-row="1">${'<i></i>'.repeat(32)}</div><div class="dots" data-row="2">${'<i></i>'.repeat(32)}</div></div>
        <canvas aria-hidden="true"></canvas>
        <div class="lanes">${chart.lanes.map((lane, i) => {
          const { control } = splitControl(lane);
          const tap = isTapLane(lane);
          const keys = KEYS[i]?.[2];
          const inner = `${glyph(lane)}<span><strong>${esc(laneLabel(lane)).replace(/ (?=\d)/, '&nbsp;')}</strong><small>${esc(deviceName(control, a.settings.device)).replace('/', '/<wbr>')}</small>${keys && !a.connected ? `<kbd>${tap ? keys[0] : `${keys[0]} ${keys[1]}`}</kbd>` : ''}</span>`;
          return `<div class="lane" data-lane="${lane}">${tap
            ? `<button class="foot" type="button">${inner}</button>`
            : `<div class="foot" role="slider" tabindex="0" aria-label="${esc(laneLabel(lane))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50">${inner}</div>`}</div>`;
        }).join('')}</div>
        <footer class="hud-foot">
          <p class="streak" aria-hidden="true">${a.demo ? '' : 'Serie <b>0</b>'}</p>
          ${chart.manual && !a.demo ? '<div class="nudges"><button class="btn btn-line" data-nudge="-1">Bremsen</button><button class="btn btn-line" data-nudge="1">Anschieben</button></div>' : ''}
          <div class="hud-buttons">${a.demo ? '<button class="btn" id="selbst">Selbst spielen</button>' : ''}<button class="btn btn-line" id="pause">Pause</button></div>
          <p class="live" aria-hidden="true">${a.demo ? '' : '<b>100</b> %'}</p>
        </footer>
        <p class="visually-hidden" aria-live="assertive" id="ansage"></p>
        <div class="overlay" hidden><div><h2>Pause</h2><button class="btn" id="weiter">Weiterspielen</button><button class="btn btn-line" id="neu">Neu starten</button><button class="btn btn-line" id="ende">Beenden</button></div></div>
      </div>`;

    const stage = $('.stage', host);
    const canvas = $<HTMLCanvasElement>('canvas', host);
    const lanesBox = $('.lanes', host);
    const field = host.querySelector<HTMLElement>('.tint');
    const call = $('.hud-call', host);
    const [callText, callCount] = [$('strong', call), $('b', call)];
    const rows = [$('[data-row="1"]', host), $('[data-row="2"]', host)] as const;
    const dots = rows.map((r) => $$('i', r));
    const waves = new Map<string, Waveform>();
    const highway = new Highway(canvas, chart, waves, quiet);
    let scene: Scene | null = a.settings.view === 'flach' ? null : new Scene(stage, quiet, a.settings.view === 'show');
    if (scene && !scene.ok) {
      scene.dispose(); // ohne WebGL bleibt die flache Bahn
      scene = null;
      stage.className = 'stage is-flach';
    }
    highway.view = scene ? a.settings.view : 'flach';
    const feet = new Map(chart.lanes.map((l) => [l, $(`[data-lane="${l}"] .foot`, host)]));
    const shown = new Map<ControlId, number>();

    const layout = () => {
      const g = highway.resize($('.phase', host).getBoundingClientRect().bottom - stage.getBoundingClientRect().top, 60 + (feet.get(chart.lanes[0]!) as HTMLElement).offsetHeight);
      scene?.resize(g);
      const { plate } = highway;
      stage.style.setProperty('--plate-left', `${plate.left}px`);
      stage.style.setProperty('--plate-width', `${plate.width}px`);
    };
    const watcher = new ResizeObserver(layout);
    watcher.observe(canvas);

    const judged = (e: JudgeEvent) => {
      const ms = e.offsetMs;
      const text = e.grade === 'perfekt' ? 'Perfekt' : ms === null ? (e.grade === 'daneben' ? (isTapLane(e.lane) ? 'Verpasst' : 'Daneben') : e.grade === 'gut' ? 'Gut' : 'Knapp') : e.grade === 'gut' ? 'Gut' : ms > 0 ? 'Zu spät' : 'Zu früh';
      const bad = e.grade === 'daneben' || e.grade === 'knapp';
      highway.popup(e.lane, text, bad, e.beat);
      scene?.hit(highway.laneX(e.lane), bad);
      if (e.lane.endsWith('.jog') && !bad) spinBack = performance.now();
      if (session && !a.demo) {
        $('.streak b', host).textContent = String(session.judge.streak);
        $('.live b', host).textContent = String(Math.round(session.judge.running * 100));
      }
    };

    let shownDecks = '';
    const drawHud = (beat: number) => {
      const segments = ([1, 2] as const).map((d) => segmentAt(chart, d, beat));
      const id = segments.map((s) => s?.track.id).join();
      if (id !== shownDecks) {
        shownDecks = id;
        segments.forEach((s, i) => {
          if (s) $(`[data-deck="${i + 1}"]`, host).innerHTML = `<strong>${esc(s.track.title)}</strong><span>${number(s.track.bpm)} BPM, ${esc(s.track.camelot)}</span>`;
        });
        stage.style.setProperty('--a', segments[0]?.track.color ?? '#ddd');
        stage.style.setProperty('--b', segments[1]?.track.color ?? '#ddd');
      }
      const next = chart.cues.find((c) => c.beat > beat - 0.5);
      const last = chart.cues.findLast((c) => c.beat <= beat - 0.5);
      let text = '';
      let count = '';
      if (next && (next.beat - beat <= 12 || !last)) {
        const left = next.beat - beat;
        text = next.text;
        count = left <= 0.35 ? 'Jetzt' : left <= 4 ? String(Math.ceil(left - 0.0001)) : `in ${Math.ceil(left / 4)} Takten`;
      } else if (last) text = last.text;
      if (callText.textContent !== text) callText.textContent = text;
      if (callCount.textContent !== count) callCount.textContent = count;
      call.classList.toggle('is-now', count === 'Jetzt');
    };

    let lastDots = '';
    const drawPhase = (beat: number, s: Session) => {
      const t = chart.transitions.findLast((x) => beat >= x.from) ?? chart.transitions[0]!;
      const seg = { 1: segmentAt(chart, 1, beat), 2: segmentAt(chart, 2, beat) };
      const count = (deck: DeckId) => {
        const tb = s.trackBeat(deck);
        const base = seg[deck];
        if (tb === null || !base) return null;
        // Phrasenzählung des Tracks selbst: So sieht man, wenn die Blöcke nicht übereinanderliegen
        const origin = base.trackBeat + (t.beat - base.beat);
        return (((tb - origin) % 32) + 32) % 32;
      };
      const counts = [count(1), count(2)];
      const mark = counts.map((c) => (c === null ? -1 : Math.floor(c))).join();
      if (mark !== lastDots) {
        lastDots = mark;
        dots.forEach((row, r) => row.forEach((dot, i) => (dot.className = counts[r] === null ? '' : i < Math.floor(counts[r]!) ? 'is-past' : i === Math.floor(counts[r]!) ? 'is-now' : '')));
        rows.forEach((row, r) => row.classList.toggle('is-off', counts[r] === null));
      }
      const offset = s.phaseOffset ?? 0;
      rows[1].style.transform = `translateX(${(-offset * 100) / 32}%)`;
      rows[1].classList.toggle('is-loose', Math.abs(offset) * (60_000 / s.clock.bpmAt(beat)) > 45);
    };

    const loop = () => {
      if (!alive) return;
      frame = requestAnimationFrame(loop);
      const s = session;
      if (!s || s.paused) return;
      s.tick();
      if (!alive) return;
      const beat = s.beat();
      moveKeys();
      if (a.connected && !a.demo) {
        for (const lane of chart.lanes) {
          if (!isTapLane(lane)) continue;
          const soon = chart.taps.some((t) => t.lane === lane && t.beat - beat < 4 && t.beat - beat > -0.2);
          if (soon === lit.has(lane)) continue;
          if (soon) lit.add(lane);
          else lit.delete(lane);
          a.midi.light(lane, soon);
        }
      }
      const trackBeats = { 1: s.trackBeat(1), 2: s.trackBeat(2) };
      const loud = (deck: DeckId) => (trackBeats[deck] === null ? 0 : faderGain(s.values[`${deck}.fader`] ?? 1) * crossGain(s.values.crossfader ?? 0.5, deck));
      const [l1, l2] = [loud(1), loud(2)];
      const target = l1 + l2 < 0.02 ? share : l2 / (l1 + l2);
      share += (target - share) * (quiet ? 1 : 0.16);
      if (field) field.style.transform = `translateX(${(1 - share) * 100}%)`;
      if (scene) drawScene(beat, s);
      highway.draw({ beat, values: s.values, trackBeats, live: (lane) => (a.demo ? null : s.judge.liveGrade(lane, beat, s.values[lane] ?? 0.5)) });
      drawHud(beat);
      drawPhase(beat, s);
      for (const lane of chart.lanes) {
        const v = s.values[lane];
        if (v === undefined || shown.get(lane) === v) continue;
        shown.set(lane, v);
        const foot = feet.get(lane)!;
        updateGlyph(foot, lane, v);
        if (!isTapLane(lane)) foot.setAttribute('aria-valuenow', String(Math.round(v * 100)));
      }
    };
    const lit = new Set<ControlId>();
    let share = 0;
    let hype = 0.35;
    let spinBack = 0;

    /** Lichtwand folgt dem, was wirklich zu hören ist. Die Crowd folgt der Leistung. */
    const drawScene = (beat: number, s: Session) => {
      const heard = ([1, 2] as const).map((deck) => {
        const seg = segmentAt(chart, deck, beat);
        const tb = s.trackBeat(deck);
        const wave = seg && waves.get(seg.track.id);
        return { seg, tb, wave, section: seg && tb !== null ? sectionAt(seg.track, Math.floor(tb / 4)) : undefined };
      });
      const level = (back: number) => {
        let sum = 0;
        heard.forEach(({ tb, wave }, i) => {
          if (tb === null || !wave) return;
          const at = Math.floor((tb - back) * wave.perBeat);
          sum += (i ? share : 1 - share) * ((wave.low[at] ?? 0) * 0.72 + (wave.mid[at] ?? 0) * 0.4) / 255;
        });
        return Math.min(1, sum);
      };
      const energy = heard.reduce((sum, x, i) => sum + (x.section?.energy ?? 0) * (i ? share : 1 - share), 0);
      const form = a.demo ? 0.85 : Math.min(1, 0.12 + s.judge.running * 0.42 + Math.min(s.judge.streak, 8) * 0.06);
      hype += (form * (0.55 + 0.45 * energy) - hype) * 0.03;
      const t = spinBack ? (performance.now() - spinBack) / 1100 : 1;
      const names = heard.map((x) => x.seg?.track);
      scene!.draw({
        beat: beat + (t < 1 ? 46 * (1 - (1 - t) ** 3) * (1 - t) : 0),
        colors: [names[0]?.color ?? '#888888', names[1]?.color ?? '#888888'], titles: [names[0]?.title ?? '', names[1]?.title ?? ''],
        share, level, hype, energy,
      });
    };

    const press = (lane: ControlId, time?: number) => {
      session?.press(lane, time);
      const foot = feet.get(lane);
      if (!foot) return;
      foot.classList.add('is-down');
      setTimeout(() => foot.classList.remove('is-down'), 110);
    };

    // Maus und Touch: Marker in der Bahn verschieben, Tasten überall in der Spalte drücken
    const drags = new Map<number, { lane: ControlId; x: number; value: number; width: number }>();
    lanesBox.addEventListener('pointerdown', (e) => {
      const el = (e.target as Element).closest<HTMLElement>('.lane');
      if (!el) return;
      const lane = el.dataset.lane as ControlId;
      if (isTapLane(lane)) {
        e.preventDefault();
        return press(lane, e.timeStamp);
      }
      el.setPointerCapture(e.pointerId);
      drags.set(e.pointerId, { lane, x: e.clientX, value: session?.values[lane] ?? 0.5, width: el.clientWidth * 0.8 });
    });
    lanesBox.addEventListener('pointermove', (e) => {
      const d = drags.get(e.pointerId);
      if (d) session?.move(d.lane, d.value + (e.clientX - d.x) / d.width);
    });
    const release = (e: PointerEvent) => drags.delete(e.pointerId);
    lanesBox.addEventListener('pointerup', release);
    lanesBox.addEventListener('pointercancel', release);

    // Tastatur
    const held = new Map<string, { lane: ControlId; dir: 1 | -1; since: number }>();
    const glides = new Map<ControlId, { from: number; to: number; since: number }>();
    const moveKeys = () => {
      const now = performance.now();
      for (const h of held.values()) {
        if (glides.has(h.lane)) continue;
        const t = (now - h.since) / 1000;
        const speed = 0.14 + 4.2 * Math.max(0, t - 0.12);
        session!.move(h.lane, (session!.values[h.lane] ?? 0.5) + (h.dir * speed) / 60);
      }
      for (const [lane, g] of glides) {
        const t = Math.min(1, (now - g.since) / 110);
        session!.move(lane, g.from + (g.to - g.from) * t);
        if (t === 1) glides.delete(lane);
      }
    };
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyP') return void toggle();
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !session || session.paused) return;
      if (e.code === 'Space') {
        const lane = chart.lanes.find((l) => l.endsWith('.play') || l.endsWith('.pad4'));
        if (lane && !(e.target as Element).closest('button:not(.foot)')) {
          e.preventDefault();
          press(lane, e.timeStamp);
        }
        return;
      }
      if (chart.manual && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) return nudge(e.code === 'ArrowLeft' ? -1 : 1);
      const i = KEYS.findIndex((k) => k[0] === e.code || k[1] === e.code);
      const lane = chart.lanes[i];
      if (!lane) return;
      e.preventDefault();
      if (isTapLane(lane)) return press(lane, e.timeStamp);
      const dir = KEYS[i]![0] === e.code ? 1 : -1;
      const beat = session.beat();
      // Schneller Griff in Reichweite: Ein Tastendruck zieht den Regler ganz durch
      const quick = chart.moves.find((m) => m.lane === lane && m.quick && Math.abs(m.beat + m.dur / 2 - beat) < 2 && Math.sign(m.to - m.from) === dir);
      if (quick) glides.set(lane, { from: session.values[lane] ?? 0.5, to: quick.to, since: performance.now() });
      else held.set(e.code, { lane, dir, since: performance.now() });
    };
    const up = (e: KeyboardEvent) => held.delete(e.code);
    const blur = () => held.clear();
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    addEventListener('blur', blur);

    let nudgeTimer: ReturnType<typeof setTimeout> | undefined;
    const nudge = (dir: number, strength = 0.045) => {
      const deck = chart.transitions[0]!.in;
      session?.nudge(deck, dir * strength);
      clearTimeout(nudgeTimer);
      nudgeTimer = setTimeout(() => session?.nudge(deck, 0), 90);
    };
    for (const b of $$<HTMLButtonElement>('[data-nudge]', host)) b.onclick = () => nudge(Number(b.dataset.nudge));

    // Controller
    const spins: Record<DeckId, { ticks: number; time: number }> = { 1: { ticks: 0, time: 0 }, 2: { ticks: 0, time: 0 } };
    a.onInput = (id, value, time) => {
      if (typeof value === 'number') return session?.move(id as ControlId, value);
      const control = id.slice(2);
      if (control === 'headphone' && value) return;
      if (!value) return;
      // Der FX-Schalter wählt den Kanal am Gerät, gemeint ist immer die Echo-Note im Chart
      const lane = control === 'echo' ? chart.lanes.find((l) => l.endsWith('.echo')) : (id as ControlId);
      if (lane && chart.lanes.includes(lane)) press(lane, time);
    };
    a.onTurn = (deck, ticks, touched, time) => {
      if (!touched) {
        if (chart.manual) nudge(Math.sign(ticks), Math.min(0.09, Math.abs(ticks) * 0.012));
        return;
      }
      const s = spins[deck];
      if (time - s.time > 160 || ticks > 0) s.ticks = 0;
      s.time = time;
      s.ticks += Math.min(0, ticks);
      if (s.ticks < -45) {
        s.ticks = 0;
        const lane = `${deck}.jog` as ControlId;
        if (chart.lanes.includes(lane)) press(lane, time);
      }
    };

    const overlay = $('.overlay', host);
    const toggle = async () => {
      if (!session) return;
      if (session.paused) {
        overlay.hidden = true;
        await session.resume();
      } else {
        await session.pause();
        overlay.hidden = false;
        $('#weiter', host).focus();
      }
    };
    const hidden = () => {
      if (document.hidden && session && !session.paused) void toggle();
    };
    document.addEventListener('visibilitychange', hidden);
    $('#pause', host).onclick = () => void toggle();
    $('#weiter', host).onclick = () => void toggle();
    const restart = (demo: boolean) => {
      a.demo = demo;
      end();
      stop = runGame(host, a);
    };
    $('#neu', host).onclick = () => restart(a.demo);
    $('#ende', host).onclick = () => a.go('bereit');
    const self = host.querySelector<HTMLButtonElement>('#selbst');
    if (self) self.onclick = () => restart(false);

    const end = () => {
      alive = false;
      cancelAnimationFrame(frame);
      clearTimeout(nudgeTimer);
      session?.stop();
      watcher.disconnect();
      scene?.dispose();
      for (const lane of lit) a.midi.light(lane, false);
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      removeEventListener('blur', blur);
      document.removeEventListener('visibilitychange', hidden);
      a.onInput = a.onTurn = null;
    };

    void (async () => {
      const tracks = [...new Map(program.plan.flatMap((p) => [p.out, p.in]).map((t) => [t.id, t])).values()];
      const [engine, ...audio] = await Promise.all([a.audio(), ...tracks.map((t) => a.library.load(t))]);
      if (!alive) return;
      const map = new Map<string, TrackAudio>(tracks.map((t, i) => [t.id, audio[i]!]));
      for (const [id, x] of map) waves.set(id, x.waveform);
      session = new Session(engine, chart, map, {
        difficulty: a.settings.difficulty, speed: a.settings.speed, demo: a.demo, from: a.practiceFrom,
        onJudge: judged,
        onEnd: (report) => {
          if (!alive) return;
          end();
          showReport(host, a, chart, report, restart);
          stop = () => (a.onInput = null);
        },
      });
      (globalThis as { __session?: Session }).__session = session; // Zugriff für automatische Tests
      layout();
      await session.start();
      loop();
    })().catch((e: Error) => {
      host.innerHTML = `<section class="page page-top"><h1>Der Übergang startet nicht</h1><p>${esc(e.message)}</p><button class="btn" id="zurueck">Zurück</button></section>`;
      $('#zurueck', host).onclick = () => a.go(program.back);
    });
    return end;
  }
};

const VERDICT = ['Noch wacklig. Nimm dir zuerst Punkt 1 vor.', 'Die Richtung stimmt. Mit diesen Punkten wird es rund.', 'Gut gemischt. Es fehlen nur Kleinigkeiten.', 'Sitzt. So kannst du das vor Leuten spielen.'];

function showReport(root: HTMLElement, app: App, chart: Chart, report: Report, restart: (demo: boolean) => void) {
  const program = app.program!;
  const partial = app.practiceFrom !== undefined;
  const { demo } = app;
  const better = !demo && !partial && app.record(program.key, report.score, report.stars);
  const top = report.findings.slice(0, 3);
  const next = program.lesson !== undefined ? LESSONS[program.lesson + 1] : undefined;
  const t = chart.transitions[0]!;
  const end = chart.transitions[chart.transitions.length - 1]!;
  root.innerHTML = `
    <section class="duo report" style="--a:${t.outTrack.color};--b:${end.inTrack.color}">
      ${disc(t.outTrack.color, end.inTrack.color)}
      ${demo
        ? `<h1 data-rise>So soll es klingen</h1><p class="lead">Jetzt du. Die Bahnen zeigen dir jeden Griff, den du gerade gesehen hast.</p>`
        : `<div class="score"><h1><span class="visually-hidden">Ergebnis </span><b>${report.score}</b> %</h1>${stars(report.stars)}</div>
           <p class="lead">${partial ? 'Stelle geübt.' : better ? 'Neuer Bestwert.' : ''} ${report.findings.length || report.stars === 3 ? VERDICT[report.stars] : 'Kein grober Fehler dabei.'}</p>`}
      <div class="ready-actions">
        <button class="btn" id="nochmal">${demo ? 'Selbst spielen' : 'Noch mal'}</button>
        ${demo ? '' : '<button class="btn btn-line" id="zeigen">Vormachen lassen</button>'}
        ${next && !demo && report.stars > 0 ? `<button class="btn btn-line" id="weiter">Weiter: ${esc(recipe(next.recipe).name)}</button>` : ''}
        <button class="btn btn-line" id="fertig">Zur Übersicht</button>
      </div>
    </section>
    ${demo ? '' : `<section class="page">
      <div class="report-grid">
        <div>
          <h2>${top.length ? 'Daran arbeitest du' : 'Nichts zu meckern'}</h2>
          ${top.length ? `<ol class="findings">${top.map((f, i) => `<li><h3>${esc(f.title)}</h3><p><strong>${barText(chart, f.beat)}.</strong> ${esc(f.tip)}</p><button class="btn btn-line" data-from="${i}">Ab hier üben</button></li>`).join('')}</ol>` : `<p>Jeder Griff saß. Probier es mit ${app.settings.difficulty === 'streng' ? 'eigenen Songs' : 'der Wertung „Streng“'}.</p>`}
        </div>
        <div>
          <h2>Wertung</h2>
          <dl class="cats">${report.categories.map((c) => `<div><dt>${c.name}</dt><dd><div class="bar"><i style="width:${c.score}%"></i></div><b>${c.score}</b></dd></div>`).join('')}</dl>
          <p>Längste Serie: <strong>${report.bestStreak}</strong>${report.tightBars !== null ? `. Beide Decks liefen <strong>${report.tightBars} Takte</strong> am Stück zusammen.` : '.'}</p>
        </div>
      </div>
      <h2>Dein Verlauf</h2>
      <p>Farbfläche: Vorgabe. Schwarze Linie: was du gespielt hast.</p>
      <div class="plate">${sheet(chart, report)}</div>
    </section>`}`;
  $('#nochmal', root).onclick = () => {
    app.practiceFrom = demo ? undefined : app.practiceFrom;
    restart(false);
  };
  const show = root.querySelector<HTMLButtonElement>('#zeigen');
  if (show) show.onclick = () => ((app.practiceFrom = undefined), restart(true));
  const forward = root.querySelector<HTMLButtonElement>('#weiter');
  if (forward && next) {
    forward.onclick = () => {
      const r = recipe(next.recipe);
      app.prepare({ plan: [{ recipe: r, out: app.library.get(next.out)!, in: app.library.get(next.in)! }], title: r.name, key: `lektion-${r.id}`, lesson: program.lesson! + 1, back: 'lernen' });
    };
  }
  $('#fertig', root).onclick = () => app.go(program.back);
  for (const b of $$<HTMLButtonElement>('[data-from]', root)) {
    b.onclick = () => {
      app.practiceFrom = Math.max(0, Math.floor((top[Number(b.dataset.from)]!.beat - 12) / 4) * 4);
      restart(false);
    };
  }
  app.onInput = (id, value) => {
    if (id === '1.play' && value === true) restart(false);
  };
  const score = root.querySelector<HTMLElement>('.score b');
  if (score) countUp(score, report.score, (v) => String(Math.round(v)));
  growBars(root);
  rise(root, 0.05);
  scrollTo(0, 0);
  $('#nochmal', root).focus({ preventScroll: true });
  void CONTROLS;
}
