import type { View } from '../app';
import { CONTROLS, deviceName, type ControlId, type DeckControl, type DeviceModel } from '../game/controls';
import type { MidiStatus } from '../midi/manager';
import { $, $$ } from '../ui/dom';
import { deviceSvg, updateDevice } from '../ui/device';

interface Check { id: string; text: string; done: (id: string, value: number | boolean) => boolean }

/** Alles, was die App im Spiel braucht, einmal am Gerät ausprobieren */
const checks = (model: DeviceModel): Check[] => {
  const press = (id: string, text: string): Check => ({ id, text, done: (i, v) => i === id && v === true });
  /** Regler gilt erst als geprüft, wenn er fast den ganzen Weg gemeldet hat */
  const sweep = (id: string, text: string): Check => {
    let [min, max] = [1, 0];
    return { id, text, done: (i, v) => i === id && typeof v === 'number' && ((min = Math.min(min, v)), (max = Math.max(max, v)), max - min > 0.85) };
  };
  return [
    press('1.play', 'PLAY auf Deck 1 drücken'), press('2.play', 'PLAY auf Deck 2 drücken'),
    sweep('1.fader', 'Kanalfader 1 ganz durchziehen'), sweep('2.fader', 'Kanalfader 2 ganz durchziehen'),
    sweep('1.low', 'LOW 1 ganz durchdrehen'), sweep('2.low', 'LOW 2 ganz durchdrehen'),
    sweep('1.high', 'HI 1 ganz durchdrehen'), sweep('1.filter', `${deviceName('filter', model)} 1 ganz durchdrehen`),
    sweep('crossfader', 'Crossfader ganz durchziehen'), sweep('2.tempo', 'TEMPO auf Deck 2 ganz durchziehen'),
    press('1.loop', `${deviceName('loop', model)} auf Deck 1 drücken`), press('1.halve', 'CUE/LOOP CALL ◄ auf Deck 1 drücken'),
    press('echo', 'BEAT FX ON/OFF drücken'), press('2.pad1', 'Pad 1 auf Deck 2 drücken (Modus HOT CUE)'),
    press('1.jog', 'Jogwheel 1 oben anfassen und schnell zurückdrehen'),
  ];
};

const TEXT: Record<MidiStatus['state'], (s: MidiStatus) => string> = {
  aus: () => 'Schließ den Controller per USB an und erlaube den Zugriff auf MIDI-Geräte.',
  fehlt: () => 'Dieser Browser kann keine Controller ansprechen. Nimm Chrome oder Edge am Computer. Safari, iPhone und iPad können es nicht.',
  gesperrt: () => 'Der Zugriff ist gesperrt. In einer eingebetteten Vorschau geht das grundsätzlich nicht. In einem eigenen Tab erlaubst du MIDI in den Seiteneinstellungen des Browsers.',
  wartet: () => 'Zugriff erlaubt, aber kein Controller gefunden. Prüf das USB-Kabel und schließ rekordbox, falls es läuft.',
  verbunden: (s) => (s.state === 'verbunden' ? `${s.name} ist verbunden. Beweg einen Regler, er leuchtet in der Zeichnung auf.` : ''),
};

