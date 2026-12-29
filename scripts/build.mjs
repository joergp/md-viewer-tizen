// Baut build/app (entpackt) und dist/MarkdownViewer.wgt (unsigniert).
import { build } from 'esbuild';
import { zipSync } from 'fflate';
import { parse } from 'acorn';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'build/app');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const common = {
  bundle: true, minify: true, charset: 'utf8', legalComments: 'inline', logLevel: 'error',
  loader: { '.html': 'text', '.md': 'text' }, define: { __VERSION__: JSON.stringify(version) },
};

// Alte TV-Browser kennen \p{…} in Regex nicht; schon das Laden des Skripts würde scheitern.
const LETTERS = 'A-Za-z\\u00C0-\\uD7FF';
const oldRegex = {
  name: 'old-regex',
  setup(b) {
    b.onLoad({ filter: /highlight\.js[\\/].*languages[\\/](xml|python)\.js$/ }, (args) => ({
      contents: fs.readFileSync(args.path, 'utf8')
        .replaceAll('[\\p{XID_Start}_]\\p{XID_Continue}*', `[${LETTERS}_][${LETTERS}0-9_]*`)
        .replaceAll('\\p{L}', LETTERS),
    }));
  },
};

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
// Chromium 56 = TV-Modelle ab 2018 (Tizen 4.0)
await build({ ...common, entryPoints: [path.join(root, 'src/app/main.js')], outfile: path.join(out, 'main.js'), format: 'iife', plugins: [oldRegex], target: 'chrome56' });
// Schneller Zeichner für die häufigsten Diagramme. Als Zeichenkette, weil sich ein Web Worker aus lokalen Dateien
// nicht überall starten lässt; die App erzeugt ihn daraus.
const worker = await build({ ...common, entryPoints: [path.join(root, 'src/diagrams/worker.js')], write: false, format: 'iife', target: 'chrome69' });
fs.writeFileSync(path.join(out, 'diagrams.js'), 'window.diagramSource=' + JSON.stringify(worker.outputFiles[0].text) + ';');
// Mermaid braucht ohnehin einen neueren Browser (ab etwa Modelljahr 2020); ältere zeigen den Quelltext.
await build({ ...common, entryPoints: [path.join(root, 'src/diagrams/mermaid.js')], outfile: path.join(out, 'mermaid.js'), format: 'iife', target: 'chrome69' });
await build({ ...common, entryPoints: [path.join(root, 'src/service/service.js')], outfile: path.join(out, 'service/service.js'), platform: 'node', format: 'cjs', target: 'node4' });
parse(fs.readFileSync(path.join(out, 'main.js'), 'utf8'), { ecmaVersion: 2017 });
parse(fs.readFileSync(path.join(out, 'service/service.js'), 'utf8'), { ecmaVersion: 5 });
for (const f of ['index.html', 'style.css', 'icon.png']) fs.copyFileSync(path.join(root, 'src/app', f), path.join(out, f));
const page = path.join(out, 'index.html');
fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(/__VERSION__/g, version));
const config = fs.readFileSync(path.join(root, 'config.xml'), 'utf8').replace('version="0.0.0"', `version="${version}"`);
fs.writeFileSync(path.join(out, 'config.xml'), config);

// Unix-Dateirechte mitgeben, damit die Dateien nach dem Entpacken auf dem TV sicher lesbar sind.
const entry = (data) => [new Uint8Array(data), { os: 3, attrs: 0o100644 << 16 }];
function pack(name, files) {
  const wgt = zipSync(files, { level: 9, mtime: new Date(2026, 0, 1) });
  fs.writeFileSync(path.join(root, 'dist', name), wgt);
  console.log(`dist/${name} ${version}, ${Math.round(wgt.length / 1024)} KB`);
}

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const files = {};
for (const f of ['config.xml', 'diagrams.js', 'icon.png', 'index.html', 'main.js', 'mermaid.js', 'service/service.js', 'style.css']) {
  files[f] = entry(fs.readFileSync(path.join(out, f)));
}
pack('MarkdownViewer.wgt', files);

// Kleinstmögliche App zur Fehlersuche: zeigt, ob das Gerät eigene Pakete überhaupt startet.
const testDir = path.join(root, 'src/starttest');
pack('Starttest.wgt', {
  'config.xml': entry(fs.readFileSync(path.join(testDir, 'config.xml'))),
  'icon.png': files['icon.png'],
  'index.html': entry(fs.readFileSync(path.join(testDir, 'index.html'))),
});
