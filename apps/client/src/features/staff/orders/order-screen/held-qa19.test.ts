import { describe, expect, it } from 'vitest';
import type { Draft } from '../contracts';
import { heldByTable, heldForTable } from './held-list';

// ⚠️ 02b QA19-34 (MAJOR): "Keep it for T8" (a held dine-in draft of a free table) — the T8 tile said plain "Free" and T8
// opened with an empty order. The floor counts held orders per table; the order screen finds this person's for its table.
const d = (draft_id: string, o: Partial<Draft>): Draft => ({ draft_id, device_id: 'D', staff_id: 'me', order_type: 'dine_in', cart: {}, updated_at: 1, held: true, ...o }) as Draft;

describe('[02b QA19-34] a kept dine-in order is found by its table', () => {
  const list = [d('a', { table_id: 'T8', free_table: true }), d('b', { table_id: 'T8', staff_id: 'other' }), d('c', { order_type: 'takeaway' }), d('e', { table_id: 'T2', seating_id: 'S2' })];
  it('per table, for the tile', () => {
    expect([...heldByTable(list.filter((x) => x.staff_id === 'me'))]).toEqual([
      ['T8', 1],
      ['T2', 1],
    ]);
  });
  it("this person's for the table opened", () => {
    expect(heldForTable(list, 'me', 'T8')?.draft_id).toBe('a');
    expect(heldForTable(list, 'other', 'T8')?.draft_id).toBe('b');
    expect(heldForTable(list, 'me', 'T5')).toBeNull();
  });
});
