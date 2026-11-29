import { billingApi, type BillingTransport } from '../../billing/api';
import type { BillView, OpenBillRow, ShiftView } from '../../billing/contracts';
import { FIXTURE_MODES } from './fixture';
import type { DeskBill, DeskData, DeskRow, DeskShift, HubResult, PaymentModeRow } from './types';

// PHASE 1 (05 v1.0.42): the desk on today's hub. Every endpoint that exists goes to the hub through the shell's one
// transport (billing/api.ts, unchanged); the 05 v1.0.41 fields and endpoints lane-05/desk-build adds come from the
// FIXTURE defaults below, each marked with its DB row. PHASE 2 replaces this file with desk-build's api.

export interface HybridDeps {
  transport: BillingTransport;
  /** the branch's active payment modes (billing config snapshot, BillScreen's `activeModes`) */
  modes: () => ReadonlyArray<{ mode_id: string; name: string; kind: string; payment_class: 'cash' | 'digital'; reference_required: boolean }>;
  /** page time */
  now: () => number;
  /** the customer display channel (05a CD-1 `pay_qr`); absent = no display */
  display?: (msg: unknown) => void;
}

/** FIXTURE (DB-2): the tax rate a mode would carry — cash 16 %, digital 5 % (the owner's pilot values) */
const RATE_BY_CLASS = { cash: 1600, digital: 500 } as const;

const asRow = (r: OpenBillRow): DeskRow => ({
  ...r,
  asked_at: r.check_printed_at, // FIXTURE DB-13: today's hub has no asked_at; the check-bill time stands in
  block_reasons: [], // FIXTURE DB-13
  phone_last4: null, // FIXTURE DB-11
  who_name: null, // UI gap U-1
  place_name: null, // UI gap U-2
  ready: false, // UI gap U-3
  approved: false,
});

function asBill(v: BillView, modes: PaymentModeRow[]): DeskBill {
  const open = v.splits.find((s) => s.state === 'open') ?? v.splits[0];
  const paid = (open?.payments ?? []).reduce((a, p) => a + (p.direction === 'in' ? p.amount_minor - p.change_minor : -p.amount_minor), 0);
  return {
    ...v,
    splits: v.splits.map((s) => ({ ...s, payments: s.payments.map((p) => ({ ...p, undo_until: null, reference: null })) })), // FIXTURE DB-19
    // FIXTURE DB-2 (4): from today's cash / digital totals of the open split
    totals_by_mode: modes.map((m) => ({
      mode_id: m.mode_id,
      class: m.payment_class,
      tax_rate_bp: m.tax_rate_bp,
      total_minor: open === undefined ? null : Math.max(0, (m.payment_class === 'cash' ? open.totals.cash : open.totals.digital).total_minor - paid),
    })),
    returns: [], // FIXTURE DB-12
    asked_at: v.check_printed_at, // FIXTURE DB-13
    waiter_name: null, // UI gap U-1
    place_name: null, // UI gap U-2
  };
}

function asShift(s: ShiftView): DeskShift {
  return {
    ...s,
    drawer_held_by: null, // FIXTURE DB-20 (the hub's SHIFT_NOT_OPEN { reason: 'drawer_of_other' } still shows the banner)
    limits: { petty_cash_limit_minor: 500_000, advance_daily_cap_minor: 500_000, drawer_drop_limit_minor: 10_000_000 }, // FIXTURE DB-20
    drop_prompt: false, // FIXTURE DB-9
    unverified: { count: 0, amount_minor: 0 }, // FIXTURE DB-4
    bills_count: s.takings.reduce((a, t) => a + t.payments_count, 0), // UI gap U-4: payments, not bills
  };
}

const empty = <T>(data: T): Promise<HubResult<T>> => Promise.resolve({ ok: true, data });
const missing = <T>(code: string): Promise<HubResult<T>> => Promise.resolve({ ok: false, error: { kind: 'api', status: 404, code, details: {} } });

export function hybridDesk(d: HybridDeps): DeskData {
  const api = billingApi(d.transport);
  const modes = (): PaymentModeRow[] =>
    d.modes().map((m) => {
      const fx = FIXTURE_MODES.find((f) => f.kind === m.kind && f.kind !== 'static_qr');
      return {
        mode_id: m.mode_id,
        name: m.name,
        kind: m.kind,
        payment_class: m.payment_class,
        wallet: null, // FIXTURE DB-1: no static_qr mode on today's hub
        reference_required: m.reference_required,
        reference_pattern: m.kind === 'card' ? '^[A-Z0-9]{6}$' : (fx?.reference_pattern ?? null), // FIXTURE DB-3 default
        tax_rate_bp: RATE_BY_CLASS[m.payment_class],
        tax_set: true,
        qr: null,
      };
    });
  return {
    async openBills() {
      const r = await api.openBills();
      return r.ok ? { ok: true, data: { bills: r.data.bills.map(asRow), as_of_seq: r.data.as_of_seq, read_at: d.now() } } : r;
    },
    async bill(ref) {
      const r = await api.bill(ref);
      return r.ok ? { ok: true, data: asBill(r.data, modes()) } : r;
    },
    paymentModes: () => empty(modes()),
    async shift() {
      const r = await api.shift();
      return r.ok ? { ok: true, data: asShift(r.data) } : r;
    },
    billsToday: () => empty({ data: [], next_cursor: null }), // FIXTURE DB-11 (no closed-bills query today)
    billByCode: () => missing('BILL_CODE_NOT_FOUND'), // FIXTURE DB-14
    advancesToday: (staff_id) => empty({ staff_id, used_minor: 0, cap_minor: 500_000, left_minor: 500_000, open_requests: 0, open_advances: [] }), // FIXTURE DB-18
    toVerify: () => empty({ data: [], next_cursor: null }), // FIXTURE DB-4
    cardSettlement: () => empty([]), // FIXTURE DB-5
    moneyFlags: () => empty([]), // FIXTURE DB-15
    // DB-5 `card_machine_id` is not sent to today's hub
    addPayment: (p) => api.addPayment(Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'card_machine_id')) as Omit<typeof p, 'card_machine_id'>),
    closeSplit: (p) => api.closeSplit(p),
    removePayment: (p) => api.removePayment(p),
    // FIXTURE DB-6: today's commands — Apply (allowed) / Remove (approvable) — until SetServiceCharge exists
    async setServiceCharge(p) {
      const r = p.on ? await api.applyServiceCharge({ bill_ref: p.bill_ref }) : await api.removeServiceCharge({ bill_ref: p.bill_ref, reason_code: 'customer_asked' });
      if (!r.ok) return r;
      return { ok: true, data: { bill_id: 'bill_id' in r.data ? r.data.bill_id : '', changed: true } };
    },
    applyDiscount: (p) => api.applyDiscount(p),
    printCheckBill: (p) => api.printCheckBill(p),
    printBillDocument: (p) => api.printBillDocument(p),
    openShift: (p) => api.openShift(p),
    showPayQr: (p) => d.display?.(p === null ? { kind: 'pay_qr_clear' } : { kind: 'pay_qr', ...p }), // FIXTURE 05a CD-1
  };
}
