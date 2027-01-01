import { describe, expect, it } from 'vitest';
import { dishDue, dishLate, dishLateAt, lateFromDishes, orderLate, type LateDish } from './dish-late.js';

const MIN = 60_000;
const dish = (o: Partial<LateDish> & { min?: number } = {}): LateDish => ({ stage: 'cooking', fired_at: 0, started_at: 0, prep_ms: 0, cook_ms: (o.min ?? 20) * MIN, cooked: true, ...o });
const at = (d: LateDish, min: number, pct?: number) => dishLate(d, min * MIN, pct);

describe('03b v1.0.55 KR4-3: every dish by its own time in the menu', () => {
  it('a 20 minute karahi: orange at 25, alert at 30', () => {
    expect(at(dish(), 24.99)).toBeNull();
    expect(at(dish(), 25)).toEqual({ why: 'cooking', minutes: 5, alert: false });
    expect(at(dish(), 29.99)).toMatchObject({ alert: false });
    expect(at(dish(), 30)).toEqual({ why: 'cooking', minutes: 10, alert: true });
  });
  it('a 1 minute drink: orange at 3, alert at 4, and it is not cooked', () => {
    const drink = dish({ min: 1, cooked: false });
    expect(at(drink, 2.99)).toBeNull();
    expect(at(drink, 3)).toEqual({ why: 'not_served', minutes: 2, alert: false });
    expect(at(drink, 4)).toEqual({ why: 'not_served', minutes: 3, alert: true });
  });
  it("the branch's own percent moves the orange; the alert is never before it", () => {
    expect(at(dish(), 29, 150)).toBeNull();
    expect(at(dish(), 39, 200)).toBeNull();
    expect(at(dish(), 40, 200)).toMatchObject({ alert: true });
  });
  it('the minutes are the minutes past its own time, rounded up as everywhere', () => {
    expect(at(dish(), 27.5)).toMatchObject({ minutes: 8 });
  });
  it('a dish done, served, or not fired yet is never late', () => {
    expect(at(dish({ stage: 'done' }), 90)).toBeNull();
    expect(at(dish({ stage: 'added', started_at: null, fired_at: null }), 90)).toBeNull();
    expect(dishDue(dish({ stage: 'added', started_at: null, fired_at: null }))).toBeNull();
  });
  it('a dish with no time of its own is never late', () => {
    expect(at(dish({ cook_ms: 0 }), 90)).toBeNull();
  });
});

describe('KR4-4: Start not pressed', () => {
  const waiting = dish({ min: 10, stage: 'added', started_at: null });
  it('orange two minutes after its fire, no minutes late yet', () => {
    expect(at(waiting, 1.99)).toBeNull();
    expect(at(waiting, 2)).toEqual({ why: 'press_start', minutes: null, alert: false });
  });
  it('and its minutes once its own time is over as well', () => {
    expect(at(waiting, 12.5)).toEqual({ why: 'press_start', minutes: 3, alert: false });
    expect(at(waiting, 15)).toEqual({ why: 'press_start', minutes: 5, alert: true });
  });
});

describe('KR4-1, KR4-2: the order', () => {
  it('is as late as its latest dish, also with the other dishes ready', () => {
    const seekh = dish({ min: 10, stage: 'done' });
    expect(orderLate({ dishes: [seekh, dish(), dish({ min: 18 })], promise_ms: null, now_ms: 28 * MIN })).toEqual({ minutes: 10, index: 2 });
  });
  it('Start not pressed alone does not make the order late', () => {
    expect(orderLate({ dishes: [dish({ min: 10, stage: 'added', started_at: null })], promise_ms: null, now_ms: 5 * MIN })).toBeNull();
  });
  it('a promise passed counts only while a dish still waits to be fired: no dish has a number then', () => {
    const queued = dish({ stage: 'added', started_at: null, fired_at: null });
    expect(orderLate({ dishes: [queued], promise_ms: 10 * MIN, now_ms: 14 * MIN })).toEqual({ minutes: 4, index: null });
    expect(orderLate({ dishes: [dish()], promise_ms: 10 * MIN, now_ms: 14 * MIN })).toBeNull();
    expect(orderLate({ dishes: [queued, dish()], promise_ms: 10 * MIN, now_ms: 27 * MIN })).toEqual({ minutes: 7, index: 1 });
  });
  it('nothing open: not late', () => {
    expect(orderLate({ dishes: [dish({ stage: 'done' })], promise_ms: 1, now_ms: 99 * MIN })).toBeNull();
  });
});

