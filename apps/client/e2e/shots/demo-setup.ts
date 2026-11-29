import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BranchConfig, ConfigItem, DirectoryInput } from '@pos/events';
import { rateBpRates, SnapshotBillingSchema } from '@pos/events';
import { hubBilling } from '../../../hub/src/billing/defaults';
import { hubTime } from '../../../hub/src/lib/hub-time';
import { cryptoSecrets } from '../../../hub/src/lib/secrets';
import { aDirectory } from '../../../hub/test/helpers/fixtures';
import { createTestHub, pairDevice, seedDirectory, type DeviceProfileInput, type TestHub } from '../../../hub/test/helpers/test-hub';
import { fixtureMenu, openDay } from '../../../hub/test/orders/fixtures';

// 02b-TK L-CLIENT-6b build shots (owner proof, not a gate test): a hub of its own with a demo menu shaped like the
// hand-off frames (Arif Chatkhara lunch: Paye, Chicken Karahi Half / Full / By kg with "With it" add-ons and cooking
// choices, Tandoor breads, drinks, a Family Deal) and the counter's people (Sana, Zain). The clock is moved to 12:50
// local so the shots read lunch time; the spec places its own orders through the kiosk. Run with
// `playwright test -c playwright.shots.config.ts` (TZ=Asia/Karachi), never in the gate.

export const DEMO = {
  karahi: { half: 'I_CK_H', full: 'I_CK_F', kg: 'I_CK_KG' },
  paye: 'I_PAYE',
  rnaan: 'I_RNAAN',
  naan: 'I_NAAN',
  roti: 'I_ROTI',
  raita: 'I_RAITA',
  salad: 'I_SALAD',
  lassiSweet: 'I_LASSI_S',
  lassiSalted: 'I_LASSI_K',
  deal: 'D_FAMILY',
} as const;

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

async function directory(desk = false): Promise<DirectoryInput> {
  const base = await aDirectory();
  const owner = base.staff.find((p) => p.staff_id === 'S_OWNER')!;
  const cash = base.staff.find((p) => p.staff_id === 'S_CASH')!;
  const mgr = base.staff.find((p) => p.staff_id === 'S_MGR')!;
  if (desk) return deskDirectory(base, owner, mgr);
  return {
    ...base,
    staff: [
      ...base.staff,
      { ...owner, staff_id: 'S_SANA', display_name: 'Sana' },
      { ...owner, staff_id: 'S_ZAIN', display_name: 'Zain' },
      { ...cash, staff_id: 'S_ALI', display_name: 'Ali', pin_hash: owner.pin_hash, role_ids: ['R_OWNER'] },
      { ...owner, staff_id: 'S_COOK', display_name: 'Cook' },
    ],
  };
}

type Person = DirectoryInput['staff'][number];

/**
 * 05-DESK build shots only: the frames' people. Sana and the waiter Bilal take orders and money at the desk (every
 * permission) but a void, a discount, a return or a reopen waits for a manager (`requires_approval`, approvers Manager
 * and Owner: the frames' "Ask manager"); Imran is the manager who answers (PIN 1234). The 02b-TK people stay.
 */
function deskDirectory(base: DirectoryInput, owner: Person, mgr: Person): DirectoryInput {
  const asks = new Set(['void-item', 'apply-discount', 'apply-refund', 'mark-item-returned', 'reopen-bill']);
  // a cashier counts her drawer (no "Close without counting") and closes no one else's shift
  const not = new Set(['manage-roles', 'skip-blind-count', 'close-shift-for-others']);
  const all = base.roles.find((r) => r.role_id === 'R_OWNER')!.permissions;
  const desk = {
    role_id: 'R_DESK',
    name: 'Cashier',
    session_idle_ttl_ms: 3_600_000,
    permissions: all
      .filter((p) => !not.has(p.permission))
      .map((p) => (asks.has(p.permission) ? { ...p, grant_type: 'requires_approval' as const, approver_role_id: 'R_MGR', approver_role_ids: ['R_MGR', 'R_OWNER'] } : p)),
  };
  // ⚠️ 05 v1.0.45 DU-40 (lead 2026-11-29): the demo manager reads the audit log, so MoneyTrail (frames ManagerTrail*) has
  // rows — the Owner's own `view-audit-log` grant added to the Manager role of this demo hub only
  const audit = all.find((p) => p.permission === 'view-audit-log')!;
  const roles = base.roles.map((r) => (r.role_id === 'R_MGR' && !r.permissions.some((p) => p.permission === 'view-audit-log') ? { ...r, permissions: [...r.permissions, audit] } : r));
  return {
    ...base,
    roles: [...roles, desk],
    staff: [
      ...base.staff,
      { ...owner, staff_id: 'S_SANA', display_name: 'Sana', role_ids: ['R_DESK'] },
      { ...owner, staff_id: 'S_ZAIN', display_name: 'Zain', role_ids: ['R_DESK'] },
      { ...owner, staff_id: 'S_BILAL', display_name: 'Bilal', role_ids: ['R_DESK'] },
      { ...mgr, staff_id: 'S_IMRAN', display_name: 'Imran', pin_hash: owner.pin_hash },
      { ...owner, staff_id: 'S_COOK', display_name: 'Cook' },
    ],
  } as DirectoryInput;
}

