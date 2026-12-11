// 08 v1.4 Part C C2; C§11 task 6 (08c plan P0.4): the bill builders of the 08c hub tests. Real commands over HTTP
// (SetSplits, AddPayment, CloseSplit, SetLineWeight, ReturnToKitchen, CarryOverOrders, CountShift, CloseBusinessDay,
// ReopenBill) on top of 05's / 02b's fixtures (appendOrder, openSeating, dineInTwoRounds). Minimal: each builder returns the ids a costing test
// reads, nothing more. The day change is the real Close day (closeBusinessDay) + the clock to the next local noon +
// openDay; a raw BusinessDayClosed only on explicit opt-in (nextDay { raw: true }).
import type { BranchConfig, ConfigItem } from '@pos/events';
import { expect } from 'vitest';
import type { BillView } from '../../../src/billing/queries/bill';
import { noneAdapter } from '../../../src/billing/fiscal/none';
import { registerFiscalAdapter } from '../../../src/billing/fiscal/port';
import { branchConfig, swapBranchConfig } from '../../../src/sync/branch-config-holder';
import type { TestHub } from '../../helpers/test-hub';
import { append, openDay, voidsMenu } from '../../voids/fixtures';
import { appendOrder, dineInTwoRounds, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from '../../billing/fixtures';
import { toStage } from '../../voids/fixtures';

/** The kit's ids on top of FX / VX. */
export const KX = {
  /** a g item on S1, priced per kg, not weighed at the order: a deal's g part takes its grams from the part */
  karahiG: 'I_KARAHI_G',
  /** deal: part DP_KG (250 g of I_KARAHI_G), part DP_NAAN (1 × I_NAAN) */
  gramDeal: 'D_GRILL',
  gramDealParts: ['DP_KG', 'DP_NAAN'] as const,
  /** grams of the g part per deal */
  gramsPerDeal: 250,
} as const;

/** voidsMenu() plus the g item and the deal with a g part (KX). */
export function kitMenu(): BranchConfig {
  const base = voidsMenu();
  const plain = base.items.find((i) => i.item_id === FX.naan)!;
  const karahiG: ConfigItem = { ...plain, item_id: KX.karahiG, name: 'Karahi (kg)', sort_order: 30, sale_unit: 'g', requires_weighing: false, price_minor: 300_000 };
  const deal = base.deals[0]!;
  return {
    ...base,
    items: [...base.items, karahiG],
    deals: [
      ...base.deals,
      {
        ...deal,
        deal_id: KX.gramDeal,
        name: 'Grill combo',
        sort_order: 2,
        price_minor: 90_000,
        parts: [
          { deal_part_id: KX.gramDealParts[0], quantity: KX.gramsPerDeal, sort_order: 0, choices: [{ item_id: KX.karahiG, extra_price_minor: 0, sort_order: 0 }] },
          { deal_part_id: KX.gramDealParts[1], quantity: 1, sort_order: 1, choices: [{ item_id: FX.naan, extra_price_minor: 0, sort_order: 0 }] },
        ],
      },
    ],
  };
}

export const KIT_STOCK = { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 };

export interface Kit {
  hub: TestHub;
  cashier: Who;
  manager: Who;
}

const ok = (r: Reply, what: string): Reply => {
  expect(r.status, `${what}: ${JSON.stringify(r.error)}`).toBe(200);
  return r;
};

/** A billing hub with kitMenu()'s day open, a cashier drawer shift on a kiosk and a manager shift. */
export async function startKit(): Promise<Kit> {
  registerFiscalAdapter(noneAdapter);
  const hub = await startBilling({ open: false });
  openDay(hub, { menu: kitMenu(), stock: KIT_STOCK });
  const cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter kiosk'));
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }), 'OpenShift cashier');
  const manager = signIn(hub, STAFF.manager);
  ok(await post(hub, manager, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: false }), 'OpenShift manager');
  return { hub, cashier, manager };
}

export type BillRef = { seating_id: string } | { order_id: string } | { bill_id: string };

