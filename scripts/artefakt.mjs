// Packt den fertigen Build in eine einzige HTML-Datei (Vorschau als Artefakt, ohne Installation).
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
const assets = join(dist, '_astro');
const files = readdirSync(assets);
const read = (name) => readFileSync(join(assets, name));

let css = files.filter((f) => f.endsWith('.css')).map((f) => read(f).toString()).join('\n');
css = css.replace(/url\((["']?)\/_astro\/([^)"']+\.woff2)\1\)/g, (_, __, name) => `url(data:font/woff2;base64,${read(name).toString('base64')})`);
const js = files.filter((f) => f.endsWith('.js')).map((f) => read(f).toString()).join('\n').replace(/<\/script/g, '<\\/script');

const SEARCH = 'Lernspiel fürs DJing mit Notenbahn auf einer drehenden Platte. Man übt Übergänge wie Bass-Swap, Filter-Fahrt und Drop-Swap auf zwei Decks, bekommt eine Wertung mit genauer Fehlerstelle und baut eigene Sets. Dunkler Club mit Crowd und Scheinwerfern in den Farben der Tracks. Auch: DJ-Trainer, Rhythmusspiel, Übergänge lernen.';

const html = readFileSync(join(dist, 'index.html'), 'utf8')
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`)
  .replace('</title>', () => `</title><meta name="claude:search" content="${SEARCH}">`)
  .replace(/<script type="module" src="[^"]*"><\/script>/, () => `<script type="module">${js}</script>`);
if (/\/_astro\//.test(html)) throw new Error('Es zeigt noch ein Verweis auf /_astro/, die Datei wäre nicht eigenständig.');

const out = new URL('../artefakt/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'index.html'), html);
console.log(`artefakt/index.html, ${(html.length / 1024).toFixed(0)} KB`);
