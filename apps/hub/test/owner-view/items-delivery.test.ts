// ⚠️ 12 v1.4 §10 test 2b (05 v1.0.99 row BL-6, 12 CH-1): the delivery charge item (system category `delivery_charge`,
// outside `items[]`) is no item sale in the owner's item rows; every other row stays.
import { aBranchConfig } from '@pos/events/testing';
import type { BranchConfig } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { itemsOf } from '../../src/owner-view/inputs';

type Rows = Parameters<typeof itemsOf>[1];
const row = (item_id: string, units: number, revenue: string) => ({ item_id, line_kind: 'item', units_sold: units, revenue_minor: revenue, cost_minor: 100, status: 'costed' });

describe('[12 test 2b] owner item rows hide the delivery charge', () => {
  it('the charge item has no row; the food row stays', () => {
    const base = aBranchConfig();
    const food = base.items[0]!.item_id;
    const config = { ...base, delivery: { charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC', category_id: 'delivery_charge' } } } as unknown as BranchConfig;
    const rows = [row(food, 2, '50000'), row('IT_DELIVERY', 1, '15000')] as unknown as Rows;
    expect(itemsOf(config, rows).map((r) => ('item_id' in r ? r.item_id : null))).toEqual([food]);
    // a snapshot without delivery keeps every row
    expect(itemsOf(base, rows)).toHaveLength(2);
  });
});
