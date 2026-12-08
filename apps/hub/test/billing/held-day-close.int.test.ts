// ⚠️ 05 v1.0.72 QA14-12 (owner ruling A, 8 Dec): T8's held 4 Naan were carried through the day close and charged on
// Day 2 with no prompt. The day close never carries (nor closes over) a held round: CarryOverOrders and the day-close
// guard answer `409 DAY_CLOSE_BLOCKED { reason: 'held_items', orders: [{ order_id, identifier, lines }], count }` until the
// desk chose Send now (02b SendHeldOrder) or Remove from bill (02b RemoveItems: the bill drops by the held lines).
import type { EngineState } from '@pos/engine';
import { SnapshotBillingSchema, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { billingDayCloseGuard } from '../../src/billing/lanes/day-close';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;
let desk: Who;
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
  desk = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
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
type View = { lines: Array<{ order_item_id: string; tags: string[] }>; totals_by_mode: Array<{ mode_id: string; total_minor: number }> };
const cashTotal = (v: View) => v.totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor;
const guard = () => billingDayCloseGuard(hub.deps.db, hub.deps.state.get() as EngineState);

/** T8 (here T5) with a Karahi round on the floor, then 4 Naan held; the bill before and with the held round. */
async function t8(): Promise<{ seating_id: string; first: string; before: number; withHeld: number }> {
  const seating_id = 'SEAT_T8';
  openSeating(hub, { table_id: VX.tables.T5, seating_id });
  const first = appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'KARAHI_1', item_id: FX.piece, quantity: 1 }] }).order_id;
  const before = cashTotal(await read<View>(desk, `/queries/bill?seating_id=${seating_id}`));
  ok(await post(hub, tablet, 'submit-order', 'SubmitOrder', { order_id: 'NAAN_ROUND', order_type: 'dine_in', table_id: VX.tables.T5, seating_id, hold: true, lines: [{ order_item_id: 'NAAN_4', item_id: FX.naan, quantity: 4 }] }));
  const withHeld = cashTotal(await read<View>(desk, `/queries/bill?seating_id=${seating_id}`));
  return { seating_id, first, before, withHeld };
}
const carry = (order_ids: string[]) => post(hub, desk, 'carry-over-orders', 'CarryOverOrders', { order_ids, reason_code: 'customer_will_pay_later' });

describe('[05 v1.0.72 QA14-12] the day close never carries a held round', () => {
  it('Carry of T8 with 4 held Naan → 409 DAY_CLOSE_BLOCKED held_items naming them; the close guard lists them too; nothing carried', async () => {
    await start();
    const t = await t8();
    expect(t.withHeld).toBeGreaterThan(t.before);
    const r = await carry([t.first, 'NAAN_ROUND']);
    expect(r.status).toBe(409);
    expect(r.error).toMatchObject({ code: 'DAY_CLOSE_BLOCKED', details: { reason: 'held_items', count: 1, orders: [{ order_id: 'NAAN_ROUND', lines: [{ units: 4 }] }] } });
    const d = (r.error as unknown as { details: { orders: Array<{ identifier: string; lines: Array<{ name: string }> }> } }).details;
    expect(d.orders[0]!.identifier).not.toBe('');
    expect(d.orders[0]!.lines[0]!.name).toBe('Naan');
    expect(hub.deps.db.prepare('SELECT carried_over FROM orders WHERE order_id = ?').pluck().get(t.first)).toBe(0);
    expect(guard()).toMatchObject({ code: 'DAY_CLOSE_BLOCKED', details: { reason: 'held_items', orders: [{ order_id: 'NAAN_ROUND' }] } });
  });

  // ⚠️ 05 v1.0.74 QA16-17 (MINOR): the checklist named T13's held round only after Carry was tapped — the X carries the
  // guard's own list (`held_orders`), so it is listed up front
  it('[05 v1.0.74 QA16-17] the X lists the held round before any Carry or Close (the guard\'s own list); none once sent', async () => {
    await start();
    await t8();
    const x = await read<{ held_orders: Array<{ order_id: string; identifier: string; lines: Array<{ name: string; units: number }> }> }>(desk, '/queries/x-report');
    expect(x.held_orders).toEqual([{ order_id: 'NAAN_ROUND', identifier: expect.any(String), lines: [{ name: 'Naan', units: 4 }] }]);
    expect(x.held_orders).toEqual((guard() as unknown as { details: { orders: unknown[] } }).details.orders);
    ok(await post(hub, desk, 'send-held-order', 'SendHeldOrder', { order_id: 'NAAN_ROUND' }));
    expect((await read<{ held_orders: unknown[] }>(desk, '/queries/x-report')).held_orders).toEqual([]);
  });

  it('Send now (SendHeldOrder) → nothing held: the carry goes through; the bill keeps its amount (the naan is sent, not dropped)', async () => {
    await start();
    const t = await t8();
    ok(await post(hub, tablet, 'send-held-order', 'SendHeldOrder', { order_id: 'NAAN_ROUND' }));
    expect(cashTotal(await read<View>(desk, `/queries/bill?seating_id=${t.seating_id}`))).toBe(t.withHeld);
    expect(guard()?.details['reason']).not.toBe('held_items');
    ok(await carry([t.first, 'NAAN_ROUND']));
  });

  it('Remove from bill (RemoveItems of the held round) → the bill drops back by the held lines (amount recalculated); the carry goes through', async () => {
    await start();
    const t = await t8();
    // the desk's Remove sends every live line of the round (a 4-unit piece line is four parts, 02b STAB-5)
    const parts = hub.deps.db.prepare(`SELECT order_item_id FROM order_lines WHERE order_id = 'NAAN_ROUND' AND parent_order_item_id IS NULL ORDER BY order_item_id`).pluck().all() as string[];
    expect(parts).toHaveLength(4);
    ok(await post(hub, desk, 'remove-items', 'RemoveItems', { order_id: 'NAAN_ROUND', seating_id: t.seating_id, lines: parts.map((order_item_id) => ({ order_item_id })) }));
    const v = await read<View>(desk, `/queries/bill?seating_id=${t.seating_id}`);
    expect(v.lines.some((l) => l.order_item_id.startsWith('NAAN_4'))).toBe(false);
    expect(cashTotal(v)).toBe(t.before);
    expect(guard()?.details['reason']).not.toBe('held_items');
    ok(await carry([t.first]));
  });
});
