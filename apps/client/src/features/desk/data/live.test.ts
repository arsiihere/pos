import { describe, expect, it } from 'vitest';
import type { BillingTransport } from '../../billing/api';
import { liveDesk } from './live';
import { liveFlows } from './flows-live';

// 05 v1.0.43 DU-1 – DU-19 (PHASE 2): the desk's live adapters map lane-05/desk-build's api (05 v1.0.41) as it answers —
// no made-up value; the UI gaps (U-1 – U-4) are derived from what the hub gives, else empty.

type Call = { kind: 'query' | 'command'; path: string; payload?: unknown };

function transport(answers: Record<string, unknown>): { t: BillingTransport; calls: Call[] } {
  const calls: Call[] = [];
  const t: BillingTransport = {
    async query<T>(path: string) {
      calls.push({ kind: 'query', path });
      const key = Object.keys(answers).find((k) => path.startsWith(k));
      return key === undefined ? { ok: false, error: { kind: 'api', status: 404, code: 'NOT_FOUND', details: {} } } : { ok: true, data: answers[key] as T };
    },
    async page<T>(path: string) {
      calls.push({ kind: 'query', path });
      const key = Object.keys(answers).find((k) => path.startsWith(k));
      return { ok: true, data: (key === undefined ? { data: [], next_cursor: null } : answers[key]) as { data: T; next_cursor: string | null } };
    },
    async command<T>(path: string, payload: unknown) {
      calls.push({ kind: 'command', path, payload });
      return { ok: true, data: (answers[`cmd:${path}`] ?? {}) as T };
    },
  };
  return { t, calls };
}

const row = (o: Record<string, unknown>) => ({
  bill_id: 'B7',
  seating_id: 'S7',
  order_id: null,
  identifier: 'T7',
  order_type: 'dine_in',
  state: 'open',
  total_default_minor: 662_400,
  paid_minor: 0,
  due_minor: 662_400,
  open_total_minor: 662_400,
  open_paid_minor: 0,
  check_printed_at: 100,
  opened_at: 50,
  open_minutes: 9,
  flagged: false,
  partly_paid: false,
  has_open_request: false,
  phone_last4: null,
  asked_at: 90,
  block_reasons: [],
  ...o,
});

const view = {
  bill_id: 'B7',
  state: 'open',
  order_type: 'dine_in',
  identifier: 'T7',
  lines: [],
  splits: [{ split_no: 1, state: 'open', plan: null, payments: [{ payment_id: 'P1', mode_id: 'cash', mode_name: 'Cash', direction: 'in', amount_minor: 100, tendered_minor: null, change_minor: 0, has_reference: false, taken_by_name: 'Sana', taken_by_staff_id: 'S' }], totals: {}, balance_minor: 0, invoice: null }],
  currency: { code: 'PKR', exponent: 2 },
  as_of_seq: 1,
  service_charge: { rate_bp: 500, removed: true },
  discount: null,
  totals_default: {},
  totals_by_mode: [{ mode_id: 'cash', class: 'cash', tax_rate_bp: 1600, total_minor: 662_400 }],
  open_requests: [],
  prints: [],
  blocks: [],
  reopen_count: 0,
  check_printed_at: 100,
  buyer: { required: false, threshold_minor: null, waived: false },
};

describe('[05 v1.0.43 DU-2, DU-6] liveDesk', () => {
  it('rows keep the hub fields (DB-11, DB-13); a named seating shows its name, a numbered table none (U-2)', async () => {
    const { t } = transport({ '/queries/open-bills': { bills: [row({}), row({ bill_id: 'BF', seating_id: 'SF', identifier: 'Family 2' })], as_of_seq: 3 } });
    const r = await liveDesk({ transport: t, now: () => 7 }).openBills();
    expect(r.ok && r.data.bills.map((b) => [b.asked_at, b.place_name, b.who_name, b.ready])).toEqual([
      [90, null, null, false],
      [90, 'Family 2', null, false],
    ]);
    expect(r.ok && r.data.read_at).toBe(7);
  });

  // ⚠️ 05 v1.0.50 S2 / S3: no `undo_until` (the 2-minute undo is gone); the bill's `hold` as the hub sends it (none → null)
  it('the bill view takes asked-at from the last rail read; hold and totals_by_mode as the hub sends them; no undo_until', async () => {
    const { t } = transport({ '/queries/open-bills': { bills: [row({})], as_of_seq: 1 }, '/queries/bill': view });
    const desk = liveDesk({ transport: t, now: () => 0 });
    await desk.openBills();
    const b = await desk.bill({ seating_id: 'S7' });
    expect(b.ok && b.data.asked_at).toBe(90);
    expect(b.ok && 'undo_until' in b.data.splits[0]!.payments[0]!).toBe(false);
    expect(b.ok && b.data.hold).toBeNull();
    expect(b.ok && b.data.totals_by_mode).toEqual(view.totals_by_mode);
    expect(b.ok && b.data.returns).toEqual([]);
  });

  it('05 v1.0.46 DB-45 / DU-42: a return names why and who — reason_code kept, the approver as ApprovalFacts (any desk, after a reload)', async () => {
    const ret = { return_id: 'R1', credit_invoice_ref: 'C000001', credit_minor: 168_200, refunds: [{ mode_id: 'cash', amount_minor: 168_200 }], refunded: false, at: 50, reason_code: 'cold', approved_by_name: 'Imran', approved_at: 50, approver_device_name: 'Imran phone' };
    const { t } = transport({ '/queries/bill': { ...view, state: 'closed', returns: [ret, { ...ret, return_id: 'R2', approved_by_name: null, approver_device_name: null }] } });
    const b = await liveDesk({ transport: t, now: () => 0 }).bill({ bill_id: 'B7' });
    const out = b.ok ? (b.data.returns as unknown as Array<Record<string, unknown>>) : [];
    expect(out[0]).toMatchObject({ return_id: 'R1', reason_code: 'cold', approved: { by_name: 'Imran', device_name: 'Imran phone', at: 50 } });
    expect(out[1]).toMatchObject({ return_id: 'R2', reason_code: 'cold', approved: null });
  });

  it('payment modes are the hub list (DB-1); Paid today drops rows with no bill yet (DB-11)', async () => {
    const { t } = transport({
      '/queries/payment-modes': { modes: [{ mode_id: 'ep', kind: 'static_qr' }] }, // ⚠️ 05 v1.0.50 S1: no card_machines
      '/queries/bills-today': { data: { bills: [{ bill_id: 'B1', state: 'paid' }, { bill_id: null, state: 'open' }] }, next_cursor: null },
    });
    const desk = liveDesk({ transport: t, now: () => 0 });
    const m = await desk.paymentModes();
    expect(m.ok && m.data.map((x) => x.mode_id)).toEqual(['ep']);
    const p = await desk.billsToday({ state: 'paid' });
    expect(p.ok && p.data.data.map((x) => x.bill_id)).toEqual(['B1']);
  });
});

