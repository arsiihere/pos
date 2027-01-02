import type { EngineState } from '@pos/engine';
import type { BranchConfig, DirectoryInput, SnapshotDelivery, SnapshotTypePrices } from '@pos/events';
import { expect } from 'vitest';
import { hubBilling } from '../../../src/billing/defaults';
import { billView } from '../../../src/billing/queries/bill';
import { bindChangeRules } from '../../../src/orders/change/settings';
import type { Preview } from '../../../src/orders/change/change';
import { branchConfig, swapBranchConfig } from '../../../src/sync/branch-config-holder';
import { signInOn } from '../../billing/fixtures';
import { customersDirectory, grant, ok as okReply, startCustomers, ulid as anId, type CustomersHub, type Reply, type Who } from '../../customers/fixtures';
import { pairDevice, seedDirectory } from '../../helpers/test-hub';
import { append, fireLines } from '../../kds/fixtures';
import { fixtureMenu, FX, openDay } from '../fixtures';

// 21 plan A2 task 4: one hub for the preview and the command, through the real routes. Delivery + 10 %, service charge 5 %
// at the table, delivery charge 150, as the examples of spec §3; prices without tax.
export type Type = 'dine_in' | 'takeaway' | 'parking' | 'delivery';
export const TYPES: readonly Type[] = ['dine_in', 'takeaway', 'parking', 'delivery'];

export const DELIVERY: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 15_000,
  float_max_minor: 2_000_000,
  areas: [
    { area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 },
    { area_id: 'A_OFF', name: 'Far', travel_ms: 1_200_000, min_order_minor: null, is_active: false, sort: 1 },
  ],
  charge_rules: [{ area_id: null, min_amount_minor: 300_000, max_amount_minor: null, charge_minor: 0, sort: 0 } as never],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' },
};
const ten = (n: number) => Math.round(n * 1.1);
export const TYPE_PRICES: SnapshotTypePrices = {
  delivery: {
    items: { [FX.piece]: ten(120_000), [FX.naan]: ten(3_000), [FX.zoneItem]: ten(15_000), [FX.ready]: ten(8_000), [FX.gram]: ten(400_000), [FX.optionItem]: ten(10_000) },
    options: { [FX.option]: ten(10_000) },
    deals: { [FX.deal]: ten(120_000) },
  },
};

export interface ChangeHub extends CustomersHub {
  desk: Who;
  waiter: Who;
  preview(body: object, who?: Who): Promise<{ status: number; data: Preview; error?: { code: string; details: Record<string, unknown> } }>;
  /** the preview's `seen` and then the command, as the sheet does it */
  change(body: object, who?: Who): Promise<Reply & { shown: Preview }>;
  order(type: Type, lines: object[], o?: { table_id?: string; plate?: string; more?: object }): Promise<{ order_id: string; group: object; seating_id: string | null }>;
  total(order_id: string): number;
}

async function people(): Promise<DirectoryInput> {
  const base = await customersDirectory();
  const pin = base.staff[0]!.pin_hash;
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: pin, role_ids: [role_id], denied_permissions: [] as string[], lead_staff_id: null, floor_ids: [FX.floor] });
  const role = (role_id: string, permissions: object[]) => ({ role_id, name: role_id, session_idle_ttl_ms: 36_000_000, permissions: permissions as ReturnType<typeof grant>[] });
  return {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [
      ...base.roles,
      role('R_CH_DESK', ['take-order', 'take-order-anywhere', 'take-payment', 'manage-own-shift', 'dispatch-delivery', 'apply-discount', 'apply-comp', 'mark-served', 'mark-item-returned', 'clean-table', 'set-line-weight', 'close-business-day'].map((p) => grant(p))),
      role('R_CH_WAIT', [grant('take-order')]),
      role('R_CH_RIDE', [grant('deliver-orders')]),
      role('R_CH_LOG', [grant('view-audit-log')]),
      role('R_CH_PAY', [grant('take-payment')]),
      role('R_CH_ASK', [grant('take-order'), grant('take-order-anywhere'), grant('take-payment'), ...['apply-discount', 'apply-comp'].map((p) => ({ ...grant(p), grant_type: 'requires_approval', approver_role_id: 'R_CH_DESK', approver_role_ids: ['R_CH_DESK'] }))]),
    ],
    staff: [...base.staff, person('S_CH_DESK', 'R_CH_DESK'), person('S_CH_WAIT', 'R_CH_WAIT'), person('S_CH_LOG', 'R_CH_LOG'), person('S_CH_RIDE', 'R_CH_RIDE'), person('S_CH_ASK', 'R_CH_ASK'), person('S_CH_PAY', 'R_CH_PAY'), { ...person('S_CH_NEVER', 'R_CH_DESK'), denied_permissions: ['change-order'] }],
  };
}

/** answered 200; keeps what the sheet showed */
export const ok = <R extends Reply>(r: R): R => {
  okReply(r);
  return r;
};

