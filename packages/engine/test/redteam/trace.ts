// EXPERIMENT: the minute-by-minute story of one order. node trace.mjs <family prefix> <seed> <policy> <order index> [from] [to] [nophysics]
import { driveDay, M, T0 } from './drive';
import { FAMILIES } from './families';
import { POLICIES } from './mc';
const [fam, seed, pol, idx, from, to, phys] = process.argv.slice(2);
const f = Object.keys(FAMILIES).find((x) => x.startsWith(fam!))!;
const day = FAMILIES[f]!(Number(seed));
const id = day.orders[Number(idx)]!.id;
const d = driveDay(day, POLICIES[pol!]!, { trace: true, physics: phys !== 'nophysics' });
const o = d.orders[Number(idx)]!;
console.log(f, 'seed', seed, pol, 'order', id, JSON.stringify(day.orders[Number(idx)]!.items.map((i) => `${i.id} ${i.st} ${i.cook / M}`)), `placed ${(o.placed - T0) / M} P ${((o.P - T0) / M).toFixed(1)} ready ${((o.ready - T0) / M).toFixed(1)} late ${(o.late / M).toFixed(1)}`);
const a = from === undefined ? 0 : Number(from);
const b = to === undefined ? 1e9 : Number(to);
for (const x of d.trace) { const t = Number(x.split(' ')[0]); if (from === undefined ? x.includes(id) : t >= a && t <= b) console.log(x); }
