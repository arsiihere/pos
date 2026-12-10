// EXPERIMENT: when does an order's planned land jump by ≥ 10 min in one step, and on which event?
import { driveDay, M, T0 } from './drive';
import { FAMILIES } from './families';
import { POLICIES } from './mc';
const [fam, a, b, pols, prio] = process.argv.slice(2);
for (const f of Object.keys(FAMILIES).filter((x) => new RegExp(fam!).test(x))) for (const p of pols!.split(',')) {
  let sum = 0, late = 0, big = 0, orders = 0, worst = 0; const ex: string[] = [];
  for (let s = Number(a); s <= Number(b); s++) {
    const d = driveDay(FAMILIES[f]!(s), POLICIES[p]!, prio === undefined ? {} : { prio: prio === 'none' ? null : Number(prio) * M });
    for (const o of d.orders) { orders++; sum += o.late / M; if (o.late > 0) late++; if (o.late >= 10 * M) { big++; if (o.late > worst) { worst = o.late; ex.unshift(`${s}:${o.id} ${(o.late / M).toFixed(1)} (P ${((o.P - T0) / M).toFixed(0)}, pushes ${o.pushes})`); } } }
  }
  console.log(`prio ${prio ?? 'off'}`, f.padEnd(28), p.padEnd(7), `late ${late}, Σ ${sum.toFixed(0)} min, late ≥ 10 min: ${big} / ${orders}, worst`, ex.slice(0, 3).join('; '));
}
