# Recherche, Stand 29.12.2026

## Spotify

- Mischen ist verboten: „Do not permit any device or system to segue, mix, re-mix, or overlap any Spotify Content with any other audio content (including other Spotify Content).“ ([Developer Policy](https://developer.spotify.com/policy), III.7)
- Spiele sind verboten: „Do not create a game, including trivia quizzes.“ (III.2)
- BPM und Tonart gibt es für neue Apps seit dem 27.11.2024 nicht mehr ([Blog](https://developer.spotify.com/blog/2024-11-27-changes-to-the-web-api)).
- Spotify läuft offiziell in rekordbox, Serato und djay, auch in Deutschland ([Spotify](https://www.spotify.com/de/dj-integration/)).

Folge: kein Spotify-Audio und keine Spotify-API in der App. Stattdessen Übungs-Doubles mit gleicher BPM und Tonart.

## DDJ-400 und DDJ-FLX4

- Quellen: [DDJ-400](https://downloads.support.alphatheta.com/software_info/dj-controllers/DDJ-400/DDJ-400_MIDI_Message_List_E1.pdf) und [DDJ-FLX4 MIDI Message List](https://downloads.support.alphatheta.com/software_info/dj-controllers/DDJ-FLX4/DDJ-FLX4_MIDI_message_List_E1.pdf), gegengeprüft mit [Mixxx](https://github.com/mixxxdj/mixxx/tree/main/res/controllers).
- Transport, Mixer, Jogwheel und Hot-Cue-Pads sind byteidentisch. Unterschied: 4-Beat-Loop (DDJ-400: LOOP IN `0x10`, FLX4: 4 BEAT/EXIT `0x4D`).
- Reglerstellungen meldet das Gerät nur auf Anfrage per inoffiziellem SysEx. Ohne Antwort bittet der Startcheck, jeden Regler einmal zu bewegen.
- Web MIDI: Chrome und Edge am Computer. Safari, iPhone und iPad nicht ([caniuse](https://caniuse.com/midi)).
- **Nicht am echten Gerät getestet:** Tastenbelegung, Abfrage der Stellungen, LEDs, Vorhören über Kanal 3/4.

## Ähnliche Projekte

| Projekt | Was es kann | Was fehlt |
| --- | --- | --- |
| [Bedroom DJ](https://bedroomdj.app/) | gratis, Browser, 53 Kapitel, Controller, Wertung in ms | eigene Songs nur im freien Modus |
| [DropIn](https://dropindj.com/) | FLX4, echte Songs, 9,99 $ im Monat | keine Wertungsdetails beschrieben |
| [Backspin](https://backspindj.com) | gratis, Browser, 21 Lektionen | Controller nur per Zuordnung |
| [DJ Life Simulator](https://store.steampowered.com/app/3994790/) | Steam, Karriere, DDJ-400 | kein Noten-Highway |
| [dj-tutorial](https://github.com/emanb29/dj-tutorial) | MIT-Lizenz, FLX4-Layout, Mix-Pläne | React und Node-Server, Kurs statt Spiel |
| [scratch-hero](https://github.com/navidshad/scratch-hero) | MIT-Lizenz, Notenbahn fürs Scratchen | keine Übergänge |

Gefunden wurde nichts, das ein eigenes Set Übergang für Übergang bewertet. Das ist kein Beweis, dass es nichts gibt.
Übernommen wurden Ideen, kein Code.

## Wertung

- Versatz zweier Schläge ist in Musik ab etwa 19 bis 30 ms hörbar ([Universität Oslo](https://www.uio.no/ritmo/english/projects/JND%20Groove/index.html)). Daher 30 ms für „Perfekt“ bei „Normal“.
- Für Reglerwege gibt es keine belegten Toleranzen. Die Werte in `judge.ts` sind gesetzt und müssen im Spieltest nachgestellt werden.

## Analyse eigener Songs

Geprüft an 16 Creative-Commons-Tracks aus House, Techno und UK Garage: BPM 16 von 16 richtig (Abweichung unter 0,02).
An den sechs Übungstracks: Raster unter 1 ms, Phrase immer richtig, Tonart viermal exakt, einmal eine Nachbartonart, einmal falsch (Techno fast ohne Harmonie).
Die Tonart ist damit der schwächste Teil der Analyse. In der App lässt sie sich von Hand setzen.
Live eingespielte Musik mit schwankendem Tempo kann die Analyse nicht.
