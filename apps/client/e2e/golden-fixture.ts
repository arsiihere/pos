import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { BUSINESS_DAY_END_LOCAL_MS_DEFAULT, businessDayLatestMs, renderText, type Doc } from '@pos/domain';
import { rateBpRates, type BranchConfig, type ConfigItem, type DirectoryInput, type EventDraft, type SnapshotBilling } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { hubBilling } from '../../hub/src/billing/defaults';
import { noneAdapter } from '../../hub/src/billing/fiscal/none';
import { registerFiscalAdapter } from '../../hub/src/billing/fiscal/port';
import { alerts } from '../../hub/src/alerts/raise';
import { hubTime } from '../../hub/src/lib/hub-time';
import { createPaperFallback } from '../../hub/src/print/fallback';
import { createPrintStatus } from '../../hub/src/print/status';
import { createPrintWorker, type PrintWorkerHooks } from '../../hub/src/print/worker';
import { printedLinesAcked } from '../../hub/src/ws/print-catch-up';
import { renderJob } from '../../hub/src/print/render/jobs';
import { activeSessionsOf, endSession } from '../../hub/src/auth/session-store';
import { cryptoSecrets } from '../../hub/src/lib/secrets';
import { branchConfig } from '../../hub/src/sync/branch-config-holder';
import { configPoller } from '../../hub/src/sync/config-poller';
import type { StubConfigCloud } from '../../hub/test/helpers/stub-config-cloud';
import { billingDirectory } from '../../hub/test/billing/fixtures';
import { pinHash } from '../../hub/test/helpers/fixtures';
import { createTestHub, openSession, pairDevice, seedDirectory, type DeviceProfileInput, type TestHub } from '../../hub/test/helpers/test-hub';
import { openDay } from '../../hub/test/orders/fixtures';
import { toStage } from '../../hub/test/voids/fixtures';
import { boot, type BootHandle } from '../../hub/src/lib/boot';
import { hasHubProvisioned, openDb } from '../../hub/src/db/connection';
import { appendHubProvisioned } from '../../hub/test/helpers/provisioned-db';
import { registerEngineBootSteps } from '../../hub/src/engine-host/boot-steps';
import { registeredTicks, unregisterTick } from '../../hub/src/alerts/tick';
import { registerRestaurantBootSteps } from '../../hub/src/sync/boot-steps';
import { registerPrintBootSteps } from '../../hub/src/print/boot';
import { E2E_QR } from './t1-fixture';

// ⚠️ 05 v1.0.57 (QA6 lead triage, process (1)): THE GOLDEN DAY's hub — the qa-local RUSH seed (lane-05/qa-local-setup
// qa-local/src/menu.ts + setup.ts `putBilling`), not the fixture menus: the desi menu at QA's Rs prices, the three halls,
// Cash 16 % / Card · HBL, Card · Meezan, Easypaisa, JazzCash, Bank / Raast 5 %, Rs 1 nearest rounding on cash, the
// service charge ON at 5 % (taxed as food), petty cash and advance limits Rs 5,000, drawer limit Rs 100,000, invoice
// prefix QA. People as QA's: Arsalan (owner), Imran (manager), Sana and Ali (cashiers), Owais (order taker). Devices:
// Counter 1 and Counter 2 (cashier kiosks), Owais's tablet, Imran's phone and the Karahi kitchen screen. The hub runs in
// the spec's own worker (its own SQLite under TMPDIR, its fixed clock), so the day can close without touching the shared
// e2e hub.

export const PEOPLE = {
  arsalan: { staff_id: 'S_ARSALAN', name: 'Arsalan', pin: '1111', role: 'R_OWNER' },
  imran: { staff_id: 'S_IMRAN', name: 'Imran', pin: '2222', role: 'R_MGR' },
  sana: { staff_id: 'S_SANA', name: 'Sana', pin: '4444', role: 'R_CASH' },
  ali: { staff_id: 'S_ALI', name: 'Ali', pin: '5555', role: 'R_CASH' },
  owais: { staff_id: 'S_OWAIS', name: 'Owais', pin: '6666', role: 'R_WAIT' },
} as const;
export type Who = keyof typeof PEOPLE;
/**
 * ⚠️ 05 v1.0.67 SM-5 (lead 2026-12-06, system map B5.2): Nadia, a cashier with the owner's CUSTOM role "Senior cashier"
 * (discount Allowed; her void still needs approval through Cashier), signs in on the SHARED Counter 3 only
 */
export const NADIA = { staff_id: 'S_NADIA', name: 'Nadia', pin: '7777', roles: ['R_CASH', 'R_SENIOR'] } as const;

