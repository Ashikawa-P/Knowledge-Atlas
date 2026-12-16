# Knowledge Atlas – Android 1.0.0

Standalone, vollständig offline nutzbarer Port der Desktop-Version v0.5.1. Die originale 3D-Karte, 2.538 Zeichen inkl. 2.136 Jōyō-Kanji und die strukturellen Korrekturen bleiben unverändert. Es gibt keine automatische Auswahl neuer Karten. Das APK ist privat installierbar, für Android 8.0 (API 26) oder neuer; eine aktuelle Android System WebView wird empfohlen.

## Release 1.0.0

Funktionsstand v0.6.2 eingefroren; Android, Windows und Linux verwenden dasselbe SQLite-Schema 4 und dasselbe Atlas-Deck-Format. Die Desktop-Portierung ist als eigener Ordner im gemeinsamen Source-Archiv enthalten. Die Android-App hat weiterhin dieselbe Paket-ID und Testsignatur, so dass ein Update ohne Deinstallation möglich ist. Die vollständige SQLite-Sicherung ermöglicht den manuell bestätigten Datentransfer zwischen allen drei Plattformen. Keine automatische Synchronisierung. Android kompiliert und signiert; die Desktop-HTTP-Endpunkte wurden im Browser mit der eingebetteten Linux-Laufzeit getestet. Physische Android- und native Windows-Gerätetests stehen aus.

## Neu in v0.6.2

- **Heutige Lernvorschläge:** im Lernen-Tab getrennt von fälligen FSRS-Karten. Pro Netz (auch Kanji) über den Stift in der Wissensnetzliste oder beim Erstellen einstellbar, Standard 5, Bereich 0–100; 0 blendet die Vorschläge aus. Der Lerntag folgt dem lokalen Datum des Geräts. Die Tagesauswahl bleibt lokal in SQLite erhalten, auch nach Neustart und nach Übernahme. Bei weniger verfügbaren Notes können neu hinzugekommene Kandidaten die Auswahl auffüllen. Das Ändern der Anzahl erzeugt eine neue Tagesauswahl.
- Es werden nur noch nicht angemeldete und nicht manuell als beherrscht markierte Notes vorgeschlagen. Beherrscht bedeutet für die Empfehlungslogik: Stern oder die bestehende höchste FSRS-Farbstufe (5+ richtige Bewertungen in Folge). Vollständige bekannte Voraussetzungen bzw. strukturelle Basisknoten werden bevorzugt; bei gleichem Anteil zählen direkte noch nicht gelernte Nachfolger. Unvollständige Kanji-Zerlegungen bekommen geringere Priorität. Das ist eine nachvollziehbare Lernpfad-Heuristik, keine wissenschaftlich validierte Vorhersage des Verständnisses. Die Vorschläge können frei ignoriert und einzeln im Explorer beurteilt werden; nichts wird automatisch zum Lernen angemeldet.
- **Erweiterbare Atlas-Dateien:** Ein Netz exportiert einen stabilen `networkKey`. Jede Note hat innerhalb dieses Netzes eine stabile portable ID (`id` in der Atlas-Datei). Beim erneuten Import mit demselben Netzschlüssel werden nur neue Notes und Verbindungen hinzugefügt, einschließlich Verbindungen zu bestehenden Notes, die in der Erweiterungsdatei selbst nicht enthalten sind. Vorhandene Notes, Koordinaten, Markdown, Bilder, Lernstand und Netzname werden bewusst nicht überschrieben; es gibt keine Löschsynchronisation und keinen Cloud-Dienst. Ein wiederholter Import derselben Datei ändert nichts. Ein neuer Netzschlüssel erzeugt ein unabhängiges Netz. Dateien ohne Schlüssel bleiben kompatibel, werden aber jeweils als unabhängiges Netz importiert, weil die App ihre Herkunft nicht eindeutig erkennen kann; zum späteren Erweitern einmal aus v0.6.2 exportieren.
- Die Datenbank migriert automatisch auf Schema 4. Vorhandene Netz- und Note-IDs werden als portable Schlüssel übernommen und alle Lernstände erhalten. Die vollständige SQLite-Sicherung enthält auch Schlüssel, Vorschlagseinstellungen und Tagesauswahl. Persönliche Lernstände und Vorschlagseinstellungen bleiben beim normalen Deck-Export lokal.
- Beispiel: zuerst `examples/Mathematik.atlas.json`, anschließend `examples/Mathematik_Erweiterung.atlas.json` importieren. Aus sieben Notes werden acht; der zweite Import der Erweiterung lässt die acht Notes unverändert.

