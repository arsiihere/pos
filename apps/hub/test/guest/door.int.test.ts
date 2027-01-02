import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { rateBpRates, SnapshotBillingSchema, SnapshotTableQrSchema, type BranchConfig, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { hubBilling } from '../../src/billing/defaults';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { guestServiceOf, startGuestDoor } from '../../src/guest';
import { Buckets } from '../../src/guest/limits';
import { buildGuestDoor } from '../../src/guest/listener';
import type { GuestService } from '../../src/guest/service';
import { cryptoSecrets } from '../../src/lib/secrets';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';
import { commandAs } from './support';

// 02q §6.1, §6.2, §7.1 (T-16, T-17, T-24 the door's rows, T-22 the hub's rows, V-9b): the guest door over HTTP.

const HOST = '192.168.10.2:8090';
const CODE = { T1: 'AAAAAAAAAAA1', T2: 'AAAAAAAAAAA2' } as const;
const MIN = 60_000;

let hub: TestHub;
let door: FastifyInstance;
let service: GuestService;

const config = (qr: Record<string, unknown> = {}): BranchConfig => ({ ...fixtureMenu(), table_qr: SnapshotTableQrSchema.parse({ enabled: true, choosing_timeout_min: 15, ...qr }) });
const setConfig = (c: BranchConfig, hash = 'h') => swapBranchConfig({ config: c, snapshotHash: hash.repeat(64), configVersion: 1, snapshotSchemaVersion: 4, appliedAt: 0 });
const db = () => hub.deps.db;
const draft = (stream_type: string, event_type: string, stream_id: string, payload: Record<string, unknown>): EventDraft =>
  ({ stream_type, stream_id, event_type, schema_version: 1, payload, occurred_at: hub.clock.branchNow(), actor_id: 'S_MGR', device_id: 'D1' }) as EventDraft;
const append = (...drafts: EventDraft[]) => hub.deps.writer.run((tx) => void tx.append(drafts));

beforeEach(async () => {
  hub = await createTestHub();
  hub.deps.secrets = cryptoSecrets; // the test secrets repeat
  await seedDirectory(hub);
  openDay(hub, { menu: config() });
  append(...(['T1', 'T2'] as const).map((t) => draft('table', 'TableQrCodeSet', t, { table_id: t, code: CODE[t], by_staff_id: 'S_MGR' })));
  service = guestServiceOf(hub.app);
  door = buildGuestDoor({ service, clock: hub.clock, ids: hub.deps.ids, host: HOST, log: hub.app.log });
});
afterEach(async () => {
  await door.close();
  swapBranchConfig(null);
  await hub.close();
});

interface Answer {
  status: number;
  data: any; // eslint-disable-line @typescript-eslint/no-explicit-any -- test JSON
  code?: string;
  reason?: string;
  headers: Record<string, unknown>;
}
async function call(method: 'GET' | 'POST' | 'PATCH', url: string, o: { token?: string; body?: unknown; ip?: string; host?: string; headers?: Record<string, string> } = {}): Promise<Answer> {
  const res = await door.inject({
    method,
    url,
    remoteAddress: o.ip ?? '10.0.0.1',
    headers: { host: o.host ?? HOST, ...(o.token === undefined ? {} : { authorization: `Bearer ${o.token}` }), ...o.headers },
    ...(o.body === undefined ? {} : { payload: o.body as object }),
  });
  const body = res.body === '' || res.headers['content-encoding'] === 'gzip' ? {} : JSON.parse(res.body);
  return { status: res.statusCode, data: body.data, code: body.error?.code, reason: body.error?.details?.reason, headers: res.headers };
}
/** scans, and answers "Are you together?" when asked */
async function joinAs(address: string, body: Record<string, unknown>): Promise<Answer> {
  const r = await call('POST', '/g/v1/join', { ip: address, body });
  return r.data?.ask === undefined || body['together'] === undefined ? r : call('POST', '/g/v1/join', { ip: address, body: { ...body, asked: r.data.ask.visit_id } });
}
let ip = 10;
/** each new phone at its own address, as on a routed guest network */
async function enter(name: string, table: 'T1' | 'T2' = 'T2'): Promise<{ token: string; member_id: string; ip: string; view: any }> /* eslint-disable-line @typescript-eslint/no-explicit-any */ {
  const address = `10.0.1.${(ip += 1) % 250}`;
  const r = await joinAs(address, { code: CODE[table], name, together: true });
  expect(r.status).toBe(200);
  return { ...r.data, ip: address };
}
let ops = 0;
const add = (token: string, item_id: string = FX.naan) => call('POST', '/g/v1/cart', { token, body: { op_id: `o${(ops += 1)}`, op: { kind: 'add', item_id, options: [], deal_choices: [], chips: [], note: '' } } });
const visitRow = () => db().prepare('SELECT * FROM qr_visits ORDER BY created_at, visit_id').all() as Array<{ visit_id: string; state: string; end_reason: string | null }>;

describe('02q §6.1: who gets in (T-17)', () => {
  it('has its own routes only; none of the staff server, and the staff server none of its', async () => {
    for (const url of ['/health', '/staff/', '/commands/submit-order', '/orders', '/ws', '/admin/stock/', '/setup']) expect((await call('GET', url)).status, url).toBe(404);
    for (const url of ['/g/v1/me', '/g/v1/menu', '/g/v1/stream', `/q/${CODE.T1}`]) {
      const res = await hub.app.inject({ method: 'GET', url, headers: { host: `192.168.10.2:${hub.deps.config.http_port}` } });
      expect(res.statusCode, url).toBeGreaterThanOrEqual(400);
      expect(res.body, url).not.toContain('"data"');
    }
  });

  it('answers to its own Host only, before anything else', async () => {
    expect((await call('GET', '/g/v1/me', { host: 'evil.example' })).code).toBe('HOST_NOT_ALLOWED');
    expect((await call('GET', '/g/v1/me', { host: '192.168.10.2:3000' })).code).toBe('HOST_NOT_ALLOWED');
  });

  it('no token, a false one, a removed phone → 401 everywhere; nothing says which', async () => {
    const ali = await enter('Ali');
    db().prepare('UPDATE qr_members SET removed_at = 1 WHERE member_id = ?').run(ali.member_id);
    for (const token of [undefined, 'nonsense', ali.token])
      for (const [method, url, body] of [['GET', '/g/v1/me'], ['GET', '/g/v1/menu'], ['GET', '/g/v1/stream'], ['PATCH', '/g/v1/me', { name: 'x' }], ['POST', '/g/v1/here'], ['POST', '/g/v1/cart', { op_id: 'a', op: { kind: 'remove', line_id: 'x' } }]] as const)
        expect((await call(method, url, { ...(token === undefined ? {} : { token }), ...(body === undefined ? {} : { body }) })).code, `${method} ${url}`).toBe('GUEST_TOKEN_INVALID');
  });

  it('a body over 4 KB and an unknown field are refused; no answer sets a cookie', async () => {
    const ali = await enter('Ali');
    expect((await call('PATCH', '/g/v1/me', { token: ali.token, body: { name: 'x'.repeat(5000) } })).status).toBe(413);
    const r = await call('PATCH', '/g/v1/me', { token: ali.token, body: { name: 'x', admin: true } });
    expect([r.status, r.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(r.headers['set-cookie']).toBeUndefined();
  });

  it('the page at /q and /q/<code>, its files for ever; nothing else of the disk; the staff server has no /q', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'guest-page-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<title>Menu</title>');
    writeFileSync(join(dir, 'assets', 'a-1.js'), '1');
    writeFileSync(join(dir, 'assets', 'notes.txt'), 'no');
    const own = buildGuestDoor({ service, clock: hub.clock, ids: hub.deps.ids, host: HOST, log: hub.app.log, pageDir: dir });
    const get = (url: string) => own.inject({ url, headers: { host: HOST } });
    for (const url of ['/q', `/q/${CODE.T1}`]) {
      const res = await get(url);
      const body = `${url === '/q' ? '' : '<meta name="qr-table" content="1"><meta name="qr-photo" content="">'}<meta name="qr-template" content="bands"><title>Menu</title>`;
      expect([res.statusCode, res.body.replace(/content="[^"]*"><meta name="qr-photo/, 'content="1"><meta name="qr-photo'), res.headers['cache-control'], res.headers['referrer-policy']], url).toEqual([200, body, 'no-cache', 'no-referrer']);
      expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    }
    expect((await get('/g/assets/a-1.js')).headers['cache-control']).toContain('immutable');
    const packed = await own.inject({ url: '/g/assets/a-1.js', headers: { host: HOST, 'accept-encoding': 'gzip, deflate' } });
    expect([packed.headers['content-encoding'], gunzipSync(packed.rawPayload).toString()]).toEqual(['gzip', '1']);
    for (const url of ['/g/assets/notes.txt', '/g/assets/../index.html', '/g/assets/%2e%2e/index.html', '/g/index.html', '/g/']) expect((await get(url)).statusCode, url).toBe(404);
    expect(visitRow(), 'opening the page joins nobody').toEqual([]);
    await own.close();
    rmSync(dir, { recursive: true });
  });

  it('a dead card is known before a name is typed; who guesses codes hears nothing any more (B-13)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'guest-page-'));
    writeFileSync(join(dir, 'index.html'), '<title>Menu</title>');
    const own = buildGuestDoor({ service, clock: hub.clock, ids: hub.deps.ids, host: HOST, log: hub.app.log, pageDir: dir });
    const table = async (code: string) => /name="qr-table" content="([^"]*)"/.exec((await own.inject({ url: `/q/${code}`, headers: { host: HOST } })).body)?.[1];
    expect(await table(CODE.T1)).toBe(config().floors[0]!.tables.find((t) => t.table_id === 'T1')!.name);
    // QA P5-18: ordering is off: said before a name is typed
    const off = async () => /name="qr-off"/.test((await own.inject({ url: `/q/${CODE.T1}`, headers: { host: HOST } })).body);
    expect(await off()).toBe(false);
    setConfig(config({ enabled: false }));
    expect(await off()).toBe(true);
    setConfig(config());
    for (let i = 0; i < 10; i += 1) expect(await table('AAAAAAAAAAZZ')).toBe('');
    expect(await table('AAAAAAAAAAZZ')).toBeUndefined();
    await own.close();
    rmSync(dir, { recursive: true });
  });

  it('[02q P-1] the page says which look the owner chose, before any menu is read', async () => {
    setConfig(config({ template: 'plain' }), 'p');
    for (const url of ['/q', `/q/${CODE.T1}`, '/q/AAAAAAAAAAZZ']) expect((await door.inject({ url, headers: { host: HOST } })).body).toContain('<meta name="qr-template" content="plain">');
  });

  it('photos put on the hub by hand: on the menu, served for ever; a wrong or too big file is left out; a new one makes a new menu', async () => {
    const dir = join(hub.deps.config.data_dir, 'media', 'items');
    const { token } = await enter('Ali');
    const menu = async () => {
      const r = await call('GET', '/g/v1/menu', { token });
      return { etag: String(r.headers['etag']), photo: (id: string) => r.data.items.find((i: { item_id: string }) => i.item_id === id).photo as string | null };
    };
    await service.scanPhotos();
    const none = await menu();
    expect(none.photo(FX.naan)).toBeNull();
    mkdirSync(dir, { recursive: true });
    const webp = Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.alloc(40, 7)]);
    writeFileSync(join(dir, `${FX.naan}.webp`), webp);
    writeFileSync(join(dir, `${FX.piece}.jpg`), '<svg onload=alert(1)>xxxxx');
    writeFileSync(join(dir, `${FX.optionItem}.webp`), Buffer.concat([webp, Buffer.alloc(400 * 1024)]));
    await service.scanPhotos();
    const some = await menu();
    expect(some.etag).not.toBe(none.etag);
    expect([some.photo(FX.piece), some.photo(FX.optionItem)]).toEqual([null, null]);
    const res = await door.inject({ url: `/g/v1/media/${some.photo(FX.naan)}`, headers: { host: HOST } });
    expect([res.statusCode, res.headers['content-type'], res.headers['x-content-type-options'], res.rawPayload.equals(webp)]).toEqual([200, 'image/webp', 'nosniff', true]);
    expect(res.headers['cache-control']).toContain('immutable');
    for (const bad of ['0'.repeat(64), '..%2f..%2fhub.db']) expect((await door.inject({ url: `/g/v1/media/${bad}`, headers: { host: HOST } })).statusCode).toBe(404);
    rmSync(dir, { recursive: true });
  });

  it('[02q P-4, B-32] a video: on the menu, the longest-cooking dish first; a player gets the pieces it asks for', async () => {
    const files = join(hub.deps.config.data_dir, 'media', 'files');
    mkdirSync(files, { recursive: true });
    const film = (text: string) => {
      const body = Buffer.from(`....ftypisom ${text}`);
      const sha256 = createHash('sha256').update(body).digest('hex');
      writeFileSync(join(files, sha256), body);
      return { kind: 'video', sha256, content_type: 'video/mp4', bytes: body.length };
    };
    const base = config();
    const [slow, quick] = [film('slow'), film('quick')];
    const wired = config({ media: [{ target_id: FX.naan, ...quick }, { target_id: FX.piece, ...slow }] });
    setConfig({ ...wired, items: base.items.map((i) => (i.item_id === FX.piece ? { ...i, cook_time_ms: 3_600_000 } : i.item_id === FX.naan ? { ...i, cook_time_ms: 1 } : i)) }, 'v');
    await service.scanPhotos();
    const { token } = await enter('Ali');
    expect((await call('GET', '/g/v1/menu', { token })).data.videos).toEqual([{ target_id: FX.piece, sha256: slow.sha256, small: true }, { target_id: FX.naan, sha256: quick.sha256, small: true }]);
    const get = (range?: string) => door.inject({ url: `/g/v1/media/${slow.sha256}`, headers: { host: HOST, ...(range === undefined ? {} : { range }) } });
    const whole = await get();
    expect([whole.statusCode, whole.headers['content-type'], whole.headers['accept-ranges'], whole.rawPayload.length]).toEqual([200, 'video/mp4', 'bytes', slow.bytes]);
    const piece = await get('bytes=4-7');
    expect([piece.statusCode, piece.headers['content-range'], piece.headers['content-length'], piece.body]).toEqual([206, `bytes 4-7/${slow.bytes}`, '4', 'ftyp']);
    const over = await get('bytes=900-');
    expect([over.statusCode, over.headers['content-range']]).toEqual([416, `bytes */${slow.bytes}`]);
  });

  it('opens only when the installer said so and the address is this machine’s', async () => {
    expect(await startGuestDoor(hub.app, hub.deps)).toBeNull();
    hub.deps.config.guest = { enabled: true, address: '10.9.9.9', port: 8090 };
    expect(await startGuestDoor(hub.app, hub.deps)).toBeNull();
    hub.deps.config.guest = { enabled: false, address: '127.0.0.1', port: 8090 };
    hub.deps.ownIPv4 = ['127.0.0.1'];
    expect(await startGuestDoor(hub.app, hub.deps)).toBeNull();
    const taken = buildGuestDoor({ service, clock: hub.clock, ids: hub.deps.ids, host: 'x', log: hub.app.log });
    await taken.listen({ host: '127.0.0.1', port: 0 });
    const { port } = taken.server.address() as AddressInfo;
    hub.deps.config.guest = { enabled: true, address: '127.0.0.1', port };
    expect(await startGuestDoor(hub.app, hub.deps), 'a taken port must not stop the hub').toBeNull();
    await taken.close();
    // the PDF's drawer: never without a door; with one it is there before the first bill
    const drawer = () => Object.keys(createRequire(import.meta.url).cache).some((f) => f.includes('resvg-js'));
    expect(drawer()).toBe(false);
    const own = await startGuestDoor(hub.app, hub.deps);
    expect(own).not.toBeNull();
    expect(drawer()).toBe(true);
    expect((await fetch(`http://127.0.0.1:${port}/g/v1/me`)).status).toBe(401);
  });
});

