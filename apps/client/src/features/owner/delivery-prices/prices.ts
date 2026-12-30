import { displayPer } from '@pos/domain';
import type { BranchRateWire, DeliveryLineWire, DeliveryPricesData, DeliveryPriceWire, DisplayPerWire } from '@pos/events';
import { t } from '../../../i18n';
import { rupeesText } from '../stock-items/inventory';
import { dayMonth } from '../../owner-view/format';

// 08 v1.4.9 §8.8 (E6-15 – E6-20): the pure texts and orders of the page "Delivery prices".

/** A name or an amount keeps its own direction inside a sentence of either language. */
export const iso = (text: string): string => `\u2068${text}\u2069`;

/** QA P6-11: a date stays on one line wherever it stands */
const whole = (text: string): string => iso(text.replace(/\s/g, '\u00a0'));

const unitWord = (unit: DisplayPerWire['unit']) => (unit === 'kg' ? t('quantity.kg') : unit === 'l' ? t('quantity.l') : t('dp.piece'));
export const rupees = (minor: string): string => iso(`Rs\u00a0${rupeesText(minor)}`);
/** the amount of a rate alone: "Rs 100 → Rs 130/kg" names the unit once (E6-18) */
export const amountText = (d: DisplayPerWire): string => (d.below_one_minor ? iso(`<\u00a0Rs\u00a0${rupeesText(d.minor)}`) : rupees(d.minor));
/** "Rs 800/kg"; "< Rs 0.01/piece" when the exact rate rounds to nothing; the joiner keeps the unit on its line */
export const perText = (d: DisplayPerWire): string => `${amountText(d)}/\u2060${unitWord(d.unit)}`;
/** ⚠️ 15 v0.3 O-27: bad goods the bill charged for are part of what was paid for */
export const lineRate = (line: DeliveryLineWire, unit: DeliveryPriceWire['stock_unit']): DisplayPerWire =>
  displayPer({ num: BigInt(line.amount_minor), den: BigInt(line.billed_qty ?? line.qty_stock_units) }, unit);
export const supplierText = (line: DeliveryLineWire): string => (line.supplier === null ? t('dp.no_supplier') : iso(line.supplier));
export const dateText = (date: string): string => whole(dayMonth(date));

/** "14%"; one decimal under 10 ("5.7%"), never "0%" for a real difference */
export function percentText(bp: number): string {
  const abs = Math.abs(bp);
  const tenths = Math.round(abs / 10);
  if (abs >= 1_000) return iso(`${Math.round(abs / 100)}%`);
  return iso(tenths === 0 ? '<0.1%' : `${tenths % 10 === 0 ? tenths / 10 : (tenths / 10).toFixed(1)}%`);
}

const localDate = (ms: number, options: Intl.DateTimeFormatOptions, locale = 'en-GB') => new Intl.DateTimeFormat(locale, options).format(ms);
/** "27 Jan", the day a rate ends */
export const untilText = (ms: number): string => whole(localDate(ms, { day: 'numeric', month: 'short' }));
/** "28 Dec, 4:10 PM" */
export const asOfText = (ms: number): string => whole(`${localDate(ms, { day: 'numeric', month: 'short' })}, ${localDate(ms, { hour: 'numeric', minute: '2-digit' }, 'en-US')}`);

const size = (n: number) => Math.abs(n);
/** E6-16: the questions left to answer: the biggest gap first, those without a price last, by name. */
export function questions(items: readonly DeliveryPriceWire[]): DeliveryPriceWire[] {
  return items
    .filter((i) => i.ask !== null && !i.kept)
    .sort((a, b) => Number(a.ask === 'no_price') - Number(b.ask === 'no_price') || size(b.gap_bp ?? 0) - size(a.gap_bp ?? 0) || a.name.localeCompare(b.name));
}

/** E6-12: the biggest effect first, then by name; those without one last. */
export function changes(items: readonly DeliveryPriceWire[]): DeliveryPriceWire[] {
  const effect = (i: DeliveryPriceWire) => (i.effect_minor === null ? -1 : size(Number(i.effect_minor)));
  return items.filter((i) => i.before !== null).sort((a, b) => effect(b) - effect(a) || a.name.localeCompare(b.name));
}

const PRICE_MAX_MINOR = 1_000_000_000;
/** E6-7: the price "Update" sends, or null when the page cannot send one (less than a paisa, free, beyond the limit). */
export function updatePrice(item: DeliveryPriceWire): { unit_name: string; price_minor: number; shown: DisplayPerWire } | null {
  const shown = lineRate(item.newest, item.stock_unit);
  const price_minor = Number(shown.minor);
  return shown.below_one_minor || price_minor < 1 || price_minor > PRICE_MAX_MINOR ? null : { unit_name: shown.unit, price_minor, shown };
}

/** E6-8: the branches with their own rate of this item. */
export const ownRates = (data: DeliveryPricesData, stockItemId: string): BranchRateWire[] => data.branch_rates.filter((r) => r.stock_item_id === stockItemId);
