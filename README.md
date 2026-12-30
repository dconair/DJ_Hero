# Auf die Eins

Lernspiel fürs DJing: Übergänge üben wie in einem Rhythmusspiel, mit Tastatur, Touch oder DDJ-400 / DDJ-FLX4.
Arbeitstitel. „DJ Hero“ ist eine Marke von Activision und taucht deshalb nur im Repo-Namen auf.

## Was drin ist

- **Lernen:** 14 Lektionen vom ersten Start auf der Eins bis zu Drop-Swap und Cue-Drumming.
- **Mixen:** zwei Songs wählen, die App schlägt passende Übergänge vor und begründet sie.
- **Set:** Reihenfolge festlegen und alle Übergänge am Stück spielen.
- **Songs:** eigene Dateien (Analyse nur lokal) oder Übungs-Doubles zu Songs aus Spotify.
- **Auswertung:** Prozent, Sterne, die drei wichtigsten Fehler mit Takt, Tipp und „Ab hier üben“.

## Starten

```bash
npm install
npm run dev
```

| Befehl | Zweck |
| --- | --- |
| `npm test` | Tests für Audio-Kern, Bewertung, Analyse, MIDI |
| `npm run check` | Typprüfung |
| `npm run build` | statischer Build nach `dist/` |
| `npm run artefakt` | alles in eine HTML-Datei (`artefakt/index.html`) |

Der Controller braucht Chrome oder Edge am Computer und eine Seite über HTTPS oder `localhost`.

## Veröffentlichen

Testadresse: https://auf-die-eins.dav1ddesigns.workers.dev (reine Static Assets, nicht in Suchmaschinen).
Mit eigenem Cloudflare-Login: `npm run build`, danach `npx wrangler deploy`.

## Aufbau

- `src/lib/audio` Deck-Kernel (AudioWorklet), Mixer mit Dreiband-Isolator, Filter, Echo
- `src/lib/music` Klangerzeugung und Übungstracks, Doubles, Wellenform
- `src/lib/analysis` BPM, Raster, Phrase, Tonart, Aufbau
- `src/lib/game` Übergangs-Rezepte, Ablauf (Chart), Bewertung, Planer, Lehrplan
- `src/lib/midi` MIDI-Profile und Verbindung
- `src/lib/ui`, `src/lib/views` Bühne (Shader und Canvas) und Ansichten

Hintergründe und Quellen: [docs/recherche.md](docs/recherche.md)

## Schriften

[Millimetre](https://gitlab.com/StudioTriple/Millimetre) von Jérémy Landes und
[Ronzino](https://github.com/collletttivo/ronzino) von Collletttivo, beide SIL Open Font License 1.1.
Die Lizenztexte liegen neben den Dateien in `src/assets/fonts`.
