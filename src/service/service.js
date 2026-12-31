/*
 * Background service on the TV: a small HTTP server.
 *  - /            web page for phone/PC (paste text, send a file, send a link)
 *  - /api/*       accepts documents and lets the page edit stored ones, optionally with a PIN
 *  - /api/local/* only for the app itself (loopback)
 *
 * Deliberately written in ES5: older TVs ship a very old Node version.
 */
'use strict';

var http = require('http');
var net = require('net');
var https = require('https');
var os = require('os');
var urlLib = require('url');
var languages = require('../i18n/languages.js');
var SCHEMES = Object.keys(require('../schemes.json'));
var uploadTemplate = require('./upload.html');
var mergeTicks = require('./merge.js');

var APP = 'md-viewer';
var VERSION = __VERSION__;
var BUILD = __BUILD__;
var PREVIEW = __PREVIEW__;
var PORTS = [8765, 8766, 8767, 8768, 8769];
var MAX_BYTES = 5 * 1024 * 1024;
var MAX_QUEUE = 20;
var POLL_MS = 25000;
var CONFIRM_MS = 20000;
var IDLE_MS = 90000;
var MAX_WRONG_PINS = 5;
var LOCK_MS = 60000;
var PING_PORTS = [80, 443, 53];
var PING_TRIES = 5;
var PING_MS = 800; // a lost packet is only repeated after a second

var server = null;
var starting = false;
var port = 0;
var pin = '';
var pinRequired = false;
var scheme = SCHEMES[0];
var theme = 'dark';
var guide = false;
var columns = 0;
var adding = false;
var pending = {};
var queue = [];
var nextId = 1;
var waiting = [];
var lastLocal = 0;
var idleTimer = null;
var wrongPins = {};

/* The upload page carries its texts in all languages and follows the browser's language. */
var uploadPage = (function () {
  var texts = {};
  Object.keys(languages).forEach(function (lang) {
    texts[lang] = {};
    Object.keys(languages[lang]).forEach(function (key) {
      if (/^(web|error|scheme)\./.test(key)) texts[lang][key] = languages[lang][key];
    });
  });
  var json = JSON.stringify(texts).replace(/</g, '\\u003c');
  return uploadTemplate.replace('__TEXTS__', function () { return json; })
    .replace('__SCHEMES__', function () { return JSON.stringify(SCHEMES); })
    .replace('/* __SCHEME_CSS__ */', function () { return __SCHEME_CSS__; })
    .replace('__MERGE__', function () { return mergeTicks.toString(); });
})();

function send(res, status, body, headers) {
  var isText = typeof body === 'string';
  var data = Buffer.from(isText ? body : JSON.stringify(body), 'utf8');
  var all = {
    'Content-Type': isText ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  };
  Object.keys(headers || {}).forEach(function (k) { all[k] = headers[k]; });
  res.writeHead(status, all);
  res.end(data);
}

function readBody(req, done) {
  var chunks = [];
  var size = 0;
  var finished = false;
  function finish(err, text) {
    if (finished) return;
    finished = true;
    done(err, text);
  }
  req.on('data', function (chunk) {
    size += chunk.length;
    // Keep draining uploads that are too large so the error message gets through.
    if (size > MAX_BYTES) { chunks = []; return; }
    chunks.push(chunk);
  });
  req.on('end', function () {
    if (size > MAX_BYTES) return finish(new Error('too large'));
    finish(null, Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, ''));
  });
  req.on('error', finish);
  req.on('aborted', function () { finish(new Error('aborted')); });
}

function clientIp(req) {
  return String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

function isLoopbackHost(host) {
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host || '');
}

/* Only the app on the TV itself. Web pages in the TV browser also run locally,
   so foreign web origins and rebound host names are rejected. */
function isLocalApp(req) {
  var ip = clientIp(req);
  if (ip !== '127.0.0.1' && ip !== '::1') return false;
  if (!isLoopbackHost(req.headers.host)) return false;
  var m = /^https?:\/\/(.*)$/.exec(req.headers.origin || '');
  return !m || isLoopbackHost(m[1]);
}