/** QA's menu (Rs), stations as the kitchen's: Counter items are ready at once */
const ITEMS: Array<[string, string, number, 'kitchen' | 'counter']> = [
  ['Paye', 'Breakfast', 650, 'kitchen'],
  ['Beef Nihari', 'Breakfast', 750, 'kitchen'],
  ['Halwa Puri', 'Breakfast', 450, 'kitchen'],
  ['Chicken Karahi — Half', 'Karahi', 1450, 'kitchen'],
  ['Chicken Karahi — Full', 'Karahi', 2700, 'kitchen'],
  ['Mutton Karahi — Half', 'Karahi', 2400, 'kitchen'],
  ['Mutton Karahi — Full', 'Karahi', 4600, 'kitchen'],
  ['White Karahi', 'Karahi', 1650, 'kitchen'],
  ['Seekh Kabab ×6', 'BBQ', 1100, 'kitchen'],
  ['Chicken Tikka', 'BBQ', 650, 'kitchen'],
  ['Malai Boti', 'BBQ', 950, 'kitchen'],
  ['Reshmi Kabab ×6', 'BBQ', 1200, 'kitchen'],
  ['Chicken Boti', 'BBQ', 900, 'kitchen'],
  ['Daal Mash', 'Handi & Daal', 450, 'kitchen'],
  ['Daal Chana', 'Handi & Daal', 400, 'kitchen'],
  ['Chicken Handi', 'Handi & Daal', 1350, 'kitchen'],
  ['Mix Sabzi', 'Handi & Daal', 450, 'kitchen'],
  ['Naan', 'Tandoor', 40, 'kitchen'],
  ['Roghni Naan', 'Tandoor', 80, 'kitchen'],
  ['Garlic Naan', 'Tandoor', 120, 'kitchen'],
  ['Kulcha', 'Tandoor', 60, 'kitchen'],
  ['Raita', 'Sides', 120, 'counter'],
  ['Salad', 'Sides', 150, 'counter'],
  ['Lassi — Sweet', 'Drinks', 250, 'counter'],
  ['Lassi — Salted', 'Drinks', 250, 'counter'],
  ['Soft drink', 'Drinks', 150, 'counter'],
  ['Mineral water', 'Drinks', 120, 'counter'],
  ['Chai', 'Drinks', 110, 'counter'],
  ['Kashmiri Chai', 'Drinks', 180, 'counter'],
  ['Kheer', 'Desserts', 250, 'counter'],
  ['Gulab Jamun ×2', 'Desserts', 200, 'counter'],
];
const CATEGORIES = ['Breakfast', 'Karahi', 'BBQ', 'Handi & Daal', 'Tandoor', 'Sides', 'Drinks', 'Desserts'];
const FLOORS: Array<[string, Array<[string, number]>]> = [
  ['Main Hall', [['T1', 4], ['T2', 4], ['T3', 4], ['T4', 4], ['T5', 4], ['T6', 6], ['T7', 6]]],
  ['Upper Hall', [['T8', 4], ['T9', 4], ['T10', 4], ['T11', 4], ['T12', 6], ['T13', 6], ['T14', 8]]],
  ['Family Hall', [['Family 1', 10], ['Family 2', 12]]],
];

const slug = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
export const itemId = (name: string): string => {
  if (!ITEMS.some(([n]) => n === name)) throw new Error(`golden menu: no item ${name}`);
  return `GI_${slug(name)}`;
};
export const priceOf = (name: string): number => ITEMS.find(([n]) => n === name)![2] * 100;
export const tableId = (name: string): string => `GT_${slug(name)}`;
export const KITCHEN = 'S1';
export const COUNTER = 'S_COUNTER';
const TAX_CLASS = 'tc-sales';

/** QA's `putBilling` (qa-local/src/setup.ts) as the branch billing document; `sc_bp` = the service charge rate */
export function rushBilling(sc_bp: number, scope: 'every_bill' | 'dine_in' = 'every_bill'): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const qr = (mode_id: string, name: string, wallet: string, sort_order: number) => ({
    mode_id,
    name,
    kind: 'static_qr' as const,
    wallet,
    payment_class: 'digital' as const,
    reference_required: true,
    is_active: true,
    sort_order,
    authority_codes: [],
    tax_rate_bp: 500,
    qr_image: { sha256: E2E_QR.sha256, content_type: E2E_QR.content_type, data_base64: E2E_QR.data_base64 },
  });
  return {
    ...pk.settings,
    payment_modes: [
      { mode_id: 'cash', name: 'Cash', kind: 'cash', payment_class: 'cash', reference_required: false, is_active: true, sort_order: 0, authority_codes: [], tax_rate_bp: 1600 },
      { mode_id: 'card', name: 'Card · HBL', kind: 'card', payment_class: 'digital', reference_required: true, reference_pattern: '^[A-Z0-9]{6}$', is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 },
      { mode_id: 'card_meezan', name: 'Card · Meezan', kind: 'card', payment_class: 'digital', reference_required: true, reference_pattern: '^[A-Z0-9]{6}$', is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 },
      qr('easypaisa', 'Easypaisa', 'easypaisa', 2),
      qr('jazzcash', 'JazzCash', 'jazzcash', 3),
      qr('raast', 'Bank / Raast', 'bank_raast', 4),
    ],
    card_check_at_day_close: true,
    service_charge_on: true,
    service_charge_bp: sc_bp,
    // ⚠️ 05 v1.0.67 SM-1 (owner 2026-12-06): the golden day / service amounts are "Every bill" — set EXPLICITLY (the
    // built-in default for a new restaurant is "Dine-in only"); the golden day's own "Dine-in only" step swaps it
    service_charge_scope: scope,
    service_charge_tax_profile_id: TAX_CLASS,
    petty_cash_limit_minor: 5_000_00,
    advance_daily_cap_minor: 5_000_00,
    drawer_drop_limit_minor: 100_000_00,
    receipt: {
      ...pk.settings.receipt,
      header_lines: ['NTN 1234567-8'],
      footer_lines: ['Thank you! Come again.', 'QA DEMO — not a real restaurant'],
      invoice_prefix: 'QA',
    },
    jurisdiction: {
      ...pk.jurisdiction,
      rules: pk.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { ...r.buyer_id, threshold_minor: null }, rounding_step_minor: 100, rounding_mode: 'nearest' as const, rounding_applies_to: 'cash' as const })),
    },
    tax_profiles: [
      {
        tax_class_id: TAX_CLASS,
        taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }],
      },
    ],
  } as unknown as SnapshotBilling;
}

