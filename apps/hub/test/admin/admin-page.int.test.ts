import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EN } from '../../src/lib/strings';
import { jsonResponse, runPage, textOf, type PageSandbox, type StubElement } from '../helpers/page-sandbox';
import { aDirectory, PIN } from '../helpers/fixtures';
import { createTestHub, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';

// 00 v1.3 M86: the hub admin page (00-S16 … S20, D01 … D03).
// 00 v1.9.2 (Q-43): GET /admin links the 03b / 03c admin entries only when their build exists. Each test starts
// with no such build (whatever the client has built), and #165 points the dirs at a stand-in build.
const dist = vi.hoisted(() => ({ kitchen: '/nonexistent/admin-kitchen-screens/', printers: '/nonexistent/admin-printers/', fiscal: '/nonexistent/admin-fiscal/', foodCost: '/nonexistent/admin-food-cost/', ownerView: '/nonexistent/admin-owner/', customers: '/nonexistent/admin-customers/', tableCards: '/nonexistent/admin-table-cards/' }));
vi.mock('../../src/lib/client-dist', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/lib/client-dist')>();
  return {
    ...real,
    get ADMIN_KITCHEN_SCREENS_DIST_DIR() {
      return dist.kitchen;
    },
    get ADMIN_PRINTERS_DIST_DIR() {
      return dist.printers;
    },
    get ADMIN_FISCAL_DIST_DIR() {
      return dist.fiscal;
    },
    get ADMIN_FOOD_COST_DIST_DIR() {
      return dist.foodCost;
    },
    get ADMIN_CUSTOMERS_DIST_DIR() {
      return dist.customers;
    },
    get ADMIN_TABLE_CARDS_DIST_DIR() {
      return dist.tableCards;
    },
    get ADMIN_OWNER_DIST_DIR() {
      return dist.ownerView;
    },
  };
});
const cleanups: Array<() => Promise<void>> = [];
const NOW = Date.now();

async function open(): Promise<TestHub> {
  const hub = await createTestHub();
  cleanups.push(() => hub.close());
  await seedDirectory(hub);
  return hub;
}

async function html(): Promise<string> {
  const hub = await open();
  return (await hub.app.inject({ method: 'GET', url: '/admin' })).body;
}

const DEVICES = {
  devices: [
    { device_id: 'D1', device_name: 'Counter 1', device_type: 'cashier_kiosk', station_id: null, owner_staff_id: null, owner_name: null, access: 'everyone', people: [], screens: ['takeaway', 'cashier', 'manager'], point_id: null, profile_version: 1, needs_review: false, paired_at: NOW - 86_400_000, paired_by_name: 'Arif', last_seen_at: NOW, revoked_at: null, revoked_by_name: null, revoked_reason: null, active_session: { session_id: 'SS1', kind: 'staff', staff_id: 'S_CASH', display_name: 'Cashier' } },
    { device_id: 'D2', device_name: 'Degh', device_type: 'kds', station_id: 'DG', owner_staff_id: null, owner_name: null, access: null, people: [], screens: [], point_id: null, profile_version: null, needs_review: false, paired_at: NOW - 86_400_000, paired_by_name: 'Arif', last_seen_at: NOW - 360_000, revoked_at: null, revoked_by_name: null, revoked_reason: null, active_session: { session_id: 'SS2', kind: 'station', staff_id: null, display_name: null } },
    { device_id: 'D3', device_name: "Bilal's phone", device_type: 'phone', station_id: null, owner_staff_id: 'S_WAIT', owner_name: 'Bilal', access: 'listed', people: [{ staff_id: 'S_WAIT', display_name: 'Bilal' }], screens: ['dine_in'], point_id: null, profile_version: 2, needs_review: true, paired_at: NOW, paired_by_name: 'Imran', last_seen_at: NOW - 10_800_000, revoked_at: null, revoked_by_name: null, revoked_reason: null, active_session: null },
  ],
  pending_requests: [{ request_id: 'RQ1', device_name: 'New screen', hardware_hint: 'tablet', created_at: NOW }],
  admin_warning: null,
  staff: [{ staff_id: 'S_WAIT', display_name: 'Bilal' }],
};
const SESSIONS = {
  sessions: [
    { session_id: 'SA', kind: 'admin', staff_id: 'S_MGR', display_name: 'Imran', station_id: null, device_id: 'D1', device_name: 'Counter 1', started_at: NOW - 3_600_000, last_activity_at: NOW, idle_ttl_ms: 3_600_000 },
    { session_id: 'SS1', kind: 'staff', staff_id: 'S_CASH', display_name: 'Cashier', station_id: null, device_id: 'D1', device_name: 'Counter 1', started_at: NOW - 600_000, last_activity_at: NOW - 240_000, idle_ttl_ms: 300_000 },
    { session_id: 'SS2', kind: 'station', staff_id: null, display_name: null, station_id: 'DG', device_id: 'D2', device_name: 'Degh', started_at: NOW - 600_000, last_activity_at: NOW, idle_ttl_ms: null },
  ],
};
const LOCKOUTS = {
  staff: [{ staff_id: 'S_WAIT', display_name: 'Bilal', locked_until: NOW + 840_000 }],
  devices: [{ device_id: 'D9', device_name: 'Counter 2', locked_until: NOW + 540_000 }],
  ips: [],
};
const STAFF = { staff: [{ staff_id: 'S_WAIT', display_name: 'Bilal', role_names: ['Waiter'], phone_count: 1 }, { staff_id: 'S_ALI', display_name: 'Ali', role_names: ['Waiter'], phone_count: 0 }] };
const STATIONS = { stations: [{ station_id: 'DG', name: 'Degh', location_label: null, category_names: [] }] };

interface Hub {
  sent: Array<{ url: string; body: Record<string, unknown> }>;
  down: boolean;
  answers: Record<string, () => unknown>;
  queried: string[];
}

function fakeHub(): Hub & { fetch: (url: string, init?: unknown) => Promise<unknown> } {
  const hub: Hub = { sent: [], down: false, answers: {}, queried: [] };
  const data: Record<string, unknown> = {
    '/admin/queries/devices': DEVICES,
    '/admin/queries/devices?include_revoked=true': DEVICES,
    '/admin/queries/sessions': SESSIONS,
    '/admin/queries/lockouts': LOCKOUTS,
    '/admin/queries/staff': STAFF,
    '/admin/queries/stations': STATIONS,
    '/admin/queries/kds-config': { points: [{ point_id: 'P1', name: 'Main pass', is_archived: false }] },
  };
  return Object.assign(hub, {
    fetch: (url: string, init?: unknown) => {
      if (hub.down) return Promise.reject(new TypeError('down'));
      const request = init as { method?: string; body?: string; headers?: Record<string, string> } | undefined;
      if (url === '/health') return Promise.resolve(jsonResponse(200, {}));
      // 10 §4.2, §8 (AD-4): the admin twin of GET /backup/status; unanswered here → no banner (an older hub)
      if (url === '/admin/backup/status') {
        expect(request?.headers?.['x-admin-session']).toBe('adm');
        hub.queried.push(url);
        const answer = hub.answers[url];
        return Promise.resolve(answer ? answer() : jsonResponse(404, { error: { code: 'NOT_FOUND' } }));
      }
      if (url.startsWith('/admin/queries/')) {
        expect(request?.headers?.['x-admin-session']).toBe('adm');
        hub.queried.push(url);
        const answer = hub.answers[url];
        if (answer) return Promise.resolve(answer());
        return Promise.resolve(jsonResponse(200, { data: data[url] }));
      }
      if (url === '/admin/owner-sync/reset') {
        // 07 §6.2: no body
        expect(request?.method).toBe('POST');
        expect(request?.headers?.['x-admin-session']).toBe('adm');
        hub.sent.push({ url, body: {} });
        const answer = hub.answers[url];
        return Promise.resolve(answer ? answer() : jsonResponse(200, { data: { generation: 2 } }));
      }
      if (url.startsWith('/admin/commands/')) {
        const body = JSON.parse(request!.body!) as Record<string, unknown>;
        hub.sent.push({ url, body });
        const answer = hub.answers[url];
        return Promise.resolve(answer ? answer() : jsonResponse(200, { data: { result: {} } }));
      }
      throw new Error(`unexpected ${url}`);
    },
  });
}

const SESSION = { admin_session_token: 'adm', admin_staff_id: 'S_MGR', admin_name: 'Imran', admin_permissions: JSON.stringify({ 'manage-devices': true, 'manage-staff': true }) };
const STORE = { token: 'tablet-token', device_id: 'D1' };

function byText(page: PageSandbox, text: string, root?: StubElement): StubElement | undefined {
  return page.findAll((el) => el.textContent === text || (el.tagName !== '#text' && el.children.some((c) => c.tagName === '#text' && c.textContent === text)), root ?? page.body)[0];
}

function all(page: PageSandbox): string {
  return `${textOf(page.screen)} ${textOf(page.body)}`;
}

