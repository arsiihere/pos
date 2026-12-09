// ⚠️ 05 v1.0.76 QA17-19 (MAJOR, lead ruling 9 Dec 2026, the desk part): the day closed at 4:38 while Token 7 (2 Mutton
// Karahi Full, paid Rs 11,206) had never reached the kitchen, T2 was late, tokens were not handed over and a karahi
// was still cooking — with no warning. The X carries `kitchen_open` (additive, R29): paid lines not fired yet,
// cooking, done but not served / handed over, and late rounds — the checklist's "Kitchen still working".
import type { EngineState } from '@pos/engine';
import { afterEach, describe, expect, it } from 'vitest';
import type { TestHub } from '../helpers/test-hub';
import { append, closedSeating } from '../voids/fixtures';
import { appendOrder, FX, openSeating, sendToKitchen, signIn, startBilling, STAFF, takeawayOrder, VX, type Who } from './fixtures';

let hub: TestHub;
let manager: Who;

afterEach(async () => {
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

async function start(): Promise<void> {
  hub = await startBilling();
  manager = signIn(hub, STAFF.manager);
}
type KitchenOrder = { order_id: string; identifier: string; order_type: string; lines: Array<{ name: string; units: number }>; late_min?: number };
type KitchenOpen = { unfired_paid: KitchenOrder[]; cooking: KitchenOrder[]; waiting: KitchenOrder[]; late: KitchenOrder[] };
async function kitchen(): Promise<KitchenOpen> {
  const res = await hub.app.inject({ method: 'GET', url: '/queries/x-report', headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: { kitchen_open: KitchenOpen } }).data.kitchen_open;
}
const billed = (order_ids: string[]) => append(hub, [{ stream_type: 'order', stream_id: order_ids[0]!, event_type: 'OrdersBilled', payload: { order_ids, bill_id: `BILL_${order_ids[0]}` } }]);
const engine = () => hub.deps.state.get() as EngineState;
const ids = (l: KitchenOrder[]) => l.map((o) => o.order_id);

describe('[05 v1.0.76 QA17-19] the X lists the kitchen still working', () => {
  it('a paid takeaway never fired → unfired_paid (its lines by name); once fired → cooking; done → waiting (not handed over); an unpaid unfired order is not "paid, not fired"', async () => {
    await start();
    const paid = takeawayOrder(hub, { prefix: 'T7' });
    const unpaid = takeawayOrder(hub, { prefix: 'T8' });
    billed([paid.order_id]);
    expect(engine().lines[paid.line]!.fired_at).toBeNull();
    let k = await kitchen();
    expect(k.unfired_paid).toEqual([{ order_id: paid.order_id, identifier: expect.stringContaining(String(paid.token)), order_type: 'takeaway', lines: [{ name: 'Naan', units: 1 }] }]);
    expect(ids(k.unfired_paid)).not.toContain(unpaid.order_id);
    // fired → no longer "not fired"; it is cooking
    sendToKitchen(hub);
    k = await kitchen();
    expect(k.unfired_paid).toEqual([]);
    expect(ids(k.cooking)).toEqual(expect.arrayContaining([paid.order_id, unpaid.order_id]));
    // done → waiting to be handed over
    append(hub, [{ stream_type: 'order', stream_id: paid.order_id, event_type: 'ItemDone', payload: { order_item_id: paid.line, done_at: hub.clock.branchNow(), source: 'tap' } }]);
    k = await kitchen();
    expect(ids(k.cooking)).not.toContain(paid.order_id);
    expect(k.waiting.find((o) => o.order_id === paid.order_id)?.lines).toEqual([{ name: 'Naan', units: 1 }]);
  });

  it('a dine-in round past its promise with food in flight → late (minutes late); served food leaves every list', async () => {
    await start();
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_T2' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_T2', lines: [{ order_item_id: 'T2_K', item_id: FX.piece, quantity: 1 }] });
    sendToKitchen(hub);
    const promise = engine().orders[order_id]!.promise_ms;
    hub.clock.advance(Math.max(0, promise - hub.clock.branchNow()) + 17 * 60_000);
    const k = await kitchen();
    const late = k.late.find((o) => o.order_id === order_id);
    expect(late?.late_min).toBeGreaterThanOrEqual(17);
    expect(late?.order_type).toBe('dine_in');
  });

  it('a cleared table (its seating closed): its food leaves cooking / not served / late; paid food never fired stays listed', async () => {
    await start();
    const gone = closedSeating(hub, { prefix: 'GONE' });
    const paid = closedSeating(hub, { prefix: 'PAID' });
    billed([paid.order_id]);
    let k = await kitchen();
    expect(ids(k.unfired_paid), 'paid, never fired: listed even with the table cleared').toEqual([paid.order_id]);
    sendToKitchen(hub);
    hub.clock.advance(3 * 3_600_000);
    manager = signIn(hub, STAFF.manager);
    k = await kitchen();
    for (const list of [k.cooking, k.waiting, k.late]) expect(ids(list)).not.toContain(gone.order_id);
    expect(k).toEqual({ unfired_paid: [], cooking: [], waiting: [], late: [] });
  });

  it('nothing in the kitchen → four empty lists', async () => {
    await start();
    expect(await kitchen()).toEqual({ unfired_paid: [], cooking: [], waiting: [], late: [] });
  });
});
