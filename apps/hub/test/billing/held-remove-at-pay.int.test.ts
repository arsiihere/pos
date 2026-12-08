// ⚠️ 05 v1.0.72 QA14-12 (lead ruling, Option 1, 8 Dec): "Remove from bill" at pay. 02b RemoveItems with `at_pay: { bill_id }`
// — the existing unsent-line removal, no new money path — is allowed only to the cashier holding that open bill's pay
// hold, only for a held (never sent) round of that bill. Inside the write transaction the round is checked STILL held:
// sent meanwhile → 409 ITEM_WRONG_STAGE { stage: 'sent' } (the desk asks again, Send now only). Another device's live
// hold → 409 BILL_HELD_ELSEWHERE; no hold of the caller → 403 PERMISSION_DENIED { reason: 'not_holder' }. The removal is
// a Money-trail row: audit `held_removed` (who, which lines, the amount taken off the bill).
import { SnapshotBillingSchema, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;
let desk: Who;
let desk2: Who;
let tablet: Who;

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  return SnapshotBillingSchema.parse({ ...pk.settings, payment_modes: [cash], jurisdiction: pk.jurisdiction, tax_profiles: [] });
}
const menu = (): BranchConfig => ({ ...voidsMenu(), billing: billingDoc() });

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  desk = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 1'));
  desk2 = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
  tablet = signIn(hub, STAFF.manager);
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
type View = { lines: Array<{ order_item_id: string }>; totals_by_mode: Array<{ mode_id: string; total_minor: number }> };
const cashTotal = (v: View) => v.totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor;
const parts = () => hub.deps.db.prepare(`SELECT order_item_id FROM order_lines WHERE order_id = 'NAAN_ROUND' AND parent_order_item_id IS NULL ORDER BY order_item_id`).pluck().all() as string[];
const lastSeq = () => hub.deps.db.prepare('SELECT MAX(seq) FROM events').pluck().get() as number;

/** T5 with a Karahi round on the floor, then 4 Naan held; the bill before and with the held round. */
async function t8(): Promise<{ seating_id: string; before: number; withHeld: number }> {
  const seating_id = 'SEAT_T8';
  openSeating(hub, { table_id: VX.tables.T5, seating_id });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'KARAHI_1', item_id: FX.piece, quantity: 1 }] });
  const before = cashTotal(await read<View>(desk, `/queries/bill?seating_id=${seating_id}`));
  ok(await post(hub, tablet, 'submit-order', 'SubmitOrder', { order_id: 'NAAN_ROUND', order_type: 'dine_in', table_id: VX.tables.T5, seating_id, hold: true, lines: [{ order_item_id: 'NAAN_4', item_id: FX.naan, quantity: 4 }] }));
  const withHeld = cashTotal(await read<View>(desk, `/queries/bill?seating_id=${seating_id}`));
  return { seating_id, before, withHeld };
}
const startPaying = async (who: Who, seating_id: string): Promise<string> => ok(await post(hub, who, 'start-paying', 'StartPaying', { bill_ref: { seating_id } })).result!['bill_id'] as string;
const removeAtPay = (who: Who, seating_id: string, bill_id: string) =>
  post(hub, who, 'remove-items', 'RemoveItems', { order_id: 'NAAN_ROUND', seating_id, at_pay: { bill_id }, lines: parts().map((order_item_id) => ({ order_item_id })) });