describe('hub admin page (M86)', () => {
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
  });

  it('[00 §10 #142] GET /admin without credentials → 200 HTML with no token; a guest IP → 403; the script signs in via /admin/auth and calls only §6.7, §6.14–§6.18c', async () => {
    const hub = await open();
    const page = await hub.app.inject({ method: 'GET', url: '/admin' });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.body).not.toMatch(/Bearer [A-Za-z0-9_-]{20,}/);
    expect(page.body).toContain("call('/admin/auth'");
    const guest = await hub.app.inject({ method: 'GET', url: '/admin', remoteAddress: '192.168.20.7' });
    expect(guest.statusCode).toBe(403);
    const script = page.body.slice(page.body.indexOf('<script>'));
    const urls = new Set([...script.matchAll(/'(\/(?:admin|auth|queries|commands)[a-z/_-]*)/g)].map((m) => m[1]));
    // 00 v1.9.2 (Q-43): plus 03b's kds-config and 03c's print-queue for the two home tiles, and the two pages' links
    // 07 §8: plus the Owner view page, its owner-sync-status tile and the Reset owner sync route
    // ⚠️ Changed by 00 v1.21 (HP-6, QA28 #43): + /admin/queries/admin-session (re-read with every list load)
    // ⚠️ Changed by 13 v1.0 (00 HPA row H-2): + the Backfill customers page link
    // 10 §8 A25 (task 13): + /admin/queries/hub-addresses (Change hub address)
    // 10 §8 A23 (task 9): + print-key-card and 03c's print-config (the key card's printer choice)
    // 10 §8 A22a, row B-2: + /admin/backup/status (the backup state banner, AD-4's admin twin)
    // 10 §8 A24e (task 10b): + /admin/queries/restore-hold and confirm-restore
    expect([...urls].sort()).toEqual(['/admin/approve', '/admin/auth', '/admin/auth/logout', '/admin/backup/status', '/admin/commands/', '/admin/commands/print-key-card', '/admin/customers/backfill/', '/admin/fiscal/', '/admin/food-cost/', '/admin/kitchen-screens/', '/admin/login-roster', '/admin/owner-sync/reset', '/admin/owner/', '/admin/printers/', '/admin/queries/admin-session', '/admin/queries/devices', '/admin/queries/hub-addresses', '/admin/queries/kds-config', '/admin/queries/lockouts', '/admin/queries/owner-sync-status', '/admin/queries/print-config', '/admin/queries/print-queue', '/admin/queries/restore-hold', '/admin/queries/sessions', '/admin/queries/staff', '/admin/queries/stations', '/admin/recovery-link', '/admin/stock/', '/admin/table-cards/']); // 02q R12-3: + the Table cards page link
    // ⚠️ Changed by 05a v1.0.14 (HA-7): plus set-device-profile (the admin Edit view)
    expect([...script.matchAll(/command\('([a-z-]+)'/g)].map((m) => m[1]).sort()).toEqual(['clear-pin-lockout', 'confirm-key-card', 'confirm-restore', 'force-logout-session', 'revoke-device', 'set-device-profile', 'set-hub-address']); // 10 A25: + set-hub-address; 10 A23: + confirm-key-card
  });

  it('[00 §8.2 M86] home: counts, kitchen screen not seen for 6 min, lockout chip; read-only admin gets no Approve; no Add a phone / Add a tablet (05a H-1)', async () => {
    const source = await html();
    const hub = fakeHub();
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch });
    const text = textOf(page.screen);
    expect(text).toContain(EN['admin.tile_devices'].replace('{n}', '3'));
    expect(text).toContain(EN['admin.not_seen_chip'].replace('{name}', 'Degh').replace('{n}', '6'));
    expect(text).toContain(EN['admin.tile_sessions'].replace('{n}', '3'));
    expect(text).toContain(EN['admin.locked_many'].replace('{n}', '2'));
    expect(text).toContain(EN['devices.approve']);
    // 05a H-1: no Add a phone / Add a tablet tile; every device pairs by request (Approve).
    expect(text).not.toContain('Add a phone for staff' /* was EN['admin.tile_add_phone_title'], removed by 05a H-1 */);
    expect(text).not.toContain('Add a shared tablet' /* was EN['admin.tile_add_tablet_title'], removed by 05a H-1 */);
    expect(text).toContain('Imran');
    // Pulse 00-S20: one big number per tile, no Other-jobs tile grid, "Branch hub · {host}" in the side-nav foot.
    const nums = page.findAll((el) => el.className === 'pos-tile__num').map((el) => el.textContent);
    expect(nums).toEqual(['3', '2', '3']);
    expect(text).not.toContain(EN['admin.tile_stock']);
    const foot = page.findAll((el) => el.className === 'pos-sidenav__foot')[0]!;
    expect(textOf(foot)).toContain(EN['admin.branch_line'].split('{host}')[0]!.trim());
    expect(textOf(foot)).toContain('Imran');
    expect(page.findAll((el) => el.className === 'pos-sidenav__foot').length).toBe(1);

    const viewer = await runPage(source, { store: STORE, session: { ...SESSION, admin_permissions: JSON.stringify({ 'manage-devices': false, 'manage-staff': false }) }, fetch: fakeHub().fetch });
    expect(textOf(viewer.screen)).not.toContain(EN['devices.approve']);
    expect(textOf(viewer.screen)).not.toContain('Add a phone for staff' /* was EN['admin.tile_add_phone_title'], removed by 05a H-1 */);
    // 05a H-1: the Devices view offers Approve only; #add-phone / #add-tablet open home.
    const list = textOf((await runPage(source, { store: STORE, session: SESSION, fetch: fakeHub().fetch, hash: '#devices' })).screen);
    expect(list).toContain(EN['devices.approve']);
    expect(list).not.toContain('Add a phone' /* was EN['devices.add_phone'], removed by 05a H-1 */);
    expect(list).not.toContain('Add a tablet' /* was EN['devices.add_tablet'], removed by 05a H-1 */);
    for (const hash of ['#add-phone', '#add-tablet']) {
      const gone = textOf((await runPage(source, { store: STORE, session: SESSION, fetch: fakeHub().fetch, hash })).screen);
      expect(gone, hash).toContain(EN['admin.tile_devices'].replace('{n}', '3'));
      expect(gone, hash).not.toContain('Make QR' /* was EN['addphone.make_qr'], removed by 05a H-1 */);
    }
  });

  it('[05a v1.0.14 HA-11] (QA28 #17) a phone without an owner shows its profile people or "everyone", never "Phone · — only"', async () => {
    const source = await html();
    const hub = fakeHub();
    const base = DEVICES.devices.find((d) => d.device_id === 'D3')!;
    const phones = [
      { ...base, device_id: 'P1', device_name: 'Shared phone', owner_staff_id: null, owner_name: null, access: 'everyone', people: [] },
      { ...base, device_id: 'P2', device_name: 'Floor phone', owner_staff_id: null, owner_name: null, access: 'listed', people: [{ staff_id: 'S_WAIT', display_name: 'Bilal' }, { staff_id: 'S_ALI', display_name: 'Ali' }] },
    ];
    hub.answers['/admin/queries/devices'] = () => jsonResponse(200, { data: { ...DEVICES, devices: [...DEVICES.devices.filter((d) => d.device_type !== 'phone'), ...phones] } });
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch, hash: '#devices' });
    const text = textOf(page.screen);
    expect(text).toContain('Phone · everyone');
    expect(text).toContain('Phone · Bilal, Ali only');
    expect(text).not.toContain('— only');
  });

  it('[00 §8.2 M86] screens and phones: grouped list, this screen, not-seen chip, owner; Remove asks for a reason, sends RevokeDevice and shows the result; read-only hides Remove', async () => {
    const source = await html();
    const hub = fakeHub();
    hub.answers['/admin/commands/revoke-device'] = () => jsonResponse(200, { data: { result: { device_id: 'D3', revoked_at: NOW, already_revoked: false } } });
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch, hash: '#devices' });
    const text = textOf(page.screen);
    for (const key of ['devices.group_cashier', 'devices.group_kitchen', 'devices.group_phone', 'devices.this_screen']) expect(text).toContain(EN[key as keyof typeof EN]);
    expect(text).toContain(EN['devices.not_seen'].replace('{n}', '6'));
    expect(text).toContain(EN['devices.type_kds'].replace('{station}', 'Degh'));
    // ⚠️ Changed by 05a v1.0.14 (HA-11, QA28 #17): the kind line is deviceKindLine from the profile's people
    expect(text).toContain('Phone · Bilal only');
    expect(text).toContain(EN['devices.seen_hour'].replace('{n}', '3'));
    // Pulse 00-S16: 4 columns; paired details and Remove moved into the row's ⋯ menu.
    expect(text).not.toContain(EN['devices.col_paired']);
    expect(byText(page, EN['devices.remove'], page.screen)).toBeUndefined();
    const row = page.find('device_D3')!;
    const more = page.find('more_D3', row)!;
    expect(more.getAttribute('aria-label')).toBe(EN['devices.more'].replace('{name}', "Bilal's phone"));
    await page.click(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    const [pairedHead, pairedTail] = EN['devices.menu_paired'].split('{date}');
    expect(textOf(row)).toContain(pairedHead! + EN['devices.today'].split('{time}')[0]);
    expect(textOf(row)).toContain(pairedTail!.replace('{name}', 'Imran'));
    // 05a §6.8: the menu says who can sign in and the screens (no more one-line source shim)
    expect(textOf(row)).toContain(`${EN['devices.access_listed'].replace('{names}', 'Bilal')} · ${EN['screen.dine_in']}`);
    await page.click(page.find('remove_D3', row)!);
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(page.findAll((el) => el.className.split(' ').includes('pos-menu'), row)).toHaveLength(0);
    expect(textOf(page.body)).toContain(EN['devices.remove_title'].replace('{name}', "Bilal's phone"));
    page.find('remove_reason', page.body)!.value = ' Lost ';
    await page.click(page.find('dialog_confirm', page.body)!);
    expect(hub.sent[0]).toMatchObject({ url: '/admin/commands/revoke-device', body: { command_type: 'RevokeDevice', tenant_id: 'tenant-a', branch_id: 'branch-1', actor_id: 'S_MGR', device_id: 'D1', payload: { device_id: 'D3', reason: 'Lost' } } });
    expect(page.findAll((el) => el.className === 'pos-scrim', page.body)).toHaveLength(0);
    expect(textOf(page.screen)).toContain(EN['devices.removed'].replace('{name}', "Bilal's phone"));

    const viewer = await runPage(source, { store: STORE, session: { ...SESSION, admin_permissions: JSON.stringify({ 'manage-devices': false, 'manage-staff': true }) }, fetch: fakeHub().fetch, hash: '#devices' });
    expect(textOf(viewer.screen)).toContain(EN['devices.read_only']);
    expect(byText(viewer, EN['devices.remove'], viewer.screen)).toBeUndefined();
    expect(viewer.findAll((el) => el.className === 'pos-more')).toHaveLength(0);
  });

  // ⚠️ 12r QA R-15 (12r §3.9): it warns, it does not stop
  it('[12r R-15] Remove a rider phone: the orders on the road are read fresh and named, Remove still works; none → no warning', async () => {
    const source = await html();
    const hub = fakeHub();
    const phone = { ...DEVICES.devices.find((d) => d.device_id === 'D3')!, device_id: 'D9', device_name: 'Rider phone 1', device_type: 'rider', screens: [], people: [{ staff_id: 'A', display_name: 'Owais' }, { staff_id: 'B', display_name: 'Kashif' }] };
    let out: Array<{ name: string; orders: string[] }> = [];
    hub.answers['/admin/queries/devices'] = () => jsonResponse(200, { data: { ...DEVICES, devices: [...DEVICES.devices, { ...phone, out }] } });
    hub.answers['/admin/commands/revoke-device'] = () => jsonResponse(200, { data: { result: { device_id: 'D9', revoked_at: NOW, already_revoked: false } } });
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch, hash: '#devices' });
    const open = async () => {
      const row = page.find('device_D9')!;
      await page.click(page.find('more_D9', row)!);
      await page.click(page.find('remove_D9', row)!);
    };
    await open();
    expect(textOf(page.body)).not.toContain('Settle first');
    await page.click(byText(page, EN['common.cancel'], page.body)!);
    out = [{ name: 'Owais', orders: ['D80', 'D81'] }, { name: 'Kashif', orders: ['D82'] }]; // sent after the page was opened
    await open();
    expect(textOf(page.body)).toContain('D80, D81 are out with Owais. Settle first.');
    expect(textOf(page.body)).toContain('D82 is out with Kashif. Settle first.');
    await page.click(page.find('dialog_confirm', page.body)!);
    expect(hub.sent[0]).toMatchObject({ url: '/admin/commands/revoke-device', body: { payload: { device_id: 'D9' } } });
  });

  it('[00 §8.2 M86] screens and phones: the row menu closes on Escape with focus back on ⋯, arrow keys move between items; offline keeps the menu but Remove is off', async () => {
    const source = await html();
    const hub = fakeHub();
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch, hash: '#devices' });
    const row = page.find('device_D2')!;
    const more = page.find('more_D2', row)!;
    await page.click(more);
    const menu = page.findAll((el) => el.className.split(' ').includes('pos-menu'), row)[0]!;
    expect(menu.getAttribute('role')).toBe('menu');
    const remove = page.find('remove_D2', menu)!;
    expect(remove.getAttribute('role')).toBe('menuitem');
    expect(textOf(remove)).toBe(EN['devices.menu_remove'].replace('{name}', 'Degh'));
    expect(page.active).toBe(remove);
    menu.listeners.keydown!({ key: 'ArrowDown', preventDefault() {} });
    expect(page.active).toBe(remove);
    menu.listeners.keydown!({ key: 'Escape', preventDefault() {} });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(page.active).toBe(more);
    expect(page.findAll((el) => el.className.split(' ').includes('pos-menu'), row)).toHaveLength(0);

    hub.down = true;
    await page.click(page.find('tab_removed')!);
    await page.click(page.find('tab_in_use')!);
    expect(all(page)).toContain(EN['admin.offline']);
    const offlineMore = page.find('more_D2')!;
    await page.click(offlineMore);
    const off = page.find('remove_D2')!;
    expect(off.disabled).toBe(true);
    await page.click(off);
    expect(textOf(page.body)).not.toContain(EN['devices.remove_title'].replace('{name}', 'Degh'));
  });

  it('[00 §8.2 M86] screens and phones: In use / Removed filter replaces the switch; Removed refetches with include_revoked and lists only removed rows with their reason', async () => {
    const source = await html();
    const urls: string[] = [];
    const hub = fakeHub();
    const removed = { ...DEVICES.devices[0]!, device_id: 'D7', device_name: 'Tablet 3', device_type: 'tablet', revoked_at: NOW - 86_400_000 * 3, revoked_by_name: 'Imran', revoked_reason: 'Lost on the family hall floor', active_session: null };
    const fetch = (url: string, init?: unknown): Promise<unknown> => {
      urls.push(url);
      if (url === '/admin/queries/devices?include_revoked=true') return Promise.resolve(jsonResponse(200, { data: { devices: [...DEVICES.devices, removed] } }));
      return hub.fetch(url, init);
    };
    const page = await runPage(source, { store: STORE, session: SESSION, fetch, hash: '#devices' });
    expect(textOf(page.screen)).not.toContain(EN['devices.show_removed']);
    const inUse = page.find('tab_in_use')!;
    expect(inUse.getAttribute('aria-pressed')).toBe('true');
    expect(textOf(inUse)).toBe(`${EN['devices.tab_in_use']}   3`);
    await page.click(page.find('tab_removed')!);
    expect(urls).toContain('/admin/queries/devices?include_revoked=true');
    expect(page.find('tab_removed')!.getAttribute('aria-pressed')).toBe('true');
    expect(textOf(page.find('tab_removed'))).toContain('1');
    const text = textOf(page.screen);
    expect(text).toContain('Tablet 3');
    expect(text).toContain('Lost on the family hall floor');
    expect(page.find('device_D1')).toBeUndefined();
    expect(page.find('more_D7')).toBeUndefined();
  });

  it('[00 §8.2 M86] signed in now: kinds, idle rules, warn when about to sign out, no Log out on own row; Log out confirms and sends ForceLogoutSession; already_ended says so', async () => {
    const source = await html();
    const hub = fakeHub();
    hub.answers['/admin/commands/force-logout-session'] = () => jsonResponse(200, { data: { result: { session_id: 'SS2', ended_at: NOW, already_ended: true } } });
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch, hash: '#sessions' });
    const text = textOf(page.screen);
    // Pulse 00-S18: the sub-line is the kind only; the idle rule and "since" left the row, the warn stays.
    expect(text).not.toContain(EN['sessions.idle_rule_h'].replace('{n}', '1'));
    expect(text).not.toContain(EN['sessions.stays_on']);
    expect(text).not.toContain('since');
    expect(textOf(page.find('session_SS1'))).toContain(EN['sessions.kind_staff']);
    expect(textOf(page.find('session_SS2'))).toContain(EN['sessions.kind_station']);
    expect(text).toContain(EN['sessions.idle_soon'].replace('{n}', '1'));
    expect(text).toContain(EN['sessions.you']);
    const logOut = byText(page, EN['sessions.log_out'], page.find('session_SS1'))!;
    expect(logOut.className.split(' ')).toContain('pos-btn--danger');
    expect(byText(page, EN['sessions.log_out'], page.find('session_SA'))).toBeUndefined();
    await page.click(byText(page, EN['sessions.log_out'], page.find('session_SS2'))!);
    expect(textOf(page.body)).toContain(EN['sessions.end_kds_title'].replace('{station}', 'Degh'));
    expect(page.find('dialog_confirm', page.body)!.className.split(' ')).toContain('pos-btn--danger');
    await page.click(page.find('dialog_confirm', page.body)!);
    expect(hub.sent[0]!.body).toMatchObject({ command_type: 'ForceLogoutSession', payload: { session_id: 'SS2' } });
    expect(textOf(page.screen)).toContain(EN['sessions.already_ended']);
  });

  it('[00 §8.2 M86] locked out: people, screens, addresses (empty section says so); Unlock confirms and sends ClearPinLockout; offline keeps the list and disables Unlock', async () => {
    const source = await html();
    const hub = fakeHub();
    hub.answers['/admin/commands/clear-pin-lockout'] = () => jsonResponse(200, { data: { result: { subject_type: 'staff', subject_id: 'S_WAIT', cleared: true } } });
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch, hash: '#lockouts' });
    const text = textOf(page.screen);
    expect(text).toContain('Bilal');
    expect(text.replace(/\s+/g, ' ')).toContain(EN['staff.locked_min'].replace('{min}', '14'));
    // Pulse 00-S19: people first; screens and addresses behind one disclosure row with their count.
    expect(text).not.toContain('Counter 2');
    const more = page.find('lockouts_more')!;
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(textOf(more).replace(/\s+/g, ' ')).toContain(EN['lockouts.more_toggle'].replace('{n}', '1'));
    await page.click(more);
    expect(page.find('lockouts_more')).toBeUndefined();
    expect(textOf(page.screen)).toContain('Counter 2');
    expect(textOf(page.screen)).toContain(EN['lockouts.none_ip']);
    await page.click(byText(page, EN['lockouts.unlock'], page.find('lockout_staff_S_WAIT'))!);
    expect(textOf(page.body)).toContain(EN['lockouts.confirm_title'].replace('{name}', 'Bilal'));
    await page.click(page.find('dialog_confirm', page.body)!);
    expect(hub.sent[0]!.body).toMatchObject({ command_type: 'ClearPinLockout', payload: { subject_type: 'staff', subject_id: 'S_WAIT' } });
    expect(textOf(page.screen)).toContain(EN['lockouts.unlocked'].replace('{name}', 'Bilal'));

    hub.down = true;
    await page.click(byText(page, EN['admin.refresh'], page.screen)!);
    expect(all(page)).toContain(EN['admin.offline']);
    expect(textOf(page.screen)).toContain('Bilal');
    expect(byText(page, EN['lockouts.unlock'], page.screen)).toBeUndefined();
    hub.down = false;
    for (let i = 0; i < 5 && textOf(page.screen).includes(EN['admin.offline']); i += 1) await page.advance();
    expect(textOf(page.screen)).not.toContain(EN['admin.offline']);
  });

  it('[00 §8.4 F05] hub busy after a command: one silent retry after retry_after_ms (same command_id), then "Hub busy, try again." whose Try again waits retry_after_ms and repeats the same command_id', async () => {
    const source = await html();
    const hub = fakeHub();
    let busy = true;
    hub.answers['/admin/commands/clear-pin-lockout'] = () =>
      busy ? jsonResponse(503, { error: { code: 'SERVICE_UNAVAILABLE', details: { retry_after_ms: 1500 } } }) : jsonResponse(200, { data: { result: { cleared: true } } });
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch, hash: '#lockouts' });
    await page.click(byText(page, EN['lockouts.unlock'], page.find('lockout_staff_S_WAIT'))!);
    await page.click(page.find('dialog_confirm', page.body)!);
    // First 503: no banner yet, the retry waits retry_after_ms.
    expect(hub.sent).toHaveLength(1);
    expect(textOf(page.screen)).not.toContain(EN['global.busy']);
    expect(page.delays).toContain(1500);
    await page.advance();
    expect(hub.sent).toHaveLength(2);
    expect(hub.sent[1]!.body.command_id).toBe(hub.sent[0]!.body.command_id);
    // Second 503: the F05 banner.
    expect(textOf(page.screen)).toContain(EN['global.busy']);
    expect(textOf(page.screen)).toContain(EN['global.busy_small']);
    const again = byText(page, EN['global.try_again'], page.screen)!;
    expect(again.disabled).toBe(true);
    while (again.disabled && (await page.advance()));
    expect(again.disabled).toBe(false);
    busy = false;
    await page.click(again);
    expect(hub.sent).toHaveLength(3);
    expect(hub.sent[2]!.body.command_id).toBe(hub.sent[0]!.body.command_id);
    expect(textOf(page.screen)).not.toContain(EN['global.busy']);
    expect(textOf(page.screen)).toContain(EN['lockouts.unlocked'].replace('{name}', 'Bilal'));
  });

  it('[00 §8.4 F01] nothing loaded and the hub does not answer: the full hub-down state in the content region', async () => {
    const source = await html();
    const hub = fakeHub();
    hub.down = true;
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch, hash: '#devices' });
    expect(textOf(page.screen)).toContain(EN['global.hub_down_title']);
    expect(textOf(page.screen)).toContain(EN['global.hub_down_body']);
    hub.down = false;
    for (let i = 0; i < 5 && textOf(page.screen).includes(EN['global.hub_down_title']); i += 1) await page.advance();
    expect(textOf(page.screen)).toContain(EN['devices.group_cashier']);
  });

  it('[00 §8.2 M86] no admin session → the shared sign-in; no device token and no bootstrap session → can\'t approve here', async () => {
    const source = await html();
    const roster = { data: { staff: [{ staff_id: 'S_MGR', display_name: 'Imran', locked_until: null }] } };
    const page = await runPage(source, { store: STORE, fetch: (url) => (url === '/admin/login-roster' ? Promise.resolve(jsonResponse(200, roster)) : Promise.reject(new Error(url))) });
    expect(textOf(page.screen)).toContain(EN['approve.who']);
    expect(page.findAll((el) => el.className.split(' ').includes('pos-pin__key'), page.screen).length).toBe(12);
    // 05a v1.0.14 HA-11 (QA28 #10): one dot per digit typed (was 4 empty dots for a 6-digit PIN)
    const dots = () => page.findAll((el) => el.className.split(' ').includes('pos-pin__dot'), page.screen).length;
    const key = (label: string) => page.findAll((el) => el.className.split(' ').includes('pos-pin__key') && el.textContent === label, page.screen)[0]!;
    expect(dots()).toBe(0);
    for (const [n, digit] of ['1', '2', '3', '4', '5'].entries()) {
      await page.click(key(digit));
      expect(dots()).toBe(n + 1);
    }
    // ⚠️ Changed by 00 v1.21 (HP-5): a tab with no device token says where hub admin opens (never F02)
    const stranger = await runPage(source, { fetch: () => Promise.reject(new Error('no request expected')) });
    expect(textOf(stranger.body)).toContain(EN['admin.not_here_title']);
    expect(textOf(stranger.body)).toContain(EN['admin.ended_no_device']);
    expect(textOf(stranger.body)).not.toContain(EN['global.repair_title']);
  });

  // 00 v1.21 HP-5 (QA28 #75): an ended admin session says why and how to sign in again; never "must be paired again".
  // 05a v1.0.14 HA-6, 00 v1.21 HP-2: on the hub machine (localhost) a tab with no device token claims the Hub console
  // and goes straight to the PIN sign-in; on a LAN address it does not ask.
  it('[05a v1.0.14 HA-6] no device token on localhost → POST /pair/console, the token is stored, then the sign-in', async () => {
    const source = await html();
    const roster = { data: { staff: [{ staff_id: 'S_MGR', display_name: 'Imran', locked_until: null }], recovery_available: false } };
    const asked: Array<{ url: string; auth?: string }> = [];
    const fetch = (url: string, init?: unknown) => {
      asked.push({ url, auth: ((init ?? {}) as { headers?: Record<string, string> }).headers?.authorization });
      if (url === '/pair/console') return Promise.resolve(jsonResponse(200, { data: { device_id: 'D_CONSOLE', device_token: 'CONSOLE_TOKEN', device_type: 'cashier_kiosk' } }));
      if (url === '/admin/login-roster') return Promise.resolve(jsonResponse(200, roster));
      return Promise.reject(new Error(url));
    };
    const page = await runPage(source, { hostname: 'localhost', fetch });
    expect(asked[0]!.url).toBe('/pair/console');
    expect(asked.find((a) => a.url === '/admin/login-roster')?.auth).toBe('Bearer CONSOLE_TOKEN');
    expect(page.store.get('token')).toBe('CONSOLE_TOKEN');
    expect(textOf(page.screen)).toContain(EN['approve.who']);
    const lan = await runPage(source, { fetch: () => Promise.reject(new Error('no request expected')) });
    expect(textOf(lan.body)).toContain(EN['admin.not_here_title']);
  });

  it('[00 v1.21 HP-5] idle 401 → the sign-in says "ended after 3 min without use"; ended → "signed out"; the sign-in card says the shared timeout', async () => {
    const source = await html();
    const roster = { data: { staff: [{ staff_id: 'S_MGR', display_name: 'Imran', locked_until: null }], recovery_available: false } };
    for (const [reason, line] of [['idle', 'Your admin session ended after 3 min without use. Sign in again with your PIN.'], ['ended', EN['admin.ended_signed_out']]] as const) {
      const page = await runPage(source, {
        store: STORE,
        session: { ...SESSION, admin_idle_ttl_ms: '180000' },
        hash: '#devices',
        fetch: (url) =>
          url === '/admin/login-roster'
            ? Promise.resolve(jsonResponse(200, roster))
            : Promise.resolve(jsonResponse(401, { error: { code: 'ADMIN_SESSION_REQUIRED', details: { reason } } })),
      });
      expect(textOf(page.screen)).toContain(line);
      expect(textOf(page.screen)).toContain(EN['admin.shared_note']);
      expect(textOf(page.body)).not.toContain('paired again');
    }
  });

  it('[00 v1.21 HP-5] a first-admin (bootstrap) tab whose session ended says to open Hub admin on a paired screen, not F02', async () => {
    const source = await html();
    const page = await runPage(source, {
      session: { ...SESSION, admin_bootstrap: '1' },
      hash: '#devices',
      fetch: (url) => (url === '/admin/login-roster' ? Promise.reject(new Error('no roster without a device')) : Promise.resolve(jsonResponse(401, { error: { code: 'ADMIN_SESSION_REQUIRED', details: { reason: 'idle' } } }))),
    });
    expect(textOf(page.body)).toContain(EN['admin.ended_no_device']);
    expect(textOf(page.body)).not.toContain('paired again');
  });

  it('[05a v1.0.14 HA-3] the side nav shows the session\'s own timeout, as /admin/auth returned it (shown = stored)', async () => {
    const source = await html();
    const hub = fakeHub();
    const page = await runPage(source, { store: STORE, session: { ...SESSION, admin_idle_ttl_ms: '180000' }, fetch: hub.fetch, hash: '#devices' });
    const note = page.findAll((el) => el.dataset?.adminIdle !== undefined, page.screen)[0];
    expect(note?.dataset.adminIdle).toBe('180000');
    expect(textOf(note!)).toBe('Signs out after 3 min without use');
  });
});

