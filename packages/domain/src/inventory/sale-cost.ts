// 08 v1.4 Part C §4.4 (pure, browser-safe, never throws): the per-line unit shares (C12, C13, C14), the ex-tax
// invoice line net (C18), comp categories of a line (C9), and the rounding helpers of the reports (C17, C18, §6.6).
// Money inside as BigInt fractions, rounded once per figure (roundMinor, B9).

import type { CompCategory } from './comp-categories.js';
import { roundMinor } from './costing.js';

export interface LineUsageUnits {
  units: number;
  sold: number;
  comp: number;
  void_waste: number;
  staff_meal: number;
}

const nat = (n: unknown): number => (typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : 0);

// C12 / C13 / C14: live = units − removed − voided; comp = comped units (all live units on a remake); sold = live −
// comp. Voids by disposition: wastage and other → void_waste; staff_meal → staff_meal; moved / null → nothing (not
// passed in). comped_units is the ledger's (02b §3.4: a void takes uncomped units first, the comped ones last, and
// lowers comped_units for each comped unit it takes); it is capped at live here so a figure is never negative.
export function usageShares(r: {
  units: number;
  removed_units: number;
  voided_units: number;
  comped_units: number;
  is_remake: boolean;
  voids: { wastage: number; staff_meal: number; other: number };
}): LineUsageUnits {
  try {
    const units = nat(r.units);
    const live = Math.max(0, units - nat(r.removed_units) - nat(r.voided_units));
    const comp = r.is_remake ? live : Math.min(nat(r.comped_units), live);
    return { units, sold: live - comp, comp, void_waste: nat(r.voids.wastage) + nat(r.voids.other), staff_meal: nat(r.voids.staff_meal) };
  } catch {
    return { units: 0, sold: 0, comp: 0, void_waste: 0, staff_meal: 0 };
  }
}

// C18 (G-8): an invoice line's ex-tax net. Inclusive prices: base_minor is gross, so its taxes come off too.
export function invoiceLineNet(l: { base_minor: number; discount_minor: number; taxes: { tax_minor: number }[] }, prices_include_tax: boolean): number {
  try {
    const tax = prices_include_tax ? l.taxes.reduce((s, t) => s + t.tax_minor, 0) : 0;
    const net = l.base_minor - l.discount_minor - tax;
    return Number.isFinite(net) ? net : 0;
  } catch {
    return 0;
  }
}

export interface CompShare {
  comp_category: CompCategory;
  consumed_by: string | null;
  consumed_by_kind: 'staff' | 'meal_person' | null;
  units: number;
}

// 08c convention (not 02b's): comps kept earliest-first; units trimmed latest-first down to comped_units (run 1 m-3).
export function compCategoriesOf(
  rows: { seq: number; comp_category: CompCategory; consumed_by: string | null; consumed_by_kind: 'staff' | 'meal_person' | null; units: number }[],
  comped_units: number,
): CompShare[] {
  try {
    const sorted = [...rows].sort((a, b) => a.seq - b.seq);
    let left = nat(comped_units);
    const out: CompShare[] = [];
    for (const r of sorted) {
      if (left === 0) break;
      const units = Math.min(nat(r.units), left);
      if (units === 0) continue;
      left -= units;
      out.push({ comp_category: r.comp_category, consumed_by: r.consumed_by, consumed_by_kind: r.consumed_by_kind, units });
    }
    return out;
  } catch {
    return [];
  }
}

// 08c AD-8: one ratio rounded once, half away from zero (= roundMinor({ num, den })); den ≤ 0 → 0n.
export function divRound(num: bigint, den: bigint): bigint {
  if (den <= 0n) return 0n;
  return roundMinor({ num, den });
}

// C17 / C18: below this coverage the day is "Unreliable — recipes cover N % of sales".
export const UNRELIABLE_BELOW_BP = 9_500;

// C17: coverage by revenue in basis points; revenue 0 → 10 000 (nothing to cover). divRound once.
export function coverageBp(covered: bigint, revenue: bigint): number {
  if (revenue === 0n) return 10_000;
  return Number(divRound(covered * 10_000n, revenue));
}

// C17: a line is covered when its cost row is 'costed'; a deal when every one of its parts is (none → uncovered).
// `null` = no cost row.
export function isCovered(cost_status: string | null, partStatuses?: readonly (string | null)[]): boolean {
  if (partStatuses !== undefined) return partStatuses.length > 0 && partStatuses.every((s) => s === 'costed');
  return cost_status === 'costed';
}

// §6.6: one cost cell = Σ line_cost_minor × figure / units over its lines, as exact fractions, rounded once. A null
// cost (or a line with no units) is never summed as 0: it is counted in `uncosted_lines` instead (run 1 M-7).
export function costCell(lines: readonly { line_cost_minor: number | null; figure: number; units: number }[]): { cost_minor: number; uncosted_lines: number } {
  let num = 0n;
  let den = 1n;
  let uncosted = 0;
  for (const l of lines) {
    if (l.line_cost_minor === null || !Number.isSafeInteger(l.line_cost_minor) || nat(l.units) === 0) {
      uncosted += 1;
      continue;
    }
    const n = BigInt(l.line_cost_minor) * BigInt(nat(l.figure));
    const d = BigInt(nat(l.units));
    num = num * d + n * den;
    den = den * d;
    const g = gcd(num, den);
    if (g > 1n) {
      num /= g;
      den /= g;
    }
  }
  return { cost_minor: Number(divRound(num, den)), uncosted_lines: uncosted };
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}
