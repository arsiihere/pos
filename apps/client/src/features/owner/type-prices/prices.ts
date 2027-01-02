import { currencyExponent, typePricer, type TypePriceCell, type TypePriceKind, type TypePricer } from '@pos/domain';
import { ORDER_TYPES_PRICED, type PricedOrderType, type PutTypePricesBody, type TypePricesData, type TypePriceThing } from '@pos/events';

// 20 §2, §5: what the owner's page works out. Every price comes from `typePricer` (@pos/domain), as the cloud's does.

export const TYPES = ORDER_TYPES_PRICED;
export type Kind = TypePriceKind;

/** What is on the page: percentages as typed ('' = none), fixed prices in minor units. */
export interface Draft {
  /** key: `percentKey` */
  percents: Readonly<Record<string, string>>;
  /** key: `fixedKey` */
  fixed: Readonly<Record<string, number>>;
}
export const percentKey = (type: PricedOrderType, category_id: string | null): string => `${type}|${category_id ?? ''}`;
export const fixedKey = (type: PricedOrderType, kind: Kind, ref_id: string): string => `${type}|${kind}|${ref_id}`;

/** P-5: −90 to +200, at most one decimal; "+10 %", "10", "−5.5". null = not a percentage. '' is none. */
export function parsePercent(text: string): number | undefined | null {
  const plain = text.replace(/[\s%\u2066-\u2069]/g, '').replace(/^[−–]/, '-');
  if (plain === '') return undefined;
  const m = /^([+-]?)([0-9]{1,3})(?:[.,]([0-9]))?$/.exec(plain);
  if (m === null) return null;
  const bp = (Number(m[2]) * 100 + Number(m[3] ?? 0) * 10) * (m[1] === '-' ? -1 : 1);
  return bp < -9_000 || bp > 20_000 ? null : bp === 0 ? 0 : bp;
}

/** "+10 %", "−5.5 %", "0 %" */
export function percentText(bp: number): string {
  const n = Math.abs(bp) / 100;
  return `${bp > 0 ? '+' : bp < 0 ? '−' : ''}${n} %`;
}

export function draftOf(data: TypePricesData): Draft {
  const asleep = new Set(data.sleeping.map((s) => `${s.kind}|${s.ref_id}`));
  return {
    percents: Object.fromEntries(data.percents.filter((p) => p.category_id === null || !asleep.has(`category|${p.category_id}`)).map((p) => [percentKey(p.order_type, p.category_id), percentText(p.percent_bp)])),
    fixed: Object.fromEntries(data.fixed.filter((f) => !asleep.has(`${f.kind}|${f.ref_id}`)).map((f) => [fixedKey(f.order_type, f.kind, f.ref_id), f.price_minor])),
  };
}

/** The set to save. A whole type's 0 is the same as none (20 §4); a category's 0 is an answer (P-3). */
export function setOf(draft: Draft): Pick<PutTypePricesBody, 'percents' | 'fixed'> {
  return {
    percents: Object.entries(draft.percents)
      .flatMap(([key, text]) => {
        const [order_type, category] = key.split('|') as [PricedOrderType, string];
        const percent_bp = parsePercent(text);
        if (percent_bp === undefined || percent_bp === null || (category === '' && percent_bp === 0)) return [];
        return [{ order_type, category_id: category === '' ? null : category, percent_bp }];
      })
      .sort((a, b) => (percentKey(a.order_type, a.category_id) < percentKey(b.order_type, b.category_id) ? -1 : 1)),
    fixed: Object.entries(draft.fixed)
      .map(([key, price_minor]) => {
        const [order_type, kind, ref_id] = key.split('|') as [PricedOrderType, Kind, string];
        return { order_type, kind, ref_id, price_minor };
      })
      .sort((a, b) => (fixedKey(a.order_type, a.kind, a.ref_id) < fixedKey(b.order_type, b.kind, b.ref_id) ? -1 : 1)),
  };
}
export const sameSet = (a: Draft, b: Draft): boolean => JSON.stringify(setOf(a)) === JSON.stringify(setOf(b));
export const badPercents = (draft: Draft): string[] => Object.entries(draft.percents).flatMap(([key, text]) => (parsePercent(text) === null ? [key] : []));

/** A surcharge of a deal's choice: shown under its deal, its price follows the deal (P-9). */
export interface Surcharge {
  key: string;
  name: string;
  menu_minor: number;
}
export interface Row {
  key: string;
  thing: TypePriceThing;
  /** the item an extra follows while it has no price of its own (P-8) */
  follows: TypePriceThing | null;
  surcharges: Surcharge[];
}
export interface Section {
  /** null = the extras, at the end (P-8: no percentage of their own) */
  category: { category_id: string; name: string } | null;
  rows: Row[];
}
export const nameOf = (t: Pick<TypePriceThing, 'name' | 'size'>): string => (t.size === null ? t.name : `${t.name} · ${t.size}`);

