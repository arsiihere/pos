// 20 §4, §8 (02b v1.0.78 TP-1, TP-2): the hub's prices by order type. `configForType` in the one place that builds an
// order, so submit, eta-preview, the cart's check bill and the guest's quote agree; what was sent keeps its price.
import { PRICED_TYPES_TEST, typed, typedMenu } from '../helpers/type-prices';
import type { EngineState } from '@pos/engine';
import type { BranchConfig, ItemAddedPayload, SnapshotDelivery } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { guestMenu } from '../../src/guest/menu';
import { quoteCart } from '../../src/guest/quote';
import { priceLine, type CartLine } from '../../src/guest/cart-lines';
import { buildSubmit } from '../../src/orders/build-submit';
import type { BuildSubmitCtx, OrderType, SubmitInput } from '../../src/orders/contracts';
import { priceCartDraft } from '../../src/orders/exports';
import { EtaDraftSchema } from '../../src/orders/queries/eta-preview';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { answer, drawerDevice, openSeating, post, signIn, signInOn, STAFF, startBilling, type Who } from '../billing/fixtures';
import type { BillView } from '../../src/billing/queries/bill';
import { ok, startCustomers, ulid, type CustomersHub } from '../customers/fixtures';
import type { TestHub } from '../helpers/test-hub';
import { FX, openDay } from './fixtures';

const DELIVERY: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 25_000,
  float_max_minor: 200_000,
  areas: [{ area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 }],
  // free above Rs 1,300
  charge_rules: [{ rule_id: 'R1', area_id: null, min_amount_minor: 130_000, max_amount_minor: null, charge_minor: 0 }],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' },
};

const ctx = (config: BranchConfig): BuildSubmitCtx => ({
  now: Date.UTC(2026, 10, 10, 4, 0),
  utc_offset_ms: 18_000_000,
  isAvailable: () => true,
  draws: (id) => ({ sale_unit: config.items.find((i) => i.item_id === id)!.sale_unit, stock_draws: [] }),
  primary_table_id: FX.table,
  follow_up: false,
});
const head = (type: OrderType): Partial<SubmitInput> =>
  type === 'dine_in' ? { table_id: FX.table, seating_id: 'SEAT' } : type === 'parking' ? { parking: { car_number: 'ABC-1', car_type: 'sedan' } as never } : {};
const LINES: SubmitInput['lines'] = [
  // a karahi with a raita (a linked extra) and butter (a plain one), twice
  { order_item_id: 'K', item_id: FX.piece, quantity: 2, options: [{ option_id: FX.option, quantity: 1, order_item_id: 'Kr' }, { option_id: 'O_BUTTER', quantity: 1 }] },
  // the deal, its bread with a surcharge
  { order_item_id: 'D', deal_id: FX.deal, quantity: 1, deal_choices: [{ deal_part_id: FX.dealParts[0], item_id: FX.piece, order_item_id: 'Dk' }, { deal_part_id: FX.dealParts[1], item_id: FX.naan, order_item_id: 'Dn' }] },
  // 750 g of fish, and one that waits for its weight
  { order_item_id: 'F', item_id: FX.gram, quantity: 750 },
  { order_item_id: 'W', item_id: FX.gram },
];
const built = (config: BranchConfig, type: OrderType): Map<string, ItemAddedPayload> =>
  new Map(buildSubmit(config, { order_id: 'O', order_type: type, lines: LINES, ...head(type) } as SubmitInput, ctx(config)).itemAdded.map((l) => [l.order_item_id, l]));

