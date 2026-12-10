import { driveDay } from './drive';
import { FAMILIES } from './families';
const pol = [{ name: 'OFF', on: false }, { name: 'F2', on: true, reserve: 120_000 }, { name: 'A20', on: true, adaptive: { w: 20 } }];
for (const [f, g] of Object.entries(FAMILIES).filter(([f]) => new RegExp(process.argv[2] ?? '.').test(f))) {
  const row: string[] = [];
  for (const p of pol) {
    let late = 0, ms = 0, al = 0, rf = 0, sum = 0, fs = 0;
    for (let s = 1; s <= 12; s++) { const c = performance.now(); const r = driveDay(g(s), p); ms += performance.now() - c; late += r.orders.filter((o) => o.late > 0).length; sum += r.orders.reduce((a, o) => a + o.late, 0) / 60000; al += r.allowed; rf += r.refused; fs += r.caused; }
    row.push(`${p.name} late ${late}/${sum.toFixed(0)}m al ${al} rf ${rf} caused ${fs} ${(ms / 12).toFixed(0)}ms`);
  }
  console.log(f.padEnd(34), row.join(' | '));
}
