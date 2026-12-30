// 12r v0.10 DP-10, DP-7 (05 v1.0.111 row B-3, v1.0.107 row B-1 (a)); §10.1 tests R9 (the numbers) and R17 (prices, the counter).
// The rider's settle with a used number and a switched-off mode is in settle-door.int.test.ts.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { keyCashDue } from '../../src/billing/delivery-reads';
import { numberCountsAt, numbersThatCount } from '../../src/billing/number-counts';
import { meterRead } from '../inventory/fixtures/meters';
import { CARD, EP, JC, ok, OWAIS, startDoor, type DoorHub } from './door-fixtures';

let d: DoorHub;
beforeEach(async () => {
  d = await startDoor();
});
afterEach(() => d.stop());

const DAY = 86_400_000;
const day = () => d.h.hub.deps.state.get().business_day!;
const book = (scope: 'door' | 'counter' | 'counter_card' = 'door', mode_ids = [JC]) => numbersThatCount(d.db(), { mode_ids, business_date: day().business_date, opened_at: day().opened_at, scope });
const at = (reference: string, except = {}, scope: 'door' | 'counter' = 'door') => numberCountsAt(book(scope), JC, reference, except);

/** a delivery paid at the counter before it goes out */
async function paidAtCounter(reference: string, mode_id = JC): Promise<{ order_id: string; payment_id: string; reply: Awaited<ReturnType<DoorHub['h']['call']>> }> {
  await d.shift();
  const p = await d.placed({ pay_plan: 'prepaid' });
  const due = d.price(p.order_id, mode_id);
  const reply = await d.h.call(d.counter(), 'AddPayment', { bill_ref: { order_id: p.order_id }, split_no: 1, mode_id, direction: 'in', amount_minor: due, expected_due_minor: due, reference });
  return { order_id: p.order_id, payment_id: (reply.result?.['payment_id'] ?? '') as string, reply };
}
/** the payment's shift moved to another business day */
const ageShift = (business_date: string) => d.db().prepare('UPDATE shifts SET business_date = ?').run(business_date);
const daysAgo = (n: number) => new Date(Date.parse(`${day().business_date}T00:00:00Z`) - n * DAY).toISOString().slice(0, 10);
const doorRow = (id: string, o: { order_id: string; mode_id?: string; state?: string; payment_id?: string | null; alert?: string; recorded_at?: number }) => {
  // an approved return is a row of its own: that is what counts
  if (o.alert !== undefined) d.db().prepare("INSERT INTO delivery_door_returns (alert_id, door_payment_id, root_order_id, to_whom, cash_minor, shift_id, business_date, at) VALUES (?, ?, ?, 'customer', 1, 'S', '2026-01-01', 1)").run(o.alert, id, o.order_id);
  d
    .db()
    .prepare("INSERT INTO delivery_door_payments (door_payment_id, bill_key, root_order_id, trip_id, rider_staff_id, mode_id, shown_minor, state, payment_id, returned_alert_id, source, recorded_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'rider', ?)")
    .run(id, `delivery:${o.order_id}`, o.order_id, id, OWAIS, o.mode_id ?? JC, o.state ?? 'settled', o.payment_id ?? null, o.alert ?? null, o.recorded_at ?? d.h.hub.clock.branchNow());
};
const request = (alert_id: string, o: { order_id: string; reference: string; door_payment_id?: string; mode_id?: string; state?: 'open' | 'closed'; asked_at?: number }) => {
  d.db().prepare('INSERT INTO door_return_requests (alert_id, door_payment_id, order_id, mode_id, reference, reference_key, seen_minor, asked_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)').run(alert_id, o.door_payment_id ?? null, o.order_id, o.mode_id ?? JC, o.reference, o.reference, o.asked_at ?? d.h.hub.clock.branchNow());
  if (o.state !== undefined) {
    const cols = (d.db().pragma('table_info(alerts)') as Array<{ name: string; notnull: number; dflt_value: unknown; type: string }>).filter((c) => c.notnull === 1 && c.dflt_value === null && !['alert_id', 'state'].includes(c.name));
    d.db().pragma('ignore_check_constraints = 1');
    d.db().prepare(`INSERT INTO alerts (alert_id, state, ${cols.map((c) => c.name).join(', ')}) VALUES (?, ?, ${cols.map((c) => (c.type === 'INTEGER' ? '1' : "'{}'")).join(', ')})`).run(alert_id, o.state);
    d.db().pragma('ignore_check_constraints = 0');
  }
};

