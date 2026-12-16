# Knowledge Atlas 1.2.1 — Ausdrücke, Bedeutungen und Relationen

## Lernen
Ein Ausdruck besteht aus seinem Text und einer optionalen sprachlichen Repräsentation (Bedeutung). Eine Relation ist ein eigenständiges Objekt mit zwei Ausdrücken, Relationsart und Richtung. Im Explorer stehen Bedeutungen direkt unter den zugehörigen Ausdrücken.

„+ Lernen“ erzeugt standardmäßig für jede direkte Relation eine Ausdruckskarte (fehlender Nachbarausdruck) und eine Relationskarte (fehlende Art und Richtung), dazu eine Bedeutungskarte, wenn eine Bedeutung hinterlegt wurde. Ausdruckskarten beeinflussen die Farbe des abgefragten Nachbarn, Relationskarten die Farbe der Relation, Bedeutungskarten die Farbe des ausgewählten Ausdrucks. Bedeutungen sichtbarer Ausdrücke werden auf den Karten mit angezeigt; die gesuchte Bedeutung bzw. der gesuchte Ausdruck bleibt bis zur Auflösung verborgen. Die Farbe zeigt die Anzahl aufeinanderfolgender erfolgreicher Bewertungen (Grün: mindestens vier). Bei mehreren Lernkontexten gilt der niedrigste Stand, manuelle Beherrschung überschreibt ihn für den entsprechenden Ausdruck.

Im Drei-Punkte-Menü:
- **Komplett gelernt** markiert den Ausdruck als beherrscht. Ohne Kapselung wird sein Lernpaket ausgesetzt.
- **Kapselung zulassen** aktiviert die Kapselkarte automatisch, sobald sämtliche direkten Ausdrucks- und Relationskarten grün sind oder der Ausdruck manuell als beherrscht markiert ist. Die Bedeutungskarte bleibt separat. Auf der Vorderseite steht nur der Ausdruck, auf der Rückseite seine direkten Relationen inklusive Nachbarausdrücken und deren Bedeutungen.
- **Nur Bedeutung lernen** beschränkt das Lernpaket auf die Bedeutungskarte. Bereits angelegte Verbindungskarten behalten Lernstand und Historie, werden jedoch nicht abgefragt. Kapselung ist in diesem Modus vorübergehend deaktiviert; nach Ausschalten wird der vorherige Modus wiederhergestellt.

## Daten und Kompatibilität
Schema 6 migriert bestehende SQLite-Datenbanken. Notizen und Bildanhänge werden aus der aktiven Datenbank entfernt, das Notizbuch entfällt vollständig. Bestehende externe Sicherungen bleiben unverändert. Lernhistorien, Ausdrücke und Relationen bleiben erhalten. Die ursprüngliche Kanji-Datenbasis enthält 2.538 Ausdrücke und 5.006 Relationen (37 ungerichtete Varianten); für 2.473 Ausdrücke werden vorhandene Wörterbuchglossen als Bedeutung übernommen. Für die anderen Ausdrücke können Bedeutungen ergänzt werden.

Atlas-Decks der Versionen 1, 2 und 3 sind importierbar. Version 3 exportiert Ausdrücke mit id, text, meaning und p, sowie Relationsart und Richtung. Alte strukturierte summary-Felder werden als Bedeutung übernommen; Notizen, Markdown und Bildanhänge werden nicht übernommen. Stabile Netz- und Ausdrucksschlüssel erlauben erweiternde Importe, wobei vorhandene lokale Daten Vorrang haben. Lernhistorien sind Bestandteil der plattformübergreifenden SQLite-Sicherung. Änderungen der Bedeutung erzeugen eine neue Bedeutungskarte; die bisherige Historie bleibt archiviert.

## Plattformen
- AndroidAtlas: native Android-App, Java/SQLite/FSRS mit gemeinsamen Web-Assets. Build mittels build.sh. Gleiches Paket und Signaturschlüssel wie v1.1.0.
- DesktopAtlas: portable Windows-/Linux-x64-Version, Python/SQLite/FSRS und native Go-Starter. build_desktop.sh erstellt beide Archive.
- Frontend-Assets zwischen AndroidAtlas/assets und DesktopAtlas/assets synchron halten. Kein Cloud-Sync.

## Prüfung
DesktopAtlas/tests/model-v6.py prüft die drei Kartentypen, Bedeutung-only-Modus, automatische Kapselung mit vier echten erfolgreichen FSRS-Bewertungen pro Verbindungskarte, manuelle Freigabe, isolated meaning, SQLite-Backup und optional die Migration eines echten v1.1.0-Backups (Pfad zum alten DesktopAtlas als Argument).
DesktopAtlas/tests/model-v6-e2e.cjs prüft die mobile Browser-Oberfläche mit einem lokalen Desktop-Server auf Port 18765 einschließlich Kanji-Netz, Erstellen, Lernmodus, Karteikarten und Deck-Import/Export. Frühere Tests dokumentieren ältere Modelle und erwarten teilweise die damalige Oberfläche.

## Android-Hotfix 1.2.1
Androids SQLite-Migration wertet die von PRAGMA secure_delete zurückgegebene Zeile per Cursor aus. Die Schemaversion 6 wird erst am Ende der erfolgreichen Transaktion gesetzt. Die Android-Version kann über 1.2.0 installiert werden; ein Datenreset ist nicht erforderlich. Desktop-Versionen werden ebenfalls als 1.2.1 ausgeliefert; ihre Lernlogik bleibt unverändert.