## Neu in v0.6.1

- Netzverwaltung: Über den Stift neben einem Netz lassen sich Name und Symbol (Buchstabe, Zeichen oder Emoji) ändern. Das Symbol wird auch oben links und auf dem Lernscreen angezeigt. Eigene Netze können nach Bestätigung vollständig gelöscht werden. Beim fest eingebauten Kanji-Netz lässt sich das Symbol ändern; das Grundnetz selbst bleibt geschützt.
- Notes löschen: Der Löschbutton im Explorer öffnet jetzt einen app-internen Bestätigungsdialog statt einer vom Android WebView nicht zuverlässig angezeigten Browser-Bestätigung. Gelöschte eigene Notes verlieren ihre Beziehungen, persönlichen Notizen, Bilder und Lernstände.
- ☆ neben Lernen bzw. neben den Kartenaktionen markiert jede Note oder jedes Kanji direkt als beherrscht. Der Ring und die zugehörigen Komponentenverbindungen verwenden die höchste (weiße) Farbstufe. ★ hebt die Markierung auf. Eine manuelle Markierung erzeugt keine künstlichen Wiederholungen und pausiert die Fälligkeit, ohne den bisherigen FSRS-Stand anzutasten. Beim Entfernen der Markierung wird der vorige Stand wieder sichtbar; eine schon fällige Karte wird wieder fällig.
- Die SQLite-Datenbank migriert beim Update automatisch auf Schema 3. Netzsymbole und Markierungen sind lokal sowie in vollständigen SQLite-Backups gespeichert. Netzdateien unterstützen das optionale Feld `icon`; sie exportieren bewusst keine persönlichen Lernstände, auch keine manuellen Markierungen. Ältere Atlas-Decks ohne Symbol funktionieren weiterhin.

## Neu in v0.6.0

Tippe oben links auf 字, um zwischen dem unveränderten Kanji-Netz und eigenen Wissensnetzen zu wechseln. Die Ansicht enthält „Neues Netz“ und „Datei importieren“. Jedes Netz verwendet die vier Tabs Karte, Explorer, Notizbuch und Lernen. Eigene Netze können bis zu 2.000 Notes und 20.000 Beziehungen enthalten.

### Notes

- Eine Note hat eine stabile interne ID, einen kurzen Wissensanker (z. B. „Logarithmus“) und eine kurze Erklärung. Markdown, eigene Stichworte und Bilder bleiben im Notizbuch. Alle Felder lassen sich unabhängig bearbeiten.
- Neue Notes: in einem eigenen Netz rechts unten „Neue Note“ antippen, Wissensanker und Erklärung eingeben, Beziehungen zu bereits vorhandenen Notes auswählen. Die Beziehungstypen sind „Besteht aus“ und „Baut auf“. Die App zeigt auch die umgekehrten Beziehungen im Explorer.
- Neue Notes werden automatisch in räumlicher Nähe ihrer Beziehungen platziert, ausgewählt und angeflogen. Die übrigen Positionen bleiben unverändert. Unverbundene Notes werden ebenfalls kollisionsarm positioniert. Beim Import ohne Positionsdaten wird das ganze Netz automatisch gruppiert.
- Neue Notes werden nicht automatisch zum Lernen angemeldet. Wie bei Kanji wählt man sie im Explorer mit „+ Lernen“. FSRS, Ringfarben, Lernstand und fällige Wiederholungen gelten für das jeweils geöffnete Netz. Die Kartenfront zeigt den Wissensanker, die Rückseite die Erklärung, Markdown und Bilder.
- Bearbeiten und Löschen stehen im Explorer eigener Netze zur Verfügung. Beim bestätigten Löschen einer Note gehen deren Notiz, Bilder, Beziehungen und Lernstand verloren. Das Kanji-Grundnetz ist weiterhin schreibgeschützt (persönliche Notizen und Lernstand bleiben veränderbar).
- Die Lernstandslegende wurde auf der Karte entfernt. Farben im Netz und im Explorer bleiben erhalten. Die vollständige Note-Bezeichnung bleibt im Explorer/Suchfeld verfügbar, wenn lange Titel im Netz verkürzt dargestellt werden.

