// 12 v1.11 CH-5, second round (12r RC-8, QA R-55, a blocker): a rider marked Came back and nobody has said where the bag is.
// Until then nothing changes what the order costs: every command of the hub that can, and the approval of a request asked
// before, is refused `DELIVERY_BILL_FROZEN { state: 'came_back' }`. The commands are named one by one: a new command is in
// neither list and fails the first test, so its writer decides.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { commandRegistry } from '../../src/commands/route';
import type { Reply } from '../customers/fixtures';
import { FX } from '../orders/fixtures';
import { ALI, ok, SANA, startDoor, ulid, type Bag, type DoorHub } from './door-fixtures';

let d: DoorHub;
beforeEach(async () => {
  d = await startDoor({ float_minor: 1_000_000, more_grants: ['apply-discount', 'remove-comp', 'remove-service-charge', 'set-line-weight'], ali_asks: ['remove-comp', 'void-item', 'reopen-bill'] });
  await d.shift();
});
afterEach(() => d.stop());

const call = (type: string, payload: Record<string, unknown>, who = d.counter()): Promise<Reply> => d.h.call(who, type, payload);
const frozen = (order_id: string) => ({ code: 'DELIVERY_BILL_FROZEN', details: { order_id, state: 'came_back' } });
const alertOf = (r: Reply): string | undefined => {
  const x = ok(r).result as { alert_id?: string; pending?: { alert_id: string } | Array<{ alert_id: string }> };
  return (Array.isArray(x.pending) ? x.pending[0] : x.pending)?.alert_id ?? x.alert_id;
};
/** the counter's command, and the manager's yes when it asks for one */
const approved = async (r: Promise<Reply>): Promise<Reply> => {
  const reply = await r;
  const id = alertOf(reply);
  return id === undefined ? reply : ok(await d.answer(id)) && reply;
};
const lines = (order_id: string) => d.db().prepare('SELECT order_item_id, item_id FROM order_lines WHERE order_id = ? ORDER BY rowid').all(order_id) as Array<{ order_item_id: string; item_id: string }>;
const billOf = (order_id: string) => d.db().prepare("SELECT bill_id FROM bills WHERE table_key = ? ORDER BY rowid DESC LIMIT 1").pluck().get(`delivery:${order_id}`) as string;
/** what the bill is made of */
const cost = (order_id: string) =>
  JSON.stringify([
    d.db().prepare('SELECT * FROM order_lines WHERE order_id IN (SELECT order_id FROM orders WHERE bill_key = ?) ORDER BY order_item_id').all(`delivery:${order_id}`),
    d.db().prepare('SELECT * FROM bill_payments WHERE bill_id IN (SELECT bill_id FROM bills WHERE table_key = ?) ORDER BY payment_id').all(`delivery:${order_id}`),
    d.db().prepare('SELECT * FROM bills WHERE table_key = ? ORDER BY bill_id').all(`delivery:${order_id}`),
  ]);

