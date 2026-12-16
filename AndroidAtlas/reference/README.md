# Kanji Atlas v0.5.1

Ein lokales Web-Lernsystem: 2.136 Jōyō-Kanji, insgesamt 2.538 Zeichen und Bestandteile und 5.006 Beziehungen. Das 3D-Netzwerk dient zum selbstbestimmten Entdecken neuer Lernzeichen. FSRS plant die Wiederholungen.

## Start

Python 3.10 oder neuer (mit Standardbibliothek einschließlich sqlite3) wird benötigt.
Die benötigten Python-Pakete (Py-FSRS 6.3.0 und typing_extensions 4.15.0) sind als unveränderte Wheels in `vendor/python/` enthalten; keine Paketinstallation und kein Internetzugriff erforderlich.

Im entpackten Projektordner:

```bash
python server.py
```

Anschließend http://localhost:8000 öffnen. Mit Strg+C im Terminal beenden. Alternativer Port: `python server.py --port 8080`.

**Wichtig:** Ab v0.5 wird der lokale Server mit `python server.py` gestartet. Die Graphdaten sind bereits enthalten. `python build_data.py` baut sie bei Bedarf aus dem mitgelieferten Struktur-Snapshot und den Korrekturen erneut auf, ohne Zusatzpakete. Nur das optionale Neuberechnen der 3D-Positionen (`--layout`) benötigt NumPy und SciPy.

## Aktualisierung von v0.5

Server beenden und neue Version in einem separaten Ordner entpacken. Die bisherige Datei `data/kanji_atlas.sqlite3` in den neuen Datenordner kopieren und den Server starten. Datenbankschema, Zeichen-IDs, FSRS und Notizen bleiben unverändert.

## Lernen

Wähle im Explorer ein Zeichen aus und klicke **+ Lernen**. Nur du entscheidest, welche neuen Zeichen aufgenommen werden. Bestandteile, andere Kanji oder Formvarianten werden nicht automatisch aufgenommen. Öffne **Wiederholen** und starte die fälligen Karten oder wähle im Explorer ein bestimmtes fälliges Zeichen. Vor der Beurteilung wird nur das Zeichen gezeigt. **Antwort anzeigen** zeigt die vorhandenen englischen Wörterbuchglossen, Lesungen, eine optional im Notizbuch hinterlegte eigene Übersetzung, Markdown und Bildanhänge. Auch nicht inline referenzierte Bilder werden angezeigt.

Bewerte nach dem Aufdecken: Falsch (vergessen), Schwer (richtig mit großer Mühe), Gut (richtig), Einfach (sofort richtig). Diese vier Bewertungen entsprechen den FSRS-Ratings 1–4. Schwer gilt als erfolgreich erinnert und darf nicht bei vergessener Antwort gewählt werden. Die nächste Fälligkeit wird durch Py-FSRS berechnet. Neue Zeichen sind sofort fällig; überfällige Zeichen bleiben fällig. Eine neue Karte kann innerhalb desselben Tages erneut fällig sein. Überspringen stellt das Zeichen lediglich für die aktuelle Lernrunde zurück. Pausieren setzt eine Karte aus, ohne Lernverlauf oder Parameter zu löschen; Fortsetzen reaktiviert sie.

Das Notizbuch enthält einen optionalen eigenen Bedeutungseintrag (max. 500 Zeichen), Markdown, GFM-Tabellen, Zeichenverweise wie `[[木]]`, und Bilder per Upload, Zwischenablage oder Drag & Drop (PNG, JPEG, WebP, GIF, AVIF, BMP; bis 12 MB pro Bild und 100 MB bzw. 120 Bilder pro Zeichen). Eigene Bedeutungen und Notizen erscheinen auf der Rückseite, werden aber nicht automatisch als richtige Antwort bewertet. Einzelne Notizen lassen sich als .md bzw. einschließlich Bildern als ZIP exportieren. Die vorhandenen Wörterbuchglossen sind englisch; es gibt keine automatisch erzeugten deutschen Übersetzungen.

## Spaced Repetition und Farben

