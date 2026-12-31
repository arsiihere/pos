import { describe, expect, it } from 'vitest';
import type { OpenOrder } from '../contracts';
import { buildQueue } from './queue-model';

// ⚠️ 02b v1.0.75 TR-1 (QA P9-57): a day closed and started again on the same date begins again at Token 1 (O12-QA22), so
// a carried Token 1 and a new one share the number AND the date. One token = one root order, never number + date.

const row = (order_id: string, over: Partial<OpenOrder> = {}): OpenOrder => ({
  order_id,
  order_type: 'takeaway',
  table_key: `takeaway:${order_id}`,
  token: 1,
  car_number: null,
  car_type: null,
  has_phone: false,
  placed_at: 100,
  business_date: '2027-03-07',
  from_date: null,
  ready: { n: 1, m: 1 },
  promise_ms: 500,
  abandoned: false,
  ...over,
});
const known = (...rows: OpenOrder[]) => rows.map((r) => ({ row: r, book: undefined }));
const all = (m: ReturnType<typeof buildQueue>) => [...m.yesterday, ...m.ready, ...m.cooking, ...m.later, ...m.owes];

describe('[02b v1.0.75 §6.16, §8 TR-1] a token of the counter is its root order', () => {
  const old = row('OLD', { root_order_id: 'OLD', placed_at: 10, from_date: '2027-03-07', bill: { state: 'paid', due_minor: 0 } });
  const fresh = row('NEW', { root_order_id: 'NEW', placed_at: 200, bill: { state: 'due', due_minor: 89_000 } });
  const addition = row('ADD', { root_order_id: 'OLD', placed_at: 300 });

  it('the carried, paid Token 1 and the new Token 1 are two: each keeps its own orders, bill and Add items target', () => {
    const m = buildQueue(known(old, fresh));
    expect(m.yesterday.map((q) => [q.order_ids, q.paid])).toEqual([[['OLD'], true]]);
    expect(m.ready.map((q) => [q.order_ids, q.paid, q.from_date])).toEqual([[['NEW'], false, null]]);
    expect(new Set(all(m).map((q) => q.key)).size).toBe(2);
  });

  it('an addition made today to the carried token stays on the carried one', () => {
    const m = buildQueue(known(old, fresh, addition));
    expect(m.yesterday.map((q) => q.order_ids)).toEqual([['OLD', 'ADD']]);
    expect(m.ready.map((q) => q.order_ids)).toEqual([['NEW']]);
  });

  it('an older hub sends no root_order_id: joined by date and number, as before', () => {
    const m = buildQueue(known(row('A', { placed_at: 10 }), row('B', { placed_at: 20 })));
    expect(all(m).map((q) => q.order_ids)).toEqual([['A', 'B']]);
  });
});
