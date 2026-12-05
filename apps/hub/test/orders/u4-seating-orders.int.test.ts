// ⚠️ 02b v1.0.44 (dine-in U4): DN-B33 — a held round carries no kitchen time on `seating-orders` (GAPS DN-G25);
// DN-B37 — `seating-orders.split_off` names the seatings split off from this one that 02a v1.1.13 TQ1-6 accepts as a
// split-back target (QA D1-4; 02a v1.1.16 DN-30). Real commands through the routes (the billing harness).
import { SnapshotBillingSchema, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import { SPLIT_OFF_SQL } from '../../src/orders/queries/seating-orders';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, FX, openSeating, post, signIn, STAFF, startBilling, VX, type Reply, type Who } from '../billing/fixtures';

let hub: TestHub;
let tablet: Who;

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  return SnapshotBillingSchema.parse({ ...pk.settings, payment_modes: [pk.settings.payment_modes[0]!], jurisdiction: pk.jurisdiction, tax_profiles: [] });
}
const menu = (): BranchConfig => ({ ...voidsMenu(), billing: billingDoc() });

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000 } });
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
type Body = { orders: Array<{ order_id: string; held: boolean; promise_ms: number | null }>; split_off: Array<{ seating_id: string; table_id: string }> };
async function orders(seating_id: string): Promise<Body> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/seating-orders?seating_id=${seating_id}`, headers: { authorization: `Bearer ${tablet.token}`, 'x-session-token': tablet.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: Body }).data;
}
const round = (seating_id: string, order_id: string, line: string, item = FX.piece) =>
  appendOrder(hub, { order_type: 'dine_in', seating_id, order_id, placed_by: STAFF.manager, lines: [{ order_item_id: line, item_id: item, quantity: 1 }] });

describe('[02b v1.0.44 DN-B33] a held round has no kitchen time', () => {
  it('the held naan round reads promise_ms null, the karahi round keeps its promise; after SendHeldOrder it has one', async () => {
    await start();
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_F1', holder_staff_id: STAFF.manager });
    round('SEAT_F1', 'KARAHI', 'K1');
    ok(await post(hub, tablet, 'submit-order', 'SubmitOrder', { order_id: 'NAAN', order_type: 'dine_in', table_id: VX.tables.T5, seating_id: 'SEAT_F1', hold: true, bill_order_id: 'KARAHI', lines: [{ order_item_id: 'N1', item_id: FX.naan, quantity: 4 }] }));
    let body = await orders('SEAT_F1');
    const held = body.orders.find((o) => o.order_id === 'NAAN')!;
    expect(held.held).toBe(true);
    expect(held.promise_ms).toBeNull();
    expect(body.orders.find((o) => o.order_id === 'KARAHI')!.promise_ms).not.toBeNull();
    // review H-4: no accept-time is stored for a held round; after Send naan the time is the engine's plan made at the
    // send (30 minutes later here), never the stale accept time
    expect(hub.deps.db.prepare("SELECT ready_at_ms FROM orders WHERE order_id = 'NAAN'").pluck().get()).toBeNull();
    hub.clock.advance(30 * 60_000);
    const sentAt = hub.clock.branchNow();
    ok(await post(hub, tablet, 'send-held-order', 'SendHeldOrder', { order_id: 'NAAN' }));
    body = await orders('SEAT_F1');
    expect(body.orders.find((o) => o.order_id === 'NAAN')).toMatchObject({ held: false });
    expect(body.orders.find((o) => o.order_id === 'NAAN')!.promise_ms).toBeGreaterThanOrEqual(sentAt);
  });
});

describe('[02b v1.0.44 DN-B37] seating-orders.split_off', () => {
  it('T7 + T4 joined, split T4 back with round 1 → T7 lists T4\'s seating; it takes round 2 (TQ1-6); unrelated and paid-off seatings are not listed; 5 statements', async () => {
    await start();
    const T7 = VX.tables.T7;
    const T4 = VX.tables.T4;
    openSeating(hub, { table_id: T7, seating_id: 'SEAT_7', holder_staff_id: STAFF.manager });
    round('SEAT_7', 'R1', 'L1');
    round('SEAT_7', 'R2', 'L2');
    round('SEAT_7', 'R3', 'L3');
    expect((await orders('SEAT_7')).split_off).toEqual([]);

    const split = ok(await post(hub, tablet, 'split-seating', 'SplitSeating', { from_table_id: T7, seating_id: 'SEAT_7', to_table_id: T4, order_ids: ['R1'] }));
    const s4 = split.result!['new_seating_id'] as string;
    expect((await orders('SEAT_7')).split_off).toEqual([{ seating_id: s4, table_id: T4 }]);

    // an unrelated open seating of the same holder is not listed
    openSeating(hub, { table_id: VX.tables.T6, seating_id: 'SEAT_6', holder_staff_id: STAFF.manager });
    round('SEAT_6', 'R6', 'L6');
    expect((await orders('SEAT_7')).split_off).toEqual([{ seating_id: s4, table_id: T4 }]);

    // the listed target is the one the hub takes: round 2 moves into T4's seating, still one entry
    ok(await post(hub, tablet, 'split-seating', 'SplitSeating', { from_table_id: T7, seating_id: 'SEAT_7', to_table_id: T4, order_ids: ['R2'] }));
    expect((await orders(s4)).orders.map((o) => o.order_id).sort()).toEqual(['R1', 'R2']);
    expect((await orders('SEAT_7')).split_off).toEqual([{ seating_id: s4, table_id: T4 }]);

    // statements: ordersOf, seatingTotals, the comp requests, not-printed, split_off
    const counter = statementCounter(hub.deps.readDb);
    counter.reset();
    await orders('SEAT_7');
    expect(counter.count).toBe(5);
  });
});

describe('[02b v1.0.44 DN-B37] split_off is bounded to the events since the seating opened (owner 2026-12-05, review H-10)', () => {
  it('600 old lock touches on T7 before SEAT_7 opened: the answer is unchanged and the read takes only the seq range after them', async () => {
    await start();
    const T7 = VX.tables.T7;
    const T4 = VX.tables.T4;
    // old days on T7's stream (an order screen open for hours touches the lock about once a minute)
    const old = hub.clock.branchNow();
    hub.deps.writer.run((tx) =>
      tx.append(
        Array.from({ length: 600 }, (_, k) => ({
          stream_type: 'table' as const,
          stream_id: T7,
          event_type: 'TableLockTouched',
          schema_version: 1,
          payload: { table_id: T7, seating_id: `SEAT_OLD_${k}` },
          occurred_at: old,
          actor_id: STAFF.manager,
          device_id: 'DEV_OLD',
        })),
      ),
    );
    const lastOld = hub.deps.db.prepare("SELECT MAX(seq) FROM events WHERE stream_type = 'table' AND stream_id = ?").pluck().get(T7) as number;
    hub.clock.advance(24 * 3_600_000);
    tablet = signIn(hub, STAFF.manager);
    openSeating(hub, { table_id: T7, seating_id: 'SEAT_7', holder_staff_id: STAFF.manager });
    round('SEAT_7', 'R1', 'L1');
    round('SEAT_7', 'R2', 'L2');
    const split = ok(await post(hub, tablet, 'split-seating', 'SplitSeating', { from_table_id: T7, seating_id: 'SEAT_7', to_table_id: T4, order_ids: ['R1'] }));
    expect((await orders('SEAT_7')).split_off).toEqual([{ seating_id: split.result!['new_seating_id'] as string, table_id: T4 }]);

    // the lower bound is the last event before SEAT_7 opened; the main read is a seq range on events_stream
    const bound = hub.deps.db
      .prepare("SELECT seq FROM events WHERE stream_type = 'table' AND stream_id = ? AND recorded_at < (SELECT opened_at FROM seatings WHERE seating_id = 'SEAT_7') ORDER BY seq DESC LIMIT 1")
      .pluck()
      .get(T7);
    expect(bound).toBe(lastOld);
    const plan = (hub.deps.db.prepare(`EXPLAIN QUERY PLAN ${SPLIT_OFF_SQL()}`).all({ from: 'SEAT_7' }) as Array<{ detail: string }>).map((r) => r.detail);
    expect(plan.some((d) => /USING (COVERING )?INDEX events_stream \(stream_type=\? AND stream_id=\? AND seq>\?\)/.test(d))).toBe(true);
    expect(plan.some((d) => /SCAN e\b/.test(d))).toBe(false);
  });
});
