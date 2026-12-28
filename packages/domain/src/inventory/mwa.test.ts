import { describe, expect, it } from 'vitest';
import * as root from '../index';
import type { Unit } from '../units';
import { BUILTIN_UNITS } from './conversions';
import { divRound as saleCostDivRound } from './sale-cost';
import {
  compareSteps,
  costStart,
  divRound,
  exceedsLargeQuantity,
  foldItemCost,
  initialFoldState,
  isRestartSet,
  onHand,
  qtyStockUnits,
  stateForUnit,
  stepItemCost,
  type CostHistory,
  type ItemFoldState,
  type ItemStep,
  unitRun,
} from './mwa';

// 08 v1.4 Part D §10.1 tests 1, 2, 2b, 3, 4 (pure) + the S19 guard predicate.

const move = (seq: number, day_seq: number, qty_signed: number, price_total_minor?: string, order_seq = seq, stock_unit: Unit = 'g'): ItemStep => ({
  kind: 'move',
  order_seq,
  seq,
  line_no: 0,
  day_seq,
  stock_unit,
  qty_signed,
  ...(price_total_minor === undefined ? {} : { price_total_minor }),
});
const count = (seq: number, day_seq: number, qty: number | null, stock_unit: Unit = 'g'): ItemStep => ({ kind: 'raw_count', order_seq: seq, seq, line_no: 0, day_seq, stock_unit, qty });
const steps = (list: readonly ItemStep[], from: ItemFoldState = initialFoldState()): ItemFoldState => list.reduce((s, st) => stepItemCost(s, st), from);
const view = (s: ItemFoldState) => ({ avg_micro: s.avg_micro, on_hand: onHand(s), max_seen: s.max_seen });

