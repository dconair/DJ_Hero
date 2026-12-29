import { memory, type View } from '../app';
import { KEY_TEXT, keyFit, suggest, tempoGap } from '../game/planner';
import { $, $$, esc, number, percent } from '../ui/dom';
import { growBars } from '../ui/motion';
import { structure, trackOptions } from './shared';

export const mixView: View = (root, app) => {
  const { library } = app;
  const saved = memory.get('paar', { out: 'seitenlicht', in: 'hinterhof' });
  const pair = {
    out: library.get(saved.out) ?? library.tracks[0]!,
    in: library.get(saved.in) ?? library.tracks[2]!,
  };

  const side = (role: 'out' | 'in', label: string) => {
    const t = pair[role];
    return `<div class="side">
      <label for="wahl-${role}">${label}</label>
      <select id="wahl-${role}" data-role="${role}">${trackOptions(library.tracks, t.id)}</select>
      <h2 data-rise>${esc(t.title)}</h2>
      ${structure(t)}
      <p class="facts"><strong>${number(t.bpm)}</strong> BPM <strong>${esc(t.camelot)}</strong> ${esc(t.subtitle)}</p>
    </div>`;
  };

  const render = () => {
    const key = keyFit(pair.out.camelot, pair.in.camelot);
    const gap = tempoGap(pair.out, pair.in);
    const same = pair.out.id === pair.in.id;
    const list = suggest(pair.out, pair.in);
    root.innerHTML = `
      <h1 class="visually-hidden">Zwei Songs mixen</h1>
      <section class="duo pair" style="--a:${pair.out.color};--b:${pair.in.color}">${side('out', 'Läuft gerade')}${side('in', 'Soll rein')}</section>
      <section class="page">
        <div class="verdict">
          <p>${Math.abs(gap) < 0.0005 ? 'Beide Tracks sind gleich schnell.' : `Der neue Track läuft mit <strong>${percent(gap)}</strong>.`} ${key ? `<strong>${KEY_TEXT[key]}</strong> (${esc(pair.out.camelot)} und ${esc(pair.in.camelot)}).` : ''}</p>
          <button class="btn btn-line" id="tausch">Richtung tauschen</button>
        </div>
        ${same ? '<p class="note">Wähl zwei verschiedene Songs.</p>' : `<ol class="ideas">${list.map((s, i) => `
          <li${s.fit < 0.35 ? ' class="is-weak"' : ''}>
            <div class="idea-name"><h3>${esc(s.recipe.name)}</h3><div class="bar" role="img" aria-label="Eignung ${Math.round(s.fit * 100)} Prozent"><i style="width:${Math.max(4, s.fit * 100)}%"></i></div></div>
            <p>${esc(s.recipe.what)}${s.reason ? ` <span>${esc(s.reason)}</span>` : ''}</p>
            <button class="btn${i ? ' btn-line' : ''}" data-recipe="${i}">Üben</button>
          </li>`).join('')}</ol>`}
      </section>`;
    for (const select of $$<HTMLSelectElement>('select', root)) {
      select.onchange = () => {
        pair[select.dataset.role as 'out' | 'in'] = library.get(select.value)!;
        memory.set('paar', { out: pair.out.id, in: pair.in.id });
        render();
        $<HTMLSelectElement>(`#${select.id}`, root).focus();
      };
    }
    $('#tausch', root).onclick = () => {
      [pair.out, pair.in] = [pair.in, pair.out];
      memory.set('paar', { out: pair.out.id, in: pair.in.id });
      render();
    };
    for (const b of $$<HTMLButtonElement>('[data-recipe]', root)) {
      b.onclick = () => {
        const { recipe } = list[Number(b.dataset.recipe)]!;
        app.prepare({ plan: [{ recipe, out: pair.out, in: pair.in }], title: recipe.name, key: `paar-${pair.out.id}-${pair.in.id}-${recipe.id}`, back: 'mixen' });
      };
    }
    growBars(root);
  };
  render();
};
