import { describe, expect, it } from 'vitest';
import type { QueueEntry } from '../contracts';
import { stillRelevant } from './QueuedPaidNotice';

// ⚠️ 02b v1.0.41 QA7-13 (R7-13): a refused-round notice is tied to the bill it was refused on — Tablet 1 showed
// "T2 · This bill was paid" while T2 had a new bill with Rs 4,421 due, and these stale notices queued ahead of the real one
const entry = (bill_order_id?: string): QueueEntry => ({ entry_id: 'e', command_type: 'SubmitOrder', payload: { seating_id: 'S2', ...(bill_order_id ? { bill_order_id } : {}) }, queued_at: 1, staff_id: 's', device_id: 'd', seating_id: 'S2', state: 'log', log_reason: 'BILL_NOT_OPEN' }) as never;
const o = (order_id: string, billed_at: number | null, cancelled = false) => ({ order_id, billed: billed_at !== null, billed_at, cancelled }) as never;

describe('[02b v1.0.41 QA7-13 R7-13] a refused round\'s notice shows only while it is still relevant', () => {
  it('the bill it was refused on is the seating\'s last, paid, nothing newer: shows', () => {
    expect(stillRelevant(entry('r1'), { orders: [o('r1', 1_000)] })).toBe(true);
  });
  it('a new bill started on the seating (an open order): gone', () => {
    expect(stillRelevant(entry('r1'), { orders: [o('r1', 1_000), o('new', null)] })).toBe(false);
  });
  it('a later bill was paid after it: gone (the notice is about an older bill)', () => {
    expect(stillRelevant(entry('r1'), { orders: [o('r1', 1_000), o('r2', 2_000)] })).toBe(false);
  });
  it('the seating is gone: gone', () => {
    expect(stillRelevant(entry('r1'), null)).toBe(false);
  });
  it('an older entry without the bill it saw: shows while the seating has no open bill', () => {
    expect(stillRelevant(entry(), { orders: [o('r1', 1_000)] })).toBe(true);
    expect(stillRelevant(entry(), { orders: [o('x', null)] })).toBe(false);
  });
});