// ------------------------------------------------------------------------------------------- 00 v1.9.2 §8.2 (HK5)

describe('hub admin page: kitchen screens and printers entries (00 v1.9.2 §8.2, M86; Q-43)', () => {
  const builds: string[] = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
    for (const dir of builds.splice(0)) rmSync(dir, { recursive: true, force: true });
    dist.kitchen = '/nonexistent/admin-kitchen-screens/';
    dist.printers = '/nonexistent/admin-printers/';
    dist.fiscal = '/nonexistent/admin-fiscal/';
    dist.foodCost = '/nonexistent/admin-food-cost/';
    dist.ownerView = '/nonexistent/admin-owner/';
    dist.customers = '/nonexistent/admin-customers/';
    dist.tableCards = '/nonexistent/admin-table-cards/';
  });
  function build(): string {
    const dir = mkdtempSync(join(tmpdir(), 'admin-entry-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html>');
    builds.push(dir);
    return dir;
  }
  const KDS_CONFIG = {
    stations: [
      { station_id: 'TN', name: 'Tandoor', screens: [{ device_id: 'K1', name: 'Tandoor 1', lane_label: null, state: 'connected' }, { device_id: 'K2', name: 'Tandoor 2', lane_label: null, state: 'offline' }] },
      { station_id: 'DG', name: 'Degh', screens: [{ device_id: 'K3', name: 'Degh', lane_label: null, state: 'connected' }] },
    ],
    pass_tablets: [{ device_id: 'T1', name: 'Pass', point_id: 'P1', state: 'connected' }, { device_id: 'T2', name: 'Pass 2', point_id: 'P1', state: 'offline' }],
    warnings: [{ station_id: 'TN', kind: 'dark' }],
  };
  const PRINT_QUEUE = {
    printers: [
      { printer_id: 'PR1', name: 'Degh printer', status: 'clean', waiting: 2, suspect: 0, head_error: null, last_ack_at: null },
      { printer_id: 'PR2', name: 'Tandoor printer', status: 'paper_out', waiting: 7, suspect: 0, head_error: null, last_ack_at: null },
    ],
    jobs: [],
    no_printer: 0,
  };
  const TABLET = { device_id: 'D4', device_name: 'Pass tablet', device_type: 'tablet', station_id: null, owner_staff_id: null, owner_name: null, access: 'everyone', people: [], screens: ['pass'], point_id: 'P1', profile_version: 1, needs_review: false, paired_at: NOW, paired_by_name: 'Arif', last_seen_at: NOW, revoked_at: null, revoked_by_name: null, revoked_reason: null, active_session: null };
  const sideNav = (page: PageSandbox) => page.findAll((el) => el.className === 'pos-sidenav')[0]!;
  const tileOf = (page: PageSandbox, href: string) => page.findAll((el) => el.className === 'pos-tile' && el.href === href)[0];

  // 00 v1.21 HP-6 (QA28 #43): a role change shows on the next list load, without a new sign-in
  it('[00 v1.21 HP-6] each list load re-reads /admin/queries/admin-session: a manage-devices grant shows Kitchen screens without a new sign-in', async () => {
    dist.kitchen = build();
    dist.printers = build();
    const source = await html();
    const hub = fakeHub();
    hub.answers['/admin/queries/admin-session'] = () =>
      jsonResponse(200, { data: { staff_id: 'S_MGR', display_name: 'Imran', idle_ttl_ms: 180_000, permissions: { 'manage-devices': true, 'manage-staff': true } } });
    const before = { ...SESSION, admin_permissions: JSON.stringify({ 'manage-staff': true }) };
    const page = await runPage(source, { store: STORE, session: before, fetch: hub.fetch });
    await page.settle();
    expect(hub.queried).toContain('/admin/queries/admin-session');
    expect(JSON.parse(page.session.get('admin_permissions')!)).toMatchObject({ 'manage-devices': true });
    const navLinks = page.findAll((el) => el.tagName === 'a' && el.className === 'pos-sidenav__item', sideNav(page)).map((el) => el.href);
    expect(navLinks).toContain('/admin/kitchen-screens/');
  });

  it('[00 §10 #165] with manage-devices the side-nav and home show Kitchen screens and Printers, each tile reads its query once on open; 404 / 403 → no status line; without manage-devices nothing', async () => {
    dist.kitchen = build();
    dist.printers = build();
    const source = await html();
    const hub = fakeHub();
    hub.answers['/admin/queries/kds-config'] = () => jsonResponse(200, { data: KDS_CONFIG });
    hub.answers['/admin/queries/print-queue'] = () => jsonResponse(200, { data: PRINT_QUEUE });
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch });
    const nav = sideNav(page);
    const navLinks = page.findAll((el) => el.tagName === 'a' && el.className === 'pos-sidenav__item', nav).map((el) => [el.href, textOf(el)]);
    expect(navLinks).toContainEqual(['/admin/kitchen-screens/', EN['admin.nav_kitchen_screens']]);
    expect(navLinks).toContainEqual(['/admin/printers/', EN['admin.nav_printers']]);
    expect(textOf(nav)).toContain(EN['admin.nav_other']);
    expect(hub.queried.filter((u) => u === '/admin/queries/kds-config')).toHaveLength(1);
    expect(hub.queried.filter((u) => u === '/admin/queries/print-queue')).toHaveLength(1);
    const kitchen = tileOf(page, '/admin/kitchen-screens/')!;
    expect(textOf(kitchen)).toContain(EN['admin.nav_kitchen_screens']);
    expect(page.findAll((el) => el.className === 'pos-tile__num', kitchen).map((el) => el.textContent)).toEqual(['3']);
    expect(textOf(kitchen)).toContain(EN['admin.tile_kitchen'].replace('{pass}', '2'));
    expect(textOf(kitchen)).toContain(EN['admin.kitchen_offline_one']);
    const printers = tileOf(page, '/admin/printers/')!;
    expect(page.findAll((el) => el.className === 'pos-tile__num', printers).map((el) => el.textContent)).toEqual(['2']);
    expect(textOf(printers)).toContain(EN['admin.tile_printers'].replace('{waiting}', '9'));
    expect(textOf(printers)).toContain(EN['admin.printer_problem'].replace('{name}', 'Tandoor printer').replace('{problem}', EN['admin.printer_paper_out']));
    // the M86 tiles are unchanged
    expect(page.findAll((el) => el.className === 'pos-tile__num').map((el) => el.textContent)).toEqual(['3', '2', '3', '3', '2']);

    // no lines: kds-config 404 (not on this hub yet), print-queue 403 (no sign-in prompt for a tile)
    const bare = fakeHub();
    bare.answers['/admin/queries/kds-config'] = () => jsonResponse(404, { error: { code: 'ROUTE_NOT_FOUND', details: {} } });
    bare.answers['/admin/queries/print-queue'] = () => jsonResponse(403, { error: { code: 'PERMISSION_DENIED', details: { permission: 'manage-devices' } } });
    const lineless = await runPage(source, { store: STORE, session: SESSION, fetch: bare.fetch });
    for (const href of ['/admin/kitchen-screens/', '/admin/printers/']) {
      const tile = tileOf(lineless, href)!;
      expect(tile, href).toBeDefined();
      expect(lineless.findAll((el) => el.className === 'pos-tile__num' || el.tagName === 'small' || el.className === 'pos-tile__foot', tile), href).toHaveLength(0);
    }
    expect(bare.queried.filter((u) => u === '/admin/queries/kds-config')).toHaveLength(1);
    expect(bare.queried.filter((u) => u === '/admin/queries/print-queue')).toHaveLength(1);
    expect(textOf(lineless.screen)).toContain(EN['admin.tile_devices'].replace('{n}', '3'));
    expect(bare.sent).toHaveLength(0);

    // a malformed 200 (fields missing) → the tile without a status line; the rest of home still renders
    const odd = fakeHub();
    odd.answers['/admin/queries/kds-config'] = () => jsonResponse(200, { data: { stations: [{ station_id: 'TN' }] } });
    odd.answers['/admin/queries/print-queue'] = () => jsonResponse(200, { data: {} });
    const malformed = await runPage(source, { store: STORE, session: SESSION, fetch: odd.fetch });
    for (const href of ['/admin/kitchen-screens/', '/admin/printers/']) {
      const tile = tileOf(malformed, href)!;
      expect(tile, href).toBeDefined();
      expect(malformed.findAll((el) => el.className === 'pos-tile__num' || el.tagName === 'small' || el.className === 'pos-tile__foot', tile), href).toHaveLength(0);
    }
    expect(textOf(malformed.screen)).toContain(EN['admin.tile_devices'].replace('{n}', '3'));

    // without manage-devices: no items, no tiles, no reads
    const viewerHub = fakeHub();
    const viewer = await runPage(source, { store: STORE, session: { ...SESSION, admin_permissions: JSON.stringify({ 'manage-devices': false, 'manage-staff': true }) }, fetch: viewerHub.fetch });
    expect(textOf(viewer.screen)).not.toContain(EN['admin.nav_kitchen_screens']);
    expect(textOf(viewer.screen)).not.toContain(EN['admin.nav_printers']);
    expect(viewerHub.queried.filter((u) => u.includes('kds-config') || u.includes('print-queue'))).toEqual([]);
    // the stock link still decides "Other jobs" alone
    expect(textOf(sideNav(viewer)).includes(EN['admin.nav_other'])).toBe(textOf(sideNav(viewer)).includes(EN['admin.nav_stock']));

    // no builds → no items, no tiles, no reads, even with manage-devices
    dist.kitchen = '/nonexistent/admin-kitchen-screens/';
    dist.printers = '/nonexistent/admin-printers/';
    const plain = await html();
    const plainHub = fakeHub();
    const none = await runPage(plain, { store: STORE, session: SESSION, fetch: plainHub.fetch });
    expect(textOf(none.screen)).not.toContain(EN['admin.nav_kitchen_screens']);
    expect(textOf(none.screen)).not.toContain(EN['admin.nav_printers']);
    expect(plainHub.queried.filter((u) => u.includes('kds-config') || u.includes('print-queue'))).toEqual([]);
  });

  it('[05 row H-2] [05 P0.G G-17] /admin/fiscal/ shows in the side-nav and on home only with manage-fiscal-settings and a build; a missing key or false is hidden, never fail-open', async () => {
    dist.fiscal = build();
    const source = await html();
    const withPerm = (perms: Record<string, boolean>) => ({ ...SESSION, admin_permissions: JSON.stringify(perms) });
    const navHas = (page: PageSandbox) => page.findAll((el) => el.tagName === 'a' && el.className === 'pos-sidenav__item' && el.href === '/admin/fiscal/', sideNav(page));
    // holder: nav item + tile, no status query (the page body is task 31a's)
    const holderHub = fakeHub();
    const holder = await runPage(source, { store: STORE, session: withPerm({ 'manage-devices': true, 'manage-staff': true, 'manage-fiscal-settings': true }), fetch: holderHub.fetch });
    expect(navHas(holder).map((el) => textOf(el))).toEqual([EN['admin.nav_fiscal']]);
    expect(tileOf(holder, '/admin/fiscal/')).toBeDefined();
    expect(textOf(tileOf(holder, '/admin/fiscal/')!)).toContain(EN['admin.nav_fiscal']);
    expect(holderHub.queried.filter((u) => u.includes('fiscal'))).toEqual([]);
    // a holder without manage-devices sees the fiscal entry and not the device pages
    const fiscalOnly = await runPage(source, { store: STORE, session: withPerm({ 'manage-devices': false, 'manage-staff': false, 'manage-fiscal-settings': true }), fetch: fakeHub().fetch });
    expect(navHas(fiscalOnly)).toHaveLength(1);
    expect(tileOf(fiscalOnly, '/admin/fiscal/')).toBeDefined();
    // not a holder: false, and a session whose permissions lack the key (an older sign-in) → no item, no tile
    for (const perms of [{ 'manage-devices': true, 'manage-staff': true, 'manage-fiscal-settings': false }, { 'manage-devices': true, 'manage-staff': true }, {}] as Array<Record<string, boolean>>) {
      const page = await runPage(source, { store: STORE, session: withPerm(perms), fetch: fakeHub().fetch });
      expect(navHas(page), JSON.stringify(perms)).toHaveLength(0);
      expect(tileOf(page, '/admin/fiscal/'), JSON.stringify(perms)).toBeUndefined();
      expect(textOf(page.screen)).not.toContain(EN['admin.nav_fiscal']);
    }
    // no build → hidden even for a holder
    dist.fiscal = '/nonexistent/admin-fiscal/';
    const none = await runPage(await html(), { store: STORE, session: withPerm({ 'manage-fiscal-settings': true }), fetch: fakeHub().fetch });
    expect(textOf(none.screen)).not.toContain(EN['admin.nav_fiscal']);
  });

  it('[07 §8, §7.4; T28] /admin/owner/ shows with view-reports and a build; its tile reads owner-sync-status once and says each state; a malformed reply → no line', async () => {
    dist.ownerView = build();
    const source = await html();
    const withPerm = (perms: Record<string, boolean>) => ({ ...SESSION, admin_permissions: JSON.stringify(perms) });
    const status = async (data: unknown, perms: Record<string, boolean> = { 'view-reports': true }) => {
      const hub = fakeHub();
      hub.answers['/admin/queries/owner-sync-status'] = () => jsonResponse(200, { data });
      const page = await runPage(source, { store: STORE, session: withPerm(perms), fetch: hub.fetch });
      return { page, hub, tile: tileOf(page, '/admin/owner/') };
    };
    const ok = await status({ status: 'ok', status_at: NOW - 3_600_000, last_ok_at: NOW - 120_000, set_aside: 0, stale_count: 0, generation: 2 });
    expect(EN['admin.nav_owner_view']).toBe('Owner view');
    expect(page_nav(ok.page)).toEqual([EN['admin.nav_owner_view']]);
    expect(ok.hub.queried.filter((u) => u === '/admin/queries/owner-sync-status')).toHaveLength(1);
    expect(textOf(ok.tile!)).toContain(EN['admin.owner_sync.ok'].replace('{n}', '2'));
    // v0.9.4 §7.4 (Q07-31, owner 2026-12-13): the tile's times are 12-hour local, like every owner screen ("7:01 PM")
    const time = (ts: number) => { const d = new Date(ts); const h = d.getHours(); return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
    const offline = await status({ status: 'offline', status_at: NOW - 600_000, last_ok_at: NOW - 900_000, set_aside: 0, stale_count: 0, generation: 2 });
    expect(textOf(offline.tile!)).toContain(EN['admin.owner_sync.offline'].replace('{t}', time(NOW - 600_000)));
    // Q07-31: the line also says when the hub last sent (last_ok_at); none yet → no "last sent"
    const lastSent = (ts: number) => EN['admin.owner_sync.last_sent'].replace('{t}', time(ts));
    expect(EN['admin.owner_sync.last_sent']).toBe('last sent {t}');
    expect(textOf(ok.tile!)).toContain(lastSent(NOW - 120_000));
    expect(textOf(offline.tile!)).toContain(`${EN['admin.owner_sync.offline'].replace('{t}', time(NOW - 600_000))} · ${lastSent(NOW - 900_000)}`);
    expect(textOf((await status({ status: 'unauthorized', status_at: NOW, last_ok_at: null, set_aside: 0, stale_count: 0, generation: 2 })).tile!)).not.toContain(EN['admin.owner_sync.last_sent'].replace(' {t}', ''));
    expect(textOf((await status({ status: 'unauthorized', status_at: NOW, last_ok_at: null, set_aside: 0, stale_count: 0, generation: 2 })).tile!)).toContain(EN['admin.owner_sync.unauthorized']);
    expect(textOf((await status({ status: 'reset_required', status_at: NOW, last_ok_at: NOW, set_aside: 0, stale_count: 0, generation: 2 })).tile!)).toContain(EN['admin.owner_sync.reset_required']);
    expect(textOf((await status({ status: 'ok', status_at: NOW, last_ok_at: NOW, set_aside: 3, stale_count: 0, generation: 2 })).tile!)).toContain(EN['admin.owner_sync.not_accepted'].replace('{n}', '3'));
    // G-8: a stale doc (§7.2) → the Reset hint instead of the count
    const stale = textOf((await status({ status: 'ok', status_at: NOW, last_ok_at: NOW, set_aside: 3, stale_count: 1, generation: 2 })).tile!);
    expect(EN['admin.owner_sync.may_need_reset']).toBe('Owner sync may need Reset (was this hub restored?)');
    expect(stale).toContain(EN['admin.owner_sync.may_need_reset']);
    expect(stale).not.toContain(EN['admin.owner_sync.not_accepted'].replace('{n}', '3'));
    expect(textOf((await status({ status: 'starting' })).tile!)).toContain(EN['admin.owner_sync.starting']);
    // a malformed 200 → the tile without a status line
    const odd = await status({ status: 'ok' });
    expect(odd.page.findAll((el) => el.className === 'pos-tile__num' || el.tagName === 'small' || el.className === 'pos-tile__foot', odd.tile!)).toHaveLength(0);
    const odder = await status({ status: 'weird', status_at: NOW, last_ok_at: NOW, set_aside: 0, stale_count: 0, generation: 1 });
    expect(odder.page.findAll((el) => el.tagName === 'small' || el.className === 'pos-tile__foot', odder.tile!)).toHaveLength(0);
    // no view-reports → no item, no tile, no read
    const none = await status({ status: 'ok', status_at: NOW, last_ok_at: NOW, set_aside: 0, stale_count: 0, generation: 1 }, { 'manage-devices': true });
    expect(none.tile).toBeUndefined();
    expect(none.hub.queried.filter((u) => u.includes('owner-sync-status'))).toEqual([]);
    // no build → hidden
    dist.ownerView = '/nonexistent/admin-owner/';
    const plain = await runPage(await html(), { store: STORE, session: withPerm({ 'view-reports': true }), fetch: fakeHub().fetch });
    expect(textOf(plain.screen)).not.toContain(EN['admin.nav_owner_view']);
    function page_nav(page: PageSandbox): string[] {
      return page.findAll((el) => el.tagName === 'a' && el.className === 'pos-sidenav__item' && el.href === '/admin/owner/', sideNav(page)).map((el) => textOf(el));
    }
  });

  it('[13 row H-2] Backfill customers shows for any admin when its build exists (side nav, no tile read); no build → hidden', async () => {
    dist.customers = build();
    const hub = fakeHub();
    const page = await runPage(await html(), { store: STORE, session: { ...SESSION, admin_permissions: JSON.stringify({}) }, fetch: hub.fetch });
    expect(EN['admin.nav_customers_backfill']).toBe('Backfill customers');
    const links = page.findAll((el) => el.tagName === 'a' && el.className === 'pos-sidenav__item' && el.href === '/admin/customers/backfill/', sideNav(page)).map((el) => textOf(el));
    expect(links).toEqual([EN['admin.nav_customers_backfill']]);
    expect(hub.queried.filter((u) => u.includes('customer'))).toEqual([]);
    dist.customers = '/nonexistent/admin-customers/';
    const plain = await runPage(await html(), { store: STORE, session: SESSION, fetch: fakeHub().fetch });
    expect(textOf(plain.screen)).not.toContain(EN['admin.nav_customers_backfill']);
  });

  it('[02q R12-3] Table cards shows with manage-devices, its build and a guest door on this hub; without the door → hidden', async () => {
    dist.tableCards = build();
    const hub = await open();
    const has = async (permissions: object) => {
      const body = (await hub.app.inject({ method: 'GET', url: '/admin' })).body;
      return textOf((await runPage(body, { store: STORE, session: { ...SESSION, admin_permissions: JSON.stringify(permissions) }, fetch: fakeHub().fetch })).screen).includes('Table cards');
    };
    expect(await has({ 'manage-devices': true })).toBe(false);
    hub.deps.config.guest = { enabled: false, address: '192.168.10.5', port: 80 };
    expect(await has({ 'manage-devices': true })).toBe(true);
    expect(await has({ 'manage-devices': false })).toBe(false);
  });

  it('[07 v0.9.6 §20 Q07-60, Q07-62] days not accepted are the main state (never "Up to date" beside them; 1 day / N days); reset_required shows the §7.2 banner', async () => {
    dist.ownerView = build();
    const source = await html();
    const status = async (data: unknown) => {
      const hub = fakeHub();
      hub.answers['/admin/queries/owner-sync-status'] = () => jsonResponse(200, { data });
      const page = await runPage(source, { store: STORE, session: { ...SESSION, admin_permissions: JSON.stringify({ 'view-reports': true }) }, fetch: hub.fetch });
      return { page, tile: tileOf(page, '/admin/owner/') };
    };
    const upToDate = EN['admin.owner_sync.ok'].split(' ·')[0]!;
    const one = await status({ status: 'ok', status_at: NOW, last_ok_at: NOW - 60_000, set_aside: 1, stale_count: 0, generation: 2 });
    expect(EN['admin.owner_sync.not_accepted_one']).toBe('1 day not accepted');
    expect(textOf(one.tile!)).toContain(EN['admin.owner_sync.not_accepted_one']);
    expect(textOf(one.tile!)).not.toContain(upToDate);
    expect(textOf(one.tile!)).toContain(EN['admin.owner_sync.last_sent'].replace(' {t}', ''));
    const three = await status({ status: 'ok', status_at: NOW, last_ok_at: NOW, set_aside: 3, stale_count: 0, generation: 2 });
    expect(textOf(three.tile!)).toContain('3 days not accepted');
    expect(textOf(three.tile!)).not.toContain(upToDate);
    const stale = await status({ status: 'ok', status_at: NOW, last_ok_at: NOW, set_aside: 2, stale_count: 1, generation: 2 });
    expect(textOf(stale.tile!)).toContain(EN['admin.owner_sync.may_need_reset']);
    expect(textOf(stale.tile!)).not.toContain(upToDate);
    // Q07-62: reset_required → the §7.2 banner on the admin home
    expect(EN['admin.owner_sync.reset_banner']).toBe("Owner sync was reset by another hub or a restore. Press Reset if this is the branch's hub.");
    const reset = await status({ status: 'reset_required', status_at: NOW, last_ok_at: NOW, set_aside: 0, stale_count: 0, generation: 2 });
    expect(all(reset.page)).toContain(EN['admin.owner_sync.reset_banner']);
    expect(all(one.page)).not.toContain(EN['admin.owner_sync.reset_banner']);
  });

  it('[07 §6.2, §8 G-14; T26] Reset owner sync: close-business-day only; confirm → POST /admin/owner-sync/reset; offline / unauthorized → disabled with its reason; 503 → "nothing changed"', async () => {
    dist.ownerView = build();
    const source = await html();
    const perms = { 'view-reports': true, 'close-business-day': true };
    const run = async (data: unknown, p: Record<string, boolean> = perms) => {
      const hub = fakeHub();
      hub.answers['/admin/queries/owner-sync-status'] = () => jsonResponse(200, { data });
      const page = await runPage(source, { store: STORE, session: { ...SESSION, admin_permissions: JSON.stringify(p) }, fetch: hub.fetch });
      return { page, hub, reset: page.find('owner_sync_reset') };
    };
    const okData = { status: 'reset_required', status_at: NOW, last_ok_at: NOW, set_aside: 0, stale_count: 0, generation: 1 };
    // without close-business-day: no button
    expect((await run(okData, { 'view-reports': true })).reset).toBeUndefined();
    // offline / unauthorized → disabled with the reason
    const off = await run({ ...okData, status: 'offline' });
    expect(off.reset!.disabled).toBe(true);
    expect(all(off.page)).toContain(EN['admin.owner_sync.reset_off_net']);
    const key = await run({ ...okData, status: 'unauthorized' });
    expect(key.reset!.disabled).toBe(true);
    expect(all(key.page)).toContain(EN['admin.owner_sync.reset_off_key']);
    // confirm → the route, then "done"
    const r = await run(okData);
    expect(r.reset!.disabled).toBe(false);
    expect(textOf(r.reset!)).toContain(EN['admin.owner_sync.reset']);
    await r.page.click(r.reset!);
    expect(all(r.page)).toContain(EN['admin.owner_sync.confirm_t']);
    expect(r.hub.sent).toHaveLength(0);
    await r.page.click(r.page.find('dialog_confirm', r.page.body)!);
    expect(r.hub.sent.map((x) => x.url)).toEqual(['/admin/owner-sync/reset']);
    expect(all(r.page)).toContain(EN['admin.owner_sync.done']);
    // 503 → nothing changed
    const down = await run(okData);
    down.hub.answers['/admin/owner-sync/reset'] = () => jsonResponse(503, { error: { code: 'SERVICE_UNAVAILABLE', details: { service: 'owner_sync' } } });
    await down.page.click(down.reset!);
    await down.page.click(down.page.find('dialog_confirm', down.page.body)!);
    expect(all(down.page)).toContain(EN['admin.owner_sync.failed']);
    // Q07-49: the admin session ended (hub restarted) → the dialog closes (no endless spinner) and the sign-in says why
    const gone = await run(okData);
    gone.hub.answers['/admin/owner-sync/reset'] = () => jsonResponse(401, { error: { code: 'ADMIN_SESSION_REQUIRED', details: {} } });
    await gone.page.click(gone.reset!);
    await gone.page.click(gone.page.find('dialog_confirm', gone.page.body)!);
    expect(gone.page.find('dialog_confirm', gone.page.body)).toBeFalsy();
    for (let i = 0; i < 5 && !textOf(gone.page.screen).includes(EN['approve.who']); i += 1) await gone.page.advance();
    expect(textOf(gone.page.screen)).toContain(EN['approve.who']);
    expect(EN['admin.owner_sync.session_gone']).toBe('Your sign-in ended, so nothing was reset. Sign in, then press Reset again.');
    expect(textOf(gone.page.screen)).toContain(EN['admin.owner_sync.session_gone']);
  });

  it('[08c #35] [00 row H-1] /admin/food-cost/ shows in the side-nav and on home only with view-reports true and a build; false or a missing key (a sign-in before q2) is hidden', async () => {
    dist.foodCost = build();
    const source = await html();
    const withPerm = (perms: Record<string, boolean>) => ({ ...SESSION, admin_permissions: JSON.stringify(perms) });
    const navHas = (page: PageSandbox) => page.findAll((el) => el.tagName === 'a' && el.className === 'pos-sidenav__item' && el.href === '/admin/food-cost/', sideNav(page));
    // holder: nav item "Food cost" + home tile, no status query (the figures are the page's own reads)
    const holderHub = fakeHub();
    const holder = await runPage(source, { store: STORE, session: withPerm({ 'manage-devices': true, 'manage-staff': true, 'view-reports': true }), fetch: holderHub.fetch });
    expect(navHas(holder).map((el) => textOf(el))).toEqual([EN['admin.nav_food_cost']]);
    expect(EN['admin.nav_food_cost']).toBe('Food cost');
    expect(tileOf(holder, '/admin/food-cost/')).toBeDefined();
    expect(textOf(tileOf(holder, '/admin/food-cost/')!)).toContain('Food cost');
    expect(holderHub.queried.filter((u) => u.includes('food-cost'))).toEqual([]);
    // view-reports alone (no device or fiscal rights) still shows it
    const reportsOnly = await runPage(source, { store: STORE, session: withPerm({ 'manage-devices': false, 'manage-staff': false, 'view-reports': true }), fetch: fakeHub().fetch });
    expect(navHas(reportsOnly)).toHaveLength(1);
    expect(tileOf(reportsOnly, '/admin/food-cost/')).toBeDefined();
    // false, and a session whose permissions lack the key → no item, no tile
    for (const perms of [{ 'manage-devices': true, 'manage-staff': true, 'view-reports': false }, { 'manage-devices': true, 'manage-staff': true, 'manage-fiscal-settings': true }, {}] as Array<Record<string, boolean>>) {
      const page = await runPage(source, { store: STORE, session: withPerm(perms), fetch: fakeHub().fetch });
      expect(navHas(page), JSON.stringify(perms)).toHaveLength(0);
      expect(tileOf(page, '/admin/food-cost/'), JSON.stringify(perms)).toBeUndefined();
      expect(textOf(page.screen)).not.toContain(EN['admin.nav_food_cost']);
    }
    // no build → hidden even for a holder
    dist.foodCost = '/nonexistent/admin-food-cost/';
    const none = await runPage(await html(), { store: STORE, session: withPerm({ 'view-reports': true }), fetch: fakeHub().fetch });
    expect(textOf(none.screen)).not.toContain(EN['admin.nav_food_cost']);
  });

  it('[08c #35] [00 row H-1] real sign-in: POST /admin/auth\'s view-reports (allowed or requires_approval → true, not granted → false) decides the Food cost entry and tile', async () => {
    dist.foodCost = build();
    const cases = [
      ['allowed', true],
      ['requires_approval', true],
      ['not_granted', false],
    ] as const;
    for (const [grant, shown] of cases) {
      const hub = await open();
      const directory = await aDirectory({ directory_version: 2 });
      const mgr = directory.roles.find((r) => r.role_id === 'R_MGR')!;
      mgr.permissions = mgr.permissions.filter((p) => p.permission !== 'view-reports');
      if (grant === 'allowed') mgr.permissions.push({ permission: 'view-reports', grant_type: 'allowed', approver_role_id: null, approver_role_ids: [], scope: 'branch' });
      if (grant === 'requires_approval') mgr.permissions.push({ permission: 'view-reports', grant_type: 'requires_approval', approver_role_id: 'R_OWNER', approver_role_ids: ['R_OWNER'], scope: 'branch' });
      await seedDirectory(hub, directory);
      const tablet = pairDevice(hub, { type: 'tablet', profile: { access: 'listed', staff_ids: ['S_MGR'], screens: ['manager'] } });
      const auth = await hub.app.inject({ method: 'POST', url: '/admin/auth', headers: { authorization: `Bearer ${tablet.token}` }, payload: { staff_id: 'S_MGR', pin: PIN.b } });
      expect(auth.statusCode, grant).toBe(200);
      const data = auth.json().data as { permissions: Record<string, boolean> };
      expect(data.permissions['view-reports'], grant).toBe(shown);
      const source = (await hub.app.inject({ method: 'GET', url: '/admin' })).body;
      // the page's other reads stay on the fake hub (its session token); the permissions are the real sign-in's
      const session = { ...SESSION, admin_permissions: JSON.stringify(data.permissions) };
      const page = await runPage(source, { store: STORE, session, fetch: fakeHub().fetch });
      const nav = page.findAll((el) => el.tagName === 'a' && el.className === 'pos-sidenav__item' && el.href === '/admin/food-cost/', sideNav(page));
      expect(nav.map((el) => textOf(el)), grant).toEqual(shown ? ['Food cost'] : []);
      expect(tileOf(page, '/admin/food-cost/') !== undefined, grant).toBe(shown);
    }
  });

  // ⚠️ Changed by 05a v1.0.14 (HA-7, QA27 #14): the Edit link opens the admin Edit view (#edit=<id>), not /staff/#/devices
  // 05a v1.0.14 HA-7 (QA27 #14): a device's access is edited in hub admin, after pairing, in the same admin session.
  it('[05a v1.0.14 HA-7] #edit=D3: the phone\'s name, access, people and screens; Everyone → Listed people + Bilal → SetDeviceProfile with expected_version', async () => {
    const source = await html();
    const hub = fakeHub();
    const counter = { ...DEVICES.devices[0]! };
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch, hash: '#edit=D1' });
    expect(textOf(page.screen)).toContain(EN['edit.title']);
    expect(textOf(page.screen)).toContain(counter.device_name);
    const pressed = (group: string) => page.find(group)!.children.filter((el) => el.getAttribute('aria-pressed') === 'true').map((el) => el.value);
    expect(pressed('edit_access')).toEqual(['everyone']);
    expect(pressed('edit_screens')).toEqual(['takeaway', 'cashier', 'manager']);
    // every screen the kiosk offers is a labelled tile (inventory included, HA-8)
    expect(page.find('edit_screens')!.children.map((el) => textOf(el))).not.toContain(EN['errors.unknown']);
    // 08 #50 (S1b-3): the line stands under the screens while Inventory is ticked, and goes with the tick
    const tap = () => page.click(page.find('edit_screens')!.children.find((el) => el.value === 'inventory')!);
    expect(textOf(page.screen)).not.toContain(EN['approve.inventory_note']);
    await tap();
    expect(textOf(page.screen)).toContain(EN['approve.inventory_note']);
    // QA P2-03: the line alone, as in picture 10 and on the approve form: no icon in front
    expect(page.find('edit_inventory_note')!.children.map((el) => textOf(el))).toEqual([EN['approve.inventory_note']]);
    await tap();
    expect(textOf(page.screen)).not.toContain(EN['approve.inventory_note']);
    // 14 v0.3 P-43: Suppliers only for a device with its own people; back to everyone, its tick is gone
    const suppliers = () => page.find('edit_screens')!.children.find((el) => el.value === 'suppliers');
    const access = (value: string) => page.click(page.find('edit_access')!.children.find((el) => el.value === value)!);
    expect(suppliers()).toBeUndefined();
    await access('listed');
    await page.click(suppliers()!);
    expect(pressed('edit_screens')).toContain('suppliers');
    await access('everyone');
    await access('listed');
    await page.click(page.find('edit_people')!.children.find((el) => el.value === 'S_WAIT')!);
    await page.click(page.find('edit_save')!);
    await page.settle();
    expect(hub.sent.at(-1)).toMatchObject({
      url: '/admin/commands/set-device-profile',
      body: { command_type: 'SetDeviceProfile', payload: { device_id: 'D1', expected_version: 1, device_name: 'Counter 1', access: 'listed', staff_ids: ['S_WAIT'], screens: ['takeaway', 'cashier', 'manager'] } },
    });
    expect(textOf(page.screen)).toContain(EN['edit.saved'].replace('{name}', 'Counter 1'));
  });

  it('[05a v1.0.14 HA-7] a 409 CONFIG_STALE reloads the list and says it changed elsewhere; listed with nobody is refused before sending', async () => {
    const source = await html();
    const hub = fakeHub();
    hub.answers['/admin/commands/set-device-profile'] = () => jsonResponse(409, { error: { code: 'CONFIG_STALE', details: { device_id: 'D3', profile_version: 3 } } });
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch, hash: '#edit=D3' });
    await page.click(page.find('edit_people')!.children.find((el) => el.value === 'S_WAIT')!);
    await page.click(page.find('edit_save')!);
    expect(hub.sent).toHaveLength(0);
    expect(textOf(page.screen)).toContain(EN['edit.need_people']);
    await page.click(page.find('edit_people')!.children.find((el) => el.value === 'S_WAIT')!);
    await page.click(page.find('edit_save')!);
    await page.settle();
    expect(hub.sent).toHaveLength(1);
    expect(textOf(page.screen)).toContain(EN['edit.stale']);
  });

  it('[12r RP-2, A-1] a rider phone: its own group and kind line; its edit view has a name and people only and sends no screens', async () => {
    const source = await html();
    const hub = fakeHub();
    const RIDER = { ...DEVICES.devices[0]!, device_id: 'D7', device_name: 'Bike', device_type: 'rider', access: 'listed', people: [{ staff_id: 'S_WAIT', display_name: 'Bilal' }], screens: [], profile_version: 4 };
    hub.answers['/admin/queries/devices'] = () => jsonResponse(200, { data: { ...DEVICES, devices: [...DEVICES.devices, RIDER] } });
    const list = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch, hash: '#devices' });
    expect(textOf(list.screen)).toContain(EN['devices.group_rider']);
    const line = textOf(list.find('device_D7')!);
    expect(line).toContain(`${EN['devices.type_rider_word']} · ${EN['devices.type_only'].replace('{names}', 'Bilal')}`);
    expect(line).not.toMatch(/ · (Edit|$)/); // no empty screens part
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch, hash: '#edit=D7' });
    expect([page.find('edit_access'), page.find('edit_screens'), page.find('edit_point')]).toEqual([undefined, undefined, undefined]);
    const bilal = () => page.find('edit_people')!.children.find((el) => el.value === 'S_WAIT')!;
    await page.click(bilal());
    await page.click(page.find('edit_save')!);
    expect(hub.sent).toHaveLength(0);
    expect(textOf(page.screen)).toContain(EN['approve.err_people']);
    await page.click(bilal());
    await page.click(page.find('edit_save')!);
    await page.settle();
    expect(hub.sent.at(-1)!.body.payload).toEqual({ device_id: 'D7', expected_version: 4, device_name: 'Bike', access: 'listed', staff_ids: ['S_WAIT'] });
  });

  it('[05a v1.0.14 HA-7] [05a K-2] every non-kds Devices row links to the admin edit view; a kds row, a read-only admin and a removed row do not', async () => {
    const source = await html();
    const hub = fakeHub();
    hub.answers['/admin/queries/devices'] = () => jsonResponse(200, { data: { ...DEVICES, devices: [...DEVICES.devices, TABLET] } });
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch, hash: '#devices' });
    const editLinks = (root: StubElement) => page.findAll((el) => el.tagName === 'a' && String(el.href).startsWith('#edit='), root);
    for (const id of ['D1', 'D3', 'D4']) {
      const links = editLinks(page.find(`device_${id}`)!);
      expect(links.map((el) => el.href), id).toEqual([`#edit=${id}`]);
      expect(textOf(links[0]!)).toBe(EN['devices.edit']);
    }
    expect(editLinks(page.find('device_D2')!)).toHaveLength(0);
    // no more link into the kitchen screens bind dialog
    expect(page.findAll((el) => el.tagName === 'a' && String(el.href).startsWith('/admin/kitchen-screens/#bind='))).toHaveLength(0);
    const viewer = await runPage(source, { store: STORE, session: { ...SESSION, admin_permissions: JSON.stringify({ 'manage-devices': false, 'manage-staff': true }) }, fetch: hub.fetch, hash: '#devices' });
    expect(editLinks(viewer.find('device_D4')!)).toHaveLength(0);
  });

  it('[05a §6.8] the devices view shows access, people, screens, needs-review, the waiting requests and the admin warning from the new query', async () => {
    const source = await html();
    const hub = fakeHub();
    hub.answers['/admin/queries/devices'] = () => jsonResponse(200, { data: { ...DEVICES, devices: [...DEVICES.devices, TABLET], admin_warning: 1 } });
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch, hash: '#devices' });
    const text = textOf(page.screen);
    expect(textOf(page.find('device_D1')!)).toContain(`${EN['devices.access_everyone']} · ${EN['screen.takeaway']}, ${EN['screen.cashier']}, ${EN['screen.manager']}`);
    expect(textOf(page.find('device_D3')!)).toContain(`${EN['devices.access_listed'].replace('{names}', 'Bilal')} · ${EN['screen.dine_in']}`);
    expect(textOf(page.find('device_D3')!)).toContain(EN['devices.needs_review']);
    expect(textOf(page.find('device_D1')!)).not.toContain(EN['devices.needs_review']);
    expect(text).toContain(EN['devices.warn_one']);
    // a kitchen screen has no profile line
    expect(textOf(page.find('device_D2')!)).not.toContain(EN['devices.access_everyone']);
    // the waiting request links to the approve form for it, and shows no code
    const waiting = page.find('request_RQ1')!;
    expect(textOf(waiting)).toContain('New screen');
    expect(page.findAll((el) => el.tagName === 'a', waiting).map((el) => el.href)).toEqual(['/admin/approve?r=RQ1']);
    const none = fakeHub();
    none.answers['/admin/queries/devices'] = () => jsonResponse(200, { data: { ...DEVICES, admin_warning: 0 } });
    const zero = await runPage(source, { store: STORE, session: SESSION, fetch: none.fetch, hash: '#devices' });
    expect(textOf(zero.screen)).toContain(EN['devices.warn_none']);
    expect(textOf(zero.screen)).not.toContain(EN['devices.warn_one']);
  });
});

