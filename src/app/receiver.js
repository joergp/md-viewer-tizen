/* Starts the background service and long-polls for whatever a phone or PC sends. */
import { fail, explain } from './i18n.js';
import { tvIp } from './network.js';

const PORTS = [8765, 8766, 8767, 8768, 8769];
let base = '';
let since = 0;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function request(url, timeout, body) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open(body === undefined ? 'GET' : 'POST', url);
    x.timeout = timeout;
    x.onload = () => resolve({ status: x.status, text: x.responseText });
    x.onerror = () => reject(fail('connection'));
    x.ontimeout = () => reject(fail('timeout'));
    x.send(body);
  });
}

async function find() {
  for (const port of PORTS) {
    const url = 'http://127.0.0.1:' + port;
    try {
      const info = JSON.parse((await request(url + '/api/local/info', 1500)).text);
      if (info.app !== 'md-viewer') continue;
      // After an update the old service may still be running.
      if (info.version !== __VERSION__) {
        await request(url + '/api/local/shutdown', 1500);
        await wait(1000);
        continue;
      }
      base = url;
      return info;
    } catch (e) { /* next port */ }
  }
  return null;
}

const limit = (promise, ms) => Promise.race([promise, wait(ms).then(() => { throw fail('timeout'); })]);

/* Two ways to start it; depending on the Tizen version only one works, and a reported success does not mean it is running. */
const launchers = [
  ['launchAppControl', (id) => new Promise((resolve, reject) => {
    tizen.application.launchAppControl(
      new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/service'), id, resolve, reject);
  })],
  // As text, because old browsers cannot parse import().
  ['wrt:service', (id) => new Function('id', 'return import("wrt:service").then(function(s){return s.startService(id)})')(id)],
];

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

/* Tells the service about the PIN, display settings and open documents so that the upload page matches. */
export function configure({ pin, scheme, theme, guide }, columns, adding) {
  if (!base) return Promise.resolve();
  return request(base + '/api/local/config?pin=' + (pin ? 1 : 0) + '&scheme=' + scheme + '&theme=' + theme + '&guide=' + (guide ? 1 : 0)
    + '&columns=' + columns + '&adding=' + (adding ? 1 : 0), 3000).catch(() => {});
}

/* Several tries to reach a device on the home network: milliseconds each, null without an answer. */
export async function ping(ip) {
  if (!base) return [];
  const answer = await request(base + '/api/local/ping?ip=' + ip, 10000);
  return answer.status === 200 ? JSON.parse(answer.text).tries : [];
}

export async function receive({ onReady, onError, onItem }) {
  for (;;) {
    if (document.hidden) { await wait(1000); continue; }
    try {
      const info = await connect();
      since = 0;
      await onReady({ ip: tvIp() || info.ips[0] || '', port: info.port, pin: info.pin });
      for (;;) {
        const answer = await request(base + '/api/local/poll?since=' + since, 35000);
        if (answer.status !== 200) throw fail('status', answer.status);
        const data = JSON.parse(answer.text);
        for (const item of data.items) {
          since = item.id;
          let result;
          let body;
          try {
            // Either the title of what is shown now, or a stored text with its revision
            const answer = await onItem(item);
            result = 'title=' + encodeURIComponent(answer.rev ? answer.title : answer);
            if (answer.rev) { result += '&rev=' + answer.rev; body = answer.body; }
          }
          catch (e) { result = 'error=' + encodeURIComponent(typeof e.code === 'string' ? e.code : 'failed') + '&detail=' + encodeURIComponent(e.detail || e.message || e.name || ''); }
          await request(base + '/api/local/result?id=' + item.id + '&' + result, body === undefined ? 5000 : 20000, body);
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

/* Loads a document from the web: directly first, otherwise through the service (avoids CORS). */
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
