# Markdown Viewer for Samsung TV

A Tizen app that displays recipes and other Markdown documents on the TV, up to four side by side. Mermaid diagrams are supported. The TV itself serves a small web page on the home network where you can paste text, upload a file or send a link.

![Start screen on the TV](docs/start.png)

![Three documents side by side](docs/columns.png)

![Web form with live preview](docs/web-form.png)

## Installing with Apps2Samsung

Add `https://github.com/joergp/md-viewer-tizen` in Apps2Samsung under *Settings > Installing > Your sources*, or download `MarkdownViewer.wgt` from the [latest release](https://github.com/joergp/md-viewer-tizen/releases/latest) and install it as a custom WGT file.

The package is unsigned; Apps2Samsung has to sign it during installation. From Tizen 7 on, this requires a Samsung account. The app is intended for TVs from model year 2018 on (Tizen 4.0).

## Getting documents onto the TV

| Method | How it works |
| --- | --- |
| Phone or PC | Scan the QR code on the start screen, then send up to four files or pasted texts at once, or a link |
| USB drive | Copy `.md` files to the drive and choose *USB drive*. Images next to the file are displayed |
| Web address | Enter the address of an `.md` file on the TV. Links to GitHub, GitLab and Gist are converted |
| Command line | See below |

```sh
curl --data-binary @notes.md "http://<TV-IP>:8765/api/doc?name=notes.md"
```

Append `&place=add` to show the document next to those already open. If the PIN is enabled, add `-H "X-Pin: 1234"`. The response arrives only once the document is on the screen.

Sending a file with the same name again replaces the old one, and the TV stays at the same position. The last 50 documents are kept on the TV; *Delete all documents* in the menu and in the settings removes them.

### Wi-Fi indicator

The start screen shows the TV's Wi-Fi quality next to the QR code, updated every ten seconds. It combines the signal strength reported by the TV with a real test, five connections to the router; two or more lost ones out of five count as weak. It cannot see the reception of the phone.

### Editing in the browser

Text pasted into the web form gets a live preview (diagrams appear as source there). The form also lists the documents stored on the TV, edits them with the same preview and deletes them. If a document is open on the TV, saving updates it there. Checkboxes ticked on the TV in the meantime are kept; if the document was replaced, the form warns before overwriting. Only the TV's copy changes, not the file on a USB drive or on the web.

## Remote control while reading

Up and down scroll; pressing one twice quickly goes to the start or end. Left and right or the channel keys turn pages. OK opens the menu with the table of contents, font size, light/dark, color scheme and highlighting. Back returns to the start screen, where *Continue reading* reopens the documents that were open last, with the same columns and positions, even after restarting the app.

## Several documents side by side

Up to four documents can be open at once, each in its own column with its own scroll position and highlight. Left and right then switch between the columns; the channel keys still turn pages.

- **Web form:** With two or more documents, *Show side by side* is preselected. Without it, only the first one is opened and the others go to the document list.
- **Add Markdown Document** in the menu opens the document selection. Whatever is chosen there or sent from the phone meanwhile becomes a new column.
- **Move** carries the column left or right, **Close** removes it; the document stays in the list.

The column title is the `#` heading at the start of the document, which is then left out of the text, or else the file name without its extension.

### One document in several columns

A line containing only `<!-- column -->` starts a new column. Other Markdown viewers do not show it.

```markdown
# Ingredients
- [ ] 300 g rice

<!-- column -->

# Steps
1. Fry the rice
```

The document stays one entry in the list (named by `title:` in the front matter, or else its first heading), marked with a column symbol, and opens with all its columns. Markers in code blocks do not count, empty sections are skipped, and anything after the fourth section stays in the fourth column. See [`demo/5-spalten.md`](demo/5-spalten.md).

## Highlighting

For recipes and instructions: up and down jump from item to item (heading, paragraph, list item, table row, image, code block, diagram). The current item is highlighted and the rest is dimmed. With a single document, left and right turn pages as usual; after ten seconds the view jumps back to the highlight (also after a double press), while up or down moves the highlight onto the page being shown. It can be switched on in the menu while reading, in the settings and in the web form.

OK ticks the highlighted checkbox (`- [ ]`); holding OK opens the menu. Ticks are stored in the TV's copy of the document and are lost when it is sent again.

## Color schemes

Standard, Solarized, Gruvbox, Catppuccin and High contrast. Each has a light and a dark variant, so the scheme and light/dark are two separate settings, both in the menu, the settings and the web form. The colors are based on [Solarized](https://github.com/altercation/solarized), [Gruvbox](https://github.com/morhetz/gruvbox) and [Catppuccin](https://github.com/catppuccin/palette), partly adjusted for legibility from a distance. To add a scheme, extend `src/schemes.json` and add its name to the language files; `npm test` checks the contrast.

## Languages

German and English. The app follows the language of the device; a fixed language can be chosen in the settings. The web form follows the browser. To add a language, create `src/i18n/<code>.json` and `help.<code>.md` and register them in `languages.js` and `src/app/i18n.js`; `npm test` checks that no text is missing.

## Security

- Any device on the same network can send documents, and read, edit and delete the stored ones. Web pages that someone there has open cannot: requests from foreign origins are rejected.
- A PIN can be enabled in the settings. After five failed attempts a device is locked out for one minute.
- The web server runs only while the app is in use and shuts down about 100 seconds afterwards at the latest.
- Transfers on the home network are unencrypted (HTTP).
- HTML in documents is sanitised; scripts are never executed.

## Limitations

- Formulas are shown as text.
- Mermaid diagrams need a newer device; tested with Chromium 85 (Tizen 6.5). Otherwise their source is shown.
- For pasted or uploaded text, only images with a full web address are displayed.

## Development

```sh
npm install
npm run dev    # http://localhost:8000, runs the service locally as well
npm test
npm run build  # creates dist/MarkdownViewer.wgt
```

- `src/app` is the interface on the TV; `column.js` is one document in the reading view.
- `src/diagrams` contains two renderers: beautiful-mermaid (fast, in a web worker) for flowcharts and state, sequence, class and ER diagrams, and Mermaid for everything else. `simple.js` decides line by line and hands over to Mermaid when in doubt. Mermaid 11 is deliberate: version 13 uses CSS colour functions that Tizen 6.5 does not know.
- `design/icon.svg` is the source of `src/app/icon.png`. Apps2Samsung reads the icon from the package and crops it to a square, so keep the symbol in the middle.
- `src/service` is the Node.js service with the web server and the upload page. It is written in ES5 because older TVs have a very old Node version.
- `src/service/preview.js` is the preview in the web form. It uses the app's renderer and is embedded in the service.
- The app finds the service at `127.0.0.1`, ports 8765 to 8769, and long-polls for new documents.
- After an update, the app recognises an old service that is still running by its build ID, a hash of the sources. For a release, increase the version in `package.json` and add an entry to `CHANGELOG.md`, which becomes the release notes. Once the new version is on `main`, `.github/workflows/release.yml` tests it and publishes it as a GitHub release. The Apps2Samsung catalog takes the file from there and expects exactly one file per release.

Background: [Web service](https://docs.stg.tizen.org/application/web/guides/applications/service-app/), [USB storage](https://developer.samsung.com/smarttv/develop/guides/data-handling/handling-usb-storages.html), [TV browser versions](https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html)

## License

[MIT](LICENSE). The licenses of the bundled libraries are in `licenses.txt` inside the package.