describe('hub admin page: recover admin access (05a §6.11, M-8)', () => {
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
  });
  const roster = (recovery: boolean) => jsonResponse(200, { data: { staff: [], recovery_available: recovery } });
  const recovering = (recovery: boolean, answers: Array<ReturnType<typeof jsonResponse>>) => {
    const calls: Array<{ url: string; method?: string; headers?: Record<string, string> }> = [];
    const fetch = (url: string, init?: unknown) => {
      const request = (init ?? {}) as { method?: string; headers?: Record<string, string> };
      calls.push({ url, ...request });
      if (url === '/admin/login-roster') return Promise.resolve(roster(recovery));
      if (url === '/admin/recovery-link') return Promise.resolve(answers.shift());
      return Promise.reject(new Error(`unexpected ${url}`));
    };
    return { calls, fetch };
  };

  it('[05a §6.11] the button shows only when the roster says recovery_available (the count is 0), never otherwise', async () => {
    const source = await html();
    const off = recovering(false, []);
    const hidden = await runPage(source, { store: STORE, fetch: off.fetch });
    expect(hidden.find('recover_admin')).toBeUndefined();
    expect(textOf(hidden.screen)).not.toContain(EN['devices.recover']);
    const on = recovering(true, []);
    const shown = await runPage(source, { store: STORE, fetch: on.fetch });
    expect(textOf(shown.find('recover_admin')!)).toBe(EN['devices.recover']);
    // a bootstrap admin has no device token, so no recovery either
    const bootstrap = await runPage(source, { session: { admin_bootstrap: '1' }, fetch: on.fetch });
    expect(bootstrap.find('recover_admin')).toBeUndefined();
  });

  // ⚠️ Changed by 05a v1.0.14 (HA-1): the roster no longer answers an everyone device 403 listed_device_only; only
  // the 200's recovery_available shows the button, so a 403 (whatever it says) shows none.
  it('[05a v1.0.14 HA-1] [05a §6.11, G-g] a 403 roster never shows the recovery button', async () => {
    const source = await html();
    const refused = jsonResponse(403, { error: { code: 'PERMISSION_DENIED', details: { permission: 'access-hub-admin', reason: 'listed_device_only', recovery_available: true } } });
    const off = await runPage(source, { store: STORE, fetch: (url) => (url === '/admin/login-roster' ? Promise.resolve(refused) : Promise.reject(new Error(url))) });
    expect(off.find('recover_admin')).toBeUndefined();
  });

  it('[05a §6.11] first press asks the hub with the device token and shows the link as a QR; a second press shows "A recovery link was already made — it works until <time>"', async () => {
    const source = await html();
    const until = Date.now() + 1_800_000;
    const hub = recovering(true, [
      jsonResponse(200, { data: { first_admin_url: 'http://192.168.10.2:3000/admin/bootstrap#t=TOK', first_admin_qr_svg: '<svg id="qr"></svg>', expires_at: until } }),
      jsonResponse(200, { data: { already_issued_until: until } }),
    ]);
    const page = await runPage(source, { store: STORE, fetch: hub.fetch });
    await page.click(page.find('recover_admin')!);
    const first = hub.calls.find((c) => c.url === '/admin/recovery-link')!;
    expect(first.method).toBe('POST');
    expect(first.headers?.authorization).toBe('Bearer tablet-token');
    expect(page.find('recover_qr')!.innerHTML).toBe('<svg id="qr"></svg>');
    expect(textOf(page.find('recover_out')!)).toContain('http://192.168.10.2:3000/admin/bootstrap#t=TOK');
    await page.click(page.find('recover_admin')!);
    const d = new Date(until);
    const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    expect(textOf(page.find('recover_out')!)).toBe(`A recovery link was already made — it works until ${time}`);
    expect(EN['devices.recover']).toBe('Recover admin access');
    expect(page.find('recover_qr')).toBeUndefined();
  });

  it('[05a §6.11] 403 recovery_not_needed (a backup appeared) hides the button', async () => {
    const source = await html();
    const hub = recovering(true, [jsonResponse(403, { error: { code: 'PERMISSION_DENIED', details: { reason: 'recovery_not_needed' } } })]);
    const page = await runPage(source, { store: STORE, fetch: hub.fetch });
    await page.click(page.find('recover_admin')!);
    expect(page.find('recover_admin')).toBeUndefined();
  });
});

