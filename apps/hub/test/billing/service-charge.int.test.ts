// 05 §6.8, B8. ⚠️ 05 v1.0.50 S7 (owner 2026-11-30, final) supersedes DB-6 (#65o – #65q: the one-tap SetServiceCharge,
// ServiceChargeSet, service_charge_default, the aliases), R-Q2 / QA-5 (F15: the after-print special case) and R2-20: ONE
// branch setting `service_charge_on` + one rate — on → every bill opens with it, off → none, no per-order-type rule;
// the cashier never adds or removes it (SetServiceCharge / ApplyServiceCharge are gone); removing it from ONE bill is a
// manager request like a discount (RemoveServiceCharge under remove-service-charge); the setting changes only bills
// opened after it. The tests of the old rule are rewritten to the new one; §3.3 / §5 `sc_removed` stickiness, R-61
// (rate 0 = no charge) and the H-4 note rule are kept against the new command.
// Real events through the hub's writer, the real `billing` fold, the commands over HTTP as the client posts them.
// Totals are read back from `GET /queries/bill`. Commands not under test are stood in for by their folded events.
import {
  BillClosedEmpty,
  BillReopened,
  draftOf,
  SeatingSplit,
  TablesMerged,
  SnapshotBillingSchema,
  type BranchConfig,
  type EventDef,
  type PosEvent,
  type SnapshotBilling,
} from '@pos/events';
import { aBillReopened } from '@pos/events/testing';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { alerts } from '../../src/alerts/raise';
import { RemoveServiceCharge } from '../../src/billing/commands/service-charge';
import { hubBilling } from '../../src/billing/defaults';
import { billingProjection } from '../../src/billing/projections/billing';
import type { BillView } from '../../src/billing/queries/bill';
import { createProjectionRegistry } from '../../src/projections/registry';
import { defineCommand } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, dineInTwoRounds, FX, parkingOrder, post, signIn, STAFF, startBilling, takeawayOrder, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;
let manager: Who;
let waiter: Who;
let counter: ReturnType<typeof statementCounter>;
let lastStatements = -1;

// ------------------------------------------------------------------------------------------------ set-up

/** The setting: `on` + one `rate`; `old` = an old document (per-order-type rates + service_charge_default, R29). */
type Sc = { on: boolean; rate: number; old?: { takeaway: number }; scope?: 'every_bill' | 'dine_in' };

/** The built-in PK document with the branch's service charge setting. */
function billingDoc(sc: Sc): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  // ⚠️ 05 v1.0.67 SM-1: an old document has no scope (reads 'every_bill'); these cases set "Every bill" explicitly
  const { service_charge_on: _on, service_charge_scope: _scope, ...rest } = pk.settings;
  void _on;
  void _scope;
  const setting =
    sc.old === undefined
      ? { service_charge_on: sc.on, service_charge_bp: sc.rate, service_charge_scope: sc.scope ?? 'every_bill' }
      : { service_charge_bp: { dine_in: sc.rate, takeaway: sc.old.takeaway, parking: sc.old.takeaway, delivery: 0 }, ...(sc.on ? { service_charge_default: 'on_dine_in' } : {}) };
  return SnapshotBillingSchema.parse({ ...rest, ...setting, jurisdiction: pk.jurisdiction, tax_profiles: [] });
}

function menuWith(sc: Sc): BranchConfig {
  return { ...voidsMenu(), billing: billingDoc(sc) };
}

/** Swaps the branch config in place (same business day): a settings change after the bill opened. */
function setSetting(sc: Sc): void {
  const config = menuWith(sc);
  swapBranchConfig({ config, snapshotHash: 'e'.repeat(64), configVersion: config.config_version, snapshotSchemaVersion: 4, appliedAt: hub.clock.branchNow() });
}

