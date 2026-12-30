import { createServer } from 'node:net';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { renderText } from '@pos/domain';
import type { BranchConfig, DirectoryInput, EventDraft, SnapshotDelivery } from '@pos/events';
import { DEFAULT_ROLES } from '../../cloud/src/modules/staff-roles/default-roles';
import { noneAdapter } from '../../hub/src/billing/fiscal/none';
import { registerFiscalAdapter } from '../../hub/src/billing/fiscal/port';
import { registeredTicks, registerTick, startTickLoop } from '../../hub/src/alerts/tick';
import { activeSessionsOf, endSession } from '../../hub/src/auth/session-store';
import { firesAlertsPriorityTick, firesAlertsTick } from '../../hub/src/engine-host/fires-alerts-tick';
import { firesTick } from '../../hub/src/engine-host/fires-tick';
import { hubTime } from '../../hub/src/lib/hub-time';
import { cryptoSecrets } from '../../hub/src/lib/secrets';
import { renderJob } from '../../hub/src/print/render/jobs';
import { branchConfig, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { billingDirectory } from '../../hub/test/billing/fixtures';
import { testIdGen } from '../../hub/src/lib/ids';
import { pinHash, PIN } from '../../hub/test/helpers/fixtures';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../../hub/test/helpers/test-hub';
import { fixtureMenu, openDay } from '../../hub/test/orders/fixtures';
import { toStage } from '../../hub/test/voids/fixtures';
import { en, fill } from '../src/i18n/en';
import { ur } from '../src/i18n/ur';
import * as ui from './helpers/dine-ui';

// 12 Delivery end to end (CLAUDE.md pipeline 9; 12 v1.5 §8, §10; owner 2026-12-20): the shared hub and helpers of the
// 12-delivery-<a, b, …>.spec.ts files. Each file boots its OWN fresh hub in the spec's worker (as the golden service's
// chunks do, 02-golden-service-shared.ts): delivery on (two areas, a nickname, a charge rule), the billing gate ON
// (`deliveryBillingReady`), the cloud's DEFAULT_ROLES (Owner, Manager, Cashier, Order taker) plus the default Rider role,
// a cashier kiosk with the Delivery screen, a manager's kiosk and a kitchen screen. The steps go through the screens; a
// step's setup state (an order to dispatch, a blacklisted number) is built through commands, never written to the DB.
// The kitchen "cooks" through the same fixture the golden day uses (toStage + MarkReadyToServe on the Pass point).
// Rider settle (#8) is not built (blocked on lane-10's close-split.ts): every flow ends at Delivered / came back.

export const PEOPLE = {
  owner: { staff_id: 'S_OWNER', name: 'Owner', pin: PIN.a },
  manager: { staff_id: 'S_MGR', name: 'Manager', pin: PIN.b },
  cashier: { staff_id: 'S_CASH', name: 'Cashier', pin: PIN.c },
  rider: { staff_id: 'S_RIDER', name: 'Bilal', pin: '4321' },
  rider2: { staff_id: 'S_RIDER2', name: 'Usman', pin: '4322' },
} as const;
export type Who = keyof typeof PEOPLE;

export const AREAS = {
  lake: { area_id: 'A_LAKE', name: 'Lake City', travel_ms: 1_200_000 },
  old: { area_id: 'A_OLD', name: 'Old Town', travel_ms: 900_000 },
} as const;

export const DELIVERY: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 15_000,
  float_max_minor: 500_000,
  areas: [
    { area_id: AREAS.lake.area_id, name: AREAS.lake.name, travel_ms: AREAS.lake.travel_ms, min_order_minor: null, is_active: true, sort: 0 },
    // ⚠️ 12 v1.5 DR-4: Old Town is found by its nickname "Clock Tower"
    { area_id: AREAS.old.area_id, name: AREAS.old.name, travel_ms: AREAS.old.travel_ms, min_order_minor: null, is_active: true, sort: 1, aliases: ['Clock Tower'] },
  ],
  charge_rules: [{ rule_id: 'CR_LAKE', area_id: AREAS.lake.area_id, min_amount_minor: null, max_amount_minor: null, charge_minor: 10_000 }],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' },
};

