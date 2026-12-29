import type { View } from '../app';
import { CONTROLS, deviceName, type ControlId, type DeckControl, type DeviceModel } from '../game/controls';
import type { MidiStatus } from '../midi/manager';
import { $, $$ } from '../ui/dom';
import { deviceSvg, updateDevice } from '../ui/device';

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
    app.onInput = (id, value) => {
      const control = (id === 'crossfader' ? id : id.slice(2)) as DeckControl | 'crossfader';
      const label = CONTROLS[control] ? `${deviceName(control, settings.device)}${id === 'crossfader' ? '' : ` ${id[0]}`}` : null;
      if (typeof value === 'number') {
        values[id as ControlId] = value;
        if (label) touch(id, `${label}: ${Math.round(value * 100)} %`);
      } else if (value && label) touch(id, label);
    };
    app.onTurn = (deck, ticks) => touch(`${deck}.jog`, `JOGWHEEL ${deck} ${ticks < 0 ? 'rückwärts' : 'vorwärts'}`);
  };
  render();
};
