// 07 §5.3 meta.names (QA1 Q07-17): stock-item names cover every stock item the inventory config knows (raw ingredients
// and packets as well as prepared items), so "Waste by stock item" names a raw waste line instead of its id.
import { aBranchConfig } from '@pos/events/testing';
import type { BranchConfig } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { namesOf } from '../../src/owner-view/inputs';

const item = (id: string, kind: string, name: string) => ({ stock_item_id: id, kind, name, code: null, stock_unit: 'g', cost_category: 'food', is_a_item: false });

describe('[Q07-17] namesOf: stock_items', () => {
  it('names a raw ingredient and a packet from the inventory config, besides the prepared stock items', () => {
    const base = aBranchConfig();
    const config = {
      ...base,
      inventory: { ...(base.inventory as object), items: [item('SI_BEEF', 'ingredient', 'Beef'), item('SI_BOX', 'packet', 'Takeaway box')] },
    } as BranchConfig;
    const names = namesOf(config, []);
    expect(names.stock_items).toMatchObject({ SI_BEEF: 'Beef', SI_BOX: 'Takeaway box' });
    for (const s of config.stock_items) expect(names.stock_items[s.stock_item_id]).toBe(s.name);
  });

  it('no config → no names', () => {
    expect(namesOf(null, []).stock_items).toEqual({});
  });
});