### Wissensnetze importieren und exportieren

Eigene Netze lassen sich als `.atlas.json` importieren und über das Zahnrad in der Karte exportieren. Das Format ist bewusst offen, versioniert und ohne zusätzliche Programme erzeugbar. Beispiel: `examples/Mathematik.atlas.json`.

```json
{
  "format": "knowledge-atlas",
  "version": 1,
  "name": "Mathematik",
  "networkKey": "mathematik-beispiel-v1",
  "icon": "∑",
  "nodes": [
    {"id": "potenz", "anchor": "Potenz", "summary": "Wiederholte Multiplikation für positive ganzzahlige Exponenten."},
    {"id": "log", "anchor": "Logarithmus", "summary": "Bestimmt den Exponenten.", "markdown": "Siehe [[potenz]]."}
  ],
  "edges": [
    {"source": "log", "target": "potenz", "kind": "prerequisite"}
  ]
}
```

Jede Note braucht eine eindeutige ID (1–80 alphanumerische Zeichen, Unterstriche/Bindestriche), einen Wissensanker (1–160 Zeichen) und eine Erklärung (1–1.000 Zeichen). Optionale Felder: `markdown`, `keyword`, `p` (drei Koordinaten), `assets` (Liste von {name,type,base64}). Markdown-Bildverweise verwenden `attachments/<note-id>/<name>`. Beziehungstypen: `part` und `prerequisite`. Die portablen IDs und internen Links werden beim Import atomar auf lokale IDs abgebildet. Der optionale Netzschlüssel `networkKey` entscheidet, ob ein neues Netz erzeugt oder ein bestehendes Netz nur ergänzt wird. Für eine Erweiterungsdatei müssen Kantenendpunkte entweder im importierten oder bereits im vorhandenen Netz liegen. Export umfasst Inhalte, Beziehungen, Positionen, Notizen und Bilder, absichtlich **keine persönlichen FSRS-Bewertungen**. Für eine vollständige Sicherung SQLite exportieren. Dateigrenze 48 MB, eingebettete Bilder insgesamt 30 MB. Keine Anki-APKG-Verarbeitung.

Die Darstellung nutzt gebündelte WebGL-Geometrie für Knoten und Kanten, vorberechnete Glyphentexturen und unveränderte vollständige Graphdaten. Bei fehlendem WebGL ist ein optimierter Canvas-Renderer verfügbar. Beim Herauszoomen werden nur die zu kleinen, ohnehin nicht lesbaren Schriftzeichen ausgeblendet, nicht die Knoten. Touch-Gesten ändern die Kamera, ohne Zeichen auszuwählen.

Die bestehende Android-App kann ohne Deinstallation aktualisiert werden: Paket-ID und Testsignatur bleiben gleich. Eine SQLite-Sicherung vor dem Update ist trotzdem empfehlenswert.

## Bedienung

Ein Finger dreht die 3D-Karte, zwei Finger zoomen und verschieben sie. Antippen wählt aus. Ziehen wählt nicht aus. Wechsle unten zwischen Karte, Explorer, Notizbuch und Lernen. Suche nach Wissensankern und füge diese im Explorer mit + Lernen hinzu. Wiederholen zeigt zunächst nur das Zeichen; nach dem Aufdecken erscheinen Wörterbuchbedeutung, Lesungen und eigene Markdown-Notizen samt Bildern. Die vier Bewertungen entsprechen FSRS Again / Hard / Good / Easy.

## Datenbank von Desktop übernehmen

1. In der Desktop-Version Einstellungen (Zahnrad) → SQLite sichern. Alternativ den Desktop-Server sauber beenden und die Datei data/kanji_atlas.sqlite3 kopieren.
2. Die Datei aufs Smartphone übertragen.
3. In der Android-App Einstellungen → SQLite wiederherstellen, Datei auswählen und den Austausch bestätigen. Der Import ist bewusst ein vollständiger Austausch, kein Merge. Die vorherige App-Datenbank wird zusätzlich als kanji_atlas.previous.sqlite3 im privaten Datenordner gesichert.
4. Ein v0.6.2-Backup enthält alle Wissensnetze, Schlüssel, Vorschläge, Symbole, manuellen Markierungen und Lernstände. Die bisherige Desktop-Version v0.5.1 unterstützt das neue Schema nicht; diese Portierung ist Android-only.

