// ⚠️ 02b v1.0.45 DN-B38 / 02a v1.1.17 DN-32 (dine-in QA2 D2-7 / D2-8): a held round knows whether it is "naan after
// karahi" (SubmitOrder { hold, after_karahi } → OrderHeld { after: 'karahi' } → seating-orders `held_after`); the tile
// says "Naan waiting" only for those (`naan_held_orders`), and "Eating · Held" (`held_only`) when every live not-held
// food order is served. Real commands through the routes (the billing harness).
import { SnapshotBillingSchema, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, FX, openSeating, post, sendToKitchen, signIn, STAFF, startBilling, VX, type Reply, type Who } from '../billing/fixtures';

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
async function get<T>(url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${tablet.token}`, 'x-session-token': tablet.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}
type Orders = { orders: Array<{ order_id: string; held: boolean; held_after: 'karahi' | null }> };
type Tile = { table_id: string; held_orders: number; held_only: boolean; naan_held_orders: number };
async function tileOf(table_id: string): Promise<Tile> {
  const map = await get<{ floors: Array<{ zones: Array<{ tables: Tile[] }> }> }>('/queries/table-map');
  return map.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)).find((t) => t.table_id === table_id)!;
}
const held = (order_id: string, line: string, after: boolean) =>
  post(hub, tablet, 'submit-order', 'SubmitOrder', { order_id, order_type: 'dine_in', table_id: VX.tables.T5, seating_id: 'SEAT_F1', hold: true, ...(after ? { after_karahi: true } : {}), bill_order_id: 'KARAHI', lines: [{ order_item_id: line, item_id: FX.naan, quantity: 2 }] });

describe('[02b v1.0.45 DN-B38] [02a v1.1.17 DN-32] held_after, naan_held_orders, held_only', () => {
  it('a naan-after-karahi round is marked, a plain held round is not; the tile counts only the naan round; after_karahi without hold is refused', async () => {
    await start();
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_F1', holder_staff_id: STAFF.manager });
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_F1', order_id: 'KARAHI', placed_by: STAFF.manager, lines: [{ order_item_id: 'K1', item_id: FX.piece, quantity: 1 }] });
    ok(await held('NAAN', 'N1', true));
    ok(await held('KHEER', 'H1', false));
    const body = await get<Orders>('/queries/seating-orders?seating_id=SEAT_F1');
    expect(body.orders.map((o) => [o.order_id, o.held, o.held_after]).sort()).toEqual([
      ['KARAHI', false, null],
      ['KHEER', true, null],
      ['NAAN', true, 'karahi'],
    ]);
    const tile = await tileOf(VX.tables.T5);
    expect(tile).toMatchObject({ held_orders: 2, naan_held_orders: 1, held_only: false });
    const bad = await post(hub, tablet, 'submit-order', 'SubmitOrder', { order_id: 'X', order_type: 'dine_in', table_id: VX.tables.T5, seating_id: 'SEAT_F1', after_karahi: true, lines: [{ order_item_id: 'X1', item_id: FX.naan, quantity: 1 }] });
    expect(bad.status).toBe(400);
  });

  it('every live not-held food order served, a held round waiting → held_only (the tile says Eating · Held)', async () => {
    await start();
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_F1', holder_staff_id: STAFF.manager });
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_F1', order_id: 'KARAHI', placed_by: STAFF.manager, lines: [{ order_item_id: 'K1', item_id: FX.piece, quantity: 1 }] });
    ok(await held('KHEER', 'H1', false));
    expect(await tileOf(VX.tables.T5)).toMatchObject({ held_only: false });
    sendToKitchen(hub);
    ok(await post(hub, tablet, 'mark-served', 'MarkServed', { lines: [{ order_id: 'KARAHI', order_item_ids: ['K1'] }] }));
    expect(await tileOf(VX.tables.T5)).toMatchObject({ held_orders: 1, naan_held_orders: 0, held_only: true });
  });

  // ⚠️ 02b v1.0.46 DN-B49 (QA12-6, found by the QA12 build shots): a billed round reads held = false (S6b), so the reads
  // say which held rounds the bill's Paid fired: held_paid 'after_karahi' / 'plain'; a round sent by hand → null
  it('[02b v1.0.46 DN-B49] held_paid: a naan-after-karahi round and a plain held round billed → after_karahi / plain; sent by hand or never held → null', async () => {
    await start();
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_F1', holder_staff_id: STAFF.manager });
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_F1', order_id: 'KARAHI', placed_by: STAFF.manager, lines: [{ order_item_id: 'K1', item_id: FX.piece, quantity: 1 }] });
    ok(await held('NAAN', 'N1', true));
    ok(await held('KHEER', 'H1', false));
    ok(await held('RAITA', 'R1', false));
    ok(await post(hub, tablet, 'send-held-order', 'SendHeldOrder', { order_id: 'RAITA' }));
    type Paid = { orders: Array<{ order_id: string; held: boolean; held_after: 'karahi' | null; held_paid?: 'after_karahi' | 'plain' | null }> };
    const before = await get<Paid>('/queries/seating-orders?seating_id=SEAT_F1');
    expect(before.orders.map((o) => [o.order_id, o.held_paid]).sort()).toEqual([
      ['KARAHI', null],
      ['KHEER', null],
      ['NAAN', null],
      ['RAITA', null],
    ]);
    // the bill's Paid stamps billed_at on every order of the bill (05 CloseSplit); the read is what this test checks
    hub.deps.db.prepare("UPDATE orders SET billed_at = 1 WHERE order_id IN ('KARAHI', 'NAAN', 'KHEER', 'RAITA')").run();
    const after = await get<Paid>('/queries/seating-orders?seating_id=SEAT_F1');
    expect(after.orders.map((o) => [o.order_id, o.held, o.held_after, o.held_paid]).sort()).toEqual([
      ['KARAHI', false, null, null],
      ['KHEER', false, null, 'plain'],
      ['NAAN', false, null, 'after_karahi'],
      ['RAITA', false, null, null],
    ]);
  });
});