describe('[12r DP-10, R9] a number counts once in 30 days', () => {
  it('a counter payment: on the day and up to 30 days later, spelled any way; not after; not when removed or marked not received; its own payment is excepted; 1 statement', async () => {
    const p = await paidAtCounter('tx-90 12');
    ok(p.reply);
    expect(meterRead(d.db(), () => book()).statements).toBe(1);
    expect(at('TX9012')).toEqual({ today: true, bill_id: expect.any(String), order_id: null });
    expect(at('TX9013')).toBeNull();
    expect(numberCountsAt(book('door', [EP]), EP, 'TX9012')).toBeNull(); // another wallet has its own numbers
    expect(at('TX9012', { payment_id: p.payment_id })).toBeNull();
    ageShift(daysAgo(29));
    expect(at('TX9012')).toMatchObject({ today: false });
    ageShift(daysAgo(30));
    expect(at('TX9012')).toMatchObject({ today: false });
    ageShift(daysAgo(31));
    expect(at('TX9012')).toBeNull();
    ageShift(day().business_date);
    d.db().prepare("INSERT INTO payment_verifications (payment_id, outcome, by_staff_id, at) VALUES (?, 'not_received', 'S', 1)").run(p.payment_id);
    expect(at('TX9012')).toBeNull(); // DP-10: it may be ticked again, also on the same day
    d.db().prepare("UPDATE payment_verifications SET outcome = 'verified'").run();
    expect(at('TX9012')).not.toBeNull();
    d.db().prepare('UPDATE bill_payments SET removed_at = 1').run();
    expect(at('TX9012')).toBeNull();
  });

  it('a return: while it is asked, and once approved; a rejected one is free again; a ticked payment of an order with nothing due counts too', async () => {
    const { order_id } = await d.placed();
    request('A1', { order_id, reference: 'N1', state: 'open' });
    request('A2', { order_id, reference: 'N2', state: 'closed' }); // rejected or withdrawn: no row has it
    request('A3', { order_id, reference: 'N3', door_payment_id: 'P3', state: 'closed' });
    doorRow('P3', { order_id, state: 'closed', alert: 'A3' });
    expect([at('N1'), at('N2'), at('N3')]).toEqual([{ today: true, bill_id: null, order_id }, null, { today: true, bill_id: null, order_id }]);
    expect(at('N3', { door_payment_id: 'P3' })).toBeNull();
    doorRow('P4', { order_id });
    d.db().prepare("INSERT INTO door_payment_proofs (door_payment_id, reference) VALUES ('P4', 'N4')").run();
    expect(at('N4')).toMatchObject({ order_id });
    d.db().prepare("UPDATE delivery_door_payments SET state = 'live' WHERE door_payment_id = 'P4'").run();
    expect(at('N4')).toBeNull(); // the rider only typed it: nobody has looked yet
  });

  it('the counter: a number of the door in the last 30 days → PAYMENT_REFERENCE_DUPLICATE with the order, also after a return; an older counter payment is no hit there (05 keeps its own day)', async () => {
    const door = await paidAtCounter('N1');
    ok(door.reply);
    ageShift(daysAgo(20));
    expect(at('N1', {}, 'counter')).toBeNull();
    doorRow('P1', { order_id: door.order_id, payment_id: door.payment_id });
    const refused = await paidAtCounter('n-1');
    expect(refused.reply.error).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE', details: { mode_id: JC, identifier: expect.stringMatching(/D1\b/) } });
    // a returned one has no 05 payment: its order is named
    request('A9', { order_id: door.order_id, reference: 'N9', state: 'open' });
    const back = await paidAtCounter('N9');
    expect(back.reply.error).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE', details: { identifier: 'DELIVERY D1' } });
    ageShift(day().business_date);
    ok((await paidAtCounter('N10')).reply);
    expect((await paidAtCounter('N10')).reply.error).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE' }); // 05's own day rule
  });

  it('a card code: refused at the counter when the door used it today, not when it is older, and never against another counter card (05: codes are not checked)', async () => {
    const a = await paidAtCounter('ABC123', CARD);
    ok(a.reply);
    ok((await paidAtCounter('ABC123', CARD)).reply);
    doorRow('P1', { order_id: a.order_id, mode_id: CARD, payment_id: a.payment_id });
    expect((await paidAtCounter('abc123', CARD)).reply.error).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE' });
    d.db().prepare("UPDATE bill_payments SET shift_id = 'OLD' WHERE payment_id = ?").run(a.payment_id);
    d.db().prepare("INSERT INTO shifts (shift_id, staff_id, business_date, opened_at, float_minor, state, expected_cash_minor) VALUES ('OLD', 'S_OLD', ?, 1, 0, 'closed', 0)").run(daysAgo(3));
    ok((await paidAtCounter('ABC123', CARD)).reply);
  });
});

describe('[12r DP-7, R17] a mode switched off after the tap', () => {
  it('is priced for the settle only: the same price as before, nothing else of the key moves, 1 statement; the counter still refuses it', async () => {
    const p = await d.placed({ pay_plan: 'prepaid' });
    const key = `delivery:${p.order_id}`;
    const before = d.dues(p.order_id);
    d.switchOff(JC);
    d.switchOff(CARD);
    const off = d.dues(p.order_id);
    expect(off.dues_by_mode.map((x) => x.mode_id)).toEqual(['cash', EP]);
    const read = meterRead(d.db(), () => keyCashDue(d.db(), [key], { extra_mode_ids: [JC, EP] }));
    expect(read.statements).toBe(1);
    const priced = read.result.get(key)!;
    expect({ ...priced, dues_by_mode: priced.dues_by_mode.slice(0, 2) }).toEqual(off);
    expect(priced.dues_by_mode.slice(2)).toEqual(before.dues_by_mode.filter((x) => x.mode_id === JC));
    expect((await paidAtCounterOff(p.order_id, before.dues_by_mode.find((x) => x.mode_id === JC)!.due_minor)).error).toMatchObject({ code: 'PAYMENT_MODE_NOT_FOUND', details: { mode_id: JC } });
  });
});
async function paidAtCounterOff(order_id: string, due: number) {
  await d.shift();
  return d.h.call(d.counter(), 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: JC, direction: 'in', amount_minor: due, expected_due_minor: due, reference: 'N1' });
}
