import qrcode from 'qrcode-generator';
import { render, titleOf } from './markdown.js';
import { allDocs, saveDoc, removeDoc, loadSettings, saveSettings } from './store.js';
import { receive, loadUrl } from './receiver.js';
import * as usb from './usb.js';
import example from './example.md';

// Einmal am Anfang holen: Dokumente können später Elemente mit gleicher id enthalten.
const ui = {};
Array.from(document.querySelectorAll('[id]')).forEach((el) => { ui[el.id] = el; });

const KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 10009, ESC: 27, IME_OK: 65376, IME_CANCEL: 65385,
  PAGE_UP: 33, PAGE_DOWN: 34, CH_UP: 427, CH_DOWN: 428 };
const SIZES = ['Sehr klein', 'Klein', 'Mittel', 'Groß', 'Sehr groß'];

const settings = loadSettings();
let screen = 'home';
let doc = null;
let headings = [];
let focused = null;
let usbPath = [];

/* ---------- Kleine Helfer ---------- */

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
  const t = new Date(d.time);
  const two = (n) => (n < 10 ? '0' : '') + n;
  const when = two(t.getDate()) + '.' + two(t.getMonth() + 1) + '.' + t.getFullYear() + ', ' + two(t.getHours()) + ':' + two(t.getMinutes());
  const from = { phone: 'Gesendet', usb: 'USB', url: 'Web' }[d.source] || '';
  return from + ' · ' + when;
}

async function refreshLibrary() {
  const index = focused ? Array.from(ui.docs.children).indexOf(focused) : -1;
  const docs = await allDocs();
  fill(ui.docs, docs.map((d) => item(d.title, describe(d), () => openDoc(d))), 'Noch keine Dokumente. Scanne den QR-Code, um das erste zu senden.');
  if (index >= 0 && screen === 'home') focus(ui.docs.querySelectorAll('.f')[index] || ui.openUsb);
}

