import type { EngineState } from '@pos/engine';
import { rateBpRates, SnapshotBillingSchema, type BranchConfig } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import type { BillView } from '../../src/billing/queries/bill';
import { hubBilling } from '../../src/billing/defaults';
import { guestBillOf } from '../../src/guest/bill';
import { submitLines, type CartLine } from '../../src/guest/cart-lines';
import { unavailableNow } from '../../src/guest/menu';
import { checkCart, quoteCart } from '../../src/guest/quote';
import { resetPricingCache } from '../../src/billing/pricing';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { configPoller } from '../../src/sync/config-poller';
import { drawerDevice, FX, post, signInOn, STAFF, startBilling, VX, type Reply, type Who } from '../billing/fixtures';
import type { StubConfigCloud } from '../helpers/stub-config-cloud';
import type { TestHub } from '../helpers/test-hub';
import { append, openDay, voidsMenu } from '../voids/fixtures';

// 02q §3.4 (1), §3.7 (T-9): what the popup says is what the bill grows by.

let hub: TestHub;
let manager: Who;
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});
const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

interface Terms {
  tax: boolean;
  inclusive: boolean;
  sc_bp: number;
  cash_bp: number;
  card_bp: number;
  step: number | null;
  /** the service charge is taxed too */
  sc_taxed?: boolean;
}
function menu(t: Terms): BranchConfig {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const base = voidsMenu();
  return {
    ...base,
    tax_enabled: t.tax,
    tax_classes: [{ tax_class_id: 'food', name: 'Tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: base.items.map((i) => ({ ...i, tax_class_id: 'food' })),
    deals: base.deals.map((d) => ({ ...d, tax_class_id: 'food' })),
    billing: SnapshotBillingSchema.parse({
      ...pk.settings,
      service_charge_bp: t.sc_bp,
      service_charge_on: t.sc_bp > 0,
      service_charge_scope: 'every_bill',
      service_charge_tax_profile_id: t.sc_taxed === true ? 'food' : null,
      payment_modes: [
        ...pk.settings.payment_modes.map((m) => ({ ...m, tax_rate_bp: t.cash_bp })),
        { mode_id: 'card', name: 'Card', kind: 'card', payment_class: 'digital', reference_required: false, is_active: true, sort_order: 9, authority_codes: [], tax_rate_bp: t.card_bp },
      ],
      jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, prices_include_tax: t.inclusive, rounding_step_minor: t.step, buyer_id: { ...r.buyer_id, threshold_minor: null } })) },
      tax_profiles: [{ tax_class_id: 'food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Tax', compound: false, rates: rateBpRates(1_600) }] }],
    }),
  };
}
/** the owner changes the settings: applied as the cloud's next snapshot (a bill's prices are read from that history) */
async function setMenu(t: Terms): Promise<void> {
  const cloud = hub.deps.configClient as StubConfigCloud;
  hub.deps.config.provisioned!.confirmed_at = hub.clock.branchNow();
  cloud.respondWithSnapshot({ ...menu(t), config_version: branchConfig()!.config_version + 1 } as unknown as Record<string, unknown>);
  expect((await configPoller(hub.app).pollOnce()).outcome).toBe('applied');
  cloud.next = { kind: 'offline' };
  hub.clock.advance(1_000);
}
async function start(t: Terms, stock: Record<string, number> = {}): Promise<void> {
  resetPricingCache();
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(t), stock: { [FX.stock]: 0, [VX.naanStock]: 0, ...stock } });
  await setMenu(t);
  manager = signInOn(hub, STAFF.manager, drawerDevice(hub));
  ok(await post(hub, manager, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
}
let n = 0;
const line = (o: Partial<CartLine>): CartLine => ({ line_id: `Q${(n += 1)}`, options: [], deal_choices: [], chips: [], note: '', quantity: 1, wanted_g: null, by: 'M', last: null, units: [], suggested_from: null, ...o });
const check = () => ({ db: hub.deps.db, config: branchConfig()!, state: hub.deps.state.get() as EngineState, table_id: VX.tables.T4, now: hub.clock.branchNow(), utc_offset_ms: 0 });
const quote = (lines: CartLine[], seating_id: string | null) =>
  quoteCart(check(), { lines, seating_id, business_date: (hub.deps.state.get() as EngineState).business_day!.business_date, config_hash: currentConfigEntry()!.snapshotHash });
const deal = (): Partial<CartLine> => ({ deal_id: FX.deal, deal_choices: [{ deal_part_id: FX.dealParts[0], item_id: FX.piece, options: [] }, { deal_part_id: FX.dealParts[1], item_id: FX.naan, options: [] }] });

async function totals(seating_id: string): Promise<Map<string, number>> {
  const res = await hub.app.inject({ url: `/queries/bill?seating_id=${seating_id}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
  const view = (res.json() as { data: BillView }).data;
  return new Map(view.totals_by_mode.map((t) => [t.mode_id, t.total_minor!]));
}

describe('02q T-9: the bill grows by the popup’s figure, for each payment mode, ± one rounding step', () => {
  it.each(Array.from({ length: 24 }, (_, i) => i + 1))('random menus, carts and bills, seed %i', async (seed) => {
    let s = seed * 48_271;
    const rnd = (k: number) => (s = (s * 48_271) % 2_147_483_647) % k;
    const pick = <T>(xs: readonly T[]): T => xs[rnd(xs.length)]!;
    const terms = (): Terms => ({ tax: rnd(4) > 0, inclusive: rnd(2) === 0, sc_bp: pick([0, 500, 1_000]), cash_bp: pick([1_600, 1_500]), card_bp: pick([500, 800, 1_600]), step: pick([null, 100, 500]) });
    const first = terms();
    await start(first);
    const seating_id = ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: VX.tables.T4, party_size: 2 })).result!['seating_id'] as string;
    let before = new Map<string, number>();
    // until a bill is open, a new rounding or tax inside / outside counts at once; an open bill keeps what it had
    let terms_now = first;
    let bill_open = false;
    const charged = first.sc_bp > 0; // the first order's, for the whole bill (05 R6-1)
    for (let round = 0; round < 4; round += 1) {
      const lines = Array.from({ length: 1 + rnd(4) }, () =>
        pick([
          () => line({ item_id: FX.naan, quantity: 1 + rnd(9) }),
          () => line({ item_id: FX.piece, quantity: 1 + rnd(3), options: rnd(2) === 0 ? [{ option_id: FX.option, quantity: 1 }] : [] }),
          () => line({ ...deal(), quantity: 1 + rnd(2) }),
          () => line({ item_id: FX.gram, quantity: null, wanted_g: 1000 }),
        ])(),
      );
      const said = quote(lines, seating_id);
      expect([...said.refused]).toEqual([]);
      ok(await post(hub, manager, 'submit-order', 'SubmitOrder', { order_id: hub.deps.ids.next(), order_type: 'dine_in', table_id: VX.tables.T4, seating_id, lines: submitLines(branchConfig()!, lines) }));
      const after = await totals(seating_id);
      // the bill rounds once: its total to the step (without one: a unit each for tax and charge), its service charge to
      // whole rupees, with the tax on it. The rounds before may have been priced with a charge the terms have no more.
      const step = Math.max(terms_now.step ?? 0, 2) + (charged ? 117 : 0);
      for (const t of said.totals) {
        const grew = after.get(t.mode_id)! - (before.get(t.mode_id) ?? 0);
        expect(Math.abs(grew - t.total_minor!), `round ${round} ${t.mode_id}: said ${t.total_minor}, grew ${grew}, ${JSON.stringify(terms_now)}`).toBeLessThanOrEqual(step);
      }
      expect(said.totals.map((t) => t.mode_id).sort()).toEqual([...after.keys()].sort());
      if (!bill_open && charged && rnd(2) === 0) {
        ok(await post(hub, manager, 'remove-service-charge', 'RemoveServiceCharge', { bill_ref: { seating_id }, reason_code: 'customer_request' }));
        bill_open = true;
      }
      if (rnd(3) === 0) {
        const next = terms();
        await setMenu(next);
        if (!bill_open) terms_now = next;
      }
      before = await totals(seating_id);
    }
  });
});

const PLAIN: Terms = { tax: false, inclusive: true, sc_bp: 0, cash_bp: 0, card_bp: 0, step: null };
it.each([['equal', true], ['equal', false], ['none', true], ['none', false]] as const)('T-9: a %s split, one share paid already, tax inside = %s: the bill still grows by the popup’s figure', async (mode, inclusive) => {
  await start({ tax: true, inclusive, sc_bp: 1_000, cash_bp: 1_600, card_bp: 500, step: 100 });
  const seating_id = ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: VX.tables.T4, party_size: 2 })).result!['seating_id'] as string;
  const send = (lines: CartLine[]) => post(hub, manager, 'submit-order', 'SubmitOrder', { order_id: hub.deps.ids.next(), order_type: 'dine_in', table_id: VX.tables.T4, seating_id, lines: submitLines(branchConfig()!, lines) });
  ok(await send([line({ item_id: FX.naan, quantity: 7 }), line({ item_id: FX.piece })]));
  const bill_ref = { seating_id };
  if (mode === 'equal') ok(await post(hub, manager, 'set-splits', 'SetSplits', { bill_ref, mode, n: 2 }));
  // what the first person owes in cash: the hub names it when the amount is not the one it expects
  const pay = (due: number) => post(hub, manager, 'add-payment', 'AddPayment', { bill_ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: Math.min(due, 5_000), expected_due_minor: due, tendered_minor: Math.min(due, 5_000) });
  const first = await pay(1);
  ok(await pay((first.error as unknown as { details: { due_minor: number } }).details.due_minor));
  const before = await totals(seating_id);
  const more = [line({ item_id: FX.naan, quantity: 5 }), line({ item_id: FX.piece, quantity: 2 })];
  const said = quote(more, seating_id);
  ok(await send(more));
  const after = await totals(seating_id);
  for (const t of said.totals) expect(Math.abs(after.get(t.mode_id)! - before.get(t.mode_id)! - t.total_minor!), `${t.mode_id}: ${t.total_minor}`).toBeLessThanOrEqual(217);
});

it('M-4, P4-4: a share paid in cash, the rest by card: on the phone each tax row names its own mode, as at the desk', async () => {
  await start({ tax: true, inclusive: false, sc_bp: 0, cash_bp: 1_600, card_bp: 500, step: 100 });
  const seating_id = ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: VX.tables.T4, party_size: 2 })).result!['seating_id'] as string;
  ok(await post(hub, manager, 'submit-order', 'SubmitOrder', { order_id: hub.deps.ids.next(), order_type: 'dine_in', table_id: VX.tables.T4, seating_id, lines: submitLines(branchConfig()!, [line({ item_id: FX.naan, quantity: 10 })]) }));
  const total = (await totals(seating_id)).get('cash')!;
  ok(await post(hub, manager, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 10_000, expected_due_minor: total, tendered_minor: 10_000 }));
  const res = await hub.app.inject({ url: `/queries/bill?seating_id=${seating_id}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
  const phone = guestBillOf((res.json() as { data: BillView }).data, [{ mode_id: 'card', name: 'Card', payment_class: 'digital' }], null);
  expect(phone.sums[0]!.rows.filter((r) => r.kind === 'tax').map((r) => [r.rate_bp, r.modes])).toEqual([[1_600, ['Cash']], [500, ['Card']]]);

  // QA P8-3, on the page too: a number of an invoice only once all of it is paid
  const v = (res.json() as { data: BillView }).data;
  const numbered = { ...v, splits: v.splits.map((x) => ({ ...x, invoice: { invoice_id: 'V1', invoice_ref: 'A000012', fiscal_number: 'F-99', fiscal_state: null } })) };
  expect(guestBillOf(numbered, [], null)).toMatchObject({ state: 'open', invoices: [], fiscal: [] });
  expect(guestBillOf({ ...numbered, state: 'closed' }, [], null)).toMatchObject({ state: 'paid', invoices: ['A000012'], fiscal: ['F-99'] });
});

it('M-4, QA P8-8: the parts of a deal stand under it, without a price of their own', async () => {
  await start({ tax: true, inclusive: false, sc_bp: 0, cash_bp: 1_600, card_bp: 500, step: 100 });
  const seating_id = ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: VX.tables.T4, party_size: 2 })).result!['seating_id'] as string;
  ok(await post(hub, manager, 'submit-order', 'SubmitOrder', { order_id: hub.deps.ids.next(), order_type: 'dine_in', table_id: VX.tables.T4, seating_id, lines: submitLines(branchConfig()!, [line({ ...deal(), quantity: 2 }), line({ item_id: FX.naan, quantity: 3 })]) }));
  const res = await hub.app.inject({ url: `/queries/bill?seating_id=${seating_id}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
  const v = (res.json() as { data: BillView }).data;
  // the hub keeps two of a deal as two lines, the second a part of the first: on the bill they are one, and so is each dish in them
  const parts = v.lines.filter((l) => l.parent_order_item_id !== null);
  expect(v.lines.filter((l) => parts.some((x) => x.parent_order_item_id === l.order_item_id)).map((l) => l.units)).toEqual([1, 1]);
  const names = [...new Set(parts.map((l) => l.name))];
  expect(names).toHaveLength(2);
  for (const l of parts) if (l.name === names[0]) l.options = [{ ...l.options[0]!, name: 'Hot' }];
  const { lines } = guestBillOf(v, [], null);
  const units = (name: string) => parts.filter((l) => l.name === name).reduce((n, l) => n + l.units, 0);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatchObject({ units: 2, options: [`${units(names[0]!)} ${names[0]} (Hot)`, `${units(names[1]!)} ${names[1]}`] });
  expect(lines[1]!.options).toEqual([]);
  expect(lines.reduce((n, l) => n + l.amount_minor!, 0)).toBe(v.lines.reduce((n, l) => n + l.base_minor, 0));
});

it.each([[500, true], [0, true], [500, false]])('QA P4-20: the phone’s bill, service %i bp, tax inside = %s: its rows add up, and the rounding is only that', async (sc_bp, inclusive) => {
  await start({ tax: true, inclusive, sc_bp, sc_taxed: true, cash_bp: 1_600, card_bp: 500, step: 1_000 });
  const seating_id = ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: VX.tables.T4, party_size: 2 })).result!['seating_id'] as string;
  ok(await post(hub, manager, 'submit-order', 'SubmitOrder', { order_id: hub.deps.ids.next(), order_type: 'dine_in', table_id: VX.tables.T4, seating_id, lines: submitLines(branchConfig()!, [line({ item_id: FX.naan, quantity: 139 })]) }));
  const phone = async () => {
    const res = await hub.app.inject({ url: `/queries/bill?seating_id=${seating_id}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
    return guestBillOf((res.json() as { data: BillView }).data, [{ mode_id: 'cash', name: 'Cash', payment_class: 'cash' }, { mode_id: 'card', name: 'Card', payment_class: 'digital' }], null);
  };
  const open = await phone();
  const total = open.sums[0]!.total_minor;
  ok(await post(hub, manager, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: total, expected_due_minor: total, tendered_minor: total }));
  const res = await post(hub, manager, 'close-split', 'CloseSplit', { bill_ref: { seating_id }, split_no: 1, expected_total_minor: total });
  ok(res);
  const paid = await phone();
  for (const sum of [...open.sums, ...paid.sums]) {
    const of = (kind: string) => sum.rows.find((r) => r.kind === kind);
    expect(sum.rows.filter((r) => !r.included).reduce((n, r) => n + r.minor, 0)).toBe(sum.total_minor);
    expect(Math.abs(of('rounding')?.minor ?? 0), JSON.stringify(sum.rows)).toBeLessThanOrEqual(600); // half of Rs 10, and a rupee
    expect(of('tax')).toMatchObject({ included: inclusive });
    // Rs 4,170: 5 % of it is 208.50, with the tax that is in it
    if (inclusive) expect(Math.abs((of('service')?.minor ?? 0) - (417_000 * sc_bp) / 10_000)).toBeLessThanOrEqual(100);
  }
});