// 10 §8, A30, A25 (task 13): the host-check panel on admin home, the advertised_host_missing banner, and Change settings
// → hub address (offers this PC's addresses, SetHubAddress, the "give every tablet the new address" result).
describe('[10 §8 A30, A25] admin home: hub checks and the hub address', () => {
  const ROWS = [
    { id: 'clock_skew', level: 'red', detail: "the PC's time is wrong" },
    { id: 'firewall_rule', level: 'green', detail: 'TCP 3000, Private + Public, local subnet' },
    { id: 'advertised_host', level: 'red', detail: '192.168.10.2 is not an address of this PC (now: 192.168.10.40)' },
  ];
  function withHealth(health: Record<string, unknown>) {
    const hub = fakeHub();
    const inner = hub.fetch;
    hub.fetch = (url: string, init?: unknown) => {
      if (url === '/health') return Promise.resolve(jsonResponse(200, { data: health }));
      if (url === '/admin/queries/hub-addresses') {
        hub.queried.push(url);
        return Promise.resolve(jsonResponse(200, { data: { advertised_host: '192.168.10.2', addresses: ['192.168.10.40'], current_missing: true } }));
      }
      return inner(url, init);
    };
    return hub;
  }

  it('lists every check with its level and detail; advertised_host_missing → a banner; Change hub address sends SetHubAddress and says what to do', async () => {
    const source = await html();
    const hub = withHealth({ status: 'ready', host_checks: ROWS, advertised_host_missing: true });
    hub.answers['/admin/commands/set-hub-address'] = () => jsonResponse(200, { data: { result: { advertised_host: '192.168.10.40', devices_need_new_address: true } } });
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch });
    const panel = page.find('host_checks')!;
    const text = textOf(panel);
    expect(text).toContain(EN['admin.host.checks_title']);
    expect(text).toContain(EN['admin.host.check.clock_skew']);
    expect(text).toContain("the PC's time is wrong");
    expect(text).toContain(EN['admin.host.level_red']);
    expect(text).toContain(EN['admin.host.level_green']);
    expect(textOf(page.screen)).toContain(EN['admin.host.address_missing']);
    await page.click(page.find('change_hub_address')!);
    expect(hub.queried).toContain('/admin/queries/hub-addresses');
    await page.click(page.find('hub_address_192.168.10.40')!);
    expect(hub.sent.find((s) => s.url === '/admin/commands/set-hub-address')?.body).toMatchObject({ command_type: 'SetHubAddress', payload: { advertised_host: '192.168.10.40' } });
    expect(textOf(page.screen)).toContain(EN['admin.host.address_changed'].replace('{host}', '192.168.10.40'));
    expect(textOf(page.screen)).toContain('Screens can use the new address now'); // v0.22 BR-19
    expect(textOf(page.screen)).not.toContain('restart');
  });

  it('v0.22 BR-22 (R1-5): a red backup_age_* row → a danger banner on admin home naming it; green / amber → none', async () => {
    const source = await html();
    const rows = [
      { id: 'backup_age_local', level: 'green', detail: 'local: 2026-12-18 23:10' },
      { id: 'backup_age_usb', level: 'red', detail: 'usb: never; failed: not_found' },
    ];
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: withHealth({ status: 'ready', host_checks: rows }).fetch });
    const red = page.findAll((el) => el.className.includes('pos-banner--danger') && el.children.some((c) => c.name === 'backup_age_red'));
    expect(red).toHaveLength(1);
    expect(textOf(red[0]!)).toContain(EN['admin.backup.age_red'].replace('{detail}', 'usb: never; failed: not_found'));
    // both rows are in the panel, each with its detail
    const panel = textOf(page.find('host_checks')!);
    expect(panel).toContain('local: 2026-12-18 23:10');
    expect(panel).toContain('usb: never; failed: not_found');
    const amber = [{ id: 'backup_age_local', level: 'amber', detail: 'local: 2026-12-17 20:00' }, { id: 'backup_age_usb', level: 'green', detail: 'usb: 2026-12-18 23:10' }];
    const page2 = await runPage(source, { store: STORE, session: SESSION, fetch: withHealth({ status: 'ready', host_checks: amber }).fetch });
    expect(page2.findAll((el) => el.name === 'backup_age_red')).toHaveLength(0);
    expect(EN['admin.backup.age_red']).toBe('Last backup too old or missing: {detail}. Check the USB stick, or call support');
  });

  it('no checks yet (or an older hub) → no panel; without manage-devices no Change hub address', async () => {
    const source = await html();
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: withHealth({ status: 'ready' }).fetch });
    expect(page.find('host_checks')).toBeUndefined();
    const readOnly = { ...SESSION, admin_permissions: JSON.stringify({}) };
    const page2 = await runPage(source, { store: STORE, session: readOnly, fetch: withHealth({ status: 'ready', host_checks: ROWS, advertised_host_missing: false }).fetch });
    expect(page2.find('host_checks')).toBeDefined();
    expect(page2.find('change_hub_address')).toBeUndefined();
    expect(textOf(page2.screen)).not.toContain(EN['admin.host.address_missing']);
  });
});

