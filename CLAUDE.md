# Auf die Eins

DJ-Lernspiel. Astro (statisch) auf Cloudflare Workers Static Assets, TypeScript ohne UI-Framework.

## Regeln

- Kommentare, Commits und Oberfläche auf Deutsch, Bezeichner auf Englisch.
- Neue Übergänge nur als Rezept in `src/lib/game/recipes.ts`. Chart, Wertung, Vormachen und Vorschau leiten sich daraus ab.
- `src/lib/audio/deck-kernel.js` bleibt reines JS ohne Importe: Der Quelltext wird als Worklet eingebettet.
- Q-Werte bei Hoch- und Tiefpass sind in Web Audio Dezibel. Butterworth ist -3,01, nicht 0,707.
- Keine Spotify-API: Die Developer Policy verbietet Mischen und Spiele (siehe `docs/recherche.md`).
- Audio des Nutzers verlässt den Browser nie.
- Zielgerät ist der DDJ-400, der DDJ-FLX4 läuft über dieselben Aktionen. Bytes nur aus den offiziellen MIDI-Listen.

## Vor „fertig“

`npm run check`, `npm test`, `npm run build`. Oberfläche zusätzlich im Browser ansehen (1280 und 390 px breit).