function demoMenu(desk?: DeskDemo): BranchConfig {
  const base = fixtureMenu();
  const s1 = base.stations[0]!;
  const plain = base.items.find((i) => i.item_id === 'I_NAAN')!;
  const st = (station_id: string, name: string, capacity: number) => ({ ...s1, station_id, name, capacity });
  const item = (item_id: string, name: string, category_id: string, sort_order: number, price: number, cook_min: number, station_id: string, o: Partial<ConfigItem> = {}): ConfigItem => ({
    ...plain,
    modifier_group_ids: [],
    stock_draws: [],
    stock_time_ms: null,
    item_id,
    name,
    category_id,
    sort_order,
    price_minor: price * 100,
    cook_time_ms: cook_min * 60_000,
    station_id,
    variant_group_id: null,
    variant_name: null,
    ...o,
  });
  const opt = (option_id: string, name: string, price: number, linked: string | null, sort_order: number, max_quantity = 20) => ({
    option_id,
    name,
    price_minor: price * 100,
    max_quantity,
    is_default: false,
    linked_item_id: linked,
    sort_order,
  });
  const ready = { is_ready_item: true, station_id: 'S_CTR' } as Partial<ConfigItem>;
  const pk = hubBilling({ currency_code: base.currency_code, tax_classes: base.tax_classes, billing: base.billing });
  const billing = SnapshotBillingSchema.parse({
    ...pk.settings,
    jurisdiction: pk.jurisdiction,
    tax_profiles: pk.tax_profiles.map((p) => ({ tax_class_id: p.tax_profile_id, taxes: p.taxes })),
    // ⚠️ 05 v1.0.41 DB-2 (5) / DB-24: every mode carries a tax rate (here the built-in class rate, so no number moves)
    payment_modes: [
      ...pk.settings.payment_modes.filter((m) => m.mode_id !== 'card'),
      { mode_id: 'card', name: 'Card', kind: 'card', payment_class: 'digital', reference_required: true, is_active: true, sort_order: 1, authority_codes: [] },
    ].map((m) => ({ tax_rate_bp: pk.tax_profiles[0]?.taxes[0]?.rates[0]?.rate_bp ?? 0, ...m })),
  });
  const config = {
    ...base,
    billing,
    floors: [],
    stations: [st('S1', 'Karahi', 3), st('S_TAN', 'Tandoor', 6), st('S_TAWA', 'Tawa', 3), st('S_BBQ', 'BBQ', 4), st('S_CTR', 'Counter', 20)],
    categories: [
      { category_id: 'C_PAYE', name: 'Paye', sort_order: 1, availability_windows: [] },
      { category_id: 'C_KAR', name: 'Karahi', sort_order: 2, availability_windows: [] },
      { category_id: 'C_TAWA', name: 'Tawa', sort_order: 3, availability_windows: [] },
      { category_id: 'C_BBQ', name: 'BBQ', sort_order: 4, availability_windows: [] },
      { category_id: 'C_TAN', name: 'Tandoor', sort_order: 5, availability_windows: [] },
      { category_id: 'C_DRINK', name: 'Drinks', sort_order: 6, availability_windows: [] },
      { category_id: 'C_SIDE', name: 'Sides', sort_order: 7, availability_windows: [] },
      { category_id: 'C_DEAL', name: 'Deals', sort_order: 8, availability_windows: [] },
    ],
    variant_groups: [
      { variant_group_id: 'V_CK', category_id: 'C_KAR', name: 'Chicken Karahi', description: null, sort_order: 1 },
      { variant_group_id: 'V_MK', category_id: 'C_KAR', name: 'Mutton Karahi', description: null, sort_order: 2 },
    ],
    stock_items: [
      { stock_item_id: 'K_TIKKA', name: 'Chicken Tikka', stock_unit: 'piece', carries_over: false, station_id: 'S_BBQ', low_stock_threshold: null },
      { stock_item_id: 'K_GRAVY', name: 'Extra gravy', stock_unit: 'piece', carries_over: false, station_id: 'S1', low_stock_threshold: null },
    ],
    modifier_groups: [
      {
        modifier_group_id: 'M_WITH',
        name: 'With it',
        min_choices: 0,
        max_choices: 50,
        sort_order: 0,
        has_plain_options: false,
        options: [
          opt('O_RNAAN', 'Roghni Naan', 70, DEMO.rnaan, 0),
          opt('O_NAAN', 'Naan', 40, DEMO.naan, 1),
          opt('O_RAITA', 'Raita', 120, DEMO.raita, 2),
          opt('O_SALAD', 'Salad', 100, DEMO.salad, 3),
          opt('O_ROTI', 'Roti', 25, DEMO.roti, 4),
          opt('O_GRAVY', 'Extra gravy', 150, 'I_GRAVY', 5, 2),
        ],
      },
      {
        modifier_group_id: 'M_COOK',
        name: 'Cooking',
        min_choices: 0,
        max_choices: 2,
        sort_order: 1,
        has_plain_options: true,
        options: [opt('O_LESSOIL', 'Less oil', 0, null, 0, 1), opt('O_SPICY', 'Extra spicy', 0, null, 1, 1), opt('O_MILD', 'Mild', 0, null, 2, 1), opt('O_NOTOM', 'No tomato', 0, null, 3, 1)],
      },
    ],
    items: [
      item(DEMO.paye, 'Paye', 'C_PAYE', 1, 650, 1, 'S_CTR', ready),
      item(DEMO.karahi.half, 'Chicken Karahi — Half', 'C_KAR', 1, 1450, 22, 'S1', { variant_group_id: 'V_CK', variant_name: 'Half', modifier_group_ids: ['M_WITH', 'M_COOK'] }),
      item(DEMO.karahi.full, 'Chicken Karahi — Full', 'C_KAR', 2, 2700, 24, 'S1', { variant_group_id: 'V_CK', variant_name: 'Full', modifier_group_ids: ['M_WITH', 'M_COOK'] }),
      item(DEMO.karahi.kg, 'Chicken Karahi — By kg', 'C_KAR', 3, 2600, 24, 'S1', { variant_group_id: 'V_CK', variant_name: 'By kg', sale_unit: 'g', requires_weighing: true, modifier_group_ids: ['M_WITH', 'M_COOK'] }),
      item('I_MK_H', 'Mutton Karahi — Half', 'C_KAR', 4, 2400, 26, 'S1', { variant_group_id: 'V_MK', variant_name: 'Half', modifier_group_ids: ['M_WITH', 'M_COOK'] }),
      item('I_MK_F', 'Mutton Karahi — Full', 'C_KAR', 5, 4600, 28, 'S1', { variant_group_id: 'V_MK', variant_name: 'Full', modifier_group_ids: ['M_WITH', 'M_COOK'] }),
      item('I_TAWA', 'Tawa Piece', 'C_TAWA', 1, 1100, 14, 'S_TAWA'),
      item('I_QEEMA', 'Beef Qeema', 'C_TAWA', 2, 900, 10, 'S_TAWA'),
      item('I_ANDA', 'Anda Tikki', 'C_TAWA', 3, 120, 4, 'S_TAWA'),
      item('I_TIKKA', 'Chicken Tikka', 'C_BBQ', 1, 650, 12, 'S_BBQ', { out_of_stock_behaviour: 'sold_out', stock_time_ms: 300_000, stock_draws: [{ stock_item_id: 'K_TIKKA', quantity_per_sale_unit: 1 }] }),
      item('I_SEEKH', 'Seekh Kabab', 'C_BBQ', 2, 800, 12, 'S_BBQ'),
      item(DEMO.rnaan, 'Roghni Naan', 'C_TAN', 1, 70, 6, 'S_TAN'),
      item(DEMO.naan, 'Naan', 'C_TAN', 2, 40, 5, 'S_TAN'),
      item(DEMO.roti, 'Roti', 'C_TAN', 3, 25, 4, 'S_TAN'),
      item('I_MAGHAZ', 'Maghaz', 'C_TAWA', 4, 900, 8, 'S_TAWA'),
      item(DEMO.raita, 'Raita', 'C_SIDE', 1, 120, 1, 'S_CTR', ready),
      item(DEMO.salad, 'Salad', 'C_SIDE', 2, 100, 1, 'S_CTR', ready),
      item('I_GRAVY', 'Extra gravy', 'C_SIDE', 3, 150, 2, 'S1', { out_of_stock_behaviour: 'sold_out', stock_time_ms: 60_000, stock_draws: [{ stock_item_id: 'K_GRAVY', quantity_per_sale_unit: 1 }] }),
      item(DEMO.lassiSweet, 'Lassi · sweet', 'C_DRINK', 1, 250, 2, 'S_CTR', ready),
      item(DEMO.lassiSalted, 'Lassi · salted', 'C_DRINK', 2, 250, 2, 'S_CTR', ready),
      item('I_COLD', 'Cold drink 1.5 L', 'C_DRINK', 3, 280, 1, 'S_CTR', ready),
      item('I_WATER', 'Water 1.5 L', 'C_DRINK', 4, 120, 1, 'S_CTR', ready),
    ],
    deals: [
      {
        deal_id: DEMO.deal,
        category_id: 'C_DEAL',
        name: 'Family Deal',
        description: null,
        sort_order: 1,
        price_minor: 340_000,
        tax_class_id: null,
        availability_windows: [],
        parts: [
          { deal_part_id: 'DP_KAR', quantity: 1, sort_order: 0, choices: [{ item_id: DEMO.karahi.full, extra_price_minor: 0, sort_order: 0 }] },
          { deal_part_id: 'DP_RNAAN', quantity: 6, sort_order: 1, choices: [{ item_id: DEMO.rnaan, extra_price_minor: 0, sort_order: 0 }] },
          { deal_part_id: 'DP_RAITA', quantity: 2, sort_order: 2, choices: [{ item_id: DEMO.raita, extra_price_minor: 0, sort_order: 0 }] },
          { deal_part_id: 'DP_SALAD', quantity: 1, sort_order: 3, choices: [{ item_id: DEMO.salad, extra_price_minor: 0, sort_order: 0 }] },
          {
            deal_part_id: 'DP_DRINKS',
            quantity: 4,
            sort_order: 4,
            choices: [
              { item_id: DEMO.lassiSweet, extra_price_minor: 0, sort_order: 0 },
              { item_id: DEMO.lassiSalted, extra_price_minor: 0, sort_order: 1 },
              { item_id: 'I_COLD', extra_price_minor: 0, sort_order: 2 },
              { item_id: 'I_WATER', extra_price_minor: 0, sort_order: 3 },
            ],
          },
        ],
      },
    ],
  } as BranchConfig;
  return desk === undefined ? config : deskMenu(config, desk);
}