const bagBack = async (order_id: string): Promise<Bag> => {
  const line = lines(order_id)[0]!.order_item_id;
  const b = { order_id, line, trip_id: await d.go([order_id]) };
  ok(await d.back(b, d.phone()));
  expect(d.key(order_id)).toMatchObject({ state: 'came_back', bag: 'waiting' });
  return b;
};
/** the cook taps Start: a void is for a dish that cooks */
function started(o: { order_id: string; line: string }): void {
  const now = d.h.hub.clock.branchNow();
  d.h.hub.deps.writer.run((tx) =>
    tx.append([{ stream_type: 'order', stream_id: o.order_id, event_type: 'ItemStarted', schema_version: 1, payload: { order_item_id: o.line, started_at: now, source: 'tap' }, occurred_at: now, actor_id: SANA, device_id: 'D_FIXTURE' }]),
  );
}
const discount = (order_id: string) => call('ApplyDiscount', { bill_ref: { order_id }, kind: 'percent', value: 1_000, reason_code: 'regular_customer' });
const pay = (order_id: string, amount_minor: number) =>
  call('AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor, expected_due_minor: d.price(order_id, 'cash') });
const payAll = async (order_id: string): Promise<{ bill_id: string; invoice_id: string }> => {
  const total = d.price(order_id, 'cash');
  ok(await pay(order_id, total));
  return ok(await call('CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: total })).result as { bill_id: string; invoice_id: string };
};

interface Orders {
  /** nothing done to it */
  plain: Bag;
  /** before it left: one dish free, a discount, Rs 10 paid */
  touched: Bag & { payment_id: string; bill_id: string };
  /** paid at the counter before it left */
  paid: Bag & { bill_id: string; invoice_id: string };
}
async function orders(): Promise<Orders> {
  const [a, b, c] = [await d.placed(), await d.placed({ quantity: 2 }), await d.placed({ pay_plan: 'prepaid' })];
  await approved(call('CompLine', { order_item_id: b.line, units: 1, reason_code: 'quality' }));
  await approved(discount(b.order_id));
  const payment_id = ok(await pay(b.order_id, 1_000)).events.find((e) => e.event_type === 'PaymentAdded')!.payload['payment_id'] as string;
  const invoice = await payAll(c.order_id);
  for (const o of [a, b, c]) d.ready(o.order_id);
  return {
    plain: await bagBack(a.order_id),
    touched: { ...(await bagBack(b.order_id)), payment_id, bill_id: billOf(b.order_id) },
    paid: { ...(await bagBack(c.order_id)), bill_id: billOf(c.order_id), invoice_id: invoice.invoice_id },
  };
}

/** every command that can change what a delivery costs, sent for one of the three */
const CHANGES: Record<string, (o: Orders) => [Bag, Promise<Reply>]> = {
  'add-payment': (o) => [o.plain, pay(o.plain.order_id, 1_000)],
  'apply-discount': (o) => [o.plain, discount(o.plain.order_id)],
  'close-split': (o) => [o.plain, call('CloseSplit', { bill_ref: { order_id: o.plain.order_id }, split_no: 1, expected_total_minor: 0 })],
  'comp-line': (o) => [o.plain, call('CompLine', { order_item_id: o.plain.line, units: 1, reason_code: 'quality' })],
  'remove-comp': (o) => [o.touched, call('RemoveComp', { order_item_id: o.touched.line, reason_code: 'comped_by_mistake' })],
  'remove-discount': (o) => [o.touched, call('RemoveDiscount', { bill_id: o.touched.bill_id, reason_code: 'regular_customer' })],
  'remove-items': (o) => [o.plain, call('RemoveItems', { order_id: o.plain.order_id, lines: [{ order_item_id: o.plain.line }] })],
  'remove-payment': (o) => [o.touched, call('RemovePayment', { payment_id: o.touched.payment_id })],
  'remove-service-charge': (o) => [o.touched, call('RemoveServiceCharge', { bill_ref: { bill_id: o.touched.bill_id }, reason_code: 'customer_request' })],
  'reopen-bill': (o) => [o.paid, call('ReopenBill', { bill_id: o.paid.bill_id, reason_code: 'wrong_payment_mode' })],
  'return-from-invoice': (o) => [o.paid, call('ReturnFromInvoice', { invoice_id: o.paid.invoice_id, lines: 'all', reason_code: 'cold' })],
  'set-delivery-address': (o) => [o.plain, call('SetDeliveryAddress', { order_id: o.plain.order_id, area_id: 'A2', address_text: 'House 9' })],
  'set-delivery-charge': (o) => [o.plain, call('SetDeliveryCharge', { order_id: o.plain.order_id, note_id: ulid(), amount_minor: 0, reason: 'Late' })],
  'set-line-weight': (o) => [o.plain, call('SetLineWeight', { order_item_id: o.plain.line, quantity: 500 })],
  'set-splits': (o) => [o.plain, call('SetSplits', { bill_ref: { order_id: o.plain.order_id }, mode: 'equal', n: 2 })],
  'submit-order': (o) => [o.plain, call('SubmitOrder', { order_id: ulid(), order_type: 'delivery', adds_to_order_id: o.plain.order_id, lines: [{ order_item_id: `ADD_${ulid()}`, item_id: FX.naan, quantity: 1 }] })],
  'void-items': (o) => [o.plain, call('VoidItems', { order_id: o.plain.order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: o.plain.line, disposition: 'wastage' }] })],
};

/** and every other one, with why it cannot */
const CANNOT: Record<string, readonly string[]> = {
  "the delivery's own way; the bill is not touched": ['confirm-bag', 'dispatch-trip', 'mark-delivery-came-back', 'mark-delivery-delivered', 'reprint-rider-slip', 'request-blacklisted-cod', 'set-delivery-area-pause', 'set-delivery-pay-plan', 'set-rider-attendance'],
  "the settle closes only what was delivered, and asks for the bag first (S-2)": ['settle-rider'],
  "money taken or owed before: what the order costs stays": ['close-door-payment', 'record-door-payment', 'record-return-refund', 'repay-rider-short', 'resolve-door-payment', 'verify-payment', 'write-off-rider-short'],
  "who holds the bill, its paper, its tax number": ['fiscalize-later', 'print-bill-document', 'print-check-bill', 'print-door-return-slip', 'request-bill', 'retarget-bill-print', 'retry-fiscal-now', 'set-fiscal-token', 'start-paying', 'stop-paying', 'take-over-bill', 'waive-buyer-id'],
  "a manager's answer: each kind's approval has its own check (the next tests)": ['answer-request', 'withdraw-request'],
  "refused with its own reason, ORDER_CHANGE_BLOCKED 'bag' (21 R-16), on the side it leaves and the side it goes to: orders/change/cases.int.test.ts": ['change-order'],
  "a held order never left; a dish back to the kitchen carries no money": ['return-to-kitchen', 'send-held-order'],
  'the kitchen and the pass': ['add-precooked-stock', 'add-zone-stock', 'boost-order', 'done-item', 'give-me-more', 'mark-ready-to-serve', 'mark-served', 'price-receipt', 'print-takeaway-slip', 'release-items', 'reprint-ticket', 'set-item-availability', 'set-lane-state', 'set-precooked-stock', 'set-station-capacity', 'set-station-output', 'set-station-pause', 'set-station-screen', 'set-zone-stock', 'start-item', 'undo-done', 'undo-ready-to-serve'],
  'tables, never a delivery': ['call-waiter', 'claim-table', 'clean-table', 'force-move-table', 'force-release-table-lock', 'handover', 'mark-table-ordering', 'merge-tables', 'move-table', 'open-table', 'release-table-lock', 'request-table-handover', 'request-unpaid-handover', 'split-seating', 'take-over-table', 'touch-table-lock'],
  'the shift, the drawer, the day': ['carry-over-orders', 'close-business-day', 'close-shift', 'count-shift', 'explain-difference', 'handover-count', 'open-business-day', 'open-cash-drawer', 'open-shift', 'print-cart-check-bill', 'print-report', 'print-shift-report', 'record-card-settlement', 'record-petty-cash', 'settle-petty-advance'],
  customers: ['add-customer-address', 'add-customer-phone', 'archive-customer', 'backfill-customers', 'blacklist-customer', 'create-customer', 'lift-customer-blacklist', 'remove-customer-address', 'remove-customer-phone', 'save-customer-address', 'set-customer-name', 'set-primary-customer-phone'],
  "02q: a table's code, a guest's phone and call; a guest orders at a table only": ['close-guest-call', 'ensure-table-qr-codes', 'pause-guest-orders', 'remove-guest-phone', 'set-table-qr-code'],
  'orders to suppliers, petty cash joined to a supplier\'s bill (15 v0.3)': ['close-purchase-order-lines', 'join-petty-cash', 'move-purchase-order', 'print-purchase-order', 'send-purchase-order', 'unjoin-petty-cash'],
  'tasks and forms (17 v0.4)': ['answer-form-field', 'submit-form'],
  'stock and suppliers': ['add-supplier', 'add-supplier-bill', 'agree-supplier-balance', 'change-delivery-supplier', 'close-daily-sheet', 'enter-opening-balance', 'mark-supplier-bill', 'pay-supplier-from-counter', 'print-supplier-statement', 'receive-goods', 'receive-transfer', 'record-count', 'record-supplier-payment', 'record-waste', 'reduce-supplier-bill', 'reverse-inventory-entry', 'take-supplier-money-back', 'undo-supplier-entry'],
  'people, devices, the hub': ['approve-pairing-request', 'clear-pin-lockout', 'confirm-key-card', 'confirm-restore', 'dismiss-print-skip', 'force-logout-session', 'mark-alerts-seen', 'revoke-device', 'save-printer', 'send-test-alert', 'set-bill-route', 'set-device-profile', 'set-device-role', 'set-hub-address', 'set-presence'],
};

describe('[12 CH-5, 12r RC-8, QA R-55] while the bag is not checked, nothing changes what the order costs', () => {
  it('every command of the hub is in one of the two lists', () => {
    const known = new Set([...Object.keys(CHANGES), ...Object.values(CANNOT).flat()]);
    const names = commandRegistry(d.h.hub.app).names().filter((n) => !n.startsWith('test-'));
    expect(names.filter((n) => !known.has(n)).sort()).toEqual([]);
    expect([...known].filter((n) => !names.includes(n))).toEqual([]);
  });

  it('each is refused and writes nothing; once the bag is answered none is refused for it', async () => {
    const o = await orders();
    const all = [o.plain, o.touched, o.paid];
    const before = all.map((b) => cost(b.order_id));
    const refused: Record<string, unknown> = {};
    for (const [name, send] of Object.entries(CHANGES)) {
      const [b, reply] = send(o);
      const { error } = await reply;
      refused[name] = error?.code === 'DELIVERY_BILL_FROZEN' && error.details?.['state'] === 'came_back' && error.details['order_id'] === b.order_id ? 'frozen' : (error ?? 'went through');
    }
    expect(refused).toEqual(Object.fromEntries(Object.keys(CHANGES).map((n) => [n, 'frozen'])));
    expect(all.map((b) => cost(b.order_id))).toEqual(before);
    expect(d.db().prepare("SELECT COUNT(*) FROM alerts WHERE state = 'open' AND request_json IS NOT NULL").pluck().get()).toBe(0);
    for (const b of all) ok(await call('ConfirmBag', { order_id: b.order_id, trip_id: b.trip_id, here: true }));
    for (const [name, send] of Object.entries(CHANGES)) {
      const { error } = await send(o)[1];
      if (name !== 'set-splits') expect([name, error?.code]).not.toEqual([name, 'DELIVERY_BILL_FROZEN']); // an unpaid COD delivery is never split
    }
  });

  it('a manager\'s yes to a request asked BEFORE the Came back is refused, the request stays open and nothing is written; once the bag is answered it goes', async () => {
    const asked: Array<[string, string, string]> = [];
    const ask = async (name: string, order_id: string, r: Promise<Reply>) => {
      const id = alertOf(await r);
      expect([name, typeof id]).toEqual([name, 'string']);
      asked.push([name, order_id, id!]);
    };
    const ali = d.counter(ALI);
    const [v, a, b, c, e, f, g] = [await d.placed(), await d.placed(), await d.placed(), await d.placed({ quantity: 2 }), await d.placed({ pay_plan: 'prepaid' }), await d.placed({ pay_plan: 'prepaid' }), await d.placed()];
    await approved(call('CompLine', { order_item_id: c.line, units: 1, reason_code: 'quality' }));
    const e1 = await payAll(e.order_id);
    await payAll(f.order_id);
    d.h.hub.clock.advance(1_000);
    const paid = ok(await pay(g.order_id, 1_000)).events.find((x) => x.event_type === 'PaymentAdded')!.payload['payment_id'];
    await ask('comp', a.order_id, call('CompLine', { order_item_id: a.line, units: 1, reason_code: 'quality' }));
    await ask('discount', b.order_id, discount(b.order_id));
    await ask('remove comp', c.order_id, call('RemoveComp', { order_item_id: c.line, reason_code: 'comped_by_mistake' }, ali));
    await ask('return', e.order_id, call('ReturnFromInvoice', { invoice_id: e1.invoice_id, lines: 'all', reason_code: 'cold' }));
    await ask('reopen', f.order_id, call('ReopenBill', { bill_id: billOf(f.order_id), reason_code: 'wrong_payment_mode' }, ali));
    started(v);
    await ask('void', v.order_id, call('VoidItems', { order_id: v.order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: v.line, disposition: 'wastage' }] }, ali));
    ok(await call('StopPaying', { bill_id: billOf(g.order_id) }));
    await ask('remove payment', g.order_id, call('RemovePayment', { payment_id: paid, reason_code: 'wrong_mode' }, ali)); // another cashier's: she asks
    // no order leaves with a request open (R-2), so the key is put there in its row: the approval is the subject
    d.db().prepare("UPDATE delivery_keys SET state = 'came_back', bag = 'waiting'").run();
    for (const [name, order_id, id] of asked) {
      const before = cost(order_id);
      expect([name, (await d.answer(id)).error]).toEqual([name, expect.objectContaining(frozen(order_id))]);
      expect([name, cost(order_id)]).toEqual([name, before]);
      expect(d.db().prepare('SELECT state FROM alerts WHERE alert_id = ?').pluck().get(id)).toBe('open');
    }
    d.db().prepare("UPDATE delivery_keys SET bag = 'here'").run();
    for (const [name, , id] of asked) expect([name, (await d.answer(id)).error]).toEqual([name, undefined]);
  });

  it('a new house in the same area goes also while the bag waits, and never touches the charge, also one a manager set', async () => {
    const a = await d.placed();
    ok(await call('SetDeliveryCharge', { order_id: a.order_id, note_id: ulid(), amount_minor: 0, reason: 'Free' }));
    d.ready(a.order_id);
    const b = await bagBack(a.order_id);
    const before = cost(b.order_id);
    const move = (area_id: string) => call('SetDeliveryAddress', { order_id: b.order_id, area_id, address_text: 'House 9' });
    expect(ok(await move('A1')).result).toMatchObject({ charge_minor: 0 });
    expect(cost(b.order_id)).toBe(before);
    ok(await call('ConfirmBag', { order_id: b.order_id, trip_id: b.trip_id, here: true }));
    expect(ok(await move('A1')).result).toMatchObject({ charge_minor: 0 });
    expect(ok(await move('A2')).result).toMatchObject({ charge_minor: 25_000 });
  });
});
