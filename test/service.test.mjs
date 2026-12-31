import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { EventEmitter } from 'node:events';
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
  service.onRequest(); // must not start a second server
  await new Promise((r) => setTimeout(r, 200));
  for (let port = 8765; port < 8770 && !info; port++) {
    base = `http://127.0.0.1:${port}`;
    info = await fetch(base + '/api/local/info').then((r) => r.json()).catch(() => null);
  }
});
after(() => service.onStop());

test('all languages have the same texts', () => {
  const { en, ...others } = require('../src/i18n/languages.js');
  for (const [lang, texts] of Object.entries(others)) {
    assert.deepEqual(Object.keys(texts).sort(), Object.keys(en).sort(), lang);
    for (const key of Object.keys(en)) assert.equal(texts[key].includes('{0}'), en[key].includes('{0}'), `${lang}: ${key}`);
  }
});

test('serves the upload page', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Send Markdown to the TV/);
});

test('a document arrives with umlauts intact and is only confirmed once shown', async () => {
  const waiting = poll(0);
  await pause(50);
  const sent = post('/api/doc?name=' + encodeURIComponent('Grüße.md'), '\uFEFF# Schöne Grüße 🎄');
  const { items } = await waiting;
  assert.deepEqual(items, [{ type: 'doc', name: 'Grüße.md', text: '# Schöne Grüße 🎄', id: 1 }]);
  assert.equal(await Promise.race([sent, pause(100).then(() => 'offen')]), 'offen');
  await result(1, { title: 'Schöne Grüße 🎄' });
  assert.deepEqual(await (await sent).json(), { ok: true, shown: true, title: 'Schöne Grüße 🎄' });
});

test('errors from the app reach the sender', async () => {
  const sent = post('/api/url', 'https://example.com/a.md');
  const { items } = await poll(1);
  await result(items[0].id, { error: 'status', detail: 404 });
  assert.deepEqual(await (await sent).json(), { ok: false, error: 'status', detail: '404' });
});

test('processed documents are not repeated after an app restart', async () => {
  const sent = post('/api/doc?name=b.md', '# B');
  const { items } = await poll(2);
  await result(items[0].id, { title: 'B' });
  await sent;
  assert.deepEqual((await poll(0)).items.map((i) => i.name), ['b.md']);
});

test('the wanted place is passed on, anything unknown is dropped', async () => {
  const sent = [post('/api/doc?name=c.md&place=add', '# C'), post('/api/doc?name=d.md&place=x', '# D')];
  await Promise.all(sent.map((_, i) => pause(100 * (i + 1))));
  const items = (await poll(3)).items.sort((a, b) => a.name.localeCompare(b.name));
  assert.deepEqual(items.map((i) => i.place), ['add', undefined]);
  await Promise.all(items.map((i) => result(i.id, { title: i.name })));
  await Promise.all(sent);
});

test('stored documents can be read and edited through the app', async () => {
  const last = (await poll(0)).items.slice(-1)[0].id;
  const reading = fetch(base + '/api/doc?id=abc').then((r) => r.json());
  let { items } = await poll(last);
  assert.deepEqual(items.map(({ type, doc }) => ({ type, doc })), [{ type: 'read', doc: 'abc' }]);
  await fetch(`${base}/api/local/result?id=${items[0].id}&title=T&rev=1-2`, { method: 'POST', body: '# Größe\n' });
  assert.deepEqual(await reading, { ok: true, shown: true, title: 'T', rev: '1-2', body: '# Größe\n' });
  const editing = post('/api/edit?id=abc&rev=1-2', '# Neu').then((r) => r.json());
  ({ items } = await poll(items[0].id));
  assert.deepEqual(items, [{ type: 'edit', doc: 'abc', rev: '1-2', text: '# Neu', id: items[0].id }]);
  await result(items[0].id, { error: 'changed' });
  assert.equal((await editing).error, 'changed');
});