// ------------------------------------------------------------------------------------------------ 05-DESK build shots
// ⚠️ 05 v1.0.43 DU-1 – DU-27 build shots only (desk-shots specs, `startDemo({ desk })`): the cash desk's frames
// (docs/design/handoff/05-desk, gen/core.py) on real bills — dine-in tables T1 – T15 and the "Family 2" seating, the
// payment modes of the frames with their tax rates (cash 16 %, card 5 %, two static-QR wallets, Easypaisa with an
// uploaded QR image; 05 v1.0.41 DB-1 / DB-2), the 5 % dine-in service charge (DB-6), two card machines (DB-5) and the
// frames' T7 lines at the frames' prices. Additive: the 02b-TK shots (`demoSetup`, no `desk`) keep their config.

/** desk-shots options of the demo hub */
export interface DeskDemo {
  /** the Easypaisa mode's uploaded QR image (PNG bytes); absent = a mode without an image */
  qrPng?: Buffer;
  /** DB-9 `drawer_drop_limit_minor` (absent = the default) */
  dropLimitMinor?: number;
}

/** the frames' bill lines (gen/core.py T7_LINES) as items at the frames' prices, and the other rows' items */
export const DESK = {
  karahiFull: 'I_DK_CKF',
  seekh6: 'I_DK_SEEKH6',
  naan: 'I_DK_NAAN',
  paye: 'I_DK_PAYE',
  softDrink: 'I_DK_SOFT',
  raita: DEMO.raita,
  lassi: DEMO.lassiSweet,
  salad: DEMO.salad,
  tables: ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'T13', 'T14', 'T15', 'Family 2'],
} as const;
export const deskTableId = (name: string) => `TB_${name.replace(/\s+/g, '_').toUpperCase()}`;