/** The real handler under a test-only name, so its own statements are counted (02a SG-3 / 02b comp pattern). */
function counted(commandType: string): typeof RemoveServiceCharge {
  const base = RemoveServiceCharge;
  return defineCommand({
    ...base,
    commandType,
    handle(...args: Parameters<typeof base.handle>) {
      const before = counter.count;
      try {
        return base.handle(...args);
      } finally {
        lastStatements = counter.count - before;
      }
    },
  });
}

async function start(sc: Sc = { on: true, rate: 1_000 }): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menuWith(sc), stock: { [FX.stock]: 0, [VX.naanStock]: 0 } });
  commandRegistry(hub.app).register(counted('TestRemoveServiceChargeCounted'));
  cashier = signIn(hub, STAFF.cashier);
  manager = signIn(hub, STAFF.manager);
  waiter = signIn(hub, STAFF.orderTaker);
  counter = statementCounter(hub.deps.db);
  lastStatements = -1;
}

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

// ------------------------------------------------------------------------------------------------ helpers

const remove = (who: Who, payload: Record<string, unknown>, commandId?: string): Promise<Reply> =>
  post(hub, who, 'remove-service-charge', 'RemoveServiceCharge', payload, commandId);
const removeCounted = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'test-remove-service-charge-counted', 'TestRemoveServiceChargeCounted', payload);

async function view(qs: Record<string, string>, who: Who = cashier): Promise<BillView> {
  const res = await hub.app.inject({
    method: 'GET',
    url: `/queries/bill?${new URLSearchParams(qs).toString()}`,
    headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken },
  });
  expect(res.statusCode).toBe(200);
  return (res.json() as { data: BillView }).data;
}

/** Every stored event of `type`, payload parsed, in seq order. */
function eventsOf(type: string): PosEvent[] {
  return (hub.deps.db.prepare('SELECT * FROM events WHERE event_type = ? ORDER BY seq').all(type) as Array<Record<string, unknown>>).map(
    (row) => ({ ...row, payload: JSON.parse(row.payload as string) }) as unknown as PosEvent,
  );
}

const maxSeq = (): number => (hub.deps.db.prepare('SELECT MAX(seq) AS s FROM events').get() as { s: number }).s;

function billRow(bill_id: string): { sc_bp: number; sc_removed: number; state: string } {
  return hub.deps.db.prepare('SELECT sc_bp, sc_removed, state FROM bills WHERE bill_id = ?').get(bill_id) as { sc_bp: number; sc_removed: number; state: string };
}

/** In-test events on any stream (the real folds), clock +1 s; each payload parsed by its schema. */
function appendOn(stream_type: 'bill' | 'table', stream_id: string, def: EventDef<z.ZodType>, payload: unknown): void {
  hub.clock.advance(1_000);
  const draft = draftOf(def, { stream_type, stream_id, payload: def.payload.parse(payload), occurred_at: hub.clock.branchNow(), actor_id: STAFF.manager, device_id: 'D_FIXTURE' });
  hub.deps.writer.run((tx) => tx.append([draft]));
}

function appendBill(bill_id: string, def: EventDef<z.ZodType>, payload: unknown): void {
  appendOn('bill', bill_id, def, payload);
}

/** The `billing` projection replayed alone from seq 0 (reset first), as projection.int.test.ts does. */
function rebuildBilling(): void {
  hub.deps.db.prepare(`DELETE FROM projection_checkpoints WHERE projection = 'billing'`).run();
  const registry = createProjectionRegistry();
  registry.register(billingProjection());
  registry.catchUp(hub.deps.db, hub.deps.config.provisioned!.branch_id);
}

/** A dine-in seating at T4 with two rounds; its bill opened by a check bill print (any bill command opens it). */
async function openedBill(): Promise<{ seating_id: string; bill_id: string; order_ids: string[] }> {
  const { seating_id, rounds } = dineInTwoRounds(hub);
  const r = await post(hub, cashier, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id } });
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  const bill_id = (await view({ seating_id })).bill_id!;
  return { seating_id, bill_id, order_ids: rounds.map((x) => x.order_id) };
}