describe('[08d §10.1] MWA fold (packages/domain/src/inventory/mwa.ts)', () => {
  it('[08d #1] MWA: first priced receipt; weighted second; on_hand ≤ 0 → landed; unpriced; one divRound; max values exact', () => {
    // paye 18 500 g for Rs 33 300 (3 330 000 minor) → 3 330 000 × 10⁶ / 18 500 = 180 000 000 µ-minor per g
    const s1 = stepItemCost(initialFoldState(), move(1, 10, 18_500, '3330000'));
    expect(view(s1)).toEqual({ avg_micro: '180000000', on_hand: 18_500, max_seen: 18_500 });
    // weighted second: 1 500 g for Rs 3 000 → (18 500 × 180 000 000 + 300 000 × 10⁶) / 20 000 = 181 500 000
    const s2 = stepItemCost(s1, move(2, 10, 1_500, '300000'));
    expect(view(s2)).toEqual({ avg_micro: '181500000', on_hand: 20_000, max_seen: 18_500 });
    // unpriced: on_hand only
    const s3 = stepItemCost(s2, move(3, 10, 500));
    expect(view(s3)).toEqual({ avg_micro: '181500000', on_hand: 20_500, max_seen: 18_500 });
    // the input state is never mutated (live apply = one pure step)
    expect(view(s1)).toEqual({ avg_micro: '180000000', on_hand: 18_500, max_seen: 18_500 });

    // on_hand ≤ 0 → landed price: counted 0, then 4 g for 10 minor → 10 × 10⁶ / 4 = 2 500 000
    const zero: ItemFoldState = { avg_micro: '5', anchor: { day_seq: 10, order_seq: 5, qty: 0 }, pending: [], max_seen: 7, stock_unit: 'g', unit_from_seq: 1, unpriced_qty: 0 };
    expect(stepItemCost(zero, move(6, 10, 4, '10')).avg_micro).toBe('2500000');
    // negative on_hand (waste after a 0 count) → landed too
    const negative = stepItemCost(zero, move(6, 10, -3));
    expect(onHand(negative)).toBe(-3);
    expect(stepItemCost(negative, move(7, 10, 4, '10')).avg_micro).toBe('2500000');

    // one divRound per update: on_hand 1 at 2 µ, 3 g for 1 minor → (1 × 2 + 1 × 10⁶) / 4 = 250 000.5 → 250 001
    // (rounding the line's unit price first would give (2 + 3 × 333 333) / 4 = 250 000.25 → 250 000)
    const small: ItemFoldState = { avg_micro: '2', anchor: { day_seq: 10, order_seq: 1, qty: 1 }, pending: [], max_seen: 1, stock_unit: 'g', unit_from_seq: 1, unpriced_qty: 0 };
    expect(stepItemCost(small, move(2, 10, 3, '1')).avg_micro).toBe('250001');

    // max values stay exact as strings: 1 g for 10¹⁰ minor → 10¹⁶ µ (> 2⁵³); then 10⁹ g for 10¹⁰ minor
    const big1 = stepItemCost(initialFoldState(), move(1, 10, 1, '10000000000'));
    expect(big1.avg_micro).toBe('10000000000000000');
    const big2 = stepItemCost(big1, move(2, 10, 1_000_000_000, '10000000000'));
    expect(big2.avg_micro).toBe(divRound(10n ** 16n + 10n ** 16n, 1_000_000_001n).toString());
    expect(big2.avg_micro).toBe('20000000');
    expect(onHand(big2)).toBe(1_000_000_001);

    // G-6: the fold reads no item kind — a packet's priced lines update avg like any item. The packet rule now lives
    // at read time: see the hub `todaysCost` test "[08d #1] a packet's cost is always menu".
  });

  it('[08d #2] S7 via stepItemCost: anchor by business day; later moves; null never anchors; late count and recount re-anchor; no anchor → all moves; pending pruned', () => {
    // no anchor → Σ of all moves
    const noAnchor = steps([move(100, 10, 1_000, '200000'), move(101, 10, -100), move(200, 20, 300)]);
    expect(onHand(noAnchor)).toBe(1_200);
    expect(noAnchor.anchor).toBeNull();

    // day 1 (day_seq 10): receipt 1 000, count 400 → anchor; the receipt before it is pruned
    const a = steps([move(100, 10, 1_000, '200000'), count(105, 10, 400)]);
    expect(a.anchor).toEqual({ day_seq: 10, order_seq: 105, qty: 400 });
    expect(a.pending).toEqual([]);
    expect(onHand(a)).toBe(400);
    // the anchor day's moves ordered after the count are added
    const b = steps([move(106, 10, 50)], a);
    expect(onHand(b)).toBe(450);
    // later business days' moves are added (receipt, raw waste)
    const c = steps([move(200, 20, 300), move(201, 20, -100)], b);
    expect(onHand(c)).toBe(650);
    // a null count never anchors (and is not seen by the guard)
    const d = steps([count(210, 20, null)], c);
    expect(d.anchor).toEqual(c.anchor);
    expect(onHand(d)).toBe(650);
    expect(d.max_seen).toBe(1_000);
    // late count: day 3 (day_seq 30) receipt 500 first, then day 2's count next morning (600) → anchor day 2;
    // day 2's moves are inside the count, day 3's receipt stays
    const e = steps([move(300, 30, 500), count(301, 20, 600)], d);
    expect(e.anchor).toEqual({ day_seq: 20, order_seq: 301, qty: 600 });
    expect(e.pending).toEqual([{ day_seq: 30, order_seq: 300, qty_signed: 500 }]);
    expect(onHand(e)).toBe(1_100);
    // recount of day 2 re-anchors
    const f = steps([count(302, 20, 620)], e);
    expect(f.anchor).toEqual({ day_seq: 20, order_seq: 302, qty: 620 });
    expect(onHand(f)).toBe(1_120);
    // a count for an older business day (day 1, late) does not re-anchor
    const g = steps([count(303, 10, 10)], f);
    expect(g.anchor).toEqual(f.anchor);
    expect(onHand(g)).toBe(1_120);
    // day 3's count prunes day 3's receipt ordered before it
    const h = steps([count(310, 30, 700)], g);
    expect(h.pending).toEqual([]);
    expect(onHand(h)).toBe(700);
    // a re-anchor never changes the avg
    expect(h.avg_micro).toBe(a.avg_micro);
    expect(a.avg_micro).toBe('200000000');
  });

  it('[08d #2b] foldItemCost = live steps (reversal recomputed) = rebuild; a priced replacement after the count equals the history without the typo', () => {
    // day D (day_seq 10), day D+1 (day_seq 20)
    const s1 = move(1, 10, 18_500, '3330000'); // paye 18 500 g, Rs 33 300
    const typo = move(2, 10, 18_500_000, '3700000'); // kg for g, confirm_large
    const s3 = move(3, 20, 1_000, '200000'); // D+1 receipt
    const s4 = count(4, 10, 2_000); // late count of D (next morning)
    const s5 = count(5, 10, 2_100); // recount of D
    // seq 6: InventoryEntryReversed of `typo` (no step); seq 7: its priced replacement on D at the typo's order_seq
    const replacement = move(7, 10, 18_500, '3700000', 2);
    const s8 = move(8, 20, 500, '100000');

    // live: steps in arrival order; the reversal recomputes with foldItemCost (never a tail step); then live again
    const beforeReversal = steps([s1, typo, s3, s4, s5]);
    expect(beforeReversal.max_seen).toBe(18_500_000);
    const recomputed = foldItemCost([s1, s3, s4, s5, replacement]);
    const live = stepItemCost(recomputed, s8);

    // rebuild: every non-reversed step, given in any order, folded in (order_seq, seq) order
    const rebuild = foldItemCost([s8, replacement, s5, s3, s1, s4]);
    // the history without the typo: the right line at the typo's place
    const clean = foldItemCost([s1, move(2, 10, 18_500, '3700000'), s3, s4, s5, s8]);

    expect(view(live)).toEqual(view(rebuild));
    expect(view(rebuild)).toEqual(view(clean));
    expect(live).toEqual(rebuild);
    // (18 500 × 180 000 000 + 3 700 000 × 10⁶) / 37 000 = 190 000 000; then D+1: on_hand 37 000 + 1 000 at Rs 2 000
    // → (37 000 × 190 000 000 + 200 000 × 10⁶) / 38 000 = 190 263 157.89 → 190 263 158; anchor D = 2 100; s8 priced
    // with on_hand 2 100 + 1 000 = 3 100 → (3 100 × 190 263 158 + 100 000 × 10⁶) / 3 600 = 191 615 497.17 → 191 615 497
    expect(view(clean)).toEqual({ avg_micro: '191615497', on_hand: 3_600, max_seen: 18_500 });
    // the typo history (before the reversal) is wrong, and so is the replacement applied as a TAIL step (at its own
    // place instead of the typo's): only the (order_seq, seq) recompute gives the clean history
    const typoAvg = steps([s1, typo, s3, s4, s5, s8]).avg_micro;
    expect(typoAvg).not.toBe(clean.avg_micro);
    const tail = stepItemCost(stepItemCost(steps([s1, s3, s4, s5]), { ...replacement, order_seq: replacement.seq }), s8);
    expect(tail.avg_micro).not.toBe(clean.avg_micro);

    // G-7 (b): one unit throughout → the unit run is the whole history; live, recompute and rebuild agree on it
    expect(rebuild).toMatchObject({ stock_unit: 'g', unit_from_seq: 1 });
    expect(live).toMatchObject({ stock_unit: 'g', unit_from_seq: 1 });
    // a unit change inside the history: the same three ways still agree, on the run after the change only
    const p9 = move(9, 30, 20, '100000', 9, 'piece');
    const p10 = count(10, 30, 18, 'piece');
    const liveP = steps([p9, p10], live);
    expect(liveP).toEqual(foldItemCost([s1, s3, s4, s5, replacement, s8, p9, p10]));
    expect(liveP).toEqual(foldItemCost([p10, s8, replacement, p9, s5, s3, s1, s4]));
    expect(liveP).toEqual(foldItemCost([p9, p10]));
  });

  it('[08d G-7] a stock-unit change restarts the fold: nothing older counts; a flip back does not bring the old history back; live = fold = rebuild; reversing the change step stays single-unit', () => {
    const m1 = move(1, 10, 1_000, '200000'); // 1 000 g for Rs 2 000 → 200 000 000 µ/g
    const c2 = count(2, 10, 800);
    const m3 = move(3, 20, 500, '150000');
    const gOnly = steps([m1, c2, m3]);
    expect(gOnly).toMatchObject({ stock_unit: 'g', unit_from_seq: 1 });
    expect(onHand(gOnly)).toBe(1_300);

    // a piece receipt: reset to the initial state in 'piece'; the g history is gone (no 1 300 + 20 sum)
    const p4 = move(4, 20, 20, '100000', 4, 'piece'); // 20 pieces for Rs 1 000 → 5 000 000 000 µ/piece
    const afterP4 = stepItemCost(gOnly, p4);
    expect(afterP4).toEqual({
      avg_micro: '5000000000',
      anchor: null,
      pending: [{ day_seq: 20, order_seq: 4, qty_signed: 20 }],
      max_seen: 20,
      stock_unit: 'piece',
      unit_from_seq: 4,
      unpriced_qty: 0,
    });
    expect(afterP4).toEqual(foldItemCost([m3, p4, c2, m1]));
    const p5 = count(5, 20, 18, 'piece');
    const afterP5 = stepItemCost(afterP4, p5);
    expect(view(afterP5)).toEqual({ avg_micro: '5000000000', on_hand: 18, max_seen: 20 });

    // back to g: reset again; the old g history (avg 200 000 000, on_hand 1 300, max_seen 1 000) does NOT come back
    const m6 = move(6, 30, 300, '90000'); // 300 g for Rs 900 → 300 000 000 µ/g
    const live = stepItemCost(afterP5, m6);
    expect(live).toEqual({
      avg_micro: '300000000',
      anchor: null,
      pending: [{ day_seq: 30, order_seq: 6, qty_signed: 300 }],
      max_seen: 300,
      stock_unit: 'g',
      unit_from_seq: 6,
      unpriced_qty: 0,
    });
    // live = fold = shuffled rebuild
    const all = [m1, c2, m3, p4, p5, m6];
    expect(foldItemCost(all)).toEqual(live);
    expect(foldItemCost([p5, m6, m1, p4, m3, c2])).toEqual(live);
    expect(foldItemCost([m6, c2, p4, m1, p5, m3])).toEqual(live);
    expect(unitRun([p5, m6, m1, p4, m3, c2])).toEqual({ stock_unit: 'g', unit_from_seq: 6, steps: [m6] });

    // reversing m6 (the change back to g): the fold over what remains is the piece run, as live had it
    expect(foldItemCost([m1, c2, m3, p4, p5])).toEqual(afterP5);
    // reversing p4 (the step at the change to piece): what remains is still single-unit — the run starts at p5
    const noP4 = foldItemCost([m1, c2, m3, p5]);
    expect(noP4).toEqual({
      avg_micro: null,
      anchor: { day_seq: 20, order_seq: 5, qty: 18 },
      pending: [],
      max_seen: 18,
      stock_unit: 'piece',
      unit_from_seq: 5,
      unpriced_qty: 0,
    });
    expect(unitRun([m1, c2, m3, p5]).steps).toEqual([p5]);
    // …and with both piece steps reversed, the g history is whole again (one unit, no boundary)
    expect(foldItemCost([m1, c2, m3])).toEqual(gOnly);
    // g and piece never meet: every on_hand above is from one unit's steps
    expect([onHand(gOnly), onHand(afterP4), onHand(afterP5), onHand(live), onHand(noP4)]).toEqual([1_300, 20, 18, 300, 18]);
  });

  it('[08d P0.4] two lines of one item in one event fold in line_no order, whatever the input order', () => {
    const waste = move(1, 10, -10); // on_hand −10: each priced line below lands (S6 on_hand ≤ 0)
    const l0: ItemStep = { ...move(2, 10, 3, '300'), line_no: 0 }; // 100 000 000 µ/g
    const l1: ItemStep = { ...move(2, 10, 7, '1400'), line_no: 1 }; // 200 000 000 µ/g
    const inOrder = steps([waste, l0, l1]);
    expect(view(inOrder)).toEqual({ avg_micro: '200000000', on_hand: 0, max_seen: 7 });
    for (const shuffled of [[l1, l0, waste], [l1, waste, l0], [waste, l1, l0], [l0, waste, l1]]) {
      expect(foldItemCost(shuffled)).toEqual(inOrder);
      expect(foldItemCost(shuffled)).toEqual(foldItemCost([waste, l0, l1]));
    }
    expect(compareSteps(l1, l0)).toBeGreaterThan(0);
    expect(compareSteps(l0, l1)).toBeLessThan(0);
  });

  it('[08d P0.4] a §5.3 decimal price with a leading zero is the same price (the event schema accepts "0200000")', () => {
    expect(foldItemCost([move(1, 10, 1_000, '0200000')]).avg_micro).toBe(foldItemCost([move(1, 10, 1_000, '200000')]).avg_micro);
    expect(foldItemCost([move(1, 10, 1_000, '0200000')]).avg_micro).toBe('200000000');
    for (const p of ['0', '-0', '-5', '1.5', '']) expect(foldItemCost([move(1, 10, 1_000, p)]).avg_micro, p).toBeNull();
  });

  it('[08d G-7] the unit boundary is by seq, not order_seq: a Dp-2 replacement with an older order_seq, seq after the change, is in the run', () => {
    const g1 = move(1, 10, 1_000, '200000');
    // seq 2: a g receipt, later reversed (left out); seq 3: g; seq 4: the change to piece; seq 5: reversal of seq 2;
    // seq 6: its replacement, written in the item's current unit (piece) at the reversed event's order_seq 2
    const g3 = move(3, 10, 500);
    const p4 = move(4, 20, 20, '100000', 4, 'piece');
    const r6 = move(6, 20, 4, '30000', 2, 'piece');
    const run = unitRun([g1, g3, p4, r6]);
    expect(run).toEqual({ stock_unit: 'piece', unit_from_seq: 4, steps: [p4, r6] });
    expect(unitRun([r6, p4, g3, g1])).toEqual(run);
    // the fold: the piece run in (order_seq, seq) order — r6 (order_seq 2) before p4 — with nothing from g
    const folded = foldItemCost([g3, r6, g1, p4]);
    expect(folded).toEqual(steps([r6, p4], { ...initialFoldState(), stock_unit: 'piece', unit_from_seq: 4 }));
    expect(view(folded)).toEqual({ avg_micro: '5416666667', on_hand: 24, max_seen: 20 }); // r6 lands 7 500 000 000, p4 weighs in on 4
  });

  it('[08d G-10] stateForUnit: a config unit change with no step in the new unit reads as no history; a flip back with nothing recorded keeps it', () => {
    const gState = foldItemCost([move(1, 10, 1_000, '200000'), count(2, 10, 800)]);
    expect(gState.stock_unit).toBe('g');
    // g → piece in the config, no piece step yet: no history (S6 menu cost / none; on_hand 0; no guard)
    expect(stateForUnit(gState, 'piece')).toEqual({ ...initialFoldState(), stock_unit: 'piece' });
    expect(view(stateForUnit(gState, 'piece'))).toEqual({ avg_micro: null, on_hand: 0, max_seen: null });
    // g → piece → g with nothing recorded: the fold never saw a change, the g history stands
    expect(stateForUnit(gState, 'g')).toBe(gState);
    expect(view(stateForUnit(gState, 'g'))).toEqual({ avg_micro: '200000000', on_hand: 800, max_seen: 1_000 });
    // no step at all: the initial state in the current unit
    expect(stateForUnit(initialFoldState(), 'ml')).toEqual({ ...initialFoldState(), stock_unit: 'ml' });
    // pure: the input is not changed
    expect(gState.stock_unit).toBe('g');
  });

  it('[08d #3] S3 conversion: 18.5 kg → 18 500 g; 1.5 darjan → 18 pieces; 1/3 kg → 333 g; count 0 → 0', () => {
    const kg = { num: BUILTIN_UNITS.kg.num, den: BUILTIN_UNITS.kg.den };
    const darjan = { num: BUILTIN_UNITS.darjan.num, den: BUILTIN_UNITS.darjan.den };
    expect(qtyStockUnits(185n, 10n, kg)).toBe(18_500n);
    expect(qtyStockUnits(3n, 2n, darjan)).toBe(18n);
    expect(qtyStockUnits(1n, 3n, kg)).toBe(333n);
    expect(qtyStockUnits(2n, 3n, kg)).toBe(667n);
    expect(qtyStockUnits(0n, 1n, kg)).toBe(0n);
    // the stock unit itself (1/1) and an item unit "pcs = 200 g"
    expect(qtyStockUnits(14n, 1n, { num: 1n, den: 1n })).toBe(14n);
    expect(qtyStockUnits(5n, 2n, { num: 200n, den: 1n })).toBe(500n);
    // invalid input never throws (0)
    expect(qtyStockUnits(1n, 0n, kg)).toBe(0n);
    expect(qtyStockUnits(-185n, 10n, kg)).toBe(0n); // §3.3: qty_num ≥ 0 (counts) / ≥ 1 (moves); a negative → 0
  });

  it('[08d #4] divRound: 2.5 → 3, −2.5 → −3, −2.4 → −2 (08c AD-8, re-exported, not reimplemented)', () => {
    expect(divRound(5n, 2n)).toBe(3n);
    expect(divRound(-5n, 2n)).toBe(-3n);
    expect(divRound(-12n, 5n)).toBe(-2n);
    expect(divRound(12n, 5n)).toBe(2n);
    expect(divRound).toBe(saleCostDivRound);
    expect(root.divRound).toBe(saleCostDivRound);
  });

  it('[08d P0.4] S19 large-quantity guard: above 5 × max_seen; nothing seen → no guard; max_seen from receipts and counts only', () => {
    // beef 185 000 g when max_seen is 20 000 → needs confirm_large
    expect(exceedsLargeQuantity(185_000, 20_000)).toBe(true);
    expect(exceedsLargeQuantity(100_000, 20_000)).toBe(false);
    expect(exceedsLargeQuantity(100_001, 20_000)).toBe(true);
    expect(exceedsLargeQuantity(10 ** 9, null)).toBe(false);
    // raw waste and a 0 count are not "seen"; the largest receipt line or count is
    const s = foldItemCost([count(1, 10, 0), move(2, 10, -50)]);
    expect(s.max_seen).toBeNull();
    expect(foldItemCost([move(1, 10, 300), count(2, 10, 900), move(3, 20, 400)]).max_seen).toBe(900);
    // cooked count raises the cooked item's own max_seen; cooked waste and a null cooked count do not; no on_hand
    const cooked = foldItemCost([
      { kind: 'cooked_count', order_seq: 1, seq: 1, line_no: 0, day_seq: 10, stock_unit: 'piece', qty: 14 },
      { kind: 'cooked_waste', order_seq: 2, seq: 2, line_no: 0, day_seq: 20, stock_unit: 'piece', qty: 40 },
      { kind: 'cooked_count', order_seq: 3, seq: 3, line_no: 0, day_seq: 20, stock_unit: 'piece', qty: null },
    ]);
    expect(view(cooked)).toEqual({ avg_micro: null, on_hand: 0, max_seen: 14 });
    // exported from the package root
    expect(root.foldItemCost).toBe(foldItemCost);
    expect(root.stepItemCost).toBe(stepItemCost);
  });
});

