# GitHub-Repository einrichten

Repository-Name: Knowledge-Atlas

Beschreibung:
Entdecke Wissen in interaktiven 3D-Netzwerken, erkenne Abhängigkeiten und gestalte deinen eigenen Lernpfad. Mit persönlichen Notizen, FSRS und vollständig lokaler Datenspeicherung.

Motto:
Entdecke, was du weißt. Erkenne, was du als Nächstes lernen kannst.

Topics:
knowledge-graph, spaced-repetition, fsrs, active-recall, flashcards, learning, education, kanji, japanese-learning, graph-visualization, webgl, sqlite, offline-first, local-first, cross-platform, android, windows, linux, wissensnetz, selbstbestimmtes-lernen

Release-Titel: Knowledge Atlas v1.0.0 – Erste plattformübergreifende Veröffentlichung
Git-Tag: v1.0.0
Standardbranch: main

## Checkliste vor der öffentlichen Veröffentlichung

1. Anwendungsquellcode entpacken und die Dateien dieses Pakets einschließlich der versteckten Dateien in das Hauptverzeichnis kopieren. Die neue README ersetzt die bisherige Haupt-README; plattformspezifische README-Dateien behalten.
2. Testsignaturschlüssel in `AndroidAtlas/signing/` aus dem zu veröffentlichenden Quellcode entfernen, auch aus eventuell zusätzlich bereitgestellten Quellarchiven. Keine privaten Produktionsschlüssel in das Repository oder die Releases hochladen.
3. Die bisherige APK ist mit einem im privaten Quellpaket enthaltenen Testschlüssel signiert. Für die öffentliche Veröffentlichung einen neuen, privat verwahrten Produktionsschlüssel verwenden, die Signaturkonfiguration des Android-Build-Skripts entsprechend anpassen, die APK neu signieren und auf einem Android-Gerät überprüfen. Nutzer der bisherigen Testversion sollten vor dem Wechsel zu einer anders signierten APK ihre Datenbank sichern.
4. Eine Lizenz für den eigenen Anwendungscode auswählen. MIT ist eine mögliche Option, sofern eine möglichst unkomplizierte Weiterverwendung erwünscht ist. Die Lizenzentscheidung wurde nicht vorweggenommen. Alle Fremdlizenzen beibehalten und die Weitergabebedingungen der enthaltenen und abgeleiteten Daten, besonders der Kanji-Metadaten, prüfen.
5. Die zu versionierenden Dateien kontrollieren und persönliche Daten sowie generierte Build-Produkte ausschließen. Erst dann den Quellcode einchecken.
6. Windows und Android auf den Zielgeräten testen; bis dahin die noch ausstehenden Gerätetests in den Release Notes nennen.
7. Den Tag `v1.0.0` auf dem Release-Commit erstellen. Den Inhalt aus `RELEASE_NOTES_v1.0.0.md` als Release-Text einfügen. Die finalen Windows- und Linux-Pakete und die neu signierte Android-APK anhängen. GitHub erzeugt automatisch Quellcodearchive des Tags; ein zusätzliches Quellarchiv ist optional. Das bisherige Quellarchiv mit dem Testschlüssel nicht veröffentlichen.
8. Optional SHA-256-Prüfsummen anhand der finalen Release-Dateien erstellen, reale Screenshots der Anwendung ergänzen und Issues sowie private Schwachstellenmeldungen aktivieren.

Empfohlene Issue-Labels: bug, enhancement, documentation, android, desktop, performance, data-quality.
