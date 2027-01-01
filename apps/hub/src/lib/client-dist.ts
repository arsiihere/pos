/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { DomainError } from '@pos/domain';
import type { FastifyContextConfig, FastifyInstance, FastifyReply } from 'fastify';
import { appPath } from './app-path.js';

// §7.1, S39 b: the built admin-stock entry, found through appPath (10 §3.1a A3c; as M81 finds the UI kit).
export const CLIENT_DIST_DIR = appPath('client/dist/admin-stock/');
// 01d task 41: the built staff entry (/staff/), served the same way.
export const STAFF_DIST_DIR = appPath('client/dist/staff/');
// 00 v1.9.2 §8.2 (Q-42): the built 03b KDS entry (/kds/), served the same way.
export const KDS_DIST_DIR = appPath('client/dist/kds/');
// 00 v1.9.2 §8.2 (Q-43): the built 03b Kitchen screens and 03c Printers admin entries, served like admin-stock.
export const ADMIN_KITCHEN_SCREENS_DIST_DIR = appPath('client/dist/admin-kitchen-screens/');
export const ADMIN_PRINTERS_DIST_DIR = appPath('client/dist/admin-printers/');
// 05 row H-2 (00 v1.12): the built fiscal admin entry (/admin/fiscal/), served like the other admin pages.
export const ADMIN_FISCAL_DIST_DIR = appPath('client/dist/admin-fiscal/');
// 08 v1.4 Part C §8 item 4 (00 row H-1): the built Food cost admin entry (/admin/food-cost/), served the same way.
export const ADMIN_FOOD_COST_DIST_DIR = appPath('client/dist/admin-food-cost/');
// 07 §8: the Owner view page (entry admin-owner)
export const ADMIN_OWNER_DIST_DIR = appPath('client/dist/admin-owner/');
// S21: the same header on every file served from a build of the hub (the cloud's is this without `img-src`).
// ⚠️ 05 v1.0.44 DB-38 (owner 2026-11-29 DESK-BUILD fix 2, item 1): `img-src 'self' blob:` — exactly what the payment-QR
// route needs: 'self' is `GET /assets/payment-qr/:mode_id`'s own origin, and blob: only because the customer display
// and the desk fetch that route with the device token and show its bytes from a blob: URL they make from the response
// (CustomerDisplay `useQrImage`). Every other directive is byte-identical.
export const CSP = "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; img-src 'self' blob:";
// ⚠️ 12r v0.10 MP-4 (row W-1): /staff/ alone, for the map (MapLibre): images from data: URLs; workers from the hub itself.
export const STAFF_CSP = `${CSP} data:; worker-src 'self'`;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  // 12r v0.10 W-1: the map's street names, style and worker
  '.pbf': 'application/x-protobuf',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
};
const IMMUTABLE = 'public, max-age=31536000, immutable';

export interface ClientFile {
  type: string;
  cache: string;
  body: Buffer;
}

export interface ClientDistOptions {
  prefix: string; // '/admin/stock/'
  dir: string;
  routeConfig: FastifyContextConfig;
  // 01d task 41 (proposed AD, as /admin/approve embeds the ids, 00 M79): `<meta name content>` tags put into
  // index.html before </head> on each request. Ids and the hub clock only, never a secret.
  indexMeta?: () => Record<string, string> | null;
  // ⚠️ 00 HPA v1.15 §8.2 (SW-1; 02b v1.0.32 QO-2, owner ruling R3-1): the build's kiosk service worker file ('sw.js').
  // At load its placeholder `/*POS_PRECACHE*/ null` becomes `{"build":<index sha256>,"files":[…]}` — every servable
  // file but index.html and the worker — so a new build is a new worker (the browser installs it, the old cache goes).
  serviceWorker?: string;
  /** default CSP */
  csp?: string;
}

/** 12r v0.10 W-1: files that only the map needs (fonts, the lazy map chunk and its worker); served, never in the kiosk's precache list. */
const MAP_ONLY = /^(map-fonts\/|assets\/(MapCanvas|maplibre-gl-worker)-)/;