async function goHome() {
  leaveDoc();
  show('home');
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

function leaveDoc() {
  if (doc && screen === 'reader' && doc.id !== 'example') {
    const max = maxScroll();
    doc.position = max > 0 ? ui.scroll.scrollTop / max : 0;
    saveDoc(doc);
  }
  doc = null;
}

function openDoc(d) {
  leaveDoc();
  doc = d;
  show('reader');
  headings = render(d.text, ui.content, d.url);
  scrollTo((d.position || 0) * maxScroll(), true);
}

/* Gleiche Quelle ersetzt das vorhandene Dokument, damit man Änderungen erneut senden kann. */
async function addDoc({ source, name, url, text }) {
  const known = (await allDocs()).find((d) => d.source === source && (url ? d.url === url : name && d.name === name));
  const d = {
    id: known ? known.id : Date.now() + '-' + Math.random().toString(36).slice(2, 8),
    source, name: name || '', url: url || '', text,
    title: titleOf(text, name), time: Date.now(), position: known ? known.position : 0,
  };
  if (doc && doc.id === d.id && screen === 'reader') {
    d.position = maxScroll() > 0 ? ui.scroll.scrollTop / maxScroll() : 0;
    doc = null;
  }
  await saveDoc(d);
  openDoc(d);
}

async function addFromUrl(url) {
  toast('Wird geladen …');
  try {
    const r = await loadUrl(url);
    await addDoc({ source: 'url', url: r.url, name: decodeURIComponent(r.url.split(/[?#]/)[0].split('/').pop()), text: r.text });
    ui.toast.hidden = true;
  } catch (e) { toast('Laden hat nicht geklappt: ' + (e.message || e.name)); }
}

/* ---------- Menü ---------- */

function applySettings() {
  document.body.setAttribute('data-theme', settings.theme);
  document.body.setAttribute('data-size', settings.size);
  saveSettings(settings);
}

function changeSize(by) {
  const at = maxScroll() > 0 ? ui.scroll.scrollTop / maxScroll() : 0;
  settings.size = Math.max(0, Math.min(SIZES.length - 1, settings.size + by));
  applySettings();
  scrollTo(at * maxScroll(), true);
  drawMenu(by > 0 ? 0 : 1);
}

function drawMenu(focusIndex) {
  const actions = [
    item('Schrift größer', SIZES[settings.size], () => changeSize(1)),
    item('Schrift kleiner', '', () => changeSize(-1)),
    item(settings.theme === 'dark' ? 'Heller Hintergrund' : 'Dunkler Hintergrund', '', () => {
      settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
      applySettings();
      drawMenu(2);
    }),
  ];
  if (doc.source === 'url') actions.push(item('Neu laden', '', () => { closeMenu(); addFromUrl(doc.url); }));
  if (doc.id !== 'example') {
    actions.push(item('Vom TV löschen', '', async () => {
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
  fill(ui.toc, headings.map((h) => item(h.text, '', () => { closeMenu(); jump(h.el); }, 'l' + h.level)));
  drawMenu(0);
}

function closeMenu() {
  ui.menu.hidden = true;
  focus(null);
}

/* ---------- USB ---------- */

function usbName(dir) { return dir.name || 'USB-Stick'; }

async function drawUsb() {
  const dir = usbPath[usbPath.length - 1];
  ui.usbTitle.textContent = dir ? usbName(dir) : 'USB-Stick';
  try {
    if (!dir) {
      const found = await usb.sticks();
      if (found.length === 1) { usbPath.push(found[0]); return drawUsb(); }
      fill(ui.usbList, found.map((d, i) => item('USB-Stick ' + (i + 1), d.fullPath, () => { usbPath.push(d); drawUsb(); })),
        'Kein USB-Stick gefunden. Stecke einen Stick mit .md-Dateien ein.');
    } else {
      const list = await usb.entries(dir);
      fill(ui.usbList, list.map((f) => item(f.name, f.isDirectory ? 'Ordner' : '', async () => {
        if (f.isDirectory) { usbPath.push(f); return drawUsb(); }
        try { await addDoc(Object.assign({ source: 'usb' }, await usb.read(f))); } catch (e) { toast('Datei nicht lesbar: ' + (e.message || e.name)); }
        return undefined;
      })), 'In diesem Ordner liegen keine Markdown-Dateien.');
    }
  } catch (e) {
    fill(ui.usbList, [], 'USB-Stick nicht lesbar: ' + (e.message || e.name));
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
      [KEY.LEFT]: () => scrollBy(-page), [KEY.RIGHT]: () => scrollBy(page),
      [KEY.CH_UP]: () => scrollBy(-page), [KEY.CH_DOWN]: () => scrollBy(page),
      [KEY.PAGE_UP]: () => scrollBy(-page), [KEY.PAGE_DOWN]: () => scrollBy(page),
      [KEY.OK]: openMenu,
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

function drawReady({ ip, port, pin }) {
  if (!ip) {
    ui.sendReady.hidden = true;
    ui.sendStatus.hidden = false;
    ui.sendStatus.textContent = 'Der TV ist nicht im Netzwerk. USB-Stick geht trotzdem.';
    return;
  }
  const url = 'http://' + ip + ':' + port;
  const qr = qrcode(0, 'M');
  qr.addData(url + '/#k=' + pin);
  qr.make();
  ui.qr.innerHTML = qr.createSvgTag({ scalable: true, margin: 0 });
  ui.address.textContent = url;
  ui.pin.textContent = pin;
  ui.sendReady.hidden = false;
  ui.sendStatus.hidden = true;
}

ui.openUsb.onclick = openUsb;
ui.openUrl.onclick = () => { show('url'); ui.urlInput.focus(); };
ui.openHelp.onclick = () => openDoc({ id: 'example', text: example });
ui.urlGo.onclick = () => { if (ui.urlInput.value.trim()) addFromUrl(ui.urlInput.value); };

document.addEventListener('visibilitychange', () => {
  if (document.hidden && doc && screen === 'reader') { const d = doc; leaveDoc(); doc = d; }
});

applySettings();
show('home');
refreshLibrary();

// Wird von index.html aufgerufen, sobald die Oberfläche steht. Jeder TV-Aufruf einzeln, damit ein Hänger zuzuordnen ist.
window.startReceiver = () => {
  bootStep('Fernbedienung');
  setTimeout(() => {
    try { tizen.tvinputdevice.registerKeyBatch(['ChannelUp', 'ChannelDown']); } catch (e) { /* Browser */ }
    bootStep('Empfangsdienst');
    setTimeout(runReceiver, 1000);
  }, 100);
};

function runReceiver() {
  receive({
    onReady: (info) => { drawReady(info); bootDone(); },
    onError: (e) => {
      bootDone();
      ui.sendReady.hidden = true;
      ui.sendStatus.hidden = false;
      ui.sendStatus.textContent = 'Empfang vom Handy ist gerade nicht möglich (' + (e.message || e.name) + '). USB-Stick und Webadresse gehen trotzdem.';
    },
    onItem: (i) => (i.type === 'url' ? addFromUrl(i.url) : addDoc({ source: 'phone', name: i.name, text: i.text })),
  });
}
