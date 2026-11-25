// Local web server: serves the built app (dist/) and the /api/ai endpoint.
// Usage: npm run build && npm run serve   ->  http://localhost:4173  (add --lan to listen on your network)
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleAI } from './ai.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const port = Number(process.env.PORT || 4173);
const host = process.argv.includes('--lan') ? '0.0.0.0' : '127.0.0.1';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.woff': 'font/woff', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/ai' && req.method === 'POST') {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 20_000_000) req.destroy(); });
    req.on('end', async () => {
      try { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(await handleAI(JSON.parse(raw || '{}')))); }
      catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: String(e.message || e) })); }
    });
    return;
  }
  let file = path.normalize(path.join(root, decodeURIComponent(url.pathname)));
  if (!file.startsWith(root)) { res.statusCode = 403; return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
}).listen(port, host, () => {
  console.log(`\nBoard90 is running.\n  On this computer:  http://localhost:${port}`);
  if (host === '0.0.0.0') {
    const lan = Object.values(os.networkInterfaces()).flat()
      .filter((n) => n && n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.'));
    for (const n of lan) console.log(`  On your Wi-Fi:     http://${n.address}:${port}`);
    console.log('\nOpen the Wi-Fi address on any phone, tablet or laptop on the same network.');
    console.log('If Windows Firewall asks, allow Node.js on Private networks. Keep this window open.\n');
  }
});