async function billView(kit: Kit, ref: BillRef): Promise<BillView> {
  const [k, v] = Object.entries(ref)[0]!;
  const res = await kit.hub.app.inject({ method: 'GET', url: `/queries/bill?${k}=${v}`, headers: { authorization: `Bearer ${kit.cashier.token}`, 'x-session-token': kit.cashier.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: BillView }).data;
}

/** An item split plan (SetSplits `items`): one entry per split, split_no = index + 1; each line with its units. */
export type ItemSplits = Array<Array<{ order_item_id: string; units: number }>>;

/**
 * Closes the bill, each split paid exactly in cash, split 1 first. `splits`: a number = that many equal splits (1 = as it
 * stands); `{ mode: 'item', splits }` = SetSplits `items` with the given per-split line lists (test 8).
 */
export async function closeBill(kit: Kit, bill_ref: BillRef, splits: number | { mode: 'item'; splits: ItemSplits } = 1): Promise<{ bill_id: string; closes: Reply[] }> {
  if (typeof splits === 'number' && splits > 1) ok(await post(kit.hub, kit.cashier, 'set-splits', 'SetSplits', { bill_ref, mode: 'equal', n: splits }), 'SetSplits');
  if (typeof splits === 'object') {
    const plan = splits.splits.map((lines, i) => ({ split_no: i + 1, lines }));
    ok(await post(kit.hub, kit.cashier, 'set-splits', 'SetSplits', { bill_ref, mode: 'items', splits: plan }), 'SetSplits items');
  }
  const view = await billView(kit, bill_ref);
  const closes: Reply[] = [];
  for (const s of view.splits) {
    const amount = s.totals.as_paid.total_minor;
    ok(await post(kit.hub, kit.cashier, 'add-payment', 'AddPayment', { bill_ref, split_no: s.split_no, mode_id: 'cash', direction: 'in', amount_minor: amount }), 'AddPayment');
    closes.push(ok(await post(kit.hub, kit.cashier, 'close-split', 'CloseSplit', { bill_ref, split_no: s.split_no, expected_total_minor: amount }), 'CloseSplit'));
  }
  const bill_id = closes.flatMap((r) => r.events).find((e) => e.event_type === 'InvoiceIssued')!.stream_id;
  return { bill_id, closes };
}

/** A dine-in bill of one order with `lines` naans (one line each), closed in `splits` equal splits. */
export async function dineInBill(kit: Kit, o: { prefix?: string; lines?: number; splits?: number | { mode: 'item'; splits: ItemSplits }; table_id?: string } = {}): Promise<{ seating_id: string; order_id: string; lines: string[]; bill_id: string; closes: Reply[] }> {
  const p = o.prefix ?? 'DB';
  const seating_id = `SEAT_${p}`;
  openSeating(kit.hub, { table_id: o.table_id ?? VX.tables.T5, seating_id });
  const lines = Array.from({ length: o.lines ?? 2 }, (_, i) => `${p}_N${i + 1}`);
  const { order_id } = appendOrder(kit.hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: lines.map((order_item_id) => ({ order_item_id, item_id: FX.naan })) });
  const closed = await closeBill(kit, { seating_id }, o.splits ?? 1);
  return { seating_id, order_id, lines, ...closed };
}

/** One seating with two orders (02b O1 rounds) on one bill; closed when `close` (default true). */
export async function seatingTwoOrders(kit: Kit, o: { prefix?: string; close?: boolean; splits?: number; table_id?: string } = {}): Promise<{ seating_id: string; order_ids: [string, string]; bill_id: string | null }> {
  const s = dineInTwoRounds(kit.hub, { prefix: o.prefix ?? 'TW', ...(o.table_id === undefined ? {} : { table_id: o.table_id }) });
  const order_ids: [string, string] = [s.rounds[0].order_id, s.rounds[1].order_id];
  if (o.close === false) return { seating_id: s.seating_id, order_ids, bill_id: null };
  const { bill_id } = await closeBill(kit, { seating_id: s.seating_id }, o.splits ?? 1);
  return { seating_id: s.seating_id, order_ids, bill_id };
}

/** A takeaway of the g-part deal × 2: the g part's quantity is 2 × 250 g = 500 g, the naan part's 2. Not closed. */
export function dealX2GramPart(kit: Kit, o: { prefix?: string } = {}): { order_id: string; deal: string; gramPart: string; naanPart: string } {
  const p = o.prefix ?? 'DG';
  const ids = { deal: p, gramPart: `${p}_P1`, naanPart: `${p}_P2` };
  const { order_id } = appendOrder(kit.hub, {
    order_type: 'takeaway',
    placed_by: STAFF.orderTaker,
    lines: [
      { order_item_id: ids.deal, deal_id: KX.gramDeal, quantity: 2 },
      { order_item_id: ids.gramPart, deal_id: KX.gramDeal, deal_part_id: KX.gramDealParts[0], item_id: KX.karahiG, parent_order_item_id: ids.deal },
      { order_item_id: ids.naanPart, deal_id: KX.gramDeal, deal_part_id: KX.gramDealParts[1], item_id: FX.naan, parent_order_item_id: ids.deal },
    ],
  });
  return { order_id, ...ids };
}

