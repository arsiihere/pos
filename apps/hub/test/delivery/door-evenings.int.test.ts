// 12r v0.10 §10.1 R8b, R15 (12r-plan 4.7): random evenings of door money on the real commands. In the gate: a few fixed
// seeds. Many: `node tools/local/door-evenings.mjs 300 1` (this file with DOOR_EVENINGS and DOOR_SEED).
import { expect, it } from 'vitest';
import { play } from './door-evenings';

const N = Number(process.env['DOOR_EVENINGS'] ?? 0);
const FROM = Number(process.env['DOOR_SEED'] ?? 1);
// The gate's seeds were chosen among 20,000 so that together they reach every kind of tick, return, answer of the manager,
// charge and refusal the generator can make (its first 20 reach almost none of the rare ones), and
// so that 14 rules broken one at a time in the model each change at least one of them.
// Seed 18: a payment given back twice (§3.7a row 6b: the rider's cash, then "too much" to the customer) still has its number.
const GATE = [2, 3, 18, 25, 32, 37, 40, 41, 82, 88, 166, 210, 431, 583, 730, 1052, 1743, 1873, 1887, 2528, 2726, 3454, 4044, 4536, 7038, 8103, 9036, 10021, 11661, 14136, 16132, 16490, 17982];
const seeds = N > 0 ? Array.from({ length: N }, (_, i) => FROM + i) : GATE;

it('[12r R8b] every evening ends right: customers, riders, both drawers, a rebuild', { timeout: 60_000 + seeds.length * 30_000 }, async () => {
  const started = Date.now();
  const why = new Map<string, number[]>();
  const refusals = new Map<string, number>();
  let [played, calls] = [0, 0];
  const leftOut: number[] = []; // the model calls its own evening wrong: the hub was not asked, so nothing is proved for it
  for (const seed of seeds) {
    const x = await play(seed);
    if (x === null) {
      leftOut.push(seed);
      continue;
    }
    played += 1;
    calls += x.calls;
    for (const r of x.refusals) refusals.set(r, (refusals.get(r) ?? 0) + 1);
    for (const b of x.bad) {
      const k = b.replace(/01J\d+/g, 'ID').replace(/\d+/g, '#').slice(0, 220);
      why.set(k, [...(why.get(k) ?? []), seed]);
    }
    if (process.env['DOOR_STORY'] !== undefined) console.log(x.story.join('\n'), '\n', x.bad);
  }
  if (N > 0) {
    const s = (Date.now() - started) / 1000;
    console.log(`EVENINGS ${played} played, ${calls} calls, ${s.toFixed(0)} s, ${(s / Math.max(1, played)).toFixed(2)} s each`);
    if (leftOut.length > 0) console.log(`WRONG ${leftOut.length} x left out, the model itself is wrong  seeds ${leftOut.join()}`);
    for (const [k, v] of [...why].sort((a, b) => b[1].length - a[1].length)) console.log(`WRONG ${v.length} x ${k}  seeds ${v.slice(0, 6).join()}`);
    for (const [k, v] of [...refusals].sort((a, b) => b[1] - a[1])) console.log(`REFUSED ${v} x ${k}`);
  }
  expect({ why: Object.fromEntries(why), leftOut }).toEqual({ why: {}, leftOut: [] });
});