/** Opens the seating's bill with a check bill print (any bill command opens it); its bill_id. */
async function openOn(seating_id: string): Promise<string> {
  const r = await post(hub, cashier, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id } });
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return (await view({ seating_id })).bill_id!;
}

// literal PKR (exponent 2): Karahi 1,200.00 + two naans 30.00 each = 1,260.00; 10 % = 126.00; no tax; step Rs 1
const SUBTOTAL = 126_000;
const SC = 12_600;

// ------------------------------------------------------------------------------------------------ tests

describe('[05 v1.0.50 S7] one branch setting: ON → every bill at the branch rate; OFF → none; no per-order-type rule', () => {
  it('[05 v1.0.50 S7] ON: a dine-in and a takeaway bill both open with the charge at the one rate (rule ChargeApplied); OFF: neither, rate 0, no ChargeApplied; the projected view agrees', async () => {
    await start({ on: true, rate: 1_000 });
    const { seating_id } = dineInTwoRounds(hub);
    expect((await view({ seating_id })).service_charge).toEqual({ rate_bp: 1_000, removed: false });
    const bill_id = await openOn(seating_id);
    expect(billRow(bill_id)).toMatchObject({ sc_bp: 1_000, sc_removed: 0 });
    const t = takeawayOrder(hub, { token: 12 });
    expect((await view({ order_id: t.order_id })).service_charge).toEqual({ rate_bp: 1_000, removed: false });
    expect((await view({ seating_id })).totals_default.service_charge_minor).toBe(SC);
    await close();

    await start({ on: false, rate: 1_000 });
    const off = dineInTwoRounds(hub);
    expect((await view({ seating_id: off.seating_id })).service_charge).toEqual({ rate_bp: 0, removed: false });
    const t2 = takeawayOrder(hub, { token: 13 });
    expect((await view({ order_id: t2.order_id })).service_charge).toEqual({ rate_bp: 0, removed: false });
    await post(hub, cashier, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id: off.seating_id } });
    expect(eventsOf('ChargeApplied')).toEqual([]);
  });

  it('[05 v1.0.67 SM-1, owner 2026-12-06] "Dine-in only": a dine-in bill opens with the charge (rule ChargeApplied); a takeaway, a parking and a pay-later token bill never get it — projected and opened; absent scope = every bill (R29)', async () => {
    await start({ on: true, rate: 1_000, scope: 'dine_in' });
    const { seating_id } = dineInTwoRounds(hub);
    expect((await view({ seating_id })).service_charge).toEqual({ rate_bp: 1_000, removed: false });
    const bill_id = await openOn(seating_id);
    expect(billRow(bill_id)).toMatchObject({ sc_bp: 1_000, sc_removed: 0 });
    const t = takeawayOrder(hub, { token: 21 });
    const p = parkingOrder(hub);
    for (const order_id of [t.order_id, p.order_id]) {
      expect((await view({ order_id })).service_charge).toEqual({ rate_bp: 0, removed: false });
      const r = await post(hub, cashier, 'print-check-bill', 'PrintCheckBill', { bill_ref: { order_id } });
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      const v = await view({ order_id });
      expect(billRow(v.bill_id!)).toMatchObject({ sc_bp: 0, sc_removed: 0 });
      expect(v.totals_default.service_charge_minor).toBe(0);
    }
    expect(eventsOf('ChargeApplied').map((e) => (e.payload as { bill_id: string }).bill_id)).toEqual([bill_id]);
    await close();
    // the built-in default document (a new restaurant) is "Dine-in only"; an absent key reads "Every bill"
    expect(hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined }).settings.service_charge_scope).toBe('dine_in');
  });

  it('[05 v1.0.50 S7, R29] an old document (per-order-type rates + service_charge_default) reads as on = on_dine_in, rate = the dine-in rate — for every bill, the old takeaway rate ignored', async () => {
    await start({ on: true, rate: 1_000, old: { takeaway: 700 } });
    const { seating_id } = dineInTwoRounds(hub);
    expect((await view({ seating_id })).service_charge).toEqual({ rate_bp: 1_000, removed: false });
    const t = takeawayOrder(hub, { token: 14 });
    expect((await view({ order_id: t.order_id })).service_charge).toEqual({ rate_bp: 1_000, removed: false });
    await close();
    await start({ on: false, rate: 1_000, old: { takeaway: 700 } });
    const t2 = takeawayOrder(hub, { token: 15 });
    expect((await view({ order_id: t2.order_id })).service_charge).toEqual({ rate_bp: 0, removed: false });
  });

  it('[05 v1.0.50 S7, #19] changing the setting affects bills opened after it: an open bill keeps its rate (and its charge when the setting goes off); a new bill takes the setting now', async () => {
    await start({ on: true, rate: 1_000 });
    const { seating_id, bill_id } = await openedBill();
    setSetting({ on: true, rate: 2_000 });
    expect((await view({ seating_id })).service_charge).toEqual({ rate_bp: 1_000, removed: false });
    expect(billRow(bill_id).sc_bp).toBe(1_000);
    const t2 = dineInTwoRounds(hub, { prefix: 'T2', table_id: VX.tables.T5 });
    expect((await view({ seating_id: t2.seating_id })).service_charge).toEqual({ rate_bp: 2_000, removed: false });
    setSetting({ on: false, rate: 2_000 });
    expect((await view({ seating_id })).service_charge).toEqual({ rate_bp: 1_000, removed: false });
    const t3 = dineInTwoRounds(hub, { prefix: 'T3', table_id: VX.tables.T6 });
    expect((await view({ seating_id: t3.seating_id })).service_charge).toEqual({ rate_bp: 0, removed: false });
  });

  it('[05 v1.0.50 S7] the cashier can never add or remove it: SetServiceCharge and ApplyServiceCharge are gone (404, nothing written)', async () => {
    await start();
    const { bill_id } = await openedBill();
    const seq = maxSeq();
    for (const [url, type, payload] of [
      ['set-service-charge', 'SetServiceCharge', { bill_ref: { bill_id }, on: false }],
      ['apply-service-charge', 'ApplyServiceCharge', { bill_ref: { bill_id } }],
    ] as const) {
      const r = await post(hub, cashier, url, type, payload);
      expect(r.status, type).toBe(404);
    }
    expect(maxSeq()).toBe(seq);
    expect(billRow(bill_id)).toMatchObject({ sc_bp: 1_000, sc_removed: 0 });
  });
});

