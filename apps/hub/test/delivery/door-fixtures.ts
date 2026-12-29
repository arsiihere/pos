// 12r v0.10 §3.7: a branch whose door prices differ by method (cash 16 %, JazzCash and card 5 %: a food of Rs 1,500 is
// Rs 1,740 in cash and Rs 1,575 by JazzCash, + Rs 100 delivery charge), two riders with their phones, two counters. Every
// row comes from real commands on the hub.
import { rateBpRates, type BranchConfig, type DirectoryInput, type SnapshotBilling, type SnapshotDelivery } from '@pos/events';
import { hubBilling } from '../../src/billing/defaults';
import { keyCashDue } from '../../src/billing/delivery-reads';

import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid as newId, type CustomersHub, type Reply, type Who } from '../customers/fixtures';
import { PIN } from '../helpers/fixtures';
import { riderOn } from '../helpers/rider-device';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';

export const OWAIS = 'S_OWAIS';
export const BILAL = 'S_BILAL';
export const SANA = 'S_SANA';
export const ALI = 'S_ALI2';
export const MANAGER = 'S_MGR';
export const JC = 'jazzcash';
export const EP = 'easypaisa';
export const CARD = 'card';
export const MIN = 60_000;

const DELIVERY: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 10_000,
  float_max_minor: 200_000,
  areas: [{ area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 }],
  charge_rules: [],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' },
};

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const digital = (mode_id: string, name: string, kind: 'card' | 'wallet', sort_order: number) => ({ mode_id, name, kind, payment_class: 'digital' as const, reference_required: true, is_active: true, sort_order, authority_codes: [], tax_rate_bp: 500 });
  const rates = [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')];
  return {
    ...pk.settings,
    payment_modes: [{ ...cash, tax_rate_bp: 1_600 }, digital(JC, 'JazzCash', 'wallet', 1), digital(EP, 'Easypaisa', 'wallet', 2), digital(CARD, 'Card', 'card', 3)],
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { ...r.buyer_id, threshold_minor: null } })) },
    tax_profiles: [
      { tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates }] },
      { tax_class_id: 'TC_NONE', taxes: [{ seq: 1, tax_code: 'TAX', label: 'No tax', compound: false, rates: rateBpRates(0) }] },
    ],
  } as SnapshotBilling;
}

function menu(o: { price_minor: number; charge_minor: number }): BranchConfig {
  const m = fixtureMenu();
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [
      { tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' },
      { tax_class_id: 'TC_NONE', name: 'None', rate_bp: 0, is_archived: false, fiscal_category: 'restaurant_service' },
    ],
    items: m.items.map((i) => (i.item_id === FX.naan ? { ...i, price_minor: o.price_minor, tax_class_id: 'tc-food' } : i)),
    billing: billingDoc(),
    delivery: { ...DELIVERY, default_charge_minor: o.charge_minor },
  } as BranchConfig;
}

