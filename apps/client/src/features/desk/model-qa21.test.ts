import { describe, expect, it } from 'vitest';
import { groupRows, searchRows, toPayCount } from './model';
import type { DeskRow } from './data/types';

// ⚠️ 05 v1.0.81 QA21-3 (MAJOR): Token 4 (Hamza, Rs 1,767) handed over unpaid with Imran's approval left Waiting to pay
// (To pay 0 on both counters) and "Hamza" found nothing. The hub now says it is asked (`asked_at` = the approval) and
// `unpaid_handover`; the rail lists it first in Waiting to pay and the search matches the customer name shown.
const row = (id: string, o: Partial<DeskRow>) =>
  ({ bill_id: null, seating_id: null, order_id: id, order_type: 'takeaway', identifier: id, opened_at: 0, asked_at: null, has_open_request: false, place_name: null, who_name: null, phone_last4: null, ...o }) as unknown as DeskRow;

describe('[05 v1.0.81 QA21-3] an approved unpaid hand-over in Waiting to pay', () => {
  it('is counted in To pay and stands first, before bills asked earlier', () => {
    const g = groupRows([row('#2', { asked_at: 100 }), row('#4', { asked_at: 500, unpaid_handover: true, who_name: 'Hamza' }), row('#6', {})]);
    // ⚠️ 05 v1.0.90 QA25-10 (lead ruling): the token still being made (#6, pay later) is To pay too, after the asked ones
    expect(g.asked.map((r) => r.identifier)).toEqual(['#4', '#2', '#6']);
    expect(g.eating.map((r) => r.identifier)).toEqual([]);
    expect(toPayCount(g)).toBe(3);
  });
  it('"Hamza" (any case, the first letters too) finds the row that shows the name; "4" still finds it; a digit never matches a name', () => {
    const rows = [row('#4', { asked_at: 500, unpaid_handover: true, who_name: 'Hamza Ali' }), row('#5', { who_name: 'Sana' })];
    expect(searchRows(rows, 'Hamza').hits.map((r) => r.identifier)).toEqual(['#4']);
    expect(searchRows(rows, 'ham').hits.map((r) => r.identifier)).toEqual(['#4']);
    expect(searchRows(rows, 'ali').hits.map((r) => r.identifier)).toEqual(['#4']);
    expect(searchRows(rows, '4').hits.map((r) => r.identifier)).toEqual(['#4']);
    expect(searchRows(rows, 'Bilal').hits).toEqual([]);
  });
});