export function sectionsOf(data: TypePricesData): Section[] {
  const items = new Map(data.things.filter((t) => t.kind === 'item').map((t) => [t.ref_id, t]));
  const rows = data.things.map((thing): Row => {
    const seen = new Set<string>();
    return {
      key: `${thing.kind}|${thing.ref_id}`,
      thing,
      follows: thing.follows_item_id === null ? null : (items.get(thing.follows_item_id) ?? null),
      surcharges:
        thing.kind !== 'deal'
          ? []
          : data.surcharges.flatMap((s) => {
              // the same choice at the same extra in two parts of one deal is one line here
              const same = `${s.item_id}|${s.menu_minor}`;
              if (s.deal_id !== thing.ref_id || seen.has(same)) return [];
              seen.add(same);
              const item = items.get(s.item_id);
              return [{ key: same, name: item === undefined ? '' : nameOf(item), menu_minor: s.menu_minor }];
            }),
    };
  });
  const sections: Section[] = data.categories.map((category) => ({ category, rows: rows.filter((r) => r.thing.kind !== 'option' && r.thing.category_id === category.category_id) }));
  const extras = rows.filter((r) => r.thing.kind === 'option');
  return extras.length === 0 ? sections : [...sections, { category: null, rows: extras }];
}

export const pricerOf = (data: Pick<TypePricesData, 'currency_code'>, draft: Draft): TypePricer => typePricer(setOf(draft), currencyExponent(data.currency_code));

export function cellOf(pricer: TypePricer, type: PricedOrderType, row: Row): TypePriceCell {
  const { thing, follows } = row;
  const inCategory = { category_id: thing.category_id ?? '', menu_minor: thing.menu_minor };
  if (thing.kind === 'item') return pricer.item(type, { ...inCategory, item_id: thing.ref_id });
  if (thing.kind === 'deal') return pricer.deal(type, { ...inCategory, deal_id: thing.ref_id });
  return pricer.option(type, { option_id: thing.ref_id, menu_minor: thing.menu_minor }, follows === null ? null : { item_id: follows.ref_id, category_id: follows.category_id ?? '', menu_minor: follows.menu_minor });
}
export const surchargeOf = (pricer: TypePricer, type: PricedOrderType, row: Row, s: Surcharge): number =>
  pricer.surcharge(type, { deal_id: row.thing.ref_id, category_id: row.thing.category_id ?? '', menu_minor: row.thing.menu_minor }, s.menu_minor);

/** P-19: more than half away from the menu price → how many percent, signed; null = as usual. */
export function farOff(menu_minor: number, price_minor: number): number | null {
  if (menu_minor <= 0 || 2 * Math.abs(price_minor - menu_minor) <= menu_minor) return null;
  return Math.round(((price_minor - menu_minor) * 100) / menu_minor);
}
/** 20 §6: a percentage of a menu price of 0 gives 0 */
export const nothingToRaise = (row: Row, cell: TypePriceCell): boolean => row.thing.kind !== 'option' && row.thing.menu_minor === 0 && cell.percent_bp !== 0;

export interface Change {
  key: string;
  name: string;
  type: PricedOrderType;
  menu_minor: number;
  was_minor: number;
  now_minor: number;
  /** what made the price it was: 'menu' = nobody set it */
  was_by: TypePriceCell['by'];
  by: TypePriceCell['by'];
  percent_bp: number;
}
/** Every price that is another one with `to`, the biggest change first. */
export function changesOf(data: TypePricesData, from: Draft, to: Draft): Change[] {
  const [before, after] = [pricerOf(data, from), pricerOf(data, to)];
  const all = sectionsOf(data).flatMap((s) =>
    s.rows.flatMap((row) =>
      TYPES.flatMap((type): Change[] => {
        const now = cellOf(after, type, row);
        const was = cellOf(before, type, row);
        const own = { type, was_by: was.by, by: now.by, percent_bp: now.percent_bp };
        return [
          { ...own, key: `${type}|${row.key}`, name: nameOf(row.thing), menu_minor: row.thing.menu_minor, was_minor: was.price_minor, now_minor: now.price_minor },
          ...row.surcharges.map((x) => ({ ...own, key: `${type}|${row.key}|${x.key}`, name: `${nameOf(row.thing)} + ${x.name}`, menu_minor: x.menu_minor, was_minor: surchargeOf(before, type, row, x), now_minor: surchargeOf(after, type, row, x) })),
        ];
      }),
    ),
  );
  return all.filter((c) => c.was_minor !== c.now_minor).sort((a, b) => Math.abs(b.now_minor - b.was_minor) - Math.abs(a.now_minor - a.was_minor));
}

// ------------------------------------------------------------------------------------ P-2 "Copy to another branch"

/** Only what this branch sells now: the cloud takes nothing else, and the page has no cell to take it away (20 §4). */
export function onlyHere(data: Pick<TypePricesData, 'categories' | 'things'>, draft: Draft): Draft {
  const categories = new Set(['', ...data.categories.map((c) => c.category_id)]);
  const things = new Set(data.things.map((t) => `${t.kind}|${t.ref_id}`));
  return {
    percents: Object.fromEntries(Object.entries(draft.percents).filter(([key]) => categories.has(key.split('|')[1]!))),
    fixed: Object.fromEntries(Object.entries(draft.fixed).filter(([key]) => things.has(key.slice(key.indexOf('|') + 1)))),
  };
}

/** This branch's set with the other's laid over it; what only this branch has stays, what it does not sell is left out. */
export function copyOnto(data: TypePricesData, here: Draft, from: Draft): Draft {
  const copy = onlyHere(data, from);
  return { percents: { ...here.percents, ...copy.percents }, fixed: { ...here.fixed, ...copy.fixed } };
}

/** P-2: this branch's own prices that would be replaced: cell key → what it was. */
export function replacedBy(data: TypePricesData, here: Draft, next: Draft): Map<string, number> {
  return new Map(changesOf(data, here, next).flatMap((c) => (c.was_by !== 'menu' ? [[c.key, c.was_minor] as const] : [])));
}