it('a paid table orders again: a new bill, priced as of now, not as the closed one', async () => {
  await start({ tax: true, inclusive: false, sc_bp: 1_000, cash_bp: 1_600, card_bp: 500, step: 100 });
  const seating_id = ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: VX.tables.T4, party_size: 2 })).result!['seating_id'] as string;
  const naan = line({ item_id: FX.naan, quantity: 10 }); // Rs 300
  const send = () => post(hub, manager, 'submit-order', 'SubmitOrder', { order_id: hub.deps.ids.next(), order_type: 'dine_in', table_id: VX.tables.T4, seating_id, lines: submitLines(branchConfig()!, [naan]) });
  const cash = () => quote([naan], seating_id).totals.find((t) => t.mode_id === 'cash')!.total_minor;
  ok(await send());
  expect(cash()).toBe(30_000 * 1.16 + 3_000);
  await setMenu({ tax: true, inclusive: false, sc_bp: 0, cash_bp: 1_000, card_bp: 500, step: 100 });
  expect(cash()).toBe(30_000 * 1.16 + 3_000); // this bill keeps its first order's
  const total = (await totals(seating_id)).get('cash')!;
  ok(await post(hub, manager, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: total, expected_due_minor: total, tendered_minor: total }));
  ok(await post(hub, manager, 'close-split', 'CloseSplit', { bill_ref: { seating_id }, split_no: 1, expected_total_minor: total }));
  expect(cash()).toBe(30_000 * 1.1); // tax 10 %, no charge
});

