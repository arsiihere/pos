import { describe, expect, it } from 'vitest';
import * as root from '../index';
import { compCategoriesOf, costCell, coverageBp, divRound, invoiceLineNet, isCovered, isUncosted, UNRELIABLE_BELOW_BP, usageShares } from './sale-cost';

// 08 v1.4 Part C §10.1 tests 1, 2, 3, 5, 6 (pure).
const none = { wastage: 0, staff_meal: 0, other: 0 };

describe('[08c §10.1] sale cost pure helpers (packages/domain/src/inventory/sale-cost.ts)', () => {
  it('[08c #1] usageShares: removed / voided / comped units; a later void takes the comped unit last; remake; dispositions', () => {
    // piece line 5 units, 1 removed, 1 voided (wastage), 1 comped
    expect(usageShares({ units: 5, removed_units: 1, voided_units: 1, comped_units: 1, is_remake: false, voids: { ...none, wastage: 1 } })).toEqual({
      units: 5,
      sold: 2,
      comp: 1,
      void_waste: 1,
      staff_meal: 0,
    });
    // a later void of 2 takes the 2 uncomped live units first (02b §3.4): the comped unit stays → comp 1, sold 0
    expect(usageShares({ units: 5, removed_units: 1, voided_units: 3, comped_units: 1, is_remake: false, voids: { ...none, wastage: 3 } })).toMatchObject({ sold: 0, comp: 1, void_waste: 3 });
    // a void of 3 instead takes the comped unit last: the ledger lowers comped_units to 0 → nothing live
    expect(usageShares({ units: 5, removed_units: 1, voided_units: 4, comped_units: 0, is_remake: false, voids: { ...none, wastage: 4 } })).toMatchObject({ sold: 0, comp: 0, void_waste: 4 });
    // remake line: all live units → comp
    expect(usageShares({ units: 2, removed_units: 0, voided_units: 0, comped_units: 0, is_remake: true, voids: none })).toEqual({ units: 2, sold: 0, comp: 2, void_waste: 0, staff_meal: 0 });
    // disposition other → void_waste; staff_meal → staff_meal; moved / null not passed → nothing
    expect(usageShares({ units: 4, removed_units: 0, voided_units: 4, comped_units: 0, is_remake: false, voids: { wastage: 0, staff_meal: 1, other: 1 } })).toEqual({
      units: 4,
      sold: 0,
      comp: 0,
      void_waste: 1,
      staff_meal: 1,
    });
    // never negative, never throws
    expect(usageShares({ units: 1, removed_units: 0, voided_units: 0, comped_units: 3, is_remake: false, voids: none })).toMatchObject({ sold: 0, comp: 1 });
    expect(usageShares(null as unknown as Parameters<typeof usageShares>[0])).toEqual({ units: 0, sold: 0, comp: 0, void_waste: 0, staff_meal: 0 });
  });

  it('[08c #2] invoiceLineNet: exclusive base − discount; inclusive − Σ tax; a partial-return credit within ±1 minor (re-spread)', () => {
    const line = { base_minor: 10_000, discount_minor: 1_000, taxes: [{ tax_minor: 1_241 }, { tax_minor: 100 }] };
    expect(invoiceLineNet(line, false)).toBe(9_000);
    expect(invoiceLineNet(line, true)).toBe(10_000 - 1_000 - 1_341);
    // 3 units, 1 returned: the credit line is a re-spread of the bill's figures; sale − credit is within ±1 of 2/3 of the net
    const sale = { base_minor: 10_000, discount_minor: 1_001, taxes: [{ tax_minor: 1_440 }] };
    const credit = { base_minor: 3_333, discount_minor: 334, taxes: [{ tax_minor: 480 }] };
    const exact = ((10_000 - 1_001 - 1_440) * 2) / 3;
    expect(Math.abs(invoiceLineNet(sale, true) - invoiceLineNet(credit, true) - exact)).toBeLessThanOrEqual(1);
    expect(invoiceLineNet(null as unknown as typeof line, true)).toBe(0);
  });

  it('[08c #3] compCategoriesOf: earliest-first, units trimmed latest-first to comped_units; 0 → empty', () => {
    const rows = [
      { seq: 20, comp_category: 'staff_meal' as const, consumed_by: 'S1', consumed_by_kind: 'staff' as const, units: 1 },
      { seq: 10, comp_category: 'guest_comp' as const, consumed_by: null, consumed_by_kind: null, units: 2 },
    ];
    expect(compCategoriesOf(rows, 2)).toEqual([{ comp_category: 'guest_comp', consumed_by: null, consumed_by_kind: null, units: 2 }]);
    expect(compCategoriesOf(rows, 3)).toEqual([
      { comp_category: 'guest_comp', consumed_by: null, consumed_by_kind: null, units: 2 },
      { comp_category: 'staff_meal', consumed_by: 'S1', consumed_by_kind: 'staff', units: 1 },
    ]);
    expect(compCategoriesOf(rows, 1)).toEqual([{ comp_category: 'guest_comp', consumed_by: null, consumed_by_kind: null, units: 1 }]);
    expect(compCategoriesOf(rows, 0)).toEqual([]);
  });

  it('[08c #5] coverage: revenue 0 → 10 000; 82 % → 8 200 and unreliable; deal covered only when every part is; divRound once', () => {
    expect(coverageBp(0n, 0n)).toBe(10_000);
    const bp = coverageBp(82_000n, 100_000n);
    expect(bp).toBe(8_200);
    expect(bp < UNRELIABLE_BELOW_BP).toBe(true);
    expect(coverageBp(95_000n, 100_000n) < UNRELIABLE_BELOW_BP).toBe(false);
    expect(coverageBp(2n, 3n)).toBe(6_667); // 6 666.67 rounded once
    expect(coverageBp(1n, 20_000n)).toBe(1); // 0.5 → 1, half away from zero
    expect(isCovered('costed', ['costed', 'costed'])).toBe(true);
    expect(isCovered('costed', ['costed', 'partial'])).toBe(false);
    expect(isCovered('no_recipe', [])).toBe(false);
    expect(isCovered(null)).toBe(false); // an uncosted line with revenue is uncovered
    expect(isCovered('partial')).toBe(false);
    expect(isCovered('costed')).toBe(true);
    expect(divRound(7n, 2n)).toBe(4n);
    expect(divRound(-7n, 2n)).toBe(-4n);
    expect(divRound(5n, 0n)).toBe(0n);
    expect(divRound(5n, -1n)).toBe(0n);
    for (const name of ['usageShares', 'invoiceLineNet', 'compCategoriesOf', 'divRound', 'coverageBp', 'costCell', 'isCovered', 'isUncosted']) {
      expect(typeof (root as Record<string, unknown>)[name]).toBe('function');
    }
  });

  it('[08c #6] cost cell: three lines of 1/3 minor sum to 1, rounded once (not 0); a null cost is not summed (isUncosted says so)', () => {
    // review fix: costCell returns only the rounded sum; uncosted lines are counted once per day line (read 1), not per cell
    const third = { line_cost_minor: 1, figure: 1, units: 3 };
    const nul = { line_cost_minor: null, figure: 2, units: 2 };
    expect(costCell([third, third, third])).toBe(1);
    expect(costCell([third, nul])).toBe(0);
    expect(costCell([{ line_cost_minor: 1_001, figure: 2, units: 3 }, { line_cost_minor: 500, figure: 1, units: 1 }])).toBe(1_167); // 667.33 + 500
    expect(costCell([])).toBe(0);
    expect(isUncosted(nul)).toBe(true);
    expect(isUncosted({ line_cost_minor: 5, figure: 1, units: 0 })).toBe(true);
    expect(isUncosted(third)).toBe(false);
  });

  it('[08c review; AD-21] coverageBp is clamped to [0, 10 000]; revenue ≤ 0 → 10 000 (a ±1 return residue is not 0 %)', () => {
    expect(coverageBp(101n, 100n)).toBe(10_000);
    expect(coverageBp(-5n, 100n)).toBe(0);
    expect(coverageBp(0n, -1n)).toBe(10_000);
    expect(coverageBp(1n, -1n)).toBe(10_000);
  });

  it('[08c §4.4 never throws] the pure helpers return a neutral value on junk', () => {
    const junk = null as never;
    expect(divRound(junk, 2n)).toBe(0n);
    expect(coverageBp(junk, 100n)).toBe(10_000);
    expect(costCell(junk)).toBe(0);
    expect(costCell([{ line_cost_minor: 1, figure: 1, units: 1 }, junk])).toBe(1); // a junk line is uncosted, skipped
    expect(isCovered('costed', junk)).toBe(true);
    expect(isCovered('costed', [junk] as never)).toBe(false);
    expect(isCovered(junk, { length: 1, every: () => { throw new Error('x'); } } as never)).toBe(false);
    expect(isUncosted(junk)).toBe(true);
    expect(invoiceLineNet(junk, true)).toBe(0);
    expect(compCategoriesOf(junk, 1)).toEqual([]);
  });
});
