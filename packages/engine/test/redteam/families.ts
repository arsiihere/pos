// EXPERIMENT (lane-05/formula-redteam): the seeded day generators, one per scenario family. A day depends only on
// (family, seed), never on the policy; a dish's overrun is a hash of (seed, dish id), so every policy meets the same luck.
import { M, T0, type Day, type Item, type Order, type OType, type Station } from './drive';

export type Rng = () => number;
export function rng(seed: number): Rng { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
  };
}
const hash = (seed: number, s: string): number => { let h = (2_166_136_261 ^ seed) >>> 0; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16_777_619) >>> 0; return h; };
const dishRng = (seed: number, id: string, salt = ''): Rng => rng(hash(seed, id + salt));
const HOLD: Record<string, number> = { K: 8 * M, H: 8 * M, B: 5 * M, N: 3 * M, F: 5 * M };
const half = (x: number): number => Math.round(x * 2) / 2;

// ---- overrun shapes, minutes, all with the same mean (the formula gets the same μ for each) ------------------------
export type Shape = (r: Rng, mean: number) => number;
export const SHAPES: Record<string, Shape> = {
  exponential: (r, m) => -m * Math.log(1 - r()),
  lognormal: (r, m) => { const sg = 1.2; const z = Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()); return Math.exp(Math.log(m) - (sg * sg) / 2 + sg * z); },
  pareto: (r, m) => Math.min(60, 0.5 * m * (Math.pow(1 - r(), -1 / 1.5) - 1)), // Lomax α 1.5: mean λ/(α − 1) = 2λ, cut at 60
  bimodal: (r, m) => (r() < m / 10 ? 10 : 0),
  bounded: (r, m) => { const x = r(); return x < (2 * m) / 3 ? 3 * r() : 0; }, // never past the padding (3)
};
const history = (seed: number, shape: Shape, mean: (st: string) => number, sts: readonly string[], n = 200): Record<string, number[]> =>
  Object.fromEntries(sts.map((st) => { const r = rng(hash(seed, `hist-${st}`)); return [st, Array.from({ length: n }, () => Math.min(60, shape(r, mean(st))))]; }));

