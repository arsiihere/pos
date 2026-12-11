/// <reference types="node" />
import http from 'node:http';
import net from 'node:net';
import { BLANK_PORTS, DEVICES, KIT, lanIp, PORTS, setupState } from './env';
import { buildInfo, handleKit, KIT_LINE } from './kit';

// QA-only device forwarder. Each device gets its own port, so each is its own browser origin with its own IndexedDB
// (its own paired device) in ONE Chrome profile. Every request goes to the hub with Host rewritten to localhost:3300
// (allowed by the hub's host guard). `/qa/device` on a port writes that device's pre-paired token into the page's
// `pos-device` store (the keys the hub's /pair page writes) and opens the app. Control page: http://<LAN_IP>:3399/
// (offline / online switch per device, without DevTools).
// Blank kit (`qa.sh blank`): no pre-paired devices: ports 3301–3311 forward the same way, `/qa/device` only says to
// pair at /pair on that port, and the control page lists "Device port 33xx" with its suggested use.

const BLANK = KIT === 'blank';
const st = BLANK ? { lan_ip: lanIp(), devices: {} as Record<string, never> } : setupState();
/** one entry per forwarded port: the desk / dine-in devices, or the blank kit's bare ports */
const ENTRIES: Array<{ port: number; key: string; name: string; use?: string }> = BLANK
  ? BLANK_PORTS.map((b) => ({ port: b.port, key: '', name: `Device port ${b.port}`, use: b.use }))
  : DEVICES.map((d) => ({ port: d.port, key: d.key, name: d.name }));
// Codespace (owner 2026-12-07): a forwarded port is its own https host `<codespace>-<port>.app.github.dev`; the
// control page's links keep that form. Anything else stays http://<host>:<port>.
const FWD = /^(.+)-(\d+)\.(app\.github\.dev|preview\.app\.github\.dev)$/;
const origin = (host: string, port: number): string => {
  const m = FWD.exec(host);
  return m !== null ? `https://${m[1]}-${port}.${m[3]}` : `http://${host}:${port}`;
};
// Codespace kit fix: the client opens `ws://<host>/ws` (the hub is plain HTTP on the LAN), which an https page may not
// open (mixed content). Every HTML page the forwarder passes on gets this script first: on an https page only, it turns
// a ws:// URL to this same host into wss:// (the Codespace proxy ends TLS and forwards the upgrade here as plain ws).
// On http (the laptop LAN) it changes nothing.
const WS_SHIM = `(function () {
  if (location.protocol !== 'https:') return;
  var W = window.WebSocket;
  function Q(url, protocols) {
    var u = String(url);
    if (u.indexOf('ws://' + location.host + '/') === 0) u = 'wss://' + u.slice(5);
    return protocols === undefined ? new W(u) : new W(u, protocols);
  }
  Q.prototype = W.prototype;
  Q.CONNECTING = 0; Q.OPEN = 1; Q.CLOSING = 2; Q.CLOSED = 3;
  window.WebSocket = Q;
})();
`;
const SHIM_TAG = '<script src="/qa/ws-https.js"></script>';
const TARGET = `localhost:${PORTS.hub}`;
const offline = new Set<number>();
const sockets = new Map<number, Set<net.Socket>>(ENTRIES.map((d) => [d.port, new Set()]));

const blankPage = (port: number): string => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>QA: device port ${port}</title><body style="font:18px system-ui;padding:24px">
<p><b>Blank kit: no pre-paired device. Open /pair on this port.</b></p><p><a href="/pair">/pair on :${port}</a></p>`;

function installPage(key: string): string {
  const d = DEVICES.find((x) => x.key === key)!;
  const p = st.devices[key]!;
  const keys = JSON.stringify({ token: p.token, device_id: p.device_id, device_type: p.device_type });
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>QA: ${d.name}</title><body style="font:18px system-ui;padding:24px">
<p>Installing <b>${d.name}</b> (QA demo device)…</p><script>
const keys = ${keys};
const open = indexedDB.open('pos-device', 1);
open.onupgradeneeded = () => { if (!open.result.objectStoreNames.contains('device')) open.result.createObjectStore('device'); };
open.onsuccess = () => {
  const tx = open.result.transaction('device', 'readwrite');
  for (const [k, v] of Object.entries(keys)) tx.objectStore('device').put(v, k);
  tx.oncomplete = () => { open.result.close(); location.replace(${JSON.stringify(d.path)}); };
};
open.onerror = () => { document.body.textContent = 'could not open IndexedDB: ' + open.error; };
</script>`;
}

