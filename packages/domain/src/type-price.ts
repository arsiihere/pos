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

// ------------------------------------------------------------------- one branch's set (P-3, P-8, P-9), for the same two

export type TypePriceKind = 'item' | 'option' | 'deal';
export interface TypePriceSet {
  /** category_id null = the whole type */
  percents: ReadonlyArray<{ order_type: string; category_id: string | null; percent_bp: number }>;
  fixed: ReadonlyArray<{ order_type: string; kind: TypePriceKind; ref_id: string; price_minor: number }>;
}
export interface TypePriceCell {
  price_minor: number;
  /** Which rule gave it; an extra that follows an item has that item's. */
  by: 'fixed' | 'category' | 'type' | 'menu';
  /** The percentage that counted, 0 when none did. */
  percent_bp: number;
}
interface InCategory {
  category_id: string;
  menu_minor: number;
}
export interface TypePricer {
  item(type: string, item: InCategory & { item_id: string }): TypePriceCell;
  /** P-8: `follows` = the item of an extra that has no price of its own, neither its own nor one at the branch. */
  option(type: string, option: { option_id: string; menu_minor: number }, follows: (InCategory & { item_id: string }) | null): TypePriceCell;
  deal(type: string, deal: InCategory & { deal_id: string }): TypePriceCell;
  /** P-9: the extra charge of a choice: the percentage the deal gets, nothing with a fixed deal price. */
  surcharge(type: string, deal: InCategory & { deal_id: string }, menu_minor: number): number;
}

export function typePricer(set: TypePriceSet, exponent: CurrencyExponent): TypePricer {
  const percents = new Map(set.percents.map((p) => [`${p.order_type}|${p.category_id ?? ''}`, p.percent_bp]));
  const fixed = new Map(set.fixed.map((f) => [`${f.order_type}|${f.kind}|${f.ref_id}`, f.price_minor]));

  const cell = (type: string, kind: TypePriceKind, refId: string, menu_minor: number, categoryId: string | null): TypePriceCell => {
    const fixed_minor = fixed.get(`${type}|${kind}|${refId}`);
    const category_bp = categoryId === null ? undefined : percents.get(`${type}|${categoryId}`);
    const type_bp = percents.get(`${type}|`);
    const price_minor = typePrice({ menu_minor, fixed_minor, category_bp, type_bp, exponent });
    if (fixed_minor !== undefined) return { price_minor, by: 'fixed', percent_bp: 0 };
    if (category_bp !== undefined) return { price_minor, by: 'category', percent_bp: category_bp };
    return type_bp !== undefined ? { price_minor, by: 'type', percent_bp: type_bp } : { price_minor, by: 'menu', percent_bp: 0 };
  };
  const pricer: TypePricer = {
    item: (type, i) => cell(type, 'item', i.item_id, i.menu_minor, i.category_id),
    option: (type, o, follows) => {
      const own = cell(type, 'option', o.option_id, o.menu_minor, null);
      return follows === null || own.by === 'fixed' ? own : pricer.item(type, follows);
    },
    deal: (type, d) => cell(type, 'deal', d.deal_id, d.menu_minor, d.category_id),
    surcharge: (type, d, menu_minor) => {
      const { by, percent_bp } = pricer.deal(type, d);
      return by === 'fixed' ? menu_minor : typePrice({ menu_minor, type_bp: percent_bp, exponent });
    },
  };
  return pricer;
}
