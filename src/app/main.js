import qrcode from 'qrcode-generator';
import { partsOf, titleOf } from './markdown.js';
import { allDocs, saveDoc, removeDoc, removeAllDocs, loadSettings, saveSettings, loadView, saveView } from './store.js';
import { receive, loadUrl, configure, ping } from './receiver.js';
import { checkNetwork, tvIp } from './network.js';
import { prepareDiagrams } from './diagrams.js';
import { SCHEMES } from './colors.js';
import { Column } from './column.js';
import * as usb from './usb.js';
import { t, fail, setLanguage, languageChoices, languageLabel, currentLanguage, helpText, explain } from './i18n.js';

// Look these up once at the start: documents may later contain elements with the same id.
const ui = {};
Array.from(document.querySelectorAll('[id]')).forEach((el) => { ui[el.id] = el; });

const KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 10009, ESC: 27, IME_OK: 65376, IME_CANCEL: 65385,
  PAGE_UP: 33, PAGE_DOWN: 34, CH_UP: 427, CH_DOWN: 428 };
const SIZES = 5;
const MAX_COLUMNS = 4;

const settings = loadSettings();
if (SCHEMES.indexOf(settings.scheme) < 0) settings.scheme = SCHEMES[0]; // stored by another version
let screen = 'home';
const columns = [];
let active = 0;
let moving = null; // order of the columns before the move
let focused = null;
let usbPath = [];

/* ---------- Small helpers ---------- */

const failure = (e) => (typeof e.code === 'string' ? explain(e) : t('error.failed', explain(e)));

let toastTimer;
function toast(text) {
  ui.toast.textContent = text;
  ui.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ui.toast.hidden = true; }, 5000);
}

function item(name, meta, action, className) {
  const b = document.createElement('button');
  b.className = 'item f ' + (className || '');
  const n = document.createElement('span');
  n.className = 'name';
  n.textContent = name;
  b.appendChild(n);
  if (meta) {
    const m = document.createElement('span');
    m.className = 'meta';
    m.textContent = meta;
    b.appendChild(m);
  }
  b.onclick = action;
  return b;
}

function fill(list, nodes, emptyText) {
  list.textContent = '';
  nodes.forEach((n) => list.appendChild(n));
  list.scrollTop = 0;
  if (!nodes.length && emptyText) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = emptyText;
    list.appendChild(p);
  }
}

/* ---------- Focus for the remote control ---------- */

const scope = () => (ui.menu.hidden ? ui[screen] : ui.menu);

function focus(el) {
  if (focused) focused.classList.remove('focus');
  focused = el || null;
  if (!el) return;
  el.classList.add('focus');
  if (el !== ui.urlInput) ui.urlInput.blur();
  const list = el.parentNode;
  if (list.classList.contains('list')) {
    const margin = el.offsetHeight;
    if (el.offsetTop - margin < list.scrollTop) list.scrollTop = el.offsetTop - margin;
    const bottom = el.offsetTop + el.offsetHeight + margin;
    if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }
}

const focusable = (root) => Array.from(root.querySelectorAll('.f')).filter((el) => el.offsetWidth);
const focusFirst = (root) => focus(focusable(root)[0]);

function move(key) {
  if (!focused || !scope().contains(focused)) return focusFirst(scope());
  const a = focused.getBoundingClientRect();
  const vertical = key === KEY.UP || key === KEY.DOWN;
  const sign = key === KEY.DOWN || key === KEY.RIGHT ? 1 : -1;
  let best = null;
  let bestScore = Infinity;
  focusable(scope()).forEach((el) => {
    if (el === focused) return;
    const b = el.getBoundingClientRect();
    const main = sign * (vertical ? b.top - a.top : b.left - a.left);
    if (main < 5) return;
    const side = vertical ? Math.abs(b.left - a.left) : Math.abs(b.top - a.top);
    if (!vertical && side > 5) return;
    const score = main + side * 0.1;
    if (score < bestScore) { best = el; bestScore = score; }
  });
  if (best) focus(best);
  return undefined;
}

/* ---------- Screens ---------- */