Alle Karten, FSRS-Parameter, Notizen, Bewertungen, Bilder und Altdaten liegen lokal in der SQLite-Datei unter files/data/kanji_atlas.sqlite3 des App-Sandboxverzeichnisses. Die Android-App erweitert die SQLite-Struktur atomar auf Schema 4 (Netze, Notes, Beziehungen, Symbole, Markierungen, Schlüssel und Vorschlagseinstellungen), ohne alte Lern- und Notizdaten zu verändern. Keine Browser-Lernspeicherung. Alte v0.5.1-, v0.6.0- und v0.6.1-Backups lassen sich weiterhin in v0.6.2 wiederherstellen. Die alte Desktop-Version versteht Schema 4 nicht; ein vollständiges v0.6.2-Backup daher nur mit v0.6.2 oder einer kompatiblen neueren Version öffnen. Export und Import erfolgen über die Android-Dateiauswahl (Storage Access Framework), so dass die Datei auch außerhalb der App aufbewahrt und kopiert werden kann. Deinstallation der App löscht die Sandbox; darum regelmäßig sichern. Es gibt keine automatische Synchronisierung zwischen Geräten; der vollständige Datenbankimport ersetzt den bisherigen Stand. Einzelnotizen und Notebook-ZIP können ebenfalls importiert bzw. exportiert werden.

## Architektur

Android Activity und native SQLiteDatabase; WebView mit ausschließlich gepackten Assets über eine virtuelle HTTPS-Origin. Der JavaScript-Adapter ruft das native SQLite-Backend auf. Es gibt keinen Network-Server, keine Internetberechtigung, keinen Account und keinen Cloud-Dienst. Die bestehenden Kanji-Daten und Oberfläche sind als Assets enthalten. FSRS-6 ist als Java-Port der MIT-lizenzierten Py-FSRS-6.3.0-Implementierung integriert (Lizenz in assets/FSRS-LICENSE.txt). Eingebaute FSRS-Voreinstellung: 90% gewünschte Retention, Lernschritte 1/10 Minuten, Wiederlernschritt 10 Minuten, kein Fuzzing – identisch zu Desktop. Die API enthält die übrigen Funktionen des Desktop-Backends inklusive Legacy-Import, Bildanhänge und Notebook-Merge.

## Build

Verwendet dieselbe schlanke Android-Build-Pipeline wie Even Anki: Android API 35, Build Tools 35.0.0 (aapt2, d8, zipalign, apksigner), Java 21 und Eclipse ECJ 3.40.0. Keine Gradle-Abhängigkeiten.

```bash
export ANDROID_PLATFORM=/pfad/zum/sdk/platforms/android-35
export ANDROID_BUILD_TOOLS=/pfad/zum/sdk/build-tools/35.0.0
export ECJ_JAR=/pfad/zur/ecj.jar
./build.sh
```

Der Build erzeugt eine signierte APK im übergeordneten Ordner. Der privat zu verwendende Testsignaturschlüssel befindet sich in signing/atlas-debug.keystore, Passwort android. Für zukünftige Testversionen denselben Schlüssel und dieselbe Paket-ID org.gabriel.kanjiatlas verwenden; **nicht als öffentlicher Store-Release-Schlüssel einsetzen**. ATLAS_KEYSTORE kann auf eine andere kompatible Keystore-Datei zeigen. Eine Produktionsveröffentlichung benötigt einen eigenen sicher verwahrten Schlüssel.

## Geprüft

- v0.6.2: native APK kompiliert und signiert wie v0.6.1. Mobile Browser-E2E mit simulierter Android-Bridge: stabile Netz- und Note-Schlüssel, Import von Erweiterungsdateien mit Kanten zu bereits vorhandenen Notes, unveränderte lokale Erklärung/Markdown/Bilder/FSRS-Daten, Wiederholungsimport ohne Duplikate, unabhängiges Netz mit anderem Schlüssel, individuelle Vorschlagseinstellung, fünf Standardvorschläge im Kanji-Netz, tägliche Auswahl über Reload erhalten, Navigation zu Vorschlägen ohne Anmeldung zum Lernen. SQL-Migration v3→v4 und Schlüssel-Eindeutigkeit in SQLite sowie Empfehlungs-Ranking separat geprüft. Kein realer Android-Gerätetest.