/** the kiosk screens: the Delivery screen (05a S-1) with takeaway, the desk and the manager tools */
const SCREENS = ['takeaway', 'cashier', 'manager', 'delivery'] as const;

export interface DlDevice {
  token: string;
  device_id: string;
  device_type: 'cashier_kiosk' | 'tablet' | 'kds' | 'rider';
}
export interface DeliveryHub {
  hub: TestHub;
  baseURL: string;
  tenant_id: string;
  branch_id: string;
  counter: DlDevice;
  managerKiosk: DlDevice;
  /** the dispatch tablet (everyone) and the manager's own tablet (listed) — the board's landscape layout */
  tablet: DlDevice;
  managerTablet: DlDevice;
  kds: DlDevice;
  /** every kitchen ticket queued so far, as the paper reads */
  kitchenTickets(): string[];
  /** the order's kitchen ticket once the engine fires it (the hub's clock moves on a minute a poll) */
  ticketFor(label: string): Promise<string>;
  /** the kitchen cooks every line of the order and the Pass marks its bag ready (03b MarkReadyToServe) */
  ready(order_id: string): Promise<void>;
  /** the hub's clock moves on (the screens see it at their next tick) */
  minutes(n: number): void;
  close(): Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const a = s.address();
      s.close(() => (typeof a === 'object' && a !== null ? resolve(a.port) : reject(new Error('no port'))));
    });
  });
}

async function directory(): Promise<DirectoryInput> {
  const base = await billingDirectory();
  const rider = DEFAULT_ROLES.find((r) => r.default_key === 'rider')!;
  return {
    ...base,
    roles: [
      ...base.roles.map((r) => ({ ...r, session_idle_ttl_ms: 8 * 3_600_000 })),
      {
        role_id: 'R_RIDER',
        name: rider.name,
        session_idle_ttl_ms: rider.session_idle_ttl_ms,
        permissions: rider.grants.map((g) => ({ permission: g.permission, grant_type: 'allowed' as const, approver_role_id: null, approver_role_ids: [], scope: 'branch' as const })),
      },
    ],
    staff: [
      ...base.staff.filter((s) => s.staff_id !== 'S_WAIT'),
      ...(await Promise.all(
        [PEOPLE.rider, PEOPLE.rider2].map(async (r) => ({ staff_id: r.staff_id, display_name: r.name, pin_hash: await pinHash(r.pin), role_ids: ['R_RIDER'], denied_permissions: [], lead_staff_id: null, floor_ids: [] })),
      )),
    ],
  };
}