describe('[20 P-3, P-7, P-8, P-9] buildSubmit takes the prices of the order\'s type', () => {
  it.each(PRICED_TYPES_TEST)('%s: items, both kinds of extras, a deal with its surcharge, by weight', (type) => {
    const p = typed(type);
    const l = built(typedMenu(), type);
    expect(l.get('K')).toMatchObject({ price_minor: p.karahi, options: [{ price_minor: p.butter, charge_minor: 2 * p.butter }], line_total_minor: 2 * p.karahi + 2 * p.butter });
    expect(l.get('Kr')).toMatchObject({ price_minor: p.raita, line_total_minor: 2 * p.raita });
    expect(l.get('D')).toMatchObject({ price_minor: p.deal, line_total_minor: p.deal + 2 * p.surcharge });
    expect(l.get('Dn')).toMatchObject({ price_minor: p.naan, extra_price_minor: p.surcharge });
    // the split goes by the type's prices of the dishes and always adds up to the deal (P-9)
    const [k, n] = [l.get('Dk')!.allocated_price_minor!, l.get('Dn')!.allocated_price_minor!];
    expect(k + n).toBe(p.deal + 2 * p.surcharge);
    expect(Math.abs(k - (p.deal * p.karahi) / (p.karahi + 2 * p.naan))).toBeLessThanOrEqual(1);
    expect(l.get('F')).toMatchObject({ price_minor: p.fish, line_total_minor: Math.round((p.fish * 750) / 1_000) });
    expect(l.get('W')).toMatchObject({ price_minor: p.fish, line_total_minor: null });
  });

  it('nothing set for a type: every line as without the key, and the config given is never changed', () => {
    const plain = typedMenu({});
    const only = typedMenu({ delivery: { items: { [FX.piece]: 1 } } });
    const before = structuredClone(only);
    for (const type of PRICED_TYPES_TEST) expect([...built(only, type)].filter(([id]) => type !== 'delivery' || !['K', 'Dk', 'Dn'].includes(id))).toEqual([...built(plain, type)].filter(([id]) => type !== 'delivery' || !['K', 'Dk', 'Dn'].includes(id)));
    expect(only).toEqual(before);
  });
});

