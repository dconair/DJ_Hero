import { CONTROLS, splitControl, type ControlId } from '../game/controls';

/** Bedienelement als kleines Bild am Fuß einer Bahn */
export function glyph(id: ControlId) {
  const { control } = splitControl(id);
  const shape = CONTROLS[control].shape;
  const inner = {
    poti: '<circle class="g-body" cx="22" cy="22" r="17"/><line class="g-mark" x1="22" y1="20" x2="22" y2="7" data-turn/>',
    fader: '<line class="g-line" x1="22" y1="4" x2="22" y2="40"/><rect class="g-body" x="9" y="-5" width="26" height="10" data-slide/>',
    quer: '<line class="g-line" x1="4" y1="22" x2="40" y2="22"/><rect class="g-body" x="-5" y="9" width="10" height="26" data-cross/>',
    teller: '<circle class="g-body" cx="22" cy="22" r="19"/><circle class="g-hole" cx="22" cy="22" r="8"/>',
    pad: `<rect class="g-body" x="4" y="4" width="36" height="36"/><text class="g-text" x="22" y="29">${control.slice(3)}</text>`,
    knopf: `<circle class="g-body" cx="22" cy="22" r="18"/>${control === 'play' ? '<path class="g-icon" d="M16 14v16l13-8z"/>' : `<text class="g-text" x="22" y="28">${{ loop: '4', halve: '½', echo: 'FX', sync: 'S' }[control as string] ?? ''}</text>`}`,
  }[shape];
  return `<svg class="glyph" viewBox="0 0 44 44" aria-hidden="true">${inner}</svg>`;
}

export function updateGlyph(root: Element, id: ControlId, v: number) {
  root.querySelector('[data-turn]')?.setAttribute('transform', `rotate(${(v - 0.5) * 290} 22 22)`);
  root.querySelector('[data-slide]')?.setAttribute('transform', `translate(0 ${id.endsWith('tempo') ? 6 + v * 32 : 38 - v * 32})`);
  root.querySelector('[data-cross]')?.setAttribute('transform', `translate(${6 + v * 32} 0)`);
}

export const stars = (n: number, label = true) =>
  `<span class="stars"${label ? ` role="img" aria-label="${n} von 3 Sternen"` : ' aria-hidden="true"'}>${[1, 2, 3]
    .map((i) => `<svg viewBox="0 0 24 24" class="${i <= n ? 'is-on' : ''}"><path d="M12 1.8l3.1 6.6 7.1.9-5.2 5 1.3 7.1L12 17.900l-6.300 3.500 1.300-7.100-5.200-5 7.100-.9z"/></svg>`)
    .join('')}</span>`;

/** Schallplatte mit zweifarbigem Label: links der alte, rechts der neue Track */
export const disc = (a: string, b: string) => `<svg class="disc" viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="99" fill="#1d1d1d"/><path d="M100 100L171 31A99 99 0 0 1 195 74zM100 100L29 169A99 99 0 0 1 5 126z" fill="#3b3b3b"/>${[88, 77, 66, 55]
  .map((r) => `<circle cx="100" cy="100" r="${r}" fill="none" stroke="#000" stroke-width="1.6"/>`)
  .join('')}<path d="M100 62a38 38 0 0 0 0 76z" fill="${a}"/><path d="M100 62a38 38 0 0 1 0 76z" fill="${b}"/><circle cx="100" cy="100" r="4.500" fill="#000"/></svg>`;
