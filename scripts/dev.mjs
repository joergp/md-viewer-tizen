// Runs service and app without a TV: open http://localhost:8000 in a desktop browser.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const app = path.resolve(import.meta.dirname, '../build/app');
createRequire(import.meta.url)(path.join(app, 'service/service.js')).onStart();
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
http.createServer((req, res) => {
  const name = req.url === '/' ? 'index.html' : path.basename(req.url.split('?')[0]);
  const file = path.join(app, name);
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  return fs.createReadStream(file).pipe(res);
}).listen(8000, '127.0.0.1', () => console.log('http://localhost:8000'));
