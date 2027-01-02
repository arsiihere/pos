import { COMP_CATEGORIES, type CompCategory } from '@pos/domain';
import { t, type MessageKey } from '../../../i18n';
import { en, fill } from '../../../i18n/en';
import { money } from '../../desk/format';
import type { FoodCostCompRow, FoodCostVoidRow, UncoveredReason, VoidDisposition } from './types';

// 08 v1.4 Part C §6.6 client bullets, C18: the Food cost page's pure texts. Money through the reports' helper
// ("Rs 12,400", whole rupees, 05 R5-17); percentages from basis points, one decimal only when there is one.

const DECIMAL = /^-?[0-9]+$/;
const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** Minor units in (a number, or the decimal string of `revenue_minor`, AD-39) → "Rs 12,400", whole rupees half away
 *  from zero as the reports' `money()` (05 R5-17); a string is read exactly (BigInt, no float). Null or not a number →
 *  "—". */
export function moneyText(minor: number | string | null): string {
  if (minor === null) return t('food_cost.no_value');
  if (typeof minor === 'number') return Number.isFinite(minor) ? money(minor) : t('food_cost.no_value');
  if (!DECIMAL.test(minor)) return t('food_cost.no_value');
  const value = BigInt(minor);
  const negative = value < 0n;
  const major = ((negative ? -value : value) + 50n) / 100n;
  return `${negative && major !== 0n ? '−' : ''}Rs ${group(major.toString())}`;
}

/** 8200 → "82", 3125 → "31.3" (half up, integers only). */
export function pctNumber(bp: number): string {
  return tenthsText(Math.floor((bp + 5) / 10));
}

/** Coverage is floored to tenths (never rounded up): 9 499 bp reads "94.9", so a day under the 9 500 bp Unreliable mark
 *  never shows "95 %" (C18). */
export function coverageNumber(bp: number): string {
  return tenthsText(Math.floor(bp / 10));
}

function tenthsText(tenths: number): string {
  const whole = Math.floor(tenths / 10);
  const rest = tenths % 10;
  return rest === 0 ? String(whole) : `${whole}.${rest}`;
}

/** C18: revenue 0 → fc_bp null → "—". */
export function pctText(bp: number | null): string {
  return bp === null ? t('food_cost.no_value') : fill(t('food_cost.pct'), { pct: pctNumber(bp) });
}

export function coverageText(bp: number): string {
  return fill(t('food_cost.pct'), { pct: coverageNumber(bp) });
}

/** A return's reason code by the billing return labels (05); a code without one (free text, a newer code) as it is. */
export function returnReasonLabel(code: string): string {
  const key = `billing.return_reason.${code}`;
  return key in en ? t(key as MessageKey) : code;
}

export function unreliableText(coverage_bp: number): string {
  return fill(t('food_cost.unreliable'), { pct: coverageNumber(coverage_bp) });
}

/** "Karahi (less spicy) — option has no recipe — Rs 12,400" */
export function uncoveredText(row: { name: string; reason: UncoveredReason; revenue_minor: number }): string {
  return fill(t('food_cost.why_row'), { name: row.name, reason: t(`food_cost.reason.${row.reason}` as MessageKey), amount: moneyText(row.revenue_minor) });
}

/** 20 P-16: menu cost over sales of one order type, half up as the hub's `fc_bp`; no sales or no cost → null. */
export function shareBp(x: { sales_minor: string; cost_minor: number | null }): number | null {
  if (x.cost_minor === null || !DECIMAL.test(x.sales_minor)) return null;
  const sales = BigInt(x.sales_minor);
  return sales > 0n ? Number((BigInt(x.cost_minor) * 20_000n + sales) / (2n * sales)) : null;
}

/** The owner app's "Kind" labels (row A-1, the chips editor's keys), so both pages name a category the same way. */
export function kindLabel(category: CompCategory): string {
  return t(`branches.chips.kind.${category}` as MessageKey);
}

export function dispositionLabel(disposition: VoidDisposition): string {
  return t(`food_cost.disposition.${disposition ?? 'none'}` as MessageKey);
}

/** Comps grouped by category, in COMP_CATEGORIES order; an unknown category (a newer hub) reads as `other`. A category
 *  with a comp cost but no `comps[]` row (a remake's `remake_quality`, unnamed comped units' `other`, AD-39) still makes
 *  a group, so the totals and the groups always agree. */
export function compsByCategory(comps: readonly FoodCostCompRow[], totals: Partial<Record<CompCategory, number>>): Array<{ category: CompCategory; rows: FoodCostCompRow[] }> {
  const known = new Set<string>(COMP_CATEGORIES);
  return COMP_CATEGORIES.map((category) => ({
    category,
    rows: comps.filter((c) => (known.has(c.comp_category) ? c.comp_category : 'other') === category),
  })).filter((g) => g.rows.length > 0 || (totals[g.category] ?? 0) > 0);
}

const DISPOSITIONS: readonly VoidDisposition[] = ['wastage', 'staff_meal', 'other', 'moved', null];

/** Voids grouped by disposition: wastage, staff meal, other, moved, not started. */
export function voidsByDisposition(voids: readonly FoodCostVoidRow[]): Array<{ disposition: VoidDisposition; rows: FoodCostVoidRow[] }> {
  const norm = (d: VoidDisposition): VoidDisposition => (DISPOSITIONS.includes(d) ? d : 'other');
  return DISPOSITIONS.map((disposition) => ({ disposition, rows: voids.filter((v) => norm(v.disposition ?? null) === disposition) })).filter(
    (g) => g.rows.length > 0,
  );
}
