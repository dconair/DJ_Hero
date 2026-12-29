import { memory, type View } from '../app';
import type { PlannedTransition } from '../game/chart';
import { KEY_TEXT, keyFit, orderSet, suggest, tempoGap } from '../game/planner';
import { recipe, RECIPES, type RecipeId } from '../game/recipes';
import type { TrackInfo } from '../music/types';
import { $, $$, esc, number, percent } from '../ui/dom';
import { stars } from '../ui/glyphs';
import { trackOptions } from './shared';

interface SavedSet { tracks: string[]; choice: Record<string, RecipeId> }

export const setView: View = (root, app) => {
  const { library } = app;
  const saved = memory.get<SavedSet>('set', { tracks: ['kellertreppe', 'seitenlicht', 'hinterhof', 'waschkueche'], choice: {} });
  let tracks = saved.tracks.map((id) => library.get(id)).filter((t): t is TrackInfo => !!t);
  const choice = saved.choice;
  const store = () => memory.set('set', { tracks: tracks.map((t) => t.id), choice });
  const pairKey = (a: TrackInfo, b: TrackInfo) => `${a.id}>${b.id}`;
  const pick = (a: TrackInfo, b: TrackInfo) => {
    const chosen = choice[pairKey(a, b)];
    return chosen ? recipe(chosen) : suggest(a, b)[0]!.recipe;
  };

  const render = (focus?: string) => {
    const plan: PlannedTransition[] = tracks.slice(1).map((t, i) => ({ recipe: pick(tracks[i]!, t), out: tracks[i]!, in: t }));
    const minutes = plan.reduce((s, p) => s + ((p.recipe.end + 48) * 60) / p.out.bpm, 0) / 60;
    root.innerHTML = `
      <section class="page page-top">
        <div class="page-head">
          <h1 data-rise>Dein Set</h1>
          <p>Leg die Reihenfolge fest. Beim Spielen springt die App zwischen den Übergängen über die langen Mittelteile, so übst du ein ganzes Set in wenigen Minuten.</p>
        </div>
        ${tracks.length ? `<ol class="setlist">${tracks.map((t, i) => {
          const next = tracks[i + 1];
          const p = plan[i];
          const best = next && p ? app.scores[`paar-${t.id}-${next.id}-${p.recipe.id}`] : undefined;
          const key = next ? keyFit(t.camelot, next.camelot) : null;
          return `<li>
            <div class="set-track" style="--a:${t.color}">
              <h2>${esc(t.title)}</h2>
              <p>${number(t.bpm)} BPM, ${esc(t.camelot)}</p>
              <div class="set-tools">
                <button class="tool" data-up="${i}" id="hoch-${i}" aria-label="${esc(t.title)} nach vorn"${i ? '' : ' disabled'}><svg viewBox="0 0 24 24"><path d="M12 5l8 9H4z"/></svg></button>
                <button class="tool" data-down="${i}" id="runter-${i}" aria-label="${esc(t.title)} nach hinten"${next ? '' : ' disabled'}><svg viewBox="0 0 24 24"><path d="M12 19l8-9H4z"/></svg></button>
                <button class="tool" data-remove="${i}" aria-label="${esc(t.title)} entfernen"><svg viewBox="0 0 24 24"><path d="M5 7l2-2 5 5 5-5 2 2-5 5 5 5-2 2-5-5-5 5-2-2 5-5z"/></svg></button>
              </div>
            </div>
            ${next && p ? `<div class="set-join">
              <label class="visually-hidden" for="art-${i}">Übergang von ${esc(t.title)} zu ${esc(next.title)}</label>
              <select id="art-${i}" data-join="${i}">${RECIPES.filter((r) => r.id !== 'eins').map((r) => `<option value="${r.id}"${r.id === p.recipe.id ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select>
              <p>${percent(tempoGap(t, next))} Tempo.${key ? ` ${KEY_TEXT[key]}.` : ''}</p>
              ${stars(best?.stars ?? 0)}
              <button class="btn btn-line" data-single="${i}">Einzeln üben</button>
            </div>` : ''}
          </li>`;
        }).join('')}</ol>` : '<p class="note">Noch kein Track im Set. Füg unten den ersten hinzu.</p>'}
        <div class="set-actions">
          <div class="field"><label for="neu">Track anhängen</label><select id="neu"><option value="">Auswählen</option>${trackOptions(library.tracks, '')}</select></div>
          <button class="btn btn-line" id="ordnen"${tracks.length > 2 ? '' : ' disabled'}>Reihenfolge vorschlagen</button>
          <button class="btn" id="spielen"${plan.length ? '' : ' disabled'}>Set spielen${plan.length ? `, rund ${Math.max(1, Math.round(minutes))} ${Math.round(minutes) > 1 ? 'Minuten' : 'Minute'}` : ''}</button>
        </div>
      </section>`;

    const change = (work: () => void, back?: string) => {
      work();
      store();
      render(back);
    };
    const swap = (i: number, j: number) => ([tracks[i], tracks[j]] = [tracks[j]!, tracks[i]!]);
    for (const b of $$<HTMLButtonElement>('[data-up]', root)) b.onclick = () => change(() => swap(+b.dataset.up!, +b.dataset.up! - 1), `#hoch-${+b.dataset.up! - 1}`);
    for (const b of $$<HTMLButtonElement>('[data-down]', root)) b.onclick = () => change(() => swap(+b.dataset.down!, +b.dataset.down! + 1), `#runter-${+b.dataset.down! + 1}`);
    for (const b of $$<HTMLButtonElement>('[data-remove]', root)) b.onclick = () => change(() => tracks.splice(+b.dataset.remove!, 1), '#neu');
    for (const s of $$<HTMLSelectElement>('[data-join]', root)) {
      s.onchange = () => change(() => (choice[pairKey(tracks[+s.dataset.join!]!, tracks[+s.dataset.join! + 1]!)] = s.value as RecipeId), `#${s.id}`);
    }
    for (const b of $$<HTMLButtonElement>('[data-single]', root)) {
      b.onclick = () => {
        const p = plan[+b.dataset.single!]!;
        app.prepare({ plan: [p], title: p.recipe.name, key: `paar-${p.out.id}-${p.in.id}-${p.recipe.id}`, back: 'set' });
      };
    }
    const add = $<HTMLSelectElement>('#neu', root);
    add.onchange = () => {
      const t = library.get(add.value);
      if (t && tracks[tracks.length - 1]?.id !== t.id) change(() => tracks.push(t), '#neu');
      else add.value = '';
    };
    $('#ordnen', root).onclick = () => change(() => (tracks = orderSet(tracks)), '#ordnen');
    $('#spielen', root).onclick = () => app.prepare({ plan, title: `Set mit ${tracks.length} Tracks`, key: `set-${tracks.map((t) => t.id).join('-')}`, back: 'set' });
    if (focus) $(focus, root)?.focus();
  };
  render();
};
