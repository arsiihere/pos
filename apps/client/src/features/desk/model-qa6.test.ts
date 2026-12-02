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
    expect([...memo.keys()]).toEqual(['A']);
  });
  it('the row the cashier is on keeps its place even when it turns "asked" (paying it)', () => {
    const memo = new Map();
    stableOrder([row('A', null, 10)], memo, key);
    expect(stableOrder([row('A', 300, 10)], memo, key, 'A')[0]!.asked_at).toBeNull();
  });
});
