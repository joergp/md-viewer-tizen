# So funktioniert der Viewer

## Dokument auf den TV bringen

1. **Handy oder PC:** Den QR-Code auf der Startseite scannen. Es öffnet sich eine Webseite, die der TV selbst bereitstellt. Dort Text einfügen, eine Datei wählen oder einen Link senden.
2. **USB-Stick:** `.md`-Dateien auf einen Stick kopieren, einstecken und auf der Startseite *USB-Stick* wählen. Bilder daneben werden mit angezeigt.
3. **Webadresse:** Den Link zu einer `.md`-Datei eingeben, zum Beispiel aus GitHub.

> Handy und TV müssen im selben Netzwerk sein. Empfangen wird nur, solange die App offen ist.

## Fernbedienung

| Taste | Beim Lesen |
| --- | --- |
| Hoch, Runter | Scrollen |
| Links, Rechts | Seitenweise blättern |
| Kanal hoch, runter | Seitenweise blättern |
| OK | Menü mit Inhalt, Schriftgröße und Farben |
| Zurück | Zur Startseite |

## Was dargestellt wird

- [x] Listen, Tabellen, Zitate und Fußnoten[^1]
- [x] Bilder aus dem Web und vom USB-Stick
- [ ] Formeln und Mermaid-Diagramme

```js
function gruss(name) {
  // Code wird farbig hervorgehoben
  return `Hallo ${name}, ${40 + 2}!`;
}
```

[^1]: Fußnoten stehen am Ende des Dokuments.
