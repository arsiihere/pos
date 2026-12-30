import type { OrderNeedsItem, OrderNeedsOpenLine, OrderNeedsResponse, PurchaseOrderResponse, PurchaseOrderWire } from '@pos/events';

// 15 v0.3: the example of the approved pictures 48 – 54. Every name, date and amount is invented.
export const TODAY = '2026-12-28';
const KG = [{ unit_name: 'g', num: '1', den: '1' }, { unit_name: 'kg', num: '1000', den: '1' }];
const from = (supplier_id: string, pack_qty: number | null, rate: number | null, business_date = '2026-12-24'): OrderNeedsItem['suppliers'][number] => ({ supplier_id, listed: true, pack_qty, lead_days: 1, last_rate: rate === null ? null : { rate_minor: rate * 100, business_date } });
export const item = (stock_item_id: string, name: string, over: Partial<OrderNeedsItem> = {}): OrderNeedsItem => ({
  stock_item_id, name, code: null, stock_unit: 'g', units: KG, in_recipe: true, need_about: false, there: { qty: 20_000, came: 0, wasted: 0, used: 30_000, prepared: 0, about: false }, why_not: null,
  last_count: { business_date: '2026-12-27', qty: 50_000 }, changed_seq: 0, not_included: [], limits: null, safety_bp: 1_000, suppliers: [], ...over,
});
export const openLine = (order_no: number, supplier_id: string, due_date: string, over: Partial<OrderNeedsOpenLine> = {}): OrderNeedsOpenLine => ({
  order_id: `O${order_no}`, order_no, order_line_id: `O${order_no}-1`, supplier_id, stock_item_id: 'CH', name: 'Chicken', stock_unit: 'g', qty: 24_000, due_date, waits: false, at: Date.UTC(2026, 11, 28, 11, 2), by_name: 'Hamza', last_seq: 70, came: null, ...over,
});
export const CHICKEN = item('CH', 'Chicken', { suppliers: [from('KT', null, 1_700), from('BF', 5_000, 1_800, '2026-12-20')], not_included: [{ name: 'Marinated chicken', stock_unit: 'g', qty: 10_000, business_date: '2026-12-26' }] });
export const MASALA = item('GM', 'Garam masala', { in_recipe: false, limits: { min: 5_000, max: 20_000 }, there: { qty: 4_000, came: 0, wasted: 0, used: null, prepared: 0, about: false }, last_count: { business_date: '2026-12-26', qty: 4_000 }, suppliers: [from('KT', null, null)] });
export const TISSUE = item('TI', 'Tissue', { stock_unit: 'piece', units: [{ unit_name: 'piece', num: '1', den: '1' }], in_recipe: false, there: null, why_not: 'never', last_count: null, limits: { min: 10, max: 30 }, suppliers: [from('KT', 10, null)] });
export const OIL = item('OIL', 'Cooking oil', { stock_unit: 'ml', in_recipe: false, there: null, why_not: 'used_not_known', last_count: { business_date: '2026-12-27', qty: 18_000 }, limits: { min: 10_000, max: 40_000 }, suppliers: [from('BF', null, 550)] });
export const RICE = item('RI', 'Rice', { there: { qty: 90_000, came: 0, wasted: 0, used: 0, prepared: 0, about: false } });
/** neither limits nor a recipe */
export const FOIL = item('FO', 'Foil', { stock_unit: 'piece', units: [], in_recipe: false, there: null, why_not: 'never', last_count: null });

/** 60 karahi (400 g each) + 40 biryani (400 g): 40 kg of chicken */
export const needs = (over: Partial<OrderNeedsResponse> = {}): OrderNeedsResponse => ({
  as_of_seq: 100, now: Date.UTC(2026, 11, 28, 11, 10), today: TODAY, stale_day: null, until: '2026-12-29', choices: ['2026-12-29', '2026-12-30', '2026-12-31'],
  days: [{ date: '2026-12-29', rest: false, copied_from: '2026-12-22' }],
  dishes: [
    { item_id: 'D1', name: 'Chicken karahi', sale_unit: 'piece', plates: 60, usage_plates: 1, usage: [{ stock_item_id: 'CH', num: '400', den: '1' }] },
    { item_id: 'D2', name: 'Chicken biryani', sale_unit: 'piece', plates: 40, usage_plates: 40, usage: [{ stock_item_id: 'CH', num: '16000', den: '1' }, { stock_item_id: 'RI', num: '8000', den: '1' }] },
  ],
  left_out: [{ name: 'Seekh platter', sale_unit: 'piece', plates: 12, reason: 'no_recipe' }, { name: 'Lassi', sale_unit: 'piece', plates: 30, reason: 'no_recipe' }],
  items: [CHICKEN, MASALA, TISSUE, OIL, RICE, FOIL], open_lines: [],
  suppliers: [{ supplier_id: 'KT', name: 'Karim Traders', active: true }, { supplier_id: 'BF', name: 'Bilal Foods', active: true }, { supplier_id: 'NS', name: 'Naveed Store', active: true }, { supplier_id: 'OLD', name: 'Old Shop', active: false }],
  ...over,
});

export const order = (order_no: number, over: Partial<PurchaseOrderWire> = {}): PurchaseOrderWire => ({
  order_id: `O${order_no}`, order_no, supplier_id: 'KT', supplier_name: 'Karim Traders', due_date: '2026-12-29', first_due_date: '2026-12-29', version: 1, state: 'sent', late: false, sent_by: 'copy', sent_at: Date.UTC(2026, 11, 28, 11, 2), by_name: 'Hamza', first_sent_at: Date.UTC(2026, 11, 28, 11, 2),
  total_minor: 2_040_000, without_rate: 1, last_seq: 70,
  lines: [
    { order_line_id: `O${order_no}-1`, stock_item_id: 'CH', name: 'Chicken', stock_unit: 'g', qty: 12_000, proposed_qty: 24_000, rate_minor: 170_000, closed_reason: null, pack_qty: null, arrived: 0, rest: 12_000 },
    { order_line_id: `O${order_no}-2`, stock_item_id: 'TI', name: 'Tissue', stock_unit: 'piece', qty: 20, proposed_qty: null, rate_minor: null, closed_reason: null, pack_qty: 10, arrived: 0, rest: 20 },
  ],
  ...over,
});
export const orderPage = (o: PurchaseOrderWire, over: Partial<PurchaseOrderResponse> = {}): PurchaseOrderResponse => ({
  today: TODAY, shop: 'Your restaurant', order: o, replaces_at: null, may_approve: false, deliveries: [],
  versions: [{ version: 1, at: o.sent_at, by_name: o.by_name, by: o.sent_by, waits: o.state === 'waiting', due_date: o.due_date, lines: o.lines.map((l) => ({ order_line_id: l.order_line_id, stock_item_id: l.stock_item_id, name: l.name, stock_unit: l.stock_unit, qty: l.qty, proposed_qty: l.proposed_qty, rate_minor: l.rate_minor })) }],
  ...over,
});
