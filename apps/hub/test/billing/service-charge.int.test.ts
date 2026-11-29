// 05 §6.8, B8, ⚠️ 05 v1.0.41 DB-6 (#65o – #65q): the one-tap `SetServiceCharge { bill_ref, on }` under take-payment
// (never a request), `ServiceChargeSet`, audit `service_charge`, `service_charge_default`, the aliases
// `RemoveServiceCharge` / `ApplyServiceCharge`, and the retired kind `remove_service_charge` (closed obsolete at hub
// start). ⚠️ DB-6 replaced task 14's approval-path tests (the Cashier no longer raises a request, R-58 – R-61 retired);
// §3.3 / §5 `sc_removed` stickiness, R-61 (rate 0 = no charge) and the H-4 note rule are kept against the new command.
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
import { kindOf } from '../../src/alerts/kinds';
import { alerts } from '../../src/alerts/raise';
import { closeRetiredServiceChargeRequests, SetServiceCharge } from '../../src/billing/commands/service-charge';
import { hubBilling } from '../../src/billing/defaults';
import { billingProjection } from '../../src/billing/projections/billing';
import type { BillView } from '../../src/billing/queries/bill';
import { createProjectionRegistry } from '../../src/projections/registry';
import { defineCommand } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import { seedDirectory, type TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, billingDirectory, dineInTwoRounds, FX, post, signIn, STAFF, startBilling, takeawayOrder, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;
let manager: Who;
let waiter: Who;
let counter: ReturnType<typeof statementCounter>;
let lastStatements = -1;

// ------------------------------------------------------------------------------------------------ set-up

type ScDefault = 'off' | 'on_dine_in' | null;

/** The built-in PK document with `service_charge_bp` and `service_charge_default` (null = the key absent). */
function billingDoc(sc_bp: { dine_in: number; takeaway?: number }, scDefault: ScDefault): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  return SnapshotBillingSchema.parse({
    ...pk.settings,
    service_charge_bp: { ...pk.settings.service_charge_bp, dine_in: sc_bp.dine_in, takeaway: sc_bp.takeaway ?? 0 },
    ...(scDefault === null ? {} : { service_charge_default: scDefault }),
    jurisdiction: pk.jurisdiction,
    tax_profiles: [],
  });
}

function menuWith(sc_bp: { dine_in: number; takeaway?: number }, scDefault: ScDefault): BranchConfig {
  return { ...voidsMenu(), billing: billingDoc(sc_bp, scDefault) };
}

/** Swaps the branch config in place (same business day): a settings change after the bill opened. */
function setRate(sc_bp: { dine_in: number; takeaway?: number }, scDefault: ScDefault = 'on_dine_in'): void {
  const config = menuWith(sc_bp, scDefault);
  swapBranchConfig({ config, snapshotHash: 'e'.repeat(64), configVersion: config.config_version, snapshotSchemaVersion: 4, appliedAt: hub.clock.branchNow() });
}

/** The real handler under a test-only name, so its own statements are counted (02a SG-3 / 02b comp pattern). */
function counted(commandType: string): typeof SetServiceCharge {
  const base = SetServiceCharge;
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

async function start(o: { sc_bp?: { dine_in: number; takeaway?: number }; scDefault?: ScDefault } = {}): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menuWith(o.sc_bp ?? { dine_in: 1_000 }, o.scDefault === undefined ? 'on_dine_in' : o.scDefault), stock: { [FX.stock]: 0, [VX.naanStock]: 0 } });
  commandRegistry(hub.app).register(counted('TestSetServiceChargeCounted'));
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

const tap = (who: Who, payload: Record<string, unknown>, commandId?: string): Promise<Reply> => post(hub, who, 'set-service-charge', 'SetServiceCharge', payload, commandId);
const tapCounted = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'test-set-service-charge-counted', 'TestSetServiceChargeCounted', payload);
const remove = (who: Who, payload: Record<string, unknown>, commandId?: string): Promise<Reply> =>
  post(hub, who, 'remove-service-charge', 'RemoveServiceCharge', payload, commandId);
const reAdd = (who: Who, payload: Record<string, unknown>, commandId?: string): Promise<Reply> => post(hub, who, 'apply-service-charge', 'ApplyServiceCharge', payload, commandId);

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