// ---- the mixed rush: the §3.12 generator's shape with three order types, rounds, joined tables and pickups ---------
const RUSH: Station[] = [{ id: 'K', cap: 3 }, { id: 'H', cap: 2 }, { id: 'B', cap: 4 }, { id: 'F', cap: 4 }, { id: 'N', cap: 12, batch: true }];
const IDS = RUSH.map((x) => x.id);
const MAINS = [['K', 'kar', 18, 25], ['H', 'han', 15, 18], ['B', 'bbq', 10, 15]] as const;
function rushOrders(seed: number, stretch: number, n = 30): Order[] {
  const r = rng(hash(seed, 'orders'));
  const out: Order[] = [];
  let t = 0;
  const type = (): OType => { const x = r(); return x < 0.5 ? 'dine_in' : x < 0.78 ? 'takeaway' : 'delivery'; };
  const items = (id: string, mains: number, fish: boolean): Item[] => {
    const its: Item[] = [];
    for (let j = 0; j < mains; j++) { const m = MAINS[Math.floor(r() * 3)]!; its.push({ id: `${id}-${m[1]}${j}`, st: m[0], cook: Math.round(m[2] + r() * (m[3] - m[2])) * M, hold: HOLD[m[0]]! }); }
    if (fish) its.push({ id: `${id}-fish`, st: 'F', cook: Math.round(28 + r() * 12) * M, hold: HOLD.F! });
    its.push({ id: `${id}-naan`, st: 'N', cook: 4 * M, units: 2 + Math.floor(r() * 5), batch: true, hold: HOLD.N! });
    return its;
  };
  for (let k = 1; k <= n; k++) {
    const peak = t > 40 && t < 100;
    t += half(peak ? 1 + r() * 2 : 2 + r() * 4);
    const ty = type();
    const id = `${ty === 'dine_in' ? 'D' : ty === 'takeaway' ? 'T' : 'V'}${String(k).padStart(2, '0')}`;
    const at = T0 + Math.round(t * stretch * 2) * (M / 2);
    const o: Order = { id, at, type: ty, items: items(id, 1 + (r() < 0.45 ? 1 : 0), r() < 0.15), key: `t:${id}` };
    const px = r();
    const lead = half(35 + r() * 30) * M;
    const rd = half(-5 + r() * 10) * M;
    if (ty === 'takeaway' && px < 0.35) o.pickup = at + lead;
    if (ty === 'delivery') { if (px < 0.5) { o.pickup = at + lead; o.rider = at + lead + rd; } else o.rider = Number.NaN; }
    out.push(o);
    const extra = r();
    if (ty === 'dine_in' && extra < 0.25) out.push({ id: `${id}r2`, at: at + half(12 + r() * 10) * M, type: 'dine_in', key: o.key!, follow_up: true, items: items(`${id}r2`, 1, false) });
    else if (ty === 'dine_in' && extra < 0.35) out.push({ id: `${id}j`, at, type: 'dine_in', key: o.key!, items: items(`${id}j`, 1, false) });
  }
  for (const o of out) if (o.rider !== undefined && Number.isNaN(o.rider)) delete o.rider; // ASAP delivery: the rider comes at the promise
  return out;
}
type Over = (id: string, st: string, cook: number, t: number) => number;
const overOf = (seed: number, shape: Shape, mean: (st: string) => number): Over => (id, st) => Math.round(Math.min(60, shape(dishRng(seed, id), mean(st))) * 10) * (M / 10);
// the §3.12 script: every 6th slot dish 3 min early, every 8th `over` late
function script(orders: readonly Order[], over: number): Over {
  const d = new Map<string, number>();
  let n = 0;
  for (const o of orders) for (const i of o.items) { if (i.batch === true) continue; n++; if (n % 6 === 0) d.set(i.id, -3 * M); else if (n % 8 === 0) d.set(i.id, over); }
  return (id) => d.get(id) ?? 0;
}
const scriptHist = (over: number): Record<string, number[]> => Object.fromEntries(IDS.map((s) => [s, s === 'N' ? [0] : [over / M, 0, 0, 0, 0, 0, 0, 0]]));
const same = (m: number) => (): number => m;

const rush = (seed: number, stretch: number, shape: string, mean = 0.75, x: Partial<Day> = {}): Day => ({
  stations: RUSH, orders: rushOrders(seed, stretch), extra: overOf(seed, SHAPES[shape]!, same(mean)), overruns: history(seed, SHAPES[shape]!, same(mean), IDS), ...x,
});
const scripted = (seed: number, stretch: number, over: number): Day => { const orders = rushOrders(seed, stretch); return { stations: RUSH, orders, extra: script(orders, over), overruns: scriptHist(over) }; };

const TY: OType[] = ['dine_in', 'takeaway', 'delivery'];
const main = (id: string, st: string, cook: number): Item => ({ id, st, cook: cook * M, hold: HOLD[st]! });