- v0.6.1: Native APK kompiliert und mit derselben Testsignatur wie v0.6.0 signiert. Mobiler Chromium-E2E mit simulierter Android-Bridge: Netzsymbol (einschließlich Emoji), Umbenennung, Deck-Export und -Import, Wiederaufruf nach Reload, manuelle Beherrscht-Markierung ohne Karte und mit fälliger Karte, exakt unveränderter FSRS-Datensatz beim Umschalten, Farbwechsel, Löschen und Abbrechen von Notes und Netzen, Erhalt des Kanji-Netzes und seiner Lernstände. Die SQL-Operationen der v2→v3-Migration und Netzwerk-Cascade wurden separat mit SQLite geprüft. Kein realer Android-Gerätetest.

- v0.6.0: Browser-E2E gegen eine simulierte Android-Bridge mit SQLite und Python-FSRS: neues Netz, Notes und beide Beziehungstypen, automatische Auswahl, Markdown-Verweise, Bild, FSRS je Netz, Netz-Export/Neuimport mit separaten IDs, Beispielimport, Bearbeitung, Reload und Rückkehr zum unveränderten Kanji-Netz. V1→V2-Schemamigration und Kanten-Cascade in SQLite geprüft; Platzierung von 2.000 Notes und Formatvalidierung per Node-Test. Native Android-Kompilierung und Signatur geprüft. Kein realer Android-Gerätetest.

- Android 3: mobile Chromium-E2E (simulierte Android-Bridge): Auswahl eines Knotens per Touch, dieselbe Auswahl im Explorer und Notizbuch, Navigation über Bestandteile und Markdown-Kanji-Verweise, Kameraerhalt, unmittelbarer Tabwechsel nach einer Notizänderung, gespeicherte Notiz mit Bild auf der Kartenrückseite und FSRS-Bewertungen. WebGL- und Canvas-Fallback-Pinch-/Drag-Tests erneut erfolgreich (4 Draw Calls für WebGL). Native Hardwaretests auf einem echten Android-Gerät stehen noch aus.

- Mobiler Chromium-Test (390 × 844 CSS-Pixel), voller Graph: WebGL mit vier gebündelten Draw Calls; mediane JS-Render-Aufrufzeit ca. 0,1 ms, optimierter Canvas-Fallback ca. 11,2 ms. Diese Werte messen CPU-Aufrufzeit, nicht GPU-Renderzeit oder FPS auf einem Smartphone.
- Simulierte Mehrfinger-Eingaben mit Chrome DevTools Protocol: Pinch-Zoom, Drehen ohne Selektion, kein Upload der Lernstandsfarben bei Kamerabewegungen, Lernansicht pausiert Rendering und erhält die Kamera. Sowohl WebGL als auch Canvas-Fallback geprüft.

- Java-Kompilierung, DEX, APK-Signatur (v2, v3) und Manifest geprüft.
- 2.400 native Java-FSRS-Berechnungen gegen originale Py-FSRS 6.3.0 verglichen: Zustand, Lernschritt, Stabilität, Schwierigkeit und Fälligkeit stimmten überein (Fließkomma-Toleranz 1e-12).
- Browser-E2E mit simuliertem Android-Bridge-Adapter und Desktop-Referenzserver: Notiz, Bild, Lernen, Aufdecken, Bewertung, Überspringen, Reload, mobiler Review und Altdatenimport erfolgreich. Das ist kein physischer Android-Gerätetest. Die native SQLite-Anbindung, Dateiauswahl, physische Touch-Bedienung, Performance auf dem Zielgerät und Restore-Funktion müssen noch auf einem Android-Gerät getestet werden.
- Alle JS-Dateien syntaktisch überprüft, Graphdaten unverändert aus v0.5.1.

```bash
python tests/test_fsrs.py
# mit Playwright/Chromium: in getrennten Terminals
python tests/bridge-test-server.py
node tests/bridge-e2e.cjs
```

Originale Quellen / Datenlizenzen: siehe assets/*-LICENSE.txt und reference/README.md, reference/graph_sources/README.md. Die in reference enthaltene Desktop-Implementierung dient ausschließlich der Vergleichs- und Mockprüfung; sie ist nicht Teil der APK-Laufzeit.