/* Even without a PIN, no foreign web page that someone on the Wi-Fi has open may send anything.
   Browsers state their origin on POST; it must be our own page. Host names instead of an IP
   are rejected because a foreign name can be pointed at the TV (DNS rebinding). */
function isOwnPage(req) {
  var host = String(req.headers.host || '');
  if (!/^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(host) && !isLoopbackHost(host)) return false;
  if (req.headers.origin) return req.headers.origin === 'http://' + host;
  return req.method === 'GET' || !/Mozilla/i.test(req.headers['user-agent'] || '');
}

/* 0 = correct, otherwise an HTTP status */
function checkPin(req) {
  if (!pinRequired) return 0;
  var ip = clientIp(req);
  var entry = wrongPins[ip];
  var now = Date.now();
  if (entry && entry.until > now) return 429;
  var given = String(req.headers['x-pin'] || '');
  if (given === pin) { delete wrongPins[ip]; return 0; }
  if (!given) return 401;
  if (!entry || entry.until) entry = wrongPins[ip] = { count: 0, until: 0 };
  entry.count++;
  if (entry.count >= MAX_WRONG_PINS) entry.until = now + LOCK_MS;
  return 401;
}

function itemsSince(since) {
  return queue.filter(function (item) { return item.id > since; });
}

function flushWaiting() {
  var list = waiting;
  waiting = [];
  list.forEach(function (w) { w.finish(); });
}

/* Responds only once the app reports what it did with the delivery. */
function push(item, res, late) {
  item.id = nextId++;
  queue.push(item);
  if (queue.length > MAX_QUEUE) queue.shift();
  var timer = setTimeout(function () { settle(item.id, late || { ok: true, shown: false }); }, CONFIRM_MS);
  pending[item.id] = function (result) {
    clearTimeout(timer);
    send(res, 200, result);
  };
  flushWaiting();
}

function settle(id, result) {
  var done = pending[id];
  delete pending[id];
  if (done) done(result);
}

function localIps() {
  var out = [];
  try {
    var all = os.networkInterfaces();
    Object.keys(all).forEach(function (name) {
      all[name].forEach(function (a) {
        if ((a.family === 'IPv4' || a.family === 4) && !a.internal) out.push(a.address);
      });
    });
  } catch (e) { /* blocked on some models; the app then asks the TV API */ }
  return out;
}

function fetchRemote(target, redirects, done) {
  var parsed = urlLib.parse(target);
  if (!/^https?:$/.test(parsed.protocol || '')) return done(problem('address'));
  var finished = false;
  function finish(err, text) {
    if (finished) return;
    finished = true;
    done(err, text);
  }
  var lib = parsed.protocol === 'https:' ? https : http;
  var req = lib.get({
    hostname: parsed.hostname, port: parsed.port, path: parsed.path,
    headers: { 'User-Agent': APP, Accept: 'text/markdown, text/plain, */*' }
  }, function (res) {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      res.resume();
      if (redirects <= 0) return finish(problem('failed', 'too many redirects'));
      finished = true;
      return fetchRemote(urlLib.resolve(target, res.headers.location), redirects - 1, done);
    }
    if (res.statusCode !== 200) { res.resume(); return finish(problem('status', res.statusCode)); }
    readBody(res, function (err, text) {
      finish(err && err.message === 'too large' ? problem('tooLarge') : err, text);
    });
  });
  req.setTimeout(15000, function () { finish(problem('timeout')); req.abort(); });
  req.on('error', function (e) { finish(problem('failed', e.message)); });
}

/* Time until the device answers, or null. A refused connection is an answer too. */
function pingOnce(ip, done) {
  var started = Date.now();
  var sockets = [];
  var timer = setTimeout(function () { finish(null); }, PING_MS);
  function finish(ms) {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    sockets.forEach(function (s) { s.destroy(); });
    done(ms);
  }
  PING_PORTS.forEach(function (p) {
    var s = net.connect({ host: ip, port: p });
    s.on('connect', function () { finish(Date.now() - started); });
    s.on('error', function (e) { if (e.code === 'ECONNREFUSED') finish(Date.now() - started); });
    sockets.push(s);
  });
}