describe('02q §6.1: join, cart, menu', () => {
  it('two phones share one cart; each sees who added what; the token is only in the join answer', async () => {
    const ali = await enter('Ali');
    const sara = await enter('Sara');
    expect((await add(ali.token)).data.cart.lines).toMatchObject([{ name: 'Naan', quantity: 1, added_by: 'Ali', blocked: null }]);
    expect((await add(sara.token)).data.cart.lines).toMatchObject([{ quantity: 2, added_by: 'Ali', last_change: { by: 'Sara', what: 'quantity' } }]);
    const { view } = (await call('GET', '/g/v1/me', { token: sara.token })).data;
    expect(view).toMatchObject({ state: 'CHOOSING', shown: 'open', me: { name: 'Sara' }, pending: null, rounds: [] });
    expect(view.members.map((m: { name: string }) => m.name)).toEqual(['Ali', 'Sara']);
    expect(JSON.stringify(view)).not.toContain(sara.token);
  });

  it('a rename and the party size; only the first phone is asked how many they are', async () => {
    const ali = await enter('Ali');
    const sara = await enter('Sara');
    const me = async (token: string) => (await call('GET', '/g/v1/me', { token })).data.view;
    expect([(await me(ali.token)).ask_party_size, (await me(sara.token)).ask_party_size]).toEqual([true, false]);
    const r = await call('PATCH', '/g/v1/me', { token: ali.token, body: { name: 'Ali Khan', party_size: 4 } });
    expect(r.data.view).toMatchObject({ me: { name: 'Ali Khan' }, party_size: 4, ask_party_size: false });
  });

  it('the menu: ETag, 304, gzip, and nothing of the kitchen, the stock or the costs', async () => {
    const { token } = await enter('Ali');
    const r = await call('GET', '/g/v1/menu', { token });
    expect(r.data.items.map((i: { item_id: string }) => i.item_id)).toEqual(expect.arrayContaining([FX.naan, FX.piece]));
    expect(JSON.stringify(r.data)).not.toMatch(/station|stock|cook|buffer|program|alternate|tax_class|threshold|cost/i);
    const etag = String(r.headers['etag']);
    expect((await call('GET', '/g/v1/menu', { token, headers: { 'if-none-match': etag } })).status).toBe(304);
    expect((await call('GET', '/g/v1/menu', { token, headers: { 'accept-encoding': 'gzip' } })).headers['content-encoding']).toBe('gzip');
    // 20 §4 "An old hub": it kept the key it did not know under the same hash; after its update the phone asks again
    const plain = config();
    setConfig({ ...plain, type_prices: { dine_in: { items: { [FX.naan]: 8800 } } } });
    const updated = await call('GET', '/g/v1/menu', { token, headers: { 'if-none-match': etag } });
    expect(updated.data.items.find((i: { item_id: string }) => i.item_id === FX.naan).price_minor).toBe(8800);
    setConfig({ ...plain, items: plain.items.map((i) => (i.item_id === FX.naan ? { ...i, price_minor: 9900 } : i)) }, 'k');
    const again = await call('GET', '/g/v1/menu', { token, headers: { 'if-none-match': etag } });
    expect(again.status).toBe(200);
    expect(again.data.items.find((i: { item_id: string }) => i.item_id === FX.naan).price_minor).toBe(9900);
  });

  it('phones of two tables: the one that moves leaves nothing behind for the next guests; what does not fit is not thrown away', async () => {
    const ali = await enter('Ali');
    await add(ali.token);
    const moved = await call('POST', '/g/v1/join', { ip: ali.ip, body: { code: CODE.T1, token: ali.token } });
    expect(moved.data.view.cart.lines).toHaveLength(1);
    const next = await call('POST', '/g/v1/join', { ip: '10.0.9.1', body: { code: CODE.T2, name: 'Zara' } });
    expect(next.data.view).toMatchObject({ cart: { lines: [] }, members: [{ name: 'Zara' }] });
  });

  it('a dish taken off the menu stays in the cart, marked, and can be removed (C-5)', async () => {
    const { token } = await enter('Ali');
    const { lines } = (await add(token)).data.cart;
    setConfig({ ...config(), items: config().items.filter((i) => i.item_id !== FX.naan) }, 'k');
    expect((await call('GET', '/g/v1/me', { token })).data.view.cart.lines).toMatchObject([{ blocked: 'gone', price_minor: null, name: lines[0].name }]); // QA P5-19: with its name
    expect(lines[0].name).not.toBe('');
    expect((await call('POST', '/g/v1/quote', { token, body: {} })).data.lines).toMatchObject([{ blocked: 'gone', name: lines[0].name }]);
    const r = await call('POST', '/g/v1/cart', { token, body: { op_id: 'del', op: { kind: 'remove', line_id: lines[0].line_id } } });
    expect(r.data.cart.lines).toEqual([]);
  });
});