for (const d of ENTRIES) {
  const port = d.port;
  const server = http.createServer((req, res) => {
    if (offline.has(port)) return void req.socket.destroy();
    if ((req.url ?? '').startsWith('/qa/ws-https.js')) {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
      return void res.end(WS_SHIM);
    }
    if ((req.url ?? '').startsWith('/qa/device')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return void res.end(BLANK ? blankPage(port) : installPage(d.key));
    }
    const headers = { ...req.headers, host: TARGET };
    if (headers.origin !== undefined) headers.origin = `http://${TARGET}`;
    delete headers['accept-encoding']; // plain bodies, so an HTML page can take the ws shim tag
    const up = http.request({ host: '127.0.0.1', port: PORTS.hub, method: req.method, path: req.url, headers }, (r) => {
      const html = r.statusCode === 200 && req.method === 'GET' && /^text\/html/i.test(String(r.headers['content-type'] ?? ''));
      if (!html) {
        res.writeHead(r.statusCode ?? 502, r.headers);
        return void r.pipe(res);
      }
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => {
        const page = Buffer.concat(chunks).toString('utf8');
        const m = /<head[^>]*>/i.exec(page);
        const out = Buffer.from(m === null ? page : page.slice(0, m.index + m[0].length) + SHIM_TAG + page.slice(m.index + m[0].length), 'utf8');
        const h = { ...r.headers, 'content-length': String(out.length) };
        delete h.etag;
        delete h['transfer-encoding'];
        res.writeHead(200, h);
        res.end(out);
      });
    });
    up.on('error', () => {
      res.writeHead(502);
      res.end('hub unreachable');
    });
    req.pipe(up);
  });
  server.on('connection', (s) => {
    sockets.get(port)!.add(s);
    s.on('close', () => sockets.get(port)!.delete(s));
  });
  server.on('upgrade', (req, socket, head) => {
    if (offline.has(port)) return void socket.destroy();
    const up = net.connect(PORTS.hub, '127.0.0.1', () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i]!;
        const lk = k.toLowerCase();
        lines.push(`${k}: ${lk === 'host' ? TARGET : lk === 'origin' ? `http://${TARGET}` : req.rawHeaders[i + 1]}`);
      }
      up.write(lines.join('\r\n') + '\r\n\r\n');
      if (head.length > 0) up.write(head);
      up.pipe(socket);
      socket.pipe(up);
    });
    up.on('error', () => socket.destroy());
    socket.on('error', () => up.destroy());
    socket.on('close', () => up.destroy());
  });
  server.listen(port, '0.0.0.0', () => console.log(`${d.name}: ${origin(st.lan_ip, port)}${BLANK ? `/pair (suggested: ${d.use})` : '/qa/device'}`));
}

http
  .createServer((req, res) => {
    // QA19: the Kit tab (/kit: fixed kit buttons, slips, questions; localhost:3399 only)
    if (handleKit(req, res)) return;
    const m = /^\/(offline|online)\/(\d+)$/.exec(req.url ?? '');
    if (m !== null && sockets.has(Number(m[2]))) {
      const port = Number(m[2]);
      if (m[1] === 'offline') {
        offline.add(port);
        for (const s of sockets.get(port)!) s.destroy();
      } else offline.delete(port);
      res.writeHead(302, { location: '/' });
      return void res.end();
    }
    // the links use the host this page was opened on (localhost stays localhost, the LAN address stays the LAN address)
    const host = /^[A-Za-z0-9.-]+/.exec(req.headers.host ?? '')?.[0] ?? st.lan_ip;
    const rows = ENTRIES.map((d) => {
      const o = origin(host, d.port);
      const off = offline.has(d.port);
      const link = BLANK ? `${o}/pair` : `${o}/qa/device`;
      return `<tr><td>${d.name}</td>${BLANK ? `<td>${d.use}</td>` : ''}<td><a href="${link}">${link}</a></td><td>${off ? '<b style="color:#b00">OFFLINE</b>' : 'online'}</td><td><a href="/${off ? 'online' : 'offline'}/${d.port}">${off ? 'bring online' : 'cut network'}</a></td></tr>`;
    }).join('');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><meta charset="utf-8"><title>QA devices</title><body style="font:16px system-ui;padding:24px"><h2>QA devices (demo) · <a href="/kit">Kit tab</a></h2><p style="font-size:14px">${KIT_LINE}</p><p style="font-size:14px"><b>Build:</b> ${buildInfo().replace(/[&<>]/g, '')}</p><table cellpadding="6">${rows}</table>
<p>Customer display: open <code>${origin(host, ENTRIES[0]!.port)}/staff/#/customer-display</code> in a second window of the Counter 1 origin.</p>`);
  })
  // QA19: the Control page (and its Kit tab) on 127.0.0.1 only: open it on this laptop as http://localhost:3399/
  .listen(PORTS.control, '127.0.0.1', () => console.log(`control: http://localhost:${PORTS.control}/ (Kit tab: /kit)`));
