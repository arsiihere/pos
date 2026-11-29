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
import type { TestHub } from '../helpers/test-hub';
import { fakeAdapter } from './fiscal/fake-adapter';
import { appendOrder, drawerDevice, FX, openSeating, pendingWeight, post, raiseVoid, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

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
    expect(await handlerStatements(cashier, 'open-bills', {})).toBe(3);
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
    // this lane's fixtures carry no DB-2 mode rate yet, so every row also reads mode_tax_not_set (see deskReadiness)
    expect(reasons(w.order_id)).toEqual([...(await viewReasons(w.order_id)), 'mode_tax_not_set']);
    expect(reasons(w.order_id)).toContain('weight_pending');
    expect(reasons(t.order_id)).toEqual([...(await viewReasons(t.order_id)), 'mode_tax_not_set']);
    expect(reasons(t.order_id)).toContain('void_pending');
    expect(reasons(plain)).toEqual(['mode_tax_not_set']);
    expect(await handlerStatements(cashier, 'open-bills', {})).toBe(3);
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
    const noRate = { ...billing, settings: { ...billing.settings, payment_modes: base.settings.payment_modes } };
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
    expect(await handlerStatements(cashier, 'open-bills', { q: '9876' })).toBe(3);
  });
});