// 10 §8, A22a, row B-2 (05 v1.0.97 B-2): admin home's backup state banner from GET /admin/backup/status — B-2's four
// texts; "running" is read again until it ends (then "you may switch off").
describe('[10 §8 A22a, row B-2] admin home: the backup state banner', () => {
  const status = (state: string, reason: string | null = null) => () => jsonResponse(200, { data: { state, reason, local_at: null, usb_at: null } });
  const bannerText = (page: PageSandbox) => {
    const b = page.find('backup_state');
    return b === undefined ? null : textOf(b);
  };

  it('running → "Backup running — do not switch off the PC", read again until done → "Backup done: you may switch off"; then no more reads', async () => {
    const source = await html();
    const hub = fakeHub();
    hub.answers['/admin/backup/status'] = status('running');
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch });
    expect(bannerText(page)).toBe('Backup running — do not switch off the PC');
    const reads = () => hub.queried.filter((u) => u === '/admin/backup/status').length;
    const first = reads();
    hub.answers['/admin/backup/status'] = status('done');
    while (reads() === first && (await page.advance()));
    expect(reads()).toBe(first + 1);
    expect(bannerText(page)).toBe('Backup done: you may switch off');
    const after = reads();
    while (await page.advance());
    expect(reads()).toBe(after);
  });

  it('local_only names the USB reason in words; failed says call support (a danger banner)', async () => {
    const source = await html();
    const hub = fakeHub();
    hub.answers['/admin/backup/status'] = status('local_only', 'not_found');
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch });
    expect(bannerText(page)).toBe('Backup saved on this PC. USB failed: no USB stick found. You may switch off and tell the manager');
    hub.answers['/admin/backup/status'] = status('local_only', 'eio_error');
    const page2 = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch });
    expect(bannerText(page2)).toBe('Backup saved on this PC. USB failed: Eio error. You may switch off and tell the manager');
    hub.answers['/admin/backup/status'] = status('failed', 'disk_full');
    const page3 = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch });
    expect(bannerText(page3)).toBe('Backup failed: do not switch off, call support');
    expect(page3.findAll((el) => el.className.includes('pos-banner--danger') && el.children.some((c) => c.name === 'backup_state')).length).toBe(1);
  });

  it('v0.22 BR-23: due → "Backup not made since closing" (a warning, never "you may switch off")', async () => {
    const source = await html();
    const hub = fakeHub();
    hub.answers['/admin/backup/status'] = status('due');
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch });
    expect(bannerText(page)).toBe('Backup not made since closing');
    expect(page.findAll((el) => el.className.includes('pos-banner--warn') && el.children.some((c) => c.name === 'backup_state')).length).toBe(1);
  });

  it('the status read refused or missing → no banner, home as before', async () => {
    const source = await html();
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: fakeHub().fetch });
    expect(page.find('backup_state')).toBeUndefined();
    expect(page.find('host_checks')).toBeUndefined();
  });

  it('the four texts are B-2\'s words', () => {
    expect(EN['admin.backup.state_running']).toBe('Backup running — do not switch off the PC');
    expect(EN['admin.backup.state_done']).toBe('Backup done: you may switch off');
    expect(EN['admin.backup.state_local_only']).toBe('Backup saved on this PC. USB failed: {reason}. You may switch off and tell the manager');
    expect(EN['admin.backup.state_failed']).toBe('Backup failed: do not switch off, call support');
  });
});