Verwendet wird die offizielle Python-Implementierung Py-FSRS 6.3.0 (FSRS-6), mit den upstream Standardparametern, 90 % gewünschter Abrufwahrscheinlichkeit, Lernschritten 1 min/10 min und erneutem Lernschritt 10 min; zufällige Intervallabweichung deaktiviert. Jedes echte Bewertungsereignis speichert die Rating-Stufe, UTC-Zeitpunkt, vorherigen und neuen FSRS-Zustand und das originäre ReviewLog. Die Karte speichert `card_id`, Zustand, Schritt, Stabilität, Schwierigkeit, letzte Wiederholung und nächste Fälligkeit. Die Zielretention ist eine Modellvorgabe, keine garantierte persönliche Erinnerungsquote. Eine individuelle Parameteroptimierung wurde nicht eingebaut.

Die sieben Ringfarben sind eine getrennte, bewusst einfache Anzeige auf Basis richtiger Bewertungen in Folge: grau = keine echte Bewertung, rot = letzte Bewertung falsch, orange = 1, gelb = 2, hellgrün = 3, grün = 4, weiß = mindestens 5. Eine falsche Bewertung setzt die Serie zurück. Schwer/Gut/Einfach zählen als richtig. Diese Farbstufen sind **keine wissenschaftlich validierten Gedächtnisstufen** und bilden nicht automatisch eine bestimmte Zeitdauer oder ein Verständnisniveau ab. Die tatsächliche Terminplanung nutzt FSRS, nicht die Farbstufen. Verbindungen übernehmen wie bisher die Farbe der Komponente; Formvarianten nehmen das Minimum beider Zeichen.

## Portabilität und Datensicherung

```text
Kanji_Atlas/
  server.py
  atlas_store.py
  dist/
  vendor/python/
  data/
    kanji_atlas.sqlite3
```

Der erste Start legt `data/kanji_atlas.sqlite3` an. Diese SQLite-Datei enthält sämtliche Karten, FSRS-Parameter, Bewertungen, alten Einschätzungen, Markdown-Notizen, eigene Bedeutungen und Bilddaten. Im normalen Betrieb werden keine Lern- oder Notizdaten in Browser-LocalStorage oder IndexedDB geschrieben. Die Datenbank ist nicht Teil des ausgelieferten leeren Quellpakets.

Beende den Server, bevor du den Ordner verschiebst oder die Datenbank kopierst. Alternativ erstellt Darstellung → SQLite sichern einen konsistenten SQLite-Snapshot auch bei laufendem Server. Zum Wiederherstellen: Server beenden, bisherige Datei separat sichern, dann den Snapshot als `data/kanji_atlas.sqlite3` einsetzen und neu starten. Hinweis: Ungespeicherte Entwürfe oder noch laufende Bild-Uploads sind noch nicht im Snapshot; warte auf „Lokal gespeichert“.

## Migration von v0.4 oder älter

Exportiere in der alten Version Lernstand-JSON und Notebook-ZIP über Darstellung. In v0.5 kannst du diese unter Darstellung → Aus v0.4 übernehmen / Notizbuch sichern importieren. Alte manuelle Bewertungen und die alte Warteschlange werden als Altdaten bewahrt, **nicht** als erfolgreiche FSRS-Wiederholungen ausgegeben oder automatisch aufgenommen. Alte Einschätzungen werden im Explorer bezeichnet; Ringfarben zeigen ab v0.5 nur reale Bewertungen. Die früheren Notizen und Bilder werden übernommen. Alte Browserdaten werden nicht gelöscht.

Falls du exakt dieselbe Browser-Adresse (Origin) wie früher nutzt, kann Darstellung → Browserdaten die alten lokalen Daten direkt lesen und in SQLite übernehmen. Von einer früheren gehosteten Adresse auf localhost ist dieser direkte Zugriff aus Browser-Sicherheitsgründen nicht möglich: benutze dort die Export-/Import-Funktion. Markdown- und Bild-ZIPs bleiben mit dem bisherigen Format kompatibel; neue ZIPs speichern zusätzlich das optionale eigene Stichwort.

## Mehrere Geräte im Heimnetz (optional)

Der Standard bindet nur an 127.0.0.1. Wenn andere Geräte im vertrauenswürdigen Heimnetz auf dieselbe Datenbank zugreifen sollen, kann der Server z.B. über die LAN-IP des Rechners gestartet werden:

```bash
python server.py --host 0.0.0.0 --allow-host 192.168.1.10
```