describe('[05 v1.0.50 S7, F15, R2-20] removing it from ONE bill is a manager request like a discount', () => {
  it('[05 v1.0.50 S7] the Cashier asks (reason + note): a remove_service_charge request to the manager, the total unchanged; the Manager approves on his own device → ChargeRemoved on that bill only; one trail row: who asked, who approved, the amount', async () => {
    await start();
    const { bill_id } = await openedBill();
    const other = dineInTwoRounds(hub, { prefix: 'T5', table_id: VX.tables.T5 });
    const r = await remove(cashier, { bill_ref: { bill_id }, reason_code: 'service_complaint', note: 'cold food' });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const open = alerts.listOpen(hub.deps.db, { kind: 'remove_service_charge' });
    expect(open).toHaveLength(1);
    const alert_id = open[0]!.alert_id;
    expect(r.result).toEqual({ bill_id, pending: { alert_id } });
    const v = open[0]!.values as { reason_code: string; note_id: string; has_note: boolean };
    expect(v).toMatchObject({ bill_id, reason_code: 'service_complaint', has_note: true });
    expect(hub.deps.db.prepare('SELECT text FROM bill_texts WHERE subject_id = ?').pluck().get(v.note_id)).toBe('cold food');
    expect(JSON.parse(hub.deps.db.prepare('SELECT details_json FROM alerts WHERE alert_id = ?').pluck().get(alert_id) as string)).toMatchObject({ amount: SC, reason: 'service_complaint' });
    expect((await view({ bill_id })).totals_default.total_minor).toBe(SUBTOTAL + SC);
    // a second ask while it waits: the same request
    expect((await remove(cashier, { bill_ref: { bill_id }, reason_code: 'service_complaint' })).result).toEqual({ bill_id, pending: { alert_id } });

    const a = await answer(hub, manager, alert_id, 'approve');
    expect(a.status, JSON.stringify(a.error)).toBe(200);
    expect(a.events.find((e) => e.event_type === 'ChargeRemoved')!.payload).toMatchObject({ bill_id, requester_staff_id: STAFF.cashier, approver_staff_id: STAFF.manager, alert_id, amount_minor: SC });
    expect((await view({ bill_id })).totals_default.total_minor).toBe(SUBTOTAL);
    // that bill only
    expect((await view({ seating_id: other.seating_id })).service_charge).toEqual({ rate_bp: 1_000, removed: false });
    const rows = hub.deps.db.prepare(`SELECT action, actor_staff_id, approver_staff_id, amount_minor, reason FROM audit_entries WHERE subject_id = ? AND action LIKE 'service_charge%' ORDER BY seq`).all(bill_id);
    expect(rows).toEqual([
      { action: 'service_charge_applied', actor_staff_id: expect.anything(), approver_staff_id: null, amount_minor: null, reason: null },
      { action: 'service_charge_removed', actor_staff_id: STAFF.cashier, approver_staff_id: STAFF.manager, amount_minor: SC, reason: 'service_complaint' },
    ]);
  });

  it('[05 v1.0.50 S7, F15] the same before or after the check bill (no after-print special case, no ⚑ flag): the Cashier always asks; the Manager (remove-service-charge allowed) removes directly — ChargeRemoved with no approver, the amount', async () => {
    await start();
    const { bill_id } = await openedBill();
    expect((await remove(cashier, { bill_ref: { bill_id }, reason_code: 'customer_request' })).result).toMatchObject({ pending: expect.any(Object) });
    await close();
    await start();
    const b2 = (await openedBill()).bill_id;
    const direct = await remove(manager, { bill_ref: { bill_id: b2 }, reason_code: 'staff_meal' });
    expect(direct.result).toEqual({ bill_id: b2, changed: true });
    expect(direct.events.map((e) => e.event_type)).toEqual(['ChargeRemoved']);
    expect(direct.events[0]!.payload).toMatchObject({ requester_staff_id: STAFF.manager, approver_staff_id: null, alert_id: null, amount_minor: SC });
    expect(eventsOf('AlertRaised')).toEqual([]);
  });

  it('[05 v1.0.50 S7] refusals: no charge → 409 SERVICE_CHARGE_NOT_APPLIED; CLOSED → 409 BILL_NOT_OPEN; no remove-service-charge grant → 403 before any bill opens; strict payload → 400; nothing written', async () => {
    await start({ on: false, rate: 1_000 });
    const { bill_id } = await openedBill();
    expect((await remove(manager, { bill_ref: { bill_id }, reason_code: 'staff_meal' })).error?.code).toBe('SERVICE_CHARGE_NOT_APPLIED');
    await close();
    await start();
    const { seating_id } = dineInTwoRounds(hub);
    const seq = maxSeq();
    expect((await remove(waiter, { bill_ref: { seating_id }, reason_code: 'staff_meal' })).status).toBe(403);
    expect((await remove(cashier, { bill_ref: { seating_id }, reason_code: 'other' })).status).toBe(400);
    expect((await remove(cashier, { bill_ref: { seating_id }, on: false })).status).toBe(400);
    expect(maxSeq()).toBe(seq);
    const b = await openOn(seating_id);
    appendBill(b, BillClosedEmpty as unknown as EventDef<z.ZodType>, { bill_id: b, seating_id, credit_invoice_ids: [] });
    expect((await remove(manager, { bill_ref: { bill_id: b }, reason_code: 'staff_meal' })).error?.code).toBe('BILL_NOT_OPEN');
  });

  it('[05 row H-4] the note stays out of payload_hash: the same command_id with only the note changed replays the stored reply', async () => {
    await start();
    const { bill_id } = await openedBill();
    const first = await remove(cashier, { bill_ref: { bill_id }, reason_code: 'other', note: 'first note' }, 'CMD_SC_NOTE');
    const again = await remove(cashier, { bill_ref: { bill_id }, reason_code: 'other', note: 'second note' }, 'CMD_SC_NOTE');
    expect(again.status).toBe(200);
    expect(again.result).toEqual(first.result);
  });

  it('[05 v1.0.50 S7] ≤ 4 statements on the direct path (ensure bill, orders, orderLines, pendingVoids)', async () => {
    await start();
    const { bill_id } = await openedBill();
    const r = await removeCounted(manager, { bill_ref: { bill_id }, reason_code: 'staff_meal' });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(lastStatements).toBeLessThanOrEqual(4);
  });
});