/** A dine-in seating at T4 with two rounds; its bill opened by an "on" tap (with 'on_dine_in' already on: no change). */
async function openedBill(): Promise<{ seating_id: string; bill_id: string; order_ids: string[] }> {
  const { seating_id, rounds } = dineInTwoRounds(hub);
  const r = await tap(cashier, { bill_ref: { seating_id }, on: true });
  expect(r.status).toBe(200);
  return { seating_id, bill_id: r.result!.bill_id as string, order_ids: rounds.map((x) => x.order_id) };
}

/** The Cashier role's take-payment grant replaced (test-only directories). */
async function cashierTakePayment(grant: { grant_type: 'allowed' | 'requires_approval'; scope: 'branch' | 'own_tables' }): Promise<void> {
  const dir = await billingDirectory({ directory_version: 2 });
  await seedDirectory(hub, {
    ...dir,
    roles: dir.roles.map((role) =>
      role.role_id !== 'R_CASH'
        ? role
        : {
            ...role,
            permissions: role.permissions.map((g) =>
              g.permission !== 'take-payment'
                ? g
                : grant.grant_type === 'allowed'
                  ? { ...g, grant_type: 'allowed' as const, approver_role_id: null, approver_role_ids: [], scope: grant.scope }
                  : { ...g, grant_type: 'requires_approval' as const, approver_role_id: 'R_MGR', approver_role_ids: ['R_MGR'], scope: grant.scope },
            ),
          },
    ),
  });
}

// literal PKR (exponent 2): Karahi 1,200.00 + two naans 30.00 each = 1,260.00; 10 % = 126.00; no tax; step Rs 1
const SUBTOTAL = 126_000;
const SC = 12_600;

// ------------------------------------------------------------------------------------------------ tests

describe('[05 v1.0.41 DB-6 #65o] service_charge_default: a new dine-in bill', () => {
  it("[05 DB-6] absent (= 'off') or 'off': the dine-in bill opens with no charge — no rule ChargeApplied, rate 0; the projected view agrees", async () => {
    for (const scDefault of [null, 'off'] as const) {
      await start({ scDefault });
      const { seating_id } = dineInTwoRounds(hub);
      const projected = await view({ seating_id });
      expect(projected.service_charge).toEqual({ rate_bp: 0, removed: false });
      expect(projected.totals_default).toMatchObject({ subtotal_minor: SUBTOTAL, service_charge_minor: 0, total_minor: SUBTOTAL });
      const r = await tap(cashier, { bill_ref: { seating_id }, on: false });
      expect(r.status).toBe(200);
      expect(r.events.map((e) => e.event_type)).toEqual(['BillOpened']);
      expect(r.result).toEqual({ bill_id: r.events[0]!.stream_id, changed: false });
      expect(eventsOf('ChargeApplied')).toEqual([]);
      expect(billRow(r.events[0]!.stream_id)).toMatchObject({ sc_bp: 0, sc_removed: 0 });
      swapBranchConfig(null);
      await hub.close();
    }
  });

  it("[05 DB-6] 'on_dine_in': the bill opens at service_charge_bp.dine_in (rule ChargeApplied); takeaway keeps its per-type rule either way", async () => {
    await start({ sc_bp: { dine_in: 1_000, takeaway: 500 }, scDefault: 'on_dine_in' });
    const { seating_id } = dineInTwoRounds(hub);
    expect((await view({ seating_id })).service_charge).toEqual({ rate_bp: 1_000, removed: false });
    const r = await tap(cashier, { bill_ref: { seating_id }, on: true });
    expect(r.events.map((e) => [e.event_type, e.payload.rate_bp ?? null])).toEqual([
      ['BillOpened', null],
      ['ChargeApplied', 1_000],
    ]);
    expect(r.result).toMatchObject({ changed: false });
    expect((await view({ seating_id })).totals_default).toMatchObject({ service_charge_minor: SC, total_minor: SUBTOTAL + SC });
    // takeaway: 'off' does not touch it (per-type rule)
    setRate({ dine_in: 1_000, takeaway: 500 }, 'off');
    const { order_id } = takeawayOrder(hub, { placed_by: STAFF.orderTaker });
    expect((await view({ order_id })).service_charge).toEqual({ rate_bp: 500, removed: false });
  });
});

