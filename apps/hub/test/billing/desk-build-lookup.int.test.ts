// 05 v1.0.41 (owner 2026-11-29 DESK-BUILD) lane B, the cash desk's lookups: DB-13 (#65ae, #65af) the bill-request queue
// on open-bills (asked_at, block_reasons pre-check, oldest asked first, same 3 statements); DB-11 (#65w – #65y)
// `OpenBillRow.phone_last4`, the desk search `q` and `GET /queries/bills-today`; DB-14 (#65ag) `GET /queries/bill-by-code`.
// Real events through the hub's writer, the real folds, the queries over HTTP as the desk calls them.
import { billCodeOf } from '@pos/domain';
import { CheckBillPrinted, draftOf, type EventDraft } from '@pos/events';
import { aCheckBillPrinted } from '@pos/events/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { BillRef, ensureBill } from '../../src/billing/commands/ensure-bill';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { BillView } from '../../src/billing/queries/bill';
import { deskReadiness, type OpenBillRow } from '../../src/billing/queries/open-bills';
import { defineCommand } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import { seedDirectory, type TestHub } from '../helpers/test-hub';
import { fakeAdapter } from './fiscal/fake-adapter';
import { appendOrder, billingDirectory, drawerDevice, FX, openSeating, pendingWeight, post, raiseVoid, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;

const TestEnsureBill = defineCommand({
  commandType: 'TestEnsureBill',
  payloadSchema: z.object({ bill_ref: BillRef }).strict(),
  sessionKind: 'device',
  permission: 'take-payment',
  handle(ctx, p) {
    const { head, events } = ensureBill(ctx, p.bill_ref);
    return { events, result: { bill_id: head.bill_id } };
  },
});

async function start(): Promise<void> {
  registerFiscalAdapter(noneAdapter);
  hub = await startBilling({ stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  commandRegistry(hub.app).register(TestEnsureBill);
  cashier = signIn(hub, STAFF.cashier);
}

afterEach(async () => {
  resetFiscalAdapters();
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

interface Got<T> {
  status: number;
  data: T;
  body: string;
  error: { code: string; details: Record<string, unknown> } | undefined;
  statements: number;
}

async function get<T>(who: Who, resource: string, qs: Record<string, string> = {}): Promise<Got<T>> {
  const counter = statementCounter(hub.deps.readDb);
  const res = await hub.app.inject({ method: 'GET', url: `/queries/${resource}?${new URLSearchParams(qs).toString()}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  const body = res.json() as { data?: T; error?: { code: string; details: Record<string, unknown> } };
  return { status: res.statusCode, data: (body.data ?? {}) as T, body: res.body, error: body.error === undefined ? undefined : { code: body.error.code, details: body.error.details }, statements: counter.count };
}

/** The handler's own statements: the request minus a probe that fails at Zod (auth / session only). */
async function handlerStatements(who: Who, resource: string, qs: Record<string, string>): Promise<number> {
  const probe = await get(who, resource, { __zod_fail: '1' });
  const real = await get(who, resource, qs);
  expect(real.status, real.body).toBe(200);
  return real.statements - probe.statements;
}

const openBills = async (qs: Record<string, string> = {}): Promise<OpenBillRow[]> => {
  const r = await get<{ bills: OpenBillRow[] }>(cashier, 'open-bills', qs);
  expect(r.status, r.body).toBe(200);
  return r.data.bills;
};

/** One writer transaction of events (clock +1 s). */
function append(drafts: Array<Omit<EventDraft, 'occurred_at' | 'actor_id' | 'device_id' | 'schema_version'> & { schema_version?: number }>): void {
  hub.clock.advance(1_000);
  const now = hub.clock.branchNow();
  hub.deps.writer.run((tx) => tx.append(drafts.map((d) => ({ schema_version: 1, ...d, occurred_at: now, actor_id: STAFF.cashier, device_id: 'D_FIXTURE' }))));
}

const requestBill = (table_id: string, seating_id: string) =>
  append([{ stream_type: 'table', stream_id: table_id, event_type: 'BillRequested', payload: { seating_id, table_id, by_staff_id: STAFF.orderTaker } }]);

const setContact = (order_id: string, customer_name: string | null, phone: string | null) =>
  append([{ stream_type: 'order', stream_id: order_id, event_type: 'OrderContactSet', payload: { order_id, customer_name, phone } }]);

async function ensure(ref: Record<string, string>): Promise<string> {
  const r = await post(hub, cashier, 'test-ensure-bill', 'TestEnsureBill', { bill_ref: ref });
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r.result!.bill_id as string;
}

function printCheck(bill_id: string): number {
  hub.clock.advance(1_000);
  const now = hub.clock.branchNow();
  const payload = CheckBillPrinted.payload.parse({ ...(aCheckBillPrinted().payload as object), bill_id });
  hub.deps.writer.run((tx) => tx.append([draftOf(CheckBillPrinted, { stream_type: 'bill', stream_id: bill_id, payload, occurred_at: now, actor_id: STAFF.cashier, device_id: 'D_FIXTURE' })]));
  return now;
}

const dineIn = (table_id: string, seating_id: string, line: string) => {
  openSeating(hub, { table_id, seating_id, holder_staff_id: STAFF.orderTaker });
  return appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.naan }] }).order_id;
};
const takeaway = (line: string) => appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.cashier, lines: [{ order_item_id: line, item_id: VX.drink, quantity: 1 }] }).order_id;

// ================================================================================================= DB-13

describe('[05 v1.0.41 DB-13, #65ae] the bill-request queue: asked_at, oldest asked first, then oldest open', () => {
  it('[05 #65ae] a tablet request, a check bill and a ready key are asked; asked rows first by oldest asked, then the rest by opened_at; 3 statements', async () => {
    await start();
    const tNever = takeaway('NV'); // open first, never asked
    dineIn(VX.tables.T5, 'SEAT_LATE', 'DL');
    dineIn(VX.tables.T6, 'SEAT_EARLY', 'DE');
    const tCheck = takeaway('CK');
    const tReady = takeaway('RD');
    const tNever2 = takeaway('NV2');

    requestBill(VX.tables.T6, 'SEAT_EARLY');
    const earlyAt = hub.clock.branchNow();
    const readyAt = hub.clock.branchNow() + 500;
    append([{ stream_type: 'order', stream_id: tReady, event_type: 'PassBagReadyChanged', payload: { order_id: tReady, ready: { bag_ready_since: readyAt, bag_ready_window_ms: 60_000, alert_id: 'A_BAG', point_id: 'P1' } } }]);
    const checkAt = printCheck(await ensure({ order_id: tCheck }));
    requestBill(VX.tables.T5, 'SEAT_LATE');
    const lateAt = hub.clock.branchNow();

    const rows = await openBills();
    const key = (r: OpenBillRow) => r.seating_id ?? r.order_id;
    expect(rows.map((r) => [key(r), r.asked_at])).toEqual([
      ['SEAT_EARLY', earlyAt],
      [tReady, readyAt],
      [tCheck, checkAt],
      ['SEAT_LATE', lateAt],
      [tNever, null],
      [tNever2, null],
    ]);
    expect(await handlerStatements(cashier, 'open-bills', {})).toBe(5); // ⚠️ 05 v1.0.70 QA12-3: + the give-backs; ⚠️ 05 v1.0.76 QA17-8: + the day DR
  });

  it('[05 #65ae, 02a BR-1] a dine-in bill row keeps the seating request as asked-at even after a later check bill', async () => {
    await start();
    dineIn(VX.tables.T5, 'SEAT_A', 'A1');
    requestBill(VX.tables.T5, 'SEAT_A');
    const askedAt = hub.clock.branchNow();
    printCheck(await ensure({ seating_id: 'SEAT_A' }));
    const [row] = await openBills();
    expect(row).toMatchObject({ seating_id: 'SEAT_A', asked_at: askedAt });
    expect(row!.bill_id).not.toBeNull();
  });
});

describe('[05 v1.0.41 DB-13, #65af] the pre-check: block_reasons from the bill view\'s own rule function', () => {
  it('[05 #65af] pending weight → weight_pending, pending void → void_pending, as the bill view\'s blocks; none on a plain bill', async () => {
    await start();
    const w = pendingWeight(hub, { prefix: 'PW' });
    const t = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.cashier, lines: [{ order_item_id: 'PV_N', item_id: FX.naan, quantity: 2 }] });
    raiseVoid(hub, { requester: cashier, order_id: t.order_id, order_item_id: 'PV_N', units: 1 });
    const plain = takeaway('PL');
    const rows = await openBills();
    const reasons = (order_id: string) => rows.find((r) => r.order_id === order_id)!.block_reasons;
    const viewReasons = async (order_id: string) => {
      const v = await get<BillView>(cashier, 'bill', { order_id });
      return v.data.blocks.map((b) => b.reason).filter((r) => r === 'void_pending' || r === 'weight_pending' || r === 'tax_unresolved');
    };
    // ⚠️ at merge: the shared fixture gives every mode its DB-2 rate (DB-24), so no row reads mode_tax_not_set
    expect(reasons(w.order_id)).toEqual(await viewReasons(w.order_id));
    expect(reasons(w.order_id)).toContain('weight_pending');
    expect(reasons(t.order_id)).toEqual(await viewReasons(t.order_id));
    expect(reasons(t.order_id)).toContain('void_pending');
    expect(reasons(plain)).toEqual([]);
    expect(await handlerStatements(cashier, 'open-bills', {})).toBe(5); // ⚠️ 05 v1.0.70 QA12-3: + the give-backs; ⚠️ 05 v1.0.76 QA17-8: + the day DR
  });

  it('[05 #65af] deskReadiness: mode_tax_not_set until an active cash mode has a rate; fiscal_not_ready while the pos_id lacks a credential', async () => {
    await start();
    registerFiscalAdapter(fakeAdapter({ key: 'FAKE', credentialNames: ['token'] }));
    const base = hubBilling(branchConfig()!);
    const billing = {
      ...base,
      jurisdiction: { ...base.jurisdiction, adapter_key: 'FAKE' },
      settings: {
        ...base.settings,
        payment_modes: base.settings.payment_modes.map((m) => (m.payment_class === 'cash' ? { ...m, tax_rate_bp: 1_600 } : m)),
        fiscal: { ...base.settings.fiscal, switched_at: null, default_pos_id: 'POS1', device_pos_ids: [{ device_id: 'D_DESK', pos_id: 'POS2' }], fiscalize_by_order_type: { dine_in: true, takeaway: true, parking: false, delivery: false } },
      },
    };
    const at = (order_type: 'dine_in' | 'takeaway' | 'parking', device_id: string | null, credentials: Array<{ pos_id: string; name: string }>) => deskReadiness(billing, { order_type, device_id, now: hub.clock.branchNow(), credentials });
    expect(at('takeaway', null, [])).toEqual(['fiscal_not_ready']);
    expect(at('takeaway', null, [{ pos_id: 'POS1', name: 'token' }])).toEqual([]);
    expect(at('takeaway', 'D_DESK', [{ pos_id: 'POS1', name: 'token' }])).toEqual(['fiscal_not_ready']);
    expect(at('parking', null, [])).toEqual([]); // not fiscalized
    // ⚠️ at merge: the shared fixture rates every mode (DB-24); take the cash mode's rate away for the no-rate case
    const noRate = { ...billing, settings: { ...billing.settings, payment_modes: base.settings.payment_modes.map((m) => { const rest = { ...m }; delete rest.tax_rate_bp; return rest; }) } };
    expect(deskReadiness(noRate, { order_type: 'parking', device_id: null, now: 0, credentials: [] })).toEqual(['mode_tax_not_set']);
  });
});

// ================================================================================================= DB-11 on open-bills

describe('[05 v1.0.41 DB-11, #65w] open-bills: phone_last4 and the desk search q', () => {
  it('[05 #65w] a takeaway key shows only its phone\'s last 4; q finds it by last 4, 03xx… and +92…, never a longer other number; the full phone is never sent', async () => {
    await start();
    const t = takeaway('PH');
    setContact(t, 'Bilal Khan', '03214449876');
    const other = takeaway('OT');
    dineIn(VX.tables.T5, 'SEAT_P', 'SP');
    const rows = await openBills();
    expect(rows.find((r) => r.order_id === t)!.phone_last4).toBe('9876');
    expect(rows.find((r) => r.order_id === other)!.phone_last4).toBeNull();
    expect(rows.find((r) => r.seating_id === 'SEAT_P')!.phone_last4).toBeNull();
    for (const q of ['9876', '4449876', '03214449876', '+92 321 4449876', 'bil', 'khan']) {
      const hit = await get<{ bills: OpenBillRow[] }>(cashier, 'open-bills', { q });
      expect(hit.data.bills.map((r) => r.order_id), q).toEqual([t]);
      expect(hit.body).not.toContain('4449876');
    }
    expect((await openBills({ q: '03004449876' })).map((r) => r.order_id)).toEqual([]);
    expect((await openBills({ q: 'zzz' }))).toEqual([]);
    expect(await handlerStatements(cashier, 'open-bills', { q: '9876' })).toBe(5); // ⚠️ 05 v1.0.70 QA12-3; ⚠️ 05 v1.0.76 QA17-8: + the day DR
  });
});

// ================================================================================================= DB-11 bills-today

interface TodayRow {
  bill_id: string | null;
  seating_id: string | null;
  order_id: string | null;
  state: 'paid' | 'open';
  identifier: string;
  order_type: string;
  table_name: string | null;
  token: number | null;
  plate: string | null;
  customer_first_name: string | null;
  phone_last4: string | null;
  opened_at: number;
  closed_at: number | null;
  total_minor: number;
  paid_minor: number;
  methods: Array<{ mode_id: string; name: string; amount_minor: number }>;
  invoices: Array<{ invoice_id: string; invoice_ref: string; fiscal_number: string | null; split_no: number }>;
  taken_by_name: string | null;
  reopen_count: number;
  reprint_count: number;
  returned_minor: number;
}

describe('[05 v1.0.41 DB-11, #65x – #65y] GET /queries/bills-today', () => {
  let kiosk: Who;
  const ok = (r: Reply): Reply => {
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    return r;
  };
  async function startDesk(): Promise<void> {
    await start();
    kiosk = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter kiosk'));
    ok(await post(hub, kiosk, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  }
  async function payAndClose(ref: { order_id: string } | { seating_id: string }): Promise<{ bill_id: string; total: number }> {
    const v = await get<BillView>(kiosk, 'bill', ref as Record<string, string>);
    const due = v.data.splits[0]!.totals.cash.total_minor;
    hub.clock.advance(1_000);
    ok(await post(hub, kiosk, 'add-payment', 'AddPayment', { bill_ref: ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due }));
    ok(await post(hub, kiosk, 'close-split', 'CloseSplit', { bill_ref: ref, split_no: 1, expected_total_minor: due }));
    const bill_id = 'order_id' in ref
      ? (hub.deps.db.prepare('SELECT bill_id FROM bill_orders WHERE order_id = ?').pluck().get(ref.order_id) as string)
      : (hub.deps.db.prepare("SELECT bill_id FROM bills WHERE seating_id = ? AND state = 'closed'").pluck().get(ref.seating_id) as string);
    return { bill_id, total: due };
  }
  const today = async (qs: Record<string, string> = {}, who: Who = cashier): Promise<{ bills: TodayRow[]; next: string | null; body: string }> => {
    const res = await hub.app.inject({ method: 'GET', url: `/queries/bills-today?${new URLSearchParams(qs).toString()}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as { data: { bills: TodayRow[] }; meta: { next_cursor: string | null } };
    return { bills: body.data.bills, next: body.meta.next_cursor, body: res.body };
  };

  it('[05 #65x] the day\'s closed bills and the open bills of openBills, newest first; the row fields; state filter; 4 statements at 1 and at 30 bills', async () => {
    await startDesk();
    const paidT = takeaway('P1');
    setContact(paidT, 'Sara Ahmed', '+92 300 1112233');
    const paid = await payAndClose({ order_id: paidT });
    dineIn(VX.tables.T5, 'SEAT_D', 'SD');
    const paidD = await payAndClose({ seating_id: 'SEAT_D' });
    const openT = takeaway('O1');
    const r = await today();
    expect(r.bills.map((b) => [b.state, b.bill_id ?? b.order_id])).toEqual([
      ['open', openT],
      ['paid', paidD.bill_id],
      ['paid', paid.bill_id],
    ]);
    const tk = r.bills.find((b) => b.bill_id === paid.bill_id)!;
    const tokenOf = hub.deps.db.prepare('SELECT token FROM orders WHERE order_id = ?').pluck().get(paidT) as number;
    const inv = hub.deps.db.prepare("SELECT invoice_id, invoice_ref, fiscal_number, split_no FROM invoices WHERE bill_id = ? AND series = 'sale'").all(paid.bill_id);
    expect(tk).toMatchObject({
      order_id: paidT,
      seating_id: null,
      identifier: `#${tokenOf}`,
      order_type: 'takeaway',
      table_name: null,
      token: tokenOf,
      plate: null,
      customer_first_name: 'Sara',
      phone_last4: '2233',
      total_minor: paid.total,
      paid_minor: paid.total,
      methods: [{ mode_id: 'cash', name: expect.any(String) as string, amount_minor: paid.total }],
      invoices: inv,
      taken_by_name: expect.any(String) as string,
      reopen_count: 0,
      reprint_count: 0,
      returned_minor: 0,
    });
    expect(tk.closed_at).not.toBeNull();
    expect(r.body).not.toContain('1112233');
    expect(r.bills.find((b) => b.bill_id === paidD.bill_id)).toMatchObject({ seating_id: 'SEAT_D', table_name: 'T5', order_type: 'dine_in', phone_last4: null });
    expect(r.bills.find((b) => b.order_id === openT)).toMatchObject({ bill_id: null, closed_at: null, paid_minor: 0, methods: [], invoices: [] });

    expect((await today({ state: 'paid' })).bills.map((b) => b.state)).toEqual(['paid', 'paid']);
    expect((await today({ state: 'open' })).bills.map((b) => b.order_id)).toEqual([openT]);

    const at1 = await handlerStatements(cashier, 'bills-today', {});
    for (let i = 0; i < 27; i += 1) {
      const t = takeaway(`M${i}`);
      if (i % 3 === 0) await payAndClose({ order_id: t });
    }
    const at30 = await handlerStatements(cashier, 'bills-today', {});
    expect(at1).toBeLessThanOrEqual(6);
    expect([at1, at30]).toEqual([4, 4]);
    expect(await handlerStatements(cashier, 'bills-today', { state: 'paid' })).toBe(1);
  });

  it('[05 #65x] F §6.3 paging: limit and next_cursor walk every row once; limit 51 → 400 VALIDATION_FAILED', async () => {
    await startDesk();
    for (let i = 0; i < 4; i += 1) await payAndClose({ order_id: takeaway(`PG${i}`) });
    for (let i = 0; i < 3; i += 1) takeaway(`OG${i}`);
    const all = (await today()).bills.map((b) => b.bill_id ?? b.order_id);
    expect(all).toHaveLength(7);
    const seen: Array<string | null> = [];
    let cursor: string | null = null;
    do {
      const page: { bills: TodayRow[]; next: string | null } = await today({ limit: '3', ...(cursor === null ? {} : { cursor }) });
      expect(page.bills.length).toBeLessThanOrEqual(3);
      seen.push(...page.bills.map((b) => b.bill_id ?? b.order_id));
      cursor = page.next;
    } while (cursor !== null);
    expect(seen).toEqual(all);
    const res = await get(cashier, 'bills-today', { limit: '51' });
    expect(res.status).toBe(400);
    expect(res.error?.code).toBe('VALIDATION_FAILED');
  });

  it('[05 #65y] q: invoice ref, token, table, plate, customer name prefix, phone (last 4 / 03xx / +92), amount; nothing else', async () => {
    await startDesk();
    const t = takeaway('Q1');
    setContact(t, 'Bilal Khan', '03214449876');
    const paid = await payAndClose({ order_id: t });
    dineIn(VX.tables.T6, 'SEAT_Q', 'SQ');
    const parking = appendOrder(hub, { order_type: 'parking', car_number: 'LEB 4321', placed_by: STAFF.cashier, lines: [{ order_item_id: 'PK', item_id: FX.naan }] }).order_id;
    const ref = hub.deps.db.prepare("SELECT invoice_ref FROM invoices WHERE bill_id = ?").pluck().get(paid.bill_id) as string;
    const token = hub.deps.db.prepare('SELECT token FROM orders WHERE order_id = ?').pluck().get(t) as number;
    const ids = async (q: string) => (await today({ q })).bills.map((b) => b.bill_id ?? b.seating_id ?? b.order_id);
    expect(await ids(ref.toLowerCase())).toEqual([paid.bill_id]);
    expect(await ids(ref.slice(-3))).toContain(paid.bill_id);
    expect(await ids(`#${token}`)).toEqual([paid.bill_id]);
    expect(await ids('T6')).toEqual(['SEAT_Q']);
    expect(await ids('leb43')).toEqual([parking]);
    expect(await ids('bil')).toEqual([paid.bill_id]);
    expect(await ids('KHA')).toEqual([paid.bill_id]);
    for (const q of ['9876', '03214449876', '+923214449876']) expect(await ids(q), q).toEqual([paid.bill_id]);
    expect(await ids('03004449876')).toEqual([]);
    const exp = hubBilling(branchConfig()!).jurisdiction.currency_exponent;
    const rupees = paid.total / 10 ** exp;
    expect(Number.isInteger(rupees)).toBe(true);
    expect(await ids(`Rs ${rupees.toLocaleString('en-US')}`)).toContain(paid.bill_id);
    expect(await ids(String(rupees + 1))).not.toContain(paid.bill_id);
    expect(await ids('nobody')).toEqual([]);
    expect(await ids(billCodeOf({ seating_id: 'SEAT_Q' }))).toEqual(['SEAT_Q']);
  });

  it('[05 #65y] scope (C8): an own_tables taker sees only his own tables (open and paid); no take-payment → 403', async () => {
    await startDesk();
    dineIn(VX.tables.T5, 'SEAT_W', 'W1'); // held by the order taker
    const mine = await payAndClose({ seating_id: 'SEAT_W' });
    dineIn(VX.tables.T7, 'SEAT_W2', 'W2');
    openSeating(hub, { table_id: VX.tables.T6, seating_id: 'SEAT_M', holder_staff_id: STAFF.manager });
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_M', placed_by: STAFF.manager, lines: [{ order_item_id: 'M1', item_id: FX.naan }] });
    await payAndClose({ seating_id: 'SEAT_M' });
    /** R_WAIT's take-payment at `scope`, or dropped (`null`). */
    const reseed = async (version: number, scope: 'own_tables' | null) => {
      const dir = await billingDirectory({ directory_version: version });
      await seedDirectory(hub, {
        ...dir,
        roles: dir.roles.map((r) =>
          r.role_id !== 'R_WAIT'
            ? r
            : { ...r, permissions: r.permissions.flatMap((g) => (g.permission !== 'take-payment' ? [g] : scope === null ? [] : [{ ...g, scope }])) },
        ),
      });
    };
    await reseed(50, 'own_tables');
    const waiter = signIn(hub, STAFF.orderTaker);
    expect((await today({}, waiter)).bills.map((b) => b.seating_id)).toEqual(['SEAT_W2', 'SEAT_W']);
    expect((await today({}, waiter)).bills.find((b) => b.seating_id === 'SEAT_W')!.bill_id).toBe(mine.bill_id);
    await reseed(51, null);
    const denied = await get(signIn(hub, STAFF.orderTaker), 'bills-today', {});
    expect(denied.status).toBe(403);
    expect(denied.error?.code).toBe('PERMISSION_DENIED');
  });
});

// ================================================================================================= DB-14 bill-by-code

describe('[05 v1.0.41 DB-14, #65ag] GET /queries/bill-by-code', () => {
  const byCode = (code: string) => get<{ bill_ref: Record<string, string>; bill_id: string | null; state: string; identifier: string }>(cashier, 'bill-by-code', { code });

  it('[05 #65ag] a seating code and a key root code resolve, prefix optional, any case, trimmed; 1 statement', async () => {
    await start();
    dineIn(VX.tables.T5, 'SEAT_CODE_01JBF3Q9', 'C1');
    const t = takeaway('K1');
    const s = await byCode(billCodeOf({ seating_id: 'SEAT_CODE_01JBF3Q9' }));
    expect(s.status, s.body).toBe(200);
    expect(s.data).toEqual({ bill_ref: { seating_id: 'SEAT_CODE_01JBF3Q9' }, bill_id: null, state: 'projected', identifier: 'T5' }); // ⚠️ 05 v1.0.48 QB-14: + check_bill // ⚠️ 05 v1.0.50 S9: no check_bill on the scan read
    const code = billCodeOf({ order_id: t });
    const token = hub.deps.db.prepare('SELECT token FROM orders WHERE order_id = ?').pluck().get(t) as number;
    for (const c of [code, ` ${code.toLowerCase()}\n`, code.slice('POSB:'.length)]) {
      const k = await byCode(c);
      expect(k.status, c).toBe(200);
      expect(k.data).toEqual({ bill_ref: { order_id: t }, bill_id: null, state: 'projected', identifier: `#${token}` }); // ⚠️ 05 v1.0.48 QB-14 // ⚠️ 05 v1.0.50 S9: no check_bill on the scan read
    }
    const bill_id = await ensure({ order_id: t });
    expect((await byCode(code)).data).toMatchObject({ bill_id, state: 'open' });
    expect(await handlerStatements(cashier, 'bill-by-code', { code })).toBe(1);
  });

  it('[05 #65ag] unknown, malformed and a key addition\'s own id → 404 BILL_CODE_NOT_FOUND { code }', async () => {
    await start();
    const t = takeaway('K2');
    const addition = appendOrder(hub, { order_type: 'takeaway', adds_to_order_id: t, placed_by: STAFF.cashier, lines: [{ order_item_id: 'K2B', item_id: VX.drink, quantity: 1 }] }).order_id;
    for (const code of ['POSB:SZZZZZZZZ', 'POSB:X1234', 'hello', '', billCodeOf({ order_id: addition })]) {
      const r = await byCode(code);
      expect(r.status, code).toBe(404);
      expect(r.error).toEqual({ code: 'BILL_CODE_NOT_FOUND', details: { code: code.trim() } });
    }
  });
});