/**
 * Part C's "weighed karahi" (C2, test 11): a takeaway line of FX.gram (I_FISH, the fixture menu's only
 * `requires_weighing` g item) at cooking, weighed by a real SetLineWeight (LineWeightSet). Not KX.karahiG, which is a
 * g item not weighed at the order (its grams come from a deal part). Not closed.
 */
export async function weighedGramLine(kit: Kit, o: { prefix?: string; grams?: number } = {}): Promise<{ order_id: string; line: string; grams: number }> {
  const line = `${o.prefix ?? 'WK'}_F`;
  const grams = o.grams ?? 1_250;
  const { order_id } = appendOrder(kit.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.gram }] });
  toStage(kit.hub, order_id, [line], 'cooking');
  ok(await post(kit.hub, kit.manager, 'set-line-weight', 'SetLineWeight', { order_item_id: line, quantity: grams }), 'SetLineWeight');
  return { order_id, line, grams };
}

/**
 * A served line returned to the kitchen by a real ReturnToKitchen: both modes add a Rs 0 line with `return_of` = the
 * served line; `remake` also appends ItemReturned, `fix` does not (02b §3.8a). `served` names the line to return (a
 * weighed line, a remake, a deal's g part, a karahi with a station-less option child, …): it is taken to served first.
 * Without it, a new takeaway karahi (FX.piece) is placed. Not closed.
 */
export async function returnedLine(
  kit: Kit,
  mode: 'remake' | 'fix',
  o: { prefix?: string; served?: { order_id: string; line: string } } = {},
): Promise<{ order_id: string; served: string; returned: string; reply: Reply }> {
  let target = o.served;
  if (target === undefined) {
    const line = `${o.prefix ?? (mode === 'remake' ? 'RM' : 'FX')}_K`;
    const { order_id } = appendOrder(kit.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.piece }] });
    target = { order_id, line };
  }
  toStage(kit.hub, target.order_id, [target.line], 'served');
  const returned = `${target.line}${mode === 'remake' ? 'R' : 'F'}`;
  const reply = ok(await post(kit.hub, kit.manager, 'return-to-kitchen', 'ReturnToKitchen', { order_item_id: target.line, return_order_item_id: returned, mode }), `ReturnToKitchen ${mode}`);
  return { order_id: target.order_id, served: target.line, returned, reply };
}

/** A takeaway karahi with its Raita option child, the child's ItemAdded station-less (synthetic, as 04's servedColdDrink). Not closed. */
export function karahiWithStationlessOption(kit: Kit, o: { prefix?: string } = {}): { order_id: string; item: string; child: string } {
  const p = o.prefix ?? 'KS';
  const ids = { item: `${p}_K`, child: `${p}_R` };
  const { order_id } = appendOrder(kit.hub, {
    order_type: 'takeaway',
    placed_by: STAFF.orderTaker,
    lines: [
      { order_item_id: ids.item, item_id: FX.piece },
      { order_item_id: ids.child, option_id: FX.option, parent_order_item_id: ids.item, item: { station_id: null } },
    ],
  });
  return { order_id, ...ids };
}

const currentDay = (kit: Kit): string => {
  const day = (kit.hub.deps.state.get() as { business_day: { business_date: string } | null }).business_day;
  if (day === null) throw new Error('no open business day');
  return day.business_date;
};

/**
 * A real Close day (05 §6.25 / 01a): every open kit shift counted at its exact expected cash (CountShift), the minimum
 * gap set to 0 (day-close.int.test's noGap), then CloseBusinessDay posted as the manager. Returns the reply (200, or the
 * refusal — the caller checks). Orders still open must be billed or carried first. The next day is not opened: "day D
 * closed, D+1 not opened" can be held.
 */
