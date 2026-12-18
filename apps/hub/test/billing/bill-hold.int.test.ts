// ⚠️ 05 v1.0.50 S2 (owner 2026-11-30, DESK simplify: one bill, one counter) and S3 (no 2-minute undo). Two counters:
// Counter 1 (the Cashier's drawer) and Counter 2 (the Manager's drawer), each with its own drawer shift. The PK built-in
// document (cash) with a card mode (digital), no tax, no service charge. Real commands over HTTP through the hub's
// writer and folds; the hold is hub state (`bill_holds`), never events.
import { SnapshotBillingSchema, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { HOLD_TTL_MS } from '../../src/billing/hold';
import type { BillView } from '../../src/billing/queries/bill';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { dineInTwoRounds, drawerDevice, FX, post, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  return SnapshotBillingSchema.parse({
    ...pk.settings,
    payment_modes: [cash, { ...cash, mode_id: 'card', name: 'Card', kind: 'card', payment_class: 'digital', reference_required: false, sort_order: 1 }],
    jurisdiction: pk.jurisdiction,
    tax_profiles: [],
  });
}

const menu = (): BranchConfig => ({ ...voidsMenu(), billing: billingDoc() });

let c1: Who;
let c2: Who;

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  c1 = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter 1'));
  ok(await post(hub, c1, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  c2 = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
  ok(await post(hub, c2, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
}

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

async function read<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}

const view = (who: Who, bill_id: string) => read<BillView>(who, `/queries/bill?bill_id=${bill_id}`);
type Row = { bill_id: string | null; hold: BillView['hold'] };
const rowOf = async (who: Who, bill_id: string) => (await read<{ bills: Row[] }>(who, '/queries/open-bills')).bills.find((b) => b.bill_id === bill_id)!;
const startPaying = (who: Who, bill_ref: Record<string, unknown>) => post(hub, who, 'start-paying', 'StartPaying', { bill_ref });
const pay = (who: Who, bill_id: string, mode_id: string, amount_minor: number) => post(hub, who, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: 1, mode_id, direction: 'in', amount_minor });
const holds = () => hub.deps.db.prepare('SELECT bill_id, device_id, staff_id, since, last_seen FROM bill_holds').all() as Array<{ bill_id: string; device_id: string; staff_id: string; since: number; last_seen: number }>;
/** the last bill-stream event (the money fixtures send the kitchen its food first: station events) */
const lastSeq = () => hub.deps.db.prepare("SELECT MAX(seq) FROM events WHERE stream_type = 'bill'").pluck().get() as number;

/** A dine-in bill opened by Counter 1's StartPaying. */
async function heldByC1(): Promise<{ bill_id: string; since: number }> {
  const { seating_id } = dineInTwoRounds(hub);
  const r = ok(await startPaying(c1, { seating_id }));
  const bill_id = r.result!['bill_id'] as string;
  return { bill_id, since: (r.result!['hold'] as { since: number }).since };
}

describe('[05 v1.0.50 S2] one bill, one counter — the bill hold', () => {
  it('[05 v1.0.50 S2] C1 starts paying → C2 sees the bill held (bill view + open-bills row) and every pay command from C2 is refused 409 BILL_HELD_ELSEWHERE { device_name, staff_name, since }, nothing written', async () => {
    await start();
    const { bill_id, since } = await heldByC1();
    const hold = (await view(c2, bill_id)).hold!;
    expect(hold).toMatchObject({ device_id: c1.deviceId, device_name: 'Counter 1', since, last_seen: since });
    expect(hold.staff_name).not.toBeNull();
    expect((await rowOf(c2, bill_id)).hold).toEqual(hold);

    const seq = lastSeq();
    const held = { code: 'BILL_HELD_ELSEWHERE', details: { device_name: 'Counter 1', staff_name: hold.staff_name, since } };
    expect((await pay(c2, bill_id, 'cash', 10_000)).error).toEqual(held);
    expect((await post(hub, c2, 'set-splits', 'SetSplits', { bill_ref: { bill_id }, mode: 'equal', n: 2 })).error).toEqual(held);
    expect((await post(hub, c2, 'apply-discount', 'ApplyDiscount', { bill_ref: { bill_id }, kind: 'percent', value: 1_000, reason_code: 'regular_customer' })).error).toEqual(held);
    expect((await startPaying(c2, { bill_id })).error).toEqual(held);
    expect(lastSeq()).toBe(seq);
    // C1's own part payment passes; C2 cannot remove it while C1 holds the bill
    const p = ok(await pay(c1, bill_id, 'cash', 10_000)).result!['payment_id'];
    expect((await post(hub, c2, 'remove-payment', 'RemovePayment', { payment_id: p, reason_code: 'wrong_amount' })).error).toEqual(held);
    // C1 takes the rest; C2's close (otherwise valid) is refused too
    ok(await pay(c1, bill_id, 'cash', (await view(c1, bill_id)).splits[0]!.dues.cash_due_minor));
    const total = (await view(c2, bill_id)).splits[0]!.totals.as_paid.total_minor;
    expect((await post(hub, c2, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: total })).error).toEqual(held);
  });

  it('[05 v1.0.50 S2] the holder\'s StartPaying is the heartbeat: last_seen moves, since stays, no event; StopPaying ends it', async () => {
    await start();
    const { bill_id, since } = await heldByC1();
    hub.clock.advance(5_000); // ⚠️ QA8-11: inside the TTL (30 s, QA17-1)
    const seq = lastSeq();
    const beat = ok(await startPaying(c1, { bill_id }));
    expect(beat.events).toEqual([]);
    expect(beat.result!['hold']).toMatchObject({ device_name: 'Counter 1', since, last_seen: since + 5_000 });
    expect(lastSeq()).toBe(seq);
    expect(ok(await post(hub, c1, 'stop-paying', 'StopPaying', { bill_id })).result).toEqual({ bill_id, changed: true });
    expect((await view(c2, bill_id)).hold).toBeNull();
    ok(await pay(c2, bill_id, 'cash', 10_000));
  });

  it('[05 v1.0.50 S2] C2 takes over → BillTakenOver (from C1, by C2), the hold moves to C2 and C1\'s AddPayment is refused naming Counter 2', async () => {
    await start();
    const { bill_id } = await heldByC1();
    hub.clock.advance(5_000);
    const took = ok(await post(hub, c2, 'take-over-bill', 'TakeOverBill', { bill_id }));
    expect(took.events.map((e) => [e.event_type, e.payload, e.actor_id, e.device_id])).toEqual([
      ['BillTakenOver', { bill_id, from_device_id: c1.deviceId, from_staff_id: STAFF.cashier, by_staff_id: STAFF.manager }, STAFF.manager, c2.deviceId],
    ]);
    const now = hub.clock.branchNow();
    expect(took.result!['hold']).toMatchObject({ device_id: c2.deviceId, device_name: 'Counter 2', since: now, last_seen: now });
    expect((await view(c1, bill_id)).hold).toMatchObject({ device_id: c2.deviceId, device_name: 'Counter 2', since: now });
    const refused = await pay(c1, bill_id, 'cash', 10_000);
    expect(refused.status).toBe(409);
    expect(refused.error).toMatchObject({ code: 'BILL_HELD_ELSEWHERE', details: { device_name: 'Counter 2', since: now } });
    ok(await pay(c2, bill_id, 'cash', 10_000));
  });

  it('[05 v1.0.50 S2] the take over is a trail row: audit `bill_taken_over`, actor the new holder, on its device, naming the device and staff that held it', async () => {
    await start();
    const from = hub.clock.branchNow() - 1;
    const { bill_id } = await heldByC1();
    ok(await post(hub, c2, 'take-over-bill', 'TakeOverBill', { bill_id }));
    hub.clock.advance(1_000);
    type Entry = { action: string; actor_staff_id: string | null; device_id: string; subject_type: string; subject_id: string; detail_json: string };
    const rows = (await read<{ entries: Entry[] }>(c2, `/queries/audit-log?from=${from}&to=${hub.clock.branchNow() + 1}`)).entries.filter((e) => e.action === 'bill_taken_over');
    expect(rows).toHaveLength(1);
    expect({ ...rows[0]!, detail_json: JSON.parse(rows[0]!.detail_json) as unknown }).toMatchObject({
      actor_staff_id: STAFF.manager,
      device_id: c2.deviceId,
      subject_type: 'bill',
      subject_id: bill_id,
      detail_json: { from_device_id: c1.deviceId, from_staff_id: STAFF.cashier },
    });
  });

  it('[05 v1.0.50 S2] TakeOverBill with no other live hold is a plain start: no event', async () => {
    await start();
    const { seating_id } = dineInTwoRounds(hub);
    const bill_id = ok(await startPaying(c1, { seating_id })).result!['bill_id'] as string;
    ok(await post(hub, c1, 'stop-paying', 'StopPaying', { bill_id }));
    const took = ok(await post(hub, c2, 'take-over-bill', 'TakeOverBill', { bill_id }));
    expect(took.events).toEqual([]);
    expect((await view(c1, bill_id)).hold).toMatchObject({ device_name: 'Counter 2' });
  });

  it('[05 v1.0.50 S2] 60 s with no heartbeat → the hold is gone (read-time): live at exactly 60 s, null 1 ms later; then C2 may pay and holds it', async () => {
    await start();
    const { bill_id, since } = await heldByC1();
    hub.clock.advance(HOLD_TTL_MS);
    expect((await view(c2, bill_id)).hold).toMatchObject({ device_name: 'Counter 1', since });
    expect((await pay(c2, bill_id, 'cash', 10_000)).error?.code).toBe('BILL_HELD_ELSEWHERE');
    hub.clock.advance(1);
    expect((await view(c2, bill_id)).hold).toBeNull();
    expect((await rowOf(c2, bill_id)).hold).toBeNull();
    ok(await pay(c2, bill_id, 'cash', 10_000));
    // AddPayment started the hold implicitly for C2
    expect((await view(c1, bill_id)).hold).toMatchObject({ device_id: c2.deviceId, device_name: 'Counter 2', since: hub.clock.branchNow() });
    expect((await pay(c1, bill_id, 'cash', 10_000)).error?.code).toBe('BILL_HELD_ELSEWHERE');
  });

  // ⚠️ 05 v1.0.61 QA8-11 (R8-11): a closed tab stops beating — the hold ends within ~10 s (was 60 s); the desk beats
  // every 3 s, so an open panel never lapses
  // ⚠️ 05 v1.0.76 QA17-1 (lead ruling 9 Dec 2026): the holding device silent (no heartbeat) for 30 s → released (was 10 s)
  it('[05 v1.0.76 QA17-1 · was QA8-11] the hold TTL is 30 s: a silent device (no heartbeat) still holds at 29 s and frees the bill 30 s later', async () => {
    expect(HOLD_TTL_MS).toBe(30_000);
    await start();
    const { bill_id } = await heldByC1();
    hub.clock.advance(29_000);
    expect((await view(c2, bill_id)).hold).toMatchObject({ device_name: 'Counter 1' });
    hub.clock.advance(1_001);
    expect((await view(c2, bill_id)).hold).toBeNull();
    ok(await pay(c2, bill_id, 'cash', 10_000));
  });

  it('[05 v1.0.50 S2] the holder\'s sign-out releases the hold', async () => {
    await start();
    const { bill_id } = await heldByC1();
    const res = await hub.app.inject({ method: 'POST', url: '/auth/logout', headers: { authorization: `Bearer ${c1.token}`, 'x-session-token': c1.sessionToken }, payload: {} });
    expect(res.statusCode, res.body).toBe(200);
    expect(holds()).toEqual([]);
    expect((await view(c2, bill_id)).hold).toBeNull();
    ok(await pay(c2, bill_id, 'cash', 10_000));
  });

  it('[05 v1.0.50 S2] viewing or searching never holds: the bill view, the open-bills list and a phone read write no hold; another device acts freely', async () => {
    await start();
    const { seating_id } = dineInTwoRounds(hub);
    // a part payment opens the bill (and holds it for C1); C1 stops paying → no hold
    const first = ok(await post(hub, c1, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 10_000 }));
    const bill_id = first.result!['bill_id'] as string;
    ok(await post(hub, c1, 'stop-paying', 'StopPaying', { bill_id }));
    expect(holds()).toEqual([]);
    const phone = signIn(hub, STAFF.manager);
    await view(c1, bill_id);
    await view(c2, bill_id);
    await view(phone, bill_id);
    await read(c2, '/queries/open-bills');
    await read(c1, '/queries/open-bills');
    expect(holds()).toEqual([]);
    expect((await view(c1, bill_id)).hold).toBeNull();
    ok(await pay(c2, bill_id, 'cash', 10_000));
  });

  it('[05 v1.0.50 S2] Paid / close ends the hold: the last CloseSplit deletes it, the closed bill shows none', async () => {
    await start();
    const { bill_id } = await heldByC1();
    const due = (await view(c1, bill_id)).splits[0]!;
    ok(await pay(c1, bill_id, 'cash', due.dues.cash_due_minor));
    const paid = (await view(c1, bill_id)).splits[0]!;
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: paid.totals.as_paid.total_minor }));
    expect(holds()).toEqual([]);
    expect((await view(c2, bill_id)).hold).toBeNull();
  });
});

