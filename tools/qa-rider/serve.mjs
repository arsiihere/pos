// The rider kit's front: the board (7800) and one address for each device, all on 127.0.0.1. A device's address passes everything on to
// the hub, so the page there has the hub's own origin. It adds three things and changes no product code: /qa/device (this address becomes
// that paired device), the rider's screens at /rider/ (they are inside his app, so they open without a signal too), and "no signal" /
// "the answer is lost".
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import console from 'node:console';
import process from 'node:process';
import { extname, join, normalize } from 'node:path';
import { URL, URLSearchParams } from 'node:url';
import { board, count, load, save } from './board.mjs';
import { printer } from './paper.mjs';
import { BOARD, DEVICES, EMULATOR_PORT, HERE_KIT, HUB, HUB_PORT, kitState, REPO, RIDERS } from './lib.mjs';

const DIST = join(REPO, 'apps/client/dist/rider-browser');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const doors = [
  ...DEVICES.map((d) => ({ ...d, rider: null })),
  ...RIDERS.map((r) => ({ port: r.port, key: `phone:${r.name}`, name: r.name, rider: r.name })),
  { port: EMULATOR_PORT, key: null, name: 'emulator', rider: null },
].map((d) => ({ ...d, from: d.key === 'console' ? '127.0.0.1' : `127.0.0.${d.port - 3300 + 10}`, wifi: true, lose: false, token: null, sockets: new Set() }));
const door = (name) => doors.find((d) => [d.key, d.rider, d.name].some((x) => x !== null && String(x).toLowerCase() === String(name).toLowerCase()));

const html = (res, code, body) => res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(body);
const json = (x) => JSON.stringify(x).replace(/</g, '\\u003c');

/** This browser, at this address, is now that device. Whatever it was before is gone, as after "clear site data". */
function becomeDevice(d) {
  const { devices, tenant_id, branch_id } = kitState();
  // the hub PC's page pairs itself (05a HA-6)
  const me = d.key === null ? undefined : d.key === 'console' ? null : devices[d.key];
  if (me === undefined) return '<p>This address has no device of its own.</p>';
  const rider = d.rider !== null && { paired: true, disk: { permissions: { notifications: true, battery: true, exact_alarms: true, location: true }, tracking_on: false, told: false, rules: [], language: 'en', hub: `http://127.0.0.1:${HUB_PORT}`, pairing: { device_id: me.device_id, device_token: me.token, tenant_id, branch_id }, pending: null, pair_error: null, people: [], session: null, trips: [], queue: [], photos: [], notices: [], last_notice: 0, offset: 0 } };
  return `<!doctype html><title>${d.name ?? 'Hub PC'}</title><p>One moment …</p><script>
const me=${json(me)}, rider=${json(rider)}, to=${json(d.rider !== null ? '/rider/' : d.key === 'console' ? '/admin' : '/staff/')};
sessionStorage.clear(); localStorage.clear();
if (rider) { sessionStorage.setItem('rider-stand-in', JSON.stringify(rider.disk)); location.replace(to); }
else {
  const wipe = async () => { for (const x of (indexedDB.databases ? await indexedDB.databases() : [])) await new Promise((r) => { const q = indexedDB.deleteDatabase(x.name); q.onsuccess = q.onerror = q.onblocked = r; }); };
  wipe().then(() => { const q = indexedDB.open('pos-device', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('device');
    q.onsuccess = () => { const t = q.result.transaction('device', 'readwrite'), s = t.objectStore('device'); if (me) { s.put(me.token, 'token'); s.put(me.device_id, 'device_id'); s.put(me.device_type, 'device_type'); } t.oncomplete = () => { q.result.close(); location.replace(to); }; }; });
}</script>`;
}

function riderFile(path, res) {
  const file = normalize(join(DIST, path === '' ? 'index.html' : path));
  if (!file.startsWith(DIST) || !existsSync(file) || extname(file) === '') return res.writeHead(404).end();
  return res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(readFileSync(file));
}

function headersFor(d, req) {
  const h = { ...req.headers, host: `127.0.0.1:${HUB_PORT}` };
  if (h.origin !== undefined) h.origin = HUB;
  if (h.referer !== undefined) delete h.referer;
  if (d.rider !== null && h.authorization !== undefined) d.token = h.authorization;
  return h;
}

function pass(d, req, res) {
  const lose = d.lose && req.method === 'POST' && req.url.startsWith('/commands/');
  if (lose) d.lose = false;
  const up = http.request({ host: '127.0.0.1', port: HUB_PORT, localAddress: d.from, method: req.method, path: req.url, headers: headersFor(d, req) }, (r) => {
    if (lose) {
      r.resume();
      r.on('end', () => req.socket.destroy()); // the hub has done it; nobody hears the answer
      return;
    }
    const h = { ...r.headers };
    // the size page shows a device in a frame; the hub forbids every frame. Only that one word changes, and only here
    if (typeof h['content-security-policy'] === 'string') h['content-security-policy'] = h['content-security-policy'].replace("frame-ancestors 'none'", 'frame-ancestors http://localhost:*');
    delete h['x-frame-options'];
    res.writeHead(r.statusCode, h);
    r.pipe(res);
  });
  up.on('error', () => (res.headersSent ? res.destroy() : req.socket.destroy())); // the hub is off: no answer at all
  req.pipe(up);
}

