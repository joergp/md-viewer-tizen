import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const service = require('../build/app/service/service.js');
let base;
let info;

const post = (path, body, headers = {}) => fetch(base + path, { method: 'POST', body, headers });
const poll = async (since) => (await fetch(`${base}/api/local/poll?since=${since}`)).json();
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const result = (id, data) => fetch(`${base}/api/local/result?${new URLSearchParams({ id, ...data })}`);
const rawPost = (path, body, headers) => new Promise((resolve, reject) => {
  const req = http.request(base + path, { method: 'POST', headers }, (r) => { r.resume(); resolve(r.statusCode); });
  req.on('error', reject);
  req.end(body);
});
const raw = (path, headers) => new Promise((resolve, reject) => {
  http.get(base + path, { headers }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject);
});

before(async () => {
  service.onStart();
  service.onRequest(); // darf keinen zweiten Server starten
  await new Promise((r) => setTimeout(r, 200));
  for (let port = 8765; port < 8770 && !info; port++) {
    base = `http://127.0.0.1:${port}`;
    info = await fetch(base + '/api/local/info').then((r) => r.json()).catch(() => null);
  }
});
after(() => service.onStop());

test('alle Sprachen haben dieselben Texte', () => {
  const { en, ...others } = require('../src/i18n/languages.js');
  for (const [lang, texts] of Object.entries(others)) {
    assert.deepEqual(Object.keys(texts).sort(), Object.keys(en).sort(), lang);
    for (const key of Object.keys(en)) assert.equal(texts[key].includes('{0}'), en[key].includes('{0}'), `${lang}: ${key}`);
  }
});

test('liefert die Sendeseite aus', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Send Markdown to the TV/);
});

test('Dokument kommt mit Umlauten an und wird erst nach der Anzeige bestätigt', async () => {
  const waiting = poll(0);
  await pause(50);
  const sent = post('/api/doc?name=' + encodeURIComponent('Grüße.md'), '\uFEFF# Schöne Grüße 🎄');
  const { items } = await waiting;
  assert.deepEqual(items, [{ type: 'doc', name: 'Grüße.md', text: '# Schöne Grüße 🎄', id: 1 }]);
  assert.equal(await Promise.race([sent, pause(100).then(() => 'offen')]), 'offen');
  await result(1, { title: 'Schöne Grüße 🎄' });
  assert.deepEqual(await (await sent).json(), { ok: true, shown: true, title: 'Schöne Grüße 🎄' });
});

test('Fehler der App kommen beim Absender an', async () => {
  const sent = post('/api/url', 'https://example.com/a.md');
  const { items } = await poll(1);
  await result(items[0].id, { error: 'status', detail: 404 });
  assert.deepEqual(await (await sent).json(), { ok: false, error: 'status', detail: '404' });
});

test('verarbeitete Dokumente werden nach einem Neustart der App nicht wiederholt', async () => {
  const sent = post('/api/doc?name=b.md', '# B');
  const { items } = await poll(2);
  await result(items[0].id, { title: 'B' });
  await sent;
  assert.deepEqual((await poll(0)).items.map((i) => i.name), ['b.md']);
});

test('Links: nur http und https', async () => {
  assert.equal((await post('/api/url', 'file:///etc/passwd')).status, 400);
});

test('fremde Webseiten können ohne PIN nichts senden', async () => {
  const own = base.replace('http://', '');
  const status = (headers) => rawPost('/api/setting', 'theme=bunt', headers); // 400 = durchgelassen, aber ungültig
  assert.equal(await status({ Host: own, Origin: base }), 400);
  assert.equal(await status({ Host: own, Origin: 'https://evil.example' }), 403);
  assert.equal(await status({ Host: own, Origin: 'null' }), 403);
  assert.equal(await status({ Host: 'evil.example:8765', Origin: 'http://evil.example:8765' }), 403);
  assert.equal(await status({ Host: own, 'User-Agent': 'Mozilla/5.0' }), 403);
  assert.equal(await status({ Host: own, 'User-Agent': 'curl/8' }), 400);
});

test('leere und zu große Dokumente werden abgelehnt', async () => {
  assert.equal((await post('/api/doc', '  ')).status, 400);
  assert.equal((await post('/api/doc', 'x'.repeat(5 * 1024 * 1024 + 1))).status, 413);
});

test('interne Schnittstelle weist fremde Webseiten und Hostnamen ab', async () => {
  assert.equal(await raw('/api/local/info', { Origin: 'https://evil.example' }), 403);
  assert.equal(await raw('/api/local/info', { Host: 'evil.example' }), 403);
  assert.equal(await raw('/api/local/info', { Origin: 'file://' }), 200);
});

test('eingeschaltete PIN: falsche wird abgelehnt und nach fünf Versuchen gesperrt', async () => {
  await fetch(base + '/api/local/config?pin=1&theme=light');
  assert.deepEqual(await (await fetch(base + '/api/state')).json(), { version: info.version, pinRequired: true, theme: 'light', guide: false });
  assert.equal((await post('/api/setting', 'theme=bunt')).status, 401);
  assert.equal((await post('/api/setting', 'theme=bunt', { 'X-Pin': info.pin })).status, 400);
  for (let i = 0; i < 5; i++) assert.equal((await post('/api/doc', 'x', { 'X-Pin': '0000' })).status, 401);
  assert.equal((await post('/api/doc', 'x', { 'X-Pin': info.pin })).status, 429);
});
