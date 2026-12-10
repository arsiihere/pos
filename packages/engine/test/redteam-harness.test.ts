// EXPERIMENT (lane-05/formula-redteam): the Monte Carlo driver with physics off is the BEFORE / AFTER harness: the six
// P-1 seeds at +3 and +8 give the same P and the same ready time for every order (OFF, fixed reserve 1 and 2, adaptive).
import { describe, expect, it } from 'vitest';
import { fridayRush, runScenario, type Scenario } from './priority-before-kit';
import { asDay } from './redteam/as-day';
import { smart } from './priority-after-kit';
import { M } from './priority-kit';
import { driveDay, type Policy } from './redteam/drive';

describe('red-team driver', () => {
  it('equals the step-0.6 harness order for order (physics off)', () => {
    for (const seed of [2026, 7, 42]) for (const stretch of [1, 2]) for (const over of [3, 8]) {
      const sc = fridayRush(seed, over * M, stretch);
      const cases: Array<[Policy, Scenario]> = [
        [{ name: 'OFF', on: false }, sc],
        [{ name: 'F1', on: true, reserve: M }, smart(sc, { reserve: M })],
        [{ name: 'F2', on: true, reserve: 2 * M }, smart(sc)],
        [{ name: 'A20', on: true, adaptive: { w: 20 } }, (() => { const x = smart(sc); return { ...x, config: { smart_priority: { enabled: true, adaptive: { w: 20, mu_min: {} } } } }; })()],
      ];
      for (const [p, ref] of cases) {
        const want = Object.fromEntries(runScenario(ref).orders.map((o) => [o.id, [o.P, o.ready]]));
        const got = Object.fromEntries(driveDay(asDay(sc), p, { physics: false }).orders.map((o) => [o.id, [o.P, o.ready]]));
        expect(got, `${seed} ×${stretch} +${over} ${p.name}`).toEqual(want);
      }
    }
  }, 300_000);
});
