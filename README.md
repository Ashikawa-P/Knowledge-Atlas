# Knowledge Atlas

**Entdecke, was du weißt. Erkenne, was du als Nächstes lernen kannst.**

Knowledge Atlas ist eine vollständig lokal nutzbare Lernanwendung, die interaktive 3D-Wissensnetze, persönliche Notizen und Spaced Repetition vereint. Statt einer starren Reihenfolge von Karteikarten erkundest du selbst die Zusammenhänge zwischen Wissenselementen und entscheidest, was du als Nächstes lernen möchtest.

Ursprünglich als Lernwerkzeug für japanische Kanji entwickelt, eignet sich die Anwendung mittlerweile für beliebige Wissensgebiete.

<p align="center">
  <img src="https://i.imgur.com/l62S2Cq.jpeg" alt="Word Matching Review setup" width="1000">
</p>

## Funktionen

- Interaktive dreidimensionale Wissensnetze mit farblich visualisiertem Lernfortschritt.
- Integriertes Japanisch-Netz mit allen 2.136 Jōyō-Kanji, insgesamt 2.538 Zeichen und Bestandteilen sowie 5.006 Struktur- und Variantenbeziehungen.
- Eigene Wissensnetze mit individuellen Symbolen, Wissensknoten und Abhängigkeiten.
- Explorer zur Navigation zwischen Bestandteilen, Voraussetzungen und weiterführenden Konzepten.
- Persönliche Markdown-Notizbücher mit Bildern, die auch auf der Kartenrückseite angezeigt werden.
- Spaced Repetition mit FSRS-6, vier Bewertungsstufen und selbst gewählten neuen Lernkarten.
- Optionale tägliche Lernvorschläge, pro Wissensnetz konfigurierbar (standardmäßig fünf).
- Manuelle Markierung bereits beherrschter Wissenselemente.
- Import und Export von Wissensnetzen im `.atlas.json`-Format sowie Ergänzung bestehender Netze anhand stabiler Schlüssel.
- Vollständige SQLite-Sicherungen zur Übertragung zwischen Android, Windows und Linux.

Lernvorschläge bevorzugen passende Voraussetzungen. Sie können ignoriert werden und melden keine Karten automatisch zum Lernen an. Die Graphfarben basieren auf erfolgreichen Wiederholungen in Folge beziehungsweise manuellen Markierungen; sie sind kein wissenschaftlich validiertes Maß für Verständnis.

## Installation

Lade unter **Releases** das Paket für dein Betriebssystem herunter.

| Plattform | Voraussetzungen | Start |
| --- | --- | --- |
| Android | Android 8.0+ (API 26), aktuelle System WebView empfohlen | APK installieren |
| Windows | x86-64, vorhandener Browser | ZIP entpacken und `Knowledge_Atlas.exe` ausführen |
| Linux | x86-64, glibc, vorhandener Browser | tar.gz entpacken und `./Knowledge_Atlas` ausführen |

Die Desktop-Pakete enthalten ihre eigene Python-Laufzeit. Eine zusätzliche Python-Installation oder die Installation von Python-Paketen ist nicht erforderlich. Die Oberfläche wird im vorhandenen Browser über einen ausschließlich lokal erreichbaren HTTP-Dienst geöffnet. Das Konsolenfenster bleibt während der Nutzung geöffnet.

Falls unter Linux die Ausführungsrechte fehlen:

```sh
chmod +x Knowledge_Atlas Knowledge_Atlas.sh
```

Android-Nutzer, die von einer privaten Testversion wechseln, sollten vor der Installation einer anders signierten APK ihre Datenbank sichern.

## Daten und Portabilität

Knowledge Atlas benötigt weder einen Account noch einen Cloud-Dienst oder eine Internetverbindung für den regulären Betrieb. Unter Windows und Linux werden persönliche Inhalte und Lernstände direkt im Programmordner in `data/kanji_atlas.sqlite3` gespeichert. Beende die Anwendung, bevor du den Ordner kopierst oder verschiebst.

Über die Einstellungen kannst du vollständige SQLite-Sicherungen auf allen unterstützten Plattformen exportieren und wiederherstellen. Eine Wiederherstellung ersetzt den aktuellen Datenbankstand; sie ist keine inkrementelle Synchronisation. Atlas-Dateien übertragen Netzinhalte, nicht persönliche Lernstände. Übereinstimmende stabile Netz- und Notizschlüssel erlauben ergänzende Importe, ohne bestehende Notizen oder Lernstände zu überschreiben.

## Lernkonzept

Knowledge Atlas unterscheidet zwei sich ergänzende Aspekte des Lernens:

- **Verständnis:** Neue Konzepte mit bereits vorhandenem Wissen verbinden.
- **Abrufbarkeit:** Den gezielten Abruf dieser Konzepte durch Wiederholung festigen.

Das Wissensnetz macht die Verbindungen zwischen Konzepten sichtbar. FSRS übernimmt die Planung ihrer Wiederholungen. Welche Konzepte als Nächstes gelernt werden, entscheidest du selbst. Die dargestellten Abhängigkeiten sind eine Lernhilfe und bei Kanji keine Aussage über deren historische Etymologie.

## Entwicklung

Android und Desktop verwenden dieselbe Oberfläche auf Basis von HTML, CSS, JavaScript und WebGL mit Canvas-Fallback.

- `AndroidAtlas/` – Android-Anwendung, Java, SQLite, Build-Skript, Assets und Tests.
- `DesktopAtlas/` – Python-/SQLite-Backend, Go-Starter, Assets, Beispiele und Tests.

Details zu den Build-Voraussetzungen und Befehlen stehen in den plattformspezifischen README-Dateien. Die Desktop-Anwendung kann auch mit installiertem Python 3.11+ und SQLite aus dem Quellcode gestartet werden:

```sh
cd DesktopAtlas
python3 server.py
```

Unter Linux lassen sich die Desktop-Pakete mit `bash DesktopAtlas/build_desktop.sh` erstellen. Dabei werden festgelegte Laufzeitpakete heruntergeladen. Android-Builds verwenden `AndroidAtlas/build.sh`, das Android SDK und ECJ. Das aktuelle Android-Build-Skript ist für Testsignaturen ausgelegt; eine öffentliche Veröffentlichung erfordert eine separat konfigurierte, privat verwahrte Release-Signatur.

Bei Änderungen an der Oberfläche sind die Assets beider Projekte synchron zu halten.

## Stand der Veröffentlichung

Version 1.0.0 bringt den Funktionsumfang von Android 0.6.2 auf Windows und Linux. Das Linux-Paket und die zentralen Desktop-Arbeitsabläufe wurden getestet. Der Windows-Starter wurde plattformübergreifend kompiliert, jedoch noch nicht auf einem echten Windows-System ausgeführt. Die Android-Anwendung wurde kompiliert, für Tests signiert und mit einer simulierten Bridge geprüft; ein physischer Gerätetest steht noch aus.

## Mitwirken

Fehlermeldungen und Verbesserungsvorschläge sind willkommen. Hinweise findest du in [CONTRIBUTING.md](CONTRIBUTING.md). Bei Korrekturen der Kanji-Strukturen bitte die betroffenen Zeichen und die gewünschte Zerlegung angeben.

## Lizenzen und Danksagungen

Die mitgelieferten Fremdlizenzen und Quellen sind in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) sowie den jeweiligen Lizenzdateien im Quellcode dokumentiert. Die Lizenz für den eigenen Anwendungscode muss vor der Veröffentlichung vom Repository-Inhaber festgelegt werden. Drittmaterialien behalten ihre jeweiligen Lizenzen.
