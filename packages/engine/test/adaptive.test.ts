// EXPERIMENT (lane-05/formula-redteam): the adaptive reserve as a pure function (scenario 10, edge math) and its wiring.
import { describe, expect, it } from 'vitest';
import { adaptiveAllows, adaptiveAllowsAll, muOf, requiredSlack, riskOf, scoreOf, type AdaptivePolicy } from '../src/priority/adaptive';
import { M, T0 } from './priority-kit';
import { fridayRush, runScenario, type Scenario } from './priority-before-kit';
import { smart } from './priority-after-kit';

const P = (w: number, mu = 1, x: Partial<AdaptivePolicy> = {}): AdaptivePolicy => ({ w, mu_min: { K: mu }, ...x });
const min = (x: number): number => x * M;

describe('adaptive reserve: the formula as proposed', () => {
  it('equals s > μ·ln(w / g) on a grid (S > 0.5), and never allows s ≤ 0 or g ≤ 0', () => {
    for (const w of [10, 20, 60]) for (const mu of [0.5, 1, 1.5, 4]) for (let g = 0.5; g <= 40; g += 0.5) for (let s = 0.05; s <= 12; s += 0.1) {
      const bound = mu * Math.log(w / g);
      if (Math.abs(s - bound) < 1e-6) continue;
      expect(adaptiveAllows(P(w, mu), min(s), min(g), 'K'), `w${w} mu${mu} g${g} s${s}`).toBe(s > bound);
    }
    for (const s of [0, -1, -1e12]) expect(adaptiveAllows(P(20), s, min(100), 'K')).toBe(false);
    for (const g of [0, -1, -1e12]) expect(adaptiveAllows(P(20), min(1000), g, 'K')).toBe(false);
  });
  it('requiredSlack is the least accepted s, to the millisecond', () => {
    for (const w of [10, 20, 60]) for (const mu of [0.5, 2]) for (const g of [0.5, 1, 3, 9, 15, 59]) {
      const r = requiredSlack(P(w, mu), min(g), 'K');
      expect(adaptiveAllows(P(w, mu), r, min(g), 'K')).toBe(true);
      if (r > 1) expect(adaptiveAllows(P(w, mu), r - 1, min(g), 'K')).toBe(false);
      expect(Math.abs(r - Math.max(1, min(mu * Math.log(w / g))))).toBeLessThanOrEqual(2);
    }
  });
  it('DEFECT pinned: the temperature never changes a decision at threshold 0.5', () => {
    for (const temp_min of [0.01, 1, 5, 50, 1e6]) for (const g of [1, 5, 19]) for (const s of [0.1, 0.5, 1, 3]) expect(adaptiveAllows(P(20, 1, { temp_min }), min(s), min(g), 'K')).toBe(adaptiveAllows(P(20), min(s), min(g), 'K'));
  });
  it('DEFECT pinned: at g ≥ w the reserve is gone: 1 ms before the promise is accepted at any μ', () => {
    expect(requiredSlack(P(10, 8), min(10), 'K')).toBe(1);
    expect(requiredSlack(P(20, 8), min(20.5), 'K')).toBe(1);
  });
  it('edge inputs: no NaN, no throw, always a boolean', () => {
    const xs = [0, -0, 1e-300, 1, 1e15, Number.MAX_VALUE, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN];
    for (const w of [0, 1e-9, 20, 1e300, Number.POSITIVE_INFINITY, Number.NaN]) for (const mu of [0, 1e-9, 0.5, 1e300, Number.NaN]) for (const s of xs) for (const g of xs) {
      for (const extra of [{}, { sources: 2 }, { tail: { K: [0, 1, 2] } }, { temp_min: 0 }]) expect(typeof adaptiveAllows(P(w, mu, extra), s, g, 'K')).toBe('boolean');
      expect(Number.isNaN(requiredSlack(P(w, mu), g, 'K'))).toBe(false);
    }
    expect(Number.isNaN(scoreOf(Number.NaN, 1))).toBe(false);
    expect(muOf(P(20, 0), 'K')).toBe(0.5);
    expect(muOf(P(20, 3), 'other')).toBe(0.5);
    expect(riskOf(P(20, 0.5), 1e9, 'K')).toBe(0);
  });
  it('fixes: two sources and the empirical tail ask for more slack; sum_groups adds the risks', () => {
    expect(requiredSlack(P(20, 1, { sources: 2 }), min(5), 'K')).toBeGreaterThan(requiredSlack(P(20, 1), min(5), 'K'));
    const tail = { K: [...Array<number>(85).fill(0), ...Array<number>(15).fill(10)] };
    expect(riskOf(P(20, 1.5, { tail }), 9, 'K')).toBeCloseTo(16 / 101, 6);
    const two = [{ s_ms: min(1.8), station_id: 'K' }, { s_ms: min(1.8), station_id: 'K' }];
    expect(adaptiveAllowsAll(P(20, 1), two, min(4))).toBe(true);
    expect(adaptiveAllowsAll(P(20, 1, { sum_groups: true }), two, min(4))).toBe(false);
  });
});

describe('adaptive reserve: wiring', () => {
  const ad = (sc: Scenario, adaptive: AdaptivePolicy, on = true): Scenario => {
    const x = smart(sc, { on });
    return { ...x, config: { smart_priority: { ...(x.config!.smart_priority as object), adaptive } } };
  };
  it('the switch OFF ignores the policy; the six P-1 seeds run to the end with every w', () => {
    const base = runScenario(fridayRush()).orders;
    expect(runScenario(ad(fridayRush(), P(20), false)).orders).toEqual(base);
    for (const seed of [2026, 7, 42]) for (const stretch of [1, 2]) for (const w of [10, 20, 60]) {
      const r = runScenario(ad(fridayRush(seed, 3 * M, stretch), P(w, 0.5)));
      expect(r.orders.every((o) => Number.isFinite(o.ready) && o.ready >= T0)).toBe(true);
    }
  }, 120_000);
});
