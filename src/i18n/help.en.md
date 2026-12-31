# Help

```mermaid
flowchart LR
  H[Phone or PC] -->|Wi-Fi| S(Web page on the TV)
  W[Web address] --> V
  U[USB drive] --> V
  S --> V{{Markdown Viewer}}
```

## Getting a document onto the TV

1. **Phone or PC:** Scan the QR code on the start screen. It opens a web page served by the TV itself. Send up to four files or texts at once there, or a link.
2. **Web address:** Enter the link to an `.md` file, for example from GitHub.
3. **USB drive:** Copy `.md` files to a drive, plug it in and choose *USB drive* on the start screen. Images next to the file are shown too.

> Phone and TV must be on the same network. The TV only receives while the app is open.

Next to the QR code you can see how good the TV's Wi-Fi is right now. With *Wi-Fi weak*, phones often cannot reach the web page. The phone itself may have poor reception too, which the TV cannot see.

## Remote control

| Key | While reading |
| --- | --- |
| Up, Down | Scroll |
| Up, Down twice quickly | To the start or end |
| Left, Right | Page back and forward, or switch columns when several documents are open |
| Channel up, down | Page back and forward |
| OK | Menu with contents, text size and colors |
| OK on a checkbox | Tick it (only while highlighting); hold to open the menu |
| Back | To the start screen; *Continue reading* brings the columns back |

## Several documents side by side

Up to four documents fit side by side. In the menu, *Add Markdown Document* brings in another one: from the list, a USB drive, the web or your phone. *Move* changes the order, *Close* removes the column. The document stays stored on the TV.

A single document can fill several columns too: a line containing only `<!-- column -->` starts the next column.

## Highlighting

For recipes and instructions: when *Highlighting* is on, *Up* and *Down* jump from item to item and the current one is clearly marked. With a single document, *Left* and *Right* still turn pages so you can look something up: after ten seconds the view jumps back (also after going to the start or end), or press *Up* or *Down* to continue on the page shown. Turn it on in the menu while reading, in *Settings* or on the web page.

*OK* ticks checkboxes (`- [ ]`). They stay ticked on the TV until the document is sent again. Try it:

- [x] Turn on highlighting
- [ ] Tick this line with OK

## Editing documents

On the web page, *Documents on the TV* lets you open, change and delete stored documents.

## Who can send and edit?

Normally anyone on the same network. In *Settings* you can turn on a PIN, which is then shown on the start screen.

## Example: colored code

```js
// Code blocks are colored according to their language
const minutes = 12;
console.log(`Baking time: ${minutes} minutes`);
```