for (const d of doors) {
  const server = http.createServer((req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/qa/device') return html(res, 200, becomeDevice(d));
    if (path === '/' && d.rider !== null) return res.writeHead(302, { location: '/rider/' }).end();
    if (path === '/rider') return res.writeHead(302, { location: '/rider/' }).end();
    if (path.startsWith('/rider/') && d.rider !== null) return riderFile(path.slice('/rider/'.length), res);
    // on this machine every page would call itself the hub's own screen; only the console's address may
    if (path === '/pair/console' && d.key !== 'console') return res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":{"code":"ROUTE_NOT_FOUND","details":{}}}');
    if (!d.wifi) return req.socket.destroy();
    return pass(d, req, res);
  });
  server.on('upgrade', (req, socket, head) => {
    if (!d.wifi) return socket.destroy();
    const up = http.request({ host: '127.0.0.1', port: HUB_PORT, localAddress: d.from, path: req.url, headers: headersFor(d, req) });
    up.on('upgrade', (r, other, first) => {
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${r.rawHeaders.reduce((a, x, i) => a + x + (i % 2 ? '\r\n' : ': '), '')}\r\n`);
      if (first.length > 0) socket.write(first);
      if (head.length > 0) other.write(head);
      d.sockets.add(socket);
      const end = () => { d.sockets.delete(socket); socket.destroy(); other.destroy(); };
      for (const s of [socket, other]) s.on('close', end).on('error', end);
      socket.pipe(other).pipe(socket);
    });
    up.on('response', (r) => { socket.end(`HTTP/1.1 ${r.statusCode} ${r.statusMessage}\r\n\r\n`); });
    up.on('error', () => socket.destroy());
    up.end();
  });
  server.keepAliveTimeout = 72_000; // as the hub's own (Fastify): at Node's 5 s every second call of the app met a closed line, "No restaurant Wi-Fi" (QA R-50)
  server.listen(d.port, '127.0.0.1');
}

printer();

// ---------------------------------------------------------------- the board
/** What the Actions page and the terminal may ask of this process. */
function ask(what, name, value) {
  const d = door(name);
  if (what === 'wifi') {
    if (d === undefined || d.rider === null) throw new Error('which rider?');
    d.wifi = value !== 'off';
    return `${d.rider}: ${d.wifi ? 'has a signal' : 'NO signal'}`;
  }
  if (what === 'lose') {
    if (d === undefined) throw new Error('which device?');
    d.lose = true;
    return `${d.name}: the answer of the next command will be lost`;
  }
  throw new Error('wifi or lose');
}
const running = { text: '' };
const KIT = ['order', 'evening', 'move', 'ledger', 'hub-stop', 'hub-start'];
function runKit(line) {
  const args = line.trim().split(/\s+/);
  if (!KIT.includes(args[0]) || args.some((a) => !/^[\w.-]+$/.test(a))) throw new Error(`one of: ${KIT.join(', ')}`);
  return new Promise((resolve) => {
    let out = '';
    const c = spawn(join(HERE_KIT, 'kit.sh'), args, { env: process.env });
    for (const s of [c.stdout, c.stderr]) s.on('data', (x) => (out += x));
    c.on('close', () => resolve(out));
  });
}

const ownPage = (req) => ['localhost', '127.0.0.1'].some((h) => req.headers.host === `${h}:${BOARD}` && (req.headers.origin === undefined || req.headers.origin === `http://${h}:${BOARD}`));
http
  .createServer((req, res) => {
    // another page in the same Chrome must not press buttons here
    if (!ownPage(req)) return res.writeHead(403).end();
    const url = new URL(req.url, `http://localhost:${BOARD}`);
    if (url.pathname === '/ok') return res.writeHead(200).end('ok');
    if (req.method === 'GET') return html(res, 200, board(url, { doors, running: running.text }));
    let body = '';
    req.on('data', (x) => { body += x; if (body.length > 200_000) req.destroy(); });
    req.on('end', async () => {
      const f = Object.fromEntries(new URLSearchParams(body));
      try {
        let said;
        if (url.pathname === '/ask') said = running.text = ask(f.what, f.name, f.value);
        else if (url.pathname === '/run') said = running.text = `$ kit.sh ${f.line}\n${await runKit(f.line)}`;
        else said = save(load(), url.pathname.slice(1), f);
        if (req.headers.accept === 'text/plain') return res.writeHead(200).end(`${said}\n`);
        return res.writeHead(303, { location: f.back ?? '/' }).end();
      } catch (e) {
        return res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end(`${e.message}\n`);
      }
    });
  })
  .listen(BOARD, '127.0.0.1', () => console.log(`board on ${BOARD}; ${count()}`));
