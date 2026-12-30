/* global URL, process */
// 07 v0.9.7 §21 layout audit: serves the BUILT owner app (dist/owner at /owner/) and hub owner page
// (dist/admin-owner at /admin/owner/) and the Food cost page. No API here: the audit answers every read from fixtures (page.route).
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../dist/', import.meta.url));
const MOUNTS = [
  ['/admin/owner/', join(DIST, 'admin-owner')],
  ['/admin/food-cost/', join(DIST, 'admin-food-cost')],
  ['/owner/', join(DIST, 'owner')],
];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };

createServer((req, res) => {
  const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const mount = MOUNTS.find(([base]) => path.startsWith(base));
  if (mount === undefined) {
    res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":{"code":"ROUTE_NOT_FOUND","message":"audit","details":{}}}');
    return;
  }
  const [base, dir] = mount;
  let file = normalize(join(dir, path.slice(base.length)));
  if (!file.startsWith(dir) || !existsSync(file) || statSync(file).isDirectory()) file = join(dir, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
}).listen(Number(process.env['PORT'] ?? 4790), '127.0.0.1');
