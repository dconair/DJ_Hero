import type { View } from '../app';
import { beatToSeconds, type TrackInfo } from '../music/types';
import { $, $$, esc, number } from '../ui/dom';
import { structure } from './shared';

/** Eine Zeile der Setliste lesen: "Interpret - Titel, 126, 8A" in beliebiger Reihenfolge der Zahlen */
export function parseLine(line: string): { title: string; bpm: number | null; camelot: string | null } | null {
  let rest = line.replace(/^\s*\d+[.)]\s+/, '').trim();
  if (!rest) return null;
  const key = /(?:^|[\s,;|(\t])((?:1[0-2]|[1-9])[ABab])(?=$|[\s,;|)\t])/.exec(rest);
  if (key) rest = rest.replace(key[0], ' ');
  // Zahlen stehen auch in Titeln. Mit "BPM" markiert gewinnt, sonst die letzte passende Zahl der Zeile.
  const numbers = [...rest.matchAll(/(?<=^|[\s,;|(])(\d{2,3}(?:[.,]\d{1,2})?)(\s*bpm)?(?=$|[\s,;|)])/gi)]
    .map((m) => ({ at: m.index, text: m[0], value: Number(m[1]!.replace(',', '.')), marked: !!m[2] }))
    .filter((n) => n.value >= 60 && n.value <= 200);
  const bpm = numbers.find((n) => n.marked) ?? numbers.at(-1);
  if (bpm) rest = `${rest.slice(0, bpm.at)} ${rest.slice(bpm.at + bpm.text.length)}`;
  const title = rest.replace(/^[\s,;|]+|[\s,;|]+$/g, '').replace(/\s+/g, ' ');
  return title ? { title, bpm: bpm?.value ?? null, camelot: key ? key[1]!.toUpperCase() : null } : null;
}

const KEYS = Array.from({ length: 12 }, (_, i) => [`${i + 1}A`, `${i + 1}B`]).flat();

