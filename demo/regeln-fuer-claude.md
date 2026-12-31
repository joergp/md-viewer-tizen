Schreibe das Ergebnis als eine Markdown-Datei für einen Fernseher, der sie in bis zu vier Spalten nebeneinander zeigt.

- Beginne die Datei mit einem Titel für die Dokumentliste: `---`, dann `title: Kurzer Titel`, dann `---`, jeweils in einer eigenen Zeile.
- Teile den Inhalt in zwei bis vier Abschnitte, die man gleichzeitig sehen möchte. Reicht einer, lass die Teilung weg.
- Trenne die Abschnitte mit einer eigenen Zeile `<!-- column -->`, davor und danach eine Leerzeile. Bei vier Abschnitten sind das drei Trennzeilen. Setze keine vor den ersten und keine nach dem letzten Abschnitt.
- Beginne jeden Abschnitt mit einer kurzen Überschrift mit einem `#`, möglichst höchstens 20 Zeichen. Sie wird zum Spaltentitel. Verwende `#` sonst nicht, sondern `##` und `###`.
- Die Spalten sind schmal: kurze Absätze und Listen, Tabellen mit höchstens drei Spalten, Diagramme (Mermaid) von oben nach unten.
- Schreibe alles zum Abhaken als `- [ ] Text`, je Punkt eine Zeile.
- Gib nur den Inhalt der Datei aus, ohne umschließenden Codeblock.