export async function startChange(o: { menu?: (m: BranchConfig) => BranchConfig; service_bp?: number; rounding?: number } = {}): Promise<ChangeHub> {
  const h = await startCustomers();
  await seedDirectory(h.hub, await people());
  h.hub.deps.deliveryBillingReady = () => true;
  const base = { ...fixtureMenu(), delivery: DELIVERY, type_prices: TYPE_PRICES } as BranchConfig;
  const floor = base.floors[0]!;
  const tables = [...floor.tables, ...['T3', 'T4', 'T5'].map((table_id, i) => ({ table_id, name: table_id, seats: 4, sort_order: 2 + i, zone_id: null }))];
  const hb = hubBilling(base);
  const billing = {
    ...hb.settings,
    service_charge_on: true,
    service_charge_bp: o.service_bp ?? 500,
    service_charge_scope: 'dine_in',
    jurisdiction: { ...hb.jurisdiction, rules: hb.jurisdiction.rules.map((r) => ({ ...r, rounding_step_minor: o.rounding ?? null, prices_include_tax: false })) },
    tax_profiles: hb.tax_profiles.map((p) => ({ tax_class_id: p.tax_profile_id, taxes: [] })),
  } as unknown as BranchConfig['billing'];
  const menu = { ...base, floors: [{ ...floor, tables }], billing } as BranchConfig;
  openDay(h.hub, { menu: (o.menu ?? ((m) => m))(menu), stock: { [FX.stock]: 100_000 } });
  const device = (name: string, screens: string[]) => pairDevice(h.hub, { type: 'cashier_kiosk', name, profile: { access: 'everyone', screens: screens as never } });
  const desk = signInOn(h.hub, 'S_CH_DESK', device('Counter', ['dine_in', 'takeaway', 'parking', 'cashier', 'delivery'])) as unknown as Who;
  const waiter = signInOn(h.hub, 'S_CH_WAIT', device('Tablet', ['dine_in'])) as unknown as Who;

  const preview: ChangeHub['preview'] = async (body, who = desk) => {
    const res = await h.hub.app.inject({ method: 'POST', url: '/queries/order-change-preview', headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken }, payload: body });
    const json = res.json() as { data: Preview; error?: { code: string; details: Record<string, unknown> } };
    return { status: res.statusCode, data: json.data, ...(json.error === undefined ? {} : { error: json.error }) };
  };
  return {
    ...h,
    desk,
    waiter,
    preview,
    async change(body, who = desk) {
      const p = await preview(body, who);
      expect(p.status, JSON.stringify(p.error)).toBe(200);
      const choice = (body as { started_price?: 'old' | 'new' }).started_price;
      const seen = choice === undefined || p.data.price_choice === undefined ? p.data.seen : p.data.price_choice[choice]!.seen;
      return { ...(await h.call(who, 'ChangeOrder', { ...body, seen })), shown: p.data };
    },
    async order(type, lines, x = {}) {
      const order_id = anId();
      const where =
        type === 'dine_in'
          ? { open_table: { table_id: x.table_id ?? 'T3', party_size: 2 } }
          : type === 'parking'
            ? { parking: { car_number: x.plate ?? 'LEB 1234', car_type: 'sedan' } }
            : type === 'delivery'
              ? { delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: 'cod', area_id: 'A1', address_text: 'House 5, Street 9' } }
              : {};
      const r = ok(await h.call(desk, 'SubmitOrder', { order_id, order_type: type, lines, ...where, ...x.more }));
      return { order_id, group: { order_ids: [order_id] }, seating_id: (r.result!['seating_id'] as string | null) ?? null };
    },
    total(order_id) {
      const now = h.hub.clock.branchNow();
      const openDayOf = (h.hub.deps.state.get() as EngineState).business_day?.business_date ?? null;
      return billView({ db: h.hub.deps.db, config: branchConfig()!, directory: null as never, staffId: null, openDay: openDayOf, permissions: [], now, guest: true }, { order_id }).totals_default.total_minor;
    },
  };
}

export async function stopChange(h: ChangeHub): Promise<void> {
  bindChangeRules(null);
  swapBranchConfig(null);
  await h.hub.close();
}

/** a target of a type that is not there yet */
export const fresh = (type: Type, o: object = {}): object => ({
  dine_in: { table: { table_id: 'T4', party_size: 2, ...o } },
  takeaway: { takeaway: { ...o } },
  parking: { parking: { car_number: 'ABC 999', car_type: 'sedan', ...o } },
  delivery: { delivery: { phone: '03007654321', customer_name: 'Sana', pay_plan: 'cod', area_id: 'A1', address_text: 'House 7', ...o } },
})[type];

export const engineOf = (h: ChangeHub): EngineState => h.hub.deps.state.get() as EngineState;
const on = (order_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });

export function start(h: ChangeHub, order_id: string, ids: string[]): void {
  for (const id of ids) fireLines(h.hub, engineOf(h).lines[id]!.station_id, [id]);
  append(h.hub, ids.map((order_item_id) => on(order_id, 'ItemStarted', { order_item_id, started_at: h.hub.clock.branchNow() + 1_000, source: 'tap' })));
}
export function finish(h: ChangeHub, order_id: string, ids: string[]): void {
  append(h.hub, ids.map((order_item_id) => on(order_id, 'ItemDone', { order_item_id, done_at: h.hub.clock.branchNow() + 1_000, source: 'tap' })));
}
export const serve = async (h: ChangeHub, order_id: string, ids: string[]): Promise<Reply> => ok(await h.call(h.desk, 'MarkServed', { lines: [{ order_id, order_item_ids: ids }] }));

export const linesOf = (h: ChangeHub, order_id: string) =>
  h.hub.deps.db.prepare('SELECT * FROM order_lines WHERE order_id = ? ORDER BY added_at, rowid').all(order_id) as Array<Record<string, unknown> & { order_item_id: string }>;
export const row = (h: ChangeHub, order_id: string) => h.hub.deps.db.prepare('SELECT * FROM orders WHERE order_id = ?').get(order_id) as Record<string, unknown>;
export const seating = (h: ChangeHub, id: string) => h.hub.deps.db.prepare('SELECT * FROM seatings WHERE seating_id = ?').get(id) as Record<string, unknown>;
