/* USB-Speicher über das Tizen-Dateisystem. */
const MARKDOWN = /\.(md|markdown|mdown|mkd|txt)$/i;

const call = (fn) => new Promise((resolve, reject) => {
  try { fn(resolve, reject); } catch (e) { reject(e); }
});

export async function sticks() {
  if (!window.tizen || !tizen.filesystem) throw new Error('Kein USB-Zugriff auf diesem Gerät');
  const all = await call((ok, bad) => tizen.filesystem.listStorages(ok, bad));
  const usb = all.filter((s) => /^removable/i.test(s.label) && s.state === 'MOUNTED');
  const dirs = [];
  for (const s of usb) {
    dirs.push(await call((ok, bad) => tizen.filesystem.resolve(s.label, ok, bad, 'r')));
  }
  return dirs;
}

export async function entries(dir) {
  const files = await call((ok, bad) => dir.listFiles(ok, bad));
  return files
    .filter((f) => f.name[0] !== '.' && (f.isDirectory || MARKDOWN.test(f.name)))
    .sort((a, b) => (b.isDirectory - a.isDirectory) || a.name.localeCompare(b.name));
}

export async function read(file) {
  if (file.fileSize > 5 * 1024 * 1024) throw new Error('Datei ist größer als 5 MB');
  const text = await call((ok, bad) => file.readAsText(ok, bad, 'UTF-8'));
  return { name: file.name, url: file.toURI(), text: text.replace(/^\uFEFF/, '') };
}

export function onChange(callback) {
  try { tizen.filesystem.addStorageStateChangeListener(callback, () => {}); } catch (e) { /* nur auf dem TV */ }
}
