import { describe, expect, it } from 'vitest';
import { billTotalOf, currentBillOrders } from './OrdersPart';
import { paidStillCooking } from './current-bill';

// ⚠️ 02b v1.0.41 QA7-7 (R7-7): the tablet's table panel shows only the CURRENT bill's orders (T2: the new bill was
// Rs 792 on the desk while the tablet said "2 orders · Rs 4,280" with the paid QAS000017's Round 1)
const o = (id: string, billed_at: number | null, minor: number, cancelled = false) => ({ order_id: id, billed: billed_at !== null, billed_at, cancelled, lines: [{ billed_minor: minor }] });

describe('[02b v1.0.41 QA7-7 R7-7] the current bill\'s orders', () => {
  it('a new bill after a paid one: only the new bill\'s rounds, and their total', () => {
    const shown = currentBillOrders([o('paid-r1', 1_000, 348_800), o('new-r1', null, 79_200)]);
    expect(shown.map((x) => x.order_id)).toEqual(['new-r1']);
    expect(billTotalOf(shown)).toBe(79_200);
  });
  it('everything paid (still seated): the last closed bill\'s orders only', () => {
    const shown = currentBillOrders([o('a', 1_000, 100), o('b', 2_000, 200), o('c', 2_000, 300)]);
    expect(shown.map((x) => x.order_id)).toEqual(['b', 'c']);
  });
  it('one open bill: every order; a cancelled round is listed but not counted', () => {
    const shown = currentBillOrders([o('a', null, 100), o('b', null, 200, true)]);
    expect(shown).toHaveLength(2);
    expect(billTotalOf(shown)).toBe(100);
  });
  it('an older hub (no billed_at): billed orders all stay', () => {
    expect(currentBillOrders([{ billed: true }, { billed: true }])).toHaveLength(2);
  });
});

// ⚠️ 02b v1.0.56 DN-B74 (QA21-13): T8 — Paye paid and still cooking, Start a new bill, send Halwa Puri: the sheet listed
// only Halwa Puri. A paid round with food not yet served stays listed (marked Paid), never in the new bill's total.
const line = (served_at: number | null, live_units = 1, line_kind = 'item') => ({ line_kind, live_units, served_at, billed_minor: 100 });
const r = (id: string, billed_at: number | null, lines: ReturnType<typeof line>[], cancelled = false) => ({ order_id: id, billed: billed_at !== null, billed_at, cancelled, lines });

describe('[02b v1.0.56 DN-B74, QA21-13] a paid round still cooking stays in sight', () => {
  it('T8: the paid Paye (cooking) is listed beside the new bill\'s Halwa Puri; the total is the new bill\'s', () => {
    const orders = [r('paye', 1_000, [line(null)]), r('halwa', null, [line(null)])];
    expect(paidStillCooking(orders).map((x) => x.order_id)).toEqual(['paye']);
    expect(billTotalOf(currentBillOrders(orders))).toBe(100);
  });
  it('a paid round already served, cancelled, or with only removed lines is not listed', () => {
    const orders = [r('served', 1_000, [line(5)]), r('cx', 1_000, [line(null)], true), r('gone', 1_000, [line(null, 0)]), r('new', null, [line(null)])];
    expect(paidStillCooking(orders)).toEqual([]);
  });
  it('never repeats a round the current bill already shows (everything paid, still seated)', () => {
    const orders = [r('a', 1_000, [line(null)]), r('b', 2_000, [line(null)])];
    expect(currentBillOrders(orders).map((x) => x.order_id)).toEqual(['b']);
    expect(paidStillCooking(orders).map((x) => x.order_id)).toEqual(['a']);
  });
});
