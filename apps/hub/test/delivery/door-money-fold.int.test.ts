// 12r v0.10 §5 (fold table), §10.1 R15: the `delivery` folds of the door payments, extra cash, charges and lifted charges, and
// 05's fold of PaymentVerified v3. The events are those of R8b's histories: the runnable model (docs/plans/12r-pseudocode/
// door-money.mjs) plays its evenings and its fixed cases, each event is written as the hub's own (parsed by its Zod schema),
// folded here, and every table must equal the model's; then reset + replay gives the same tables again.
import Database from 'better-sqlite3';
import { fileURLToPath } from 'node:url';
import { payloadSchema, type PosEvent } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { billingProjection } from '../../src/billing/projections/billing';
import { runMigrations } from '../../src/db/migrate';
import { DELIVERY_TABLES, deliveryProjection, healFoodCounts } from '../../src/delivery/projection';
import { fixedClock, T } from '../../src/lib/clock';
// @ts-expect-error the model is plain JavaScript
import * as model from '../../../../docs/plans/12r-pseudocode/door-money.mjs';

const migrations = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const D = '2026-12-29';

interface ModelEvent {
  t: string;
  id: string;
  at: number;
  [k: string]: unknown;
}
interface ModelHub {
  log: string[];
  append(events: unknown[]): void;
  fold(event: unknown): void;
  all(sql: string): Array<Record<string, unknown>>;
}
const Model = model as unknown as { Hub: { new (): ModelHub; prototype: ModelHub }; evening(seed: number): { bad: string[] }; cases(): string[] };

/** The hubs of the model that wrote an event while `play` ran. */
function hubsOf(play: () => void): ModelHub[] {
  const seen = new Set<ModelHub>();
  const append = Model.Hub.prototype.append;
  Model.Hub.prototype.append = function (this: ModelHub, events: unknown[]) {
    seen.add(this);
    return append.call(this, events);
  };
  try {
    play();
  } finally {
    Model.Hub.prototype.append = append;
  }
  return [...seen];
}

type Draft = { event_type: string; payload: Record<string, unknown>; version?: number };
const money = (list: unknown, key: 'extra' | 'part') =>
  ((list ?? []) as Array<{ settlement_id: string; order_id: string; amount: number }>).map((x) => ({ settlement_id: x.settlement_id, ...(key === 'extra' ? { order_id: x.order_id } : {}), amount_minor: x.amount }));