function deskMenu(base: BranchConfig, o: DeskDemo): BranchConfig {
  const plain = base.items.find((i) => i.item_id === DEMO.naan)!;
  const item = (item_id: string, name: string, sort_order: number, price: number, o2: Partial<ConfigItem> = {}): ConfigItem => ({
    ...plain,
    modifier_group_ids: [],
    stock_draws: [],
    stock_time_ms: null,
    item_id,
    name,
    category_id: 'C_DESK',
    sort_order,
    price_minor: price * 100,
    cook_time_ms: 60_000,
    station_id: 'S_CTR',
    is_ready_item: true,
    variant_group_id: null,
    variant_name: null,
    ...o2,
  });
  const pk = hubBilling({ currency_code: base.currency_code, tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const digital = { payment_class: 'digital' as const, reference_required: true, is_active: true, authority_codes: [], qr_image: null, tax_rate_bp: 500 };
  const png = o.qrPng;
  const billing = {
    ...pk.settings,
    payment_modes: [
      { ...cash, qr_image: null, tax_rate_bp: 1_600 },
      { ...digital, mode_id: 'card', name: 'Card', kind: 'card', sort_order: 1 },
      {
        ...digital,
        mode_id: 'easypaisa',
        name: 'Easypaisa',
        kind: 'static_qr',
        wallet: 'easypaisa',
        sort_order: 2,
        qr_image: png === undefined ? null : { sha256: createHash('sha256').update(png).digest('hex'), content_type: 'image/png', data_base64: png.toString('base64') },
      },
      { ...digital, mode_id: 'jazzcash', name: 'JazzCash', kind: 'static_qr', wallet: 'jazzcash', sort_order: 3 },
    ],
    card_machines: [
      { machine_id: 'CM_1', name: 'Counter machine', is_active: true },
      { machine_id: 'CM_2', name: 'Second machine', is_active: true },
    ],
    service_charge_bp: { dine_in: 500, takeaway: 0, parking: 0, delivery: 0 },
    service_charge_tax_profile_id: 'tc-food',
    ...(o.dropLimitMinor === undefined ? {} : { drawer_drop_limit_minor: o.dropLimitMinor }),
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, rounding_step_minor: 100, rounding_mode: 'nearest', rounding_applies_to: 'all', buyer_id: { ...r.buyer_id, threshold_minor: null } })) },
    tax_profiles: [
      {
        tax_class_id: 'tc-food',
        taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }],
      },
    ],
  };
  const tables = DESK.tables.map((name, i) => ({ table_id: deskTableId(name), name, seats: name === 'Family 2' ? 8 : 4, sort_order: i, zone_id: null }));
  return {
    ...base,
    // the frames close the day at 2:04 PM on a day opened at 12:50 (DayCloseDone)
    day_min_gap_hours: 1,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    billing: SnapshotBillingSchema.parse(billing),
    floors: [{ floor_id: 'FL_DESK', name: 'Ground', sort_order: 0, zones: [], tables }],
    categories: [...base.categories, { category_id: 'C_DESK', name: 'Desk', sort_order: 9, availability_windows: [] }],
    items: [
      ...base.items,
      item(DESK.karahiFull, 'Chicken Karahi · Full', 1, 2200),
      item(DESK.seekh6, 'Seekh Kabab ×6', 2, 900),
      item(DESK.naan, 'Naan', 3, 60),
      item(DESK.paye, 'Paye', 4, 1450),
      item(DESK.softDrink, 'Soft drink', 5, 140),
    ].map((i) => ({ ...i, tax_class_id: 'tc-food' })),
  } as BranchConfig;
}

