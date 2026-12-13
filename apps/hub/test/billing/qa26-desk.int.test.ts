// 05 v1.0.91 QA26 desk (lane desk-qa26; docs/reviews/00-qa26.md, lead rulings 13 Dec):
//   QA26-1  an item split names every live unit — a comped (Rs 0) line, a part-comped line, a deal's parts and an option
//           child included — and the hub accepts it; the bill view says which line a deal part / option child goes with
//   QA26-11 a takeaway of counter items only is "ready now" on the open-bills row by THE rule of its slip and receipt
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { resetPricingCache } from '../../src/billing/pricing';
import type { EngineState } from '@pos/engine';
import { counterOnlyOrders } from '../../src/print/render/ready-at';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { dealX2, openDay, optionChildOrder, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, compedLine, billingDirectory, drawerDevice, FX, openSeating, post, signInOn, STAFF, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;
let manager: Who;

beforeEach(() => {
  registerFiscalAdapter(noneAdapter);
  resetPricingCache();
});
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

const PAYE = 'I_PAYE';
const HALWA = 'I_HALWA';
const KHEER = 'I_KHEER';

/** The QA kit: Cash 16 %, Card · HBL 5 %, service charge 5 % (taxed as food), Re 1 nearest on every class. */
function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const card = { mode_id: 'card', name: 'Card · HBL', kind: 'card' as const, payment_class: 'digital' as const, reference_required: false, is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 };
  return {
    ...pk.settings,
    payment_modes: [{ ...cash, tax_rate_bp: 1_600 }, card],
    service_charge_on: true,
    service_charge_scope: 'every_bill',
    service_charge_bp: 500,
    service_charge_tax_profile_id: 'tc-food',
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { ...r.buyer_id, threshold_minor: null }, rounding_step_minor: 100, rounding_mode: 'nearest' as const, rounding_applies_to: 'all' as const })) },
    tax_profiles: [{ tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }] }],
  } as SnapshotBilling;
}

/** voidsMenu + Paye Rs 650 and Halwa Puri Rs 450 (QA23's T7) */
function menu(): BranchConfig {
  const m = voidsMenu();
  const naan = m.items.find((i) => i.item_id === FX.naan)!;
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: [
      ...m.items.map((i) => ({ ...i, tax_class_id: 'tc-food' })),
      { ...naan, item_id: PAYE, name: 'Paye', price_minor: 65_000, sort_order: 40, tax_class_id: 'tc-food' },
      { ...naan, item_id: HALWA, name: 'Halwa Puri', price_minor: 45_000, sort_order: 41, tax_class_id: 'tc-food' },
      // ⚠️ QA24-14: Kheer on the second station (the test marks it a counter: "Ready at once")
      { ...naan, item_id: KHEER, name: 'Kheer', price_minor: 30_000, sort_order: 42, tax_class_id: 'tc-food', station_id: FX.zoneStation },
    ],
    billing: billingDoc(),
    day_min_gap_hours: 0,
  };
}

async function start(): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000 } });
  cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter 1'));
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 1_000_000, as_drawer: true }));
  manager = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
async function get<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}

/** T7: Paye + Halwa Puri on a seated table */
function t7(seating_id = 'SEAT_T7', table_id: string = VX.tables.T7): { seating_id: string; paye: string; halwa: string } {
  openSeating(hub, { table_id, seating_id });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `${seating_id}_P`, item_id: PAYE }, { order_item_id: `${seating_id}_H`, item_id: HALWA }] });
  return { seating_id, paye: `${seating_id}_P`, halwa: `${seating_id}_H` };
}
function markCounter(station_id: string): void {
  const e = currentConfigEntry()!;
  swapBranchConfig({ ...e, config: { ...e.config, stations: e.config.stations.map((s) => (s.station_id === station_id ? { ...s, is_counter: true } : s)) } });
}

type Line = { order_item_id: string; units: number; base_minor: number; tags: string[]; parent_order_item_id: string | null };
const linesOf = async (q: string) => (await get<{ lines: Line[] }>(cashier, `/queries/bill?${q}`)).lines;
const items = (ref: Record<string, string>, plan: Array<Array<[string, number]>>) =>
  post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: ref, mode: 'items', splits: plan.map((ls, i) => ({ split_no: i + 1, lines: ls.map(([order_item_id, units]) => ({ order_item_id, units })) })) });