async function directory(more_riders: ReadonlyArray<[string, string]>): Promise<DirectoryInput> {
  const base = await customersDirectory();
  const pin = base.staff[0]!.pin_hash;
  const person = (staff_id: string, display_name: string, role_id: string) => ({ staff_id, display_name, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  const role = (role_id: string, permissions: ReturnType<typeof grant>[]) => ({ role_id, name: role_id, session_idle_ttl_ms: 14_400_000, permissions });
  const counter = ['dispatch-delivery', 'take-order', 'manage-own-shift', 'take-payment', 'void-item', 'apply-comp', 'settle-rider-cash', 'reopen-bill'].map((p) => grant(p));
  return {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [...base.roles, role('R_COUNTER', counter), role('R_RIDER', [grant('deliver-orders')])],
    staff: [...base.staff, person(SANA, 'Sana', 'R_COUNTER'), person(ALI, 'Ali', 'R_COUNTER'), person(OWAIS, 'Owais', 'R_RIDER'), person(BILAL, 'Bilal', 'R_RIDER'), ...more_riders.map(([id, name]) => person(id, name, 'R_RIDER'))],
  };
}

export interface Bag {
  order_id: string;
  trip_id: string;
  line: string;
}

/** `price_minor` = one food, `charge_minor` = the delivery charge, `more_riders` = [id, name] beside Owais and Bilal */
export async function startDoor({ price_minor = 150_000, charge_minor = 10_000, more_riders = [] as ReadonlyArray<[string, string]> } = {}) {
  const h: CustomersHub = await startCustomers();
  await seedDirectory(h.hub, await directory(more_riders));
  h.hub.deps.deliveryBillingReady = () => true;
  openDay(h.hub, { menu: menu({ price_minor, charge_minor }) });
  const db = () => h.hub.deps.db;
  const counters = new Map<string, Who>();
  const counter = (staff = SANA): Who => {
    let w = counters.get(staff);
    if (w === undefined) counters.set(staff, (w = signInOn(h.hub, staff, pairDevice(h.hub, { type: 'cashier_kiosk', name: `Counter ${staff}`, profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'delivery', 'manager'] } })) as unknown as Who));
    return w;
  };
  const phones = new Map<string, Who>();
  const phone = (staff = OWAIS): Who => {
    let w = phones.get(staff);
    if (w === undefined) phones.set(staff, (w = riderOn(h.hub, staff)));
    return w;
  };
  const dues = (order_id: string) => keyCashDue(db(), [`delivery:${order_id}`]).get(`delivery:${order_id}`)!;
  /** the door price of a mode now */
  const price = (order_id: string, mode_id: string) => (mode_id === 'cash' ? dues(order_id).cash_due_minor : dues(order_id).dues_by_mode.find((d) => d.mode_id === mode_id)!.due_minor);

  async function placed(o: { pay_plan?: 'cod' | 'prepaid'; quantity?: number; adds_to?: string } = {}): Promise<{ order_id: string; line: string }> {
    const order_id = newId();
    const line = `DM_${order_id.slice(-8)}`;
    const lines = [{ order_item_id: line, item_id: FX.naan, quantity: o.quantity ?? 1 }];
    ok(
      await h.call(
        counter(),
        'SubmitOrder',
        o.adds_to === undefined
          ? { order_id, order_type: 'delivery', delivery: { phone: '03001234567', customer_name: 'Omar', pay_plan: o.pay_plan ?? 'cod', area_id: 'A1', address_text: 'Flat 504' }, lines }
          : { order_id, order_type: 'delivery', adds_to_order_id: o.adds_to, lines },
      ),
    );
    return { order_id, line };
  }
  /** 03b's Ready at every point of the order. */
  function ready(order_id: string): void {
    const byPoint = new Map<string, string[]>();
    for (const l of Object.values(h.hub.deps.state.get().lines)) if (l.order_id === order_id && l.point_id !== null) byPoint.set(l.point_id, [...(byPoint.get(l.point_id) ?? []), l.order_item_id]);
    h.hub.clock.advance(1_000);
    const now = h.hub.clock.branchNow();
    h.hub.deps.writer.run((tx) =>
      tx.append(
        [...byPoint].map(([point_id, ids]) => ({
          stream_type: 'order',
          stream_id: order_id,
          event_type: 'ReadyToServe',
          schema_version: 2,
          payload: { order_id, point_id, order_item_ids: ids, added_ids: ids, forced_ids: [], table_id: null, alert_id: null },
          occurred_at: now,
          actor_id: SANA,
          device_id: 'D_FIXTURE',
        })),
      ),
    );
  }
  const go = async (order_ids: string[], rider = OWAIS, float_minor = 0): Promise<string> => {
    ok(await h.call(counter(), 'SetRiderAttendance', { attendance_id: newId(), rider_staff_id: rider, present: true }));
    const trip_id = newId();
    ok(await h.call(counter(), 'DispatchTrip', { trip_id, rider_staff_id: rider, order_ids, ...(float_minor === 0 ? {} : { float_minor }) }));
    return trip_id;
  };
  const out = async (rider = OWAIS, o: { quantity?: number } = {}): Promise<Bag> => {
    const d = await placed(o);
    ready(d.order_id);
    return { ...d, trip_id: await go([d.order_id], rider) };
  };
  const done = (b: Pick<Bag, 'order_id' | 'trip_id'>, who: Who = counter(), extra: Record<string, unknown> = {}) => h.call(who, 'MarkDeliveryDelivered', { order_id: b.order_id, trip_id: b.trip_id, ...extra });
  const back = (b: Pick<Bag, 'order_id' | 'trip_id'>, who: Who = counter()) => h.call(who, 'MarkDeliveryCameBack', { order_id: b.order_id, trip_id: b.trip_id, came_back_id: newId(), reason: 'refused' });
  /** #16 from the rider's phone: the price it shows, unless given */
  const tap = (b: Pick<Bag, 'order_id' | 'trip_id'>, o: { mode_id?: string; shown_minor?: number; reference?: string; id?: string; who?: Who } = {}) =>
    h.call(o.who ?? phone(), 'RecordDoorPayment', {
      door_payment_id: o.id ?? newId(),
      order_id: b.order_id,
      trip_id: b.trip_id,
      mode_id: o.mode_id ?? JC,
      shown_minor: o.shown_minor ?? price(b.order_id, o.mode_id ?? JC),
      ...(o.reference === undefined ? {} : { reference: o.reference }),
    });
  const door = (id: string) => db().prepare('SELECT * FROM delivery_door_payments WHERE door_payment_id = ?').get(id) as Record<string, unknown> | undefined;
  const key = (order_id: string) => db().prepare('SELECT * FROM delivery_keys WHERE root_order_id = ?').get(order_id) as Record<string, unknown>;
  const shifts = new Map<string, string>();
  /** the cashier's drawer shift, opened once */
  const shift = async (staff = SANA): Promise<string> => {
    let id = shifts.get(staff);
    if (id === undefined) shifts.set(staff, (id = ok(await h.call(counter(staff), 'OpenShift', { float_minor: 0, as_drawer: true })).result!['shift_id'] as string));
    return id;
  };
  const expected = (staff = SANA) => db().prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(shifts.get(staff)!) as number;
  const settle = async (order_ids: string[], given_minor: number, extra: Record<string, unknown> = {}, o: { rider?: string; who?: Who } = {}): Promise<Reply> => {
    const payload = { settlement_id: newId(), attempt_id: newId(), rider_staff_id: o.rider ?? OWAIS, order_ids, trip_ids: [], given_minor, mode_id: 'cash', ...extra };
    return h.call(o.who ?? counter(), 'SettleRider', payload);
  };
  /** a settle with a short, asked and approved (as his debt, or as a loss) */
  const settleShort = async (order_ids: string[], given_minor: number, owed: boolean, extra: Record<string, unknown> = {}, o: { rider?: string; who?: Who } = {}): Promise<Reply> => {
    const reason = { short_reason_code: 'change_given', ...extra };
    const alert_id = (ok(await settle(order_ids, given_minor, reason, o)).result as { pending: { alert_id: string } }).pending.alert_id;
    ok(await h.call(h.who(MANAGER), 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PIN.b, decision_values: { book_as_owed: owed } }));
    return ok(await settle(order_ids, given_minor, { ...reason, short_approval_alert_id: alert_id }, o));
  };
  /** #17: the cashier asks for cash back; what she found in the account */
  const ask = (target: Record<string, unknown>, found: { mode_id?: string; reference?: string; seen_minor?: number } = {}, who: Who = counter()): Promise<Reply> => h.call(who, 'CloseDoorPayment', { target, ...found });
  const askId = async (...a: Parameters<typeof ask>): Promise<string> => (ok(await ask(...a)).result as { pending: { alert_id: string } }).pending.alert_id;
  /** the manager answers, on his own device with his PIN; `cash_whose` when the card asks */
  const answer = (alert_id: string, o: { decision?: 'approve' | 'reject'; whose?: 'customer' | 'rider'; who?: Who } = {}): Promise<Reply> =>
    h.call(o.who ?? h.who(MANAGER), 'AnswerRequest', { alert_id, decision: o.decision ?? 'approve', method: 'pin', pin: PIN.b, ...(o.whose === undefined ? {} : { decision_values: { cash_whose: o.whose } }) });
  /** asked and approved; the payload of `DoorPaymentReturned` */
  const giveBack = async (target: Record<string, unknown>, found: { mode_id?: string; reference?: string; seen_minor?: number } = {}, o: { whose?: 'customer' | 'rider'; who?: Who } = {}): Promise<Record<string, unknown>> => {
    const alert_id = await askId(target, found, o.who);
    const r = ok(await answer(alert_id, o.whose === undefined ? {} : { whose: o.whose }));
    return r.events.find((e) => e.event_type === 'DoorPaymentReturned')!.payload as Record<string, unknown>;
  };
  /** the branch's payment modes, changed in place */
  const modes = (change: (m: SnapshotBilling['payment_modes'][number]) => SnapshotBilling['payment_modes'][number]): void => {
    const cfg = branchConfig()!;
    swapBranchConfig({ config: { ...cfg, billing: { ...cfg.billing!, payment_modes: cfg.billing!.payment_modes.map(change) } }, snapshotHash: 'e'.repeat(64), configVersion: cfg.config_version, snapshotSchemaVersion: 4, appliedAt: h.hub.clock.branchNow() });
  };
  /** the branch setting of DP-1 */
  const cardAtDoor = (on: boolean): void => {
    const cfg = branchConfig()!;
    swapBranchConfig({ config: { ...cfg, delivery: { ...cfg.delivery!, door_card_enabled: on } }, snapshotHash: 'd'.repeat(64), configVersion: cfg.config_version, snapshotSchemaVersion: 4, appliedAt: h.hub.clock.branchNow() });
  };
  const switchOff = (mode_id: string) => modes((m) => (m.mode_id === mode_id ? { ...m, is_active: false } : m));
  const stop = async (): Promise<void> => {
    swapBranchConfig(null);
    await h.hub.close();
  };
  return { h, db, pin: PIN.b, counter, phone, dues, price, placed, ready, go, out, done, back, tap, door, key, shift, expected, settle, settleShort, ask, askId, answer, giveBack, modes, switchOff, cardAtDoor, stop };
}
export type DoorHub = Awaited<ReturnType<typeof startDoor>>;
export { newId as ulid, ok };