function pingAll(ip, done) {
  var tries = [];
  (function next() {
    pingOnce(ip, function (ms) {
      tries.push(ms);
      if (tries.length === PING_TRIES) return done(tries);
      setTimeout(next, 100);
    });
  })();
}

function problem(code, detail) {
  var e = new Error(code);
  e.detail = detail;
  return e;
}

function handleLocal(req, res, path, query) {
  var headers = { 'Access-Control-Allow-Origin': req.headers.origin || '*' };
  if (!isLocalApp(req)) return send(res, 403, { error: 'forbidden' });
  lastLocal = Date.now();

  if (path === '/api/local/info') {
    return send(res, 200, { app: APP, version: VERSION, build: BUILD, port: port, pin: pin, ips: localIps() }, headers);
  }
  if (path === '/api/local/poll') {
    var since = Number(query.since) || 0;
    // The app has processed everything up to here; do not deliver it again after a restart.
    queue = itemsSince(since);
    var entry = { finish: function () {
      clearTimeout(entry.timer);
      lastLocal = Date.now();
      send(res, 200, { items: itemsSince(since) }, headers);
    } };
    if (itemsSince(since).length) return entry.finish();
    entry.timer = setTimeout(function () {
      waiting = waiting.filter(function (w) { return w !== entry; });
      entry.finish();
    }, POLL_MS);
    waiting.push(entry);
    res.on('close', function () {
      clearTimeout(entry.timer);
      waiting = waiting.filter(function (w) { return w !== entry; });
    });
    return undefined;
  }
  if (path === '/api/local/result') {
    // Documents and lists come as the body because they are too long for the address.
    return readBody(req, function (err, body) {
      var result = query.error
        ? { ok: false, error: String(query.error), detail: String(query.detail || '') }
        : { ok: true, shown: true, title: String(query.title || '') };
      if (query.rev) { result.rev = String(query.rev); result.body = body; }
      if (err) result = { ok: false, error: err.message === 'too large' ? 'tooLarge' : 'failed', detail: err.message };
      settle(Number(query.id), result);
      send(res, 200, { ok: true }, headers);
    });
  }
  if (path === '/api/local/config') {
    pinRequired = query.pin === '1';
    scheme = SCHEMES.indexOf(query.scheme) < 0 ? SCHEMES[0] : query.scheme;
    theme = query.theme === 'light' ? 'light' : 'dark';
    guide = query.guide === '1';
    columns = Number(query.columns) || 0;
    adding = query.adding === '1';
    return send(res, 200, { ok: true }, headers);
  }
  if (path === '/api/local/ping') {
    if (!net.isIPv4(String(query.ip || ''))) return send(res, 400, { error: 'address' }, headers);
    return pingAll(query.ip, function (tries) { send(res, 200, { tries: tries }, headers); });
  }
  if (path === '/api/local/fetch') {
    return fetchRemote(String(query.url || ''), 5, function (err, text) {
      if (err) return send(res, 502, { error: err.message, detail: err.detail }, headers);
      send(res, 200, { text: text }, headers);
    });
  }
  if (path === '/api/local/shutdown') {
    send(res, 200, { ok: true }, headers);
    return setTimeout(quit, 100);
  }
  return send(res, 404, { error: 'not found' }, headers);
}