describe('[05 v1.0.41 DB-6 #65o] SetServiceCharge — the one tap', () => {
  it('[05 DB-6] off → ServiceChargeSet { on: false, rate_bp, amount_minor (the charge taken off), by_staff_id, device_id }; on → back; again → changed: false', async () => {
    await start();
    const { seating_id, bill_id } = await openedBill();
    expect((await view({ seating_id })).totals_default).toMatchObject({ service_charge_minor: SC });

    const off = await tap(cashier, { bill_ref: { bill_id }, on: false });
    expect(off.status).toBe(200);
    expect(off.result).toEqual({ bill_id, changed: true });
    expect(off.events.map((e) => e.event_type)).toEqual(['ServiceChargeSet']);
    expect(off.events[0]).toMatchObject({ stream_type: 'bill', stream_id: bill_id, actor_id: STAFF.cashier });
    expect(off.events[0]!.payload).toEqual({ bill_id, on: false, rate_bp: 1_000, amount_minor: SC, by_staff_id: STAFF.cashier, device_id: cashier.deviceId });
    expect(billRow(bill_id)).toMatchObject({ sc_bp: 0, sc_removed: 1 });
    const offView = await view({ seating_id });
    expect(offView.service_charge).toEqual({ rate_bp: 0, removed: true });
    expect(offView.totals_default).toMatchObject({ service_charge_minor: 0, total_minor: SUBTOTAL });

    const again = await tap(cashier, { bill_ref: { bill_id }, on: false });
    expect(again.result).toEqual({ bill_id, changed: false });
    expect(again.events).toEqual([]);

    const on = await tap(cashier, { bill_ref: { seating_id }, on: true });
    expect(on.result).toEqual({ bill_id, changed: true });
    expect(on.events[0]!.payload).toEqual({ bill_id, on: true, rate_bp: 1_000, amount_minor: SC, by_staff_id: STAFF.cashier, device_id: cashier.deviceId });
    expect(billRow(bill_id)).toMatchObject({ sc_bp: 1_000, sc_removed: 0 });
    expect((await view({ seating_id })).service_charge).toEqual({ rate_bp: 1_000, removed: false });
    expect(eventsOf('ServiceChargeSet')).toHaveLength(2);
    // DB-6: never a request
    expect(eventsOf('AlertRaised')).toEqual([]);
  });

  it("[05 DB-6] on a default-off bill: on → today's dine-in rate; rate 0 now → changed: false (R-61: rate 0 = no charge)", async () => {
    await start({ scDefault: 'off' });
    const { seating_id } = dineInTwoRounds(hub);
    const r = await tap(cashier, { bill_ref: { seating_id }, on: true });
    expect(r.events.map((e) => e.event_type)).toEqual(['BillOpened', 'ServiceChargeSet']);
    const bill_id = r.events[0]!.stream_id;
    expect(r.events[1]!.payload).toMatchObject({ on: true, rate_bp: 1_000, amount_minor: SC });
    await tap(cashier, { bill_ref: { bill_id }, on: false });
    setRate({ dine_in: 0 }, 'off');
    const zero = await tap(cashier, { bill_ref: { bill_id }, on: true });
    expect(zero.result).toEqual({ bill_id, changed: false });
    expect(zero.events).toEqual([]);
    expect(billRow(bill_id)).toMatchObject({ sc_bp: 0, sc_removed: 1 });
  });

  it('[05 DB-6] a requires_approval take-payment grant sets it directly too: no request, the event', async () => {
    await start();
    const { bill_id } = await openedBill();
    await cashierTakePayment({ grant_type: 'requires_approval', scope: 'branch' });
    const r = await tap(cashier, { bill_ref: { bill_id }, on: false });
    expect(r.status).toBe(200);
    expect(r.result).toEqual({ bill_id, changed: true });
    expect(r.events.map((e) => e.event_type)).toEqual(['ServiceChargeSet']);
    expect(eventsOf('AlertRaised')).toEqual([]);
  });

  it("[05 DB-6] not dine-in → VALIDATION_FAILED { reason: 'not_dine_in' } (the spec's 422 is the foundation's 400), nothing written", async () => {
    await start({ sc_bp: { dine_in: 1_000, takeaway: 500 } });
    const { order_id } = takeawayOrder(hub, { placed_by: STAFF.orderTaker });
    const before = maxSeq();
    for (const on of [true, false]) {
      const r = await tap(manager, { bill_ref: { order_id }, on });
      expect(r.status).toBe(400);
      expect(r.error).toEqual({ code: 'VALIDATION_FAILED', details: { reason: 'not_dine_in' } });
    }
    // the aliases too
    expect((await remove(manager, { bill_ref: { order_id }, reason_code: 'customer_request' })).error?.details).toEqual({ reason: 'not_dine_in' });
    expect(maxSeq()).toBe(before);
  });

  it('[05 DB-6] CLOSED → 409 BILL_NOT_OPEN; a split closed (PARTLY_PAID) → 409 BILL_PARTLY_PAID; nothing written', async () => {
    await start();
    const { bill_id } = await openedBill();
    // PARTLY_PAID stood in on the row (a split close is task 17's; the state is all this check reads)
    hub.deps.db.prepare(`UPDATE bills SET state = 'partly_paid' WHERE bill_id = ?`).run(bill_id);
    const pp = await tap(cashier, { bill_ref: { bill_id }, on: false });
    expect(pp.status).toBe(409);
    expect(pp.error).toEqual({ code: 'BILL_PARTLY_PAID', details: { bill_id } });
    hub.deps.db.prepare(`UPDATE bills SET state = 'open' WHERE bill_id = ?`).run(bill_id);
    appendBill(bill_id, BillClosedEmpty as unknown as EventDef<z.ZodType>, { bill_id, seating_id: null, credit_invoice_ids: [] });
    const closed = await tap(cashier, { bill_ref: { bill_id }, on: false });
    expect(closed.status).toBe(409);
    expect(closed.error).toEqual({ code: 'BILL_NOT_OPEN', details: { bill_id, state: 'closed' } });
    expect(eventsOf('ServiceChargeSet')).toEqual([]);
  });

  it('[05 DB-6, C8] grant first: no take-payment → 403 before any bill opens; unknown bill → 404; strict payload → 400', async () => {
    await start();
    const { seating_id } = dineInTwoRounds(hub);
    const dir = await billingDirectory({ directory_version: 2 });
    await seedDirectory(hub, { ...dir, roles: dir.roles.map((role) => (role.role_id !== 'R_WAIT' ? role : { ...role, permissions: role.permissions.filter((g) => g.permission !== 'take-payment') })) });
    const r = await tap(waiter, { bill_ref: { seating_id }, on: false });
    expect(r.status).toBe(403);
    expect(r.error?.code).toBe('PERMISSION_DENIED');
    expect(eventsOf('BillOpened')).toEqual([]);
    expect((await tap(cashier, { bill_ref: { bill_id: 'B_NOPE' }, on: true })).error).toEqual({ code: 'BILL_NOT_FOUND', details: { bill_id: 'B_NOPE' } });
    expect((await tap(cashier, { bill_ref: { seating_id }, on: 'yes' })).status).toBe(400);
    expect((await tap(cashier, { bill_ref: { seating_id }, on: true, reason_code: 'x' })).status).toBe(400);
  });

  it('[05 DB-6, C8] scope: an own_tables take-payment grant on a seating the caller does not hold → outside_scope, nothing written', async () => {
    await start();
    const { seating_id } = dineInTwoRounds(hub);
    await cashierTakePayment({ grant_type: 'allowed', scope: 'own_tables' });
    const r = await tap(cashier, { bill_ref: { seating_id }, on: false });
    expect(r.status).toBe(403);
    expect(r.error?.details).toMatchObject({ reason: 'outside_scope' });
    expect(eventsOf('BillOpened')).toEqual([]);
  });

  it('[05 DB-6] the audit row: action service_charge, the tapper as actor, the amount, on / off in the detail', async () => {
    await start();
    const { bill_id } = await openedBill();
    await tap(cashier, { bill_ref: { bill_id }, on: false });
    await tap(manager, { bill_ref: { bill_id }, on: true });
    const rows = hub.deps.db.prepare(`SELECT action, actor_staff_id, subject_type, subject_id, amount_minor, detail_json FROM audit_entries WHERE action = 'service_charge' ORDER BY seq`).all() as Array<Record<string, unknown>>;
    expect(rows.map((r) => ({ ...r, detail_json: JSON.parse(r.detail_json as string) as Record<string, unknown> }))).toEqual([
      { action: 'service_charge', actor_staff_id: STAFF.cashier, subject_type: 'bill', subject_id: bill_id, amount_minor: SC, detail_json: expect.objectContaining({ on: false, rate_bp: 1_000 }) },
      { action: 'service_charge', actor_staff_id: STAFF.manager, subject_type: 'bill', subject_id: bill_id, amount_minor: SC, detail_json: expect.objectContaining({ on: true, rate_bp: 1_000 }) },
    ]);
  });

  it('[05 DB-6] ≤ 4 statements: a change 4 (ensure bill, orders, orderLines, pendingVoids); already in that state 2; a projected bill 4', async () => {
    await start();
    const { bill_id } = await openedBill();
    await tapCounted(cashier, { bill_ref: { bill_id }, on: false });
    expect(lastStatements).toBe(4);
    await tapCounted(cashier, { bill_ref: { bill_id }, on: false });
    expect(lastStatements).toBe(2);
    await tapCounted(cashier, { bill_ref: { bill_id }, on: true });
    expect(lastStatements).toBe(4);
    const { seating_id } = dineInTwoRounds(hub, { prefix: 'T5', table_id: VX.tables.T5 });
    const fresh = await tapCounted(cashier, { bill_ref: { seating_id }, on: false });
    expect(fresh.events.map((e) => e.event_type)).toEqual(['BillOpened', 'ChargeApplied', 'ServiceChargeSet']);
    expect(lastStatements).toBe(4);
  });
});

