import { describe, expect, it } from 'vitest';
import { aBranchConfig } from '../testing/index';
import { BranchConfigSnapshotSchemaV4, type BranchConfig } from './config';
import { ORDER_TYPES_PRICED, configForType, hasTypePrices } from './config-type-prices';

const base = aBranchConfig();
const item = base.items[0]!;
const TWO_PARTS = {
  deal_id: 'D1',
  category_id: item.category_id,
  name: 'Family',
  description: null,
  sort_order: 1,
  price_minor: 240_000,
  tax_class_id: null,
  availability_windows: [],
  parts: [
    { deal_part_id: 'P1', quantity: 1, sort_order: 1, choices: [{ item_id: item.item_id, extra_price_minor: 0, sort_order: 1 }, { item_id: 'I-MUTTON', extra_price_minor: 10_000, sort_order: 2 }] },
    { deal_part_id: 'P2', quantity: 2, sort_order: 2, choices: [{ item_id: item.item_id, extra_price_minor: 0, sort_order: 1 }] },
  ],
};
const GROUP = {
  modifier_group_id: 'G1',
  name: 'Extras',
  min_choices: 0,
  max_choices: 2,
  sort_order: 1,
  has_plain_options: true,
  options: [
    { option_id: 'O1', name: 'Cheese', price_minor: 5_000, max_quantity: 1, is_default: false, linked_item_id: null, sort_order: 1 },
    { option_id: 'O2', name: 'No onion', price_minor: 0, max_quantity: 1, is_default: false, linked_item_id: null, sort_order: 2 },
  ],
};
const plain: BranchConfig = { ...base, deals: [TWO_PARTS], modifier_groups: [GROUP] };
const priced: BranchConfig = {
  ...plain,
  type_prices: {
    delivery: { items: { [item.item_id]: 132_000 }, options: { O1: 5_500 }, deals: { D1: 250_000 }, surcharges: { P1: { 'I-MUTTON': 11_000 } } },
    parking: { options: { O1: 6_000 } },
  },
};

describe('type_prices in the snapshot, and its one reader [20 §4]', () => {
  it('the schema takes the key and needs none; a snapshot without it keeps no trace', () => {
    expect(BranchConfigSnapshotSchemaV4.parse(priced).type_prices).toEqual(priced.type_prices);
    expect('type_prices' in BranchConfigSnapshotSchemaV4.parse(plain)).toBe(false);
    for (const bad of [{ delivery: { items: { X: -1 } } }, { delivery: { items: { X: 1.5 } } }]) {
      expect(BranchConfigSnapshotSchemaV4.safeParse({ ...plain, type_prices: bad }).success).toBe(false);
    }
    // the highest menu price with the highest percentage (P-5) is a price too
    expect(BranchConfigSnapshotSchemaV4.safeParse({ ...plain, type_prices: { delivery: { items: { X: 3_000_000_000 } } } }).success).toBe(true);
  });

  it('a type of a newer cloud is dropped, it never refuses the snapshot', () => {
    expect(BranchConfigSnapshotSchemaV4.parse({ ...plain, type_prices: { ...priced.type_prices, drive_in: { items: {} } } }).type_prices).toEqual(priced.type_prices);
  });

  it('nothing set: the same object, for all four types; also for a type without prices', () => {
    for (const type of ORDER_TYPES_PRICED) {
      expect(configForType(plain, type)).toBe(plain);
      expect(hasTypePrices(plain, type)).toBe(false);
    }
    expect(configForType(priced, 'dine_in')).toBe(priced);
    expect(configForType(priced, 'takeaway')).toBe(priced);
    expect(configForType({ ...plain, type_prices: { delivery: {} } }, 'delivery')).toMatchObject({ items: plain.items });
  });

  it('puts the prices of the type in place, and nothing else', () => {
    const before = structuredClone(priced);
    const out = configForType(priced, 'delivery');
    expect(out.items[0]).toEqual({ ...item, price_minor: 132_000 });
    expect(out.items.slice(1)).toEqual(priced.items.slice(1));
    expect(out.modifier_groups[0]!.options.map((o) => o.price_minor)).toEqual([5_500, 0]);
    expect(out.deals[0]!.price_minor).toBe(250_000);
    expect(out.deals[0]!.parts.map((p) => p.choices.map((c) => c.extra_price_minor))).toEqual([[0, 11_000], [0]]);
    expect({ ...out, items: 0, modifier_groups: 0, deals: 0 }).toEqual({ ...plain, items: 0, modifier_groups: 0, deals: 0 });
    expect(configForType(priced, 'parking').modifier_groups[0]!.options[0]!.price_minor).toBe(6_000);
    expect(configForType(priced, 'parking').items).toBe(priced.items);
    expect(priced).toEqual(before); // the snapshot itself is never touched
    expect([hasTypePrices(priced, 'delivery'), hasTypePrices(priced, 'takeaway')]).toEqual([true, false]);
  });

  it('is kept per snapshot, and read twice it stays what it is', () => {
    const out = configForType(priced, 'delivery');
    expect(configForType(priced, 'delivery')).toBe(out);
    expect(configForType({ ...priced }, 'delivery')).not.toBe(out);
    expect(configForType(out, 'delivery')).toBe(out);
    expect(configForType(out, 'parking')).toBe(out); // one type's prices are never mixed with another's
  });
});
