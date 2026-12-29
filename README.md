# Markdown Viewer für Samsung TV

Eine Tizen-App, die Markdown-Dokumente auf dem Fernseher darstellt. Der TV stellt dafür selbst eine kleine Webseite im Heimnetz bereit, auf der man Text einfügen, eine Datei hochladen oder einen Link senden kann.

![Startseite auf dem TV](docs/start.png)

## Installieren mit Apps2Samsung

1. Am TV *Apps* öffnen, `12345` eingeben, *Developer Mode* einschalten und die IP des Rechners eintragen. Danach den TV neu starten.
2. [`dist/MarkdownViewer.wgt`](dist/MarkdownViewer.wgt) herunterladen und in Apps2Samsung als eigene WGT-Datei installieren.

Das Paket ist unsigniert, die Signatur muss Apps2Samsung beim Installieren erzeugen. Ab Tizen 7 ist dafür ein Samsung-Konto nötig. Vorgesehen ist die App für TVs ab Modelljahr 2018 (Tizen 4.0).

Bleibt die App beim Laden stehen, zeigt [`dist/Starttest.wgt`](dist/Starttest.wgt), ob das Gerät eigene Pakete überhaupt startet. Unten links auf der Startseite steht beim Start der aktuelle Schritt oder die Fehlermeldung.

## Dokumente auf den TV bringen

| Weg | So geht es |
| --- | --- |
| Handy oder PC | QR-Code auf der Startseite scannen, dann Text einfügen, Datei wählen oder Link senden |
| Webadresse | Adresse einer `.md`-Datei am TV eingeben. Links zu GitHub, GitLab und Gist werden umgewandelt |
| USB-Stick | `.md`-Dateien auf den Stick kopieren, *USB-Stick* wählen. Bilder neben der Datei werden angezeigt |
| Kommandozeile | siehe unten |

```sh
curl --data-binary @notizen.md "http://<TV-IP>:8765/api/doc?name=notizen.md"
```

Ist die PIN eingeschaltet, kommt `-H "X-Pin: 1234"` dazu. Die Antwort kommt erst, wenn das Dokument auf dem Bildschirm ist.

Wird eine Datei mit demselben Namen erneut gesendet, ersetzt sie die alte und der TV bleibt an derselben Stelle. Die letzten 50 Dokumente bleiben auf dem TV gespeichert.

## Fernbedienung beim Lesen

Hoch und Runter scrollen, Links und Rechts oder die Kanaltasten blättern seitenweise. OK öffnet das Menü mit Inhaltsverzeichnis, Schriftgröße, Hell/Dunkel und Hervorheben. Zurück führt zur Startseite.

## Hervorheben

Für Kochrezepte und Anleitungen: Hoch und Runter springen von Punkt zu Punkt (Überschrift, Absatz, Listenpunkt, Tabellenzeile, Bild, Codeblock, Diagramm), der aktuelle ist markiert, der Rest abgedunkelt. Links und Rechts blättern wie sonst; nach zehn Sekunden springt die Anzeige zur Markierung zurück, mit Hoch oder Runter wandert die Markierung auf die gezeigte Seite. Einschalten geht im Menü beim Lesen, in den Einstellungen und im Webformular.

## Sprachen

Deutsch und Englisch. Die App richtet sich nach der Sprache des Geräts, in den Einstellungen lässt sie sich festlegen. Das Webformular richtet sich nach dem Browser. Für eine weitere Sprache `src/i18n/<kürzel>.json` und `help.<kürzel>.md` anlegen und in `languages.js` und `src/app/i18n.js` eintragen; `npm test` prüft, ob alle Texte da sind.

## Sicherheit

- Senden kann jedes Gerät im selben Netzwerk. Webseiten, die dort jemand geöffnet hat, können es nicht: Anfragen mit fremder Herkunft werden abgewiesen.
- In den Einstellungen lässt sich eine PIN einschalten. Nach fünf Fehlversuchen ist ein Gerät eine Minute gesperrt.
- Er läuft nur, während die App benutzt wird, und beendet sich spätestens etwa 100 Sekunden danach.
- Die Übertragung im Heimnetz ist unverschlüsselt (HTTP).
- HTML in Dokumenten wird bereinigt, Skripte werden nie ausgeführt.

## Grenzen

- Formeln werden als Text angezeigt.
- Mermaid-Diagramme brauchen ein neueres Gerät, geprüft mit Chromium 85 (Tizen 6.5). Sonst erscheint ihr Quelltext.
- Bei eingefügtem oder hochgeladenem Text erscheinen nur Bilder mit vollständiger Webadresse.

## Entwickeln

```sh
npm install
npm run dev    # http://localhost:8000, Dienst läuft lokal mit
npm test
npm run build  # erzeugt dist/MarkdownViewer.wgt
```

- `src/app` ist die Oberfläche auf dem TV.
- `src/diagrams` enthält zwei Zeichner: beautiful-mermaid (schnell, im Web Worker) für Fluss-, Zustands-, Sequenz-, Klassen- und ER-Diagramme, Mermaid für alles andere. `simple.js` entscheidet zeilenweise und gibt im Zweifel an Mermaid ab. Mermaid 11 ist Absicht: Version 13 nutzt CSS-Farbfunktionen, die Tizen 6.5 nicht kennt.
- `design/icon.svg` ist die Vorlage für `src/app/icon.png`.
- `src/service` ist der Node.js-Dienst mit dem Webserver und der Sendeseite. Er ist in ES5 geschrieben, weil ältere TVs eine sehr alte Node-Version haben.
- Die App findet den Dienst über `127.0.0.1`, Port 8765 bis 8769, und holt neue Dokumente per Long-Poll ab.
- Für ein Update die Version in `package.json` erhöhen; daran erkennt die App einen noch laufenden alten Dienst.

Grundlagen: [Web Service](https://docs.stg.tizen.org/application/web/guides/applications/service-app/), [USB-Speicher](https://developer.samsung.com/smarttv/develop/guides/data-handling/handling-usb-storages.html), [Browser-Versionen der TVs](https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html)