describe('[05 v1.0.41 DB-6 #65p] RemoveServiceCharge / ApplyServiceCharge are aliases under take-payment (no request)', () => {
  it('[05 DB-6] the Cashier (once requires_approval on remove-service-charge) removes directly: ServiceChargeSet { on: false }, no request; ApplyServiceCharge → on', async () => {
    await start();
    const { seating_id, bill_id } = await openedBill();
    const r = await remove(cashier, { bill_ref: { bill_id }, reason_code: 'service_complaint' });
    expect(r.status).toBe(200);
    expect(r.result).toEqual({ bill_id, changed: true });
    expect(r.events.map((e) => e.event_type)).toEqual(['ServiceChargeSet']);
    expect(r.events[0]!.payload).toMatchObject({ on: false, by_staff_id: STAFF.cashier, amount_minor: SC });
    expect(eventsOf('AlertRaised')).toEqual([]);
    expect(eventsOf('ChargeRemoved')).toEqual([]);
    const a = await reAdd(cashier, { bill_ref: { seating_id }, note: 'customer changed mind' });
    expect(a.result).toEqual({ bill_id, changed: true });
    expect(a.events[0]!.payload).toMatchObject({ on: true, rate_bp: 1_000 });
    // DB-6: ServiceChargeSet carries no note; the alias stores none
    expect(hub.deps.db.prepare('SELECT COUNT(*) AS n FROM bill_texts').get()).toEqual({ n: 0 });
    expect((await reAdd(cashier, { bill_ref: { bill_id } })).result).toEqual({ bill_id, changed: false });
  });

  it("[05 §4.4] the aliases keep their payloads: 'other' without a note, an unknown reason, a note above 200 → 400", async () => {
    await start();
    const { bill_id } = await openedBill();
    for (const payload of [
      { bill_ref: { bill_id }, reason_code: 'other' },
      { bill_ref: { bill_id }, reason_code: 'too_expensive' },
      { bill_ref: { bill_id }, reason_code: 'staff_meal', note: 'x'.repeat(201) },
    ]) {
      expect((await remove(cashier, payload)).status, JSON.stringify(payload)).toBe(400);
    }
    expect((await reAdd(cashier, { bill_ref: { bill_id }, note: 'x'.repeat(201) })).status).toBe(400);
    expect(eventsOf('ServiceChargeSet')).toEqual([]);
  });

  it('[05 row H-4] the alias note stays out of payload_hash: the same command_id with only the note changed replays the stored reply', async () => {
    await start();
    const { bill_id } = await openedBill();
    const first = await remove(cashier, { bill_ref: { bill_id }, reason_code: 'other', note: 'first note' }, 'sc-hash-remove');
    const second = await remove(cashier, { bill_ref: { bill_id }, reason_code: 'other', note: 'second note' }, 'sc-hash-remove');
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.result).toEqual(first.result);
    expect(eventsOf('ServiceChargeSet')).toHaveLength(1);
  });
});

