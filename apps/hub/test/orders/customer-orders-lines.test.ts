// ⚠️ 12 v1.5 DR-12 (test 72): a delivery visit's charge line (12 CH-1, the tenant charge item, not a menu item) is never
// a repeat line; a returned line is left out (02b §6.18b).
import type { BranchConfig } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { repeatLines } from '../../src/orders/queries/customer-orders';
import { FX, fixtureMenu } from './fixtures';

const row = (o: Record<string, unknown>) => ({
  order_id: 'O1', placed_at: 1, visit: 'O1', parent_order_item_id: null, line_kind: 'item', item_id: null, deal_id: null, deal_part_id: null,
  option_id: null, option_quantity: null, option_refs_json: null, part_of: null, sale_unit: 'piece', return_of: null, live: 1, ...o,
}) as Parameters<typeof repeatLines>[0][number];

describe('[12 v1.5 DR-12] repeatLines', () => {
  it('drops the delivery charge line and return lines; keeps menu lines', () => {
    const config = { ...fixtureMenu(), delivery: { charge_item: { item_id: 'IT_DELIVERY' } } } as unknown as BranchConfig;
    const lines = repeatLines(
      [
        row({ order_item_id: 'A', item_id: FX.naan, live: 2 }),
        row({ order_item_id: 'C', item_id: 'IT_DELIVERY' }),
        row({ order_item_id: 'R', item_id: FX.naan, return_of: 'A' }),
      ],
      config,
    );
    expect(lines).toEqual([{ item_id: FX.naan, quantity: 2, options: [], on_menu: true }]);
  });
});
