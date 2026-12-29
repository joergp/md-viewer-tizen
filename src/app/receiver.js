/* Startet den Hintergrunddienst und holt per Long-Poll ab, was Handy oder PC schicken. */
import { fail, explain } from './i18n.js';

const PORTS = [8765, 8766, 8767, 8768, 8769];
let base = '';
let since = 0;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function request(url, timeout) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('GET', url);
    x.timeout = timeout;
    x.onload = () => resolve({ status: x.status, text: x.responseText });
    x.onerror = () => reject(fail('connection'));
    x.ontimeout = () => reject(fail('timeout'));
    x.send();
  });
}

async function find() {
  for (const port of PORTS) {
    const url = 'http://127.0.0.1:' + port;
    try {
      const info = JSON.parse((await request(url + '/api/local/info', 1500)).text);
      if (info.app !== 'md-viewer') continue;
      // Nach einem Update kann noch der alte Dienst laufen.
      if (info.version !== __VERSION__) {
        await request(url + '/api/local/shutdown', 1500);
        await wait(1000);
        continue;
      }
      base = url;
      return info;
    } catch (e) { /* nächster Port */ }
  }
  return null;
}

const limit = (promise, ms) => Promise.race([promise, wait(ms).then(() => { throw fail('timeout'); })]);

/* Zwei Wege zum Start; je nach Tizen-Version funktioniert nur einer, und ein gemeldeter Erfolg heißt nicht, dass er läuft. */
const launchers = [
  ['launchAppControl', (id) => new Promise((resolve, reject) => {
    tizen.application.launchAppControl(
      new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/service'), id, resolve, reject);
  })],
  // Als Text, weil alte Browser import() nicht parsen.
  ['wrt:service', (id) => new Function('id', 'return import("wrt:service").then(function(s){return s.startService(id)})')(id)],
];

function tvIp(info) {
  try {
    const ip = webapis.network.getIp();
    if (/^\d+(\.\d+){3}$/.test(ip) && ip !== '0.0.0.0') return ip;
  } catch (e) { /* Browser oder Recht fehlt */ }
  return info.ips[0] || '';
}

async function connect() {
  let info = await find();
  if (info) return info;
  if (!window.tizen) throw fail('noTizen');
  const id = tizen.application.getCurrentApplication().appInfo.packageId + '.Service';
  const problems = [];
  for (const [name, launch] of launchers) {
    try {
      await limit(launch(id), 5000);
      for (let i = 0; i < 8; i++) {
        await wait(700);
        info = await find();
        if (info) return info;
      }
      problems.push(name + ': started, no answer');
    } catch (e) { problems.push(name + ': ' + explain(e)); }
  }
  throw new Error(problems.join('; '));
}

/* Meldet PIN-Pflicht und Darstellung an den Dienst, damit die Sendeseite dazu passt. */
export function configure({ pin, theme, guide }) {
  if (!base) return Promise.resolve();
  return request(base + '/api/local/config?pin=' + (pin ? 1 : 0) + '&theme=' + theme + '&guide=' + (guide ? 1 : 0), 3000).catch(() => {});
}

export async function receive({ onReady, onError, onItem }) {
  for (;;) {
    if (document.hidden) { await wait(1000); continue; }
    try {
      const info = await connect();
      since = 0;
      await onReady({ ip: tvIp(info), port: info.port, pin: info.pin });
      for (;;) {
        const answer = await request(base + '/api/local/poll?since=' + since, 35000);
        if (answer.status !== 200) throw fail('status', answer.status);
        const data = JSON.parse(answer.text);
        for (const item of data.items) {
          since = item.id;
          let result;
          try { result = 'title=' + encodeURIComponent(await onItem(item)); }
          catch (e) { result = 'error=' + encodeURIComponent(typeof e.code === 'string' ? e.code : 'failed') + '&detail=' + encodeURIComponent(e.detail || e.message || e.name || ''); }
          await request(base + '/api/local/result?id=' + item.id + '&' + result, 5000);
        }
      }
    } catch (e) {
      base = '';
      onError(e);
      await wait(3000);
    }
  }
}

function rawUrl(url) {
  return url
    .replace(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/([^#?]+).*$/, 'https://raw.githubusercontent.com/$1/$2/$3')
    .replace(/^https?:\/\/github\.com\/([^/]+)\/([^/#?]+)\/?(?:[#?].*)?$/, 'https://raw.githubusercontent.com/$1/$2/HEAD/README.md')
    .replace(/^(https?:\/\/gitlab\.com\/.+\/-\/)blob\//, '$1raw/')
    .replace(/^https?:\/\/gist\.github\.com\/([^/]+)\/([0-9a-f]+).*$/, 'https://gist.githubusercontent.com/$1/$2/raw');
}

/* Lädt ein Dokument aus dem Web: erst direkt, sonst über den Dienst (umgeht CORS). */
export async function loadUrl(input) {
  let url = input.trim();
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  url = rawUrl(url);
  let text = null;
  let error = null;
  try {
    const r = await request(url, 15000);
    if (r.status === 200) text = r.text; else error = fail('status', r.status);
  } catch (e) { error = e; }
  if (text === null && base) {
    const r = await request(base + '/api/local/fetch?url=' + encodeURIComponent(url), 20000);
    const data = JSON.parse(r.text);
    if (r.status !== 200) throw fail(data.error, data.detail);
    text = data.text;
  }
  if (text === null) throw error;
  if (/^\s*(<!doctype html|<html)/i.test(text)) throw fail('webpage');
  return { url, text: text.replace(/^\uFEFF/, '') };
}