describe('[05 v1.0.50 S3] no 2-minute undo: the holder removes their own part payment with one tap', () => {
  it('[05 v1.0.50 S3] own part payment on an open bill, from the holding counter: a direct PaymentRemoved (cash or card, any time later) — no request', async () => {
    await start();
    const { bill_id } = await heldByC1();
    const cash = ok(await pay(c1, bill_id, 'cash', 10_000)).result!['payment_id'];
    const card = ok(await pay(c1, bill_id, 'card', 10_000)).result!['payment_id'];
    hub.clock.advance(10 * 60_000); // no timer: ten minutes later
    ok(await startPaying(c1, { bill_id })); // still the holder
    for (const payment_id of [cash, card]) {
      const r = ok(await post(hub, c1, 'remove-payment', 'RemovePayment', { payment_id, reason_code: 'wrong_amount' }));
      expect(r.events.map((e) => e.event_type)).toEqual(['PaymentRemoved']);
      expect(r.result!['pending']).toBeUndefined();
    }
  });

  it('[05 v1.0.50 S3] another person\'s payment → the manager request, as today', async () => {
    await start();
    const { bill_id } = await heldByC1();
    const p = ok(await pay(c1, bill_id, 'cash', 10_000)).result!['payment_id'];
    ok(await post(hub, c1, 'stop-paying', 'StopPaying', { bill_id }));
    // the Manager (close-shift-for-others) on Counter 2: not their payment → a request, never a direct removal
    ok(await startPaying(c2, { bill_id }));
    const r = ok(await post(hub, c2, 'remove-payment', 'RemovePayment', { payment_id: p, reason_code: 'wrong_amount' }));
    expect(r.result!['pending']).toBeDefined();
    expect(r.events.map((e) => e.event_type)).not.toContain('PaymentRemoved');
  });

  it('[05 v1.0.50 S3] the bill view has no `undo_until` (the countdown is gone)', async () => {
    await start();
    const { bill_id } = await heldByC1();
    ok(await pay(c1, bill_id, 'cash', 10_000));
    const p = (await view(c1, bill_id)).splits[0]!.payments[0]!;
    expect('undo_until' in p).toBe(false);
  });
});
