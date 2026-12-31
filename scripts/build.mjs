// Builds build/app (unpacked) and dist/MarkdownViewer.wgt (unsigned).
import * as esbuild from 'esbuild';
import { zipSync } from 'fflate';
import { parse } from 'acorn';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'build/app');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
// Tells builds apart even if the version stays the same.
const hash = createHash('sha256');
for (const f of ['package-lock.json', 'scripts/build.mjs', ...fs.readdirSync(path.join(root, 'src'), { recursive: true }).map((f) => path.join('src', f)).sort()]) {
  if (fs.statSync(path.join(root, f)).isFile()) hash.update(f).update(fs.readFileSync(path.join(root, f)));
}
const buildId = hash.digest('hex').slice(0, 12);
// Every bundle notes which npm packages went into it, for the license file.
const bundled = new Set();
async function build(options) {
  const result = await esbuild.build({ ...options, absWorkingDir: root, metafile: true });
  for (const file of Object.keys(result.metafile.inputs)) {
    const dir = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(file);
    if (dir) bundled.add(dir[0]);
  }
  return result;
}
const common = {
  bundle: true, minify: true, charset: 'utf8', legalComments: 'inline', logLevel: 'error',
  loader: { '.html': 'text', '.md': 'text' }, define: { __VERSION__: JSON.stringify(version), __BUILD__: JSON.stringify(buildId) },
};

// Old TV browsers do not know \p{…} in regexes; the script would fail to even load.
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

// Color schemes as CSS variables; `first` is what applies before the settings are known.
const schemes = JSON.parse(fs.readFileSync(path.join(root, 'src/schemes.json'), 'utf8'));
const schemeCss = (ids, first) => ids.flatMap((id) => Object.entries(schemes[id]).map(([theme, colors]) => {
  const selector = `[data-scheme="${id}"][data-theme="${theme}"]`;
  const vars = Object.entries(colors).map(([name, value]) => `--${name}:${value};`).join('');
  return `${selector === first ? `:root,${selector}` : selector}{color-scheme:${theme};${vars}}\n`;
})).join('');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
// Chromium 56 = TV models from 2018 on (Tizen 4.0)
await build({ ...common, entryPoints: [path.join(root, 'src/app/main.js')], outfile: path.join(out, 'main.js'), format: 'iife', plugins: [oldRegex], target: 'chrome56' });
// Fast renderer for the most common diagrams. Stored as a string because a web worker cannot be started
// from local files everywhere; the app creates the worker from it.
const worker = await build({ ...common, entryPoints: [path.join(root, 'src/diagrams/worker.js')], write: false, format: 'iife', target: 'chrome69' });
fs.writeFileSync(path.join(out, 'diagrams.js'), 'window.diagramSource=' + JSON.stringify(worker.outputFiles[0].text) + ';');
// Mermaid needs a newer browser anyway (from about model year 2020); older ones show the source.
await build({ ...common, entryPoints: [path.join(root, 'src/diagrams/mermaid.js')], outfile: path.join(out, 'mermaid.js'), format: 'iife', target: 'chrome69' });
// The web form's preview travels inside the service, which has no reliable access to files of the app.
const preview = await build({ ...common, entryPoints: [path.join(root, 'src/service/preview.js')], write: false, format: 'iife', target: 'es2018', loader: { ...common.loader, '.css': 'text' } });
await build({ ...common, define: { ...common.define, __SCHEME_CSS__: JSON.stringify(schemeCss(Object.keys(schemes).filter((id) => id !== 'standard'))), __PREVIEW__: JSON.stringify(preview.outputFiles[0].text) }, entryPoints: [path.join(root, 'src/service/service.js')], outfile: path.join(out, 'service/service.js'), platform: 'node', format: 'cjs', target: 'node4' });
parse(fs.readFileSync(path.join(out, 'main.js'), 'utf8'), { ecmaVersion: 2017 });
parse(fs.readFileSync(path.join(out, 'service/service.js'), 'utf8'), { ecmaVersion: 5 });
for (const f of ['index.html', 'icon.png']) fs.copyFileSync(path.join(root, 'src/app', f), path.join(out, f));
fs.writeFileSync(path.join(out, 'style.css'), schemeCss(Object.keys(schemes), '[data-scheme="standard"][data-theme="dark"]') + fs.readFileSync(path.join(root, 'src/app/style.css'), 'utf8'));
const page = path.join(out, 'index.html');
fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(/__VERSION__/g, version));
const config = fs.readFileSync(path.join(root, 'config.xml'), 'utf8').replace('version="0.0.0"', `version="${version}"`);
fs.writeFileSync(path.join(out, 'config.xml'), config);

const own = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8').trim();
const mit = own.slice(own.indexOf('Permission is hereby granted'));
// Packages without a license file: take the notice from where the authors put it.
const notices = {
  fastdom: (dir) => fs.readFileSync(path.join(dir, 'README.md'), 'utf8').split('## License')[1].trim(),
  'qrcode-generator': (dir) => /^\/\/-+\n([\s\S]*?)\n\/\/-+\n/.exec(fs.readFileSync(path.join(dir, 'dist/qrcode.mjs'), 'utf8'))[1]
    .replace(/^\/\/ ?/gm, '').trim() + '\n\n' + mit,
};
// The EPL asks to say where the source code is available.
const sources = {
  elkjs: (v) => `The source code of elkjs is available under the Eclipse Public License 2.0 at
https://github.com/kieler/elkjs (version ${v}); it is generated from the Eclipse Layout Kernel,
https://www.eclipse.org/elk/. This app contains it unmodified except for minification.\n\n`,
};
const licenses = [...bundled].sort().map((dir) => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, dir, 'package.json'), 'utf8'));
  const file = fs.readdirSync(path.join(root, dir)).find((f) => /^(licen[sc]e|copying)/i.test(f));
  const text = file ? fs.readFileSync(path.join(root, dir, file), 'utf8').trim() : notices[pkg.name] && notices[pkg.name](path.join(root, dir));
  if (!text || (!file && !/copyright \(c\)/i.test(text))) throw new Error(`No license text for ${pkg.name}: add it to notices`);
  const source = sources[pkg.name] ? sources[pkg.name](pkg.version) : '';
  return `${pkg.name} ${pkg.version}\nSource: https://www.npmjs.com/package/${pkg.name}/v/${pkg.version}\n\n${source}${text}\n`;
});
fs.writeFileSync(path.join(out, 'licenses.txt'), [`Markdown Viewer ${version}\n\n${own}\n`, ...licenses].join(`\n${'-'.repeat(72)}\n\n`));

// Set Unix permissions so the files are readable after being unpacked on the TV.
const entry = (data) => [new Uint8Array(data), { os: 3, attrs: 0o100644 << 16 }];
function pack(name, files) {
  const wgt = zipSync(files, { level: 9, mtime: new Date(2026, 0, 1) });
  fs.writeFileSync(path.join(root, 'dist', name), wgt);
  console.log(`dist/${name} ${version}, ${Math.round(wgt.length / 1024)} KB`);
}

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const files = {};
for (const f of ['config.xml', 'diagrams.js', 'icon.png', 'index.html', 'licenses.txt', 'main.js', 'mermaid.js', 'service/service.js', 'style.css']) {
  files[f] = entry(fs.readFileSync(path.join(out, f)));
}
pack('MarkdownViewer.wgt', files);