describe('[05 v1.0.91 QA26-1] an item split places every live unit, a comped (Rs 0) line included, and the hub accepts it', () => {
  it('QA26 T6: Paye comped (Rs 0) + Halwa Puri: the plan without the comped line is refused units_missing (the QA\'s 422); with it on either person, accepted', async () => {
    await start();
    const { seating_id, paye, halwa } = t7('SEAT_T6Q', VX.tables.T6);
    const naan = 'SEAT_T6Q_N';
    appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: naan, item_id: FX.naan }] });
    const comp = ok(await post(hub, manager, 'comp-line', 'CompLine', { order_item_id: paye, units: 1, reason_code: 'quality' }));
    if ((comp.result as { pending?: unknown } | null)?.pending === true) ok(await answer(hub, manager, (comp.result as { alert_id: string }).alert_id, 'approve'));
    const lines = await linesOf(`seating_id=${seating_id}`);
    const p = lines.find((l) => l.order_item_id === paye)!;
    expect([p.base_minor, p.tags.includes('comp')], 'the comped line is on the bill at Rs 0').toEqual([0, true]);
    // the QA's request: every line but the comped one placed → 422 units_missing naming it (the counter showed nothing)
    const refused = await items({ seating_id }, [[[halwa, 1]], [[naan, 1]]]);
    expect(refused.error).toEqual({ code: 'BILL_SPLIT_INVALID', details: { reason: 'units_missing', order_item_id: paye } });
    // the dialog's plan: the comped line placed with a person → accepted, Rs 0 more on that person
    const r = ok(await items({ seating_id }, [[[halwa, 1]], [[naan, 1], [paye, 1]]]));
    const splits = (r.result as { splits: Array<{ split_no: number; totals: { cash: { total_minor: number } } }> }).splits;
    expect(splits.map((s) => s.split_no)).toEqual([1, 2]);
    const naanOnly = ok(await items({ seating_id }, [[[halwa, 1], [paye, 1]], [[naan, 1]]]));
    const again = (naanOnly.result as { splits: Array<{ totals: { cash: { total_minor: number } } }> }).splits;
    expect(again[1]!.totals.cash.total_minor, 'the comped line adds nothing to its person (naan alone = naan + the comped Paye)').toBe(splits[1]!.totals.cash.total_minor);
  });

  it('a part-comped line (3 naan, 1 comped): its units go 2 + 1 over two people and the hub accepts it', async () => {
    await start();
    const { order_id, line } = compedLine(hub, { prefix: 'Q26C' });
    const l = (await linesOf(`order_id=${order_id}`)).find((x) => x.order_item_id === line)!;
    expect([l.units, l.tags.includes('comp'), l.base_minor > 0]).toEqual([3, true, true]);
    ok(await items({ order_id }, [[[line, 2]], [[line, 1]]]));
  });

  it('a deal\'s parts and an option child name the line they go with (parent_order_item_id); placed with it the hub accepts, apart it refuses', async () => {
    await start();
    const deal = dealX2(hub, { prefix: 'Q26D' });
    const dl = await linesOf(`order_id=${deal.order_id}`);
    const parentOf = new Map(dl.map((x) => [x.order_item_id, x.parent_order_item_id]));
    expect([parentOf.get(deal.deal), parentOf.get(deal.karahiPart), parentOf.get(deal.naanPart)]).toEqual([null, deal.deal, deal.deal]);
    const u = (id: string) => dl.find((x) => x.order_item_id === id)!.units;
    const apart = await items({ order_id: deal.order_id }, [[[deal.deal, u(deal.deal)], [deal.karahiPart, u(deal.karahiPart)]], [[deal.naanPart, u(deal.naanPart)]]]);
    expect(apart.error?.code, 'a part apart from its deal').toBe('BILL_SPLIT_INVALID');
    const opt = optionChildOrder(hub, { prefix: 'Q26O' });
    const ol = await linesOf(`order_id=${opt.order_id}`);
    expect(ol.find((x) => x.order_item_id === opt.child)!.parent_order_item_id).toBe(opt.item);
    expect(ol.find((x) => x.order_item_id === opt.item)!.parent_order_item_id).toBeNull();
  });
});

describe('[05 v1.0.91 QA26-11] a pay-later token of counter items only is ready now on the open-bills row — the slip\'s and the receipt\'s rule', () => {
  type Row = { order_id: string | null; order_type: string; asked_at: number | null; ready_now?: true };
  it('Kheer alone → ready_now; Kheer + Paye → absent; dine-in → absent; before the station is a counter → absent; = counterOnlyOrders', async () => {
    await start();
    const kheer = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'Q26_K', item_id: KHEER }] });
    const mixed = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'Q26_MK', item_id: KHEER }, { order_item_id: 'Q26_MP', item_id: PAYE }] });
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_Q26K' });
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_Q26K', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'Q26_DK', item_id: KHEER }] });
    const rows = async () => (await get<{ bills: Row[] }>(cashier, '/queries/open-bills')).bills;
    const of = (rs: Row[], id: string) => rs.find((r) => r.order_id === id)!;
    expect(of(await rows(), kheer.order_id).ready_now, 'no counter station yet').toBeUndefined();
    markCounter(FX.zoneStation);
    const rs = await rows();
    expect(of(rs, kheer.order_id).ready_now, 'QA26-11: Kheer alone').toBe(true);
    expect(of(rs, kheer.order_id).asked_at, 'still not asked (no bag ready): a pay-later token').toBeNull();
    expect(of(rs, mixed.order_id).ready_now, 'a kitchen line').toBeUndefined();
    expect(rs.filter((r) => r.order_type === 'dine_in').every((r) => r.ready_now === undefined), 'dine-in never').toBe(true);
    const state = hub.deps.state.get() as EngineState;
    for (const o of [kheer, mixed]) expect(of(rs, o.order_id).ready_now === true, `slip ${o.order_id}`).toBe(counterOnlyOrders(state, branchConfig()!, [o.order_id]));
  });
});