describe('[05 v1.0.41 DB-6 #65q] the retired kind remove_service_charge', () => {
  it('[05 DB-6, 01d DN-5] the kind stays registered (stored requests read); an open one closes obsolete at hub start (1 read)', async () => {
    await start();
    const { bill_id } = await openedBill();
    expect(kindOf('remove_service_charge')).toBeDefined();
    // a request stored by an older hub
    const raised = hub.deps.writer.run((tx) => {
      const r = alerts.raise(alerts.tickCtx(tx, hub.clock.branchNow()), {
        kind: 'remove_service_charge',
        subject: { stream_type: 'bill', stream_id: bill_id },
        target: { kind: 'answerers' },
        values: { bill_id, reason_code: 'customer_request', note_id: null, has_note: false },
        details: { reason: 'customer_request' },
        display: { kind_label_key: 'alert.remove_service_charge.lock', table_code: null, point_code: null, requester_name: null, device_name: null },
        dedupe_key: `remove_sc:${bill_id}`,
        requester_staff_id: STAFF.cashier,
        request: { approver_role_ids: ['R_MGR'] },
      });
      tx.append(r.events);
      return r.alert_id;
    }).result;
    expect(alerts.listOpen(hub.deps.db, { kind: 'remove_service_charge' }).map((a) => a.alert_id)).toEqual([raised]);
    expect(closeRetiredServiceChargeRequests(hub.deps.writer, hub.clock.branchNow())).toEqual([raised]);
    expect(alerts.listOpen(hub.deps.db, { kind: 'remove_service_charge' })).toEqual([]);
    const close = eventsOf('AlertClosed').find((e) => e.payload.alert_id === raised)!;
    expect(close.payload).toMatchObject({ reason: 'obsolete', note: 'service_charge_retired' });
    // a second start finds none: 1 read, nothing appended
    const seq = maxSeq();
    counter.reset();
    expect(closeRetiredServiceChargeRequests(hub.deps.writer, hub.clock.branchNow())).toEqual([]);
    expect(counter.count).toBe(1);
    expect(maxSeq()).toBe(seq);
  });
});

