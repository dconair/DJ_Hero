import gsap from 'gsap';
import { $$ } from './dom';

/**
 * Eine Bewegungssprache: Alles schiebt sich hinter einer harten Kante hervor,
 * waagerecht wie der Crossfader, Zeilen senkrecht aus ihrer Maske.
 */
const EASE = 'power4.inOut';
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Neue Ansicht wischt über die alte */
export function wipe(next: HTMLElement, previous: HTMLElement | null, direction: 1 | -1 = 1): Promise<void> {
  if (!previous || reducedMotion()) {
    previous?.remove();
    return Promise.resolve();
  }
  previous.setAttribute('inert', '');
  const hidden = direction > 0 ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)';
  gsap.set(next, { position: 'absolute', inset: 0, zIndex: 2, clipPath: hidden, minHeight: '100%' });
  return new Promise((resolve) => {
    gsap.to(next, {
      clipPath: 'inset(0 0 0 0%)', duration: 0.55, ease: EASE,
      onComplete: () => {
        previous.remove();
        gsap.set(next, { clearProps: 'position,inset,zIndex,clipPath,minHeight' });
        resolve();
      },
    });
  });
}

/** Überschriften steigen aus ihrer Maske auf. Text ist auch ohne Animation vollständig da. */
export function rise(root: ParentNode, delay = 0.25) {
  if (reducedMotion()) return;
  const lines = $$('[data-rise]', root);
  if (!lines.length) return;
  for (const line of lines) {
    if (line.firstElementChild?.classList.contains('rise')) continue;
    const inner = document.createElement('span');
    inner.className = 'rise';
    inner.append(...line.childNodes);
    line.append(inner);
  }
  gsap.from(lines.map((l) => l.firstElementChild), { yPercent: 115, duration: 0.7, ease: 'power4.out', stagger: 0.07, delay, clearProps: 'transform' });
}

export function countUp(el: HTMLElement, to: number, format: (v: number) => string) {
  if (reducedMotion()) {
    el.textContent = format(to);
    return;
  }
  const state = { v: 0 };
  gsap.to(state, { v: to, duration: 1.1, ease: 'power3.out', delay: 0.35, onUpdate: () => (el.textContent = format(state.v)) });
}

/** Balken wachsen von links aus der Kante */
export function growBars(root: ParentNode) {
  const bars = $$('.bar i', root);
  if (reducedMotion() || !bars.length) return;
  gsap.from(bars, { scaleX: 0, transformOrigin: '0 50%', duration: 0.8, ease: 'power4.out', stagger: 0.06, delay: 0.4 });
}