const KIOSK: DeviceProfileInput['screens'] = ['takeaway', 'parking', 'dine_in', 'cashier', 'manager'];

export interface DemoHub {
  hub: TestHub;
  /** the e2e hub file (`POS_E2E_HUB` shape) */
  info: Record<string, unknown> & { baseURL: string };
  close(): Promise<void>;
}

/** A demo hub at the next 12:50 local, the day open, the counter's devices paired (02b-TK shots; `desk` adds the
 *  05-DESK build-shot config, DeskDemo). */
export async function startDemo(o: { desk?: DeskDemo } = {}): Promise<DemoHub> {
  const port = await freePort();
  const hub = await createTestHub({ config: { advertised_host: '127.0.0.1', http_port: port } });
  Object.assign(hub.deps.secrets, cryptoSecrets);
  // lunch: the next 12:50 local (the runner's TZ, Asia/Karachi in the shots config)
  const { now_ms, utc_offset_ms } = hubTime(hub.clock);
  const day = 86_400_000;
  const localMidnight = Math.floor((now_ms + utc_offset_ms) / day) * day - utc_offset_ms;
  let target = localMidnight + (12 * 60 + 50) * 60_000;
  if (target <= now_ms) target += day;
  // the desk frames' day: Saturday 28 Nov 2026, 12:50 PKT (gen/core.py; the 02b-TK shots keep the next 12:50)
  if (o.desk !== undefined) target = Math.max(target, Date.UTC(2026, 10, 28, 7, 50));
  hub.clock.advance(target - now_ms);
  await seedDirectory(hub, await directory(o.desk !== undefined));
  openDay(hub, { menu: demoMenu(o.desk), stock: { K_TIKKA: 0, K_GRAVY: 0 } });
  const everyone = { access: 'everyone' as const, screens: KIOSK };
  const kiosk = pairDevice(hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: everyone });
  const tablet = pairDevice(hub, { type: 'tablet', name: 'Counter tablet', profile: everyone });
  const phone = pairDevice(hub, { type: 'phone', ownerStaffId: 'S_SANA', name: 'Sana phone', profile: { access: 'listed', staff_ids: ['S_SANA'], screens: ['takeaway', 'dine_in', 'parking', 'manager'] } });
  const kitchen = pairDevice(hub, { type: 'tablet', name: 'Kitchen', profile: everyone });
  await hub.app.listen({ host: '127.0.0.1', port });
  const dev = (d: { token: string; deviceId: string }, device_type: 'tablet' | 'cashier_kiosk' | 'phone' = 'tablet') => ({ token: d.token, device_id: d.deviceId, device_type });
  const info = {
    baseURL: `http://127.0.0.1:${port}`,
    device: dev(tablet),
    device2: dev(tablet),
    device3: dev(tablet),
    kiosk: dev(kiosk, 'cashier_kiosk'),
    phone: dev(phone, 'phone'),
    kitchen: dev(kitchen),
    tenant_id: 'tenant-a',
    branch_id: 'branch-1',
    printer_address: '',
    devices03: {},
    devicesT1: {},
  };
  return { hub, info, close: () => hub.close() };
}

export default async function demoSetup(): Promise<() => Promise<void>> {
  const { hub, info, close } = await startDemo();
  const clockFlag = join(tmpdir(), `pos-shots-hub-${process.pid}.clock`);
  const file = join(tmpdir(), `pos-shots-hub-${process.pid}.json`);
  writeFileSync(file, JSON.stringify(info));
  process.env['POS_E2E_HUB'] = file;
  // a spec moves the hub clock by writing ms into this file (read once a second)
  const tick = setInterval(() => {
    try {
      const ms = Number(readFileSync(clockFlag, 'utf8'));
      rmSync(clockFlag, { force: true });
      if (ms > 0) hub.clock.advance(ms);
    } catch {
      // no request
    }
  }, 300);
  process.env['POS_SHOTS_CLOCK'] = clockFlag;
  return async () => {
    clearInterval(tick);
    await close();
  };
}
