// 08 v1.4 Part C C2; C§11 task 6 (08c plan P0.4): the bill builders of the 08c hub tests. Real commands over HTTP
// (SetSplits, AddPayment, CloseSplit, SetLineWeight, ReturnToKitchen, CarryOverOrders, ReopenBill) on top of 05's /
// 02b's fixtures (appendOrder, openSeating, dineInTwoRounds, remakeLine). Minimal: each builder returns the ids a
// costing test reads, nothing more. The day change is a raw BusinessDayClosed + the clock to the next local noon +
// openDay, as 05's parkingTwoDays and reopen-bill tests do.
import type { BranchConfig, ConfigItem } from '@pos/events';
import { expect } from 'vitest';
import type { BillView } from '../../../src/billing/queries/bill';
import { noneAdapter } from '../../../src/billing/fiscal/none';
import { registerFiscalAdapter } from '../../../src/billing/fiscal/port';
import type { TestHub } from '../../helpers/test-hub';
import { append, openDay, voidsMenu } from '../../voids/fixtures';
import { appendOrder, dineInTwoRounds, drawerDevice, FX, openSeating, post, remakeLine, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from '../../billing/fixtures';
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

/** Closes the bill in `splits` equal splits (1 = as it stands), each paid exactly in cash, split 1 first. */
export async function closeBill(kit: Kit, bill_ref: BillRef, splits = 1): Promise<{ bill_id: string; closes: Reply[] }> {
  if (splits > 1) ok(await post(kit.hub, kit.cashier, 'set-splits', 'SetSplits', { bill_ref, mode: 'equal', n: splits }), 'SetSplits');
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
export async function dineInBill(kit: Kit, o: { prefix?: string; lines?: number; splits?: number; table_id?: string } = {}): Promise<{ seating_id: string; order_id: string; lines: string[]; bill_id: string; closes: Reply[] }> {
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

/** A takeaway weighed fish line (FX.gram) at cooking, weighed by a real SetLineWeight (LineWeightSet). Not closed. */
export async function weighedKarahi(kit: Kit, o: { prefix?: string; grams?: number } = {}): Promise<{ order_id: string; line: string; grams: number }> {
  const line = `${o.prefix ?? 'WK'}_F`;
  const grams = o.grams ?? 1_250;
  const { order_id } = appendOrder(kit.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.gram }] });
  toStage(kit.hub, order_id, [line], 'cooking');
  ok(await post(kit.hub, kit.manager, 'set-line-weight', 'SetLineWeight', { order_item_id: line, quantity: grams }), 'SetLineWeight');
  return { order_id, line, grams };
}

/**
 * A served karahi returned to the kitchen by a real ReturnToKitchen: both modes add a Rs 0 line with `return_of` =
 * the served line; `remake` (05's remakeLine) also appends ItemReturned, `fix` does not (02b §3.8a). Not closed.
 */
export async function returnedLine(kit: Kit, mode: 'remake' | 'fix', o: { prefix?: string } = {}): Promise<{ order_id: string; served: string; returned: string }> {
  if (mode === 'remake') {
    const r = await remakeLine(kit.hub, { prefix: o.prefix ?? 'RM', by: kit.manager });
    return { order_id: r.order_id, served: r.served, returned: r.remake };
  }
  const served = `${o.prefix ?? 'FX'}_K`;
  const { order_id } = appendOrder(kit.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: served, item_id: FX.piece }] });
  toStage(kit.hub, order_id, [served], 'served');
  const returned = `${served}F`;
  ok(await post(kit.hub, kit.manager, 'return-to-kitchen', 'ReturnToKitchen', { order_item_id: served, return_order_item_id: returned, mode: 'fix' }), 'ReturnToKitchen fix');
  return { order_id, served, returned };
}

/** Day change: a raw BusinessDayClosed, the clock to the next local noon, the next day opened, a fresh manager session (the cashier's kiosk session is kept). */
export function nextDay(kit: Kit): { business_date: string } {
  const day = (kit.hub.deps.state.get() as { business_day: { business_date: string } | null }).business_day;
  if (day === null) throw new Error('nextDay: no open business day');
  append(kit.hub, [{ stream_type: 'hub', stream_id: kit.hub.deps.config.provisioned!.branch_id, event_type: 'BusinessDayClosed', payload: {} }], { actor: STAFF.manager });
  const noon = new Date(`${day.business_date}T12:00:00`);
  noon.setDate(noon.getDate() + 1);
  kit.hub.clock.set(noon.getTime());
  const opened = openDay(kit.hub, { menu: kitMenu(), stock: KIT_STOCK });
  kit.manager = signIn(kit.hub, STAFF.manager);
  return { business_date: opened.business_date };
}

/** A takeaway naan carried over (real CarryOverOrders) and then the day changed: the order stays open, `day_closed_at` NULL. */
export async function carriedOrder(kit: Kit, o: { prefix?: string } = {}): Promise<{ order_id: string; line: string; carried_from: string }> {
  const line = `${o.prefix ?? 'CO'}_N`;
  const { order_id } = appendOrder(kit.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.naan }] });
  const from = kit.hub.deps.db.prepare('SELECT business_date FROM orders WHERE order_id = ?').pluck().get(order_id) as string;
  ok(await post(kit.hub, kit.manager, 'carry-over-orders', 'CarryOverOrders', { order_ids: [order_id], reason_code: 'customer_will_pay_later' }), 'CarryOverOrders');
  nextDay(kit);
  return { order_id, line, carried_from: from };
}

/** A takeaway naan billed on day 1, the day changed, the bill reopened on day 2 (ReopenBill → corrections). */
export async function crossDayReopen(kit: Kit, o: { prefix?: string } = {}): Promise<{ order_id: string; bill_id: string; day1: string; day2: string; reopen: Reply }> {
  const line = `${o.prefix ?? 'XR'}_N`;
  const { order_id } = appendOrder(kit.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.naan }] });
  const { bill_id } = await closeBill(kit, { order_id });
  const day1 = kit.hub.deps.db.prepare('SELECT business_date FROM orders WHERE order_id = ?').pluck().get(order_id) as string;
  const { business_date: day2 } = nextDay(kit);
  const reopen = ok(await post(kit.hub, kit.manager, 'reopen-bill', 'ReopenBill', { bill_id, reason_code: 'price_error' }), 'ReopenBill');
  return { order_id, bill_id, day1, day2, reopen };
}
