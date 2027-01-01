import { describe, expect, it } from 'vitest';
import { lateCards, type LateAlertRow } from './late-groups';
import { lateNowOf } from './late-now';

// 03b v1.0.55 KR4-2, KR4-5 (QA KR-5): on one sheet the question card ("Wait / Send what's ready") and the red strip say one
// number. The notice was raised while the karahi was over the promise but not late by its own time yet, so it counts from
// the promise (4 min); the sheet counts the karahi's own time (7 min).

const MIN = 60_000;
const T0 = 1_000 * MIN;
const KARAHI = 'Chicken Karahi — Half';
const row: LateAlertRow = { alert_id: 'A1', kind: 'slip_warning', state: 'open', lock: { table_code: 'G1' }, card: { details: { item: KARAHI, station_name: 'Karahi', minutes_late: 3, late_since_ms: T0 + 3 * MIN } } };
const orders = [{ order_id: 'O1', placed_at: T0 - 20 * MIN, late_dishes: [{ order_item_id: 'L1', name: KARAHI, due_ms: T0, orange_ms: T0 + 5 * MIN }], late_queue_ms: null }];
const card = (now_ms: number) =>
  lateCards({ orders, slips: [{ alert_id: 'A1', order_ids: ['O1'] }], rows: [row], placedAt: () => null, tableNames: ['G1'], done: new Set(), now_ms, lateOf: () => lateNowOf(orders, now_ms) })[0]!;

describe('[03b v1.0.55 KR4-5 · QA KR-5] the question card says the sheet\'s number', () => {
  it('late by its own time: the strip\'s dish and minutes, the station kept', () => {
    expect(lateNowOf(orders, T0 + 7 * MIN)).toMatchObject({ name: KARAHI, minutes: 7 });
    expect(card(T0 + 7 * MIN).dish).toMatchObject({ item: KARAHI, minutes_late: 7, station_name: 'Karahi' });
  });
  it('not late by its own time yet: the notice\'s own number stays', () => {
    expect(lateNowOf(orders, T0 + 4 * MIN)).toBeNull();
    expect(card(T0 + 4 * MIN).dish).toMatchObject({ item: KARAHI, minutes_late: 1 });
  });
});