describe('[05 v1.0.72 QA14-12] Remove from bill at pay (02b RemoveItems at_pay, lead Option 1)', () => {
  it('the hold’s cashier removes the held round: the bill drops back by exactly the held lines; one `held_removed` trail row (who, lines, amount)', async () => {
    await start();
    const t = await t8();
    const bill_id = await startPaying(desk, t.seating_id);
    const held = parts();
    const r = ok(await removeAtPay(desk, t.seating_id, bill_id));
    expect((r.result!['removed'] as unknown[]).length).toBe(4);
    const v = await read<View>(desk, `/queries/bill?bill_id=${bill_id}`);
    expect(v.lines.some((l) => l.order_item_id.startsWith('NAAN_4'))).toBe(false);
    expect(cashTotal(v)).toBe(t.before);
    // the trail row: audit `held_removed`, the bill as subject, actor the holder, the amount = what left the bill
    const rows = (await read<{ entries: Array<{ action: string; subject_type: string; subject_id: string; actor_staff_id: string; amount_minor: number; detail_json: string }> }>(desk, `/queries/audit-log?from=${hub.clock.branchNow() - 86_400_000}&to=${hub.clock.branchNow() + 1}`)).entries.filter((e) => e.action === 'held_removed');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ subject_type: 'bill', subject_id: bill_id, actor_staff_id: STAFF.manager, amount_minor: t.withHeld - t.before });
    const d = JSON.parse(rows[0]!.detail_json) as { order_id: string; lines: Array<{ order_item_id: string; units: number }> };
    expect(d.order_id).toBe('NAAN_ROUND');
    expect(d.lines.map((l) => l.order_item_id).sort()).toEqual(held);
    expect(d.lines.reduce((a, l) => a + l.units, 0)).toBe(4);
  });

  // ⚠️ 05 v1.0.73 QA15-17 (MINOR): DR-0001's "Comps, voids, reopens" had no row for the held rounds removed at pay
  it('[05 v1.0.73 QA15-17] the X (and so the Z) names the held rounds removed at pay: held_removed { count 1, the amount }; absent before', async () => {
    await start();
    const t = await t8();
    const bill_id = await startPaying(desk, t.seating_id);
    expect((await read<{ report: { held_removed?: unknown } }>(desk, '/queries/x-report')).report.held_removed).toBeUndefined();
    ok(await removeAtPay(desk, t.seating_id, bill_id));
    expect((await read<{ report: { held_removed?: unknown } }>(desk, '/queries/x-report')).report.held_removed).toEqual({ count: 1, value_minor: t.withHeld - t.before });
  });

  it('the race: the waiter sent the round meanwhile → 409 ITEM_WRONG_STAGE { stage: "sent" }, nothing written, the bill keeps the naan', async () => {
    await start();
    const t = await t8();
    const bill_id = await startPaying(desk, t.seating_id);
    ok(await post(hub, tablet, 'send-held-order', 'SendHeldOrder', { order_id: 'NAAN_ROUND' }));
    const seq = lastSeq();
    const r = await removeAtPay(desk, t.seating_id, bill_id);
    expect(r.status).toBe(409);
    expect(r.error).toMatchObject({ code: 'ITEM_WRONG_STAGE', details: { stage: 'sent' } });
    expect(lastSeq()).toBe(seq);
    expect(cashTotal(await read<View>(desk, `/queries/bill?bill_id=${bill_id}`))).toBe(t.withHeld);
  });

  it('a non-holder is refused: another counter while the hold is live → 409 BILL_HELD_ELSEWHERE; no hold of the caller → 403 PERMISSION_DENIED not_holder; nothing written', async () => {
    await start();
    const t = await t8();
    const bill_id = await startPaying(desk, t.seating_id);
    const seq = lastSeq();
    const other = await removeAtPay(desk2, t.seating_id, bill_id);
    expect(other.status).toBe(409);
    expect(other.error).toMatchObject({ code: 'BILL_HELD_ELSEWHERE' });
    ok(await post(hub, desk, 'stop-paying', 'StopPaying', { bill_id }));
    const none = await removeAtPay(desk2, t.seating_id, bill_id);
    expect(none.status).toBe(403);
    expect(none.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'not_holder' } });
    expect(lastSeq()).toBe(seq);
    expect(cashTotal(await read<View>(desk, `/queries/bill?bill_id=${bill_id}`))).toBe(t.withHeld);
  });

  it('only held lines of that bill: a sent round of the same bill (not held) → 409 ITEM_WRONG_STAGE sent; a bill of another table → 409 BILL_NOT_OPEN', async () => {
    await start();
    const t = await t8();
    const bill_id = await startPaying(desk, t.seating_id);
    const karahi = await post(hub, desk, 'remove-items', 'RemoveItems', { order_id: (hub.deps.db.prepare(`SELECT order_id FROM order_lines WHERE order_item_id = 'KARAHI_1'`).pluck().get() as string), seating_id: t.seating_id, at_pay: { bill_id }, lines: [{ order_item_id: 'KARAHI_1' }] });
    expect(karahi.status).toBe(409);
    expect(karahi.error).toMatchObject({ code: 'ITEM_WRONG_STAGE', details: { stage: 'sent' } });
    const wrong = await post(hub, desk, 'remove-items', 'RemoveItems', { order_id: 'NAAN_ROUND', seating_id: t.seating_id, at_pay: { bill_id: 'NO_SUCH_BILL' }, lines: parts().map((order_item_id) => ({ order_item_id })) });
    expect(wrong.status).toBe(409);
    expect(wrong.error).toMatchObject({ code: 'BILL_NOT_OPEN' });
  });

  it('the waiter’s tablet: the seating’s orders read names the round removed at the counter (`held_removed`: 4 units) — "4 items removed at the counter" on that table', async () => {
    await start();
    const t = await t8();
    const bill_id = await startPaying(desk, t.seating_id);
    type SO = { orders: Array<{ order_id: string; held_removed?: number }> };
    const before = (await read<SO>(tablet, `/queries/seating-orders?seating_id=${t.seating_id}`)).orders.find((o) => o.order_id === 'NAAN_ROUND')!;
    expect(before.held_removed ?? 0).toBe(0);
    ok(await removeAtPay(desk, t.seating_id, bill_id));
    const after = (await read<SO>(tablet, `/queries/seating-orders?seating_id=${t.seating_id}`)).orders.find((o) => o.order_id === 'NAAN_ROUND')!;
    expect(after.held_removed).toBe(4);
  });
});