describe('KR4-2: the waiter counts from the dishes the hub sends, and says the very number of the Pass', () => {
  const NAMES = ['Karahi', 'Seekh', 'Lassi', 'Naan'];
  // what the hub sends of an order (apps/hub orders/round-late.ts does the same over the engine's lines)
  const sent = (dishes: readonly LateDish[], promise_ms: number | null, pct: number) => ({
    late_dishes: dishes.flatMap((d, i) => {
      const due_ms = dishDue(d);
      return due_ms === null ? [] : [{ due_ms, orange_ms: dishLateAt(d, pct)!.orange, name: NAMES[i]!, order_item_id: `L${i}` }];
    }),
    late_queue_ms: dishes.some((d) => d.stage === 'added' && d.fired_at === null) ? promise_ms : null,
  });
  const queued = dish({ stage: 'added', started_at: null, fired_at: null });
  const ORDERS: Array<[string, LateDish[], number | null, number]> = [
    ['one karahi', [dish()], 10 * MIN, 125],
    ['a karahi, a ready seekh, a drink', [dish(), dish({ min: 10, stage: 'done' }), dish({ min: 1, cooked: false, started_at: 7 * MIN })], null, 125],
    ['two late together: the first one is named', [dish(), dish()], 5 * MIN, 125],
    ['started at odd seconds', [dish({ min: 11, started_at: 12_345 }), dish({ min: 7, started_at: 4 * MIN + 777 })], null, 150],
    ['fired, Start not pressed', [dish({ min: 10, stage: 'added', started_at: null, prep_ms: 2 * MIN })], 1 * MIN, 125],
    ['one waits to be fired, one cooks', [queued, dish()], 10 * MIN, 125],
    ['all wait to be fired', [queued, queued], 10 * MIN, 125],
    ['waits, with no promise', [queued], null, 125],
    ['all served', [dish({ stage: 'served' }), dish({ stage: 'done' })], 1, 125],
  ];
  it.each(ORDERS)('%s', (_name, dishes, promise_ms, pct) => {
    const body = sent(dishes, promise_ms, pct);
    for (let now_ms = 0; now_ms <= 60 * MIN; now_ms += 7_919) {
      const pass = orderLate({ dishes, promise_ms, now_ms, orange_pct: pct });
      expect(lateFromDishes({ ...body, now_ms }), String(now_ms)).toEqual(pass === null ? null : { minutes: pass.minutes, name: pass.index === null ? null : NAMES[pass.index] });
    }
  });
  it('at the very instant it turns orange', () => {
    const body = sent([dish()], null, 125);
    expect(lateFromDishes({ ...body, now_ms: 25 * MIN - 1 })).toBeNull();
    expect(lateFromDishes({ ...body, now_ms: 25 * MIN })).toEqual({ minutes: 5, name: 'Karahi' });
  });
});

describe('[03b v1.0.55 KR4-2, KR4-4] a dish with no Start to press, and one that waits for its weight', () => {
  const M = 60_000;
  const d = { stage: 'added' as const, fired_at: 0, started_at: null, prep_ms: 0, cook_ms: 20 * M, cooked: true };
  it('no Start button: never "Press Start"; late by its own time all the same', () => {
    expect(dishLate({ ...d, start: false }, 3 * M)).toBeNull();
    expect(dishLate({ ...d, start: false }, 28 * M)).toEqual({ why: 'cooking', minutes: 8, alert: false });
    expect(dishLate(d, 3 * M)?.why).toBe('press_start');
  });
  it('waiting for its weight: no due time, so no screen counts it', () => {
    expect(dishDue({ ...d, weigh: true })).toBeNull();
    expect(dishLate({ ...d, weigh: true }, 60 * M)).toBeNull();
  });
});
