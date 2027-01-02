// 20 §4: the one function that works out the price of a thing in an order type. The cloud builder and the owner's page
// both use it; nobody else works one out. Integers only (BigInt inside), browser-safe.
import type { CurrencyExponent } from './currency.js';

export interface TypePriceInput {
  /** What the branch charges today (01a S57). */
  menu_minor: number;
  /** P-4: typed by the owner, taken as it is. */
  fixed_minor?: number | undefined;
  /** P-3: the category's percentage in basis points; 0 is a real answer. An extra has none (P-8): leave it out. */
  category_bp?: number | undefined;
  type_bp?: number | undefined;
  /** P-6: the whole unit of the restaurant's currency is 10^exponent minor units (`currencyExponent`). */
  exponent: CurrencyExponent;
}

const whole = (name: string, n: number, min: number): bigint => {
  if (!Number.isSafeInteger(n) || n < min) throw new Error(`typePrice: ${name} must be an integer of ${min} or more`);
  return BigInt(n);
};

// P-3: the nearest wins, never added: fixed, the category's percentage, the type's percentage, the menu price.
// P-6: half up to the whole unit, once; a menu price below one unit stays, the others never fall below one unit.
export function typePrice({ menu_minor, fixed_minor, category_bp, type_bp, exponent }: TypePriceInput): number {
  const menu = whole('menu_minor', menu_minor, 0);
  if (fixed_minor !== undefined) return Number(whole('fixed_minor', fixed_minor, 0));
  const bp = category_bp ?? type_bp ?? 0;
  const factor = whole('10000 + percent', 10_000 + bp, 0);
  const unit = 10n ** BigInt(exponent);
  if (bp === 0 || menu < unit) return menu_minor;
  const divisor = 10_000n * unit;
  const rounded = ((menu * factor + divisor / 2n) / divisor) * unit;
  return Number(rounded < unit ? unit : rounded);
}