describe('[05 v1.0.43 DU-17, DU-19] liveFlows', () => {
  const flows = (t: BillingTransport) => liveFlows({ transport: t, me: () => null, roster: async () => ({ ok: true, data: { staff: [] } }), settings: () => null });

  it('05 v1.0.45 DU-39: an answered request’s time is raised_at + waiting_ms (01d §6.8 my-requests has no answered_at)', async () => {
    const row = { alert_id: 'A7', kind: 'return_items', state: 'approved', close_reason: 'answered', decision: 'approve', answerer_name: 'Imran', raised_at: 1_000_000, waiting_ms: 65_000 };
    const { t } = transport({ '/queries/my-requests': { requests: [row] } });
    const r = await flows(t).request('A7');
    expect(r).toEqual({ ok: true, data: { alert_id: 'A7', kind: 'return_items', state: 'approved', raised_at: 1_000_000, answerer_name: 'Imran', answer_device_name: null, answered_at: 1_065_000 } });
    // a pending request has no answer time
    const { t: t2 } = transport({ '/queries/my-requests': { requests: [{ ...row, state: 'pending', answerer_name: null, waiting_ms: 5_000 }] } });
    expect(((await flows(t2).request('A7')) as { data: { answered_at: number | null } }).data.answered_at).toBeNull();
  });

  it('a cash drop is RecordPettyCash { kind: drop, bag_no } (DB-9)', async () => {
    const { t, calls } = transport({ 'cmd:RecordPettyCash': { entry_id: 'E1', pending: { alert_id: 'A1' } } });
    await flows(t).recordPettyCash({ kind: 'drop', amount_minor: 5_000_000, bag_no: '12' });
    expect(calls.at(-1)).toMatchObject({ kind: 'command', path: 'RecordPettyCash', payload: { kind: 'drop', amount_minor: 5_000_000, bag_no: '12' } });
  });

  it('open drawer sends the hub command OpenCashDrawer (G-17)', async () => {
    const { t, calls } = transport({});
    const r = await flows(t).openCashDrawer({ reason_code: 'check_cash' });
    expect(r).toEqual({ ok: true, data: { opened: true } });
    expect(calls.at(-1)).toMatchObject({ kind: 'command', path: 'OpenCashDrawer', payload: { reason_code: 'check_cash' } });
  });

  it('the refund answer maps payments to refunds (DB-12)', async () => {
    const { t } = transport({ 'cmd:RecordReturnRefund': { return_id: 'R1', payments: [{ payment_id: 'P9', mode_id: 'cash', amount_minor: 168_200 }] } });
    const r = await flows(t).recordReturnRefund({ return_id: 'R1' });
    expect(r).toEqual({ ok: true, data: { return_id: 'R1', refunds: [{ mode_id: 'cash', amount_minor: 168_200 }] } });
  });

  it('no customer-screen bill action without a 05a message (G-18)', () => {
    const { t } = transport({});
    expect(flows(t).showBillOnScreen).toBeUndefined();
  });
});

describe('[05 v1.0.50 QD-13, R3-13] "Bills · my shift" counts bills — the hub\'s shift bills_count, never the payments', () => {
  it('a shift with a part-paid bill (2 payments), a split bill (3 parts) and one cash bill → 3 bills, not 6', async () => {
    const shift = {
      shift_id: 'SH1',
      staff_name: 'Sana',
      state: 'open',
      is_drawer: true,
      opened_at: 0,
      float_minor: 0,
      takings: [
        { mode_id: 'cash', mode_name: 'Cash', payment_class: 'cash', in_minor: 0, out_minor: 0, change_minor: 0, payments_count: 4, by: [] },
        { mode_id: 'card', mode_name: 'Card', payment_class: 'digital', in_minor: 0, out_minor: 0, change_minor: 0, payments_count: 2, by: [] },
      ],
      petty: [],
      open_advances_minor: 0,
      handovers: [],
      counted_minor: null,
      expected_minor: null,
      variance_minor: null,
      bills_count: 3,
    };
    const { t } = transport({ '/queries/shift': shift });
    const r = await liveDesk({ transport: t, now: () => 0 }).shift();
    expect(r.ok && r.data.bills_count).toBe(3);
  });
});