describe('02q §6.1: allowed by state (T-16)', () => {
  const tries = async (token: string) => ({
    menu: (await call('GET', '/g/v1/menu', { token })).status,
    cart: await add(token).then((r) => r.reason ?? r.code ?? 'ok'),
    name: await call('PATCH', '/g/v1/me', { token, body: { name: 'A' } }).then((r) => r.reason ?? r.code ?? 'ok'),
  });
  const seat = () => append(draft('table', 'TableOpened', 'T2', { table_id: 'T2', seating_id: 'SEAT', holder_staff_id: 'S_MGR', party_size: 2 }));
  const pause = () => db().prepare(`INSERT INTO qr_pauses (table_id, by_staff_id, paused_at) VALUES ('T2', 'S_MGR', 1)`).run();

  it('open', async () => {
    const { token } = await enter('Ali');
    expect(await tries(token)).toEqual({ menu: 200, cart: 'ok', name: 'ok' });
  });

  it('paused: no cart; menu and name stay', async () => {
    seat();
    const { token } = await enter('Ali');
    pause();
    expect((await call('GET', '/g/v1/me', { token })).data.view.shown).toBe('paused');
    expect(await tries(token)).toEqual({ menu: 200, cart: 'paused', name: 'ok' });
  });

  it('QR switched off mid-visit: no new visit and no cart; the page stays', async () => {
    const { token } = await enter('Ali');
    setConfig(config({ enabled: false }));
    expect(await tries(token)).toEqual({ menu: 200, cart: 'off', name: 'ok' });
    expect((await call('POST', '/g/v1/join', { ip: '10.0.2.1', body: { code: CODE.T1 } })).reason).toBe('off');
    expect((await call('POST', '/g/v1/join', { ip: '10.0.2.1', body: { code: CODE.T2 } })).reason, 'nor into theirs').toBe('off');
    expect((await call('POST', '/g/v1/join', { ip: '10.0.2.1', body: { code: CODE.T2, token } })).status, 'the phone that is there already').toBe(200);
  });

  it('[QA P2-2, P2-3] paid, paused or switched off: the view says so and has no cart; the unsent lines are kept for when it goes on', async () => {
    seat();
    const { token } = await enter('Ali');
    await add(token);
    const now = async () => {
      const { shown, cart } = (await call('GET', '/g/v1/me', { token })).data.view;
      return [shown, cart.lines.length];
    };
    expect(await now()).toEqual(['open', 1]);
    setConfig(config({ enabled: false }));
    expect(await now()).toEqual(['paused', 0]);
    setConfig(config());
    expect(await now()).toEqual(['open', 1]);
    pause();
    expect(await now()).toEqual(['paused', 0]);
    db().prepare('DELETE FROM qr_pauses').run();

    db().prepare(`INSERT INTO bills (bill_id, scope, seating_id, order_type, state, opened_at, prices_include_tax, rounding_json) VALUES ('B1', 'seating', 'SEAT', 'dine_in', 'closed', 1, 0, '{}')`).run();
    db().prepare(`INSERT INTO qr_bills (bill_id, seating_id, party_no, first_closed_at, last_closed_at) VALUES ('B1', 'SEAT', 1, 1, 1)`).run();
    const cols = (db().pragma('table_info(invoices)') as Array<{ name: string; type: string; notnull: number }>).filter((c) => c.notnull === 1 || c.name === 'invoice_id');
    const value = (c: { name: string; type: string }) => (c.name === 'bill_id' ? 'B1' : c.name === 'series' ? 'sale' : c.type === 'INTEGER' ? 0 : 'x');
    db().prepare(`INSERT INTO invoices (${cols.map((c) => c.name).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map(value));
    expect(await now()).toEqual(['paid', 0]);
    setConfig(config({ enabled: false }));
    expect(await now(), 'paid says more than off').toEqual(['paid', 0]);
  });

  it('ended: only "this visit is over"', async () => {
    const { token } = await enter('Ali');
    db().prepare(`UPDATE qr_visits SET state = 'ENDED', end_reason = 'timeout', ended_at = 1`).run();
    expect((await call('GET', '/g/v1/me', { token })).data).toEqual({ ended: true, reason: 'timeout', bill_until: null, notice: null });
    expect(await tries(token)).toEqual({ menu: 409, cart: 'ended', name: 'ended' });
    expect((await call('POST', '/g/v1/here', { token })).status).toBe(204);
  });
});

describe('02q §3.4 (1): the quote over HTTP', () => {
  const quote = (token: string, body: Record<string, unknown> = {}) => call('POST', '/g/v1/quote', { token, body });
  const off = (item_id: string) => append(draft('stock', 'ItemMadeUnavailable', item_id, { item_id }));

  it('QA P5-37, 05 R5-17: rounding "none": the popup says whole rupees, as the bill on the phone and the desk', async () => {
    const base = config();
    const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
    const billing = SnapshotBillingSchema.parse({
      ...pk.settings,
      service_charge_bp: 0,
      payment_modes: pk.settings.payment_modes.map((m) => ({ ...m, tax_rate_bp: 1_600 })),
      jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, prices_include_tax: true, rounding_step_minor: null })) },
      tax_profiles: [{ tax_class_id: 'food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Tax', compound: false, rates: rateBpRates(1_600) }] }],
    });
    const tax_classes = [{ tax_class_id: 'food', name: 'Tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' as const }];
    setConfig({ ...base, tax_enabled: true, tax_classes, billing, items: base.items.map((i) => (i.item_id === FX.naan ? { ...i, price_minor: 48_320, tax_class_id: 'food' } : i)) }, 'p');
    const { token } = await enter('Ali');
    await add(token);
    expect((await quote(token)).data.totals.map((t: { total_minor: number }) => t.total_minor)).toEqual([48_300]);
    await add(token); // 966.40
    expect((await quote(token)).data.totals.map((t: { total_minor: number }) => t.total_minor)).toEqual([96_600]);
  });

  it('the lines, one total where all payment modes ask the same, who still chooses; the time only for the popup and only when the owner shows it', async () => {
    const [ali, sara] = [await enter('Ali'), await enter('Sara')];
    expect((await quote(ali.token)).data).toMatchObject({ lines: [], totals: [], choosing: [], promise_ms: null });
    await add(ali.token);
    await add(sara.token);
    const q = (await quote(ali.token, { for: 'popup' })).data;
    expect(q).toMatchObject({ lines: [{ name: 'Naan', quantity: 2, blocked: null, left: null }], choosing: ['Sara'], promise_ms: null });
    expect(q.totals).toEqual([{ total_minor: q.lines[0].price_minor, modes: expect.any(Array) }]);
    setConfig(config({ show_promise: true }), 'p');
    expect((await quote(ali.token)).data.promise_ms).toBeNull();
    expect((await quote(ali.token, { for: 'popup' })).data.promise_ms).toBeGreaterThan(hub.clock.branchNow());
    hub.clock.advance(20_000);
    expect((await quote(ali.token)).data.choosing).toEqual([]);
  });

  it('a refused line is marked and costs nothing; "send the rest" takes it out for everybody (R4-8)', async () => {
    const ali = await enter('Ali');
    await add(ali.token);
    await add(ali.token, FX.piece);
    off(FX.naan);
    const q = (await quote(ali.token)).data;
    expect(q.lines.map((l: { name: string; blocked: string | null }) => [l.name, l.blocked])).toEqual([['Naan', 'off'], [expect.any(String), null]]);
    expect(q.totals[0].total_minor).toBe(q.lines[1].price_minor);
    const rest = (await quote(ali.token, { drop_refused: true })).data;
    expect(rest.lines).toHaveLength(1);
    expect(rest.totals).toEqual(q.totals);
    expect((await call('GET', '/g/v1/me', { token: ali.token })).data.view.cart.lines).toHaveLength(1);
  });

  it('only where an order may be sent: paused, off, ended', async () => {
    const ali = await enter('Ali', 'T1');
    await add(ali.token);
    const why = async () => (await quote(ali.token)).reason;
    expect(await why()).toBeUndefined();
    append(draft('table', 'TableOpened', 'T1', { table_id: 'T1', seating_id: 'S1', holder_staff_id: 'S_OT', party_size: 2 }));
    const bilal = await enter('Bilal', 'T1'); // the visit of before ended: others were seated
    await add(bilal.token);
    expect((await quote(bilal.token)).status).toBe(200);
    db().prepare(`INSERT INTO qr_pauses VALUES ('T1', 'S_MGR', 1)`).run();
    expect((await quote(bilal.token)).reason).toBe('paused');
    db().prepare('DELETE FROM qr_pauses').run();
    setConfig(config({ enabled: false }), 'q');
    expect((await quote(bilal.token)).reason).toBe('off');
    expect(await why()).toBe('off');
    setConfig(config(), 'r');
    expect(await why()).toBe('ended');
  });
});

describe('02q §7.1: limits (T-24)', () => {
  it('a bucket: the burst, then its rate; a refused call takes nothing', () => {
    const b = new Buckets(2, 1);
    expect([b.take('a', 0), b.take('a', 0), b.take('a', 0), b.take('a', 0), b.take('b', 0)]).toEqual([0, 0, 1000, 1000, 0]);
    expect([b.take('a', 500), b.take('a', 1000), b.take('a', 1000)]).toEqual([500, 0, 1000]);
  });

  it('60 requests of one address, then 429 with Retry-After; another address is not touched', async () => {
    for (let i = 0; i < 60; i += 1) expect((await call('GET', '/g/v1/me')).status).toBe(401);
    const r = await call('GET', '/g/v1/me');
    expect([r.status, r.code, r.headers['retry-after']]).toEqual([429, 'RATE_LIMITED', '1']);
    expect((await call('GET', '/g/v1/me', { ip: '10.0.0.2' })).status).toBe(401);
    hub.clock.advance(1000);
    expect((await call('GET', '/g/v1/me')).status).toBe(401);
  });

  it('20 taps of one phone; 60 of one visit', async () => {
    const ali = await enter('Ali');
    for (let i = 0; i < 20; i += 1) expect((await call('POST', '/g/v1/here', { token: ali.token })).status).toBe(204);
    expect((await call('POST', '/g/v1/here', { token: ali.token })).code).toBe('RATE_LIMITED');
    for (const name of ['Sara', 'Omar']) {
      const p = await enter(name);
      for (let i = 0; i < 20; i += 1) expect((await call('POST', '/g/v1/here', { token: p.token, ip: p.ip })).status).toBe(204);
    }
    const last = await enter('Zain');
    expect((await call('POST', '/g/v1/here', { token: last.token, ip: last.ip })).code).toBe('RATE_LIMITED');
  });

  it('5 new phones of one address, 20 of one table; a phone that is at the table already is not counted', async () => {
    const first = await call('POST', '/g/v1/join', { ip: '10.0.3.1', body: { code: CODE.T2 } });
    const body = { code: CODE.T2, together: true, asked: visitRow()[0]!.visit_id };
    for (let i = 0; i < 4; i += 1) expect((await call('POST', '/g/v1/join', { ip: '10.0.3.1', body })).status).toBe(200);
    expect((await call('POST', '/g/v1/join', { ip: '10.0.3.1', body })).code).toBe('RATE_LIMITED');
    expect((await call('POST', '/g/v1/join', { ip: '10.0.3.1', body: { ...body, token: first.data.token } })).data.member_id).toBe(first.data.member_id);
    for (let i = 0; i < 15; i += 1) expect((await call('POST', '/g/v1/join', { ip: `10.0.4.${i}`, body })).status).toBe(200);
    expect((await call('POST', '/g/v1/join', { ip: '10.0.4.99', body })).code).toBe('RATE_LIMITED');
    expect((await call('POST', '/g/v1/join', { ip: '10.0.4.99', body: { code: CODE.T1 } })).status).toBe(200);
  });

  it('"Are you together?" costs the table nothing: a party of 20 gets in', async () => {
    await enter('Ali');
    for (let i = 0; i < 19; i += 1) {
      const ip = `10.0.5.${i}`;
      expect((await call('POST', '/g/v1/join', { ip, body: { code: CODE.T2 } })).data.ask).toEqual({ visit_id: visitRow()[0]!.visit_id, name: 'Ali', items: 0 });
      expect((await call('POST', '/g/v1/join', { ip, body: { code: CODE.T2, together: true, asked: visitRow()[0]!.visit_id } })).data.token).toBeDefined();
    }
  });

  it('[B-7, QA P2-5] a No to a party that staff have seated since: "ask the order taker", nobody is made, and it costs the table nothing', async () => {
    await enter('Ali');
    const asked = visitRow()[0]!.visit_id;
    db().prepare(`UPDATE qr_visits SET state = 'SEATED', seating_id = 'SEAT', party_no = 1`).run();
    append(draft('table', 'TableOpened', 'T2', { table_id: 'T2', seating_id: 'SEAT', holder_staff_id: 'S_MGR', party_size: 2 }));
    for (let i = 0; i < 25; i += 1) {
      const r = await call('POST', '/g/v1/join', { ip: `10.0.6.${i}`, body: { code: CODE.T2, together: false, asked } });
      expect([r.status, r.code, r.reason]).toEqual([409, 'QR_NOT_ALLOWED', 'ask_staff']);
    }
    expect(db().prepare('SELECT COUNT(*) FROM qr_members').pluck().get()).toBe(1);
  });

  it('10 wrong codes of one address, then 429; no visit is made', async () => {
    const body = { code: 'ZZZZZZZZZZZZ' };
    for (let i = 0; i < 10; i += 1) expect((await call('POST', '/g/v1/join', { body })).code).toBe('QR_CODE_INVALID');
    expect((await call('POST', '/g/v1/join', { body })).code).toBe('RATE_LIMITED');
    expect(visitRow()).toEqual([]);
  });
});

describe('02q §6.2: the stream', () => {
  interface Phone {
    events: Array<{ event: string; data: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any -- test JSON
    res: IncomingMessage;
    closed: boolean;
    until(pred: (p: Phone) => boolean): Promise<void>;
  }
  async function open(token: string): Promise<Phone> {
    if (door.server.address() === null) await door.listen({ host: '127.0.0.1', port: 0 });
    const { port } = door.server.address() as AddressInfo;
    const res = await new Promise<IncomingMessage>((ok, no) => {
      httpRequest({ host: '127.0.0.1', port, path: '/g/v1/stream', headers: { host: HOST, authorization: `Bearer ${token}` } }, ok).on('error', no).end();
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    const phone: Phone = {
      events: [],
      res,
      closed: false,
      async until(pred) {
        for (let i = 0; i < 300 && !pred(phone); i += 1) await new Promise((r) => setTimeout(r, 10));
        if (!pred(phone)) throw new Error(`never came: ${JSON.stringify(phone.events.at(-1))}`);
      },
    };
    let text = '';
    res.on('data', (chunk: Buffer) => {
      text += chunk.toString();
      for (let at = text.indexOf('\n\n'); at >= 0; at = text.indexOf('\n\n')) {
        const m = /^event: (\w+)\ndata: (.*)$/s.exec(text.slice(0, at));
        if (m !== null) phone.events.push({ event: m[1]!, data: JSON.parse(m[2]!) });
        text = text.slice(at + 2);
      }
    });
    res.on('close', () => (phone.closed = true));
    res.on('error', () => undefined);
    await phone.until((p) => p.events.length >= 2);
    return phone;
  }
  const lastView = (p: Phone) => p.events.filter((e) => e.event === 'view').at(-1)!.data;

  it('the whole view and the availability at once; a tap of one phone reaches the other; "here" follows the page', async () => {
    const ali = await enter('Ali');
    const sara = await enter('Sara');
    const a = await open(ali.token);
    expect(a.events.slice(0, 2).map((e) => e.event)).toEqual(['view', 'availability']);
    const s = await open(sara.token);
    await a.until((p) => lastView(p).members.every((m: { here: boolean }) => m.here));
    await add(sara.token);
    await a.until((p) => lastView(p).cart.lines.length === 1);
    expect(lastView(a)).toMatchObject({ me: { name: 'Ali' }, cart: { lines: [{ added_by: 'Sara' }] } });
    s.res.destroy();
    await a.until((p) => !lastView(p).members[1].here);
    a.res.destroy();
  });

  it('QA P5-36: the owner changes a switch: a phone with nothing in the cart hears it too', async () => {
    const { token } = await enter('Ali');
    const ali = await open(token);
    service.tick();
    expect(lastView(ali).settings.show_bill).toBe(true);
    const views = ali.events.filter((e) => e.event === 'view').length;
    setConfig(config({ show_bill: false }), 'q');
    hub.clock.advance(1000);
    service.tick();
    await ali.until((p) => lastView(p).settings.show_bill === false);
    // once, not at every tick
    for (let i = 0; i < 3; i += 1) { hub.clock.advance(1000); service.tick(); }
    await new Promise((r) => setTimeout(r, 300));
    expect(ali.events.filter((e) => e.event === 'view')).toHaveLength(views + 1);
    ali.res.destroy();
  });

  it('the third page of one phone closes the first', async () => {
    const { token } = await enter('Ali');
    const [one, two, three] = [await open(token), await open(token), await open(token)];
    await one.until((p) => p.closed);
    expect([two.closed, three.closed, service.streams()]).toEqual([false, false, 2]);
    two.res.destroy();
    three.res.destroy();
  });

  it('staff switch a dish off: every phone hears it, and the line in the cart is marked', async () => {
    const { token } = await enter('Ali');
    await add(token);
    const a = await open(token);
    expect(a.events[1]!.data).toMatchObject({ day_open: true, unavailable: [] });
    append(draft('stock', 'ItemMadeUnavailable', FX.naan, { item_id: FX.naan }));
    service.tick();
    await a.until((p) => p.events.some((e) => e.event === 'availability' && e.data.unavailable.some((u: { item_id: string; why: string }) => u.item_id === FX.naan && u.why === 'off')));
    await a.until((p) => lastView(p).cart.lines[0].blocked === 'off');
    a.res.destroy();
  });

  it('[02q P-2] the time of each dish goes with what is sold out, only where the owner shows it', async () => {
    const { token } = await enter('Ali');
    const a = await open(token);
    expect(a.events[1]!.data).not.toHaveProperty('minutes');
    setConfig(config({ enabled: true, show_item_time: true }), 't');
    append(draft('stock', 'ItemMadeUnavailable', FX.naan, { item_id: FX.naan })); // any commit, as the config's own
    service.tick();
    await a.until((p) => p.events.some((e) => e.event === 'availability' && e.data.minutes?.[FX.naan] > 0));
    a.res.destroy();
  });

  it('[QA P2-3] phone ordering is switched off and on: a phone with an empty cart hears it too, without a tap', async () => {
    const { token } = await enter('Ali');
    const a = await open(token);
    expect(lastView(a).shown).toBe('open');
    service.tick();
    for (const [enabled, shown] of [[false, 'paused'], [true, 'open']] as const) {
      setConfig(config({ enabled }), enabled ? 'b' : 'a');
      append(draft('stock', 'ItemMadeUnavailable', FX.naan, { item_id: FX.naan })); // any commit, as the config's own
      service.tick();
      await a.until((p) => lastView(p).shown === shown);
    }
    a.res.destroy();
  });

  it('staff open the table: the phones see it seated', async () => {
    const { token } = await enter('Ali');
    const a = await open(token);
    append(draft('table', 'TableOpened', 'T2', { table_id: 'T2', seating_id: 'SEAT', holder_staff_id: 'S_MGR', party_size: 3 }));
    await a.until((p) => p.events.some((e) => e.event === 'ended') || lastView(p).state === 'SEATED');
    a.res.destroy();
  });

  it('2 400 sockets in all: the restaurant has 350 seats, and a phone opens up to six', () => {
    expect(door.server.maxConnections).toBe(2400);
  });

  it('16 sockets of one address; the 17th is closed', async () => {
    await door.listen({ host: '127.0.0.1', port: 0 });
    const { port } = door.server.address() as AddressInfo;
    const sockets = await Promise.all(Array.from({ length: 16 }, () => new Promise<ReturnType<typeof connect>>((ok) => { const s = connect(port, '127.0.0.1', () => ok(s)); }))); // prettier-ignore
    const extra = connect(port, '127.0.0.1');
    extra.on('error', () => undefined);
    await new Promise((ok) => extra.on('close', ok));
    expect(sockets.filter((s) => s.destroyed)).toEqual([]);
    for (const s of sockets) s.destroy();
  });
});

describe('02q V-9b, C-1: once a second', () => {
  const stay = (token: string) => {
    const who = service.who(token);
    const got: string[] = [];
    const leave = service.open(who, { send: (event) => void got.push(event), close: () => void got.push('closed') });
    return { got, leave };
  };

  it('nobody has the page open for 15 minutes: the visit ends', async () => {
    const { token } = await enter('Ali');
    hub.clock.advance(15 * MIN - 1);
    service.tick();
    expect(visitRow()[0]).toMatchObject({ state: 'CHOOSING' });
    hub.clock.advance(1);
    service.tick();
    expect(visitRow()[0]).toMatchObject({ state: 'ENDED', end_reason: 'timeout' });
    expect((await call('GET', '/g/v1/me', { token })).data).toMatchObject({ ended: true, reason: 'timeout' });
  });

  it('a page left open: asked at 28 minutes, over at 30; one touch starts the time again', async () => {
    const { token } = await enter('Ali');
    const phone = stay(token);
    const asked = async () => (await call('GET', '/g/v1/me', { token })).data.view.still_choosing;
    hub.clock.advance(28 * MIN - 1);
    service.tick();
    expect(await asked()).toBe(false);
    hub.clock.advance(1);
    service.tick();
    expect(await asked()).toBe(true);
    await call('POST', '/g/v1/here', { token });
    expect(await asked()).toBe(false);
    hub.clock.advance(30 * MIN);
    service.tick();
    expect(visitRow()[0]).toMatchObject({ state: 'ENDED', end_reason: 'timeout' });
    expect(phone.got.slice(-2)).toEqual(['ended', 'closed']);
  });

  it('a seated party is never timed out', async () => {
    append(draft('table', 'TableOpened', 'T2', { table_id: 'T2', seating_id: 'SEAT', holder_staff_id: 'S_MGR', party_size: 2 }));
    await enter('Ali');
    hub.clock.advance(300 * MIN);
    service.tick();
    expect(visitRow()[0]).toMatchObject({ state: 'SEATED' });
  });

  it('an ended visit leaves the memory; its phone still brings its own lines back within 15 minutes (V-1b)', async () => {
    const { token } = await enter('Ali');
    await add(token);
    append(draft('table', 'TableOpened', 'T2', { table_id: 'T2', seating_id: 'SEAT', holder_staff_id: 'S_MGR', party_size: 2 }));
    await new Promise(setImmediate); // the end of a visit is told right after the commit
    service.tick();
    expect(service.carts.size()).toBe(0);
    const back = await call('POST', '/g/v1/join', { ip: '10.0.8.1', body: { code: CODE.T1, token } });
    expect(back.data.view.cart.lines).toMatchObject([{ name: 'Naan', quantity: 1 }]);
  });

  it('a save that fails: the ping still goes, and the cart is saved at the next second', async () => {
    const { token } = await enter('Ali');
    await add(token);
    const phone = stay(token);
    db().exec(`CREATE TRIGGER no_save BEFORE INSERT ON qr_carts BEGIN SELECT RAISE(ABORT, 'disk'); END`);
    service.tick();
    expect(phone.got).toContain('ping');
    db().exec('DROP TRIGGER no_save');
    service.tick();
    expect(db().prepare('SELECT COUNT(*) FROM qr_carts').pluck().get()).toBe(1);
  });

  it('the third page of a phone: the oldest hears why it is closed', async () => {
    const { token } = await enter('Ali');
    const one = stay(token);
    stay(token);
    stay(token);
    expect(one.got.slice(-2)).toEqual(['replaced', 'closed']);
  });

  it('the cart is on the disk within a second, and at a stop of the hub', async () => {
    const { token } = await enter('Ali');
    await add(token);
    const saved = () => db().prepare('SELECT COUNT(*) FROM qr_carts').pluck().get();
    expect(saved()).toBe(0);
    service.tick();
    expect(saved()).toBe(1);
  });
});

describe('02q V-4: staff open a table where phones choose', () => {
  const staff = () => commandAs(hub, 'staff', 'S_MGR');
  const guestsAt = async (table_id: string) => {
    const device = pairDevice(hub, { type: 'tablet' });
    const session = openSession(hub, { kind: 'staff', staffId: 'S_MGR', deviceId: device.deviceId });
    const res = await hub.app.inject({ url: `/queries/table-guests?table_id=${table_id}`, headers: { authorization: `Bearer ${device.token}`, 'x-session-token': session.token } });
    expect(res.statusCode).toBe(200);
    return (res.json() as { data: { choosing: { visit_id: string; phones: number; name: string; items: number } | null } }).data.choosing;
  };
  const naan = () => ({ order_item_id: hub.deps.ids.next(), item_id: FX.naan, quantity: 2 });
  const me = async (token: string) => (await call('GET', '/g/v1/me', { token })).data;

  it('the question: how many phones, the first name, how many items; nobody → null', async () => {
    expect(await guestsAt('T2')).toBeNull();
    const ali = await enter('Ali');
    await enter('Sara');
    await add(ali.token);
    await add(ali.token);
    expect(await guestsAt('T2')).toEqual({ visit_id: visitRow()[0]!.visit_id, phones: 2, name: 'Ali', items: 2, sending: false });
    expect(await guestsAt('T1')).toBeNull();
  });

  it('OpenTable: same guests → the party, with its cart; others, or no answer → their visit ends', async () => {
    const ali = await enter('Ali');
    await add(ali.token);
    const { visit_id } = (await guestsAt('T2'))!;
    expect((await staff()('OpenTable', { table_id: 'T2', party_size: 4, guest_visit: visit_id })).status).toBe(200);
    expect((await me(ali.token)).view).toMatchObject({ state: 'SEATED', shown: 'open', party_size: 4, cart: { lines: [{ name: 'Naan' }] } });
    const omar = await enter('Omar', 'T1');
    expect((await staff()('OpenTable', { table_id: 'T1', party_size: 2 })).status).toBe(200);
    expect(await me(omar.token)).toMatchObject({ ended: true, reason: 'others_seated' });
  });

  it('SubmitOrder { open_table }: the same', async () => {
    const ali = await enter('Ali');
    const { visit_id } = (await guestsAt('T2'))!;
    const r = await staff()('SubmitOrder', { order_id: hub.deps.ids.next(), order_type: 'dine_in', open_table: { table_id: 'T2', party_size: 3, guest_visit: visit_id }, lines: [naan()] });
    expect(r, JSON.stringify(r)).toMatchObject({ status: 200 });
    expect((await me(ali.token)).view).toMatchObject({ state: 'SEATED', party_size: 3 });
  });

  it('the visit of the question is over and others choose now: "same guests" never takes them in', async () => {
    await enter('Ali');
    const { visit_id } = (await guestsAt('T2'))!;
    const other = await joinAs('10.0.7.1', { code: CODE.T2, name: 'Zain', together: false });
    expect((await staff()('OpenTable', { table_id: 'T2', party_size: 2, guest_visit: visit_id })).status).toBe(200);
    expect(await me(other.data.token)).toMatchObject({ ended: true, reason: 'others_seated' });
  });

  it('a refused OpenTable leaves the visit as it was', async () => {
    const ali = await enter('Ali');
    const { visit_id } = (await guestsAt('T2'))!;
    expect((await staff()('OpenTable', { table_id: 'T2', seating_id: 'OLD', guest_visit: visit_id })).code).toBe('TABLE_SEATING_CHANGED');
    expect((await me(ali.token)).view.state).toBe('CHOOSING');
  });
});