/** A model event as the hub's own events. `ctx` = what the model's short events leave out and the hub's carry. */
function translate(e: ModelEvent, ctx: { trips: Map<string, string>; closed: Map<string, number>; shiftOf: Map<string, string>; doorOf: Map<string, string>; orderOf: Map<string, string>; charges: Map<string, Record<string, unknown>>; settledBy: Map<string, string>; removed: Map<string, unknown> }): Draft[] {
  const v: Record<string, unknown> = e;
  const s = (k: string) => v[k] as string;
  const n = (k: string) => v[k] as number;
  switch (e.t) {
    case 'DeliveryDetailsSet':
      return [
        { event_type: 'OrderPlaced', payload: { order_id: s('order_id'), table_key: `delivery:${s('order_id')}` } },
        { event_type: 'DeliveryDetailsSet', payload: { order_id: s('order_id'), customer_id: 'C1', address_id: null, area_id: 'A1', area_name: 'Lake City', pay_plan: 'cod', charge_line_id: 'CHG', charge_minor: 0, promised_at: 1, has_landmark: false, has_note: false, cod_override_alert_id: null, business_date: D } },
      ];
    case 'ShiftOpened':
      return [];
    case 'ShiftClosed':
      ctx.closed.set(s('shift_id'), e.at);
      return [];
    case 'TripDispatched':
      ctx.trips.set(s('trip_id'), s('rider'));
      return [{ event_type: 'TripDispatched', payload: { trip_id: s('trip_id'), rider_staff_id: s('rider'), order_ids: v['order_ids'], float_minor: 0 } }];
    case 'DeliveryDelivered':
      return [{ event_type: e.t, payload: { order_id: s('order_id'), trip_id: s('trip_id'), delivered_at: n('delivered_at'), ...(v['by'] === undefined ? {} : { by: v['by'] }), ...(v['rider_said'] === undefined ? {} : { rider_said: v['rider_said'] }), ...(v['after_came_back'] === true ? { after_came_back: true } : {}) } }];
    case 'DeliveryCameBack':
      return [{ event_type: e.t, payload: { order_id: s('order_id'), trip_id: s('trip_id'), came_back_id: `K${e.id}`, reason: 'refused', has_note: false, came_back_at: n('came_back_at'), by: v['by'] ?? 'desk' } }];
    case 'DeliveryBagChecked':
      return [{ event_type: e.t, payload: { order_id: s('order_id'), trip_id: s('trip_id'), here: v['here'], has_note: false } }];
    case 'OrderCancelled':
      return [{ event_type: e.t, payload: { order_id: s('order_id') } }];
    case 'PaymentAdded':
      ctx.shiftOf.set(s('payment_id'), s('shift_id'));
      ctx.orderOf.set(s('payment_id'), s('order_id'));
      ctx.removed.set(s('payment_id'), { split_no: 1, shift_id: s('shift_id'), mode_id: s('mode'), payment_class: v['mode'] === 'cash' ? 'cash' : 'digital', direction: 'in', amount_minor: n('amount'), change_minor: 0, taken_by_staff_id: 'S1' });
      return [{ event_type: 'OrdersBilled', payload: { order_ids: [s('order_id')], bill_id: 'B1' } }]; // the close that follows it
    case 'PaymentRemoved':
      return [
        { event_type: 'OrdersUnbilled', payload: { order_ids: [ctx.orderOf.get(s('payment_id'))!], bill_id: 'B1' } },
        { event_type: 'PaymentRemoved', version: 3, payload: { payment_id: s('payment_id'), bill_id: 'B1', reason_code: 'other', has_note: false, ...(ctx.removed.get(s('payment_id')) as object), business_date: D } },
      ];
    case 'RiderSettled': {
      const orders = (v['orders'] as Array<{ order_id: string; trip_id: string; booked: string; cash: number; dues: object; payment_id?: string }>).map((o) => ({ order_id: o.order_id, trip_id: o.trip_id, booked: o.booked, cash_minor: o.cash, dues: o.dues, ...(o.payment_id === undefined ? {} : { payment_id: o.payment_id }) }));
      const door_payments = (v['door_payments'] as Array<Record<string, unknown>>).map((d) => {
        if (d['payment_id'] !== undefined) ctx.doorOf.set(d['payment_id'] as string, d['id'] as string);
        return { door_payment_id: d['id'], order_id: d['order_id'], trip_id: d['trip_id'], source: d['source'], mode_id: d['mode'] ?? 'jc', outcome: d['outcome'], owed_minor: d['owed'] ?? 0, ...(d['payment_id'] === undefined ? {} : { payment_id: d['payment_id'] }), ...(d['seen'] === undefined ? {} : { seen_minor: d['seen'] }) };
      });
      ctx.settledBy.set(s('settlement_id'), s('rider'));
      return [
        {
          event_type: 'RiderSettled',
          payload: {
            settlement_id: s('settlement_id'), rider_staff_id: s('rider'), shift_id: s('shift_id'), order_ids: v['order_ids'], trip_ids: [], should_minor: n('should'), given_minor: n('given'), float_minor: 0, drawer_delta_minor: n('drawer_delta'),
            short_minor: n('short'), extra_minor: n('extra'), short_reason_code: null, has_note: false, approval_alert_id: null, business_date: D, orders, door_payments, extra_for: (v['extra_for'] as Array<{ order_id: string; amount: number }>).map((x) => ({ order_id: x.order_id, amount_minor: x.amount })), extra_used: money(v['extra_used'], 'extra'),
          },
        },
      ];
    }
    case 'RiderShortBooked':
      return [{ event_type: e.t, payload: { receivable_id: s('receivable_id'), settlement_id: s('settlement_id'), rider_staff_id: s('rider'), shift_id: 'SH', amount_minor: n('amount'), alert_id: 'AL', business_date: D } }];
    case 'RiderShortRepaid':
      return [{ event_type: e.t, payload: { receivable_id: s('receivable_id'), repayment_id: `RP${e.id}`, rider_staff_id: 'R', amount_minor: n('amount'), mode_id: 'cash', shift_id: s('shift_id'), business_date: D } }];
    case 'RiderShortWrittenOff':
      return [{ event_type: e.t, payload: { receivable_id: s('receivable_id'), write_off_id: `W${e.id}`, rider_staff_id: 'R', amount_minor: n('amount'), reason_code: 'left_job', has_note: false, business_date: D } }];
    case 'DoorPaymentRecorded':
      return [{ event_type: e.t, payload: { door_payment_id: s('door_payment_id'), order_id: s('order_id'), trip_id: s('trip_id'), rider_staff_id: s('rider'), mode_id: s('mode'), shown_minor: n('shown'), state: s('state'), ...(v['reason'] == null ? {} : { reason: v['reason'] }), ...(v['owed_to'] == null ? {} : { owed_to: v['owed_to'] }), source: s('source'), has_reference: false, recorded_at: e.at, ...(v['alert_id'] === undefined ? {} : { alert_id: v['alert_id'] }) } }];
    case 'PaymentVerified': {
      const outcome = v['outcome'] === 'received' ? 'verified' : 'not_received';
      const shift_closed_at = ctx.closed.get(ctx.shiftOf.get(s('payment_id'))!) ?? null;
      return [
        {
          event_type: e.t,
          version: 3,
          payload: { payment_id: s('payment_id'), bill_id: 'B1', outcome, by_staff_id: 'S1', note_id: null, ...(outcome === 'not_received' ? { reason_code: 'not_in_account', amount_minor: 1, charge: v['charge'] } : {}), door_owed_minor: n('door_owed'), shift_closed_at, ...(v['found_seen'] === undefined ? {} : { door_seen_minor: v['found_seen'] }), ...(v['found_door_payment_id'] === undefined ? {} : { found_door_payment_id: v['found_door_payment_id'] }) },
        },
      ];
    }
    case 'DoorPaymentChargedToRider': {
      const pid = s('payment_id');
      const charge = { door_payment_id: ctx.doorOf.get(pid)!, payment_id: pid, order_id: ctx.orderOf.get(pid)!, receivable_id: s('receivable_id'), rider_staff_id: s('rider') };
      ctx.charges.set(charge.receivable_id, charge);
      return [{ event_type: e.t, payload: { ...charge, settlement_id: s('settlement_id'), amount_minor: n('amount'), extra_used: money(v['extra_used'], 'part'), business_date: D } }];
    }
    case 'DoorPaymentChargeLifted':
      return [{ event_type: e.t, payload: { ...ctx.charges.get(s('receivable_id'))!, repaid_minor: 0, extra_released: [], business_date: D } }];
    case 'DoorPaymentReturned': {
      const door = v['door_payment_id'] !== undefined;
      return [
        {
          event_type: e.t,
          payload: {
            ...(door ? { door_payment_id: v['door_payment_id'], mode_id: s('mode'), seen_minor: n('seen'), state_after: s('state_after') } : {}), ...(v['receivable_id'] === undefined ? {} : { receivable_id: v['receivable_id'] }), ...(v['extra_settlement_id'] === undefined ? {} : { extra_settlement_id: v['extra_settlement_id'] }),
            order_id: v['order_id'] ?? 'D1', to: s('to'), cash_minor: n('cash'), short_used_minor: v['short_used'] ?? 0, covered_minor: v['covered'] ?? 0, ...(v['settlement_id'] == null ? {} : { settlement_id: v['settlement_id'] }), ...(v['covered_receivable_id'] == null ? {} : { covered_receivable_id: v['covered_receivable_id'] }),
            owed_after_minor: v['owed_after'] ?? 0, cash_mode_id: 'cash', shift_id: s('shift_id'), alert_id: s('alert_id'), business_date: D,
          },
        },
      ];
    }
    case 'DoorPaymentResolved':
      return [{ event_type: e.t, payload: { door_payment_id: s('door_payment_id'), order_id: 'D1', has_note: true, business_date: D } }];
  }
  throw new Error(`no translation: ${e.t}`);
}

