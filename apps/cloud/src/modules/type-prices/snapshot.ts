import { currencyExponent, typePricer } from '@pos/domain';
import { ORDER_TYPES_PRICED, type SnapshotTypePrices } from '@pos/events';
import type { TypePriceRows } from './repository.js';

interface Menu {
  items: ReadonlyArray<{ item_id: string; category_id: string; price_minor: number }>;
  /** `follows_item_id`: an extra with no price of its own (P-8) */
  options: ReadonlyArray<{ option_id: string; price_minor: number; follows_item_id: string | null }>;
  deals: ReadonlyArray<{
    deal_id: string;
    category_id: string;
    price_minor: number;
    parts: ReadonlyArray<{ deal_part_id: string; choices: ReadonlyArray<{ item_id: string; extra_price_minor: number }> }>;
  }>;
}

/**
 * 20 §4: the snapshot's `type_prices`: the final price of everything in this snapshot, per order type, where it is not the
 * menu price. Nothing differs → undefined, and the key is not sent (P-1). An entry of a thing that is not in the snapshot
 * does nothing (it sleeps).
 */
export function snapshotTypePrices(set: TypePriceRows, menu: Menu, currencyCode: string): SnapshotTypePrices | undefined {
  if (set.percents.length === 0 && set.fixed.length === 0) return undefined;
  const pricer = typePricer(set, currencyExponent(currencyCode));
  const itemById = new Map(menu.items.map((i) => [i.item_id, { item_id: i.item_id, category_id: i.category_id, menu_minor: i.price_minor }]));
  const out: SnapshotTypePrices = {};
  for (const type of ORDER_TYPES_PRICED) {
    const items: Record<string, number> = {};
    const options: Record<string, number> = {};
    const deals: Record<string, number> = {};
    const surcharges: Record<string, Record<string, number>> = {};
    for (const item of itemById.values()) {
      const { price_minor } = pricer.item(type, item);
      if (price_minor !== item.menu_minor) items[item.item_id] = price_minor;
    }
    for (const o of menu.options) {
      const { price_minor } = pricer.option(type, { option_id: o.option_id, menu_minor: o.price_minor }, o.follows_item_id === null ? null : itemById.get(o.follows_item_id)!);
      if (price_minor !== o.price_minor) options[o.option_id] = price_minor;
    }
    for (const d of menu.deals) {
      const deal = { deal_id: d.deal_id, category_id: d.category_id, menu_minor: d.price_minor };
      const { price_minor } = pricer.deal(type, deal);
      if (price_minor !== d.price_minor) deals[d.deal_id] = price_minor;
      for (const part of d.parts) {
        for (const c of part.choices) {
          const extra = pricer.surcharge(type, deal, c.extra_price_minor);
          if (extra !== c.extra_price_minor) (surcharges[part.deal_part_id] ??= {})[c.item_id] = extra;
        }
      }
    }
    const ofType = {
      ...(Object.keys(items).length > 0 && { items }),
      ...(Object.keys(options).length > 0 && { options }),
      ...(Object.keys(deals).length > 0 && { deals }),
      ...(Object.keys(surcharges).length > 0 && { surcharges }),
    };
    if (Object.keys(ofType).length > 0) out[type] = ofType;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