function show(name) {
  ['home', 'usb', 'url', 'reader'].forEach((s) => { ui[s].hidden = s !== name; });
  ui.menu.hidden = true;
  screen = name;
  if (name === 'reader') focus(null); else focusFirst(ui[name]);
  screenSaver(!(settings.guide && name === 'reader'));
  tellService();
}

/* Another screen in front of open documents: whatever is chosen or sent there joins them. */
const adding = () => columns.length > 0 && screen !== 'reader';

let told = Promise.resolve();
function tellService() {
  told = configure(settings, columns.length, adding());
  return told;
}

function describe(d) {
  const when = new Date(d.time).toLocaleString(currentLanguage(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const from = t('source.' + d.source);
  return from + ' · ' + when;
}

/* Documents that open in several columns carry a symbol with that many columns. */
function docItem(d, action) {
  return withSymbol(item(d.title, describe(d), action), partsOf(d.text, MAX_COLUMNS).length);
}

function withSymbol(el, count) {
  if (count > 1) {
    const symbol = document.createElement('span');
    symbol.className = 'split';
    symbol.setAttribute('aria-label', t('home.columns', count));
    for (let i = 0; i < count; i++) symbol.appendChild(document.createElement('i'));
    el.classList.add('hasSplit');
    el.appendChild(symbol);
  }
  return el;
}

async function refreshLibrary() {
  const all = await allDocs();
  const index = focused ? Array.from(ui.docs.children).indexOf(focused) : -1;
  const onResume = ui.resume.contains(focused);
  drawResume(all);
  const docs = all.filter((d) => {
    const open = columnsOf(d.id);
    return !open.length || open.length < open[0].parts;
  });
  const choose = (d) => { try { openDoc(d, here()); } catch (e) { toast(failure(e)); } };
  fill(ui.docs, docs.map((d) => docItem(d, () => choose(d))), t('home.empty'));
  if (index >= 0 && screen === 'home') focus(ui.docs.querySelectorAll('.f')[index] || ui.openUrl);
  if (onResume && screen === 'home' && ui.menu.hidden) focus(ui.resume.firstChild || ui.docs.querySelector('.f') || ui.openUrl);
}

async function showHome() {
  ui.home.classList.toggle('adding', columns.length > 0);
  ui.sendTitle.textContent = columns.length ? t('add.title') : 'Markdown Viewer';
  ui.sendHint.textContent = t(columns.length ? 'add.lead' : 'send.lead');
  show('home');
  await refreshLibrary();
  const first = ui.resume.firstChild || ui.docs.querySelector('.f');
  if (first && screen === 'home') focus(first);
}

/* ---------- Back to the documents that were open last ---------- */

function rememberView() {
  const kept = columns.filter((c) => c.doc && c.doc.id !== 'example');
  if (!kept.length || columns.some((c) => !c.doc)) return;
  saveView({ columns: kept.map((c) => ({ id: c.doc.id, part: c.part })), active: Math.max(0, kept.indexOf(columns[active])) });
}

/* What is left of the last view; documents may have been deleted or changed since. */
function lastView(docs) {
  const view = loadView();
  if (!view || columns.length) return [];
  const parts = {};
  return view.columns.map(({ id, part }, i) => {
    const doc = docs.find((d) => d.id === id);
    if (doc && !parts[id]) parts[id] = partsOf(doc.text, MAX_COLUMNS);
    return { doc, part, parts: parts[id], active: i === view.active };
  }).filter((v) => v.doc && v.part < v.parts.length);
}

function drawResume(docs) {
  const view = lastView(docs);
  ui.resume.textContent = '';
  if (!view.length) return;
  const titles = view.map((v) => v.doc).filter((d, i, list) => list.indexOf(d) === i).map((d) => d.title);
  ui.resume.appendChild(withSymbol(item(t('home.resume'), titles.join(' · '), resume), view.length));
}

async function resume() {
  const view = lastView(await allDocs());
  if (!view.length || screen !== 'home') return;
  arrange(() => columns.push(...view.map(() => new Column(ui.reader, covered))));
  view.forEach((v, i) => columns[i].load(v.doc, settings, v.parts, v.part));
  switchTo(view.findIndex((v) => v.active));
  alignTitles();
  columns.forEach((c) => c.refit(c.place()));
  show('reader');
}

function goHome() {
  arrange(() => closeAll(columns.splice(0)));
  return showHome();
}

/* Nobody presses a key for a long time while cooking: suspend the screen saver in highlight mode. */
function screenSaver(allowed) {
  try {
    const state = webapis.appcommon.AppCommonScreenSaverState;
    webapis.appcommon.setScreenSaver(allowed ? state.SCREEN_SAVER_ON : state.SCREEN_SAVER_OFF);
  } catch (e) { /* browser or not supported */ }
}

/* ---------- Reading: up to four documents side by side ---------- */

const columnsOf = (id) => columns.filter((c) => c.doc.id === id); // several if the document is split
/* Switches a checkbox and stores it with the document. */
function toggle(column, li) {
  if (!column.toggle(li)) return false;
  save(column);
  return true;
}

/* OK switches the highlighted checkbox, otherwise it opens the menu. Holding OK always opens the menu. */
let pressed = null;
function pressOk(repeat) {
  if (!repeat) {
    const column = columns[active];
    const li = column.task();
    pressed = li && toggle(column, li) ? { column, li, since: Date.now() } : null;
    if (!pressed) openMenu();
  } else if (pressed && Date.now() - pressed.since > 600) {
    toggle(pressed.column, pressed.li); // it was not meant
    pressed = null;
    openMenu();
  }
}

const covered = () => !ui.menu.hidden || screen !== 'reader';
const here = () => (adding() ? 'add' : '');

/* Runs `change` and lays the columns out again; those that stay keep their reading position. */
function arrange(change) {
  const before = columns.map((c) => ({ c, place: c.place() }));
  change();
  active = Math.max(0, Math.min(columns.length - 1, active));
  ui.reader.setAttribute('data-columns', columns.length);
  columns.forEach((c) => c.showTitle(columns.length > 1));
  drawColumns();
  alignTitles();
  before.forEach(({ c, place }) => { if (columns.indexOf(c) >= 0) c.refit(place); });
}

/* All titles get the height of the tallest one. */
function alignTitles() {
  columns.forEach((c) => { c.titleBar.style.height = ''; });
  const height = Math.max(0, ...columns.map((c) => c.titleBar.offsetHeight));
  columns.forEach((c) => { c.titleBar.style.height = height + 'px'; });
}

function drawColumns() {
  columns.forEach((c, i) => {
    c.el.style.order = i; // moving the element itself would lose its scroll position
    c.el.classList.toggle('first', i === 0);
    c.el.classList.toggle('active', i === active);
    c.el.classList.toggle('moving', i === active && !!moving);
  });
  ui.moveHint.hidden = !moving;
  rememberView();
}

function switchTo(index) {
  active = Math.max(0, Math.min(columns.length - 1, index));
  drawColumns();
}

function save(column) {
  if (column.doc.id === 'example') return;
  column.remember();
  saveDoc(column.doc);
}

/* Save all of them first: removing one makes the others wider and shifts their positions. */
function closeAll(list) {
  list.forEach(save);
  list.forEach((c) => c.remove());
}

function closeColumns(list) {
  if (list.length === columns.length) return goHome();
  arrange(() => {
    list.forEach((c) => columns.splice(columns.indexOf(c), 1));
    closeAll(list);
  });
  return tellService();
}

async function deleteDoc(id) {
  const open = columnsOf(id);
  const everything = open.length === columns.length;
  endMove(true);
  if (open.length) {
    closeColumns(open);
    if (screen === 'reader') show('reader'); // a menu may belong to a column that is gone
  }
  await removeDoc(id);
  if (screen !== 'home') return;
  if (open.length && everything) await showHome(); else await refreshLibrary();
}

/* Left and right carry the column along until OK keeps the order or Back restores it. */
function startMove() {
  moving = columns.slice();
  drawColumns();
}

function moveBy(by) {
  const to = active + by;
  if (to < 0 || to >= columns.length) return;
  columns.splice(to, 0, columns.splice(active, 1)[0]);
  switchTo(to);
}

function endMove(keep) {
  if (!moving) return;
  const column = columns[active];
  if (!keep) columns.splice(0, columns.length, ...moving);
  moving = null;
  switchTo(columns.indexOf(column));
}

/* 'add': next to the open documents, 'more': likewise, but the current column stays active,
   'only': instead of them, 'store': only into the list of documents. Without any of these,
   a document updates its own column if it has one and replaces everything if not. */
function placeFor(id, place, count) {
  if (adding() && place !== 'store') place = 'add';
  const open = columnsOf(id).length;
  if (place !== 'only' && open) place = 'update';
  const others = place === 'update' ? columns.length - open : place === 'add' || place === 'more' ? columns.length : 0;
  if (others + count > MAX_COLUMNS) throw fail('full');
  return place;
}

/* 'store' only updates columns that are already open, without changing the screen or the active column. */
function openDoc(d, wanted) {
  const quiet = wanted === 'store';
  const parts = partsOf(d.text, MAX_COLUMNS);
  const place = placeFor(d.id, wanted, parts.length);
  endMove(true);
  const old = place === 'update' ? columnsOf(d.id) : [];
  const shown = parts.map((p, i) => old.find((c) => c.part === i) || new Column(ui.reader, covered));
  const same = old.length === parts.length && shown.every((c) => old.indexOf(c) >= 0);
  const current = columns[active];
  if (!same) {
    arrange(() => {
      if (place === 'update') {
        old.forEach((c) => { c.remember(); if (shown.indexOf(c) < 0) c.remove(); });
        const rest = columns.filter((c) => old.indexOf(c) < 0);
        rest.splice(columns.indexOf(old[0]), 0, ...shown);
        columns.splice(0, columns.length, ...rest);
      } else {
        if (place !== 'add' && place !== 'more') closeAll(columns.splice(0));
        columns.push(...shown);
      }
    });
  }
  const stay = columns.indexOf(current) >= 0 && (quiet || place === 'more' || shown.indexOf(current) >= 0);
  switchTo(columns.indexOf(stay ? current : shown[0]));
  shown.forEach((c, i) => c.load(d, settings, parts, i));
  rememberView();
  alignTitles();
  columns.forEach((c) => c.refit(c.place()));
  if (!quiet || screen === 'reader') show('reader');
}

function setGuide(on) {
  settings.guide = on;
  applySettings();
  columns.forEach((c) => c.setGuide(on));
  screenSaver(!(on && screen === 'reader'));
  tellService();
}

/* The same source replaces the existing document, so changes can be sent again. */
async function addDoc({ source, name, url, text }, place) {
  const known = (await allDocs()).find((d) => d.source === source && (url ? d.url === url : name && d.name === name));
  const d = {
    id: known ? known.id : Date.now() + '-' + Math.random().toString(36).slice(2, 8),
    source, name: name || '', url: url || '', text, title: titleOf(text, name), time: Date.now(),
  };
  return replaceDoc(d, known, place);
}

/* Stores `d` in place of `known` and shows it according to `place`; the reading position is kept. */
async function replaceDoc(d, known, place) {
  const open = columnsOf(d.id);
  // Nothing is stored if there is no room.
  if (place !== 'store' || open.length) placeFor(d.id, place, partsOf(d.text, MAX_COLUMNS).length);
  open.forEach((c) => c.remember());
  const { position, current, places } = open.length ? open[0].doc : known || {};
  Object.assign(d, { position: position || 0, current: current || 0, places });
  open.forEach((c) => { c.doc = d; }); // closing them must not store the old text again
  await saveDoc(d);
  if (place !== 'store' || open.length) openDoc(d, place);
  if (screen === 'home') refreshLibrary();
  return d.title;
}

/* ---------- Editing in the web form ---------- */

/* Changes with the text, so that the form notices when it edits an outdated version. */
function revision(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (h * 33 ^ text.charCodeAt(i)) >>> 0;
  return text.length + '-' + h;
}

async function storedDoc(id) {
  const open = columnsOf(id)[0];
  const d = open ? open.doc : (await allDocs()).find((x) => x.id === id);
  if (!d) throw fail('gone');
  return d;
}

async function listDocs() {
  const docs = (await allDocs()).map((d) => ({ id: d.id, title: d.title, time: d.time, url: d.source === 'url' ? d.url : '' }));
  return { title: '', rev: 'list', body: JSON.stringify(docs) };
}

async function readDoc(id) {
  const d = await storedDoc(id);
  return { title: d.title, rev: revision(d.text), body: d.text };
}

async function editDoc({ doc, rev, text }) {
  const old = await storedDoc(doc);
  if (revision(old.text) !== rev) throw fail('changed');
  const d = Object.assign({}, old, { text, title: titleOf(text, old.name), time: Date.now() });
  await replaceDoc(d, old, 'store');
  return readDoc(doc);
}

async function addFromUrl(url, place) {
  toast(t('url.loading'));
  try {
    const r = await loadUrl(url);
    const name = r.url.split(/[?#]/)[0].split('/').pop();
    const title = await addDoc({ source: 'url', url: r.url, name, text: r.text }, place);
    ui.toast.hidden = true;
    return title;
  } catch (e) {
    toast(failure(e));
    throw e;
  }
}
const openWeb = (url, place) => addFromUrl(url, place).catch(() => {}); // the message is already on screen

/* ---------- Menu ---------- */

function applySettings() {
  document.body.setAttribute('data-scheme', settings.scheme);
  document.body.setAttribute('data-theme', settings.theme);
  document.body.setAttribute('data-size', settings.size);
  saveSettings(settings);
  ui.pinLine.hidden = !settings.pin;
}

/* `name` is 'theme' (light or dark) or 'scheme'. */
function setLook(name, value) {
  settings[name] = value;
  applySettings();
  tellService();
  columns.forEach((c) => c.draw(settings));
}

const themeItem = (redraw) => item(t(settings.theme === 'dark' ? 'menu.light' : 'menu.dark'), '', () => {
  setLook('theme', settings.theme === 'dark' ? 'light' : 'dark');
  redraw();
});

/* OK goes to the next scheme; the screen behind the menu shows it at once. */
const schemeItem = (redraw) => item(t('menu.scheme', t('scheme.' + settings.scheme)), t('menu.schemeHint'), () => {
  setLook('scheme', SCHEMES[(SCHEMES.indexOf(settings.scheme) + 1) % SCHEMES.length]);
  redraw();
});

const guideItem = (redraw) => item(t(settings.guide ? 'menu.guideOff' : 'menu.guideOn'),
  settings.guide ? '' : t('menu.guideHint'), () => { setGuide(!settings.guide); redraw(); });

function changeSize(by) {
  arrange(() => {
    settings.size = Math.max(0, Math.min(SIZES - 1, settings.size + by));
    applySettings();
  });
  drawMenu(by > 0 ? 0 : 1);
}

function drawMenu(focusIndex) {
  const { doc } = columns[active];
  const several = columns.length > 1;
  const full = columns.length >= MAX_COLUMNS;
  const actions = [
    item(t('menu.bigger'), t('menu.size' + settings.size), () => changeSize(1)),
    item(t('menu.smaller'), '', () => changeSize(-1)),
    themeItem(() => drawMenu(2)),
    schemeItem(() => drawMenu(3)),
    guideItem(() => drawMenu(4)),
    item(t('menu.add'), full ? t('menu.addFull') : '', full ? null : () => { closeMenu(); showHome(); }, full ? 'off' : ''),
  ];
  if (several) actions.push(item(t('menu.move'), '', () => { closeMenu(); startMove(); }));
  actions.push(item(t('menu.close'), '', () => { closeMenu(); closeColumns([columns[active]]); }));
  if (doc.source === 'url') actions.push(item(t('menu.reload'), '', () => { closeMenu(); openWeb(doc.url, 'add'); }));
  if (doc.id !== 'example') {
    actions.push(item(t('menu.delete'), '', async () => {
      closeMenu();
      await deleteDoc(doc.id);
    }));
  }
  actions.push(deleteAllItem(() => { openMenu(); focus(ui.menuActions.lastChild); }));
  fill(ui.menuActions, actions);
  focus(actions[focusIndex]);
}

/* Cannot be undone, so ask first; `cancel` leads back to the menu it came from. */
const deleteAllItem = (cancel) => item(t('menu.deleteAll'), '', async () => {
  const { length } = await allDocs();
  if (ui.menu.hidden) return;
  if (!length) { toast(t('menu.deleteNone')); return; }
  ui.menuTitle.hidden = false;
  ui.menuTitle.textContent = t('menu.deleteAsk');
  showContents([]);
  const actions = [
    item(t('menu.cancel'), '', cancel),
    item(t('menu.deleteYes', length), t('menu.deleteHint'), async () => {
      closeMenu();
      arrange(() => columns.splice(0).forEach((c) => c.remove()));
      await removeAllDocs();
      showHome();
    }),
  ];
  fill(ui.menuActions, actions);
  focus(actions[0]);
});

function showContents(items) {
  ui.tocTitle.hidden = ui.toc.hidden = !items.length;
  fill(ui.toc, items);
}

function openMenu() {
  const column = columns[active];
  ui.menu.hidden = false;
  ui.menuTitle.hidden = columns.length < 2;
  ui.menuTitle.textContent = column.title.textContent;
  showContents(column.headings.map((h) => item(h.text, '', () => { closeMenu(); column.jump(h.el); }, 'l' + h.level)));
  drawMenu(0);
}

function openSettings(focusIndex) {
  ui.menu.hidden = false;
  ui.menuTitle.hidden = true;
  showContents([]);
  const actions = [
    themeItem(() => openSettings(0)),
    schemeItem(() => openSettings(1)),
    guideItem(() => openSettings(2)),
    item(t(settings.pin ? 'menu.pinOff' : 'menu.pinOn'), t(settings.pin ? 'menu.pinHintOn' : 'menu.pinHintOff'), async () => {
        settings.pin = !settings.pin;
        applySettings();
        await tellService();
        if (link) drawReady(link);
        openSettings(3);
      }),
    item(t('menu.language', languageLabel(settings.lang)), '', () => {
      settings.lang = languageChoices[(languageChoices.indexOf(settings.lang) + 1) % languageChoices.length];
      applySettings();
      applyLanguage();
      openSettings(4);
    }),
    deleteAllItem(() => openSettings(5)),
  ];
  fill(ui.menuActions, actions);
  focus(actions[focusIndex]);
}

function closeMenu() {
  ui.menu.hidden = true;
  focus(screen === 'home' ? ui.openSettings : null);
}

/* ---------- USB ---------- */

const usbName = (dir) => dir.name || t('home.usb');

async function drawUsb() {
  const dir = usbPath[usbPath.length - 1];
  ui.usbTitle.textContent = dir ? usbName(dir) : t('home.usb');
  try {
    if (!dir) {
      const found = await usb.sticks();
      if (found.length === 1) { usbPath.push(found[0]); return drawUsb(); }
      fill(ui.usbList, found.map((d, i) => item(t('usb.stick', i + 1), d.fullPath, () => { usbPath.push(d); drawUsb(); })),
        t('usb.none'));
    } else {
      const list = await usb.entries(dir);
      fill(ui.usbList, list.map((f) => item(f.name, f.isDirectory ? t('usb.folder') : '', async () => {
        if (f.isDirectory) { usbPath.push(f); return drawUsb(); }
        const place = here();
        try { await addDoc(Object.assign({ source: 'usb' }, await usb.read(f)), place); } catch (e) { toast(failure(e)); }
        return undefined;
      })), t('usb.empty'));
    }
  } catch (e) {
    fill(ui.usbList, [], failure(e));
  }
  if (screen === 'usb') focusFirst(ui.usb);
  return undefined;
}

let usbWatched = false;
function openUsb() {
  if (!usbWatched) {
    usbWatched = true;
    usb.onChange(() => { if (screen === 'usb') openUsb(); });
  }
  usbPath = [];
  show('usb');
  return drawUsb();
}

/* ---------- Keys ---------- */

/* Up and down act at once. Exactly two quick presses go to the start or end of the document; a third one
   means fast scrolling, and holding the key does not count. */
const DOUBLE_MS = 300;
let taps = { count: 0 };

function tap(by, repeat) {
  const column = columns[active];
  const quick = taps.by === by && taps.column === column && Date.now() - taps.time < DOUBLE_MS;
  clearTimeout(taps.timer);
  taps = { by, column, time: Date.now(), count: repeat ? 3 : quick ? taps.count + 1 : 1, index: quick ? taps.index : column.current };
  column.go(by);
  if (taps.count !== 2) return;
  const { index } = taps;
  taps.timer = setTimeout(() => { if (columns.indexOf(column) >= 0 && !covered()) column.toEnd(by, index); }, DOUBLE_MS);
}

function back() {
  if (!ui.menu.hidden) return closeMenu();
  if (screen === 'usb' && usbPath.length > 1) { usbPath.pop(); return drawUsb(); }
  if (moving) return endMove(false);
  if (screen === 'home' && adding()) return show('reader');
  if (adding()) return showHome();
  if (screen !== 'home') return goHome();
  if (window.tizen) tizen.application.getCurrentApplication().exit();
  return undefined;
}

document.addEventListener('keydown', (e) => {
  const key = e.keyCode;
  if (key !== KEY.UP && key !== KEY.DOWN) { clearTimeout(taps.timer); taps = { count: 0 }; }
  if (screen === 'url' && document.activeElement === ui.urlInput) {
    if (key === KEY.IME_OK || key === KEY.OK) { e.preventDefault(); ui.urlInput.blur(); focus(ui.urlGo); return; }
    if (key === KEY.IME_CANCEL) { ui.urlInput.blur(); return; }
    if (key !== KEY.BACK && key !== KEY.UP && key !== KEY.DOWN && key !== KEY.ESC) return;
  }
  if (key === KEY.BACK || key === KEY.ESC) { e.preventDefault(); back(); return; }

  if (screen === 'reader' && ui.menu.hidden) {
    const column = columns[active];
    const sideways = (by) => () => {
      if (moving) moveBy(by);
      else if (columns.length > 1) switchTo(active + by);
      else column.page(by);
    };
    const unlessMoving = (action) => () => { if (!moving) action(); };
    const pageUp = unlessMoving(() => column.page(-1));
    const pageDown = unlessMoving(() => column.page(1));
    const actions = {
      [KEY.UP]: unlessMoving(() => tap(-1, e.repeat)), [KEY.DOWN]: unlessMoving(() => tap(1, e.repeat)),
      [KEY.LEFT]: sideways(-1), [KEY.RIGHT]: sideways(1),
      [KEY.CH_UP]: pageUp, [KEY.CH_DOWN]: pageDown, [KEY.PAGE_UP]: pageUp, [KEY.PAGE_DOWN]: pageDown,
      [KEY.OK]: () => { if (!moving) pressOk(e.repeat); else if (!e.repeat) endMove(true); },
    };
    if (actions[key]) { e.preventDefault(); actions[key](); }
    return;
  }
  if (key >= KEY.LEFT && key <= KEY.DOWN) { e.preventDefault(); move(key); return; }
  if (key === KEY.OK) {
    e.preventDefault();
    if (e.repeat || !focused) return;
    if (focused === ui.urlInput) ui.urlInput.focus(); else focused.click();
  }
});

// Links in the document: anchors work (mouse or pointer), anything else would leave the app.
ui.reader.addEventListener('click', (e) => {
  const column = columns.find((c) => c.el.contains(e.target));
  if (!column) return;
  const a = e.target.closest('a');
  const box = !a && e.target.closest('.box');
  if (box) toggle(column, box.closest('li'));
  if (!a) return;
  e.preventDefault();
  let id = (a.getAttribute('href') || '').replace(/^#/, '');
  try { id = decodeURIComponent(id); } catch (err) { /* leave as is */ }
  const goal = Array.from(column.content.querySelectorAll('[id],[data-anchor]'))
    .find((el) => el.id === id || el.getAttribute('data-anchor') === id);
  if (goal) column.jump(goal);
});

/* ---------- Start ---------- */

let status = () => t('send.starting');

function applyLanguage() {
  setLanguage(settings.lang);
  ui.sendStatus.textContent = status();
  drawNetwork();
  refreshLibrary();
}

let link = null;
function drawReady(info) {
  link = info;
  const { ip, port, pin } = info;
  if (!ip) {
    ui.sendReady.hidden = true;
    ui.sendStatus.hidden = false;
    status = () => t('send.offline');
    ui.sendStatus.textContent = status();
    return;
  }
  const url = 'http://' + ip + ':' + port;
  const qr = qrcode(0, 'M');
  qr.addData(url + (settings.pin ? '/#k=' + pin : ''));
  qr.make();
  ui.qr.innerHTML = qr.createSvgTag({ scalable: true, margin: 0 });
  ui.address.textContent = url;
  ui.pin.textContent = pin;
  ui.sendReady.hidden = false;
  ui.sendStatus.hidden = true;
}

/* Phones often cannot reach the page because the TV itself has poor Wi-Fi, so show that next to the QR code. */
const NETWORK_MS = 10000;
let network = { state: '', level: 0 };
function drawNetwork() {
  const { state, level } = network;
  ui.network.hidden = !state;
  if (!state) return;
  ui.network.className = state;
  const bars = state === 'down' ? 0 : level || { weak: 2, fair: 3, good: 5 }[state];
  Array.from(ui.bars.children).forEach((bar, i) => bar.classList.toggle('on', i < bars));
  ui.networkState.textContent = t('network.' + state);
  ui.networkHint.textContent = state === 'weak' || state === 'down' ? t('network.hint') : '';
}

let watching = false;
async function watchNetwork() {
  if (watching) return;
  watching = true;
  for (;;) {
    if (screen === 'home' && !document.hidden) {
      network = await checkNetwork(ping);
      const ip = tvIp();
      if (ip !== undefined && link && ip !== link.ip) drawReady(Object.assign({}, link, { ip }));
      drawNetwork();
    }
    await new Promise((r) => setTimeout(r, NETWORK_MS));
  }
}

ui.openUsb.onclick = openUsb;
ui.openUrl.onclick = () => { show('url'); ui.urlInput.focus(); };
ui.openSettings.onclick = () => openSettings(0);
ui.openHelp.onclick = () => openDoc({ id: 'example', title: t('home.help'), text: helpText() });
ui.urlGo.onclick = () => { if (ui.urlInput.value.trim()) openWeb(ui.urlInput.value, here()); };

document.addEventListener('visibilitychange', () => {
  if (document.hidden) columns.forEach(save);
});

applySettings();
applyLanguage();
show('home');

// Called by index.html once the interface is painted. TV calls run one at a time so a hang can be traced.
window.startReceiver = () => {
  bootStep('tvinputdevice');
  setTimeout(() => {
    try { tizen.tvinputdevice.registerKeyBatch(['ChannelUp', 'ChannelDown']); } catch (e) { /* browser */ }
    bootStep('service');
    setTimeout(runReceiver, 1000);
  }, 100);
};

function runReceiver() {
  receive({
    onReady: async (info) => { await tellService(); drawReady(info); bootDone(); prepareDiagrams(); watchNetwork(); },
    onError: (e) => {
      bootDone();
      ui.sendReady.hidden = true;
      ui.sendStatus.hidden = false;
      status = () => t('send.failed', explain(e));
      ui.sendStatus.textContent = status();
    },
    onItem: async (i) => {
      if (i.type === 'setting') {
        if (i.name !== 'guide') { setLook(i.name, i.value); return ''; }
        setGuide(i.value === 'on');
        return '';
      }
      if (i.type === 'list') return listDocs();
      if (i.type === 'read') return readDoc(i.doc);
      if (i.type === 'edit') return editDoc(i);
      if (i.type === 'delete') {
        const { id, title } = await storedDoc(i.doc);
        await deleteDoc(id);
        await told;
        return title;
      }
      const title = await (i.type === 'url' ? addFromUrl(i.url, i.place)
        : addDoc({ source: 'phone', name: i.name, text: i.text }, i.place));
      await told; // the web form asks for the new state as soon as it gets its answer
      return title;
    },
  });
}
