import type { DailySheetItem, UncalculatedEntry } from '@pos/events';
import { language, t, type MessageKey } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { money } from '../../staff/orders/money';
import { itemText, qtyText, sheetQty, signed } from '../qty';

// 08 v1.4.6 §8.5 E3-18, E3-19: a closed sheet's figures and words, with both ends when the opening is a range (the
// row's own figures are the low end, `high` the other). The hub's numbers, only shown.

/** S1a-10: "+0.85 kg", "−0.3 kg", "0" */
const signedQty = (n: number, unit: string): string => (n > 0 ? signed('+', sheetQty(n, unit)) : sheetQty(n, unit));

/** basis points as a percent, integer arithmetic: 476 → "+4.76%", −125 → "−1.25%" */
function pctText(bp: number): string {
  const sign = bp > 0 ? '+' : bp < 0 ? '−' : '';
  const a = Math.abs(bp);
  const text = `${sign}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}%`;
  return language() === 'ur' ? `\u2066${text}\u2069` : text;
}

const amount = (minor: string): string => (Number.isSafeInteger(Number(minor)) ? money(Number(minor)) : `Rs ${minor}`);
/** "15 – 20 kg": a unit both ends share is said once */
function ends(low: string, high: string): string {
  if (low === high) return low;
  const unit = / \D+$/.exec(high)?.[0];
  return `${unit !== undefined && low.endsWith(unit) ? low.slice(0, -unit.length) : low} – ${high}`;
}
const none = () => t('inventory.sheet.none');

export const openingText = (it: DailySheetItem): string => (it.opening === null ? none() : ends(sheetQty(it.opening, it.stock_unit), sheetQty(it.high?.opening ?? it.opening, it.stock_unit)));
export const actualText = (it: DailySheetItem): string => (it.actual_usage === null ? none() : ends(sheetQty(it.actual_usage, it.stock_unit), sheetQty(it.high?.actual_usage ?? it.actual_usage, it.stock_unit)));

export function varianceText(it: DailySheetItem): string {
  if (it.variance_qty === null) return none();
  const low = signedQty(it.variance_qty, it.stock_unit);
  if (it.high !== undefined) return ends(low, signedQty(it.high.variance_qty, it.stock_unit));
  return it.variance_bp === null ? low : `${low} · ${pctText(it.variance_bp)}`;
}

const flagText = (f: DailySheetItem['variance_flag']): string => (f === null ? t('inventory.sheet.no_flag') : t(`inventory.sheet.flag.${f}`));
export const numbersText = (it: DailySheetItem): string => (it.high === undefined || it.high.variance_flag === it.variance_flag ? flagText(it.variance_flag) : `${flagText(it.variance_flag)} – ${flagText(it.high.variance_flag)}`);

/** S18: the sheet's frozen value labelled by its `unit_cost_source` ("Rs 620 at today's cost" / "at menu cost") */
export function valueText(it: DailySheetItem): string {
  if (it.unit_cost_source === null) return t('inventory.sheet.no_cost');
  if (it.variance_value_minor === null) return none();
  const low = amount(it.variance_value_minor);
  const top = it.high?.variance_value_minor ?? it.variance_value_minor;
  const high = amount(top);
  const shown = low === high ? low : `${low} – ${low.startsWith('−') ? high : high.replace('Rs ', '')}`;
  return fill(t(it.unit_cost_source === 'menu' ? 'inventory.sheet.at_menu_cost' : 'inventory.sheet.at_todays_cost'), { money: shown });
}

/** the row's own reasons that make a range or a doubted figure "about", never a bound */
const LOOSE: readonly DailySheetItem['unreliable_reasons'][number][] = ['estimated', 'sales_after_count', 'moves_after_count', 'cooked_partial', 'cooked_excluded', 'usage_partial', 'coverage'];

/** S1a-10, E3-18: the difference in words with its value, both without a sign */
export function wordsOf(it: DailySheetItem): string {
  if (it.variance_qty === null) return t('inventory.sheet.no_diff');
  const low = { qty: it.variance_qty, minor: it.variance_value_minor };
  const high = it.high === undefined ? low : { qty: it.high.variance_qty, minor: it.high.variance_value_minor };
  if (low.qty === 0 && high.qty === 0) return t('inventory.sheet.exact');
  const doubts = it.opening_doubt ?? [];
  const doubted = doubts.length > 0 || it.opening_open === true;
  const flags = [it.variance_flag, it.high?.variance_flag];
  let how: 'about' | 'at_least' | 'up_to' | null = null;
  let end = high.qty > 0 ? high : low;
  if (it.high !== undefined || doubted) {
    const bound = it.high !== undefined && (flags.every((f) => f === 'over') || flags.every((f) => f === 'under'));
    if (bound) end = flags[0] === 'over' ? low : high;
    const loose = it.high === undefined || it.opening_open === true || doubts.some((d) => d !== 'used_after_count') || it.unreliable_reasons.some((r) => LOOSE.includes(r));
    how = loose ? 'about' : bound ? 'at_least' : 'up_to';
  }
  const side = end.qty > 0 ? 'more' : 'less';
  const words = fill(t((how === null ? `inventory.sheet.${side}` : `inventory.sheet.${how}_${side}`) as MessageKey), { qty: sheetQty(Math.abs(end.qty), it.stock_unit) });
  if (it.unit_cost_source !== null && end.minor === null) return words;
  return fill(t('inventory.sheet.with_value'), { words, value: it.unit_cost_source === null ? t('inventory.sheet.value_none') : amount(end.minor!.replace('-', '')) });
}

/** E3-18: why the opening is not certain: some was used after the last count */
export function openingWhy(it: DailySheetItem): string | null {
  if (it.opening_open === true) return t('inventory.why.opening_open');
  return (it.opening_used_after_qty ?? 0) > 0 ? fill(t('inventory.why.opening_used'), { qty: sheetQty(it.opening_used_after_qty!, it.stock_unit) }) : null;
}

/** E3-18: `sales_after_count`; a sheet from before v1.4.6 knows only what was sold */
export function usedAfterWhy(it: DailySheetItem): string {
  const qty = it.used_after_count_qty ?? it.sold_after_count_qty;
  // under half a gram rounds to 0: "Some was used", never "0 was used"
  return it.used_after_open === true || qty === 0 ? t('inventory.why.used_after_open') : fill(t('inventory.why.sales_after_count'), { qty: sheetQty(qty, it.stock_unit) });
}

/** E3-19: may what is not in the calculation be in this row's difference? */
export const mayBeLeftOut = (it: DailySheetItem): boolean => it.flag === 'over' || it.variance_flag === 'over' || it.high?.variance_flag === 'over';

/** E3-19: "Naan × 14" / "Green sauce 3 kg" and why it is left out */
export function leftOutText(u: UncalculatedEntry): { what: string; why: string } {
  const why = u.kind === 'prepared' && u.qty === null ? 'not_counted' : u.reason;
  const qty = (u.qty ?? 0) === 0 ? '' : u.kind !== 'prepared' && u.unit === 'piece' ? `× ${u.qty!.toLocaleString('en-US')}` : u.kind === 'prepared' ? sheetQty(u.qty!, u.unit) : qtyText(u.qty!, u.unit);
  return { what: itemText(u.name, qty), why: t(`inventory.left_out.${why}` as MessageKey) };
}
