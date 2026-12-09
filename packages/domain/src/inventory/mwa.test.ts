import { describe, expect, it } from 'vitest';
import * as root from '../index';
import { BUILTIN_UNITS } from './conversions';
import { divRound as saleCostDivRound } from './sale-cost';
import {
  divRound,
  exceedsLargeQuantity,
  foldItemCost,
  initialFoldState,
  onHand,
  qtyStockUnits,
  stepItemCost,
  type ItemFoldState,
  type ItemStep,
} from './mwa';

// 08 v1.4 Part D §10.1 tests 1, 2, 2b, 3, 4 (pure) + the S19 guard predicate.

const move = (seq: number, day_seq: number, qty_signed: number, price_total_minor?: string, order_seq = seq): ItemStep => ({
  kind: 'move',
  order_seq,
  seq,
  day_seq,
  qty_signed,
  ...(price_total_minor === undefined ? {} : { price_total_minor }),
});
const count = (seq: number, day_seq: number, qty: number | null): ItemStep => ({ kind: 'raw_count', order_seq: seq, seq, day_seq, qty });
const steps = (list: readonly ItemStep[], from: ItemFoldState = initialFoldState()): ItemFoldState => list.reduce((s, st) => stepItemCost(s, st), from);
const view = (s: ItemFoldState) => ({ avg_micro: s.avg_micro, on_hand: onHand(s), max_seen: s.max_seen });

describe('[08d §10.1] MWA fold (packages/domain/src/inventory/mwa.ts)', () => {
  it('[08d #1] MWA: first priced receipt; weighted second; on_hand ≤ 0 → landed; unpriced; one divRound; max values exact; packets never get an avg', () => {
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
    const zero: ItemFoldState = { avg_micro: '5', anchor: { day_seq: 10, order_seq: 5, qty: 0 }, pending: [], max_seen: 7 };
    expect(stepItemCost(zero, move(6, 10, 4, '10')).avg_micro).toBe('2500000');
    // negative on_hand (waste after a 0 count) → landed too
    const negative = stepItemCost(zero, move(6, 10, -3));
    expect(onHand(negative)).toBe(-3);
    expect(stepItemCost(negative, move(7, 10, 4, '10')).avg_micro).toBe('2500000');

    // one divRound per update: on_hand 1 at 2 µ, 3 g for 1 minor → (1 × 2 + 1 × 10⁶) / 4 = 250 000.5 → 250 001
    // (rounding the line's unit price first would give (2 + 3 × 333 333) / 4 = 250 000.25 → 250 000)
    const small: ItemFoldState = { avg_micro: '2', anchor: { day_seq: 10, order_seq: 1, qty: 1 }, pending: [], max_seen: 1 };
    expect(stepItemCost(small, move(2, 10, 3, '1')).avg_micro).toBe('250001');

    // max values stay exact as strings: 1 g for 10¹⁰ minor → 10¹⁶ µ (> 2⁵³); then 10⁹ g for 10¹⁰ minor
    const big1 = stepItemCost(initialFoldState(), move(1, 10, 1, '10000000000'));
    expect(big1.avg_micro).toBe('10000000000000000');
    const big2 = stepItemCost(big1, move(2, 10, 1_000_000_000, '10000000000'));
    expect(big2.avg_micro).toBe(divRound(10n ** 16n + 10n ** 16n, 1_000_000_001n).toString());
    expect(big2.avg_micro).toBe('20000000');
    expect(onHand(big2)).toBe(1_000_000_001);

    // packets never get an avg (S6 m-3): a priced line changes on_hand only
    const pk = foldItemCost([move(1, 10, 24, '4800'), move(2, 10, 12, '2400')], { packet: true });
    expect(view(pk)).toEqual({ avg_micro: null, on_hand: 36, max_seen: 24 });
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
      { kind: 'cooked_count', order_seq: 1, seq: 1, day_seq: 10, qty: 14 },
      { kind: 'cooked_waste', order_seq: 2, seq: 2, day_seq: 20, qty: 40 },
      { kind: 'cooked_count', order_seq: 3, seq: 3, day_seq: 20, qty: null },
    ]);
    expect(view(cooked)).toEqual({ avg_micro: null, on_hand: 0, max_seen: 14 });
    // exported from the package root
    expect(root.foldItemCost).toBe(foldItemCost);
    expect(root.stepItemCost).toBe(stepItemCost);
  });
});