describe('[20 P-10, P-11, P-12] orders on a real hub', () => {
  let h: CustomersHub | undefined;
  let hub: TestHub | undefined;
  afterEach(async () => {
    swapBranchConfig(null);
    await h?.hub.close();
    await hub?.close();
    h = hub = undefined;
  });
  const setConfig = (config: BranchConfig) => swapBranchConfig({ ...currentConfigEntry()!, config });
  const row = (db: TestHub['deps']['db'], id: string) => db.prepare('SELECT line_total_minor FROM order_lines WHERE order_item_id = ?').get(id);
  const sumOf = (db: TestHub['deps']['db'], order_id: string) => db.prepare("SELECT SUM(line_total_minor) FROM order_lines WHERE order_id = ? AND sale_unit = 'piece'").pluck().get(order_id);

  it('the four types, each answers with the sum of its dishes: no delivery charge, no dish that waits for its weight', async () => {
    h = await startCustomers();
    h.hub.deps.deliveryBillingReady = () => true;
    openDay(h.hub, { menu: { ...typedMenu(), delivery: DELIVERY }, stock: { [FX.stock]: 100_000 } });
    openSeating(h.hub, { table_id: FX.table, seating_id: 'SEAT', holder_staff_id: 'S_C_WAIT' });
    const contact: Record<string, object> = {
      dine_in: { table_id: FX.table, seating_id: 'SEAT' },
      takeaway: {},
      parking: { parking: { car_number: 'ABC-12', car_type: 'sedan' } },
      delivery: { delivery: { phone: '03001234567', pay_plan: 'cod', area_id: 'A1', address_text: 'House 5' } },
    };
    for (const type of PRICED_TYPES_TEST) {
      const p = typed(type);
      const r = ok(
        await h.call(h.who('S_C_WAIT'), 'SubmitOrder', {
          order_id: ulid(),
          order_type: type,
          ...contact[type],
          lines: [
            { order_item_id: `K_${type}`, item_id: FX.piece, quantity: 1, options: [{ option_id: FX.option, quantity: 1, order_item_id: `R_${type}` }, { option_id: 'O_BUTTER', quantity: 1 }] },
            { order_item_id: `W_${type}`, item_id: FX.gram },
          ],
        }),
      );
      const food = p.karahi + p.butter + p.raita;
      expect([type, r.result!['food_total_minor']]).toEqual([type, food]);
      expect(row(h.hub.deps.db, `K_${type}`)).toMatchObject({ line_total_minor: p.karahi + p.butter });
      // P-10: the charge's own rule looks at the delivery prices: free from Rs 1,300, which the menu price is below
      if (type === 'delivery') expect([food >= 130_000, (r.result!['delivery'] as { charge_minor: number }).charge_minor]).toEqual([true, 0]);
    }
    // below the line the charge is there, and not in the sum
    const small = ok(await h.call(h.who('S_C_WAIT'), 'SubmitOrder', { order_id: ulid(), order_type: 'delivery', ...contact['delivery'], lines: [{ order_item_id: 'N1', item_id: FX.naan, quantity: 1 }] }));
    expect([small.result!['food_total_minor'], (small.result!['delivery'] as { charge_minor: number }).charge_minor]).toEqual([typed('delivery').naan, 25_000]);
  });

  it('prices change in the evening: the sent round, the held one and the late weight keep theirs, the next round is new', async () => {
    hub = await startBilling({ open: false });
    const dine = (fish: number, naan: number): BranchConfig => typedMenu({ dine_in: { items: { [FX.gram]: fish, [FX.naan]: naan } } });
    openDay(hub, { menu: dine(420_000, 3_500), stock: { [FX.stock]: 1_000_000 } });
    const who: Who = signIn(hub, STAFF.manager);
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT', holder_staff_id: STAFF.manager });
    const send = (order_id: string, lines: object[], o: object = {}) => post(hub!, who, 'submit-order', 'SubmitOrder', { order_id, order_type: 'dine_in', table_id: FX.table, seating_id: 'SEAT', lines, ...o });
    expect((await send('R1', [{ order_item_id: 'N1', item_id: FX.naan, quantity: 2 }, { order_item_id: 'F1', item_id: FX.gram }])).result).toMatchObject({ food_total_minor: 7_000 });
    expect((await send('R2', [{ order_item_id: 'N2', item_id: FX.naan, quantity: 2 }], { hold: true, bill_order_id: 'R1' })).status).toBe(200);

    setConfig(dine(500_000, 4_000));
    expect((await send('R3', [{ order_item_id: 'N3', item_id: FX.naan, quantity: 2 }])).result).toMatchObject({ food_total_minor: 8_000 });
    expect((await post(hub, who, 'send-held-order', 'SendHeldOrder', { order_id: 'R2' })).status).toBe(200);
    expect((await post(hub, who, 'set-line-weight', 'SetLineWeight', { order_id: 'R1', order_item_id: 'F1', quantity: 1_000 })).status).toBe(200);
    const db = hub.deps.db;
    expect([sumOf(db, 'R1'), sumOf(db, 'R2'), sumOf(db, 'R3')]).toEqual([7_000, 7_000, 8_000]);
    const weighed = (db.prepare("SELECT payload FROM events WHERE event_type = 'LineWeightSet'").pluck().get() as string) ?? '{}';
    expect(JSON.parse(weighed)).toMatchObject({ line_total_minor: 420_000 });
  });

  it('[20 §6] a part-paid bill, its split and a return after a price change: every number is the price of the order', async () => {
    hub = await startBilling({ open: false });
    const naan = (minor: number) => typedMenu({ takeaway: { items: { [FX.naan]: minor } } });
    openDay(hub, { menu: naan(3_500), stock: { [FX.stock]: 1_000_000 } });
    const desk = signInOn(hub, STAFF.cashier, drawerDevice(hub));
    const boss = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
    const good = <R extends { status: number; error?: unknown }>(r: R): R => (expect(r.status, JSON.stringify(r.error)).toBe(200), r);
    good(await post(hub, desk, 'open-shift', 'OpenShift', { float_minor: 500_000, as_drawer: true }));
    const order_id = ulid();
    good(await post(hub, desk, 'submit-order', 'SubmitOrder', { order_id, order_type: 'takeaway', lines: [{ order_item_id: 'T1', item_id: FX.naan, quantity: 10 }] }));
    const view = async () => {
      const res = await hub!.app.inject({ method: 'GET', url: `/queries/bill?order_id=${order_id}`, headers: { authorization: `Bearer ${desk.token}`, 'x-session-token': desk.sessionToken } });
      return (res.json() as { data: BillView }).data;
    };
    const cash = (v: BillView) => v.totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor!;
    const due = cash(await view());
    const pay = (amount_minor: number, split_no = 1) => post(hub!, desk, 'add-payment', 'AddPayment', { bill_ref: { order_id }, split_no, mode_id: 'cash', direction: 'in', amount_minor });

    setConfig({ ...branchConfig()!, type_prices: naan(9_900).type_prices! });
    expect(cash(await view())).toBe(due);
    good(await post(hub, desk, 'set-splits', 'SetSplits', { bill_ref: { order_id }, mode: 'equal', n: 2 }));
    good(await pay(due / 2));
    setConfig({ ...branchConfig()!, type_prices: naan(1_000).type_prices! });
    good(await post(hub, desk, 'close-split', 'CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: due / 2 }));
    good(await pay(due / 2, 2));
    const closed = good(await post(hub, desk, 'close-split', 'CloseSplit', { bill_ref: { order_id }, split_no: 2, expected_total_minor: due / 2 }));
    const asked = good(await post(hub, desk, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id: closed.result!['invoice_id'], lines: [{ order_item_id: 'T1', units: 1 }], reason_code: 'cold' }));
    const back = good(await answer(hub, boss, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    // half of a naan at Rs 35 stands on this half of the bill: 17.50, in whole rupees 18
    expect([due, back.events.find((e) => e.event_type === 'ItemsReturned')!.payload['credit_minor']]).toEqual([35_000, 1_800]);
  });

  it('[20 P-13] the cart\'s check bill and the guest at the table: the same numbers as the order', async () => {
    hub = await startBilling({ open: false });
    openDay(hub, { menu: typedMenu(), stock: { [FX.stock]: 1_000_000 } });
    const state = hub.deps.state.get() as EngineState;
    for (const type of ['takeaway', 'parking'] as const) {
      const draft = EtaDraftSchema.parse({ order_type: type, ...(type === 'parking' ? { parking: { car_number: 'ABC-12', car_type: 'sedan' } } : {}), lines: [{ key: 'K', item_id: FX.piece, quantity: 1, options: [{ option_id: 'O_BUTTER', quantity: 1 }] }] });
      const r = priceCartDraft(branchConfig()!, draft, { db: hub.deps.db, state, now: hub.clock.branchNow(), utc_offset_ms: 0 });
      expect(r.lines[0]!.base_minor).toBe(typed(type).karahi + typed(type).butter);
    }
    const p = typed('dine_in');
    const menu = guestMenu(branchConfig()!, '2026-11-10');
    expect(menu.items.find((i) => i.item_id === FX.piece)!.price_minor).toBe(p.karahi);
    expect(menu.option_groups.flatMap((g) => g.options).map((o) => o.price_minor)).toEqual([p.raita, p.butter]);
    expect(menu.deals[0]).toMatchObject({ price_minor: p.deal, parts: [{}, { choices: [{ extra_price_minor: p.surcharge }] }] });
    const line: CartLine = { line_id: 'Q', item_id: FX.piece, options: [{ option_id: 'O_BUTTER', quantity: 1 }], deal_choices: [], chips: [], note: '', quantity: 2, wanted_g: null, by: 'M', last: null, units: [], suggested_from: null } as CartLine;
    expect(priceLine({ config: branchConfig()!, state, table_id: FX.table }, line).price_minor).toBe(2 * (p.karahi + p.butter));
    const q = quoteCart({ db: hub.deps.db, config: branchConfig()!, state, table_id: FX.table, now: hub.clock.branchNow(), utc_offset_ms: 0 }, { lines: [line], seating_id: null, business_date: '2026-11-10', config_hash: 'x' });
    expect(q.items.reduce((sum, a) => sum + a.line_total_minor!, 0)).toBe(2 * (p.karahi + p.butter));
  });
});