/** The events that are this module's: their translation must be a payload the hub accepts. */
const OWN = /^(Door|RiderS|Delivery|TripD|PaymentVerified|PaymentRemoved)/;

async function empty(): Promise<Database.Database> {
  const db = new Database(':memory:');
  await runMigrations(db, { dir: migrations, clock: fixedClock(T) });
  return db;
}
const delivery = deliveryProjection();
const billing = billingProjection();

function toEvents(h: Pick<ModelHub, 'log'>): PosEvent[] {
  const ctx = { trips: new Map(), closed: new Map(), shiftOf: new Map(), doorOf: new Map(), orderOf: new Map(), charges: new Map(), settledBy: new Map(), removed: new Map() } as Parameters<typeof translate>[1];
  let seq = 0;
  return h.log.flatMap((l) => {
    const e = JSON.parse(l) as ModelEvent;
    return translate(e, ctx).map((d, i): PosEvent => {
      seq += 1;
      const schema_version = d.version ?? 1;
      if (OWN.test(d.event_type)) {
        const r = payloadSchema(d.event_type, schema_version).safeParse(d.payload);
        if (!r.success) throw new Error(`${d.event_type}: ${r.error.message}`);
      }
      return { event_type: d.event_type, payload: d.payload, event_id: `${e.id}-${i}`, recorded_at: e.at, occurred_at: e.at, seq, stream_type: 'delivery', stream_id: 'x', schema_version, actor_id: 'S1', device_id: 'D' } as unknown as PosEvent;
    });
  });
}
function apply(db: Database.Database, events: readonly PosEvent[], mode: 'live' | 'catchup'): void {
  for (const e of events) {
    if (e.event_type === 'PaymentVerified') billing.apply(db, e, mode); // the one billing fold this file is about
    if (delivery.eventTypes.includes(e.event_type)) delivery.apply(db, e, mode);
  }
}

