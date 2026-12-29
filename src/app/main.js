import qrcode from 'qrcode-generator';
import { render, titleOf } from './markdown.js';
import { allDocs, saveDoc, removeDoc, loadSettings, saveSettings } from './store.js';
import { receive, loadUrl, configure } from './receiver.js';
import { drawDiagrams, prepareDiagrams } from './diagrams.js';
import { objectsIn } from './guide.js';
import * as usb from './usb.js';
import { t, setLanguage, languageChoices, languageLabel, currentLanguage, helpText, explain } from './i18n.js';

// Einmal am Anfang holen: Dokumente können später Elemente mit gleicher id enthalten.
const ui = {};
Array.from(document.querySelectorAll('[id]')).forEach((el) => { ui[el.id] = el; });

const KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 10009, ESC: 27, IME_OK: 65376, IME_CANCEL: 65385,
  PAGE_UP: 33, PAGE_DOWN: 34, CH_UP: 427, CH_DOWN: 428 };
const SIZES = 5;

const settings = loadSettings();
let screen = 'home';
let doc = null;
let headings = [];
let focused = null;
let usbPath = [];

/* ---------- Kleine Helfer ---------- */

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

/* ---------- Fokus für die Fernbedienung ---------- */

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

const focusFirst = (root) => focus(root.querySelector('.f'));