describe('[05 #18, B8; 05 v1.0.50 S7] a removed charge is sticky', () => {
  it('[05 #18] after an approved removal: a new round, a settings change, a reopen, a projection rebuild → still off', async () => {
    await start();
    const { seating_id, bill_id, order_ids } = await openedBill();
    ok(await remove(manager, { bill_ref: { bill_id }, reason_code: 'staff_meal' }));
    appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, follow_up: true, lines: [{ order_item_id: 'DI3_N', item_id: FX.naan }] });
    expect((await view({ seating_id })).service_charge).toEqual({ rate_bp: 0, removed: true });
    setSetting({ on: true, rate: 1_500 });
    expect((await view({ seating_id })).totals_default.service_charge_minor).toBe(0);
    appendBill(bill_id, BillReopened as unknown as EventDef<z.ZodType>, { ...(aBillReopened().payload as object), bill_id, order_ids, mode: 'full' });
    expect((await view({ bill_id })).service_charge).toEqual({ rate_bp: 0, removed: true });
    hub.deps.db.prepare('UPDATE bills SET sc_removed = 0 WHERE bill_id = ?').run(bill_id);
    rebuildBilling();
    expect(billRow(bill_id)).toMatchObject({ sc_removed: 1 });
    expect(eventsOf('ChargeApplied')).toHaveLength(1); // the rule charge at open; nothing re-applied it
  });

  it('[05 #18 merge / seating-split half, §3.9] a merge absorbing a charged seating, then a seating split: the surviving bill stays off', async () => {
    await start();
    const { seating_id, bill_id } = await openedBill();
    ok(await remove(manager, { bill_ref: { bill_id }, reason_code: 'staff_meal' }));
    const t5 = dineInTwoRounds(hub, { prefix: 'T5', table_id: VX.tables.T5 });
    const t5bill = await openOn(t5.seating_id);
    expect(billRow(t5bill)).toMatchObject({ sc_bp: 1_000, sc_removed: 0 });
    const moved = t5.rounds.map((r) => r.order_id);
    appendOn('table', VX.tables.T4, TablesMerged as unknown as EventDef<z.ZodType>, {
      into_seating_id: seating_id,
      into_table_id: VX.tables.T4,
      table_ids: [VX.tables.T5],
      absorbed_seating_id: t5.seating_id,
      order_ids: moved,
      by_staff_id: STAFF.manager,
    });
    const merged = await view({ seating_id });
    expect(merged.bill_id).toBe(bill_id);
    expect(merged.service_charge).toEqual({ rate_bp: 0, removed: true });
    appendOn('table', VX.tables.T4, SeatingSplit as unknown as EventDef<z.ZodType>, {
      from_seating_id: seating_id,
      new_seating_id: 'SEAT_SPLIT',
      to_table_id: VX.tables.T6,
      order_ids: moved,
      by_staff_id: STAFF.manager,
    });
    expect((await view({ bill_id })).service_charge).toEqual({ rate_bp: 0, removed: true });
  });
});

async function close(): Promise<void> {
  swapBranchConfig(null);
  await hub.close();
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