/** ⚠️ 05 v1.0.69 DQ2-1: the dine-in kit's plain options (02-dine-fixture.ts), optional */
const plainGroup = (id: string, name: string, max: number, options: Array<[string, number]>) => ({
  modifier_group_id: id,
  name,
  min_choices: 0,
  max_choices: max,
  sort_order: 0,
  has_plain_options: true,
  options: options.map(([n, rs], k) => ({ option_id: `${id}_${slug(n)}`, name: n, price_minor: rs * 100, max_quantity: 1, is_default: false, linked_item_id: null, sort_order: k })),
});
const MODIFIER_GROUPS = [plainGroup('GM_SPICE', 'Spice level', 1, [['Mild', 0], ['Medium', 0], ['Hot', 0]]), plainGroup('GM_NAAN', 'Naan', 1, [['Add butter', 20]])];
const GROUPS_OF: Record<string, string[]> = { 'Chicken Karahi — Half': ['GM_SPICE'], 'Roghni Naan': ['GM_NAAN'] };
/** ⚠️ 05 v1.0.69 DQ2-1: a plain option's id and price (Rs → minor) */
export const optionOf = (name: 'Hot' | 'Add butter'): { option_id: string; price_minor: number } =>
  name === 'Hot' ? { option_id: 'GM_SPICE_HOT', price_minor: 0 } : { option_id: 'GM_NAAN_ADD_BUTTER', price_minor: 2_000 };