export async function bootDeliveryHub(o: { rider_app: boolean } = { rider_app: false }): Promise<DeliveryHub> {
  registerFiscalAdapter(noneAdapter);
  const port = await freePort();
  const hub = await createTestHub({ config: { advertised_host: '127.0.0.1', http_port: port } });
  Object.assign(hub.deps.secrets, cryptoSecrets);
  await seedDirectory(hub, await directory());
  // 12 v1.4 12-Q20 (owner 2026-12-19): 05 is stable, the billing gate is ON
  hub.deps.deliveryBillingReady = () => true;
  openDay(hub, { menu: { ...fixtureMenu(), delivery: { ...DELIVERY, ...(o.rider_app ? { rider_app_enabled: true } : {}) } } as BranchConfig });
  const branch_id = hub.deps.config.provisioned!.branch_id;
  const hubEvent = (event_type: string, payload: Record<string, unknown>) => {
    hub.clock.advance(1_000);
    hub.deps.writer.run((tx) => tx.append([{ stream_type: 'hub', stream_id: branch_id, event_type, schema_version: 1, payload, occurred_at: hub.clock.branchNow(), actor_id: null, device_id: 'hub-admin' } as EventDraft]));
  };
  // a counter printer for the bill and the rider slip, and the kitchen's printer (the jobs stay queued: read as text)
  hubEvent('PrinterSaved', { printer_id: 'PR_DL_COUNTER', name: 'Counter printer', connection: 'lan', address: '127.0.0.1:9', paper_width_mm: 80, archived: false });
  hubEvent('BillRouteSet', { scope: 'default', ref_id: '', printer_id: 'PR_DL_COUNTER' });
  hubEvent('PrinterSaved', { printer_id: 'PR_DL_KITCHEN', name: 'Kitchen printer', connection: 'lan', address: '127.0.0.1:9', paper_width_mm: 80, archived: false });
  hubEvent('StationOutputSet', { station_id: 'S1', mode: 'both', printer_id: 'PR_DL_KITCHEN', show_taker: true, show_order_id: false });
  const counter = pairDevice(hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'everyone', screens: [...SCREENS] } });
  // the manager's own desk: listed (05a §3.3a — a manager's listed-only answers need it)
  const managerKiosk = pairDevice(hub, { type: 'cashier_kiosk', name: 'Manager desk', profile: { access: 'listed', staff_ids: [PEOPLE.manager.staff_id, PEOPLE.owner.staff_id], screens: [...SCREENS] } });
  const tablet = pairDevice(hub, { type: 'tablet', name: 'Dispatch tablet', profile: { access: 'everyone', screens: [...SCREENS] } });
  const managerTablet = pairDevice(hub, { type: 'tablet', name: 'Manager tablet', profile: { access: 'listed', staff_ids: [PEOPLE.manager.staff_id, PEOPLE.owner.staff_id], screens: [...SCREENS] } });
  const kds = pairDevice(hub, { type: 'kds', stationId: 'S1', name: 'Kitchen screen' });
  // the kitchen's own ticks (fires, running late), as boot registers them (03a §6.2, §6.2a): the test hub has none
  for (const t of [firesTick, firesAlertsTick, firesAlertsPriorityTick]) if (!registeredTicks().some((r) => r.name === t.name)) registerTick(t);
  const stopTick = startTickLoop(hub.deps, hub.app.log);
  await hub.app.listen({ host: '127.0.0.1', port });
  const kitchenTickets = (): string[] =>
      (hub.deps.db.prepare(`SELECT ticket_id FROM print_jobs WHERE kind = 'kitchen' AND ticket_id IS NOT NULL ORDER BY rowid`).pluck().all() as string[]).flatMap((ticket_id) => {
        const doc = renderJob({ db: hub.deps.db, state: hub.deps.state.get() as never, now: hub.clock.branchNow(), utc_offset_ms: hubTime(hub.clock).utc_offset_ms, width_cols: 48 }, { kind: 'kitchen', ticket_id, is_reprint: false });
        return doc === null ? [] : [renderText(doc, 48)];
      });
  const dev = (d: { deviceId: string; token: string }, device_type: DlDevice['device_type']): DlDevice => ({ token: d.token, device_id: d.deviceId, device_type });
  return {
    hub,
    baseURL: `http://127.0.0.1:${port}`,
    tenant_id: 'tenant-a',
    branch_id,
    counter: dev(counter, 'cashier_kiosk'),
    managerKiosk: dev(managerKiosk, 'cashier_kiosk'),
    tablet: dev(tablet, 'tablet'),
    managerTablet: dev(managerTablet, 'tablet'),
    kds: dev(kds, 'kds'),
    kitchenTickets,
    ready: async (order_id) => {
      const lines = Object.values((hub.deps.state.get() as { lines: Record<string, { order_id: string; order_item_id: string; point_id: string | null }> }).lines).filter((l) => l.order_id === order_id);
      toStage(hub, order_id, lines.map((l) => l.order_item_id), 'done');
      const points = [...new Set(lines.map((l) => l.point_id).filter((p): p is string => p !== null))];
      const s = openSession(hub, { kind: 'staff', staffId: PEOPLE.manager.staff_id, deviceId: kds.deviceId, legacyProfile: false });
      try {
        for (const point_id of points.length > 0 ? points : [branchConfig()?.points[0]?.point_id ?? 'P1']) {
          const res = await fetch(`http://127.0.0.1:${port}/commands/mark-ready-to-serve`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${kds.token}`, 'x-session-token': s.token },
            body: JSON.stringify({ command_id: `dl-ready-${order_id}-${point_id}`, tenant_id: 'tenant-a', branch_id, command_type: 'MarkReadyToServe', payload: { order_id, point_id }, occurred_at: hub.clock.branchNow(), actor_id: PEOPLE.manager.staff_id, device_id: kds.deviceId }),
          });
          if (res.status !== 200) throw new Error(`MarkReadyToServe ${res.status}: ${await res.text()}`);
        }
      } finally {
        // a real kitchen screen never holds a staff session
        hub.deps.writer.run((tx) => {
          for (const x of activeSessionsOf(tx.db, { deviceId: kds.deviceId, kind: 'staff' })) endSession(tx, x, 'logout', null, null, kds.deviceId);
        });
      }
    },
    minutes: (n) => hub.clock.advance(n * 60_000),
    ticketFor: async (label) => {
      // the engine fires the order's lines on its own tick as the hub's clock moves on (a minute a poll)
      let found: string | undefined;
      await expect
        .poll(
          () => {
            found = kitchenTickets().find((t) => t.includes(label));
            if (found === undefined) hub.clock.advance(60_000);
            return found !== undefined;
          },
          { message: `a kitchen ticket for ${label}`, timeout: 30_000, intervals: [250] },
        )
        .toBe(true);
      return found!;
    },
    close: async () => {
      stopTick();
      swapBranchConfig(null);
      await hub.close();
    },
  };
}

// ------------------------------------------------------------------------------------------------ the file's hub

export let d: DeliveryHub;
let seq = 0;

export interface Reply {
  status: number;
  body: { data?: { result?: Record<string, unknown> } & Record<string, unknown>; error?: { code: string; details?: Record<string, unknown> } };
}

/** a person's own session on a device, for a step's setup through commands (the steps themselves use the screens) */
export class Person {
  token = '';
  constructor(
    readonly who: Who,
    readonly device: DlDevice,
  ) {}
  get staff_id(): string {
    return PEOPLE[this.who].staff_id;
  }
  open(): this {
    // one staff session per device: an earlier step's setup session on this device ends first
    d.hub.deps.writer.run((tx) => {
      for (const x of activeSessionsOf(tx.db, { deviceId: this.device.device_id, kind: 'staff' })) endSession(tx, x, 'logout', null, null, this.device.device_id);
    });
    this.token = openSession(d.hub, { kind: 'staff', staffId: this.staff_id, deviceId: this.device.device_id }).token;
    return this;
  }
  async command(request: APIRequestContext, type: string, payload: Record<string, unknown>): Promise<Reply> {
    seq += 1;
    const kebab = type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    const res = await request.post(`${d.baseURL}/commands/${kebab}`, {
      headers: { Authorization: `Bearer ${this.device.token}`, 'X-Session-Token': this.token },
      data: {
        command_id: `dl-e2e-${process.pid}-${seq}`,
        tenant_id: d.tenant_id,
        branch_id: d.branch_id,
        command_type: type,
        payload,
        // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
        occurred_at: Date.now(),
        actor_id: this.staff_id,
        device_id: this.device.device_id,
      },
    });
    return { status: res.status(), body: (await res.json()) as Reply['body'] };
  }
}

/** the e2e's ids (F §6.7: an IdGen, never a bare ulid()); one per file's worker, as the file's hub is its own */
export const ids = testIdGen();

/** The app's own English words (files a and b run the screens in English). */
export function tr(key: keyof typeof en, values: Record<string, string> = {}): string {
  return fill(en[key], values);
}
/** ⚠️ 12 v1.5 §10 test 78 / E1: the screen's own words in either language (file c runs en and ur) */
export type Lang = 'en' | 'ur';
export const LANGS: readonly Lang[] = ['en', 'ur'];
export function trl(lang: Lang, key: keyof typeof en, values: Record<string, string> = {}): string {
  return fill(lang === 'ur' ? (ur[key] ?? en[key]) : en[key], values);
}
export const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** the visible text without the bidi isolates the app wraps numbers and names in */
export const plain = (text: string): string => text.replace(/[\u2066-\u2069]/g, '');

/**
 * every 12-delivery-<x>.spec.ts calls this first: its OWN fresh hub, closed after the file. `projects` are the
 * Playwright projects the file runs on (the others skip): the counter flows on the kiosk, the board on the landscape tablet.
 */
type Project = 'kiosk' | 'tablet-landscape';
/** ⚠️ 12r v0.12 §3.1a: the `12-` files run with the rider app off, as on every branch until its owner turns it on… */
export const deliveryFile = (...projects: Project[]): void => ownHub(projects, false);
/** …and the `12r-` files with it on */
export const riderAppFile = (...projects: Project[]): void => ownHub(projects, true);

function ownHub(projects: Project[], rider_app: boolean): void {
  const here = () => (projects as string[]).includes(test.info().project.name);
  test.describe.configure({ mode: 'serial' });
  test.use({ actionTimeout: 15_000 });
  test.setTimeout(180_000);
  test.beforeAll(async () => {
    if (!here()) return;
    d = await bootDeliveryHub({ rider_app });
  });
  test.afterAll(async () => {
    if (!here()) return;
    await d?.close();
  });
  test.beforeEach(() => {
    test.skip(!here(), `the ${projects.join(' and ')} project runs this file`);
  });
}

export const VIEWPORT = { kiosk: { width: 1920, height: 1080 }, 'tablet-landscape': { width: 1280, height: 800 } } as const;

/** a person signed in on a device's screen in a fresh browser context */
export async function screen(browser: Browser, device: DlDevice, who: Who, viewport: { width: number; height: number }, lang: Lang = 'en'): Promise<ui.Screen> {
  const s = await ui.screenOn(browser, d.baseURL, device, { viewport, lang });
  await ui.signInLanded(s.page, PEOPLE[who].name, PEOPLE[who].pin);
  return s;
}

/** the Delivery screen (12 §8 Board) */
export async function deliveryTab(page: Page, lang: Lang = 'en'): Promise<void> {
  await page.goto(`${d.baseURL}/staff/?lang=${lang}#/delivery`);
  await expect(page.locator('.dl.dl-s--board')).toBeVisible();
}

/** Board → New delivery: the generic order screen with the delivery panel (12 §8) */
export async function newDelivery(page: Page, lang: Lang = 'en'): Promise<void> {
  await deliveryTab(page, lang);
  await page.getByRole('button', { name: trl(lang, 'dl.board.new_order') }).first().click();
  await expect(page.locator('[data-delivery-panel=""]')).toBeVisible();
}

export const menuTile = (page: Page, name: string) => page.locator(`.mi[aria-label="${name}"]`);
export const panel = (page: Page) => page.locator('[data-delivery-panel]');
export const sendButton = (page: Page, lang: Lang = 'en') => page.locator('.cart').getByRole('button', { name: new RegExp(`^${escapeRe(trl(lang, 'cart.send'))}`) });

/** the sent card (frame OrderSent): its D-label ("D12") and its "name · At the door by …" line */
export async function sentCard(page: Page): Promise<{ label: string; line: string }> {
  const token = page.locator('[role="dialog"] .token', { has: page.locator('#send-t') });
  await expect(token.locator('#send-t')).toHaveText(/ sent$/);
  const label = plain((await token.locator('b.num').textContent()) ?? '').trim();
  const line = plain((await token.locator('span[dir="auto"]').first().textContent()) ?? '').trim();
  return { label, line };
}

/** the order id the hub minted for a D-label (a read, to drive the kitchen fixture) */
export function orderOf(label: string): string {
  const n = Number(label.replace(/^D/, ''));
  const row = d.hub.deps.db.prepare(`SELECT order_id FROM orders WHERE order_type = 'delivery' AND token = ? ORDER BY rowid DESC LIMIT 1`).get(n) as { order_id: string } | undefined;
  if (row === undefined) throw new Error(`no delivery ${label}`);
  return row.order_id;
}

/** the newest request of a kind (its card goes to the manager; the step answers it on the manager's own session) */
export function newestAlert(kind: string): string {
  const id = d.hub.deps.db.prepare('SELECT alert_id FROM alerts WHERE kind = ? ORDER BY rowid DESC LIMIT 1').pluck().get(kind) as string | undefined;
  if (id === undefined) throw new Error(`no ${kind} request`);
  return id;
}

/** a COD delivery placed through the command (a board step's setup: the call itself is file a's) */
export async function placeDelivery(request: APIRequestContext, by: Person, o: { phone: string; name: string; area_id: string; address: string }): Promise<string> {
  const order_id = ids.next();
  const r = await by.command(request, 'SubmitOrder', {
    order_id,
    order_type: 'delivery',
    delivery: { phone: o.phone, customer_name: o.name, pay_plan: 'cod', area_id: o.area_id, address_text: o.address },
    lines: [{ order_item_id: `DL_${order_id.slice(-10)}`, item_id: 'I_NAAN', quantity: 1 }],
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return order_id;
}

export function keyOf(order_id: string): { state: string; token_label: string; address_text: string | null } {
  const k = d.hub.deps.db.prepare('SELECT state FROM delivery_keys WHERE root_order_id = ?').get(order_id) as { state: string };
  const o = d.hub.deps.db.prepare('SELECT token FROM orders WHERE order_id = ?').get(order_id) as { token: number };
  const t = d.hub.deps.db.prepare("SELECT text FROM delivery_texts WHERE subject_id = ? AND field = 'address_text'").pluck().get(order_id) as string | undefined;
  return { state: k.state, token_label: `D${o.token}`, address_text: t ?? null };
}

// ------------------------------------------------------------------------------------------------ the board's steps

export const bag = (page: Page, order_id: string) => page.locator(`.dl-rdy .dl-bag[data-order="${order_id}"]`);
export const lane = (page: Page, staff_id: string) => page.locator(`.dl-lane[data-rider="${staff_id}"]`);
export const drawer = (page: Page) => page.locator('section.tk-drawer');

/** Riders → mark a rider in for the day (DR-15 #15); 12-Q45: only marked-in riders get a Send button */
export async function markIn(page: Page, who: 'rider' | 'rider2', lang: Lang = 'en'): Promise<void> {
  await page.locator('[data-open="riders"]').click();
  const row = page.locator(`li[data-rider="${PEOPLE[who].staff_id}"]`);
  await expect(row).toHaveAttribute('data-state', 'not_in');
  await row.getByRole('button', { name: trl(lang, 'dl.riders.mark_in') }).click();
  await expect(row).toHaveAttribute('data-state', 'free');
  await page.keyboard.press('Escape');
  await expect(row).toHaveCount(0);
}

/** pick the bag → the rider's Send → the load check → Send: the trip is out after the 5 s undo */
export async function sendWith(page: Page, order_id: string, who: 'rider' | 'rider2', label: string, lang: Lang = 'en'): Promise<void> {
  await bag(page, order_id).click();
  await expect(bag(page, order_id)).toHaveAttribute('aria-pressed', 'true');
  await lane(page, PEOPLE[who].staff_id).getByRole('button', { name: trl(lang, 'dl.board.send_with_one', { name: PEOPLE[who].name }) }).click();
  const load = page.getByRole('dialog', { name: trl(lang, 'dl.load.title', { name: PEOPLE[who].name }) });
  await expect(load.locator(`.dl-bag[data-order="${order_id}"]`)).toContainText(label);
  await load.getByRole('button', { name: trl(lang, 'dl.load.send', { name: PEOPLE[who].name }) }).click();
}

/** out with a rider, then back: open the stop on his lane → Came back → reason (and the manager's blacklist tick) */
export async function outThenBack(page: Page, order_id: string, who: 'rider' | 'rider2', label: string, reason: string, blacklist: boolean, lang: Lang = 'en'): Promise<void> {
  await sendWith(page, order_id, who, label, lang);
  await expect.poll(() => keyOf(order_id).state, { timeout: 15_000 }).toBe('out');
  await lane(page, PEOPLE[who].staff_id).locator('.dl-stop', { hasText: label }).click();
  await drawer(page).locator('[data-dd="came_back"]').click();
  const why = page.locator('.dd-sheet--came_back');
  await why.locator(`[data-reason="${reason}"]`).click();
  if (blacklist) await why.locator('[data-dd-blacklist]').check();
  await why.locator('[data-dd-go]').click();
  await expect.poll(() => keyOf(order_id).state, { timeout: 10_000 }).toBe('came_back');
  await expect(drawer(page).locator(`[data-came-back="${reason}"]`)).toBeVisible();
}

/** an addition to a waiting delivery placed through the command (02b `adds_to_order_id`, 12 test 3) */
export async function addTo(request: APIRequestContext, by: Person, root_order_id: string): Promise<string> {
  const order_id = ids.next();
  const r = await by.command(request, 'SubmitOrder', { order_id, order_type: 'delivery', adds_to_order_id: root_order_id, lines: [{ order_item_id: `DA_${order_id.slice(-10)}`, item_id: 'I_NAAN', quantity: 1 }] });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return order_id;
}
