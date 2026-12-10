// EXPERIMENT (lane-05/formula-redteam): the Monte Carlo runner. One JSON line per (family, policy, seed):
//   node mc.mjs <out.jsonl> <family regex> <policy,…> <first seed> <last seed> <part> <parts> [nophysics]
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { driveDay, M, type Policy } from './drive';
import { FAMILIES } from './families';

const F = (r: number, tol = 'quality'): Policy => ({ name: `F${r}`, on: true, reserve: r * M, tol });
const A = (w: number, x: Record<string, unknown> = {}, tol = 'quality', roll = false): Policy => ({ name: `A${w}`, on: true, tol, adaptive: { w, ...x }, ...(roll ? { roll } : {}) });
export const POLICIES: Record<string, Policy> = {
  OFF: { name: 'OFF', on: false }, F0: F(0), F1: F(1), F2: F(2), F3: F(3), F2bal: F(2, 'balanced'),
  A10: A(10), A20: A(20), A60: A(60), A20bal: A(20, {}, 'balanced'),
  // fixes, each alone on w = 20, then together
  'A20+floor1': A(20, { min_s_ms: M }), 'A20+floor2': A(20, { min_s_ms: 2 * M }), 'A20+src2': A(20, { sources: 2 }), 'A20+tail': A(20, { useTail: true }),
  'A20+sum': A(20, { sum_groups: true }), 'A20+max1': A(20, { max_moves: 1 }), 'A20+roll': A(20, {}, 'quality', true),
  'A20+all': A(20, { min_s_ms: M, sources: 2, useTail: true, sum_groups: true }, 'quality', true),
  'A20+all2': A(20, { min_s_ms: 2 * M, sources: 2, useTail: true, sum_groups: true }, 'quality', true),
};
for (const w of [5, 15, 30, 40, 100, 200, 1000]) POLICIES[`A${w}`] = A(w);
for (const temp_min of [1, 5, 20]) for (const threshold of [0.5, 0.7]) POLICIES[`A20 T${temp_min} c${threshold}`] = A(20, { temp_min, threshold });

const CODE = { dine_in: 'd', takeaway: 't', delivery: 'x' } as const;
const [out, fam, pols, a, b, part, parts, phys] = process.argv.slice(2);
if (out !== undefined) {
  const done = new Set<string>(existsSync(out) ? readFileSync(out, 'utf8').split('\n').filter((x) => x.endsWith('}')).map((x) => { const j = JSON.parse(x) as { f: string; seed: number }; return `${j.f}|${j.seed}`; }) : []); // resumable
  const r1 = (x: number): number => Math.round((x / M) * 100) / 100;
  for (const f of Object.keys(FAMILIES).filter((x) => new RegExp(fam!).test(x))) for (let seed = Number(a); seed <= Number(b); seed++) {
    if (seed % Number(parts) !== Number(part)) continue;
    if (done.has(`${f}|${seed}`)) continue;
    let buf = '';
    for (const p of pols!.split(',')) {
      const pol = POLICIES[p];
      if (pol === undefined) throw new Error(`no policy ${p}`);
      try {
        const d = driveDay(FAMILIES[f]!(seed), pol, { physics: phys !== 'nophysics' });
        const ms = [...d.passMs].sort((x, y) => x - y);
        buf += `${JSON.stringify({ f, p, seed, o: d.orders.map((o) => [CODE[o.type] + (o.pickup ? 'p' : ''), r1(o.late), r1(o.early), r1(o.quote), r1(o.wait), r1(o.fireWait), r1(o.rider), o.pushes, o.flips, o.jumps, o.reversals, r1(o.past)]), ph: r1(d.pastHold), phm: r1(d.pastHoldMax), phn: [d.phantom, d.phantomSmart, d.fired], qi: r1(d.queuedIdle), al: d.allowed, rf: d.refused, fs: d.falseSafe, ca: d.caused, ms: [ms[Math.floor(ms.length / 2)], ms[Math.floor(ms.length * 0.95)], ms[ms.length - 1]].map((x) => Math.round((x ?? 0) * 100) / 100), mv: d.moves.map((m) => [m.where[0], m.st, r1(m.s), r1(m.g), r1(m.by), r1(m.late)]), nan: d.nan })}\n`;
      } catch (e) {
        buf += `${JSON.stringify({ f, p, seed, crash: String(e).slice(0, 300) })}\n`;
      }
    }
    appendFileSync(out, buf);
  }
}
