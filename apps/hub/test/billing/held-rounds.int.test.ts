// ⚠️ 02b v1.0.38 S6b / 03a v1.2.14 / 05 v1.0.53 S6b (lead 2026-12-01, QA4 R4-4 and R4-25 "T14 listed twice"): a round
// held on the tablet for an EXISTING open bill goes to the hub as HELD lines on that bill. QA's steps on the real hub:
// Owais holds Round 2 on T14 (Paye) → the desk sees T14 with the held Paye in its total → Paid fires the Paye with
// "PAID" → a held round can never join the paid T14 (no second open bill) and Send is refused → T14 is one bill.
// (The fixture menu's prices stand in for QA's Rs 2,777 + Rs 650; the assertions are on the same relations.)
import type { EngineState } from '@pos/engine';
import { SnapshotBillingSchema, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { renderJob } from '../../src/print/render/jobs';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, startBilling, VX, voidsPost, type Reply, type Who } from './fixtures';

let hub: TestHub;
let desk: Who;
let tablet: Who;

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  return SnapshotBillingSchema.parse({ ...pk.settings, payment_modes: [cash], jurisdiction: pk.jurisdiction, tax_profiles: [] });
}
const menu = (): BranchConfig => ({ ...voidsMenu(), billing: billingDoc() });

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  desk = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
  ok(await post(hub, desk, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  tablet = signIn(hub, STAFF.manager);
}

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
async function read<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}
const engineLine = (id: string) => (hub.deps.state.get() as EngineState).lines[id]!;
type View = { bill_id: string | null; state: string; lines: Array<{ order_item_id: string; tags: string[] }>; totals_by_mode: Array<{ mode_id: string; total_minor: number }> };
const cashTotal = (v: View) => v.totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor;
const holdRound = (order_id: string, seating_id: string, line: string) =>
  post(hub, tablet, 'submit-order', 'SubmitOrder', { order_id, order_type: 'dine_in', table_id: VX.tables.T5, seating_id, hold: true, lines: [{ order_item_id: line, item_id: FX.naan, quantity: 1 }] });
const ticketText = (order_id: string): string => {
  const ticket_id = hub.deps.db.prepare('SELECT ticket_id FROM tickets WHERE order_id = ? ORDER BY fired_at DESC LIMIT 1').pluck().get(order_id) as string;
  const doc = renderJob({ db: hub.deps.db, state: hub.deps.state.get() as EngineState, now: hub.clock.branchNow(), utc_offset_ms: 0, width_cols: 48 }, { kind: 'kitchen', ticket_id, is_reprint: false })!;
  return doc.blocks.map((b) => ('text' in b ? b.text : '')).join('\n');
};

/** T14 with its first round (Karahi) on the floor; the round-1 bill total. */
async function t14(): Promise<{ seating_id: string; first: string; round1: number }> {
  const seating_id = 'SEAT_T14';
  openSeating(hub, { table_id: VX.tables.T5, seating_id });
  const first = appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'KARAHI_1', item_id: FX.piece, quantity: 2 }] }).order_id;
  return { seating_id, first, round1: cashTotal(await read<View>(desk, `/queries/bill?seating_id=${seating_id}`)) };
}

