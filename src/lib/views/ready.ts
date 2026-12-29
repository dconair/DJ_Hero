import type { Settings, View } from '../app';
import { buildChart } from '../game/chart';
import { CONTROLS, deviceName, splitControl, type ControlId } from '../game/controls';
import type { Difficulty } from '../game/judge';
import { $, $$, esc } from '../ui/dom';
import { deviceSvg, updateDevice } from '../ui/device';
import { disc } from '../ui/glyphs';
import { barText, sheet } from '../ui/sheet';

const LEVELS: Record<Difficulty, { name: string; text: string }> = {
  locker: { name: 'Locker', text: 'Große Zeitfenster. Der Start rastet auf den Beat ein.' },
  normal: { name: 'Normal', text: 'Übliche Zeitfenster. Der Start rastet auf den Beat ein.' },
  streng: { name: 'Streng', text: 'Enge Zeitfenster. Nichts rastet ein, jede Ungenauigkeit ist zu hören.' },
};

export const readyView: View = (root, app) => {
  const program = app.program!;
  const chart = buildChart(program.plan);
  const first = program.plan[0]!;
  const last = program.plan[program.plan.length - 1]!;
  const single = program.plan.length === 1;
  const r = first.recipe;
  const { settings } = app;
  const radio = (name: keyof Settings, value: string | number, label: string) =>
    `<label class="choice"><input type="radio" name="${name}" value="${value}"${settings[name] === value ? ' checked' : ''}><span>${label}</span></label>`;

  root.innerHTML = `
    <section class="duo ready" style="--a:${first.out.color};--b:${last.in.color}">
      ${disc(first.out.color, last.in.color)}
      <h1 data-rise>${esc(program.title)}</h1>
      <p class="ready-pair"><strong>${esc(first.out.title)}</strong> <span>in</span> <strong>${esc(last.in.title)}</strong></p>
      <div class="ready-actions">
        <button class="btn" id="los">Spielen</button>
        <button class="btn btn-line" id="vor">Vormachen lassen</button>
        <p class="load" role="status" aria-live="polite"></p>
      </div>
    </section>
    <section class="page ready-grid">
      <div>
        ${single ? `<p class="lead">${esc(r.what)}</p><p>${esc(r.why)}</p><p><strong>Einsatz:</strong> ${esc(r.when)}</p>` : `<p class="lead">${program.plan.length} Übergänge am Stück. Dein neuer Track ist beim nächsten Übergang der alte, die Decks wechseln sich ab.</p>`}
        <h2>Ablauf</h2>
        <ol class="steps">${chart.cues.map((c) => `<li><span>${barText(chart, c.beat)}</span>${esc(c.text)}</li>`).join('')}</ol>
        <div class="plate">${sheet(chart)}</div>
      </div>
      <div>
        <h2>Grundstellung</h2>
        <p id="stellung"></p>
        ${deviceSvg(settings.device)}
        <fieldset class="choices"><legend>Wertung</legend><div>${(Object.keys(LEVELS) as Difficulty[]).map((d) => radio('difficulty', d, LEVELS[d].name)).join('')}</div><p id="wertung">${LEVELS[settings.difficulty].text}</p></fieldset>
        <fieldset class="choices"><legend>Tempo</legend><div>${radio('speed', 0.8, '80 %')}${radio('speed', 0.9, '90 %')}${radio('speed', 1, 'Original')}</div></fieldset>
        <fieldset class="choices"><legend>Ansicht</legend><div>${radio('view', 'platte', 'Platte')}${radio('view', 'flach', 'Flach')}</div></fieldset>
      </div>
    </section>`;

  for (const input of $$<HTMLInputElement>('input[type=radio]', root)) {
    input.onchange = () => {
      const name = input.name as keyof Settings;
      app.save({ [name]: name === 'speed' ? Number(input.value) : input.value });
      if (name === 'difficulty') $('#wertung', root).textContent = LEVELS[settings.difficulty].text;
    };
  }

  // Grundstellung: mit Controller live geprüft, sonst stellt die App alles selbst ein
  const svg = $('.device', root);
  const used = new Set<ControlId>([...chart.lanes, ...(Object.keys(chart.start) as ControlId[]).filter((c) => !c.endsWith('tempo'))]);
  const wrong = () =>
    [...used].filter((c) => {
      const want = chart.start[c];
      const is = app.hardware[c];
      return want !== undefined && is !== undefined && Math.abs(want - is) > (c.endsWith('fader') ? 0.08 : 0.14);
    });
  const word = (v: number, control: string) => (control === 'fader' ? (v > 0.5 ? 'ganz auf' : 'ganz zu') : control === 'crossfader' ? (v < 0.25 ? 'ganz links' : v > 0.75 ? 'ganz rechts' : 'in die Mitte') : v < 0.25 ? 'ganz links' : 'auf 12 Uhr');
  const check = () => {
    const text = $('#stellung', root);
    if (!app.connected) {
      text.textContent = 'Ohne Controller stellt die App die Regler selbst ein. So sollten sie stehen:';
      updateDevice(svg, chart.start, new Set(chart.lanes));
      return;
    }
    const off = wrong();
    const unknown = [...used].filter((c) => chart.start[c] !== undefined && app.hardware[c] === undefined);
    if (unknown.length && !off.length) {
      updateDevice(svg, chart.start, new Set(unknown));
      text.innerHTML = `Der Controller hat noch nicht alle Stellungen gemeldet. Beweg jeden markierten Regler einmal und stell ihn wie gezeichnet.`;
      return;
    }
    updateDevice(svg, { ...chart.start, ...app.hardware }, new Set(off));
    text.innerHTML = off.length
      ? `Stell noch um: ${off.slice(0, 4).map((c) => { const { deck, control } = splitControl(c); return `<strong>${deviceName(control, settings.device)}${deck ? ` ${deck}` : ''}</strong> ${word(chart.start[c]!, control === 'fader' ? 'fader' : control)}`; }).join(', ')}.`
      : 'Alles steht richtig. Starte mit PLAY auf Deck 1.';
  };
  check();
  void CONTROLS;

  const tracks = [...new Map(program.plan.flatMap((p) => [p.out, p.in]).map((t) => [t.id, t])).values()];
  const progress = new Map<string, number>();
  const status = $('.load', root);
  let wanted: 'spielen' | 'vormachen' | null = null;
  let ready = false;
  const go = (demo: boolean) => {
    void app.audio().then((e) => e.resume()); // muss im Klick selbst passieren
    if (!ready) {
      wanted = demo ? 'vormachen' : 'spielen';
      return;
    }
    app.demo = demo;
    app.practiceFrom = undefined;
    app.go('spiel');
  };
  const say = () => {
    const sum = [...progress.values()].reduce((a, b) => a + b, 0) / tracks.length;
    status.textContent = ready ? '' : `${wanted ? 'Startet gleich. ' : ''}Tracks laden, ${Math.round(sum * 100)} %`;
  };
  say();
  let alive = true;
  void Promise.all(tracks.map((t) => app.library.load(t, (d) => {
    progress.set(t.id, d);
    if (alive) say();
  }))).then(
    () => {
      ready = true;
      if (!alive) return;
      say();
      if (wanted) go(wanted === 'vormachen');
    },
    (e: Error) => {
      if (alive) status.textContent = e.message;
    },
  );
  $('#los', root).onclick = () => go(false);
  $('#vor', root).onclick = () => go(true);
  app.onInput = (id, value) => {
    if (id === '1.play' && value === true && !wrong().length) go(false);
    check();
  };
  app.onMidiStatus = check;
  return () => (alive = false);
};
