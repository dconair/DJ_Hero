const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Fremden Text (Dateinamen, Songtitel) immer hierdurch schicken, bevor er ins HTML kommt */
export const esc = (text: unknown) => String(text).replace(/[&<>"']/g, (c) => ENTITIES[c]!);

export const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector)!;
export const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => [...root.querySelectorAll<T>(selector)];

export const number = (v: number, digits = 1) => v.toLocaleString('de-DE', { maximumFractionDigits: digits });
export const percent = (v: number, digits = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${number(Math.abs(v) * 100, digits)} %`;