function move(key) {
  if (!focused || !scope().contains(focused)) return focusFirst(scope());
  const a = focused.getBoundingClientRect();
  const vertical = key === KEY.UP || key === KEY.DOWN;
  const sign = key === KEY.DOWN || key === KEY.RIGHT ? 1 : -1;
  let best = null;
  let bestScore = Infinity;
  Array.from(scope().querySelectorAll('.f')).forEach((el) => {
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

/* ---------- Ansichten ---------- */

function show(name) {
  ['home', 'usb', 'url', 'reader'].forEach((s) => { ui[s].hidden = s !== name; });
  ui.menu.hidden = true;
  screen = name;
  if (name === 'reader') focus(null); else focusFirst(ui[name]);
}

function describe(d) {
  const when = new Date(d.time).toLocaleString(currentLanguage(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const from = t('source.' + d.source);
  return from + ' · ' + when;
}

async function refreshLibrary() {
  const index = focused ? Array.from(ui.docs.children).indexOf(focused) : -1;
  const docs = await allDocs();
  fill(ui.docs, docs.map((d) => item(d.title, describe(d), () => openDoc(d))), t('home.empty'));
  if (index >= 0 && screen === 'home') focus(ui.docs.querySelectorAll('.f')[index] || ui.openUrl);
}

async function goHome() {
  leaveDoc();
  show('home');
  applyGuide();
  await refreshLibrary();
  const first = ui.docs.querySelector('.f');
  if (first && screen === 'home') focus(first);
}

/* ---------- Lesen ---------- */

let target = 0;
let frame = 0;
const maxScroll = () => ui.scroll.scrollHeight - ui.scroll.clientHeight;

function drawProgress() {
  const max = maxScroll();
  ui.progressBar.style.height = (max > 0 ? Math.round(1080 * ui.scroll.scrollTop / max) : 0) + 'px';
}

function step() {
  const now = ui.scroll.scrollTop;
  const diff = target - now;
  if (Math.abs(diff) < 2) {
    ui.scroll.scrollTop = target;
    frame = 0;
  } else {
    ui.scroll.scrollTop = now + (diff > 0 ? Math.ceil(diff * 0.22) : Math.floor(diff * 0.22));
    frame = requestAnimationFrame(step);
  }
  drawProgress();
}

function scrollTo(y, instant) {
  target = Math.round(Math.max(0, Math.min(maxScroll(), y)));
  if (instant) ui.scroll.scrollTop = target;
  if (!frame) frame = requestAnimationFrame(step);
}
const scrollBy = (dy) => scrollTo((frame ? target : ui.scroll.scrollTop) + dy);
const jump = (el, instant) => scrollTo(el.getBoundingClientRect().top + ui.scroll.scrollTop - 48, instant);

/* ---------- Hervorheben-Modus ---------- */

let objects = [];
let current = 0;

function mark(index) {
  if (objects[current]) objects[current].classList.remove('current');
  current = Math.max(0, Math.min(objects.length - 1, index));
  objects[current].classList.add('current');
}

function select(index, instant) {
  if (!objects.length) return;
  stopBrowsing();
  mark(index);
  const el = objects[current];
  const box = el.getBoundingClientRect();
  const view = ui.scroll.clientHeight;
  // Mittig zeigen; was höher als der Bildschirm ist, beginnt oben.
  scrollTo(box.top + ui.scroll.scrollTop - Math.max(48, (view - box.height) / 2), instant);
}

/* Blättern mit Links/Rechts lässt die Markierung stehen. Drückt danach niemand Hoch oder Runter, geht es zu ihr zurück. */
const BROWSE_MS = 10000;
let browsing = 0;

function stopBrowsing() {
  clearTimeout(browsing);
  browsing = 0;
}

function browse(dy) {
  scrollBy(dy);
  if (!objects.length) return;
  clearTimeout(browsing);
  browsing = setTimeout(function back() {
    if (!ui.menu.hidden) browsing = setTimeout(back, BROWSE_MS); // im Menü nicht dazwischenfunken
    else select(current);
  }, BROWSE_MS);
}

/* Lage nach dem laufenden Scrollen */
function placeOf(el) {
  const box = el.getBoundingClientRect();
  const ahead = target - ui.scroll.scrollTop;
  return { top: box.top - ahead, bottom: box.bottom - ahead };
}

/* Übernimmt die Markierung auf die gezeigte Seite, ohne sie zu verschieben. */
function takeShownPage() {
  stopBrowsing();
  const view = ui.scroll.clientHeight;
  const places = objects.map(placeOf);
  let i = places.findIndex((p) => p.top >= 0 && p.bottom <= view);
  if (i < 0) i = places.findIndex((p) => p.bottom > 60);
  mark(i < 0 ? objects.length - 1 : i);
}

/* Bei Objekten, die höher als der Bildschirm sind, erst darin weiterscrollen. */
function stepObject(by) {
  if (browsing) return takeShownPage();
  const view = ui.scroll.clientHeight;
  const box = placeOf(objects[current]);
  if (box.bottom - box.top > view - 96) {
    if (by > 0 && box.bottom > view) return scrollBy(view * 0.7);
    if (by < 0 && box.top < 0) return scrollBy(-view * 0.7);
  }
  return select(current + by);
}

function firstVisible() {
  const i = objects.findIndex((el) => el.getBoundingClientRect().bottom > 60);
  return i < 0 ? 0 : i;
}

/* Beim Kochen drückt lange niemand eine Taste: in diesem Modus den Bildschirmschoner aussetzen. */
function screenSaver(allowed) {
  try {
    const state = webapis.appcommon.AppCommonScreenSaverState;
    webapis.appcommon.setScreenSaver(allowed ? state.SCREEN_SAVER_ON : state.SCREEN_SAVER_OFF);
  } catch (e) { /* Browser oder nicht unterstützt */ }
}

function applyGuide(index) {
  const on = settings.guide && screen === 'reader';
  objects.forEach((el) => el.classList.remove('object', 'current'));
  objects = on ? objectsIn(ui.content) : [];
  objects.forEach((el) => el.classList.add('object'));
  ui.content.classList.toggle('guided', objects.length > 0);
  screenSaver(!on);
  if (!on) stopBrowsing();
  if (objects.length) select(index === undefined ? firstVisible() : index, true);
}

function setGuide(on) {
  settings.guide = on;
  applySettings();
  configure(settings);
  if (screen === 'reader') applyGuide();
}

function leaveDoc() {
  if (doc && screen === 'reader' && doc.id !== 'example') {
    const max = maxScroll();
    doc.position = max > 0 ? ui.scroll.scrollTop / max : 0;
    if (objects.length) doc.current = current;
    saveDoc(doc);
  }
  doc = null;
}

function openDoc(d) {
  leaveDoc();
  doc = d;
  show('reader');
  headings = render(d.text, ui.content, d.url);
  const restore = () => scrollTo((d.position || 0) * maxScroll(), true);
  restore();
  if (settings.guide) applyGuide(d.current || 0);
  // Diagramme ändern die Höhe; die Lesestelle nur nachziehen, wenn noch niemand gescrollt hat.
  const before = target;
  drawDiagrams(ui.content, settings.theme).then((drawn) => { 
    if (!drawn || doc !== d) return;
    if (settings.guide && browsing) mark(current);
    else if (settings.guide) applyGuide(current);
    else if (target === before) restore();
  });
}

/* Gleiche Quelle ersetzt das vorhandene Dokument, damit man Änderungen erneut senden kann. */
async function addDoc({ source, name, url, text }) {
  const known = (await allDocs()).find((d) => d.source === source && (url ? d.url === url : name && d.name === name));
  const d = {
    id: known ? known.id : Date.now() + '-' + Math.random().toString(36).slice(2, 8),
    source, name: name || '', url: url || '', text,
    title: titleOf(text, name), time: Date.now(), position: known ? known.position : 0, current: known ? known.current : 0,
  };
  if (doc && doc.id === d.id && screen === 'reader') {
    d.position = maxScroll() > 0 ? ui.scroll.scrollTop / maxScroll() : 0;
    d.current = current;
    doc = null;
  }
  await saveDoc(d);
  openDoc(d);
  return d.title;
}

async function addFromUrl(url) {
  toast(t('url.loading'));
  try {
    const r = await loadUrl(url);
    const name = r.url.split(/[?#]/)[0].split('/').pop();
    const title = await addDoc({ source: 'url', url: r.url, name, text: r.text });
    ui.toast.hidden = true;
    return title;
  } catch (e) {
    toast(failure(e));
    throw e;
  }
}
const openWeb = (url) => addFromUrl(url).catch(() => {}); // der Hinweis steht schon auf dem Bildschirm

/* ---------- Menü ---------- */

function applySettings() {
  document.body.setAttribute('data-theme', settings.theme);
  document.body.setAttribute('data-size', settings.size);
  saveSettings(settings);
  ui.pinLine.hidden = !settings.pin;
}

function setTheme(theme) {
  settings.theme = theme;
  applySettings();
  configure(settings);
  if (screen === 'reader') drawDiagrams(ui.content, theme);
}

const themeItem = (redraw) => item(t(settings.theme === 'dark' ? 'menu.light' : 'menu.dark'), '', () => {
  setTheme(settings.theme === 'dark' ? 'light' : 'dark');
  redraw();
});

const guideItem = (redraw) => item(t(settings.guide ? 'menu.guideOff' : 'menu.guideOn'),
  settings.guide ? '' : t('menu.guideHint'), () => { setGuide(!settings.guide); redraw(); });

function changeSize(by) {
  const at = maxScroll() > 0 ? ui.scroll.scrollTop / maxScroll() : 0;
  settings.size = Math.max(0, Math.min(SIZES - 1, settings.size + by));
  applySettings();
  if (objects.length) select(current, true); else scrollTo(at * maxScroll(), true);
  drawMenu(by > 0 ? 0 : 1);
}

function drawMenu(focusIndex) {
  const actions = [
    item(t('menu.bigger'), t('menu.size' + settings.size), () => changeSize(1)),
    item(t('menu.smaller'), '', () => changeSize(-1)),
    themeItem(() => drawMenu(2)),
    guideItem(() => drawMenu(3)),
  ];
  if (doc.source === 'url') actions.push(item(t('menu.reload'), '', () => { closeMenu(); openWeb(doc.url); }));
  if (doc.id !== 'example') {
    actions.push(item(t('menu.delete'), '', async () => {
      const id = doc.id;
      doc = null;
      await removeDoc(id);
      goHome();
    }));
  }
  fill(ui.menuActions, actions);
  focus(actions[focusIndex]);
}

function openMenu() {
  ui.menu.hidden = false;
  ui.tocTitle.hidden = !headings.length;
  fill(ui.toc, headings.map((h) => item(h.text, '', () => {
    closeMenu();
    if (objects.indexOf(h.el) >= 0) select(objects.indexOf(h.el)); else jump(h.el);
  }, 'l' + h.level)));
  drawMenu(0);
}

function openSettings(focusIndex) {
  ui.menu.hidden = false;
  ui.tocTitle.hidden = true;
  fill(ui.toc, []);
  const actions = [
    themeItem(() => openSettings(0)),
    guideItem(() => openSettings(1)),
    item(t(settings.pin ? 'menu.pinOff' : 'menu.pinOn'), t(settings.pin ? 'menu.pinHintOn' : 'menu.pinHintOff'), async () => {
        settings.pin = !settings.pin;
        applySettings();
        await configure(settings);
        if (link) drawReady(link);
        openSettings(2);
      }),
    item(t('menu.language', languageLabel(settings.lang)), '', () => {
      settings.lang = languageChoices[(languageChoices.indexOf(settings.lang) + 1) % languageChoices.length];
      applySettings();
      applyLanguage();
      openSettings(3);
    }),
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
        try { await addDoc(Object.assign({ source: 'usb' }, await usb.read(f))); } catch (e) { toast(failure(e)); }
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

/* ---------- Tasten ---------- */

function back() {
  if (!ui.menu.hidden) return closeMenu();
  if (screen === 'usb' && usbPath.length > 1) { usbPath.pop(); return drawUsb(); }
  if (screen !== 'home') return goHome();
  if (window.tizen) tizen.application.getCurrentApplication().exit();
  return undefined;
}

document.addEventListener('keydown', (e) => {
  const key = e.keyCode;
  if (screen === 'url' && document.activeElement === ui.urlInput) {
    if (key === KEY.IME_OK || key === KEY.OK) { e.preventDefault(); ui.urlInput.blur(); focus(ui.urlGo); return; }
    if (key === KEY.IME_CANCEL) { ui.urlInput.blur(); return; }
    if (key !== KEY.BACK && key !== KEY.UP && key !== KEY.DOWN && key !== KEY.ESC) return;
  }
  if (key === KEY.BACK || key === KEY.ESC) { e.preventDefault(); back(); return; }

  if (screen === 'reader' && ui.menu.hidden) {
    const page = ui.scroll.clientHeight * 0.85;
    const actions = {
      [KEY.UP]: () => scrollBy(-180), [KEY.DOWN]: () => scrollBy(180),
      [KEY.LEFT]: () => browse(-page), [KEY.RIGHT]: () => browse(page),
      [KEY.CH_UP]: () => browse(-page), [KEY.CH_DOWN]: () => browse(page),
      [KEY.PAGE_UP]: () => browse(-page), [KEY.PAGE_DOWN]: () => browse(page),
      [KEY.OK]: openMenu,
    };
    if (objects.length) {
      actions[KEY.UP] = () => stepObject(-1);
      actions[KEY.DOWN] = () => stepObject(1);
    }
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

// Links im Dokument: Sprungmarken funktionieren (Maus oder Pointer), alles andere würde die App verlassen.
ui.content.addEventListener('click', (e) => {
  let a = e.target;
  while (a && a !== ui.content && a.tagName !== 'A') a = a.parentNode;
  if (!a || a.tagName !== 'A') return;
  e.preventDefault();
  let id = (a.getAttribute('href') || '').replace(/^#/, '');
  try { id = decodeURIComponent(id); } catch (err) { /* so lassen */ }
  const goal = Array.from(ui.content.querySelectorAll('[id],[data-anchor]'))
    .find((el) => el.id === id || el.getAttribute('data-anchor') === id);
  if (goal) jump(goal);
});

/* ---------- Start ---------- */

let status = () => t('send.starting');

function applyLanguage() {
  setLanguage(settings.lang);
  ui.sendStatus.textContent = status();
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

ui.openUsb.onclick = openUsb;
ui.openUrl.onclick = () => { show('url'); ui.urlInput.focus(); };
ui.openSettings.onclick = () => openSettings(0);
ui.openHelp.onclick = () => openDoc({ id: 'example', text: helpText() });
ui.urlGo.onclick = () => { if (ui.urlInput.value.trim()) openWeb(ui.urlInput.value); };

document.addEventListener('visibilitychange', () => {
  if (document.hidden && doc && screen === 'reader') { const d = doc; leaveDoc(); doc = d; }
});

applySettings();
applyLanguage();
show('home');

// Wird von index.html aufgerufen, sobald die Oberfläche steht. Jeder TV-Aufruf einzeln, damit ein Hänger zuzuordnen ist.
window.startReceiver = () => {
  bootStep('tvinputdevice');
  setTimeout(() => {
    try { tizen.tvinputdevice.registerKeyBatch(['ChannelUp', 'ChannelDown']); } catch (e) { /* Browser */ }
    bootStep('service');
    setTimeout(runReceiver, 1000);
  }, 100);
};

function runReceiver() {
  receive({
    onReady: async (info) => { await configure(settings); drawReady(info); bootDone(); prepareDiagrams(); },
    onError: (e) => {
      bootDone();
      ui.sendReady.hidden = true;
      ui.sendStatus.hidden = false;
      status = () => t('send.failed', explain(e));
      ui.sendStatus.textContent = status();
    },
    onItem: (i) => {
      if (i.type === 'setting') {
        if (i.name === 'theme') { setTheme(i.value); return ''; }
        setGuide(i.value === 'on');
        return '';
      }
      return i.type === 'url' ? addFromUrl(i.url) : addDoc({ source: 'phone', name: i.name, text: i.text });
    },
  });
}
