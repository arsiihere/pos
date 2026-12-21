import { billingApi, type BillingTransport } from '../../billing/api';
import type { BillView, OpenBillRow, ShiftView } from '../../billing/contracts';
import type { DeskBill, DeskData, DeskRow, DeskShift, DeskTodayRow } from './types';

// 05 v1.0.43 DU-1 – DU-14 (PHASE 2): the desk over the hub — lane-05/desk-build's billing api (05 v1.0.41) on the
// shell's one transport. No made-up value: what no 05 row gives yet (UI gaps U-1 – U-4, U-8) is derived from what
// the hub does give or left empty (null / false), and the screens draw nothing for it.

export interface LiveDeps {
  transport: BillingTransport;
  /** page time */
  now: () => number;
}

/** U-2: a seating named by the owner ("Family 2") shows its name; a numbered table ("T7", "T4 + T5") its number */
const placeOf = (order_type: string, identifier: string) => (order_type === 'dine_in' && !/^T?\s*\d/i.test(identifier) ? identifier : null);

const asRow = (r: OpenBillRow): DeskRow => ({
  ...r,
  who_name: r.customer_name ?? null, // ⚠️ 05 v1.0.65 QA10-12 (R10-12): the typed customer name, full (U-1: was none)
  place_name: placeOf(r.order_type, r.identifier),
  hold: r.hold ?? null, // ⚠️ 05 v1.0.50 S2
  ready: false, // U-3: no 05 row gives "all ready" on a row
  approved: false, // D-2: set by the desk from the 01d answer frame
});

const refKeys = (r: { bill_id: string | null; seating_id: string | null; order_id: string | null }) => [r.bill_id, r.seating_id, r.order_id].filter((x): x is string => x !== null);

function asBill(v: BillView, asked_at: number | null): DeskBill {
  return {
    ...v,
    splits: v.splits.map((s) => ({ ...s, payments: s.payments.map((p) => ({ ...p, reference: null })) })),
    totals_by_mode: v.totals_by_mode ?? [],
    // ⚠️ 05 v1.0.46 DU-42 (DB-45): the hub's why and who on every return, as the give-back reads them
    returns: (v.returns ?? []).map((r) => ({
      ...r,
      approved: r.approved_by_name != null && r.approved_at !== undefined ? { by_name: r.approved_by_name, device_name: r.approver_device_name ?? null, at: r.approved_at } : null,
    })),
    hold: v.hold ?? null, // ⚠️ 05 v1.0.50 S2: an older hub sends none
    asked_at,
    waiter_name: null, // U-1
    place_name: placeOf(v.order_type, v.identifier),
  };
}

function asShift(s: ShiftView): DeskShift {
  return {
    ...s,
    unverified: s.unverified ?? { count: 0, amount_minor: 0 },
    not_received_minor: s.not_received_minor ?? 0, // ⚠️ 05 v1.0.50 S5
    // ⚠️ 05 v1.0.50 QD-13 (R3-13): the hub's `bills_count` (distinct closed bills with a payment in this shift) — the
    // payments stood in before and counted each part and credit note (21 → 22 → 23 → 25…); an older hub: the payments
    bills_count: (s as { bills_count?: number }).bills_count ?? s.takings.reduce((a, t) => a + t.payments_count, 0),
  };
}

export function liveDesk(d: LiveDeps): DeskData {
  const api = billingApi(d.transport);
  // DB-13 `asked_at` is on the rail row only: the bill view reads it from the last rail read
  const askedAt = new Map<string, number | null>();
  return {
    async openBills() {
      const r = await api.openBills();
      if (!r.ok) return r;
      for (const b of r.data.bills) for (const k of refKeys(b)) askedAt.set(k, b.asked_at);
      return { ok: true, data: { bills: r.data.bills.map(asRow), as_of_seq: r.data.as_of_seq, read_at: d.now(), give_backs: r.data.give_backs ?? [], day: r.data.day ?? null } };
    },
    async bill(ref, o) {
      const r = await api.bill(ref, o);
      if (!r.ok) return r;
      const key = Object.values(ref)[0] as string;
      return { ok: true, data: asBill(r.data, askedAt.get(key) ?? (r.data.bill_id !== null ? (askedAt.get(r.data.bill_id) ?? null) : null)) };
    },
    async paymentModes() {
      const r = await api.paymentModes();
      return r.ok ? { ok: true, data: r.data.modes } : r;
    },
    async shift(shift_id?: string) {
      // ⚠️ 05 v1.0.71 QA13-11: a closed shift by its id (the close screen's report, read again after the count)
      const r = await (shift_id === undefined ? api.shift() : api.shift(shift_id));
      return r.ok ? { ok: true, data: asShift(r.data) } : r;
    },
    async billsToday(o) {
      const r = await api.billsToday({ ...(o.q !== undefined ? { q: o.q } : {}), ...(o.state !== undefined ? { state: o.state } : {}), ...(o.shift !== undefined ? { shift: o.shift } : {}), cursor: o.cursor ?? null });
      if (!r.ok) return r;
      const rows = r.data.data.bills.filter((b): b is DeskTodayRow => b.bill_id !== null);
      return { ok: true, data: { data: rows, next_cursor: r.data.next_cursor } };
    },
    billByCode: (code) => api.billByCode(code),
    advancesToday: (staff_id) => api.advancesToday(staff_id),
    async toVerify(o) {
      const r = await api.toVerify(o.state !== undefined ? { state: o.state } : {});
      return r.ok ? { ok: true, data: { data: r.data.data.payments, next_cursor: r.data.next_cursor } } : r;
    },
    cardSettlement: () => api.cardSettlement(),
    moneyFlags: () => api.moneyFlags(),
    fiscalStatus: () => api.fiscalStatus(),
    fiscalizeLater: (invoice_id) => api.fiscalizeLater(invoice_id),
    addPayment: (p) => api.addPayment(p),
    closeSplit: (p) => api.closeSplit(p),
    removePayment: (p) => api.removePayment(p),
    removeServiceCharge: async (p) => {
      const r = await api.removeServiceCharge(p); // ⚠️ 05 v1.0.50 S7
      if (!r.ok) return r;
      return { ok: true, data: 'pending' in r.data ? { bill_id: r.data.bill_id, pending: r.data.pending } : { bill_id: 'bill_id' in r.data ? r.data.bill_id : '', changed: true } };
    },
    // ⚠️ 05 v1.0.74 QA16-10: Undo a free item
    removeComp: async (p) => {
      const r = await api.removeComp(p);
      return r.ok ? { ok: true, data: 'pending' in r.data ? { pending: r.data.pending } : {} } : r;
    },
    applyDiscount: (p) => api.applyDiscount(p),
    printCheckBill: (p) => api.printCheckBill(p),
    printBillDocument: (p) => api.printBillDocument(p),
    openShift: (p) => api.openShift(p),
    startPaying: (p) => api.startPaying(p),
    stopPaying: (p) => api.stopPaying(p),
    sendHeldOrder: (p) => api.sendHeldOrder(p),
    takeOverBill: (p) => api.takeOverBill(p),
    // 05a v1.0.10 CD-1: the customer display is wired by DeskRoute (devices/display.ts `withDisplay`)
    showOnDisplay: () => undefined,
  };
}
