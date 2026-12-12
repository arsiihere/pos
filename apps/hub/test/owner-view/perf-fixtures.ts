// 07 v0.9.3 §7.6 (P1, P2; plan 7.3): the seeded days the owner-view perf files time. No timing here: the same helpers
// are safe in any test. The trade is the billing perf file's (rush-close.perf.test.ts): takeaway naan orders placed
// with appendOrder, each paid and closed through the real commands (AddPayment + CloseSplit on its bill), so every
// owner read has real rows: invoices (read 3), order lines and invoice lines (reads 5–8), the X (read 2′).
import type { BillView } from '../../src/billing/queries/bill';
import { cryptoSecrets } from '../../src/lib/secrets';
import { appendOrder, drawerDevice, FX, post, signInOn, STAFF, type Reply, type Who } from '../billing/fixtures';
import type { TestHub } from '../helpers/test-hub';
import { closeDay, closeShift, openDay, startOwnerHub } from './fixtures';

const DAY = 86_400_000;
const GAP_MS = 25_000; // 2 000 orders ≈ 14 h of trade: the hour buckets fill

/** The owner test hub with real token secrets: the test generator repeats after 8 tokens, and a month of days pairs one
 *  drawer per day (as alerts/timed-tick.int.test.ts). */
export async function perfHub(): Promise<TestHub> {
  const hub = await startOwnerHub();
  (hub.deps as { secrets: typeof cryptoSecrets }).secrets = cryptoSecrets;
  return hub;
}

/** The cashier on a drawer kiosk of its own named `name` (a session does not outlive a day close: one per session). */
export function perfCashier(hub: TestHub, name: string): Who {
  return signInOn(hub, STAFF.cashier, drawerDevice(hub, name));
}

function ok(r: Reply, what: string): Reply {
  if (r.status !== 200) throw new Error(`${what}: ${JSON.stringify(r.error)}`);
  return r;
}

/** A drawer shift for `cashier`; its id. */
export async function openDrawerShift(hub: TestHub, cashier: Who): Promise<string> {
  const r = ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }), 'open shift');
  const opened = r.events.find((e) => e.event_type === 'ShiftOpened');
  if (opened === undefined) throw new Error('open shift: no ShiftOpened');
  return opened.payload['shift_id'] as string;
}

/** Pays an order's bill in cash and closes it (the commands a cashier sends). */
export async function payOrder(hub: TestHub, cashier: Who, order_id: string): Promise<void> {
  const res = await hub.app.inject({
    method: 'GET',
    url: `/queries/bill?${new URLSearchParams({ order_id }).toString()}`,
    headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken },
  });
  if (res.statusCode !== 200) throw new Error(`bill view: ${res.body}`);
  const total = (res.json() as { data: BillView }).data.splits[0]!.totals.cash.total_minor;
  const ref = { order_id };
  ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: total, tendered_minor: total }), 'add payment');
  ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: ref, split_no: 1, expected_total_minor: total }), 'close split');
}

/**
 * One busy session's trade on the open day: `orders` takeaway orders (naan × 2), `GAP_MS` apart, each paid and closed,
 * except the last `open`, which stay unbilled (the X's open rows, read 2′, and the live section).
 */
export async function busyDay(hub: TestHub, cashier: Who, o: { prefix: string; orders: number; open?: number }): Promise<void> {
  const open = o.open ?? 0;
  for (let i = 0; i < o.orders; i += 1) {
    hub.clock.advance(GAP_MS);
    const order_id = `O_${o.prefix}${i}`;
    appendOrder(hub, { order_id, order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: `L_${o.prefix}${i}`, item_id: FX.naan, quantity: 2 }] });
    if (i < o.orders - open) await payOrder(hub, cashier, order_id);
  }
}

/**
 * `days` closed sessions on consecutive business dates, `orders` each, every order paid (P2's range); then the next day
 * is open (a new perfCashier for it). `onClosed` runs after each close (the perf file ticks the owner worker there, so each closed day is built).
 */
export async function closedDays(hub: TestHub, o: { days: number; orders: number; onClosed?: () => Promise<unknown> }): Promise<void> {
  for (let d = 0; d < o.days; d += 1) {
    const cashier = perfCashier(hub, `Counter kiosk ${d}`);
    const shift = await openDrawerShift(hub, cashier);
    await busyDay(hub, cashier, { prefix: `D${d}_`, orders: o.orders });
    closeShift(hub, shift);
    await closeDay(hub);
    await o.onClosed?.();
    hub.clock.advance(DAY - o.orders * GAP_MS);
    await openDay(hub);
  }
}
