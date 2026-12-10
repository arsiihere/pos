// ⚠️ 02b v1.0.45 DN-B40 / DN-B39 / DN-B41, 03a v1.2.18 LN-7, 02a v1.1.17 DN-34 (QA2 D2-9; lane lead H-4, H-13): a sent
// held round's promise is planned at the send by the accept plan's calculation and written into HeldOrderSent; the
// orders projection stores it as ready_at_ms, the engine as every group's P and the order's promise, seating-orders
// reads it, and the tile's "Food together at" equals the sheet's (one @pos/domain foodTogetherAt over one per-round
// promise).
import { nextFoodAt } from '@pos/domain';
import { SnapshotBillingSchema, type BranchConfig, type SnapshotBilling } from '@pos/events';
import type { EngineState } from '@pos/engine';
import { afterEach, describe, expect, it } from 'vitest';
import { currentDirectory } from '../../src/auth/guards';
import { hubBilling } from '../../src/billing/defaults';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { tableMapBody } from '../../src/tables/queries';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, FX, openSeating, post, signIn, STAFF, startBilling, VX, type Reply, type Who } from '../billing/fixtures';
import { fireLines, pairKds } from '../kds/fixtures';

let hub: TestHub;
let tablet: Who;

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  return SnapshotBillingSchema.parse({ ...pk.settings, payment_modes: [pk.settings.payment_modes[0]!], jurisdiction: pk.jurisdiction, tax_profiles: [] });
}
const menu = (): BranchConfig => ({ ...voidsMenu(), billing: billingDoc() });

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
type Line = { is_food: boolean; line_kind: string; served_at: number | null; live_units: number; stage: string | null };
type Round = { order_id: string; held: boolean; billed: boolean; cancelled: boolean; promise_ms: number | null; in_flight: boolean; lines: Line[] };
async function rounds(seating_id: string): Promise<Round[]> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/seating-orders?seating_id=${seating_id}`, headers: { authorization: `Bearer ${tablet.token}`, 'x-session-token': tablet.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: { orders: Round[] } }).data.orders;
}
const engine = (): EngineState => hub.deps.state.get() as EngineState;
const engineStation = (): string => Object.keys(engine().stations)[0]!;
const readyAt = (order_id: string): number | null => hub.deps.db.prepare('SELECT ready_at_ms FROM orders WHERE order_id = ?').pluck().get(order_id) as number | null;
const tileOf = (table_id: string) => {
  const body = tableMapBody(hub.deps.db, { staffId: STAFF.manager, deviceId: null }, { asOfSeq: 0, directory: currentDirectory(hub.app), engine: { state: engine(), now: hub.clock.branchNow() } });
  for (const f of body.floors) for (const z of f.zones) for (const t of z.tables) if (t.table_id === table_id) return t;
  throw new Error(`no tile ${table_id}`);
};
/** ⚠️ 02a v1.1.29 DN-87 (QA21-14): "Next food at" from seating-orders, through the one @pos/domain function (food still to cook) */
const sheetTogether = (rs: Round[]): number | null =>
  nextFoodAt(rs.map((r) => ({ ...r, cooking: r.lines.some((l) => l.is_food && l.line_kind !== 'deal' && l.served_at === null && l.live_units > 0 && (l.stage === 'added' || l.stage === 'cooking')) })));

describe('[02b v1.0.45 DN-B40] SendHeldOrder records the round\'s promise planned at the send', () => {
  it('[02b v1.0.45 DN-B40 / 03a v1.2.18 LN-7] HeldOrderSent.promise_ms = orders.ready_at_ms = seating-orders promise = the engine\'s P; tile next_promise_ms = the sheet\'s foodTogetherAt', async () => {
    hub = await startBilling({ open: false });
    openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000 } });
    tablet = signIn(hub, STAFF.manager);
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_F1', holder_staff_id: STAFF.manager });
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_F1', order_id: 'KARAHI', placed_by: STAFF.manager, lines: [{ order_item_id: 'K1', item_id: FX.piece, quantity: 1 }] });
    ok(await post(hub, tablet, 'submit-order', 'SubmitOrder', { order_id: 'NAAN', order_type: 'dine_in', table_id: VX.tables.T5, seating_id: 'SEAT_F1', hold: true, bill_order_id: 'KARAHI', lines: [{ order_item_id: 'N1', item_id: FX.naan, quantity: 4 }] }));
    expect(readyAt('NAAN')).toBeNull();
    // before the send: the held round is not in "Food together at" (tile = sheet = the karahi's promise)
    let rs = await rounds('SEAT_F1');
    expect(tileOf(VX.tables.T5).next_promise_ms).toBe(sheetTogether(rs));
    expect(sheetTogether(rs)).toBe(readyAt('KARAHI'));

    hub.clock.advance(30 * 60_000);
    const sentAt = hub.clock.branchNow();
    ok(await post(hub, tablet, 'send-held-order', 'SendHeldOrder', { order_id: 'NAAN' }));
    const sent = hub.deps.db.prepare("SELECT payload FROM events WHERE event_type = 'HeldOrderSent' AND stream_id = 'NAAN'").pluck().get() as string;
    const P = (JSON.parse(sent) as { promise_ms?: number }).promise_ms!;
    expect(P).toBeGreaterThan(sentAt); // planned at the send, not the stale accept time
    expect(readyAt('NAAN')).toBe(P);
    const order = engine().orders.NAAN!;
    expect(order.promise_ms).toBe(P);
    for (const g of Object.values(order.groups)) expect(g.promise_ms).toBe(P);
    // the same rule as the accept promise: the planned land (T) + the dine-in padding
    const T = Math.max(...Object.values(order.groups).map((g) => g.target_land_ms));
    for (const id of order.line_ids) expect(engine().lines[id]!.booked!.end + engine().lines[id]!.carry_ms).toBeLessThanOrEqual(P);
    expect(P).toBeGreaterThanOrEqual(T);

    rs = await rounds('SEAT_F1');
    expect(rs.find((r) => r.order_id === 'NAAN')).toMatchObject({ held: false, promise_ms: P });
    // one promise everywhere: the tile's "Food together at" = the sheet's
    expect(tileOf(VX.tables.T5).next_promise_ms).toBe(sheetTogether(rs));
    expect(sheetTogether(rs)).toBe(Math.min(P, readyAt('KARAHI')!)); // ⚠️ 02a v1.1.29 DN-87: the earliest owed
  });

  it('[02b v1.0.45 DN-B41] seating-orders carries in_flight per round: false before the fire, true once fired and not done', async () => {
    hub = await startBilling({ open: false });
    openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000 } });
    tablet = signIn(hub, STAFF.manager);
    pairKds(hub, { stationId: engineStation() }); // a screen: the fired line stays in flight (not counter-only)
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_F1', holder_staff_id: STAFF.manager });
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_F1', order_id: 'KARAHI', placed_by: STAFF.manager, lines: [{ order_item_id: 'K1', item_id: FX.piece, quantity: 1 }] });
    ok(await post(hub, tablet, 'submit-order', 'SubmitOrder', { order_id: 'NAAN', order_type: 'dine_in', table_id: VX.tables.T5, seating_id: 'SEAT_F1', hold: true, bill_order_id: 'KARAHI', lines: [{ order_item_id: 'N1', item_id: FX.naan, quantity: 1 }] }));
    const flight = async (): Promise<Record<string, boolean>> => Object.fromEntries((await rounds('SEAT_F1')).map((r) => [r.order_id, r.in_flight]));
    expect(await flight()).toEqual({ KARAHI: false, NAAN: false }); // planned, not fired; held: never in flight
    fireLines(hub, engine().lines.K1!.station_id, ['K1']);
    expect(await flight()).toEqual({ KARAHI: true, NAAN: false });
  });
});