function handle(req, res) {
  var parsed = urlLib.parse(req.url, true);
  var path = parsed.pathname;

  if (path.indexOf('/api/local/') === 0) return handleLocal(req, res, path, parsed.query);
  if (!isOwnPage(req)) return send(res, 403, { error: 'origin' });
  if (req.method === 'GET' && path === '/api/state') {
    return send(res, 200, { version: VERSION, build: BUILD, pinRequired: pinRequired, scheme: scheme, theme: theme, guide: guide, columns: columns, adding: adding });
  }
  if (req.method === 'GET' && path === '/') {
    return send(res, 200, uploadPage, {
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src http: https: data:"
    });
  }
  if (req.method === 'GET' && path === '/preview.js') {
    // The page asks for it with the build in the address.
    return send(res, 200, PREVIEW, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'max-age=604800' });
  }
  var reading = req.method === 'GET' && (path === '/api/docs' || path === '/api/doc');
  if (!reading && (req.method !== 'POST' || !/^\/api\/(doc|url|setting|edit|delete)$/.test(path))) {
    return send(res, 404, { error: 'failed', detail: path });
  }

  // Next to the documents already open, instead of them, or only stored
  function placed(item) {
    if (/^(add|more|only|store)$/.test(parsed.query.place)) item.place = parsed.query.place;
    return item;
  }

  var denied = checkPin(req);
  return readBody(req, function (err, text) {
    if (denied === 429) return send(res, 429, { error: 'locked' });
    if (denied) return send(res, 401, { error: 'pin' });
    if (err && err.message === 'too large') return send(res, 413, { error: 'tooLarge' });
    if (err) return undefined;
    if (reading) {
      var wanted = path === '/api/docs' ? { type: 'list' } : { type: 'read', doc: String(parsed.query.id || '') };
      return push(wanted, res, { ok: false, error: 'noAnswer' });
    }
    if (!text.trim()) return send(res, 400, { error: 'empty' });
    if (path === '/api/setting') {
      var setting = text.split('=');
      var allowed = { scheme: SCHEMES, theme: ['dark', 'light'], guide: ['on', 'off'] };
      if (setting.length !== 2 || !allowed.hasOwnProperty(setting[0]) || allowed[setting[0]].indexOf(setting[1]) < 0) return send(res, 400, { error: 'failed', detail: text.slice(0, 40) });
      return push({ type: 'setting', name: setting[0], value: setting[1] }, res);
    }
    if (path === '/api/delete') return push({ type: 'delete', doc: text.trim() }, res);
    if (path === '/api/edit') {
      return push({ type: 'edit', doc: String(parsed.query.id || ''), rev: String(parsed.query.rev || ''), text: text }, res);
    }
    if (path === '/api/url') {
      var link = text.trim();
      if (!/^https?:\/\/\S+$/i.test(link)) return send(res, 400, { error: 'address' });
      return push(placed({ type: 'url', url: link }), res);
    }
    var name = String(parsed.query.name || '').slice(0, 120);
    return push(placed({ type: 'doc', name: name, text: text }), res);
  });
}

function listen(index) {
  var s = http.createServer(function (req, res) {
    try { handle(req, res); } catch (e) {
      try { send(res, 500, { error: 'failed', detail: e.message }); } catch (e2) { res.end(); }
    }
  });
  s.on('error', function () {
    if (server === s) return;
    if (index + 1 < PORTS.length) listen(index + 1);
    else starting = false;
  });
  s.listen(PORTS[index], '0.0.0.0', function () {
    server = s;
    port = PORTS[index];
    starting = false;
    lastLocal = Date.now();
  });
}

function start() {
  if (server || starting) return;
  starting = true;
  pin = String(1000 + require('crypto').randomBytes(4).readUInt32BE(0) % 9000);
  pinRequired = false; // the app enables it after connecting if needed
  wrongPins = {};
  listen(0);
  // Once the app is closed, no server should keep running on the home network.
  idleTimer = setInterval(function () {
    if (server && !waiting.length && Date.now() - lastLocal > IDLE_MS) quit();
  }, 10000);
}

function stop() {
  clearInterval(idleTimer);
  Object.keys(pending).forEach(function (id) { settle(id, { ok: true, shown: false }); });
  flushWaiting();
  if (server) server.close();
  server = null;
  starting = false;
}

function quit() {
  stop();
  try { tizen.application.getCurrentApplication().exit(); } catch (e) { /* not on a TV */ }
}

module.exports.onStart = start;
module.exports.onRequest = start;
module.exports.onStop = stop;
