import type { BranchConfig } from '@pos/events';
import type { CartLine, CartOption } from './cart';

// ⚠️ 12 v1.5 DR-12 + 02b v1.0.25 §6.18b (`GET /queries/customer-orders`, 02b-TK G-4, frame TK-D01 PhoneRepeat; 12 frames
// OrderRegular "Ordered before · Repeat"): the hub's last visits of a caller, and Repeat → cart lines. The hub sends no
// prices (02b §6.18b, D25): the cart prices the lines from today's menu. Off-menu lines (`on_menu: false`) stay out of
// the cart and are shown greyed. A weighed line comes back with `quantity: null` ("Weigh later", weigh again).
// The amount of a past order is open as 12-Q47 (no totals in the result).

type RepeatOption = { option_id: string; quantity: number };

/** 02b §6.18b `RepeatLine`: the SubmitOrder line shape without ids. */
export interface RepeatLine {
  item_id?: string;
  deal_id?: string;
  quantity: number | null;
  options: RepeatOption[];
  deal_choices?: Array<{ deal_part_id: string; item_id: string; options: RepeatOption[] }>;
  on_menu: boolean;
}

export interface PastOrder {
  order_id: string;
  placed_at: number;
  order_type: string;
  lines: RepeatLine[];
}

/** 02b §6.18b result. */
export interface CustomerOrders {
  name: string | null;
  orders_count: number;
  last: PastOrder[];
}

function linked(config: BranchConfig, option_id: string): boolean {
  for (const g of config.modifier_groups) {
    const o = g.options.find((x) => x.option_id === option_id);
    if (o !== undefined) return o.linked_item_id !== null;
  }
  return false;
}

/** A linked option gets its child line id (as when the line is built, preselect.ts); a plain option has none. */
const freshOptions = (config: BranchConfig, opts: readonly RepeatOption[], newKey: () => string): CartOption[] =>
  opts.map((o) => (linked(config, o.option_id) ? { option_id: o.option_id, quantity: o.quantity, order_item_id: newKey() } : { option_id: o.option_id, quantity: o.quantity }));

/** Repeat: the on-menu lines as new cart lines with fresh ids (the cart reprices them from today's menu). */
export function repeatCartLines(lines: readonly RepeatLine[], config: BranchConfig, newKey: () => string): CartLine[] {
  return lines
    .filter((l) => l.on_menu)
    .map((l) => {
      const key = newKey();
      const options = freshOptions(config, l.options, newKey);
      return {
        key,
        ...(l.item_id === undefined ? {} : { item_id: l.item_id }),
        ...(l.deal_id === undefined ? {} : { deal_id: l.deal_id }),
        quantity: l.quantity,
        options,
        ...(l.deal_choices === undefined
          ? {}
          : {
              deal_choices: l.deal_choices.map((c) => {
                const order_item_id = newKey();
                return { deal_part_id: c.deal_part_id, item_id: c.item_id, order_item_id, ...(c.options.length === 0 ? {} : { options: freshOptions(config, c.options, newKey) }) };
              }),
            }),
      };
    });
}

/** The list's rows: the item's or deal's name on today's menu (null = gone from it), the quantity, the off-menu flag. */
export function pastOrderLines(lines: readonly RepeatLine[], config: BranchConfig): Array<{ name: string | null; quantity: number | null; on_menu: boolean }> {
  return lines.map((l) => {
    const name = l.item_id !== undefined ? (config.items.find((i) => i.item_id === l.item_id)?.name ?? null) : (config.deals.find((d) => d.deal_id === l.deal_id)?.name ?? null);
    return { name, quantity: l.quantity, on_menu: l.on_menu };
  });
}
