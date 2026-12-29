import type { ControlId, DeviceModel } from '../game/controls';

/**
 * Vereinfachte, selbst gezeichnete Aufsicht des Controllers.
 * Die Positionen sind an den Zeichnungen der offiziellen MIDI-Listen abgemessen.
 */
const DECK_OFFSET = 447;

const poti = (id: string, x: number, y: number, r = 11) =>
  `<g class="d-ctl" data-c="${id}"><circle class="d-hit" cx="${x}" cy="${y}" r="${r + 5}"/><circle class="d-body" cx="${x}" cy="${y}" r="${r}"/><line class="d-mark" x1="${x}" y1="${y - 2}" x2="${x}" y2="${y - r + 1}" data-turn="${x} ${y}"/></g>`;
const fader = (id: string, x: number, from: number, to: number) =>
  `<g class="d-ctl" data-c="${id}"><rect class="d-hit" x="${x - 14}" y="${from - 8}" width="28" height="${to - from + 16}"/><line class="d-line" x1="${x}" y1="${from}" x2="${x}" y2="${to}"/><rect class="d-body d-cap" x="${x - 12}" y="-5" width="24" height="10" data-slide="${from} ${to}"/></g>`;
const button = (id: string, x: number, y: number, r: number, inner = '') =>
  `<g class="d-ctl" data-c="${id}"><circle class="d-hit" cx="${x}" cy="${y}" r="${r + 5}"/><circle class="d-body" cx="${x}" cy="${y}" r="${r}"/>${inner}</g>`;
const quiet = (shape: string) => `<g class="d-quiet">${shape}</g>`;

interface Layout {
  height: number;
  name: string;
  /** Deck 1, Deck 2 liegt um DECK_OFFSET versetzt */
  jog: number; loopRow: number; loop: 'in' | 'eigene'; shift: number; cue: number; play: number;
  modes: number; pads: [number, number]; tempo: [number, number];
  /** Kanalzug */
  x: [number, number]; trim: number; high: number; mid: number; low: number; filter: number; cueKey: number;
  fader: [number, number]; cross: number;
  fx: [number, number];
  extras: string;
}

/** Einheit: 685 Punkte Gerätebreite, abgemessen in den Zeichnungen der offiziellen MIDI-Listen */
const LAYOUTS: Record<DeviceModel, Layout> = {
  ddj400: {
    height: 358, name: 'DDJ-400',
    jog: 150, loopRow: 38, loop: 'in', shift: 244, cue: 283, play: 322, modes: 261, pads: [295, 325], tempo: [246, 324],
    x: [314, 371], trim: 52, high: 84, mid: 115, low: 147, filter: 184, cueKey: 216, fader: [246, 298], cross: 334, fx: [420, 270],
    extras: '<circle cx="341" cy="19" r="10"/><rect x="286" y="20" width="20" height="8"/><rect x="378" y="20" width="20" height="8"/><circle cx="264" cy="167" r="9"/><circle cx="264" cy="216" r="9"/><circle cx="422" cy="52" r="10"/><rect x="411" y="80" width="18" height="8"/><rect x="404" y="112" width="13" height="8"/><rect x="424" y="112" width="13" height="8"/><rect x="411" y="146" width="18" height="8"/><rect x="408" y="178" width="24" height="9"/><circle cx="420" cy="216" r="9"/>',
  },
  flx4: {
    height: 395, name: 'DDJ-FLX4',
    jog: 165, loopRow: 39, loop: 'eigene', shift: 269, cue: 308, play: 350, modes: 291, pads: [325, 358], tempo: [264, 362],
    x: [312, 370], trim: 57, high: 90, mid: 128, low: 165, filter: 200, cueKey: 239, fader: [269, 331], cross: 368, fx: [423, 326],
    extras: '<circle cx="341" cy="20" r="11"/><rect x="286" y="21" width="20" height="8"/><rect x="378" y="21" width="20" height="8"/><circle cx="261" cy="128" r="8"/><circle cx="261" cy="200" r="7"/><circle cx="261" cy="244" r="8"/><circle cx="261" cy="284" r="8"/><circle cx="261" cy="326" r="7"/><circle cx="423" cy="53" r="10"/><rect x="414" y="88" width="18" height="8"/><rect x="411" y="160" width="24" height="9"/><rect x="414" y="197" width="18" height="8"/><rect x="406" y="233" width="13" height="8"/><rect x="427" y="233" width="13" height="8"/><circle cx="423" cy="279" r="9"/>',
  },
};

