// EXPERIMENT (lane-05/formula-redteam): the spec's own days (six P-1 seeds, +0 / +3 / +8; seed 2026 = 5a, 5b, 5c) under every
// reserve policy. Physics off = the step-0.6 harness; on = an overdue dish keeps its pan. REDTEAM_OUT: the rows as JSON.
import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { fridayRush } from './priority-before-kit';
import { M } from './priority-kit';
import { driveDay, T0, type Policy } from './redteam/drive';
import { asDay } from './redteam/as-day';

const A = (w: number, tol = 'quality'): Policy => ({ name: `A${w}${tol === 'quality' ? '' : 'bal'}`, on: true, tol, adaptive: { w } });
const POL: Policy[] = [{ name: 'OFF', on: false }, { name: 'F1', on: true, reserve: M }, { name: 'F2', on: true, reserve: 2 * M }, A(10), A(20), A(60), A(20, 'balanced')];
const r1 = (x: number): number => Math.round((x / M) * 10) / 10;

it('the official days under every policy', () => {
  const rows: unknown[] = [];
  const gateA: string[] = [];
  const gateB: string[] = [];
  for (const physics of [false, true]) for (const seed of [2026, 7, 42]) for (const stretch of [1, 2]) for (const over of [0, 3, 8]) {
    const day = asDay(fridayRush(seed, over * M, stretch));
    const hist = (o: number) => Array.from({ length: 8 }, (_, i) => (i === 0 ? o : 0)); // every 8th slot dish, §3.12
    day.overruns = { K: hist(over), H: hist(over), B: hist(over), N: [0] };
    const off = new Map(driveDay(day, POL[0]!, { physics }).orders.map((o) => [o.id, o]));
    for (const p of POL) {
      const d = driveDay(day, p, { physics });
      const late = d.orders.filter((o) => o.late > 0);
      const neu = late.filter((o) => off.get(o.id)!.late === 0);
      rows.push({ physics, seed, stretch, over, p: p.name, broken: late.length, neu: neu.map((o) => `${o.id} ${r1(o.late)}`), late: r1(late.reduce((a, o) => a + o.late, 0)), max: r1(Math.max(0, ...late.map((o) => o.late))), quote: r1(d.orders.reduce((a, o) => a + o.quote, 0) / d.orders.length), worst: r1(Math.max(...d.orders.map((o) => o.quote))), past: r1(d.pastHold), qi: r1(d.queuedIdle), allowed: d.allowed, refused: d.refused });
      if (!physics && over <= 3) for (const o of neu) gateA.push(`${p.name} seed ${seed} ×${stretch} +${over} ${o.id} late ${r1(o.late)}`);
      if (!physics && over === 8) for (const o of late) if (o.late > 5 * M) gateB.push(`${p.name} seed ${seed} ×${stretch} ${o.id} late ${r1(o.late)}`);
    }
  }
  if (process.env.REDTEAM_OUT !== undefined) writeFileSync(process.env.REDTEAM_OUT, JSON.stringify({ rows, gateA, gateB, T0 }));
  expect(rows.length).toBe(2 * 3 * 2 * 3 * POL.length);
  // the fixed reserve 2 has no new broken promise with overruns ≤ padding (P-1 (a)), as step 0.6 pinned
  expect(gateA.filter((x) => x.startsWith('F2 '))).toEqual([]);
}, 600_000);