export const songsView: View = (root, app) => {
  const { library } = app;
  let stopListening: (() => void) | null = null;
  let busy = 0;

  const card = (t: TrackInfo) => `
    <li class="song" style="--a:${t.color}" data-id="${esc(t.id)}">
      <div class="song-head"><h3>${esc(t.title)}</h3><p>${esc(t.subtitle)}</p></div>
      ${structure(t)}
      ${t.origin === 'uebung' ? `<p class="facts"><strong>${number(t.bpm)}</strong> BPM <strong>${esc(t.camelot)}</strong></p>` : `
      <div class="song-edit">
        <div class="field"><label for="bpm-${esc(t.id)}">BPM</label><input id="bpm-${esc(t.id)}" data-edit="bpm" type="number" inputmode="decimal" min="60" max="200" step="0.01" value="${t.bpm}"></div>
        <div class="field"><label for="key-${esc(t.id)}">Tonart</label><select id="key-${esc(t.id)}" data-edit="camelot">${KEYS.map((k) => `<option${k === t.camelot ? ' selected' : ''}>${k}</option>`).join('')}</select></div>
        ${t.origin === 'eigen' ? `<div class="field shift"><span id="eins-${esc(t.id)}">Eins verschieben</span><div role="group" aria-labelledby="eins-${esc(t.id)}"><button class="btn btn-line" data-shift="-1">1 Beat früher</button><button class="btn btn-line" data-shift="1">1 Beat später</button></div></div>` : ''}
      </div>`}
      <div class="song-tools"><button class="btn btn-line" data-listen>${t.origin === 'eigen' ? 'Mit Klick anhören' : 'Anhören'}</button>${t.origin === 'uebung' ? '' : '<button class="btn btn-line" data-remove>Entfernen</button>'}</div>
    </li>`;

  const render = () => {
    const own = library.own;
    root.innerHTML = `
      <section class="page page-top">
        <div class="page-head"><h1 data-rise>Songs</h1><p>Eigene Dateien werden nur auf deinem Gerät gelesen und analysiert. Nichts wird hochgeladen.</p></div>
        <div class="intake">
          <div class="drop">
            <h2>Audiodateien</h2>
            <p>MP3, WAV, FLAC oder M4A. Die App findet BPM, Tonart, die Eins und den Aufbau.</p>
            <label class="btn" for="dateien">Dateien wählen</label>
            <input class="visually-hidden" type="file" id="dateien" accept="audio/*,.mp3,.wav,.flac,.m4a,.aiff" multiple>
            <p id="stand" role="status" aria-live="polite"></p>
          </div>
          <form class="paste">
            <h2>Songs aus Spotify</h2>
            <p>Spotify verbietet Mischen und Spiele in fremden Apps. Deshalb baut die App zu jedem Song ein <strong>Übungs-Double</strong>: ein eigener Track mit gleicher BPM und Tonart. Damit übst du den Übergang hier und spielst ihn danach mit Spotify in rekordbox.</p>
            <label for="liste">Ein Song pro Zeile, mit BPM und Tonart aus rekordbox</label>
            <textarea id="liste" rows="4" placeholder="Interpret - Titel, 126, 8A"></textarea>
            <button class="btn">Doubles bauen</button>
            <p id="meldung" role="status" aria-live="polite"></p>
          </form>
        </div>
        ${own.length ? `<h2>Meine Songs</h2><ul class="songs">${own.map(card).join('')}</ul>` : ''}
        <h2>Übungstracks</h2>
        <p>Am Computer erzeugt, damit Raster, Tonart und Aufbau exakt bekannt sind.</p>
        <ul class="songs">${library.tracks.filter((t) => t.origin === 'uebung').map(card).join('')}</ul>
      </section>`;
    bind();
  };

  const addFiles = async (files: File[]) => {
    const status = () => root.querySelector<HTMLElement>('#stand');
    const errors: string[] = [];
    busy++;
    for (const [i, file] of files.entries()) {
      const name = files.length > 1 ? `${i + 1} von ${files.length}: ${file.name}` : file.name;
      const say = (d: number) => {
        const el = status();
        if (el) el.textContent = `${name} wird analysiert, ${Math.round(d * 100)} %`;
      };
      say(0);
      try {
        const { info, analysis } = await library.add(file, say);
        if (analysis.confidence < 0.2) errors.push(`Bei „${info.title}“ ist das Raster unsicher. Hör ihn mit Klick an und korrigier BPM oder Eins.`);
      } catch (e) {
        errors.push((e as Error).message);
      }
    }
    busy--;
    if (!root.isConnected) return;
    render();
    const el = status();
    if (el) el.textContent = errors.join(' ') || `${files.length === 1 ? 'Song' : `${files.length} Songs`} hinzugefügt.`;
  };

  const listen = async (t: TrackInfo, button: HTMLButtonElement) => {
    const again = button.dataset.on === '1';
    stopListening?.();
    if (again) return;
    const label = button.textContent;
    button.dataset.on = '1';
    button.textContent = 'Lädt';
    let cancelled = false;
    stopListening = () => {
      cancelled = true;
      delete button.dataset.on;
      button.textContent = label;
      stopListening = null;
    };
    const quit = stopListening;
    try {
      const engine = await app.audio();
      await engine.resume();
      const audio = await library.load(t);
      if (cancelled) return;
      button.textContent = 'Stopp';
      const drop = t.sections.find((s) => s.bass) ?? t.sections[0]!;
      const start = Math.max(0, drop.startBar - 4) * 4;
      engine.clear(1);
      engine.load(1, audio, beatToSeconds(t, start));
      engine.set(1, 'fader', 1);
      for (const p of ['low', 'mid', 'high', 'filter'] as const) engine.set(1, p, 0.5);
      engine.crossfader(0.5);
      engine.tempo(1, 1);
      const at = engine.ctx.currentTime + 0.12;
      engine.play(1, beatToSeconds(t, start), at);
      // Klick auf jedem Beat, höher auf der Eins: So hört man sofort, ob das Raster stimmt
      const clicks: OscillatorNode[] = [];
      if (t.origin === 'eigen') {
        for (let b = 0; b < 64; b++) {
          const osc = engine.ctx.createOscillator();
          const gain = engine.ctx.createGain();
          const time = at + (b * 60) / t.bpm;
          osc.frequency.value = b % 32 === 0 ? 2400 : b % 4 === 0 ? 1800 : 1200;
          gain.gain.setValueAtTime(0.35, time);
          gain.gain.exponentialRampToValueAtTime(0.001, time + 0.05);
          osc.connect(gain).connect(engine.ctx.destination);
          osc.start(time);
          osc.stop(time + 0.06);
          clicks.push(osc);
        }
      }
      const timer = setTimeout(() => stopListening?.(), (64 * 60_000) / t.bpm);
      stopListening = () => {
        clearTimeout(timer);
        engine.pause(1);
        for (const c of clicks) c.disconnect();
        quit();
      };
    } catch (e) {
      quit();
      $('#stand', root).textContent = (e as Error).message;
    }
  };

  const bind = () => {
    const input = $<HTMLInputElement>('#dateien', root);
    input.onchange = () => void addFiles([...(input.files ?? [])]);
    const drop = $('.drop', root);
    drop.ondragover = (e) => {
      e.preventDefault();
      drop.classList.add('is-over');
    };
    drop.ondragleave = () => drop.classList.remove('is-over');
    drop.ondrop = (e) => {
      e.preventDefault();
      drop.classList.remove('is-over');
      void addFiles([...(e.dataTransfer?.files ?? [])]);
    };
    $<HTMLFormElement>('.paste', root).onsubmit = async (e) => {
      e.preventDefault();
      const area = $<HTMLTextAreaElement>('#liste', root);
      const lines = area.value.split('\n').map(parseLine).filter((x): x is NonNullable<typeof x> => !!x);
      const usable = lines.filter((l) => l.bpm);
      const missing = lines.filter((l) => !l.bpm);
      for (const l of usable) await library.addDouble({ title: l.title, bpm: l.bpm!, camelot: l.camelot ?? '8A' });
      if (usable.length) render();
      const text = [
        usable.length ? `${usable.length} ${usable.length === 1 ? 'Double' : 'Doubles'} gebaut. Du findest sie unter Mixen und Set.` : '',
        missing.length ? `Ohne BPM geht es nicht: ${missing.map((m) => m.title).slice(0, 3).join(', ')}.` : '',
        usable.some((l) => !l.camelot) ? 'Ohne Tonart nimmt die App 8A an.' : '',
        lines.length ? '' : 'Schreib mindestens einen Song in das Feld.',
      ].filter(Boolean).join(' ');
      $('#meldung', root).textContent = text;
    };
    for (const li of $$<HTMLLIElement>('.song', root)) {
      const t = library.get(li.dataset.id!)!;
      $<HTMLButtonElement>('[data-listen]', li).onclick = (e) => void listen(t, e.currentTarget as HTMLButtonElement);
      const remove = li.querySelector<HTMLButtonElement>('[data-remove]');
      if (remove) {
        remove.onclick = async () => {
          if (remove.dataset.sure !== '1') {
            remove.dataset.sure = '1';
            remove.textContent = 'Wirklich entfernen?';
            return;
          }
          stopListening?.();
          await library.remove(t.id);
          render();
        };
      }
      for (const field of $$<HTMLInputElement | HTMLSelectElement>('[data-edit]', li)) {
        field.onchange = () => {
          if (field.dataset.edit === 'camelot') return void library.correct(t.id, { camelot: field.value });
          const bpm = Number(field.value);
          if (bpm >= 60 && bpm <= 200) void library.correct(t.id, { bpm });
          else field.value = String(t.bpm);
        };
      }
      for (const b of $$<HTMLButtonElement>('[data-shift]', li)) {
        b.onclick = () => {
          stopListening?.();
          let firstBeat = t.firstBeat + (Number(b.dataset.shift) * 60) / t.bpm;
          if (firstBeat < 0) firstBeat += (32 * 60) / t.bpm;
          void library.correct(t.id, { firstBeat });
        };
      }
    }
  };
  render();
  void busy;
  return () => stopListening?.();
};