/** The same question to both: the hub's tables and the model's. */
const QUESTIONS: ReadonlyArray<[name: string, hub: string, model?: string]> = [
  ['keys', 'SELECT root_order_id AS o, state, trip_id, rider_staff_id AS r, rider_said, bag, came_back_at, settlement_id FROM delivery_keys ORDER BY 1', 'SELECT root_order_id AS o, state, trip_id, rider AS r, rider_said, bag, came_back_at, settlement_id FROM delivery_keys ORDER BY 1'],
  ['trips', 'SELECT * FROM delivery_trip_orders ORDER BY 1, 2'],
  ['settled orders', 'SELECT settlement_id, root_order_id, trip_id, booked, cash_minor, dues_json, cash_back_at, payment_id FROM delivery_settled_orders ORDER BY 1, 2'],
  ['extra cash', 'SELECT * FROM delivery_extra_cash ORDER BY 1, 2'],
  ['settlements', 'SELECT settlement_id, short_minor, extra_minor, short_used_minor, booked_as_owed AS owed FROM rider_settlements ORDER BY 1', 'SELECT settlement_id, short_minor, extra_minor, short_used_minor, owed FROM rider_settlements ORDER BY 1'],
  ['receivables', 'SELECT receivable_id, kind, payment_id, rider_staff_id, settlement_id, amount_minor, repaid_minor, written_off_minor, covered_minor, lifted_at, returned_minor FROM rider_receivables ORDER BY 1'],
  ['moves', 'SELECT receivable_id, kind, amount_minor FROM rider_receivable_moves ORDER BY 1, 2, 3'],
  // a payment nobody recorded (row 10) carries no rider and a shown price of its own in the model; both stand in the event
  ['door payments', 'SELECT door_payment_id, root_order_id, trip_id, rider_staff_id, mode_id, shown_minor, seen_minor, state, reason, owed_to, owed_minor, payment_id, source, returned_at, returned_alert_id, to_customer_minor, to_rider_minor FROM delivery_door_payments ORDER BY 1'],
  ['verifications', "SELECT payment_id, charge, cashier_from, cashier_until, outcome = 'not_received' AS nr FROM payment_verifications ORDER BY 1"],
];

