**Was weißt du schon – und wie hängt es zusammen?**

Knowledge Atlas verbindet ein interaktives 3D-Wissensnetz mit Karteikarten. Du entscheidest, welche Begriffe du lernen möchtest. Die App fragt dich nach ihrer Bedeutung und danach, wie sie miteinander verbunden sind. FSRS plant die Wiederholungen.

[Für Android, Windows oder Linux herunterladen](https://github.com/Ashikawa-P/Knowledge-Atlas/releases) · [Erste Schritte](#erste-schritte) · [Daten sichern](#daten-sichern-und-netze-teilen)

<p align="center">
  <img src="https://i.imgur.com/l62S2Cq.jpeg" alt="In-App view" width="1000">
</p>

> [!WARNING]
> **Update von einer Version mit Notizbuch:** Sichere deine Datenbank vor dem ersten Start der neuen Version und speichere wichtige Notizen und Bilder zusätzlich separat. Beim Umstieg auf Datenbankschema 6 werden Notizen und Bildanhänge aus der aktiven Datenbank entfernt. Eine alte Sicherung bleibt erhalten, aber die neue Version bietet kein Notizbuch mehr.

## Vom Begriff zur Verbindung

Stell dir vor, du lernst gerade, was eine Transformationsregel ist. Du kannst die Definition wiedergeben. Kannst du auch erklären, worauf du die Regel anwendest und was dabei entsteht?

Im Atlas kannst du das so festhalten:

```text
Transformationsregel ── angewendet auf ──▶ Ausgangszustand
Transformationsregel ── erzeugt ─────────▶ Zielzustand
Transformationsregel ── addiert ─────────▶ Potenzen
Transformationsregel ── führt zusammen ──▶ Basis

```

Jeder Knoten ist ein **Ausdruck**, zum Beispiel ein Begriff, ein Symbol oder ein Schriftzeichen. Du kannst ihm eine **Bedeutung** geben. Die Verbindung zwischen zwei Ausdrücken heißt **Relation**. Sie hat eine Bezeichnung und kann gerichtet oder ungerichtet sein.

Aus diesem Netz entstehen unterschiedliche Fragen:

| Karte | Was sollst du abrufen? | Beispiel |
| --- | --- | --- |
| Ausdruck | Den fehlenden Nachbarn | Transformationsregel → erzeugt → **?** |
| Relation | Die Art und Richtung der Verbindung | Wie hängen Transformationsregel und Zielzustand zusammen? |
| Bedeutung | Deine eigene Erklärung | Was ist eine Transformationsregel? |

So kannst du unterscheiden, ob dir ein Begriff fehlt oder ob du den Zusammenhang noch nicht sicher erklären kannst.

## Erste Schritte

Öffne im **Explorer** das mitgelieferte Japanisch-Netz oder lege ein eigenes Wissensnetz an. Das Japanisch-Netz enthält alle 2.136 Jōyō-Kanji. Zusammen mit Bestandteilen und Varianten umfasst es 2.538 Ausdrücke und 5.006 Relationen.

Wähle einen Ausdruck aus. Bei einem eigenen Ausdruck hinterlegst du zuerst eine Bedeutung oder verbindest ihn mit einem anderen Ausdruck. Mit **+ Lernen** nimmst du ihn in deine Wiederholungen auf. Für jede direkte Verbindung entstehen zwei Karten. Eine hinterlegte Bedeutung ergibt eine weitere Karte.

Versuche beim Wiederholen, die Antwort vor dem Aufdecken selbst zu formulieren. Bewerte danach, wie gut du sie abrufen konntest. FSRS berechnet daraus den nächsten Wiederholungszeitpunkt.

### Lernumfang anpassen

Im Drei-Punkte-Menü des Ausdrucks findest du drei Optionen:

| Option | Wirkung |
| --- | --- |
| **Nur Bedeutung lernen** | Du übst ausschließlich die Bedeutung. Vorhandene Verbindungskarten pausieren, ihre Lernhistorie bleibt erhalten. |
| **Kapselung zulassen** | Sobald alle direkten Ausdrucks- und Relationskarten grün sind, fragt eine gemeinsame Karte das gesamte Umfeld ab. Die Bedeutung bleibt eine eigene Karte. |
| **Komplett gelernt** | Du markierst den Ausdruck manuell als beherrscht. Ohne Kapselung pausiert das Lernpaket. Mit Kapselung kannst du die gemeinsame Karte sofort nutzen. |

Die Farben zeigen, wie oft du eine Karte in Folge erfolgreich beantwortet hast. **Grün beginnt bei vier Erfolgen.** Kommt ein Ausdruck in mehreren Lernkontexten vor, zählt der niedrigste Stand, sofern du ihn nicht manuell als beherrscht markiert hast.

## Installation

Lade unter [Releases](https://github.com/Ashikawa-P/Knowledge-Atlas/releases) das Paket für dein Gerät herunter. Die fertigen Desktop-Pakete enthalten Python bereits.

| Plattform | Voraussetzung | Start |
| --- | --- | --- |
| Android | Android 8.0 oder neuer | APK installieren und Knowledge Atlas öffnen |
| Windows | x64 und ein Browser | ZIP vollständig entpacken und `Knowledge_Atlas.exe` starten |
| Linux | x64, glibc und ein Browser | tar.gz entpacken und im entpackten Ordner `./Knowledge_Atlas` ausführen |

Unter Windows und Linux öffnet sich die Oberfläche im Browser. Der lokale Server läuft nur auf deinem Rechner. Lass das Konsolenfenster während der Nutzung geöffnet. Fehlt unter Linux das Ausführungsrecht, führe im Programmordner `chmod +x Knowledge_Atlas` aus.

## Daten sichern und Netze teilen

Knowledge Atlas funktioniert offline, ohne Konto und ohne Cloud-Synchronisation. Für den Datenaustausch gibt es zwei Formate:

| Du möchtest … | Verwende … |
| --- | --- |
| ein Netz weitergeben oder ein vorhandenes ergänzen | **`.atlas.json`** für Ausdrücke, Bedeutungen, Positionen und Relationen ohne persönliche Lernhistorie |
| auf einem anderen Gerät mit deinem Lernstand weiterlernen | **SQLite-Sicherung** über die Einstellungen für die gesamte Datenbank einschließlich Lernhistorie |

Beim ergänzenden Atlas-Import erkennt die App zusammengehörige Netze und Ausdrücke an stabilen Schlüsseln. Vorhandene lokale Daten haben Vorrang. Eine SQLite-Wiederherstellung dagegen **ersetzt** den Datenbestand auf dem Zielgerät. Sichere ihn vorher, wenn du ihn behalten möchtest.

Auf dem Desktop liegt die Datenbank unter `data/kanji_atlas.sqlite3` im Programmordner. Beende die Anwendung, bevor du den Ordner kopierst oder verschiebst.

## Entwicklung

[AndroidAtlas](AndroidAtlas/) enthält die Android-App mit Java und SQLite. [DesktopAtlas](DesktopAtlas/) enthält das Python-Backend und die Go-Starter für Windows und Linux. Beide Varianten verwenden dieselbe Oberfläche aus HTML, CSS und JavaScript. Änderungen an den Web-Assets müssen in beiden Projekten synchron gehalten werden.

Desktop aus dem Quellcode mit Python 3.11 oder neuer und SQLite starten:

```sh
cd DesktopAtlas
python3 server.py
```

Die Build-Skripte liegen unter [AndroidAtlas/build.sh](AndroidAtlas/build.sh) und [DesktopAtlas/build_desktop.sh](DesktopAtlas/build_desktop.sh).

## Lizenz

Für den Projektcode gilt die [Unlicense](LICENSE). Hinweise zu verwendeten Daten, Schriftarten und Bibliotheken stehen in den [Third-Party Notices](THIRD_PARTY_NOTICES.md).