describe('[08 E3-14] the average restarts', () => {
  /** day n opens at seq n × 100; its set (when any) freezes at n × 100 + 90 */
  const at = (day: number, n = 1) => day * 100 + n;
  const buy = (day: number, qty: number, price: string, n = 1): ItemStep => move(at(day, n), at(day, 0), qty, price);
  const history = (days: number, sets: Record<number, boolean>, closed: number[] = []): CostHistory => ({
    opened: Array.from({ length: days }, (_, i) => i + 1).filter((d) => !closed.includes(d)).map((d) => at(d, 0)),
    sets: Object.entries(sets).map(([d, holds]) => ({ day_seq: at(Number(d), 0), frozen_seq: at(Number(d), 90), holds })),
  });
  const avg = (list: ItemStep[], h: CostHistory) => foldItemCost(list, h).avg_micro;

  it('[08 #60] a restart set: the first ever, or more than 7 opened days after the one before', () => {
    const { opened } = history(20, {});
    expect(isRestartSet({ day_seq: at(1, 0) }, undefined, opened)).toBe(true);
    expect(isRestartSet({ day_seq: at(8, 0) }, { day_seq: at(1, 0) }, opened)).toBe(false); // 7 opened since
    expect(isRestartSet({ day_seq: at(9, 0) }, { day_seq: at(1, 0) }, opened)).toBe(true);
  });

  it('[08 #60] unticked for weeks, then ticked: sets without the item → what it cost before is gone; its large-quantity limit stays', () => {
    const list = [buy(1, 1_000, '50000'), ...Array.from({ length: 10 }, (_, i) => buy(i + 2, 1_000, '60000')), buy(12, 1_000, '70000')];
    const sets = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, i + 1 === 12]));
    const h = history(12, sets);
    const s = foldItemCost([...list, count(at(12, 90), at(12, 0), 2_000)], h);
    expect(s).toMatchObject({ avg_micro: '70000000', max_seen: 2_000 });
    expect(onHand(s)).toBe(2_000);
    // still unticked: nothing at all
    expect(foldItemCost(list, history(12, { 11: false, 12: false }))).toMatchObject({ avg_micro: null, pending: [], anchor: null, max_seen: 1_000 });
  });

  it('[08 #60] the first count of a branch after 20 receipts: only the last 7 opened days up to the last purchase count', () => {
    const list = Array.from({ length: 20 }, (_, i) => buy(i + 1, 1_000, i < 13 ? '10000' : '70000'));
    const h = history(20, { 20: true });
    expect(costStart(list, h)).toBe(at(14));
    expect(avg(list, h)).toBe('70000000');
  });

  it('[08 #60] bought on the day of the first count, or the day before: that purchase whole', () => {
    expect(avg([buy(5, 1_000, '70000')], history(5, { 5: true }))).toBe('70000000');
    expect(avg([buy(4, 1_000, '70000')], history(5, { 5: true }))).toBe('70000000');
  });

  it('[08 #60] the 1 kg top-up at another price does not become the cost: about Rs 703', () => {
    // 20 kg at Rs 700, then 1 kg at Rs 760 (minor per kg: 70 000 and 76 000)
    const near = (micro: string | null) => expect(Math.round(Number(micro) / 1_000_000)).toBe(70);
    for (const [big, small, closed] of [[20, 20, []], [17, 20, []], [10, 11, []], [3, 13, [4, 5, 6, 7, 8, 9, 10, 11, 12]]] as const) {
      const list = [buy(big, 20_000, '1400000'), buy(small, 1_000, '76000', 2)];
      const micro = avg(list, history(20, { 20: true }, [...closed]));
      near(micro);
      expect(micro, `${big} → ${small}`).toBe('70285714'); // (1 400 000 + 76 000) / 21 000 g = Rs 702.86 a kg
    }
  });

  it('[08 #60] a pause of weeks with nothing bought since: the average stays; with a purchase it starts again', () => {
    const before = [buy(1, 1_000, '50000')];
    const h = history(30, { 1: true, 30: true });
    expect(avg(before, h)).toBe('50000000');
    expect(avg([...before, buy(29, 1_000, '70000')], h)).toBe('70000000');
    expect(avg([...before, buy(5, 1_000, '70000')], history(6, { 1: true, 6: true }))).toBe('60000000'); // no pause: one average
  });

  it('[08 #60] an anchor before the start does not stay; without a history the fold is as before', () => {
    const list = [buy(1, 1_000, '50000'), count(at(1, 90), at(1, 0), 9_000), buy(20, 1_000, '70000')];
    expect(onHand(foldItemCost(list, history(20, { 1: true, 20: true })))).toBe(1_000);
    expect(onHand(foldItemCost(list))).toBe(10_000);
  });
});