export function rushMenu(sc_bp = 500): BranchConfig {
  const base = aBranchConfig();
  const s1 = base.stations[0]!;
  const plain = base.items.find((i) => i.item_id === 'I2')!;
  const cats = CATEGORIES.map((name, i) => ({ category_id: `GC_${slug(name)}`, name, sort_order: i, availability_windows: [] }));
  const items: ConfigItem[] = ITEMS.map(([name, category, price, where], i) => ({
    ...plain,
    item_id: itemId(name),
    name,
    sort_order: i,
    category_id: `GC_${slug(category)}`,
    variant_group_id: null,
    variant_name: null,
    price_minor: price * 100,
    station_id: where === 'kitchen' ? KITCHEN : COUNTER,
    cook_time_ms: where === 'kitchen' ? 600_000 : 60_000,
    tax_class_id: TAX_CLASS,
    stock_time_ms: null,
    stock_draws: [],
    max_early_ms: 3_600_000,
    // ⚠️ 05 v1.0.69 DQ2-1 (golden day 32): a priced plain option on the Roghni Naan, a free one on the Chicken Karahi
    // Half — optional (min 0), on items no screen step of the day taps, so every other step orders them as before
    ...(GROUPS_OF[name] === undefined ? {} : { modifier_group_ids: GROUPS_OF[name] }),
  }));
  return {
    ...base,
    config_version: 1,
    tax_enabled: true,
    day_min_gap_hours: 0,
    tax_classes: [{ tax_class_id: TAX_CLASS, name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    stations: [
      { ...s1, name: 'Karahi', capacity: 40 },
      // ⚠️ 01a v2.14 CS-1 / 03a v1.2.18 LN-5 (lead 2026-12-07): QA's real Counter is marked; done at fire, never late
      { ...s1, station_id: COUNTER, name: 'Counter', capacity: 40, is_counter: true },
    ],
    stock_items: [],
    variant_groups: [],
    categories: cats,
    modifier_groups: [...base.modifier_groups, ...MODIFIER_GROUPS] as BranchConfig['modifier_groups'],
    items,
    floors: FLOORS.map(([name, tables], f) => ({
      floor_id: `GF_${f}`,
      name,
      sort_order: f,
      zones: [],
      tables: tables.map(([t, seats], j) => ({ table_id: tableId(t), name: t, seats, sort_order: j, zone_id: null })),
    })) as BranchConfig['floors'],
    billing: rushBilling(sc_bp),
  };
}

async function rushDirectory(): Promise<DirectoryInput> {
  // the cloud's own DEFAULT_ROLES (01b §6.15) as the billing tests map them; QA's people with their own PINs
  const base = await billingDirectory();
  const staff = await Promise.all(
    Object.values(PEOPLE).map(async (p) => ({ staff_id: p.staff_id, display_name: p.name, pin_hash: await pinHash(p.pin), role_ids: [p.role], denied_permissions: [], lead_staff_id: null, floor_ids: [] })),
  );
  // ⚠️ 05 v1.0.67 SM-5: the owner's custom role — a discount Allowed (the shared counter asks for the giver's own PIN)
  const senior = { role_id: 'R_SENIOR', name: 'Senior cashier', session_idle_ttl_ms: 8 * 3_600_000, permissions: [{ permission: 'apply-discount' as const, grant_type: 'allowed' as const, approver_role_id: null, approver_role_ids: [], scope: 'branch' as const }] };
  staff.push({ staff_id: NADIA.staff_id, display_name: NADIA.name, pin_hash: await pinHash(NADIA.pin), role_ids: [...NADIA.roles], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  return { ...base, roles: [...base.roles.map((r) => ({ ...r, session_idle_ttl_ms: 8 * 3_600_000 })), senior], staff };
}

/** the two ID types of the PK-PB tax rule (05 B19) */
const BUYER_TYPES = [
  { type: 'CNIC', label: 'CNIC', pattern: '^[0-9]{13}$', strip: '-' },
  { type: 'NTN', label: 'NTN', pattern: '^[A-Za-z0-9]{7,9}$', strip: '' },
];

export interface GoldenDevice {
  token: string;
  device_id: string;
  device_type: 'tablet' | 'cashier_kiosk' | 'phone' | 'kds';
}
export interface GoldenHub {
  hub: TestHub;
  baseURL: string;
  tenant_id: string;
  branch_id: string;
  counter1: GoldenDevice;
  counter2: GoldenDevice;
  /** ⚠️ 05 v1.0.67 SM-5: a SHARED counter (access: everyone — 05a M-1 downgrades its money grants) */
  counter3: GoldenDevice;
  tablet: GoldenDevice;
  /** ⚠️ 05 v1.0.114 BD-2: the branch's amount for the buyer's details, as the cloud's next snapshot brings it */
  setBuyerLimit(threshold_minor: number): Promise<void>;
  imranPhone: GoldenDevice;
  kds: GoldenDevice;
  /** the hub's document print jobs after `mark`, as the paper reads */
  jobs(mark: number): Array<{ kind_label: string | null; text: string; created_at: number; /** ⚠️ 05 v1.0.71 QA13-11: the paper guard reads it */ doc: Doc }>;
  mark(): number;
  /** the owner changes the service charge rate (a config apply, as the cloud's next snapshot) */
  setServiceCharge(bp: number): Promise<void>;
  /** ⚠️ 05 v1.0.67 SM-1 / SM-5: the owner changes billing settings (a config apply, as the cloud's next snapshot) */
  setBilling(patch: Record<string, unknown>): Promise<void>;
  /**
   * ⚠️ 05 v1.0.61 (R8-9): the hub's real print worker (its status / printed_lines / fallback hooks, as boot.ts wires
   * them) with a test transport: the kitchen printer answers "offline" while down; `printed` holds each kitchen paper
   * (the ESC/POS bytes as text) it took. Started only by the step that needs it; `stop` joins the step's end.
   */
  printing(): KitchenPrinter;
  /** ⚠️ 05 v1.0.61 (R8-6): a "Running late" notice on an order, raised as the engine's fires_alerts tick raises it (03a §3.8) */
  slip(order_id: string, table_key: string, label: string): string;
  /**
   * ⚠️ 05 v1.0.61 (R8-13 golden-day step): a takeaway bag is ready — the counter's "Ready to serve" for its placer, raised
   * as 03b's bag-ready reconciliation raises it (kds/bag-ready.ts: counter_screen, person target, counter-ready dedupe)
   */
  ready(order_id: string): string;
  /** ⚠️ 05 v1.0.61 (R8-20 guard): every kitchen ticket the day queued, as the paper reads (rendered as the worker does) */
  kitchenTickets(): string[];
  /** ⚠️ 05 v1.0.62 (QA9 R9-4): the Pass marks a cooked takeaway's bag ready (03b MarkReadyToServe on the Karahi
   *  screen, as the kitchen does) → the counter's "ready at the counter" (open-bills asked_at, 02b-TK C3-4) */
  bagReady(order_id: string): Promise<void>;
  /** the kitchen makes lines: they are started (a void needs a made line) */
  cook(order_id: string, ids: string[]): void;
  /**
   * ⚠️ 05 v1.0.62 (QA9 process, binding): A HUB RESTART mid-day — the hub process stops (app closed, the SQLite file kept)
   * and the REAL boot (lib/boot.ts, as main.ts: every boot step, the tick loop, the print worker, the billing workers)
   * starts again on the same file and port, its wall clock one second after the old hub's last now (a restart never
   * moves the clock). Every device keeps its pairing; sessions are whatever the hub kept. From here the day runs on the
   * booted hub (`g.hub`), its printers the two fake LAN printers below.
   */
  restart(): Promise<void>;
  /** ⚠️ 05 v1.0.62: the fake LAN printers (ESC/POS over TCP, answer DLE EOT "online") the booted hub prints to */
  printers: { counter: FakePrinter; kitchen: FakePrinter };
  close(): Promise<void>;
}

/** ⚠️ 05 v1.0.62 (QA9 R9-17 / R9-1): a fake LAN printer — `down()` closes it (connection refused, as a printer that is off
 *  or a forwarder that is not running), `up()` listens again on the same port; `printed` holds each paper as text */
export interface FakePrinter {
  port: number;
  printed: string[];
  down(): Promise<void>;
  up(): Promise<void>;
  close(): Promise<void>;
}

async function fakePrinter(): Promise<FakePrinter> {
  const port = await freePort();
  const sockets = new Set<Socket>();
  // a connection that down() cuts is not paper: the printer went off mid-job (its 'close' can fire after down() resolved)
  const cut = new WeakSet<Socket>();
  const printed: string[] = [];
  let server: Server | null = null;
  const text = (bytes: Buffer) => [...bytes].map((b) => (b === 10 || (b >= 32 && b < 127) ? String.fromCharCode(b) : ' ')).join('');
  const listen = () =>
    new Promise<void>((resolve, reject) => {
      const srv = createServer((socket) => {
        sockets.add(socket);
        let buf = Buffer.alloc(0);
        socket.on('data', (d: Buffer) => {
          // DLE EOT n (a status read) → "online, paper ok"
          for (let i = 0; i + 1 < d.length; i += 1) if (d[i] === 0x10 && d[i + 1] === 0x04) socket.write(Buffer.from([0x12]));
          buf = Buffer.concat([buf, d]);
        });
        socket.on('error', () => undefined);
        socket.on('close', () => {
          sockets.delete(socket);
          if (buf.length > 8 && !cut.has(socket)) printed.push(text(buf));
        });
      });
      srv.once('error', reject);
      srv.listen(port, '127.0.0.1', () => resolve());
      server = srv;
    });
  const stop = () =>
    new Promise<void>((resolve) => {
      for (const s of sockets) {
        cut.add(s);
        s.destroy();
      }
      if (server === null) return resolve();
      server.close(() => resolve());
      server = null;
    });
  await listen();
  return { port, printed, down: stop, up: () => (server === null ? listen() : Promise.resolve()), close: stop };
}

export const KITCHEN_PRINTER = 'PR_QA_KITCHEN';
export interface KitchenPrinter {
  down(): void;
  up(): void;
  /** each paper the kitchen printer took, as text */
  printed: string[];
  pass(): void;
  stop(): void;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const a = probe.address();
      const port = typeof a === 'object' && a !== null ? a.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

const TABLET: DeviceProfileInput['screens'] = ['dine_in', 'takeaway', 'parking', 'cashier', 'manager'];
const KIOSK: DeviceProfileInput['screens'] = ['takeaway', 'parking', 'dine_in', 'cashier', 'manager'];
const PHONE: DeviceProfileInput['screens'] = ['dine_in', 'takeaway', 'parking', 'manager'];

/** a restart boots the hub as main.ts does, and that registers the engine's ticks once in the process */
let engineSteps = false;
export async function bootGoldenHub(): Promise<GoldenHub> {
  registerFiscalAdapter(noneAdapter);
  const port = await freePort();
  let hub: TestHub = await createTestHub({ config: { advertised_host: '127.0.0.1', http_port: port } });
  const printers = { counter: await fakePrinter(), kitchen: await fakePrinter() };
  Object.assign(hub.deps.secrets, cryptoSecrets);
  // the day opens at 1:00 pm local (QA's rush), 15 h before the business day's end (04:00), whatever the runner's zone
  const before = 15 * 3_600_000;
  const { now_ms, utc_offset_ms } = hubTime(hub.clock);
  hub.clock.advance(businessDayLatestMs(now_ms + before, 0, BUSINESS_DAY_END_LOCAL_MS_DEFAULT, utc_offset_ms) - before - now_ms);
  await seedDirectory(hub, await rushDirectory());
  openDay(hub, { menu: rushMenu(500) });
  const branch_id = hub.deps.config.provisioned!.branch_id;
  const hubEvent = (event_type: string, payload: Record<string, unknown>) => {
    hub.clock.advance(1_000);
    hub.deps.writer.run((tx) => tx.append([{ stream_type: 'hub', stream_id: branch_id, event_type, schema_version: 1, payload, occurred_at: hub.clock.branchNow(), actor_id: null, device_id: 'hub-admin' } as EventDraft]));
  };
  // a counter printer (never reached: the jobs stay queued, the e2e reads them as text)
  hubEvent('PrinterSaved', { printer_id: 'PR_QA_COUNTER', name: 'Counter printer', connection: 'lan', address: '127.0.0.1:9', paper_width_mm: 80, archived: false });
  hubEvent('BillRouteSet', { scope: 'default', ref_id: '', printer_id: 'PR_QA_COUNTER' });
  hubEvent('BillRouteSet', { scope: 'report', ref_id: '', printer_id: 'PR_QA_COUNTER' });
  // ⚠️ 05 v1.0.61 (R8-9, R8-20): the Karahi station prints its tickets too (QA's kitchen printer); no worker runs until
  // a step starts `printing()`, so the tickets queue like the documents
  hubEvent('PrinterSaved', { printer_id: KITCHEN_PRINTER, name: 'Kitchen printer', connection: 'lan', address: '127.0.0.1:9', paper_width_mm: 80, archived: false });
  hubEvent('StationOutputSet', { station_id: KITCHEN, mode: 'both', printer_id: KITCHEN_PRINTER, show_taker: true, show_order_id: false });
  // a config apply as the cloud's next snapshot does it (the config poller: BranchConfigApplied, the snapshot stored) —
  // the applied-config history a bill's pricing reads (05 v1.0.57 P1). The day's own config is applied this way first.
  const applyConfig = async (change: (cur: BranchConfig) => Partial<BranchConfig>): Promise<void> => {
    const cloud = hub.deps.configClient as StubConfigCloud;
    const provisioned = hub.deps.config.provisioned!;
    const confirmed = provisioned.confirmed_at;
    provisioned.confirmed_at = confirmed ?? hub.clock.branchNow();
    try {
      const cur = branchConfig()!;
      const next: BranchConfig = { ...cur, config_version: cur.config_version + 1, ...change(cur) };
      cloud.respondWithSnapshot(next as unknown as Record<string, unknown>);
      const result = await configPoller(hub.app).pollOnce();
      if (result.outcome !== 'applied') throw new Error(`golden hub: config not applied (${JSON.stringify(result)})`);
    } finally {
      cloud.next = { kind: 'offline' };
      if (confirmed === undefined) delete provisioned.confirmed_at;
      else provisioned.confirmed_at = confirmed;
    }
  };
  await applyConfig(() => ({}));
  const everyone = Object.values(PEOPLE).map((p) => p.staff_id);
  const counter1 = pairDevice(hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'listed', staff_ids: everyone, screens: KIOSK } });
  const counter2 = pairDevice(hub, { type: 'cashier_kiosk', name: 'Counter 2', profile: { access: 'listed', staff_ids: everyone, screens: KIOSK } });
  const counter3 = pairDevice(hub, { type: 'cashier_kiosk', name: 'Counter 3', profile: { access: 'everyone', screens: KIOSK } });
  const tablet = pairDevice(hub, { type: 'tablet', name: 'Tablet 2', profile: { access: 'everyone', screens: TABLET } });
  const imranPhone = pairDevice(hub, { type: 'phone', ownerStaffId: PEOPLE.imran.staff_id, name: 'Imran phone', profile: { access: 'listed', staff_ids: [PEOPLE.imran.staff_id], screens: PHONE } });
  const kds = pairDevice(hub, { type: 'kds', stationId: KITCHEN, name: 'Karahi screen' });
  await hub.app.listen({ host: '127.0.0.1', port });
  const dev = (d: { deviceId: string; token: string }, device_type: GoldenDevice['device_type']): GoldenDevice => ({ token: d.token, device_id: d.deviceId, device_type });
  // ⚠️ 05 v1.0.62 (QA9): the restart — the real boot on the same SQLite file (see GoldenHub.restart)
  let booted: BootHandle | null = null;
  const restart = async (): Promise<void> => {
    const deps = hub.deps;
    const at = hub.clock.branchNow();
    // the booted hub prints to the fake LAN printers (a saved printer's address, as hub admin's SavePrinter would)
    hubEvent('PrinterSaved', { printer_id: 'PR_QA_COUNTER', name: 'Counter printer', connection: 'lan', address: `127.0.0.1:${printers.counter.port}`, paper_width_mm: 80, archived: false });
    hubEvent('PrinterSaved', { printer_id: KITCHEN_PRINTER, name: 'Kitchen printer', connection: 'lan', address: `127.0.0.1:${printers.kitchen.port}`, paper_width_mm: 80, archived: false });
    const configClient = deps.configClient;
    const provisioned = { ...deps.config.provisioned!, confirmed_at: deps.config.provisioned!.confirmed_at ?? at };
    const dir = deps.config.data_dir;
    // the hub process stops: the server closes, the files stay (TestHub.close would delete them)
    if (booted !== null) await booted.stop();
    else await hub.app.close();
    deps.db.close();
    deps.readDb.close();
    // 10 v0.20 A3g (second guard): a provisioned boot needs this branch's HubProvisioned, which setup writes and a
    // TestHub's DB lacks; write it as the hub test helper does (seq 0, in front of the day's events)
    const restartDb = openDb(join(dir, 'hub.sqlite'), { create: false });
    try {
      if (!hasHubProvisioned(restartDb, provisioned.branch_id))
        appendHubProvisioned(restartDb, { tenant: provisioned.tenant_id, branch: provisioned.branch_id, at: provisioned.confirmed_at ?? at });
    } finally {
      restartDb.close();
    }
    const cfgDir = join(dir, 'restart');
    mkdirSync(cfgDir, { recursive: true });
    const configPath = join(cfgDir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ ...deps.config, data_dir: dir, backup_dir: dir, http_port: port, provisioned }));
    // a spec file that ran before in this process (02-dine-fixture, 12-delivery-shared) may have registered them for its own hub
    if (!engineSteps)
      for (const name of ['fires', 'fires_alerts', 'fires_alerts_priority', 'line_not_started']) if (registeredTicks().some((r) => r.name === name)) unregisterTick(name);
    engineSteps = true;
    registerEngineBootSteps(() => mono);
    registerRestaurantBootSteps();
    registerPrintBootSteps();
    // the wall clock one second on: the hub's clock continues (a restart never moves it, QA9 R9-5)
    const wall = at + 1_000;
    mono = 0;
    booted = await boot({ configPath, wallNow: () => wall, monoNow: () => mono, listen: true, configClient, logStream: new Writable({ write: (_c, _e, done) => done() }) });
    const b = booted;
    const clock = Object.assign(b.deps.clock, {
      advance: (ms: number) => void (mono += ms),
      set: (t: number) => void (mono += t - b.deps.clock.branchNow()),
    }) as TestHub['clock'];
    hub = { app: b.app, deps: b.deps, clock, published: [], logs: () => '', close: () => b.stop() };
  };
  let mono = 0;
  return {
    get hub() {
      return hub;
    },
    printers,
    restart,
    baseURL: `http://127.0.0.1:${port}`,
    tenant_id: 'tenant-a',
    branch_id,
    counter1: dev(counter1, 'cashier_kiosk'),
    counter2: dev(counter2, 'cashier_kiosk'),
    counter3: dev(counter3, 'cashier_kiosk'),
    tablet: dev(tablet, 'tablet'),
    imranPhone: dev(imranPhone, 'phone'),
    kds: dev(kds, 'kds'),
    mark: () => hub.deps.db.prepare('SELECT COALESCE(MAX(rowid), 0) FROM print_jobs').pluck().get() as number,
    jobs: (mark) =>
      (hub.deps.db.prepare(`SELECT payload, created_at FROM print_jobs WHERE kind = 'document' AND rowid > ? ORDER BY rowid`).all(mark) as Array<{ payload: string; created_at: number }>).map((r) => {
        const p = JSON.parse(r.payload) as { doc: Doc; kind_label?: string };
        return { kind_label: p.kind_label ?? null, text: renderText(p.doc, p.doc.width_cols ?? 48), created_at: r.created_at, doc: p.doc };
      }),
    setServiceCharge: (bp) => applyConfig((cur) => ({ billing: { ...cur.billing!, service_charge_bp: bp } })),
    setBuyerLimit: (threshold_minor) =>
      applyConfig((cur) => {
        const b = cur.billing!;
        return { billing: { ...b, jurisdiction: { ...b.jurisdiction, rules: b.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { threshold_minor, accepted_types: BUYER_TYPES } })) } } };
      }),
    setBilling: (patch) => applyConfig((cur) => ({ billing: { ...cur.billing!, ...patch } as BranchConfig['billing'] })),
    printing: () => {
      const deps = hub.deps;
      let down = false;
      const printed: string[] = [];
      const status = createPrintStatus({ db: deps.db, writer: deps.writer, clock: deps.clock, branch_id, readStatus: async () => (down ? 'offline' : 'clean'), log: { error: () => undefined, info: () => undefined } as never });
      const fallback = createPaperFallback({ db: deps.db, state: deps.state, log: { error: () => undefined, info: () => undefined } as never });
      const acked = printedLinesAcked(deps.db);
      const hooks: PrintWorkerHooks = {
        acked: (job, at) => (status.hooks.acked(job, at), acked(job, at)),
        failed: (job, result, at) => status.hooks.failed(job, result, at),
        pass: (at) => (status.hooks.pass(at), fallback.pass(at)),
      };
      const text = (bytes: Uint8Array) => [...Buffer.from(bytes)].map((b) => (b === 10 || (b >= 32 && b < 127) ? String.fromCharCode(b) : ' ')).join('');
      const worker = createPrintWorker({
        db: deps.db,
        state: deps.state,
        clock: deps.clock,
        hooks,
        transportFor: (pr) => ({
          send: async (bytes) => {
            if (pr.printer_id !== KITCHEN_PRINTER) return { ok: true };
            if (down) return { ok: false as const, error: 'connect_failed' as const, detail: 'offline', wrote: false };
            printed.push(text(bytes));
            return { ok: true };
          },
          close: () => undefined,
        }),
      });
      worker.start();
      return {
        down: () => void (down = true),
        up: () => void (down = false),
        printed,
        pass: () => worker.pass(),
        stop: () => (worker.stop(), status.stop()),
      };
    },
    slip: (order_id, table_key, label) => {
      let id = '';
      hub.deps.writer.run((tx) => {
        const r = alerts.raiseMany(alerts.tickCtx(tx, hub.clock.branchNow()), [
          {
            kind: 'slip_warning',
            subject: { stream_type: 'order', stream_id: order_id },
            target: { kind: 'person', staff_id: PEOPLE.owais.staff_id },
            values: { table_key, order_ids: [order_id], escalate_ms: 0 },
            display: { kind_label_key: 'alert.slip_warning.lock', table_code: label },
            details: { minutes_late: 2, lines: [{ name: 'Seekh Kabab ×6', quantity: 1, state: 'cooking' }] },
            dedupe_key: `slip:${table_key}`,
            request: { receiver_staff_id: PEOPLE.owais.staff_id },
          },
        ]);
        id = r[0]!.alert_id;
        return tx.append(r[0]!.events);
      });
      return id;
    },
    ready: (order_id) => {
      const o = hub.deps.db.prepare('SELECT token, placed_by FROM orders WHERE order_id = ?').get(order_id) as { token: number | null; placed_by: string };
      const point_id = branchConfig()?.points[0]?.point_id ?? 'P_PASS';
      let id = '';
      hub.deps.writer.run((tx) => {
        const r = alerts.raiseMany(alerts.tickCtx(tx, hub.clock.branchNow()), [
          {
            kind: 'ready_to_serve',
            subject: { stream_type: 'order', stream_id: order_id },
            target: { kind: 'person', staff_id: o.placed_by },
            values: { order_id, point_id, table_id: '', window_ms: 120_000, counter_screen: 'takeaway' },
            display: { table_code: `#${o.token ?? 0}`, point_code: null, kind_label_key: 'alert.ready_to_serve' },
            details: { identifier: `Token ${o.token ?? 0}`, lines: [{ name: 'Chai', quantity: 1, state: 'ready' }] },
            dedupe_key: `counter-ready:${order_id}`,
          },
        ]);
        id = r[0]!.alert_id;
        return tx.append(r[0]!.events);
      });
      return id;
    },
    kitchenTickets: () =>
      (hub.deps.db.prepare(`SELECT ticket_id FROM print_jobs WHERE kind = 'kitchen' AND ticket_id IS NOT NULL ORDER BY rowid`).pluck().all() as string[]).flatMap((ticket_id) => {
        const doc = renderJob({ db: hub.deps.db, state: hub.deps.state.get() as never, now: hub.clock.branchNow(), utc_offset_ms: hubTime(hub.clock).utc_offset_ms, width_cols: 48 }, { kind: 'kitchen', ticket_id, is_reprint: false });
        return doc === null ? [] : [renderText(doc, 48)];
      }),
    cook: (order_id, ids) => toStage(hub, order_id, ids, 'done'),
    bagReady: async (order_id) => {
      const s = openSession(hub, { kind: 'staff', staffId: PEOPLE.imran.staff_id, deviceId: kds.deviceId, legacyProfile: false });
      const point_id = branchConfig()?.points[0]?.point_id ?? 'P_PASS';
      const res = await fetch(`http://127.0.0.1:${port}/commands/mark-ready-to-serve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${kds.token}`, 'x-session-token': s.token },
        body: JSON.stringify({ command_id: `golden-ready-${order_id}`, tenant_id: 'tenant-a', branch_id, command_type: 'MarkReadyToServe', payload: { order_id, point_id }, occurred_at: hub.clock.branchNow(), actor_id: PEOPLE.imran.staff_id, device_id: kds.deviceId }),
      });
      // ⚠️ 05 v1.0.65 (golden day 20): the borrowed staff session on the Karahi screen's device ends (logout), so the
      // screen's own station session (POST /auth/station) can start later — a real KDS never holds a staff session
      hub.deps.writer.run((tx) => {
        for (const x of activeSessionsOf(tx.db, { deviceId: kds.deviceId, kind: 'staff' })) endSession(tx, x, 'logout', null, null, kds.deviceId);
      });
      if (res.status !== 200) throw new Error(`MarkReadyToServe ${res.status}: ${await res.text()}`);
    },
    close: async () => {
      await hub.close();
      await printers.counter.close();
      await printers.kitchen.close();
    },
  };
}