describe('[05 #18, #19, B8, DB-6] the charge is sticky', () => {
  it('[05 #18] after an off tap: a new round, a settings change, a reopen, a projection rebuild → still off', async () => {
    await start();
    const { seating_id, bill_id, order_ids } = await openedBill();
    await tap(cashier, { bill_ref: { bill_id }, on: false });
    appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, follow_up: true, lines: [{ order_item_id: 'DI3_N', item_id: FX.naan }] });
    expect((await view({ seating_id })).service_charge).toEqual({ rate_bp: 0, removed: true });
    setRate({ dine_in: 1_500 });
    expect((await view({ seating_id })).totals_default.service_charge_minor).toBe(0);
    appendBill(bill_id, BillReopened as unknown as EventDef<z.ZodType>, { ...(aBillReopened().payload as object), bill_id, order_ids, mode: 'full' });
    expect((await view({ bill_id })).service_charge).toEqual({ rate_bp: 0, removed: true });
    // a rebuild from events gives the same row (ChargeApplied / ChargeRemoved / ServiceChargeSet move sc_removed)
    hub.deps.db.prepare('UPDATE bills SET sc_removed = 0, sc_bp = 1000 WHERE bill_id = ?').run(bill_id);
    rebuildBilling();
    expect(billRow(bill_id)).toMatchObject({ sc_removed: 1, sc_bp: 0 });
    expect(eventsOf('ChargeApplied')).toHaveLength(1); // the rule charge at open; nothing re-applied it
  });

  it('[05 #18 merge / seating-split half, §3.9] a merge absorbing a charged seating, then a seating split: the surviving bill stays off', async () => {
    await start();
    const { seating_id, bill_id } = await openedBill();
    await tap(cashier, { bill_ref: { bill_id }, on: false });
    const t5 = dineInTwoRounds(hub, { prefix: 'T5', table_id: VX.tables.T5 });
    const t5bill = (await tap(cashier, { bill_ref: { seating_id: t5.seating_id }, on: true })).result!.bill_id as string;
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

  it('[05 #19] the rate is the one at bill creation; a later settings change leaves the open bill unchanged; a new bill takes the rate now', async () => {
    await start();
    const { seating_id, bill_id } = await openedBill();
    setRate({ dine_in: 2_000 });
    expect((await view({ seating_id })).service_charge).toEqual({ rate_bp: 1_000, removed: false });
    expect(billRow(bill_id).sc_bp).toBe(1_000);
    const t2 = dineInTwoRounds(hub, { prefix: 'T2', table_id: VX.tables.T5 });
    expect((await view({ seating_id: t2.seating_id })).service_charge).toEqual({ rate_bp: 2_000, removed: false });
  });
});