export const FAMILIES: Record<string, (seed: number) => Day> = {
  // 1. baselines
  '1a rush 5a (+3)': (s) => scripted(s, 1, 3 * M),
  '1b overrun day 5b (+8)': (s) => scripted(s, 1, 8 * M),
  '1c normal night 5c (+3)': (s) => scripted(s, 2, 3 * M),
  '1d all overruns ≤ padding': (s) => rush(s, 1.7, 'bounded'),
  '1e S1–S5 jittered': (s) => {
    const r = rng(hash(s, 's'));
    const k = s % 5;
    const j = (): number => half(r() * 3);
    const ty = (): OType => TY[Math.floor(r() * 3)]!;
    const ex = { extra: overOf(s, SHAPES.exponential!, same(1)), overruns: history(s, SHAPES.exponential!, same(1), ['K', 'F', 'N']) };
    const A: Order = { id: 'A', at: T0, type: ty(), items: [main('A-fish', 'F', 40), main('A-kar', 'K', 20)] };
    const F = { id: 'F', cap: 4 };
    if (k === 0) return { stations: [{ id: 'K', cap: 1 }, F], orders: [A, { id: 'B', at: T0 + half(1 + r() * 18) * M, type: ty(), items: [main('B-kar', 'K', 20)] }], ...ex };
    if (k === 1) return { stations: [{ id: 'K', cap: 2 }, F], busy: [{ id: 'Z-kar', st: 'K', at: T0 - 10 * M, cook: 30 * M }], orders: [A, { id: 'B', at: T0 + half(1 + r() * 18) * M, type: ty(), items: [main('B-kar', 'K', 20)] }], ...ex };
    if (k === 2) return { stations: [{ id: 'N', cap: 6, batch: true }], orders: Array.from({ length: 6 }, (_, i) => ({ id: `N${i}`, at: T0 + half(i * 2 + j()) * M, type: ty(), items: [{ id: `N${i}-naan`, st: 'N', cook: 5 * M, units: 2 + Math.floor(r() * 4), batch: true, hold: 3 * M }] })), ...ex };
    if (k === 3) return { stations: [{ id: 'K', cap: 1 }, F], orders: [{ id: 'X', at: T0, type: ty(), items: [main('X-kar', 'K', 20)] }, { id: 'S', at: T0 + (1 + j()) * M, type: ty(), items: [main('S-fish', 'F', 30), main('S-kar', 'K', 20)] }, { id: 'Q', at: T0 + (4 + j()) * M, type: ty(), items: [main('Q-kar', 'K', 20)] }], ...ex };
    return { stations: [{ id: 'K', cap: 1 }], busy: [{ id: 'Z-kar', st: 'K', at: T0 - 5 * M, cook: 20 * M }], orders: [8, 9, 10].map((c, i) => ({ id: `Q${i}`, at: T0 + half(i * 0.5 + r()) * M, type: TY[i]!, items: [main(`Q${i}-kar`, 'K', c)] })), ...ex };
  },
  // 2. overrun shapes, the same mean 0.75 min (the same μ goes to the formula)
  '2a exponential': (s) => rush(s, 1.7, 'exponential'),
  '2b lognormal': (s) => rush(s, 1.7, 'lognormal'),
  '2c Pareto': (s) => rush(s, 1.7, 'pareto'),
  '2d bimodal (+10)': (s) => rush(s, 1.7, 'bimodal'),
  '2e station slows 30 min': (s) => { // Karahi cooks 40 % slower for dishes started in [60, 90) min; history is the calm μ
    const d = rush(s, 1.7, 'exponential', 0.5);
    return { ...d, extra: (id, st, cook, t) => d.extra(id, st, cook, t) + (st === 'K' && t >= T0 + 60 * M && t < T0 + 90 * M ? Math.round(0.4 * cook) : 0) };
  },
  // 3. wrong μ (truth: exponential, mean 1.5 unless said)
  '3a cold start (no history)': (s) => rush(s, 1.7, 'exponential', 1.5, { overruns: {} }),
  '3b μ from a quiet week': (s) => rush(s, 1.7, 'exponential', 1.5, { overruns: history(s, SHAPES.exponential!, same(0.3), IDS) }),
  '3c yesterday’s other chef': (s) => { const slow = s % 2 === 0; return rush(s, 1.7, 'exponential', slow ? 2 : 0.3, { overruns: history(s, SHAPES.exponential!, same(slow ? 0.3 : 2), IDS) }); },
  '3d μ shared by unlike stations': (s) => { const m = (st: string): number => (st === 'K' ? 2.5 : 0.2); return { ...rush(s, 1.7, 'exponential'), extra: overOf(s, SHAPES.exponential!, m), overruns: Object.fromEntries(IDS.map((i) => [i, [0.66]])) }; },
  // 4. chains: one table's long dish holds a late karahi booking; a stream of short (1–3 min) dishes each asks to go before it
  '4 chains on one table': (s) => {
    const r = rng(hash(s, 'c'));
    const orders: Order[] = [];
    for (let k = 0; k < 4; k++) {
      const b = k * 45;
      const L = 34 + Math.round(r() * 8);
      orders.push({ id: `A${k}`, at: T0 + b * M, type: TY[k % 3]!, items: [main(`A${k}-fish`, 'F', L), main(`A${k}-kar`, 'K', 8 + Math.round(r() * 6))] });
      let t = b + 1;
      for (let j = 0; j < 12; j++) { t += half(0.5 + r() * 3.5); orders.push({ id: `C${k}${String(j).padStart(2, '0')}`, at: T0 + t * M, type: TY[Math.floor(r() * 3)]!, items: [main(`C${k}${String(j).padStart(2, '0')}-kar`, 'K', r() < 0.7 ? 1 + Math.round(r() * 2) : 6 + Math.round(r() * 4))] }); }
    }
    return { stations: [{ id: 'K', cap: 1 + (s % 2) }, { id: 'F', cap: 4 }], orders, extra: overOf(s, SHAPES.exponential!, same(0.5)), overruns: history(s, SHAPES.exponential!, same(0.5), ['K', 'F']) };
  },
  // 5. many small gains: 3–6 min dishes and short gaps
  '5 many 1–3 min gains': (s) => small(s, 'exponential', 0.5),
  // scenarios 2 and 3 again where pushes are dense (a normal rush makes about one a day, too few to judge a shape or a μ)
  '12a small gains, exponential 1.5': (s) => small(s, 'exponential', 1.5),
  '12b small gains, lognormal 1.5': (s) => small(s, 'lognormal', 1.5),
  '12c small gains, Pareto 1.5': (s) => small(s, 'pareto', 1.5),
  '12d small gains, bimodal 1.5': (s) => small(s, 'bimodal', 1.5),
  '12e small gains, all ≤ padding': (s) => small(s, 'bounded', 0.75),
  '12f small gains, cold start': (s) => ({ ...small(s, 'exponential', 1.5), overruns: {} }),
  '12g small gains, μ from a quiet week': (s) => ({ ...small(s, 'exponential', 1.5), overruns: history(s, SHAPES.exponential!, same(0.3), ['K', 'B']) }),
  '12h small gains, μ too high (calm chef)': (s) => ({ ...small(s, 'exponential', 0.3), overruns: history(s, SHAPES.exponential!, same(2), ['K', 'B']) }),
  // 6. big orders against small ones
  '6 big orders vs small': (s) => {
    const r = rng(hash(s, 'b'));
    const orders: Order[] = [];
    let t = 0;
    for (let k = 0; k < 18; k++) {
      t += half(1 + r() * 5);
      const big = r() < 0.4;
      const id = `${big ? 'BIG' : 'sm'}${String(k).padStart(2, '0')}`;
      const n = big ? 2 + Math.floor(r() * 2) : 1;
      orders.push({ id, at: T0 + t * M, type: TY[Math.floor(r() * 3)]!, items: [...Array.from({ length: n }, (_, j) => main(`${id}-kar${j}`, 'K', big ? 20 + Math.round(r() * 10) : 5 + Math.round(r() * 4))), ...(big && r() < 0.5 ? [main(`${id}-fish`, 'F', 35)] : [])] });
    }
    return { stations: [{ id: 'K', cap: 3 }, { id: 'F', cap: 4 }], orders, extra: overOf(s, SHAPES.exponential!, same(0.75)), overruns: history(s, SHAPES.exponential!, same(0.75), ['K', 'F']) };
  },
  // 7. bursts on top of a calm night
  '7a 15 orders in 3 min': (s) => burst(s, 15, 3, () => null),
  '7b bus: 40 guests dine-in': (s) => burst(s, 13, 4, () => 'dine_in'), // 13 tables of about 3
  '7c delivery platform burst': (s) => burst(s, 12, 2, () => 'delivery'),
  // 9. human truth (exponential 0.75; only the taps lie)
  '9a Start forgotten (30 %)': (s) => rush(s, 1.7, 'exponential', 0.75, { startTap: (id) => (dishRng(s, id, 'S')() < 0.3 ? null : 0) }),
  '9b Done forgotten (10 %, +10)': (s) => rush(s, 1.7, 'exponential', 0.75, { doneTap: (id) => (dishRng(s, id, 'D')() < 0.1 ? 10 * M : 0) }),
  '9c taps 1–4 min late': (s) => rush(s, 1.7, 'exponential', 0.75, { startTap: (id) => Math.round(1 + dishRng(s, id, 'S')() * 3) * M, doneTap: (id) => Math.round(dishRng(s, id, 'D')() * 3) * M }),
  '9d Start + Done together (25 %)': (s) => rush(s, 1.7, 'exponential', 0.75, { double: (id) => dishRng(s, id, '2')() < 0.25 }),
  '9e naan: Wait to fill 3': (s) => rush(s, 1.7, 'exponential', 0.75, { stations: RUSH.map((x) => (x.batch === true ? { ...x, fire: { policy: 'wait_to_fill', wait_ms: 3 * M } } : x)) }),
  '9f naan: Full loads only': (s) => rush(s, 1.7, 'exponential', 0.75, { stations: RUSH.map((x) => (x.batch === true ? { ...x, fire: { policy: 'full_only', wait_ms: 3 * M } } : x)) }),
  // 11. nastier
  '11a a Karahi burner dies 30 min': (s) => rush(s, 1.7, 'exponential', 0.75, { capacity: [{ at: T0 + 60 * M, st: 'K', cap: 2 }, { at: T0 + 90 * M, st: 'K', cap: null }] }),
  '11b long dishes overrun more': (s) => { // the overrun grows with the dish; μ is one number per station
    const d = rush(s, 1.7, 'exponential');
    return { ...d, extra: (id, _st, cook) => Math.round(Math.min(60, SHAPES.exponential!(dishRng(s, id), 0.75) * (cook / (15 * M)) ** 2) * 10) * (M / 10) };
  },
};
function small(s: number, shape: string, mean: number): Day {
  const r = rng(hash(s, 'g'));
  const orders: Order[] = [];
  let t = 0;
  for (let k = 0; k < 40; k++) {
    t += half(0.5 + r() * 2);
    const sync = r() < 0.4;
    orders.push({ id: `G${String(k).padStart(2, '0')}`, at: T0 + t * M, type: TY[Math.floor(r() * 3)]!, items: [main(`G${k}-kar`, 'K', 2 + Math.round(r() * 3)), ...(sync ? [main(`G${k}-bbq`, 'B', 8 + Math.round(r() * 6))] : [])] });
  }
  return { stations: [{ id: 'K', cap: 2 }, { id: 'B', cap: 6 }], orders, extra: overOf(s, SHAPES[shape]!, same(mean)), overruns: history(s, SHAPES[shape]!, same(mean), ['K', 'B']) };
}
function burst(seed: number, n: number, span: number, ty: () => OType | null): Day {
  const d = rush(seed, 2, 'exponential');
  const r = rng(hash(seed, 'burst'));
  const at0 = T0 + 45 * M;
  const add: Order[] = [];
  for (let k = 0; k < n; k++) {
    const type = ty() ?? TY[Math.floor(r() * 3)]!;
    const id = `X${String(k).padStart(2, '0')}`;
    const m = MAINS[Math.floor(r() * 3)]!;
    add.push({ id, at: at0 + half(r() * span) * M, type, items: [main(`${id}-${m[1]}`, m[0], Math.round(m[2] + r() * (m[3] - m[2]))), { id: `${id}-naan`, st: 'N', cook: 4 * M, units: 2 + Math.floor(r() * 4), batch: true, hold: 3 * M }] });
  }
  return { ...d, orders: [...d.orders, ...add] };
}
