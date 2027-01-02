import type { BranchConfig, SnapshotTypePrices } from '@pos/events';
import { fixtureMenu, FX } from '../orders/fixtures';

// 20 §8: a menu with one thing of every kind, and a different price of each in every order type (invented numbers).

export const PRICED_TYPES_TEST = ['dine_in', 'takeaway', 'delivery', 'parking'] as const;
type Type = (typeof PRICED_TYPES_TEST)[number];

const MENU = { karahi: 110_000, fish: 400_000, naan: 3_000, raita: 10_000, butter: 2_000, deal: 120_000, surcharge: 1_000 };
type Prices = typeof MENU;
const UP: Record<Type, number> = { dine_in: 1, takeaway: 2, delivery: 9, parking: 5 };

/** What each thing costs in this type: the menu price and 1 to 9 tenths of a tenth on top, in whole rupees */
export const typed = (type: Type): Prices => Object.fromEntries(Object.entries(MENU).map(([k, v]) => [k, Math.round((v * (100 + 2 * UP[type])) / 10_000) * 100])) as Prices;

const all = (): SnapshotTypePrices =>
  Object.fromEntries(
    PRICED_TYPES_TEST.map((type) => {
      const p = typed(type);
      return [
        type,
        {
          items: { [FX.piece]: p.karahi, [FX.gram]: p.fish, [FX.naan]: p.naan, [FX.optionItem]: p.raita },
          options: { [FX.option]: p.raita, O_BUTTER: p.butter },
          deals: { [FX.deal]: p.deal },
          surcharges: { [FX.dealParts[1]]: { [FX.naan]: p.surcharge } },
        },
      ];
    }),
  );

export function typedMenu(type_prices: SnapshotTypePrices = all()): BranchConfig {
  const m = fixtureMenu();
  const price: Record<string, number> = { [FX.piece]: MENU.karahi, [FX.gram]: MENU.fish, [FX.naan]: MENU.naan, [FX.optionItem]: MENU.raita };
  return {
    ...m,
    items: m.items.map((i) => ({ ...i, price_minor: price[i.item_id] ?? i.price_minor, ...(i.item_id === FX.piece ? { modifier_group_ids: [FX.optionGroup, 'M_EXTRA'] } : {}) })),
    modifier_groups: [
      ...m.modifier_groups,
      { modifier_group_id: 'M_EXTRA', name: 'Extras', min_choices: 0, max_choices: 2, sort_order: 1, has_plain_options: true, options: [{ option_id: 'O_BUTTER', name: 'Butter', price_minor: MENU.butter, max_quantity: 2, is_default: false, linked_item_id: null, sort_order: 0 }] },
    ],
    deals: m.deals.map((d) => ({ ...d, price_minor: MENU.deal, parts: d.parts.map((p) => ({ ...p, choices: p.choices.map((c) => (c.item_id === FX.naan ? { ...c, extra_price_minor: MENU.surcharge } : c)) })) })),
    ...(Object.keys(type_prices).length === 0 ? {} : { type_prices }),
  };
}