function deck(n: 1 | 2, l: Layout) {
  const o = n === 1 ? 0 : DECK_OFFSET;
  const columns = [71, 102, 134, 166];
  const pads = columns.flatMap((x, i) => [
    `<g class="d-ctl" data-c="${n}.pad${i + 1}"><rect class="d-hit" x="${o + x - 15}" y="${l.pads[0] - 15}" width="30" height="30"/><rect class="d-body" x="${o + x - 13}" y="${l.pads[0] - 13}" width="26" height="26"/></g>`,
    quiet(`<rect x="${o + x - 13}" y="${l.pads[1] - 13}" width="26" height="26"/>`),
  ]).join('');
  const loopX = l.loop === 'in' ? 32 : 104;
  const small = [32, 68, 104, 170].filter((x) => x !== loopX).map((x) => `<circle cx="${o + x}" cy="${l.loopRow}" r="${x === 170 ? 6 : 9}"/>`).join('');
  return `
    ${quiet(`${small}<rect x="${o + 26}" y="${l.shift - 5}" width="12" height="10"/><circle cx="${o + 32}" cy="${l.cue}" r="17"/>${columns.map((x) => `<rect x="${o + x - 10}" y="${l.modes - 3}" width="20" height="6"/>`).join('')}`)}
    ${button(`${n}.loop`, o + loopX, l.loopRow, l.loop === 'in' ? 10 : 7)}${button(`${n}.halve`, o + 140, l.loopRow, 6)}${button(`${n}.sync`, o + 205, l.loopRow, 8)}
    <g class="d-ctl" data-c="${n}.jog"><circle class="d-body" cx="${o + 120}" cy="${l.jog}" r="96"/><circle class="d-ring" cx="${o + 120}" cy="${l.jog}" r="76"/><circle class="d-ring" cx="${o + 120}" cy="${l.jog}" r="36"/><text class="d-num" x="${o + 120}" y="${l.jog + 13}">${n}</text></g>
    ${button(`${n}.play`, o + 32, l.play, 17, `<path class="d-icon" d="M${o + 27} ${l.play - 7}v14l8-7zM${o + 37} ${l.play - 7}v14"/>`)}
    ${pads}${fader(`${n}.tempo`, o + 205, l.tempo[0], l.tempo[1])}`;
}

export function deviceSvg(model: DeviceModel) {
  const l = LAYOUTS[model];
  const strip = (n: 1 | 2) => {
    const x = l.x[n - 1]!;
    return `${quiet(`<circle cx="${x}" cy="${l.trim}" r="8"/><rect x="${x - 10}" y="${l.cueKey - 4}" width="20" height="8"/>`)}
     ${poti(`${n}.high`, x, l.high)}${poti(`${n}.mid`, x, l.mid)}${poti(`${n}.low`, x, l.low)}${poti(`${n}.filter`, x, l.filter, 12)}${fader(`${n}.fader`, x, l.fader[0], l.fader[1])}`;
  };
  return `<svg class="device" viewBox="-4 -4 693 ${l.height + 8}" role="img" aria-label="Aufsicht ${l.name}">
    <rect class="d-case" x="0" y="0" width="685" height="${l.height}" rx="8"/>
    ${deck(1, l)}${deck(2, l)}${quiet(l.extras)}${strip(1)}${strip(2)}
    ${button('echo', l.fx[0], l.fx[1], 10)}
    <g class="d-ctl" data-c="crossfader"><rect class="d-hit" x="300" y="${l.cross - 15}" width="86" height="30"/><line class="d-line" x1="313" y1="${l.cross}" x2="372" y2="${l.cross}"/><rect class="d-body d-cap" x="-5" y="${l.cross - 12}" width="10" height="24" data-cross="313 372"/></g>
  </svg>`;
}

/** Stellungen und Hervorhebung auf eine gezeichnete Aufsicht übertragen */
export function updateDevice(svg: Element, values: Partial<Record<ControlId, number>>, active: ReadonlySet<string> = new Set()) {
  for (const g of svg.querySelectorAll<SVGGElement>('.d-ctl')) {
    const id = g.dataset.c!;
    const on = active.has(id) || (id === 'echo' && (active.has('1.echo') || active.has('2.echo')));
    g.classList.toggle('is-active', on);
    const v = values[id as ControlId];
    if (v === undefined) continue;
    const mark = g.querySelector<SVGElement>('[data-turn]');
    if (mark) mark.setAttribute('transform', `rotate(${(v - 0.5) * 290} ${mark.dataset.turn})`);
    const cap = g.querySelector<SVGElement>('[data-slide]');
    if (cap) {
      const [from, to] = cap.dataset.slide!.split(' ').map(Number) as [number, number];
      // Kanalfader: oben ist offen. Tempofader: unten ist schneller.
      const down = id.endsWith('tempo') ? v : 1 - v;
      cap.setAttribute('transform', `translate(0 ${from + (to - from) * down})`);
    }
    const cross = g.querySelector<SVGElement>('[data-cross]');
    if (cross) {
      const [from, to] = cross.dataset.cross!.split(' ').map(Number) as [number, number];
      cross.setAttribute('transform', `translate(${from + (to - from) * v} 0)`);
    }
  }
}