export const controllerView: View = (root, app) => {
  const { settings } = app;
  const values: Partial<Record<ControlId, number>> = { '1.fader': 0, '2.fader': 0, crossfader: 0.5, '1.tempo': 0.5, '2.tempo': 0.5, '1.low': 0.5, '2.low': 0.5, '1.mid': 0.5, '2.mid': 0.5, '1.high': 0.5, '2.high': 0.5, '1.filter': 0.5, '2.filter': 0.5, ...app.hardware };
  const render = () => {
    const list = checks(settings.device);
    const passed = new Set<string>();
    root.innerHTML = `
      <section class="page page-top">
        <div class="page-head"><h1 data-rise>Controller</h1><p id="status" role="status" aria-live="polite"></p></div>
        <div class="controller-grid">
          <div>${deviceSvg(settings.device)}<p id="zuletzt" class="lead" aria-live="off">&nbsp;</p></div>
          <div>
            <button class="btn" id="verbinden">Controller verbinden</button>
            <fieldset class="choices"><legend>Gerät</legend><div>
              ${([['ddj400', 'DDJ-400'], ['flx4', 'DDJ-FLX4']] as const).map(([id, name]) => `<label class="choice"><input type="radio" name="device" value="${id}"${settings.device === id ? ' checked' : ''}><span>${name}</span></label>`).join('')}
            </div><p>Beim Verbinden erkennt die App das Gerät selbst.</p></fieldset>
            <div class="field"><label for="versatz">Ton-Ausgleich: <output id="versatz-wert">${settings.offset} ms</output></label><input type="range" id="versatz" min="-100" max="250" step="5" value="${settings.offset}"><p>Wenn du sauber triffst und trotzdem immer „zu spät“ liest, schieb nach rechts. Bei Bluetooth-Boxen sind 150 bis 250 ms üblich.</p></div>
          </div>
        </div>
        <h2>Controller-Check</h2>
        <p>Geh die Liste einmal durch. Hakt etwas nicht ab, zeigt das Protokoll, was der Controller wirklich gesendet hat.</p>
        <p class="lead" id="check-stand" role="status" aria-live="polite">0 von ${list.length} geprüft</p>
        <ol class="checks">${list.map((c) => `<li data-check="${c.id}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.500l5.500 5.500L20 6.500"/></svg><span>${c.text}</span></li>`).join('')}</ol>
        <button class="btn btn-line" id="protokoll">Protokoll kopieren</button>
        <textarea id="protokoll-text" rows="8" readonly hidden aria-label="Protokoll"></textarea>
        <h2>Was die App vom Gerät nutzt</h2>
        <dl class="map">${(['play', 'fader', 'low', 'high', 'filter', 'crossfader', 'loop', 'halve', 'echo', 'jog', 'pad1', 'tempo'] as (DeckControl | 'crossfader')[]).map((c) => `<div><dt>${CONTROLS[c].name.replace('Pad 1', 'Pads 1 bis 4')}</dt><dd>${deviceName(c, settings.device).replace('HOT CUE 1', 'Pads im Modus HOT CUE')}${c === 'loop' && settings.device === 'ddj400' ? ' (in rekordbox gedrückt halten)' : ''}</dd></div>`).join('')}</dl>
        <h2>Ton</h2>
        <p>Der Ton kommt über das Gerät, das im System als Ausgabe eingestellt ist. Willst du über die Buchsen des Controllers hören, wähl ihn dort aus.</p>
        ${settings.device === 'ddj400' ? '<p>Springen Regler beim DDJ-400 von allein? Dann läuft wahrscheinlich noch die alte Firmware mit einem bekannten Fehler am Tempofader. Das Update gibt es beim Hersteller.</p>' : ''}
      </section>`;
    const svg = $('.device', root);
    updateDevice(svg, values);
    const show = (s: MidiStatus) => {
      $('#status', root).textContent = TEXT[s.state](s);
      $('#verbinden', root).hidden = s.state === 'verbunden' || s.state === 'fehlt';
    };
    show(app.midi.status);
    app.onMidiStatus = (s) => (s.state === 'verbunden' && s.model && s.model !== svg.dataset.model ? render() : show(s));
    svg.dataset.model = settings.device;
    $('#verbinden', root).onclick = () => void app.midi.connect();
    for (const r of $$<HTMLInputElement>('[name=device]', root)) {
      r.onchange = () => {
        app.save({ device: r.value as DeviceModel });
        render();
        $<HTMLInputElement>(`[value="${r.value}"]`, root).focus();
      };
    }
    const range = $<HTMLInputElement>('#versatz', root);
    range.oninput = () => {
      app.save({ offset: Number(range.value) });
      $('#versatz-wert', root).textContent = `${range.value} ms`;
    };
    const active = new Map<string, number>();
    const touch = (id: string, text: string) => {
      active.set(id, performance.now());
      updateDevice(svg, values, new Set(active.keys()));
      $('#zuletzt', root).textContent = text;
      setTimeout(() => {
        if (performance.now() - (active.get(id) ?? 0) < 380) return;
        active.delete(id);
        updateDevice(svg, values, new Set(active.keys()));
      }, 400);
    };
    const verify = (id: string, value: number | boolean) => {
      for (const c of list) {
        if (passed.has(c.id) || !c.done(id.endsWith('.echo') ? 'echo' : id, value)) continue;
        passed.add(c.id);
        $(`[data-check="${c.id}"]`, root).classList.add('is-done');
        $('#check-stand', root).textContent = passed.size === list.length ? 'Alles kommt an. Dein Controller ist startklar.' : `${passed.size} von ${list.length} geprüft`;
      }
    };
    $('#protokoll', root).onclick = async () => {
      const text = [
        `Auf die Eins, Protokoll vom ${new Date().toLocaleString('de-DE')}`, `Browser: ${navigator.userAgent}`,
        `Offen: ${list.filter((c) => !passed.has(c.id)).map((c) => c.text).join('; ') || 'nichts'}`, app.midi.describe(),
      ].join('\n');
      const area = $<HTMLTextAreaElement>('#protokoll-text', root);
      area.value = text;
      area.hidden = false;
      try {
        await navigator.clipboard.writeText(text);
        $('#protokoll', root).textContent = 'Kopiert';
      } catch {
        area.select(); // Zwischenablage gesperrt: Text steht markiert zum Kopieren bereit
      }
    };
    let back = { ticks: 0, time: 0 };
    app.onInput = (id, value) => {
      verify(id, value);
      const control = (id === 'crossfader' ? id : id.slice(2)) as DeckControl | 'crossfader';
      const label = CONTROLS[control] ? `${deviceName(control, settings.device)}${id === 'crossfader' ? '' : control.startsWith('pad') ? `, Deck ${id[0]}` : ` ${id[0]}`}` : null;
      if (typeof value === 'number') {
        values[id as ControlId] = value;
        if (label) touch(id, `${label}: ${Math.round(value * 100)} %`);
      } else if (value && label) touch(id, label);
    };
    app.onTurn = (deck, ticks, touched, time) => {
      back = { ticks: touched && ticks < 0 && time - back.time < 160 ? back.ticks + ticks : 0, time };
      if (deck === 1 && back.ticks < -45) verify('1.jog', true);
      touch(`${deck}.jog`, `JOGWHEEL ${deck} ${ticks < 0 ? 'rückwärts' : 'vorwärts'}`);
    };
  };
  render();
};
