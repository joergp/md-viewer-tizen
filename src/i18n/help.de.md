# Hilfe

```mermaid
flowchart LR
  H[Handy oder PC] -->|WLAN| S(Webseite auf dem TV)
  W[Webadresse] --> V
  U[USB-Stick] --> V
  S --> V{{Markdown Viewer}}
```

## Dokument auf den TV bringen

1. **Handy oder PC:** Den QR-Code auf der Startseite scannen. Es öffnet sich eine Webseite, die der TV selbst bereitstellt. Dort bis zu vier Dateien oder Texte auf einmal senden oder einen Link.
2. **Webadresse:** Den Link zu einer `.md`-Datei eingeben, zum Beispiel aus GitHub.
3. **USB-Stick:** `.md`-Dateien auf einen Stick kopieren, einstecken und auf der Startseite *USB-Stick* wählen. Bilder daneben werden mit angezeigt.

> Handy und TV müssen im selben Netzwerk sein. Empfangen wird nur, solange die App offen ist.

Neben dem QR-Code steht, wie gut das WLAN des TVs gerade ist. Bei *WLAN schwach* erreicht das Handy die Webseite oft nicht. Das Handy kann aber auch selbst schlechten Empfang haben, das sieht der TV nicht.

## Fernbedienung

| Taste | Beim Lesen |
| --- | --- |
| Hoch, Runter | Scrollen |
| Hoch, Runter zweimal schnell | Zum Anfang oder Ende |
| Links, Rechts | Seitenweise blättern, bei mehreren Dokumenten die Spalte wechseln |
| Kanal hoch, runter | Seitenweise blättern |
| OK | Menü mit Inhalt, Schriftgröße und Farben |
| OK auf einer Checkbox | Abhaken (nur beim Hervorheben), gedrückt halten öffnet das Menü |
| Zurück | Zur Startseite, *Weiterlesen* bringt die Spalten zurück |

## Mehrere Dokumente nebeneinander

Bis zu vier Dokumente passen nebeneinander. Im Menü holt *Markdown-Dokument hinzufügen* ein weiteres dazu: aus der Liste, vom USB-Stick, aus dem Web oder vom Handy. *Verschieben* ändert die Reihenfolge, *Schließen* entfernt die Spalte. Das Dokument bleibt auf dem TV gespeichert.

Auch ein einzelnes Dokument kann mehrere Spalten füllen: Eine eigene Zeile mit `<!-- column -->` beginnt die nächste Spalte.

## Hervorheben

Für Kochrezepte und Anleitungen: Ist *Hervorheben* eingeschaltet, springen *Hoch* und *Runter* von Punkt zu Punkt und der aktuelle ist deutlich markiert. Bei einem einzelnen Dokument blättern *Links* und *Rechts* weiter zum Nachsehen: Nach zehn Sekunden springt die Anzeige zurück (auch nach dem Sprung zum Anfang oder Ende), mit *Hoch* oder *Runter* geht es auf der gezeigten Seite weiter. Einschalten geht im Menü beim Lesen, in den *Einstellungen* und auf der Webseite.

Checkboxen (`- [ ]`) hakt *OK* ab. Der Haken bleibt auf dem TV gespeichert, bis das Dokument neu gesendet wird. Zum Ausprobieren:

- [x] Hervorheben einschalten
- [ ] Diese Zeile mit OK abhaken

## Dokumente bearbeiten

Auf der Webseite unter *Dokumente auf dem TV* lassen sich gespeicherte Dokumente öffnen, ändern und löschen.

## Wer darf senden und bearbeiten?

Normalerweise jeder im selben Netzwerk. In den *Einstellungen* lässt sich eine PIN einschalten, die dann auf der Startseite steht.

## Beispiel: farbiger Code

```js
// Codeblöcke werden je nach Sprache eingefärbt
const minuten = 12;
console.log(`Backzeit: ${minuten} Minuten`);
```