describe('02q §3.4 (1): refusals name their line; the others go on', () => {
  it('off, gone from the menu, a deal whose part is off', async () => {
    await start(PLAIN);
    append(hub, [{ stream_type: 'stock', stream_id: FX.naan, event_type: 'ItemMadeUnavailable', payload: { item_id: FX.naan } }], { actor: STAFF.manager });
    const [a, b, c, d] = [line({ item_id: FX.naan }), line({ item_id: 'I_OLD' }), line(deal()), line({ item_id: FX.piece })];
    const r = checkCart(check(), [a, b, c, d]);
    expect(Object.fromEntries(r.refused)).toEqual({ [a.line_id]: { why: 'off' }, [b.line_id]: { why: 'gone' }, [c.line_id]: { why: 'off' } });
    expect(r.items.map((i) => i.item_id)).toEqual([FX.piece]);
  });

  it('fewer left than asked for: refused with how many are left; what an earlier line takes is not there for a later one (C-5)', async () => {
    await start(PLAIN, { [FX.stock]: 1_500 }); // 500 g a karahi: 3 left
    const base = branchConfig()!;
    swapBranchConfig({ ...currentConfigEntry()!, config: { ...base, items: base.items.map((i) => (i.item_id === FX.piece ? { ...i, out_of_stock_behaviour: 'sold_out' as const } : i)) } });
    const [two, nine] = [line({ item_id: FX.piece, quantity: 2 }), line({ item_id: FX.piece, quantity: 9, note: 'b' })];
    expect([...checkCart(check(), [two]).refused]).toEqual([]);
    expect([...checkCart(check(), [nine]).refused]).toEqual([[nine.line_id, { why: 'sold_out', left: 3 }]]);
    expect([...checkCart(check(), [two, nine]).refused]).toEqual([[nine.line_id, { why: 'sold_out', left: 1 }]]);
  });

  it('a refused line takes nothing: the next one still gets its dish; "left" only counts the dish itself', async () => {
    await start(PLAIN, { [FX.stock]: 1_500 }); // 3 karahi
    const base = branchConfig()!;
    swapBranchConfig({ ...currentConfigEntry()!, config: { ...base, items: base.items.map((i) => (i.item_id === FX.piece ? { ...i, out_of_stock_behaviour: 'sold_out' as const } : i)) } });
    const [nine, one] = [line({ item_id: FX.piece, quantity: 9 }), line({ item_id: FX.piece, note: 'b' })];
    expect([...checkCart(check(), [nine, one]).refused]).toEqual([[nine.line_id, { why: 'sold_out', left: 3 }]]);
    const deals = line({ ...deal(), quantity: 4 });
    expect([...checkCart(check(), [deals]).refused]).toEqual([[deals.line_id, { why: 'sold_out' }]]);
  });

  it('QA P5-12: a deal without one of its dishes gives the same reason on the menu and in the popup', async () => {
    await start(PLAIN);
    const l = line(deal());
    const base = branchConfig()!;
    const why = () => [unavailableNow(hub.deps.db, hub.deps.state.get() as EngineState, branchConfig()!, hub.clock.branchNow(), 0).get(l.deal_id!), checkCart(check(), [l]).refused.get(l.line_id)?.why];
    const parts = base.deals.find((d) => d.deal_id === l.deal_id)!.parts;
    expect(why()).toEqual([undefined, undefined]);
    for (const c of parts[0]!.choices) hub.deps.db.prepare('INSERT INTO item_availability (item_id, is_available, changed_at, changed_by) VALUES (?, 0, 0, ?)').run(c.item_id, 'S');
    expect(why()).toEqual(['off', 'off']);
  });

  it('an option that was switched off is "not now", not "no longer on the menu"', async () => {
    await start(PLAIN);
    const l = line({ item_id: FX.piece, options: [{ option_id: 'O_GONE', quantity: 1 }] });
    expect(checkCart(check(), [l]).refused.get(l.line_id)?.why).toBe('off');
  });

  it('the hash: the same cart, the same hash; another quantity, menu or price, another one', async () => {
    await start(PLAIN);
    const a = line({ item_id: FX.naan, quantity: 2 });
    const h = quote([a], null).quote_hash;
    expect(quote([a], null).quote_hash).toBe(h);
    expect(quote([{ ...a, quantity: 3 }], null).quote_hash).not.toBe(h);
    await setMenu(PLAIN);
    expect(quote([a], null).quote_hash).not.toBe(h);
  });
});
