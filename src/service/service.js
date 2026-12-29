/*
 * Hintergrunddienst auf dem TV: ein kleiner HTTP-Server.
 *  - /            Webseite für Handy/PC (Text einfügen, Datei senden, Link senden)
 *  - /api/*       Annahme von Dokumenten, geschützt durch die PIN auf dem TV
 *  - /api/local/* nur für die App selbst (Loopback)
 *
 * Bewusst in ES5 geschrieben: ältere TVs bringen eine sehr alte Node-Version mit.
 */
'use strict';

var http = require('http');
var https = require('https');
var os = require('os');
var urlLib = require('url');
var uploadPage = require('./upload.html');

var APP = 'md-viewer';
var VERSION = __VERSION__;
var PORTS = [8765, 8766, 8767, 8768, 8769];
var MAX_BYTES = 5 * 1024 * 1024;
var MAX_QUEUE = 20;
var POLL_MS = 25000;
var IDLE_MS = 90000;
var MAX_WRONG_PINS = 5;
var LOCK_MS = 60000;

var server = null;
var starting = false;
var port = 0;
var pin = '';
var queue = [];
var nextId = 1;
var waiting = [];
var lastLocal = 0;
var idleTimer = null;
var wrongPins = {};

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
    // Zu große Uploads weiter abfließen lassen, damit die Fehlermeldung ankommt.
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

/* Nur die App auf dem TV selbst. Webseiten im TV-Browser laufen ebenfalls lokal,
   deshalb werden fremde Web-Origins und umgebogene Hostnamen abgewiesen. */
function isLocalApp(req) {
  var ip = clientIp(req);
  if (ip !== '127.0.0.1' && ip !== '::1') return false;
  if (!isLoopbackHost(req.headers.host)) return false;
  var m = /^https?:\/\/(.*)$/.exec(req.headers.origin || '');
  return !m || isLoopbackHost(m[1]);
}

/* 0 = richtig, sonst HTTP-Status */
function checkPin(req) {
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

function push(item) {
  item.id = nextId++;
  queue.push(item);
  if (queue.length > MAX_QUEUE) queue.shift();
  var visible = waiting.length > 0 || Date.now() - lastLocal < 3000;
  flushWaiting();
  return visible;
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
  } catch (e) { /* auf manchen Modellen gesperrt; die App fragt dann das TV-API */ }
  return out;
}

function fetchRemote(target, redirects, done) {
  var parsed = urlLib.parse(target);
  if (!/^https?:$/.test(parsed.protocol || '')) return done(new Error('Nur http und https'));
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
      if (redirects <= 0) return finish(new Error('Zu viele Weiterleitungen'));
      finished = true;
      return fetchRemote(urlLib.resolve(target, res.headers.location), redirects - 1, done);
    }
    if (res.statusCode !== 200) { res.resume(); return finish(new Error('HTTP ' + res.statusCode)); }
    readBody(res, function (err, text) {
      finish(err && err.message === 'too large' ? new Error('Datei ist größer als 5 MB') : err, text);
    });
  });
  req.setTimeout(15000, function () { finish(new Error('Zeitüberschreitung')); req.abort(); });
  req.on('error', finish);
}

function handleLocal(req, res, path, query) {
  var headers = { 'Access-Control-Allow-Origin': req.headers.origin || '*' };
  if (!isLocalApp(req)) return send(res, 403, { error: 'forbidden' });
  lastLocal = Date.now();

  if (path === '/api/local/info') {
    return send(res, 200, { app: APP, version: VERSION, port: port, pin: pin, ips: localIps() }, headers);
  }
  if (path === '/api/local/poll') {
    var since = Number(query.since) || 0;
    // Bis hier hat die App alles verarbeitet; nach einem Neustart nicht noch einmal ausliefern.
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
  if (path === '/api/local/fetch') {
    return fetchRemote(String(query.url || ''), 5, function (err, text) {
      if (err) return send(res, 502, { error: err.message }, headers);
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
  if (req.method === 'GET' && path === '/') {
    return send(res, 200, uploadPage, {
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'"
    });
  }
  if (req.method !== 'POST' || (path !== '/api/doc' && path !== '/api/url')) {
    return send(res, 404, { error: 'Nicht gefunden' });
  }

  var denied = checkPin(req);
  return readBody(req, function (err, text) {
    if (denied === 429) return send(res, 429, { error: 'Zu viele falsche PINs. Bitte eine Minute warten.' });
    if (denied) return send(res, 401, { error: 'Die PIN stimmt nicht. Sie steht auf dem TV.' });
    if (err && err.message === 'too large') return send(res, 413, { error: 'Das Dokument ist größer als 5 MB.' });
    if (err) return undefined;
    if (!text.trim()) return send(res, 400, { error: 'Es wurde kein Inhalt gesendet.' });
    if (path === '/api/url') {
      var link = text.trim();
      if (!/^https?:\/\/\S+$/i.test(link)) return send(res, 400, { error: 'Bitte eine Adresse mit http:// oder https:// senden.' });
      return send(res, 200, { ok: true, visible: push({ type: 'url', url: link }) });
    }
    var name = String(parsed.query.name || '').slice(0, 120);
    return send(res, 200, { ok: true, visible: push({ type: 'doc', name: name, text: text }) });
  });
}

function listen(index) {
  var s = http.createServer(function (req, res) {
    try { handle(req, res); } catch (e) {
      try { send(res, 500, { error: 'Interner Fehler' }); } catch (e2) { res.end(); }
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
  wrongPins = {};
  listen(0);
  // Ist die App zu, soll auch kein Server im Heimnetz weiterlaufen.
  idleTimer = setInterval(function () {
    if (server && !waiting.length && Date.now() - lastLocal > IDLE_MS) quit();
  }, 10000);
}

function stop() {
  clearInterval(idleTimer);
  flushWaiting();
  if (server) server.close();
  server = null;
  starting = false;
}

function quit() {
  stop();
  try { tizen.application.getCurrentApplication().exit(); } catch (e) { /* außerhalb des TVs */ }
}

module.exports.onStart = start;
module.exports.onRequest = start;
module.exports.onStop = stop;