describe('[02b v1.0.38 S6b; 03a v1.2.14; 05 v1.0.53 S6b] a held round is on the bill, not in the kitchen', () => {
  it('QA R4-4: Owais holds Round 2 on T14 (Paye) → the desk sees it held in the total → Paid fires it "PAID" → a held round can\'t join the paid T14, Send refused → T14 one bill', async () => {
    await start();
    const t = await t14();

    // Round 2 held: on the bill (tag `held`), in the total, never planned or fired
    const held = ok(await holdRound('ROUND_2', t.seating_id, 'PAYE'));
    expect(held.events.map((e) => e.event_type).slice(0, 3)).toEqual(['OrderPlaced', 'OrderHeld', 'ItemAdded']);
    expect(engineLine('PAYE').fire_ms).toBeNull();
    expect(engineLine('PAYE').fired_at).toBeNull();
    const v = await read<View>(desk, `/queries/bill?seating_id=${t.seating_id}`);
    expect(v.lines.find((l) => l.order_item_id === 'PAYE')!.tags).toContain('held');
    expect(v.lines.find((l) => l.order_item_id === 'KARAHI_1')!.tags).not.toContain('held');
    const total = cashTotal(v);
    expect(total).toBeGreaterThan(t.round1);
    // one open bill for T14 on the desk
    const rows = (await read<{ bills: Array<{ seating_id: string | null }> }>(desk, '/queries/open-bills')).bills.filter((r) => r.seating_id === t.seating_id);
    expect(rows).toHaveLength(1);

    // Paid (the raw money commands: no test send-to-kitchen first): the held Paye fires with the rest, "PAID"
    const paid = ok(await voidsPost(hub, desk, 'add-payment', 'AddPayment', { bill_ref: { seating_id: t.seating_id }, split_no: 1, direction: 'in', mode_id: 'cash', amount_minor: total, expected_due_minor: total }));
    const fired = paid.events.filter((e) => e.event_type === 'FireDispatched').map((e) => e.payload as { order_item_ids: string[]; paid?: boolean });
    expect(fired.flatMap((f) => f.order_item_ids)).toContain('PAYE');
    expect(fired.every((f) => f.paid === true)).toBe(true);
    expect(engineLine('PAYE').fired_at).not.toBeNull();
    expect(ticketText('ROUND_2')).toContain('PAID');
    const bill_id = paid.result!['bill_id'] as string;
    ok(await voidsPost(hub, desk, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: total }));
    const closed = await read<View>(desk, `/queries/bill?bill_id=${bill_id}`);
    expect(closed.state).toBe('closed');
    expect(closed.lines.flatMap((l) => l.tags)).not.toContain('held');

    // a held round can never join the paid T14 — no second open bill; Send on the paid round is refused
    const late = await holdRound('ROUND_3', t.seating_id, 'PAYE_2');
    expect([late.status, late.error?.code, late.error?.details['state']]).toEqual([409, 'BILL_NOT_OPEN', 'closed']);
    const send = await post(hub, tablet, 'send-held-order', 'SendHeldOrder', { order_id: 'ROUND_2' });
    expect([send.status, send.error?.code]).toEqual([409, 'BILL_NOT_OPEN']);
    expect((await read<{ bills: Array<{ seating_id: string | null }> }>(desk, '/queries/open-bills')).bills.filter((r) => r.seating_id === t.seating_id)).toEqual([]);

    // day close lists T14 once (R4-25)
    const today = await read<{ bills: Array<{ bill_id: string | null; seating_id: string | null }> }>(desk, '/queries/bills-today?state=all');
    expect(today.bills.filter((r) => r.seating_id === t.seating_id || r.bill_id === bill_id)).toHaveLength(1);
  });

  it('Send on a held round: HeldOrderSent, the engine plans it, the tag goes; a second Send is a no-op', async () => {
    await start();
    const t = await t14();
    ok(await holdRound('ROUND_2', t.seating_id, 'PAYE'));
    const sent = ok(await post(hub, desk, 'send-held-order', 'SendHeldOrder', { order_id: 'ROUND_2' }));
    expect(sent.events.map((e) => e.event_type)).toEqual(['HeldOrderSent']);
    expect(engineLine('PAYE').fire_ms).not.toBeNull();
    const v = await read<View>(desk, `/queries/bill?seating_id=${t.seating_id}`);
    expect(v.lines.find((l) => l.order_item_id === 'PAYE')!.tags).not.toContain('held');
    const again = ok(await post(hub, desk, 'send-held-order', 'SendHeldOrder', { order_id: 'ROUND_2' }));
    expect(again.events).toEqual([]);
    expect(again.result).toEqual({ order_id: 'ROUND_2', sent: false });
  });

  it('no bill yet → the round stays a device draft: hold on a table with no order is 409 BILL_NOT_OPEN state none; takeaway hold is a 400', async () => {
    await start();
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_EMPTY' });
    const r = await holdRound('R_EMPTY', 'SEAT_EMPTY', 'X1');
    expect([r.status, r.error?.code, r.error?.details['state']]).toEqual([409, 'BILL_NOT_OPEN', 'none']);
    const tk = await post(hub, tablet, 'submit-order', 'SubmitOrder', { order_id: 'TK1', order_type: 'takeaway', hold: true, lines: [{ order_item_id: 'TK1_N', item_id: FX.naan, quantity: 1 }] });
    expect([tk.status, tk.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
  });
});
