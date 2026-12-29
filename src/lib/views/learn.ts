import type { View } from '../app';
import { buildChart } from '../game/chart';
import { LESSONS } from '../game/curriculum';
import { recipe } from '../game/recipes';
import { $$, esc } from '../ui/dom';
import { stars } from '../ui/glyphs';
import { sheet } from '../ui/sheet';

const GROUPS = [
  { level: 1, name: 'Grundlagen', text: 'Zählen, starten, überblenden. Danach kannst du ein Set durchspielen.' },
  { level: 2, name: 'Handwerk', text: 'Filter, Schleifen, Echo und Tempo von Hand.' },
  { level: 3, name: 'Show', text: 'Drop-Swaps und Pad-Tricks, wie man sie aus schnellen Tech-House-Sets kennt.' },
];

export const learnView: View = (root, app) => {
  const key = (i: number) => `lektion-${LESSONS[i]!.recipe}`;
  const open = LESSONS.findIndex((_, i) => (app.scores[key(i)]?.stars ?? 0) < 1);
  const current = open < 0 ? LESSONS.length - 1 : open;
  const parts = (i: number) => {
    const l = LESSONS[i]!;
    return { lesson: l, r: recipe(l.recipe), out: app.library.get(l.out)!, into: app.library.get(l.in)! };
  };
  const { lesson, r, out, into } = parts(current);
  const chart = buildChart([{ recipe: r, out, in: into }]);
  const started = Object.keys(app.scores).some((k) => k.startsWith('lektion-'));

  root.innerHTML = `
    <section class="duo hero" style="--a:${out.color};--b:${into.color}">
      <p class="hero-goal">${esc(lesson.goal)}</p>
      <h1 data-rise>${esc(r.name)}</h1>
      <div class="plate">${sheet(chart)}</div>
      <div class="hero-foot">
        <p><strong>${esc(out.title)}</strong> ${out.bpm} BPM</p>
        <button class="btn" data-lesson="${current}">${started ? 'Weiter' : 'Loslegen'}</button>
        <p><strong>${esc(into.title)}</strong> ${into.bpm} BPM</p>
      </div>
    </section>
    <section class="page">
      ${GROUPS.map((g) => `
        <div class="group">
          <div class="group-head"><h2>${g.name}</h2><p>${g.text}</p></div>
          <ol class="lessons">${LESSONS.map((l, i) => {
            const p = parts(i);
            if (p.r.level !== g.level) return '';
            const best = app.scores[key(i)];
            return `<li><button class="lesson" data-lesson="${i}"${i === current ? ' aria-current="step"' : ''}>
              <span class="swatch" style="--a:${p.out.color};--b:${p.into.color}" aria-hidden="true"></span>
              <span class="lesson-text"><strong>${esc(p.r.name)}</strong><span>${esc(l.goal)}</span></span>
              ${stars(best?.stars ?? 0)}
            </button></li>`;
          }).join('')}</ol>
        </div>`).join('')}
    </section>`;

  // Die nächste Lektion schon im Hintergrund bauen, dann startet sie ohne Wartezeit
  const early = setTimeout(() => {
    for (const t of [out, into]) app.library.load(t).catch(() => {});
  }, 700);

  for (const b of $$<HTMLButtonElement>('[data-lesson]', root)) {
    b.onclick = () => {
      const i = Number(b.dataset.lesson);
      const p = parts(i);
      app.prepare({ plan: [{ recipe: p.r, out: p.out, in: p.into }], title: p.r.name, key: key(i), lesson: i, back: 'lernen' });
    };
  }
  return () => clearTimeout(early);
};
