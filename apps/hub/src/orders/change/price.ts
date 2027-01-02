import { allocateDealMinor, lineTotalMinor, optionChargeMinor, orderLineTotalMinor } from '@pos/domain';
import type { BranchConfig, OrderLinesMovedPayload } from '@pos/events';
import type { ChangeLine, Dish } from './dishes.js';

export type NewPrice = NonNullable<OrderLinesMovedPayload['lines'][number]['price']>;
type Refs = Array<{ option_id: string; quantity: number }>;
type OptionPrices = Array<{ option_id: string; price_minor: number; charge_minor: number }>;

/**
 * 21 R-6, R-7: a dish's prices on `config`, which has the prices of the target's type in place (20 P-3, P-9): the line, its
 * extras, a deal with the share and the surcharge of each part, as `buildSubmit` works them out for a new order. `units` = of
 * a divided line. Null = the menu no longer has the dish, or has changed it so far that no price can be read: it keeps its own.
 */
export function dishPrices(config: BranchConfig, dish: Dish, units: number | null): Map<string, NewPrice> | null {
  const items = new Map(config.items.map((i) => [i.item_id, i]));
  const optionPrice = new Map(config.modifier_groups.flatMap((g) => g.options.map((o) => [o.option_id, o.price_minor] as const)));
  const out = new Map<string, NewPrice>();

  const optionsOf = (l: ChangeLine, parentQty: number): OptionPrices => {
    const had = new Map((JSON.parse(l.option_prices_json ?? '[]') as OptionPrices).map((o) => [o.option_id, o.price_minor]));
    return (JSON.parse(l.option_refs_json ?? '[]') as Refs).map((o) => {
      const price_minor = optionPrice.get(o.option_id) ?? had.get(o.option_id) ?? 0; // an extra the menu no longer has keeps its price
      return { option_id: o.option_id, price_minor, charge_minor: optionChargeMinor(price_minor, o.quantity, parentQty, l.sale_unit) };
    });
  };
  const sum = (o: OptionPrices) => o.map((x) => x.charge_minor);

  const deal = dish.root.line_kind === 'deal' ? config.deals.find((d) => d.deal_id === dish.root.deal_id) : undefined;
  if (dish.root.line_kind === 'deal') {
    if (deal === undefined) return null;
    const qty = dish.root.quantity ?? 1;
    const parts = dish.lines.filter((l) => l.parent_order_item_id === dish.root.order_item_id && l.line_kind === 'deal_part');
    const own = parts.map((l) => {
      const part = deal.parts.find((p) => p.deal_part_id === l.deal_part_id);
      const offered = part?.choices.find((c) => c.item_id === l.item_id);
      const item = l.item_id === null ? undefined : items.get(l.item_id);
      if (part === undefined || offered === undefined || item === undefined || l.quantity === null) return null;
      const reference = part.choices.filter((c) => items.has(c.item_id)).sort((a, b) => a.sort_order - b.sort_order || (a.item_id < b.item_id ? -1 : 1))[0];
      const ref = reference === undefined ? undefined : items.get(reference.item_id);
      const weight = ref === undefined ? 0 : lineTotalMinor(ref.price_minor, l.quantity, ref.sale_unit);
      return { l, part, item, extra: offered.extra_price_minor, weight, options: optionsOf(l, l.quantity), quantity: l.quantity };
    });
    if (own.length === 0 || own.some((p) => p === null)) return null;
    const ps = own.flatMap((p) => (p === null ? [] : [p]));
    const shares = allocateDealMinor(lineTotalMinor(deal.price_minor, qty, 'piece'), ps.map((p) => p.weight));
    out.set(dish.root.order_item_id, {
      price_minor: deal.price_minor,
      extra_price_minor: null,
      allocated_price_minor: null,
      options: [],
      line_total_minor: orderLineTotalMinor({
        line_kind: 'deal',
        price_minor: deal.price_minor,
        quantity: qty,
        parts: ps.map((p) => ({ sale_unit: p.l.sale_unit, quantity: p.part.quantity, extra_price_minor: p.extra, option_charges_minor: sum(p.options) })),
      }),
    });
    ps.forEach((p, i) => {
      out.set(p.l.order_item_id, {
        price_minor: p.item.price_minor,
        extra_price_minor: p.extra,
        allocated_price_minor: shares[i]! + p.extra * (p.l.sale_unit === 'piece' ? p.quantity : qty),
        options: p.options,
        line_total_minor: 0,
      });
    });
    return out;
  }

  for (const l of dish.lines) {
    if (l.return_of !== null) continue; // a dish made again is worth nothing of its own (02b §3.8)
    const quantity = units ?? l.quantity;
    if (l.line_kind === 'option_child') {
      const price_minor = l.option_id === null ? undefined : optionPrice.get(l.option_id);
      if (price_minor === undefined || quantity === null) continue; // an extra the menu no longer has keeps its price
      out.set(l.order_item_id, {
        price_minor,
        extra_price_minor: null,
        allocated_price_minor: null,
        options: [],
        line_total_minor: orderLineTotalMinor({ line_kind: 'option_child', price_minor, quantity, option_charges_minor: [] }),
      });
      continue;
    }
    const item = l.item_id === null ? undefined : items.get(l.item_id);
    if (item === undefined || l.line_kind !== 'item') return null;
    const options = optionsOf(l, quantity ?? 0);
    out.set(l.order_item_id, {
      price_minor: item.price_minor,
      extra_price_minor: null,
      allocated_price_minor: null,
      options,
      // R-8: with the weight still missing the new price per kg stands and the total waits
      line_total_minor: orderLineTotalMinor({ line_kind: 'item', price_minor: item.price_minor, quantity, sale_unit: l.sale_unit, option_charges_minor: sum(options) }),
    });
  }
  return out;
}