test('the preview script is served', async () => {
  const r = await fetch(base + '/preview.js?1');
  assert.match(r.headers.get('content-type'), /javascript/);
  assert.match(await r.text(), /createPreview/);
});

test('links: only http and https', async () => {
  assert.equal((await post('/api/url', 'file:///etc/passwd')).status, 400);
});

test('the web form offers every color scheme by name', async () => {
  const page = await (await fetch(base + '/')).text();
  for (const id of Object.keys(require('../src/schemes.json'))) {
    assert.match(page, new RegExp(`"scheme\\.${id}":"[^"]+"`));
    assert.ok(page.includes(`[data-scheme="${id}"][data-theme="dark"]`), id);
  }
});

test('foreign web pages cannot send anything without a PIN', async () => {
  const own = base.replace('http://', '');
  const status = (headers) => rawPost('/api/setting', 'theme=bunt', headers); // 400 = let through, but invalid
  assert.equal(await status({ Host: own, Origin: base }), 400);
  assert.equal(await status({ Host: own, Origin: 'https://evil.example' }), 403);
  assert.equal(await status({ Host: own, Origin: 'null' }), 403);
  assert.equal(await status({ Host: 'evil.example:8765', Origin: 'http://evil.example:8765' }), 403);
  assert.equal(await status({ Host: own, 'User-Agent': 'Mozilla/5.0' }), 403);
  assert.equal(await status({ Host: own, 'User-Agent': 'curl/8' }), 400);
});

test('empty and oversized documents are rejected', async () => {
  assert.equal((await post('/api/doc', '  ')).status, 400);
  assert.equal((await post('/api/doc', 'x'.repeat(5 * 1024 * 1024 + 1))).status, 413);
});

test('the internal API rejects foreign web pages and host names', async () => {
  assert.equal(await raw('/api/local/info', { Origin: 'https://evil.example' }), 403);
  assert.equal(await raw('/api/local/info', { Host: 'evil.example' }), 403);
  assert.equal(await raw('/api/local/info', { Origin: 'file://' }), 200);
});

test('reachability: a refused connection counts as an answer', async () => {
  const { tries } = await (await fetch(base + '/api/local/ping?ip=127.0.0.1')).json();
  assert.equal(tries.length, 5);
  assert.ok(tries.every((ms) => ms !== null && ms < 500), String(tries));
  assert.equal((await fetch(base + '/api/local/ping?ip=example.com')).status, 400);
});

test('reachability: tries without an answer are lost', async (t) => {
  const { connect } = net;
  let sockets = 0;
  t.after(() => { net.connect = connect; });
  net.connect = (options) => {
    if (options.host !== '192.0.2.1') return connect(options);
    const s = new EventEmitter();
    s.destroy = () => {};
    // three ports per try; only the second and fourth try get an answer
    if ([4, 10].includes(sockets++)) setTimeout(() => s.emit('connect'), 5);
    return s;
  };
  const { tries } = await (await fetch(base + '/api/local/ping?ip=192.0.2.1')).json();
  assert.deepEqual(tries.map((ms) => ms !== null), [false, true, false, true, false]);
});

test('PIN enabled: a wrong one is rejected and locked out after five attempts', async () => {
  await fetch(base + '/api/local/config?pin=1&scheme=gruvbox&theme=light&columns=2&adding=1');
  assert.deepEqual(await (await fetch(base + '/api/state')).json(), { version: info.version, build: info.build, pinRequired: true, scheme: 'gruvbox', theme: 'light', guide: false, columns: 2, adding: true });
  assert.equal((await post('/api/setting', 'theme=bunt')).status, 401);
  assert.equal((await fetch(base + '/api/docs')).status, 401);
  assert.equal((await post('/api/setting', 'theme=bunt', { 'X-Pin': info.pin })).status, 400);
  for (let i = 0; i < 5; i++) assert.equal((await post('/api/doc', 'x', { 'X-Pin': '0000' })).status, 401);
  assert.equal((await post('/api/doc', 'x', { 'X-Pin': info.pin })).status, 429);
});