// 10 §8, A23 (task 9): admin home shows "Backup key card not printed" until the card is confirmed; the Backup section's
// "Print key card" lists the active LAN printers, sends print-key-card, then asks for the last 4 characters
// (ConfirmKeyCard).
describe('[10 §8 A23] admin home: backup key card', () => {
  const NOT_PRINTED = [{ id: 'key_card', level: 'amber', detail: 'Backup key card not printed' }];
  const PRINTERS = [
    { printer_id: 'P1', name: 'Desk', connection: 'lan', archived_at: null },
    { printer_id: 'P2', name: 'Old desk', connection: 'lan', archived_at: 1 },
    { printer_id: 'P3', name: 'Kitchen USB', connection: 'usb', archived_at: null },
  ];
  function withHealth(rows: unknown[]) {
    const hub = Object.assign(fakeHub(), { rows });
    const inner = hub.fetch;
    hub.fetch = (url: string, init?: unknown) => {
      if (url === '/health') return Promise.resolve(jsonResponse(200, { data: { status: 'ready', host_checks: hub.rows } }));
      if (url === '/admin/queries/print-config') {
        hub.queried.push(url);
        return Promise.resolve(jsonResponse(200, { data: { printers: PRINTERS } }));
      }
      return inner(url, init);
    };
    return hub;
  }

  it('not printed → the banner; Print key card → LAN printers only → print-key-card → last 4 → ConfirmKeyCard → banner gone', async () => {
    const source = await html();
    const hub = withHealth(NOT_PRINTED);
    hub.answers['/admin/commands/print-key-card'] = () => jsonResponse(200, { data: { printed: true, status: 'clean' } });
    hub.answers['/admin/commands/confirm-key-card'] = () => {
      hub.rows = [{ id: 'key_card', level: 'green', detail: 'printed 2026-12-18' }]; // the hub's live key_card row
      return jsonResponse(200, { data: { result: { key_card_printed_at: 1 } } });
    };
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch });
    expect(textOf(page.screen)).toContain(EN['admin.backup.key_card_not_printed']);
    const section = page.find('key_card')!;
    expect(textOf(section)).toContain(EN['admin.backup.title']);
    await page.click(page.find('print_key_card')!);
    expect(hub.queried).toContain('/admin/queries/print-config');
    expect(page.find('key_card_printer_P2')).toBeUndefined();
    expect(page.find('key_card_printer_P3')).toBeUndefined();
    await page.click(page.find('key_card_printer_P1')!);
    expect(hub.sent.find((s) => s.url === '/admin/commands/print-key-card')?.body).toEqual({ printer_id: 'P1' });
    expect(textOf(page.screen)).toContain(EN['admin.backup.key_card_last4']);
    page.find('key_card_last4')!.value = 'ab12';
    await page.click(page.find('key_card_confirm')!);
    expect(hub.sent.find((s) => s.url === '/admin/commands/confirm-key-card')?.body).toMatchObject({ command_type: 'ConfirmKeyCard', payload: { last4: 'ab12' } });
    expect(textOf(page.screen)).toContain(EN['admin.backup.key_card_confirmed']);
    expect(textOf(page.screen)).not.toContain(EN['admin.backup.key_card_not_printed']);
  });

  it('not printed by the printer → says so and keeps the printer choice; a wrong last 4 → says so', async () => {
    const source = await html();
    const hub = withHealth(NOT_PRINTED);
    hub.answers['/admin/commands/print-key-card'] = () => jsonResponse(409, { error: { code: 'KEY_CARD_NOT_PRINTED', details: {} } });
    const page = await runPage(source, { store: STORE, session: SESSION, fetch: hub.fetch });
    await page.click(page.find('print_key_card')!);
    await page.click(page.find('key_card_printer_P1')!);
    expect(textOf(page.screen)).toContain(EN['admin.backup.key_card_not_sent'].replace('{printer}', 'Desk'));
    expect(page.find('key_card_last4')).toBeUndefined();
    hub.answers['/admin/commands/print-key-card'] = () => jsonResponse(200, { data: { printed: true, status: 'clean' } });
    hub.answers['/admin/commands/confirm-key-card'] = () => jsonResponse(409, { error: { code: 'KEY_CARD_MISMATCH', details: {} } });
    await page.click(page.find('key_card_printer_P1')!);
    page.find('key_card_last4')!.value = 'ZZZZ';
    await page.click(page.find('key_card_confirm')!);
    expect(textOf(page.screen)).toContain(EN['admin.backup.key_card_mismatch']);
    expect(textOf(page.screen)).toContain(EN['admin.backup.key_card_not_printed']);
  });

  it('printed → no banner; without manage-devices the banner shows but no Print key card', async () => {
    const source = await html();
    const printed = await runPage(source, { store: STORE, session: SESSION, fetch: withHealth([{ id: 'key_card', level: 'green', detail: 'printed 2026-12-18' }]).fetch });
    expect(textOf(printed.screen)).not.toContain(EN['admin.backup.key_card_not_printed']);
    const readOnly = { ...SESSION, admin_permissions: JSON.stringify({}) };
    const page = await runPage(source, { store: STORE, session: readOnly, fetch: withHealth(NOT_PRINTED).fetch });
    expect(textOf(page.screen)).toContain(EN['admin.backup.key_card_not_printed']);
    expect(page.find('print_key_card')).toBeUndefined();
  });
});