function differences(db: Database.Database, h: ModelHub, only: (name: string) => boolean = () => true): string[] {
  const out: string[] = [];
  for (const [name, hub, theirs] of QUESTIONS) {
    if (!only(name)) continue;
    const a = JSON.stringify(db.prepare(hub).all());
    const b = JSON.stringify(h.all(theirs ?? hub));
    if (a !== b) out.push(`${name}\n hub   ${a}\n model ${b}`);
  }
  return out;
}
const dump = (db: Database.Database) => JSON.stringify(DELIVERY_TABLES.map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()]));

/** After every single event, not only at the end, where most payments are closed. (The key is 'settled via desk' between the close and the settle: not asked.) */
async function checkEachStep(hubs: readonly ModelHub[]): Promise<void> {
  const db = await empty();
  for (const [i, h] of hubs.entries()) {
    delivery.reset!(db);
    db.prepare('DELETE FROM payment_verifications').run();
    const events = toEvents(h);
    const step = new Model.Hub();
    for (const l of h.log) {
      const e = JSON.parse(l) as ModelEvent;
      step.fold(e);
      apply(db, events.filter((x) => x.event_id.startsWith(`${e.id}-`)), 'live');
      expect(differences(db, step, (name) => name !== 'keys'), `history ${i}, ${l}`).toEqual([]);
    }
  }
  db.close();
}

async function check(hubs: readonly ModelHub[]): Promise<Set<string>> {
  const db = await empty();
  const types = new Set<string>();
  for (const [i, h] of hubs.entries()) {
    delivery.reset!(db);
    db.prepare('DELETE FROM payment_verifications').run();
    const events = toEvents(h);
    for (const e of events) types.add(e.event_type);
    apply(db, events, 'live');
    expect(differences(db, h), `history ${i}`).toEqual([]);
    const live = dump(db);
    delivery.reset!(db);
    for (const e of events) if (delivery.eventTypes.includes(e.event_type)) delivery.apply(db, e, 'catchup'); // 05's table keeps its rows: only `delivery` is rebuilt
    expect(dump(db), `rebuild of history ${i}`).toBe(live);
  }
  db.close();
  return types;
}

