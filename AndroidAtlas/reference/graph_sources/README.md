# Strukturpflege

Die Daten in diesem Ordner sind abgeleitet aus KanjiVG © Ulrich Apel und Mitwirkende, CC BY-SA 3.0 (siehe dist/KanjiVG-LICENSE.txt). Upstream: https://github.com/KanjiVG/kanjivg und https://pypi.org/project/kanjivg/ (Version 20260714; SHA-256 in kanjivg_records.json). Abgeleitete Daten inklusive der manuellen Korrekturdatei stehen ebenfalls unter CC BY-SA 3.0.

kanjivg_records.json enthält direkte Strichgruppen, keine SVG-Zeichenpfade. overrides.json enthält bewusst separate, unabhängig formulierte grafische Lernzerlegungen; sie ersetzen jeweils die automatische Zerlegung des angegebenen Zeichens. Die Anzahl und der Strichumfang einer Komponente beziehen sich auf die japanische Form. Manchmal ist ein Bestandteil in einem zusammengesetzten Kanji verkürzt; das ist keine etymologische Aussage. Die Prüfinformationen sind nicht Bestandteil der regulären Explorer-Oberfläche.

Regenerieren: python build_data.py. Die Knotenidentitäten und Metadaten des mitgelieferten Graphen bleiben dabei erhalten. Optional: python build_data.py --layout (NumPy und SciPy). Die Prüfsuite validiert Reproduzierbarkeit, Zyklenfreiheit und typische Korrekturen.
