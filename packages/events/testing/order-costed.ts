import type { OrderCostedPayload } from '../src/events/order/OrderCosted.v1.js';

// 08 v1.4 Part C §6.7 fixtures (one per case the spec names). Payloads only; `anOrderCosted` wraps one in an envelope.
type Line = OrderCostedPayload['lines'][number];

const line = (o: Partial<Line> & Pick<Line, 'order_item_id'>): Line => ({
  line_kind: 'item',
  parent_order_item_id: null,
  item_id: 'I1',
  deal_id: null,
  sale_unit: 'piece',
  units: 1,
  return_of: null,
  business_day_id: 'BD1',
  added_seq: 10,
  quantity: 1,
  recipe_version_ids: { item: 'RV-I1', options: [], linked: [] },
  line_cost_minor: 0,
  cost_status: 'costed',
  ...o,
});

const head = { cost_basis: 'menu' as const, config_version: 7, snapshot_hash: 'h7' };

export const ORDER_COSTED_FIXTURES = {
  // #7: karahi ×2 with raita (plain option with a recipe), naan (no recipe)
  dineInBillClose: {
    order_id: 'O1',
    trigger: 'bill_close',
    bill_id: 'BL1',
    ...head,
    lines: [
      line({ order_item_id: 'L1', item_id: 'KARAHI', units: 2, quantity: 2, recipe_version_ids: { item: 'RV-K', options: [{ option_id: 'RAITA', recipe_version_id: 'RV-R', quantity: 1 }], linked: [] }, line_cost_minor: 84_000 }),
      line({ order_item_id: 'L2', item_id: 'NAAN', units: 2, quantity: 2, added_seq: 11, recipe_version_ids: { item: null, options: [], linked: [] }, cost_status: 'no_recipe' }),
    ],
  },
  // #10: deal ×2 with a g part; parts before the deal; deal line = dealCost, ids { item: null, options: [] }
  dealWithParts: {
    order_id: 'O2',
    trigger: 'bill_close',
    bill_id: 'BL2',
    ...head,
    lines: [
      line({ order_item_id: 'D1-P1', line_kind: 'deal_part', parent_order_item_id: 'D1', item_id: 'KARAHI', sale_unit: 'g', units: 2, quantity: 500, added_seq: 21, recipe_version_ids: { item: 'RV-KG', options: [], linked: [] }, line_cost_minor: 40_000 }),
      line({ order_item_id: 'D1-P2', line_kind: 'deal_part', parent_order_item_id: 'D1', item_id: 'NAAN', units: 2, quantity: 2, added_seq: 22, recipe_version_ids: { item: 'RV-N', options: [], linked: [] }, line_cost_minor: 2_000 }),
      line({ order_item_id: 'D1', line_kind: 'deal', item_id: null, deal_id: 'DEAL1', units: 2, quantity: 2, added_seq: 20, recipe_version_ids: { item: null, options: [], linked: [] }, line_cost_minor: 42_000 }),
    ],
  },
  // #11: weighed karahi costed by the LineWeightSet grams
  weighedLine: {
    order_id: 'O3',
    trigger: 'bill_close',
    bill_id: 'BL3',
    ...head,
    lines: [line({ order_item_id: 'L3', item_id: 'KARAHI', sale_unit: 'g', units: 1, quantity: 1_250, recipe_version_ids: { item: 'RV-KG', options: [], linked: [] }, line_cost_minor: 100_000 })],
  },
  // #16: a remake of karahi ×2 with a station-less linked raita ×1 → linked quantity 2 (M-2)
  remakeWithLinkedChild: {
    order_id: 'O4',
    trigger: 'bill_close',
    bill_id: 'BL4',
    ...head,
    lines: [
      line({ order_item_id: 'L4R', item_id: 'KARAHI', units: 2, quantity: 2, return_of: 'L4', added_seq: 40, recipe_version_ids: { item: 'RV-K', options: [], linked: [{ item_id: 'RAITA', recipe_version_id: 'RV-RI', quantity: 2 }] }, line_cost_minor: 86_000 }),
    ],
  },
  // #9 (C4a): same-day weight 1 000 g → 1 500 g re-cost
  weightChange: {
    order_id: 'O3',
    trigger: 'weight_change',
    bill_id: 'BL3',
    ...head,
    lines: [line({ order_item_id: 'L3', item_id: 'KARAHI', sale_unit: 'g', units: 1, quantity: 1_500, recipe_version_ids: { item: 'RV-KG', options: [], linked: [] }, line_cost_minor: 120_000 })],
  },
  // #14: day close of a carried order with a live unweighed line → partial, money null
  dayCloseNullQuantity: {
    order_id: 'O5',
    trigger: 'day_close',
    bill_id: null,
    ...head,
    lines: [line({ order_item_id: 'L5', item_id: 'KARAHI', sale_unit: 'g', units: 1, quantity: null, recipe_version_ids: { item: 'RV-KG', options: [], linked: [] }, line_cost_minor: null, cost_status: 'partial' })],
  },
  // #15 / C8: not configured, no branch config → every line no_recipe, cost 0, options listed with null versions
  notConfigured: {
    order_id: 'O6',
    trigger: 'bill_close',
    bill_id: 'BL6',
    cost_basis: 'menu',
    config_version: null,
    snapshot_hash: null,
    lines: [
      line({ order_item_id: 'L6', item_id: 'KARAHI', recipe_version_ids: { item: null, options: [{ option_id: 'RAITA', recipe_version_id: null, quantity: 1 }], linked: [] }, line_cost_minor: 0, cost_status: 'no_recipe' }),
    ],
  },
} satisfies Record<string, OrderCostedPayload>;
