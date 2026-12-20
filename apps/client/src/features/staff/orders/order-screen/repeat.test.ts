import type { BranchConfig } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { pastOrderLines, repeatCartLines, type RepeatLine } from './repeat';

// 12 v1.5 DR-12 + 02b v1.0.25 §6.18b (Repeat an old order, TK-D01 PhoneRepeat): the hub's RepeatLine → cart lines.

const config = {
  items: [
    { item_id: 'I_KARAHI', name: 'Chicken karahi' },
    { item_id: 'I_NAAN', name: 'Naan' },
    { item_id: 'I_RAITA', name: 'Raita' },
  ],
  deals: [{ deal_id: 'D_FAMILY', name: 'Family deal' }],
  modifier_groups: [
    {
      modifier_group_id: 'G1',
      options: [
        { option_id: 'O_SPICY', linked_item_id: null },
        { option_id: 'O_RAITA', linked_item_id: 'I_RAITA' },
      ],
    },
  ],
} as unknown as BranchConfig;

let n = 0;
const newKey = () => `K${(n += 1)}`;

const karahi: RepeatLine = { item_id: 'I_KARAHI', quantity: 1, options: [{ option_id: 'O_SPICY', quantity: 1 }, { option_id: 'O_RAITA', quantity: 2 }], on_menu: true };
const naan: RepeatLine = { item_id: 'I_NAAN', quantity: 4, options: [], on_menu: true };
const gone: RepeatLine = { item_id: 'I_OLD', quantity: 2, options: [], on_menu: false };
const weighed: RepeatLine = { item_id: 'I_KARAHI', quantity: null, options: [], on_menu: true };
const deal: RepeatLine = { deal_id: 'D_FAMILY', quantity: 1, options: [], deal_choices: [{ deal_part_id: 'P1', item_id: 'I_NAAN', options: [] }], on_menu: true };

describe('[12 v1.5 DR-12, 02b §6.18b] Repeat an old order', () => {
  it('on-menu lines only, fresh line ids, a linked option gets its child id, a plain one none, quantities kept', () => {
    n = 0;
    const lines = repeatCartLines([karahi, naan, gone], config, newKey);
    expect(lines).toEqual([
      { key: 'K1', item_id: 'I_KARAHI', quantity: 1, options: [{ option_id: 'O_SPICY', quantity: 1 }, { option_id: 'O_RAITA', quantity: 2, order_item_id: 'K2' }] },
      { key: 'K3', item_id: 'I_NAAN', quantity: 4, options: [] },
    ]);
  });

  it('a weighed line comes back as "Weigh later" (null); a deal keeps its choices with fresh ids', () => {
    n = 0;
    expect(repeatCartLines([weighed, deal], config, newKey)).toEqual([
      { key: 'K1', item_id: 'I_KARAHI', quantity: null, options: [] },
      { key: 'K2', deal_id: 'D_FAMILY', quantity: 1, options: [], deal_choices: [{ deal_part_id: 'P1', item_id: 'I_NAAN', order_item_id: 'K3' }] },
    ]);
  });

  it('the list rows: names from the menu, quantities, off-menu lines flagged', () => {
    expect(pastOrderLines([karahi, naan, gone, weighed, deal], config)).toEqual([
      { name: 'Chicken karahi', quantity: 1, on_menu: true },
      { name: 'Naan', quantity: 4, on_menu: true },
      { name: null, quantity: 2, on_menu: false },
      { name: 'Chicken karahi', quantity: null, on_menu: true },
      { name: 'Family deal', quantity: 1, on_menu: true },
    ]);
  });
});
