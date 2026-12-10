import { expect, test } from '@playwright/test';
import { itemId, STATIONS, tableId } from './02-dine-fixture';
import { kdsRow } from './helpers/dine-ui';
import { goldenService, g, sana, bilal, kashif, imranOnPhone, minutes, screens } from './02-golden-service-shared';
// THE GOLDEN SERVICE · chunk g: golden 29 (QA19). The story, the rules and every helper are 02-golden-service-shared.ts's;
// the chunk rules are chunk a–f's header (02-golden-service-f.spec.ts). This chunk boots its OWN fresh dine-in hub.
// FAIL FIRST: `GD_QA19_FAIL_FIRST=1` marks each QA19 step as expected to fail (the base); the plain run is the gate.

goldenService();
/** this chunk's own order numbers (its hub is its own) */
let seq = 0;

const QA19_FAIL_FIRST = process.env['GD_QA19_FAIL_FIRST'] === '1';
const M = 60_000;
const CHICKEN = 'Chicken Karahi — Half';

// ⚠️ QA19-3 (MAJOR), 03a v1.2.21 WT-1 (lead ruling 10 Dec 2026): a Done on the Karahi's kitchen screen frees a unit and the
// takeaway menu tile's "N min" drops within 5 s, with no send in between, to the time the cart quotes for the same item.
// Before v1.2.21 stations-live read the stored bookings of the waiting karahis (kept until the next send re-planned
// them) while the cart re-placed them first: the tile only followed the clock until someone sent an order.
test('[golden service 29 · QA19-3] the Karahi busy, a karahi Done on the kitchen screen: the takeaway tile drops within 5 s with no send, to the cart time', async ({ request }) => {
  test.fail(QA19_FAIL_FIRST, 'QA19-3: fails on the base (fail first)');
  const karahi = STATIONS.karahi.station_id;
  const imran = imranOnPhone();
  const cap = await imran.command(request, 'SetStationCapacity', { station_id: karahi, capacity_override: 2, reason: 'manager' });
  expect(cap.status, JSON.stringify(cap.body)).toBe(200);
  const dine = async (table: string, items: string[]): Promise<{ table: string; order_id: string; ids: string[] }> => {
    seq += 1;
    const order_id = `GS-QA19-${table}-${process.pid}-${seq}`;
    const lines = items.map((n, i) => ({ order_item_id: `${order_id}-${i}`, item_id: itemId(n), quantity: 1 }));
    const r = await bilal.command(request, 'SubmitOrder', { order_id, order_type: 'dine_in', open_table: { table_id: tableId(table), party_size: 2 }, lines });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return { table, order_id, ids: lines.map((l) => l.order_item_id) };
  };
  const line = (id: string) => g.state().lines[id]!;
  const counter = screens['counter1']!.page;
  await counter.evaluate(() => (window.location.hash = '#/takeaway'));
  const tile = counter.locator(`.mi[aria-label="${CHICKEN}"]`);
  const tileMin = async (): Promise<number> => Number(/(\d+) min/.exec(await tile.innerText())?.[1] ?? NaN);
  const cartMin = async (): Promise<number> => {
    const draft = { order_type: 'takeaway', lines: [{ key: 'K', item_id: itemId(CHICKEN), quantity: 1 }] };
    const p = await sana.query<{ lines: Array<{ ready_ms: number }> }>(request, `eta-preview?draft=${encodeURIComponent(JSON.stringify(draft))}`);
    return Math.ceil((p.lines[0]!.ready_ms - g.now()) / M);
  };

  const kitchen = async (type: 'StartItem', id: string): Promise<void> => {
    const r = await kashif.command(request, type, { order_item_id: id });
    expect(r.status, `${type} ${id}: ${JSON.stringify(r.body)}`).toBe(200);
  };
  const MUTTON = 'Mutton Karahi — Half';

  // 1. a busy Karahi (two slots) through the evening: tables order karahis, some with a mutton (28 min) that the
  //    chicken (20 min) finishes with, some with kebabs; T1's chicken fired long ago and nobody has started it
  const t1 = await dine('T1', [CHICKEN, 'Seekh Kabab ×6']);
  await minutes(3);
  await minutes(4);
  await minutes(4);
  const t2 = await dine('T2', [CHICKEN, MUTTON, 'Fresh Lime']);
  await minutes(3);
  await dine('T3', [CHICKEN, MUTTON]);
  await dine('T4', [CHICKEN, 'Malai Boti']);
  await minutes(2);
  await dine('T5', [CHICKEN]);
  await minutes(4);
  await dine('T6', [CHICKEN, MUTTON]);
  await minutes(2);
  await minutes(3);
  // 2. T1's chicken goes on the fire at last; T7 orders; T2's mutton goes on the fire
  await kitchen('StartItem', t1.ids[0]!);
  await minutes(2);
  await dine('T7', [CHICKEN]);
  await kitchen('StartItem', t2.ids[1]!);
  await counter.waitForTimeout(1_500);
  const cartBefore = await cartMin();
  await expect.poll(tileMin, { timeout: 5_000, message: 'the tile and the cart agree before the Done' }).toBe(cartBefore);
  const before = await tileMin();

  // 3. T1's chicken Done on the Karahi's kitchen screen: a slot frees. No send.
  const kds = screens['kds:karahi']!.page;
  const row = kdsRow(kds, 'T1', CHICKEN).first();
  await expect(row.locator('.btn--done')).toBeVisible({ timeout: 15_000 });
  await row.locator('.btn--done').click();
  const confirm = row.locator('.btn--confirm');
  if (await confirm.waitFor({ state: 'visible', timeout: 1_500 }).then(() => true, () => false)) await confirm.click();
  await expect.poll(() => line(t1.ids[0]!).stage, { timeout: 5_000, message: 'Done on the kitchen screen' }).toBe('done');
  // the next pass of the kitchen (the fires tick) fills the freed slot; the cart quotes it
  await expect.poll(cartMin, { timeout: 5_000, message: 'the cart quotes the freed slot' }).toBeLessThan(before);
  const cart = await cartMin();
  await expect.poll(tileMin, { timeout: 5_000, message: `QA19-3: the tile drops within 5 s with no send (was ${before} min, the cart says ${cart})` }).toBe(cart);

  // the Karahi back to its own capacity; everything cooked
  expect((await imran.command(request, 'SetStationCapacity', { station_id: karahi, capacity_override: null, reason: 'manager' })).status).toBe(200);
});
