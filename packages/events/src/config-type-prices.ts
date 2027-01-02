import { z } from 'zod';

// 20 §4: the snapshot's optional `type_prices` key and its one reader. Final prices per order type, only those that differ
// from the menu price; the cloud works them out. Absent = every type has the menu price. Objects are not strict: a newer
// cloud may add fields. No maximum: the highest menu price may have a percentage on top.

export const ORDER_TYPES_PRICED = ['dine_in', 'takeaway', 'delivery', 'parking'] as const;
export type PricedOrderType = (typeof ORDER_TYPES_PRICED)[number];

const Prices = z.record(z.string(), z.number().int().min(0));
const TypePricesOfType = z.object({
  items: Prices.optional(),
  options: Prices.optional(),
  deals: Prices.optional(),
  /** deal_part_id → item_id → the extra charge of that choice */
  surcharges: z.record(z.string(), Prices).optional(),
});
export const SnapshotTypePricesSchema = z.object({
  dine_in: TypePricesOfType.optional(),
  takeaway: TypePricesOfType.optional(),
  delivery: TypePricesOfType.optional(),
  parking: TypePricesOfType.optional(),
});
export type SnapshotTypePrices = z.infer<typeof SnapshotTypePricesSchema>;

interface WithPrices {
  items: ReadonlyArray<{ item_id: string; price_minor: number }>;
  modifier_groups: ReadonlyArray<{ options: ReadonlyArray<{ option_id: string; price_minor: number }> }>;
  deals: ReadonlyArray<{
    deal_id: string;
    price_minor: number;
    parts: ReadonlyArray<{ deal_part_id: string; choices: ReadonlyArray<{ item_id: string; extra_price_minor: number }> }>;
  }>;
  type_prices?: SnapshotTypePrices | undefined;
}

/** Whether this type has any price of its own here (the cart's "Delivery prices"). */
export function hasTypePrices(config: Pick<WithPrices, 'type_prices'>, type: PricedOrderType): boolean {
  return config.type_prices?.[type] !== undefined;
}

const kept = new WeakMap<object, Map<PricedOrderType, object>>();

/**
 * The config with the prices of one order type in place. Nothing set for it → the same object. Else a copy without the
 * `type_prices` key (so a second type can never be laid on top of the first), kept as long as its snapshot.
 */
export function configForType<C extends WithPrices>(config: C, type: PricedOrderType): C {
  const own = config.type_prices?.[type];
  if (own === undefined) return config;
  let perType = kept.get(config);
  if (perType === undefined) kept.set(config, (perType = new Map()));
  const before = perType.get(type);
  if (before !== undefined) return before as C;

  const { items, options, deals, surcharges } = own;
  const copy = { ...config };
  delete copy.type_prices;
  if (items !== undefined) copy.items = config.items.map((i) => ({ ...i, price_minor: items[i.item_id] ?? i.price_minor }));
  if (options !== undefined) {
    copy.modifier_groups = config.modifier_groups.map((g) => ({
      ...g,
      options: g.options.map((o) => ({ ...o, price_minor: options[o.option_id] ?? o.price_minor })),
    }));
  }
  if (deals !== undefined || surcharges !== undefined) {
    copy.deals = config.deals.map((d) => ({
      ...d,
      price_minor: deals?.[d.deal_id] ?? d.price_minor,
      parts: d.parts.map((p) => {
        const extra = surcharges?.[p.deal_part_id];
        return extra === undefined ? p : { ...p, choices: p.choices.map((c) => ({ ...c, extra_price_minor: extra[c.item_id] ?? c.extra_price_minor })) };
      }),
    }));
  }
  perType.set(type, copy);
  return copy;
}
