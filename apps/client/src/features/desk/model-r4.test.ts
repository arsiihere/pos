import { describe, expect, it } from 'vitest';
import { deskBadgeCount, groupRows, toPayCount } from './model';
import type { DeskRow } from './data/types';

// ⚠️ 12 v1.6 (QA, owner ruling R-4, D-9 2026-12-21): the Cash desk tab badge counts only bills whose money the desk can
// take now — never a cash-at-door delivery still with the kitchen or the rider (`delivery_pay: 'door'`). The rail's To
// pay list itself is unchanged.
const row = (id: string, o: Partial<DeskRow>) =>
  ({ bill_id: null, seating_id: null, order_id: id, order_type: 'takeaway', identifier: id, opened_at: 0, asked_at: null, has_open_request: false, place_name: null, who_name: null, phone_last4: null, ...o }) as unknown as DeskRow;

describe('[R-4, D-9] the Cash desk badge', () => {
  it('a token and a pay-first delivery count; cash-at-door deliveries with the kitchen or rider do not', () => {
    const g = groupRows([
      row('#2', { asked_at: 100 }),
      row('D1', { order_type: 'delivery', delivery_pay: 'door' } as Partial<DeskRow>),
      row('D2', { order_type: 'delivery', delivery_pay: 'door', asked_at: 200 } as Partial<DeskRow>),
      row('D3', { order_type: 'delivery', delivery_pay: 'desk' } as Partial<DeskRow>),
    ]);
    expect(toPayCount(g)).toBe(4);
    expect(deskBadgeCount(g)).toBe(2);
  });
});
