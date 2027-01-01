import { describe, expect, it } from 'vitest';
import { dishDue, dishLate, orderLate, type LateDish } from './dish-late.js';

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
