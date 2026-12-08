import { describe, expect, it } from 'vitest';
import { stableOrder } from './model';
import type { DeskRow } from './data/types';

// ⚠️ 05 v1.0.58 QA6-20 (R6-20): the rail never reorders under the finger.
const row = (k: string, asked_at: number | null, opened_at: number) => ({ order_id: k, seating_id: null, bill_id: null, asked_at, opened_at }) as unknown as DeskRow;
const key = (r: DeskRow) => r.order_id ?? '';

describe('[05 v1.0.58 QA6-20] stableOrder', () => {
  it('a row keeps its first sort facts while its group stays', () => {
    const memo = new Map();
    stableOrder([row('A', 100, 10), row('B', 200, 20)], memo, key);
    const again = stableOrder([row('A', 100, 10), row('B', 50, 5)], memo, key);
    expect(again.map((r) => [r.asked_at, r.opened_at])).toEqual([[100, 10], [200, 20]]);
  });
  it('a row that changes group (asked for now) takes its new facts; gone rows leave the memo', () => {
    const memo = new Map();
    stableOrder([row('A', null, 10), row('B', null, 20)], memo, key);
    expect(stableOrder([row('A', 300, 10)], memo, key)[0]!.asked_at).toBe(300);
    expect([...memo.keys()]).toContain('A');
    expect([...memo.keys()]).not.toContain('B');
  });
  it('a row that gets its bill id (payment started) is still the same row', () => {
    const memo = new Map();
    stableOrder([{ ...row('A', null, 10) }], memo, key);
    const again = stableOrder([{ ...row('A', 300, 99), bill_id: 'B1' } as DeskRow], memo, (r) => r.bill_id ?? r.order_id ?? '', 'A');
    expect([again[0]!.asked_at, again[0]!.opened_at]).toEqual([null, 10]);
  });
  it('the row the cashier is on keeps its place even when it turns "asked" (paying it)', () => {
    const memo = new Map();
    stableOrder([row('A', null, 10)], memo, key);
    expect(stableOrder([row('A', 300, 10)], memo, key, 'A')[0]!.asked_at).toBeNull();
  });
});

import { bestMatch } from './model';
describe('[05 v1.0.58 QA6-23 R6-23] bestMatch — Enter opens the best match across tabs', () => {
  const o = (identifier: string) => ({ identifier });
  it('an exact name wins on either tab', () => {
    expect(bestMatch('12', [o('#120'), o('#112')], [o('#12')], 'pay')).toEqual({ tab: 'paid', row: o('#12') });
    expect(bestMatch('token 7', [o('#7')], [o('#70')], 'paid')).toEqual({ tab: 'pay', row: o('#7') });
    expect(bestMatch('t7', [o('T17')], [o('T7')], 'pay')).toEqual({ tab: 'paid', row: o('T7') });
    expect(bestMatch('LEA4471', [], [o('PARKING LEA 4471 SEDAN')], 'pay')).toEqual({ tab: 'paid', row: o('PARKING LEA 4471 SEDAN') });
  });
  it('a tie goes to the tab shown; ⚠️ 05 v1.0.68 QA11-1 (R11-1): no exact match → nothing (was: the first row of a tab)', () => {
    expect(bestMatch('7', [o('#7')], [o('#7 2026-11-30')], 'paid')).toEqual({ tab: 'paid', row: o('#7 2026-11-30') });
    expect(bestMatch('1', [o('#13')], [o('#14')], 'paid')).toBeNull();
    expect(bestMatch('1', [], [o('#14')], 'pay')).toBeNull();
    expect(bestMatch('1', [], [], 'pay')).toBeNull();
    expect(bestMatch('', [o('#1')], [], 'pay')).toBeNull();
  });
  it('[05 v1.0.68 QA11-1 (R11-1)] a paid bill by its WHOLE receipt number; a part of it opens nothing', () => {
    const paid = { identifier: '#3', invoices: [{ invoice_ref: 'QAS000009', fiscal_number: null }] };
    expect(bestMatch('QAS000009', [], [paid], 'pay')).toEqual({ tab: 'paid', row: paid });
    expect(bestMatch('qas000009', [], [paid], 'pay')).toEqual({ tab: 'paid', row: paid });
    expect(bestMatch('QAS00000', [], [paid], 'pay')).toBeNull();
    expect(bestMatch('QAS000002', [], [paid], 'pay')).toBeNull();
  });
});

describe('[05 v1.0.72 QA14-24] Enter opens the only match by table or name', () => {
  const o = (identifier: string) => ({ identifier });
  it('"T3" → the joined "T3 + T2"; "t2" too; "Family" → "Family 1" (either tab)', () => {
    expect(bestMatch('T3', [o('T3 + T2'), o('T13')], [], 'pay')).toEqual({ tab: 'pay', row: o('T3 + T2') });
    expect(bestMatch('t2', [o('T3 + T2')], [], 'pay')).toEqual({ tab: 'pay', row: o('T3 + T2') });
    expect(bestMatch('Family', [o('Family 1'), o('T5')], [], 'pay')).toEqual({ tab: 'pay', row: o('Family 1') });
    expect(bestMatch('family', [], [o('Family 1')], 'pay')).toEqual({ tab: 'paid', row: o('Family 1') });
  });
  it('two such matches, a part of a word, or a longer number → nothing (QA11-1 stays)', () => {
    expect(bestMatch('Family', [o('Family 1'), o('Family 2')], [], 'pay')).toBeNull();
    expect(bestMatch('Family', [o('Family 1')], [o('Family 2')], 'pay')).toBeNull();
    expect(bestMatch('Fam', [o('Family 1')], [], 'pay')).toBeNull();
    expect(bestMatch('T1', [o('T13 + T12')], [], 'pay')).toBeNull();
  });
});

describe('[05 v1.0.58 QA6-20] stableOrder while paying', () => {
  it('no known row changes group while the cashier is on a pay screen; a new row still comes in', () => {
    const memo = new Map();
    stableOrder([row('A', null, 10), row('B', 50, 20)], memo, key);
    const out = stableOrder([row('A', 70, 10), row('B', 50, 20), row('C', null, 30)], memo, key, 'B', true);
    expect(out.map((r) => r.asked_at)).toEqual([null, 50, null]);
  });
});

describe('[05 v1.0.58 QA6-20] the paid row by its bill id only', () => {
  it('a row that comes back with only its new bill id is still the picked row (pinned by both ids)', () => {
    const memo = new Map();
    stableOrder([row('A', null, 10)], memo, key);
    const billRow = { order_id: null, seating_id: null, bill_id: 'B1', asked_at: 300, opened_at: 99 } as unknown as DeskRow;
    const out = stableOrder([billRow], memo, (r) => r.order_id ?? r.bill_id ?? '', ['A', 'B1'], true);
    expect([out[0]!.asked_at, out[0]!.opened_at]).toEqual([null, 10]);
  });
});

describe('[05 v1.0.58 QA6-20] equal times keep the first order', () => {
  it('two rows with the same times stay in the order first listed when the hub lists them the other way', () => {
    const memo = new Map();
    stableOrder([row('A', null, 10), row('B', null, 10)], memo, key);
    expect(stableOrder([row('B', null, 10), row('A', null, 10)], memo, key).map((r) => r.order_id)).toEqual(['A', 'B']);
  });
});
