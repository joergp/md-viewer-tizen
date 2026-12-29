import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';

const service = createRequire(import.meta.url)('../build/app/service/service.js');
let base;
let info;

const post = (path, body, headers = {}) => fetch(base + path, { method: 'POST', body, headers });
const poll = async (since) => (await fetch(`${base}/api/local/poll?since=${since}`)).json();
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

test('liefert die Sendeseite aus', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Markdown an den TV senden/);
});

test('Dokument kommt mit Umlauten beim wartenden TV an', async () => {
  const waiting = poll(0);
  await new Promise((r) => setTimeout(r, 50));
  const r = await post('/api/doc?name=' + encodeURIComponent('Grüße.md'), '\uFEFF# Schöne Grüße 🎄', { 'X-Pin': info.pin });
  assert.deepEqual(await r.json(), { ok: true, visible: true });
  const { items } = await waiting;
  assert.deepEqual(items, [{ type: 'doc', name: 'Grüße.md', text: '# Schöne Grüße 🎄', id: 1 }]);
});

test('verarbeitete Dokumente werden nach einem Neustart der App nicht wiederholt', async () => {
  const pending = poll(1);
  await new Promise((r) => setTimeout(r, 50));
  await post('/api/doc?name=b.md', '# B', { 'X-Pin': info.pin });
  await pending;
  assert.deepEqual((await poll(0)).items.map((i) => i.name), ['b.md']);
});

test('Links: nur http und https', async () => {
  assert.equal((await post('/api/url', 'file:///etc/passwd', { 'X-Pin': info.pin })).status, 400);
  assert.equal((await post('/api/url', 'https://example.com/a.md', { 'X-Pin': info.pin })).status, 200);
});

test('leere und zu große Dokumente werden abgelehnt', async () => {
  assert.equal((await post('/api/doc', '  ', { 'X-Pin': info.pin })).status, 400);
  assert.equal((await post('/api/doc', 'x'.repeat(5 * 1024 * 1024 + 1), { 'X-Pin': info.pin })).status, 413);
});

test('interne Schnittstelle weist fremde Webseiten und Hostnamen ab', async () => {
  assert.equal(await raw('/api/local/info', { Origin: 'https://evil.example' }), 403);
  assert.equal(await raw('/api/local/info', { Host: 'evil.example' }), 403);
  assert.equal(await raw('/api/local/info', { Origin: 'file://' }), 200);
});

test('falsche PIN wird abgelehnt und nach fünf Versuchen gesperrt', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await post('/api/doc', 'x', { 'X-Pin': '0000' })).status, 401);
  assert.equal((await post('/api/doc', 'x', { 'X-Pin': info.pin })).status, 429);
});