Ersetze die IP durch die tatsächliche Server-IP. Beim Start wird ein Passwort (mindestens 8 Zeichen) abgefragt; alternativ Environment-Variable `KANJI_ATLAS_PASSWORD`. Im Browser eines anderen Geräts öffne http://192.168.1.10:8000 (entsprechend anpassen) und melde dich mit Benutzer `atlas` an. Das ist ein einzelnes Nutzerprofil und kein Mehrbenutzersystem. HTTP-Basic-Authentifizierung über unverschlüsseltes HTTP ist nur für vertrauenswürdige Netze gedacht; kein Portforwarding ins öffentliche Internet. Für Remote-Zugriff mit HTTPS einen geeigneten abgesicherten Reverse Proxy oder ein privates VPN verwenden; LAN-Betrieb nicht auf ungeschützten öffentlichen Schnittstellen.

## Daten und Lizenzen

KanjiVG © Ulrich Apel, CC BY-SA 3.0, https://kanjivg.tagaini.net/. Abgeleitete Strukturdaten und Fallback-SVGs stehen unter derselben Lizenz. Kanji-Metadaten: https://github.com/davidluzgouveia/kanji-data, MIT (David Gouveia, basierend auf KANJIDIC2 und weiteren Quellen); KANJIDIC2 © EDRDG, https://www.edrdg.org/edrdg/licence.html. Noto Sans CJK Schrift-Subset: OFL. Siehe jeweilige Lizenzdateien in dist/. Marked 17.0.5 (MIT), siehe dist/vendor/Marked-LICENSE.md.

Py-FSRS 6.3.0: https://github.com/open-spaced-repetition/py-fsrs (MIT), https://pypi.org/project/fsrs/6.3.0/. Typing Extensions 4.15.0: https://pypi.org/project/typing-extensions/4.15.0/. Die unveränderten Wheels enthalten ihre jeweiligen Lizenztexte.

Alle Jōyō-Kanji wurden aus KANJIDIC2-Klassen 1–6 und 8 übernommen. Die strukturelle Datenbasis wurde in v0.5.1 neu erstellt: KanjiVG 20260714 (https://pypi.org/project/kanjivg/), direkte beschriftete Strichgruppen des jeweiligen Zeichens, getrennte Formvarianten, 26 aus übereinstimmenden Einbettungen abgeleitete Zerlegungen und 57 manuelle grafische Lernzerlegungen. Die bisherige rekursive Vermischung von eingebetteten Teilformen verschiedener Kanji ist entfernt. Mehrfach auftretende Komponenten erscheinen als ×n im Explorer; jede Verbindung im Netz bleibt eindeutig. Die 128 Einstiegszeichen haben keine ausgewiesenen untergeordneten Strukturkomponenten. Die Karte zeigt grafische Lernbausteine, keine historische oder semantische Herleitung. Nicht alle seltenen Komponenten besitzen eine belegte eigene Zerlegung. Die Anordnung wurde neu berechnet, alle 2.538 Zeichen und Metadaten bleiben identisch.

Die manuell ergänzten Lernzerlegungen sind eigene grafische Zuordnungen nach dem Prinzip wiederverwendbarer Bestandteile (wie beim RTK-Lernansatz). Es wurden weder dessen Geschichten noch eine komplette Buchzerlegung oder Reihenfolge übernommen. Die Korrekturen können in `graph_sources/overrides.json` bearbeitet und mit `python build_data.py` übernommen werden. Die eingebaute Quellen-/Korrekturdokumentation bleibt bewusst aus dem Explorer heraus. Der kompakte extrahierte KanjiVG-Snapshot enthält die Prüfdaten und den SHA-256-Hash des ursprünglichen Wheels. `python build_data.py --source kanjivg-20260714-py3-none-any.whl` regeneriert den Snapshot aus dem Original. Siehe auch `graph_sources/README.md`.

## Tests

```bash
python -m unittest discover -s tests -p 'test_*.py' -v
node --test tests/*.test.cjs
```

Optionaler Browser-E2E-Test (Playwright/Chromium müssen separat in der Testumgebung verfügbar sein; keine Laufzeitabhängigkeit). Starte den Server mit einem **leeren temporären Datenordner** und Port 18765; führe dann `node tests/browser-e2e.cjs` aus. `ATLAS_TEST_URL` und `CHROMIUM_PATH` können gesetzt werden. Der Test legt Lernkarten und Notizen an, deshalb nicht gegen deine echten Daten ausführen.

Anki-Integration und automatische Vorschläge zur Kanji-Auswahl werden auf spätere Releases verschoben.
