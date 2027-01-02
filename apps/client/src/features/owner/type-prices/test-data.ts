import type { TypePricesData, TypePriceThing } from '@pos/events';

// Test-only: the menu of 20 §3 (invented prices).

const thing = (kind: TypePriceThing['kind'], ref_id: string, category_id: string | null, name: string, rupees: number, more: Partial<TypePriceThing> = {}): TypePriceThing => ({ kind, ref_id, category_id, name, size: null, per: 'piece', menu_minor: rupees * 100, follows_item_id: null, ...more });

export function aMenu({ karahi, ...o }: Partial<TypePricesData> & { karahi?: number } = {}): TypePricesData {
  return {
    branch_id: 'BR1',
    version: 'v1',
    currency_code: 'PKR',
    categories: [{ category_id: 'C_KARAHI', name: 'Karahi' }, { category_id: 'C_DRINKS', name: 'Drinks' }, { category_id: 'C_TANDOOR', name: 'Tandoor' }],
    percents: [],
    fixed: [],
    things: [
      thing('item', 'I_KARAHI', 'C_KARAHI', 'Karahi', 1_200, karahi === undefined ? {} : { menu_minor: karahi }),
      thing('item', 'I_FISH', 'C_KARAHI', 'Fish', 2_345, { per: 'g' }),
      thing('item', 'I_MUTTON', 'C_KARAHI', 'Mutton', 1_800),
      thing('item', 'I_COLA', 'C_DRINKS', 'Cola', 150),
      thing('item', 'I_NAAN', 'C_TANDOOR', 'Naan', 35),
      thing('item', 'I_ROTI', 'C_TANDOOR', 'Roti', 14),
      thing('deal', 'D_FAMILY', 'C_KARAHI', 'Family', 2_400),
      thing('option', 'O_CHEESE', null, 'Extra cheese', 50),
      thing('option', 'O_NAAN', null, 'Extra naan', 35, { follows_item_id: 'I_NAAN' }),
      thing('option', 'O_COLA', null, 'Extra cola', 150, { follows_item_id: 'I_COLA' }),
    ],
    surcharges: [
      { deal_id: 'D_FAMILY', deal_part_id: 'P1', item_id: 'I_MUTTON', menu_minor: 10_000 },
      { deal_id: 'D_FAMILY', deal_part_id: 'P2', item_id: 'I_MUTTON', menu_minor: 10_000 },
    ],
    sleeping: [],
    hub_ready: true,
    ...o,
  };
}