describe('[12r R15] the folds of the door money against the model', () => {
  it('the fixed cases: same tables, and the rebuild from the events = live', async () => {
    const hubs = hubsOf(() => expect(Model.cases()).toEqual([]));
    expect(hubs.length).toBeGreaterThan(15);
    await checkEachStep(hubs);
    const types = await check(hubs);
    expect([...types].filter((t) => /^(Door|Payment)/.test(t)).sort()).toEqual(['DoorPaymentChargeLifted', 'DoorPaymentChargedToRider', 'DoorPaymentRecorded', 'DoorPaymentReturned', 'PaymentRemoved', 'PaymentVerified']);
  });

  it('400 random evenings: same tables, and the rebuild from the events = live', async () => {
    const hubs = hubsOf(() => {
      for (let seed = 1; seed <= 400; seed += 1) Model.evening(seed);
    });
    await checkEachStep(hubs.slice(0, 80));
    const types = await check(hubs);
    expect(types.has('DoorPaymentReturned')).toBe(true);
  }, 120_000);

  it('[§3.7a row 4, RC-9] a key cancelled with a live row owes it to the customer, in each of the three places; the heal repairs an old one; a corrected Came back makes its own trip live again', async () => {
    const db = await empty();
    let seq = 0;
    const fold = (event_type: string, payload: Record<string, unknown>) => apply(db, [{ event_type, payload, event_id: `X${(seq += 1)}`, recorded_at: seq, seq, stream_type: 'delivery', stream_id: 'x', schema_version: 1, actor_id: 'S1', device_id: 'D' } as unknown as PosEvent], 'live');
    const key = (o: string) => {
      fold('OrderPlaced', { order_id: o, table_key: `delivery:${o}` });
      fold('DeliveryDetailsSet', { order_id: o, customer_id: 'C1', address_id: null, area_id: 'A1', area_name: 'X', pay_plan: 'cod', charge_line_id: 'CHG', charge_minor: 0, promised_at: 1, business_date: D });
      fold('DoorPaymentRecorded', { door_payment_id: `P${o}`, order_id: o, trip_id: 'T1', rider_staff_id: 'R1', mode_id: 'jc', shown_minor: 158_000, state: 'live', source: 'rider', has_reference: false, recorded_at: 1 });
    };
    const row = (o: string) => db.prepare('SELECT state, reason, owed_to FROM delivery_door_payments WHERE root_order_id = ?').get(o);
    const owed = { state: 'unmatched', reason: 'cancelled', owed_to: 'customer' };
    key('O1');
    fold('OrderCancelled', { order_id: 'O1' });
    expect(row('O1')).toEqual(owed);
    key('O2');
    fold('BillOpened', { bill_id: 'B2', bill_key: 'delivery:O2' });
    fold('OrdersBilled', { order_ids: ['O2'], bill_id: 'B2' });
    fold('InvoiceIssued', { invoice_id: 'I2', bill_id: 'B2', total_minor: 100, lines: [{ order_item_id: 'L', units: 1 }] });
    fold('ItemsReturned', { invoice_id: 'I2', credit_minor: 100, lines: [{ order_item_id: 'L', units: 1 }] });
    expect(row('O2')).toEqual(owed);
    key('O3');
    db.prepare("UPDATE delivery_keys SET state = 'cancelled' WHERE root_order_id = 'O3'").run();
    healFoodCounts(db);
    expect(row('O3')).toEqual(owed);
    // RC-9: a wrong Came back corrected: its own trip's payment is live again, an earlier trip's is not
    key('O4');
    fold('TripDispatched', { trip_id: 'T1', rider_staff_id: 'R1', order_ids: ['O4'], float_minor: 0 });
    fold('DeliveryCameBack', { order_id: 'O4', trip_id: 'T1', came_back_id: 'K1', reason: 'refused', has_note: false, came_back_at: 2, by: 'rider' });
    expect(row('O4')).toEqual({ state: 'unmatched', reason: 'came_back', owed_to: 'customer' });
    fold('TripDispatched', { trip_id: 'T2', rider_staff_id: 'R1', order_ids: ['O4'], float_minor: 0 });
    fold('DoorPaymentRecorded', { door_payment_id: 'P4b', order_id: 'O4', trip_id: 'T2', rider_staff_id: 'R1', mode_id: 'jc', shown_minor: 158_000, state: 'live', source: 'rider', has_reference: false, recorded_at: 1 });
    fold('DeliveryCameBack', { order_id: 'O4', trip_id: 'T2', came_back_id: 'K2', reason: 'refused', has_note: false, came_back_at: 3, by: 'rider' });
    fold('DeliveryDelivered', { order_id: 'O4', trip_id: 'T2', delivered_at: 3, by: 'desk', after_came_back: true });
    expect(db.prepare("SELECT trip_id, state, reason FROM delivery_door_payments WHERE root_order_id = 'O4' ORDER BY 1").all()).toEqual([
      { trip_id: 'T1', state: 'unmatched', reason: 'came_back' },
      { trip_id: 'T2', state: 'live', reason: null },
    ]);
    db.close();
  });
});