// 10 v0.20 §8, A24d, A24e (task 10b): while /health says restore_held, admin home shows the restore banner (and "the old
// numbers could not be read" when prior.unread is not empty) and, for close-business-day, the Confirm: the backup's
// time and age, the date question when the clock is not trusted, the paper numbers, "none found" with the second
// confirmation for an old backup or an untrusted date, and the large-number confirmation.
describe('[10 §8 A24d A24e] admin home: restore banner and Confirm', () => {
  const DAY = 86_400_000;
  const MANAGER = { ...SESSION, admin_permissions: JSON.stringify({ 'manage-devices': true, 'close-business-day': true }) };
  function restoreHub(hold: Record<string, unknown>) {
    const hub = Object.assign(fakeHub(), { held: true, hold });
    const inner = hub.fetch;
    hub.fetch = (url: string, init?: unknown) => {
      if (url === '/health') return Promise.resolve(jsonResponse(200, { data: { status: 'ready', host_checks: [], restore_held: hub.held } }));
      if (url === '/admin/queries/restore-hold') {
        hub.queried.push(url);
        return Promise.resolve(jsonResponse(200, { data: hub.held ? hub.hold : { held: false } }));
      }
      return inner(url, init);
    };
    return hub;
  }
  const HOLD = { held: true, restore_id: 'r-1', backup_at: NOW - 6 * DAY, age_ms: 6 * DAY, days: 6, jump: 30_000, confirm_at: NOW, clock_trusted: true, old_backup: true, second_confirmation: true, unread: [] };
  const confirmBody = (hub: ReturnType<typeof restoreHub>) => hub.sent.filter((s) => s.url === '/admin/commands/confirm-restore').map((s) => (s.body as { payload: unknown }).payload);

  it('held → the banner for everyone; no Confirm without close-business-day; not held → neither', async () => {
    const source = await html();
    const readOnly = await runPage(source, { store: STORE, session: SESSION, fetch: restoreHub(HOLD).fetch });
    expect(textOf(readOnly.screen)).toContain(EN['admin.restore.banner']);
    expect(readOnly.find('restore_confirm')).toBeUndefined();
    const free = restoreHub(HOLD);
    free.held = false;
    const page = await runPage(source, { store: STORE, session: MANAGER, fetch: free.fetch });
    expect(textOf(page.screen)).not.toContain(EN['admin.restore.banner']);
    expect(page.find('restore_confirm')).toBeUndefined();
  });

  it('the backup time and age; paper numbers → ConfirmRestore; done → the next number, banner gone', async () => {
    const source = await html();
    const hub = restoreHub({ ...HOLD, backup_at: NOW - 2 * DAY, age_ms: 2 * DAY, days: 2, jump: 10_000, old_backup: false, second_confirmation: false });
    hub.answers['/admin/commands/confirm-restore'] = () => {
      hub.held = false;
      return jsonResponse(200, { data: { result: { floors: { sale: 10_249, credit: 10_006 }, jump: 10_000, days: 2, next: { sale: 10_250, credit: 10_007 } } } });
    };
    const page = await runPage(source, { store: STORE, session: MANAGER, fetch: hub.fetch });
    const section = page.find('restore_confirm')!;
    expect(textOf(section)).toContain(EN['admin.restore.age_days'].replace('{n}', '2'));
    page.find('restore_sale')!.value = '250';
    page.find('restore_credit')!.value = '7';
    await page.click(page.find('restore_go')!);
    expect(confirmBody(hub)).toEqual([{ highest_sale_on_paper: 250, highest_credit_on_paper: 7, none_found_confirmed: false, old_backup_confirmed: false, confirm_large: false }]);
    expect(textOf(page.screen)).toContain(EN['admin.restore.confirmed'].replace('{n}', '10250'));
    expect(textOf(page.screen)).not.toContain(EN['admin.restore.banner']);
  });

  it('v0.21 BR-16: one series found, the other none → the button reads "Confirm (an empty box = none found)"', async () => {
    const source = await html();
    const hub = restoreHub({ ...HOLD, backup_at: NOW - 2 * DAY, age_ms: 2 * DAY, days: 2, jump: 10_000, old_backup: false, second_confirmation: false });
    hub.answers['/admin/commands/confirm-restore'] = () => jsonResponse(200, { data: { result: { floors: { sale: 10_249, credit: 10_000 }, jump: 10_000, days: 2, next: { sale: 10_250, credit: 10_001 } } } });
    const page = await runPage(source, { store: STORE, session: MANAGER, fetch: hub.fetch });
    const button = page.find('restore_none')!;
    expect(textOf(button)).toBe('Confirm (an empty box = none found)');
    page.find('restore_sale')!.value = '250';
    await page.click(button);
    expect(confirmBody(hub)).toEqual([{ highest_sale_on_paper: 250, highest_credit_on_paper: null, none_found_confirmed: true, old_backup_confirmed: false, confirm_large: false }]);
  });

  it('old backup + "none found" → the second confirmation naming the age → old_backup_confirmed', async () => {
    const source = await html();
    const hub = restoreHub(HOLD);
    hub.answers['/admin/commands/confirm-restore'] = () => jsonResponse(200, { data: { result: { floors: { sale: 30_002, credit: 29_999 }, jump: 30_000, days: 6, next: { sale: 30_003, credit: 30_000 } } } });
    const page = await runPage(source, { store: STORE, session: MANAGER, fetch: hub.fetch });
    await page.click(page.find('restore_none')!);
    expect(confirmBody(hub)).toEqual([]);
    expect(textOf(page.screen)).toContain(EN['admin.restore.second_old'].replace('{n}', '6'));
    await page.click(page.find('restore_second')!);
    expect(confirmBody(hub)).toEqual([{ highest_sale_on_paper: null, highest_credit_on_paper: null, none_found_confirmed: true, old_backup_confirmed: true, confirm_large: false }]);
  });

  it('the clock not trusted → the date question first; No → the fix text and no Confirm; Yes → the form, "none found" asks twice', async () => {
    const source = await html();
    const hub = restoreHub({ ...HOLD, backup_at: NOW - DAY, age_ms: DAY, days: 1, jump: 10_000, old_backup: false, clock_trusted: false, second_confirmation: true });
    const page = await runPage(source, { store: STORE, session: MANAGER, fetch: hub.fetch });
    expect(page.find('restore_date_question')).toBeDefined();
    expect(page.find('restore_go')).toBeUndefined();
    await page.click(page.find('restore_date_no')!);
    expect(textOf(page.screen)).toContain(EN['admin.restore.date_fix']);
    expect(page.find('restore_go')).toBeUndefined();
    const again = await runPage(source, { store: STORE, session: MANAGER, fetch: hub.fetch });
    await again.click(again.find('restore_date_yes')!);
    await again.click(again.find('restore_none')!);
    expect(textOf(again.screen)).toContain(EN['admin.restore.second_clock']);
    expect(again.find('restore_second')).toBeDefined();
  });

  it('v0.23 BR-34: the clock not trusted → after the date question the screen names the bigger jump; a trusted clock shows no such line', async () => {
    const source = await html();
    const hub = restoreHub({ ...HOLD, backup_at: NOW - DAY, age_ms: DAY, days: 1, jump: 60_008, old_backup: false, clock_trusted: false, second_confirmation: true });
    const page = await runPage(source, { store: STORE, session: MANAGER, fetch: hub.fetch });
    await page.click(page.find('restore_date_yes')!);
    expect(textOf(page.find('restore_confirm')!)).toContain(EN['admin.restore.jump_untrusted'].replace('{n}', '60008'));
    const fine = await runPage(source, { store: STORE, session: MANAGER, fetch: restoreHub({ ...HOLD, old_backup: false, second_confirmation: false }).fetch });
    expect(textOf(fine.find('restore_confirm')!)).not.toContain(EN['admin.restore.jump_untrusted'].split('{n}')[0]!);
  });

  it('v0.23 BR-40: a 422 confirm_large caused only by a damaged restores.json → its own text (not "check the number"), then confirm_large', async () => {
    const source = await html();
    const hub = restoreHub({ ...HOLD, old_backup: false, second_confirmation: false });
    let calls = 0;
    hub.answers['/admin/commands/confirm-restore'] = () => {
      calls += 1;
      return calls === 1
        ? jsonResponse(422, { error: { code: 'RESTORE_CONFIRMATION_REQUIRED', details: { needed: 'confirm_large', days: 6, jump: 30_000, clock_trusted: true, record_damaged: true } } })
        : jsonResponse(200, { data: { result: { floors: { sale: 59_999, credit: 29_999 }, jump: 30_000, days: 6, next: { sale: 60_000, credit: 30_000 } } } });
    };
    const page = await runPage(source, { store: STORE, session: MANAGER, fetch: hub.fetch });
    await page.click(page.find('restore_none')!);
    expect(textOf(page.screen)).toContain(EN['admin.restore.record_damaged']);
    expect(EN['admin.restore.record_damaged']).toBe("The PC's restore record is damaged: the numbers jump higher. Confirm to go on.");
    expect(textOf(page.screen)).not.toContain(EN['admin.restore.large']);
    await page.click(page.find('restore_large')!);
    expect(confirmBody(hub)).toEqual([
      { highest_sale_on_paper: null, highest_credit_on_paper: null, none_found_confirmed: true, old_backup_confirmed: false, confirm_large: false },
      { highest_sale_on_paper: null, highest_credit_on_paper: null, none_found_confirmed: true, old_backup_confirmed: false, confirm_large: true },
    ]);
    expect(textOf(page.screen)).toContain(EN['admin.restore.confirmed'].replace('{n}', '60000'));
  });

  it('a number far above the jump → the large-number confirmation → confirm_large; unread prior → the extra banner', async () => {
    const source = await html();
    const hub = restoreHub({ ...HOLD, old_backup: false, second_confirmation: false, unread: ['data-old'] });
    let calls = 0;
    hub.answers['/admin/commands/confirm-restore'] = () => {
      calls += 1;
      return calls === 1
        ? jsonResponse(422, { error: { code: 'RESTORE_CONFIRMATION_REQUIRED', details: { needed: 'confirm_large', days: 6, jump: 30_000, clock_trusted: true } } })
        : jsonResponse(200, { data: { result: { floors: { sale: 99_999 + 29_999, credit: 29_999 }, jump: 30_000, days: 6, next: { sale: 129_999, credit: 30_000 } } } });
    };
    const page = await runPage(source, { store: STORE, session: MANAGER, fetch: hub.fetch });
    expect(textOf(page.screen)).toContain(EN['admin.restore.unread']);
    page.find('restore_sale')!.value = '99999';
    page.find('restore_credit')!.value = '1';
    await page.click(page.find('restore_go')!);
    expect(textOf(page.screen)).toContain(EN['admin.restore.large']);
    await page.click(page.find('restore_large')!);
    expect(confirmBody(hub).map((p) => (p as { confirm_large: boolean }).confirm_large)).toEqual([false, true]);
  });

  it('10 v0.21 §9: the screen reads `needed` of 422 RESTORE_CONFIRMATION_REQUIRED (old backup → the second confirmation; anything else → its sentence); a 400 never steers it', async () => {
    const source = await html();
    const hub = restoreHub({ ...HOLD, old_backup: false, second_confirmation: false });
    const answers = [
      jsonResponse(422, { error: { code: 'RESTORE_CONFIRMATION_REQUIRED', details: { needed: 'old_backup_confirmed', days: 6, jump: 30_000, clock_trusted: false } } }),
      jsonResponse(200, { data: { result: { floors: { sale: 30_002, credit: 29_999 }, jump: 30_000, days: 6, next: { sale: 30_003, credit: 30_000 } } } }),
    ];
    hub.answers['/admin/commands/confirm-restore'] = () => answers.shift()!;
    const page = await runPage(source, { store: STORE, session: MANAGER, fetch: hub.fetch });
    await page.click(page.find('restore_none')!);
    expect(page.find('restore_second')).toBeDefined();
    await page.click(page.find('restore_second')!);
    expect(confirmBody(hub).map((p) => (p as { old_backup_confirmed: boolean }).old_backup_confirmed)).toEqual([false, true]);

    const other = restoreHub({ ...HOLD, old_backup: false, second_confirmation: false });
    const replies = [
      jsonResponse(400, { error: { code: 'VALIDATION_FAILED', details: { field: 'confirm_large', issues: [] } } }),
      jsonResponse(422, { error: { code: 'RESTORE_CONFIRMATION_REQUIRED', details: { needed: 'none_found_confirmed', days: 6, jump: 30_000, clock_trusted: true } } }),
    ];
    other.answers['/admin/commands/confirm-restore'] = () => replies.shift()!;
    const p2 = await runPage(source, { store: STORE, session: MANAGER, fetch: other.fetch });
    p2.find('restore_sale')!.value = '99999';
    p2.find('restore_credit')!.value = '1';
    await p2.click(p2.find('restore_go')!);
    expect(p2.find('restore_large')).toBeUndefined();
    expect(textOf(p2.screen)).toContain(EN['errors.VALIDATION_FAILED']);
    await p2.click(p2.find('restore_go')!);
    expect(textOf(p2.screen)).toContain(EN['errors.RESTORE_CONFIRMATION_REQUIRED']);
  });
});