/** The placeholder a service worker file carries for its precache list (SW-1). */
export const PRECACHE_PLACEHOLDER = '/*POS_PRECACHE*/ null';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeAttr = (value: string): string => value.replace(/[&<>"]/g, (c) => ESCAPES[c] ?? c);

export function withMeta(body: Buffer, meta: Record<string, string> | null): Buffer {
  if (meta === null) return body;
  const tags = Object.entries(meta)
    .map(([name, content]) => `<meta name="${escapeAttr(name)}" content="${escapeAttr(content)}">`)
    .join('');
  const html = body.toString('utf8');
  const at = html.indexOf('</head>');
  return Buffer.from(at === -1 ? tags + html : html.slice(0, at) + tags + html.slice(at), 'utf8');
}

// Reads the file list and bodies once, at registration: a release that replaces the files on disk takes
// effect at the next restart. Only listed files with a mapped extension are servable, and none whose path has a part
// starting with a dot (`.vite/manifest.json`); `../` paths never are. A missing build is logged and its routes answer 404; the server still starts.
// The cloud has the same helper (§7.1: moved to a shared place only if the two copies drift, §12.4).
// 05b H-1 (M-13): it returns the sha256 (hex) of the index.html it loaded, or null when the build has none.
export function registerClientDist(app: FastifyInstance, o: ClientDistOptions): { indexSha256: string | null } {
  const files = loadClientFiles(app, o.dir);
  const index = files.get('index.html');
  const indexSha256 = index === undefined ? null : createHash('sha256').update(index.body).digest('hex');
  const worker = o.serviceWorker === undefined ? undefined : files.get(o.serviceWorker);
  if (worker !== undefined && o.serviceWorker !== undefined) {
    const list = [...files.keys()].filter((name) => name !== 'index.html' && name !== o.serviceWorker && !MAP_ONLY.test(name)).sort();
    const filled = worker.body.toString('utf8').replace(PRECACHE_PLACEHOLDER, JSON.stringify({ build: indexSha256, files: list }));
    files.set(o.serviceWorker, { ...worker, body: Buffer.from(filled, 'utf8') });
  }
  const send = (reply: FastifyReply, name: string): FastifyReply => {
    const file = files.get(name);
    if (file === undefined) throw new DomainError('ROUTE_NOT_FOUND');
    const body = name === 'index.html' && o.indexMeta !== undefined ? withMeta(file.body, o.indexMeta()) : file.body;
    return reply.header('content-security-policy', o.csp ?? CSP).header('cache-control', file.cache).type(file.type).send(body);
  };
  app.get(o.prefix, { config: o.routeConfig }, async (_request, reply) => send(reply, 'index.html'));
  app.get(`${o.prefix}*`, { config: o.routeConfig }, async (request, reply) =>
    send(reply, (request.params as { '*': string })['*']),
  );
  return { indexSha256 };
}

export function loadClientFiles(app: Pick<FastifyInstance, 'log'>, dir: string): Map<string, ClientFile> {
  const files = new Map<string, ClientFile>();
  let entries;
  try {
    entries = readdirSync(dir, { recursive: true, withFileTypes: true });
  } catch (error) {
    app.log.error({ dir, err: error }, 'client build output missing; its pages answer 404');
    return files;
  }
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const dot = entry.name.lastIndexOf('.');
    const type = dot === -1 ? undefined : TYPES[entry.name.slice(dot)];
    if (type === undefined) continue;
    const parts = relative(dir, path).split(sep);
    if (parts.some((part) => part.startsWith('.'))) continue;
    const name = parts.join('/');
    files.set(name, { type, cache: name.startsWith('assets/') ? IMMUTABLE : 'no-cache', body: readFileSync(path) });
  }
  return files;
}
// ⚠️ 13 v1.1 row H-2 (00 HPA): the built Backfill customers admin entry (/admin/customers/backfill/), served the same way.
// ⚠️ merge 2026-12-20: on 10 A3c's appPath like every other dist folder (the installed app's own folder, not import.meta.url).
export const ADMIN_CUSTOMERS_DIST_DIR = appPath('client/dist/admin-customers/');
// 02q R12-3: the Table cards admin page
export const ADMIN_TABLE_CARDS_DIST_DIR = appPath('client/dist/admin-table-cards/');
// 02q §6.1: the guest's page; served by the guest door only (/q, /g/assets/), never by the staff's server.
export const GUEST_DIST_DIR = appPath('client/dist/guest/');
