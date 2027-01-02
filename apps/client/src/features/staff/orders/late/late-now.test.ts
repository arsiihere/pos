// ⚠️ 03b v1.0.55 KR4-2: the waiter's minutes late, live, from what the hub sent; the latest dish by name.
import { orderLate, type LateDish } from '@pos/domain';
import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../../../i18n';
import type { MapTile } from '../../tables/contracts';
import { tileFace } from '../../tables/map/FloorTile';
import { tileLate, tileLateMin } from '../../tables/map/filters';
import { promiseBox } from '../../tables/sheet/u3-model';
import { lateNowOf, lateText } from './late-now';

const MIN = 60_000;
const dish = (name: string | null, due_ms: number, orange_ms = due_ms + 2 * MIN) => ({ order_item_id: `L-${name}`, name, due_ms, orange_ms });
const tile = (o: Partial<MapTile>): MapTile =>
  ({ table_id: 'T1', name: 'T1', seats: 4, archived: false, state: 'ORDERED', seating_id: 'S', joined_table_names: [], bill_requested_at: null, next_promise_ms: null, ...o }) as MapTile;

afterEach(() => setLanguage('en'));

describe('[03b v1.0.55 KR4-2] late, on the waiter\'s screens', () => {
  const sent = { late_dishes: [dish('Karahi', 20 * MIN, 25 * MIN), dish('Lassi', 21 * MIN, 23 * MIN)], late_queue_ms: null };

  it('the latest dish past its own orange, counted from its due time; nothing before; an older hub = undefined', () => {
    expect(lateNowOf([sent], 23 * MIN - 1)).toBeNull();
    expect(lateNowOf([sent], 23 * MIN)).toEqual({ minutes: 2, name: 'Lassi', due_ms: 21 * MIN });
    expect(lateNowOf([sent], 28 * MIN)).toEqual({ minutes: 8, name: 'Karahi', due_ms: 20 * MIN });
    expect(lateNowOf([{}], 28 * MIN)).toBeUndefined();
  });

  it('over several orders the earliest waiting promise counts, a late dish wins over it', () => {
    const orders = [{ late_dishes: [], late_queue_ms: 30 * MIN }, { late_dishes: [], late_queue_ms: 26 * MIN }];
    expect(lateNowOf(orders, 28 * MIN)).toEqual({ minutes: 2, name: null, due_ms: 26 * MIN });
    expect(lateNowOf([...orders, sent], 28 * MIN)?.name).toBe('Karahi');
  });

  it("the Pass's number at every half minute", () => {
    const line = (at: number, cook_ms: number): LateDish => ({ stage: 'cooking', started_at: at, fired_at: at, prep_ms: 0, cook_ms, cooked: true });
    const lines = [line(0, 20 * MIN), line(5 * MIN, 10 * MIN)];
    const facts = { late_dishes: [dish('Karahi', 20 * MIN, 25 * MIN), dish('Lassi', 15 * MIN, 17.5 * MIN)], late_queue_ms: null };
    for (let now = 0; now < 60 * MIN; now += MIN / 2) {
      const pass = orderLate({ dishes: lines, promise_ms: null, now_ms: now });
      expect(lateNowOf([facts], now)?.minutes ?? null, `at ${now / MIN}`).toBe(pass?.minutes ?? null);
    }
  });

  it('the words: "Karahi 8 min late", without a name "8 min late"; Urdu', () => {
    expect(lateText({ name: 'Karahi', minutes: 8 })).toBe('Karahi 8 min late');
    expect(lateText({ name: null, minutes: 8 })).toBe('8 min late');
    setLanguage('ur');
    expect(lateText({ name: 'Karahi', minutes: 8 })).toContain('منٹ لیٹ');
  });

  it('the tile, its face and the sheet\'s box read it; an older hub\'s tile keeps its promise', () => {
    const t = tile({ ...sent, late_promise_ms: 10 * MIN });
    expect(tileLateMin(t, 15 * MIN)).toBeNull(); // the promise passed, no dish is late by its own time
    expect(tileLate(t, 28 * MIN)).toEqual({ minutes: 8, name: 'Karahi', due_ms: 20 * MIN });
    expect(tileFace(t, 28 * MIN)).toMatchObject({ kind: 'late', number: { label: 'Karahi', value: '8 min' } });
    expect(promiseBox([], t, 28 * MIN)).toEqual({ kind: 'late', minutes: 8, due_ms: 20 * MIN, dish: 'Karahi' });
    expect(tileLate(tile({ late_promise_ms: 10 * MIN }), 15 * MIN)).toEqual({ minutes: 5, name: null, due_ms: 10 * MIN });
  });
});