export async function closeBusinessDay(kit: Kit): Promise<Reply> {
  const config = branchConfig()!;
  swapBranchConfig({ config: { ...config, day_min_gap_hours: 0 }, snapshotHash: 'h'.repeat(64), configVersion: config.config_version, snapshotSchemaVersion: 4, appliedAt: 0 });
  const open = kit.hub.deps.db.prepare(`SELECT shift_id, staff_id, expected_cash_minor FROM shifts WHERE state = 'open' ORDER BY opened_at`).all() as Array<{ shift_id: string; staff_id: string; expected_cash_minor: number }>;
  for (const s of open) {
    const who = s.staff_id === kit.cashier.staffId ? kit.cashier : kit.manager;
    ok(await post(kit.hub, who, 'count-shift', 'CountShift', { shift_id: s.shift_id, counted_minor: s.expected_cash_minor }), 'CountShift');
  }
  return post(kit.hub, kit.manager, 'close-business-day', 'CloseBusinessDay', {});
}

/** After closeBusinessDay: the clock to the next local noon, the day opened (openDay), a fresh manager session, and new shifts where none is open (the cashier's on a new kiosk). */
export async function openNextDay(kit: Kit, closedDate: string): Promise<{ business_date: string }> {
  const noon = new Date(`${closedDate}T12:00:00`);
  noon.setDate(noon.getDate() + 1);
  kit.hub.clock.set(noon.getTime());
  const opened = openDay(kit.hub, { menu: kitMenu(), stock: KIT_STOCK });
  // after a raw close the old shifts are still open: the cashier keeps its kiosk session and drawer shift
  const openShift = (staff: string) => kit.hub.deps.db.prepare(`SELECT 1 FROM shifts WHERE state = 'open' AND staff_id = ?`).get(staff) !== undefined;
  if (!openShift(STAFF.cashier)) {
    kit.cashier = signInOn(kit.hub, STAFF.cashier, drawerDevice(kit.hub, `Counter kiosk ${opened.business_date}`));
    ok(await post(kit.hub, kit.cashier, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }), 'OpenShift cashier');
  }
  kit.manager = signIn(kit.hub, STAFF.manager);
  if (!openShift(STAFF.manager)) ok(await post(kit.hub, kit.manager, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: false }), 'OpenShift manager');
  return { business_date: opened.business_date };
}

/**
 * Day change: the real Close day (closeBusinessDay, must answer 200) then openNextDay. `raw: true` (explicit opt-in)
 * appends a bare BusinessDayClosed instead (no Z, no shift counts), as 05's parkingTwoDays does.
 */
export async function nextDay(kit: Kit, o: { raw?: boolean } = {}): Promise<{ business_date: string; close: Reply | null }> {
  const closed = currentDay(kit);
  let close: Reply | null = null;
  if (o.raw === true) {
    append(kit.hub, [{ stream_type: 'hub', stream_id: kit.hub.deps.config.provisioned!.branch_id, event_type: 'BusinessDayClosed', payload: {} }], { actor: STAFF.manager });
  } else close = ok(await closeBusinessDay(kit), 'CloseBusinessDay');
  const { business_date } = await openNextDay(kit, closed);
  return { business_date, close };
}

/** A takeaway naan carried over (real CarryOverOrders) and then the real Close day + next day: the order stays open, `day_closed_at` NULL. */
export async function carriedOrder(kit: Kit, o: { prefix?: string } = {}): Promise<{ order_id: string; line: string; carried_from: string }> {
  const line = `${o.prefix ?? 'CO'}_N`;
  const { order_id } = appendOrder(kit.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.naan }] });
  const from = kit.hub.deps.db.prepare('SELECT business_date FROM orders WHERE order_id = ?').pluck().get(order_id) as string;
  ok(await post(kit.hub, kit.manager, 'carry-over-orders', 'CarryOverOrders', { order_ids: [order_id], reason_code: 'customer_will_pay_later' }), 'CarryOverOrders');
  await nextDay(kit);
  return { order_id, line, carried_from: from };
}

/** A takeaway naan billed on day 1, the real Close day + next day, the bill reopened on day 2 (ReopenBill → corrections). */
export async function crossDayReopen(kit: Kit, o: { prefix?: string } = {}): Promise<{ order_id: string; bill_id: string; day1: string; day2: string; reopen: Reply }> {
  const line = `${o.prefix ?? 'XR'}_N`;
  const { order_id } = appendOrder(kit.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.naan }] });
  const { bill_id } = await closeBill(kit, { order_id });
  const day1 = kit.hub.deps.db.prepare('SELECT business_date FROM orders WHERE order_id = ?').pluck().get(order_id) as string;
  const { business_date: day2 } = await nextDay(kit);
  const reopen = ok(await post(kit.hub, kit.manager, 'reopen-bill', 'ReopenBill', { bill_id, reason_code: 'price_error' }), 'ReopenBill');
  return { order_id, bill_id, day1, day2, reopen };
}
