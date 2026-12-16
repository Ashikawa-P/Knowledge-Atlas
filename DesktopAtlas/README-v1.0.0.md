# Knowledge Atlas 1.0.0 — Desktop

Portable Offline-Version für Windows x86-64 und GNU/Linux x86-64 (glibc). Die Anwendung bietet denselben Funktionsumfang und dieselbe 3D-Oberfläche wie Android: Kanji-Grundnetz, eigene Wissensnetze, Markdown/Bilder, FSRS, Stern-Markierungen, tägliche Lernvorschläge pro Netz, erweiterbare Atlas-Decks.

## Start

Windows: ZIP vollständig entpacken und `Knowledge_Atlas.exe` starten. Alternativ `Knowledge_Atlas.cmd`. Die EXE ist ein lokal gebauter, nicht mit einem Windows-Authenticode-Zertifikat signierter Launcher. Keine Installation oder Administratorrechte notwendig.

Linux: Archiv vollständig entpacken und im entpackten Ordner `./Knowledge_Atlas` ausführen. Alternativ `./Knowledge_Atlas.sh`. Eine x86-64-Distribution mit glibc und ein vorhandener Browser sind erforderlich. Keine pip- oder Python-Installation nötig; die mitgelieferte Python-Laufzeit wird automatisch genutzt. Ausführungsrechte gegebenenfalls mit `chmod +x Knowledge_Atlas Knowledge_Atlas.sh` setzen.

Beide Starter öffnen nach dem Start die Anwendung als Browser-App-Fenster (Chromium/Chrome/Edge, falls verfügbar) oder im Standardbrowser. Der lokale HTTP-Server bindet ausschließlich an 127.0.0.1 auf einem freien Port und gibt eine URL im Terminal aus. Er benötigt keine Internetverbindung, keine Cloud und keinen Account. Browser-WebGL wird für den 3D-Graph genutzt; ein Canvas-Fallback ist vorhanden. Terminal während der Nutzung geöffnet lassen; zum Beenden Strg+C. Das Konsolenfenster dient auch zum Diagnostizieren von Startproblemen. Es darf immer nur eine Serverinstanz pro Datenordner laufen.

## Daten und Portabilität

Alle persönlichen Inhalte und Lernstände liegen in `data/kanji_atlas.sqlite3` direkt im entpackten Programmordner. Es gibt keine Browser-basierte Lernstandspeicherung. Beim Kopieren des Ordners die Anwendung vorher beenden. Aus einem schreibgeschützten Installationsordner kann die Anwendung keine Daten speichern.

Über das Zahnrad → SQLite sichern bzw. SQLite wiederherstellen lassen sich vollständige Backups zwischen Windows, Linux und Android übertragen (Schema 4). Ein SQLite-Restore ersetzt den gesamten aktuellen Stand; zum Schutz bleibt die bisherige Datei als `data/kanji_atlas.previous.sqlite3` erhalten. Die Restore-Validierung prüft Datenbankstruktur, Version, Netzschlüssel, Beziehungen und Karten; bei inkompatiblen oder beschädigten Dateien bleibt die aktive Datenbank unverändert. Normale `.atlas.json`-Netzdateien exportieren Inhalte, nicht persönliche Lernstände. Gleichlautende Netzschlüssel ergänzen bestehende Netze ohne Duplikate. Es gibt keine automatische Synchronisation. Alte Datenbankversionen 1–3 werden beim Öffnen atomar auf Schema 4 migriert.

Für einen Test ohne persönliche Daten: zuerst `examples/Mathematik.atlas.json` importieren, danach `examples/Mathematik_Erweiterung.atlas.json`. Wiederholte Imports der Erweiterung verändern die Zahl der Notes nicht.

## Technische Grundlage

Gemeinsame HTML/CSS/JavaScript-Assets (identisch mit Android), Python-Desktop-Backend auf SQLite, originales Py-FSRS 6.3.0 über die mitgelieferten Wheels, keine externen Dienste. Desktop enthält eine portable CPython-3.13.11-Laufzeit und einen kleinen nativen Go-Launcher. Windows verwendet das offizielle CPython-Embed-Paket; Linux das python-build-standalone-Paket (install_only_stripped, 20251209). Die mitgelieferten Laufzeitlizenzen befinden sich im runtime-Ordner bzw. im jeweiligen Python-Paket, die Go-Lizenz in THIRD-PARTY-GO.txt, die Daten- und Bibliothekslizenzen in assets und vendor. Die Source-Version kann auch mit installiertem Python 3.11+ und SQLite verwendet werden: `python3 server.py`. Optionen: `--no-browser`, `--port 8000`, `--data-dir /pfad/zum/ordner`.

Geprüft: Linux mit mitgelieferter CPython-Laufzeit und echten HTTP-Endpunkten im Desktop-Browser: 3D-Graph, unabhängige Netze, Markdown/Bilder, FSRS, Stern-Markierungen, Import/Export und Erweiterung mit identischen Schlüsseln, Vorschlagsgrenzen, Löschen, SQLite-Backup/Restore einschließlich Ablehnung einer ungültigen Datei, Migration und fortbestehende Lernstände. Android-APK gebaut und mit der bisherigen Testsignatur signiert. Windows-Launcher als PE x86-64 gebaut, native Windows-Ausführung sowie der Test auf einem physischen Android-Gerät stehen noch aus.
