import { billingApi, type BillingTransport } from '../../billing/api';
import type { BillView, OpenBillRow, ShiftView } from '../../billing/contracts';
import type { DeskBill, DeskData, DeskRow, DeskShift, DeskTodayRow } from './types';

// 05 v1.0.43 DU-1 – DU-14 (PHASE 2): the desk over the hub — lane-05/desk-build's billing api (05 v1.0.41) on the
// shell's one transport. No made-up value: what no 05 row gives yet (UI gaps U-1 – U-4, U-8) is derived from what
// the hub does give or left empty (null / false), and the screens draw nothing for it.

/** ⚠️ 05 v1.0.48 QB-13 (R2-34): the hub's fire-now command for lines not sent to the kitchen yet. The hub sub-lane names
 *  it; the lead wires the name here at merge (payload `{ order_item_ids }`). */
export const SEND_NOW_COMMAND = 'SendItemsNow';

export interface LiveDeps {
  transport: BillingTransport;
  /** page time */
  now: () => number;
}

/** U-2: a seating named by the owner ("Family 2") shows its name; a numbered table ("T7", "T4 + T5") its number */
const placeOf = (order_type: string, identifier: string) => (order_type === 'dine_in' && !/^T?\s*\d/i.test(identifier) ? identifier : null);

const asRow = (r: OpenBillRow): DeskRow => ({
  ...r,
  who_name: null, // U-1: no 05 row gives the waiter / customer name on a row
  place_name: placeOf(r.order_type, r.identifier),
  ready: false, // U-3: no 05 row gives "all ready" on a row
  approved: false, // D-2: set by the desk from the 01d answer frame
});

const refKeys = (r: { bill_id: string | null; seating_id: string | null; order_id: string | null }) => [r.bill_id, r.seating_id, r.order_id].filter((x): x is string => x !== null);

function asBill(v: BillView, asked_at: number | null): DeskBill {
  return {
    ...v,
    splits: v.splits.map((s) => ({ ...s, payments: s.payments.map((p) => ({ ...p, undo_until: p.undo_until ?? null, reference: null })) })),
    totals_by_mode: v.totals_by_mode ?? [],
    // ⚠️ 05 v1.0.46 DU-42 (DB-45): the hub's why and who on every return, as the give-back reads them
    returns: (v.returns ?? []).map((r) => ({
      ...r,
      approved: r.approved_by_name != null && r.approved_at !== undefined ? { by_name: r.approved_by_name, device_name: r.approver_device_name ?? null, at: r.approved_at } : null,
    })),
    // ⚠️ 05 v1.0.47 QA-23: an older hub sends no marker (= none known)
    card_on_machine: v.card_on_machine ?? null,
    asked_at,
    waiter_name: null, // U-1
    place_name: placeOf(v.order_type, v.identifier),
  };
}

function asShift(s: ShiftView): DeskShift {
  return {
    ...s,
    unverified: s.unverified ?? { count: 0, amount_minor: 0 },
    // U-4: no 05 row counts the bills of a shift; the shift's payments stand in (a split bill counts once per payment)
    bills_count: s.takings.reduce((a, t) => a + t.payments_count, 0),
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
      return { ok: true, data: { bills: r.data.bills.map(asRow), as_of_seq: r.data.as_of_seq, read_at: d.now() } };
    },
    async bill(ref) {
      const r = await api.bill(ref);
      if (!r.ok) return r;
      const key = Object.values(ref)[0] as string;
      return { ok: true, data: asBill(r.data, askedAt.get(key) ?? (r.data.bill_id !== null ? (askedAt.get(r.data.bill_id) ?? null) : null)) };
    },
    async paymentModes() {
      const r = await api.paymentModes();
      return r.ok ? { ok: true, data: r.data.modes } : r;
    },
    // ⚠️ 05 v1.0.47 QA-20 (F1): the same read's `card_machines` (DB-5: the branch's active machines)
    async cardMachines() {
      const r = await api.paymentModes();
      return r.ok ? { ok: true, data: r.data.card_machines ?? [] } : r;
    },
    async shift() {
      const r = await api.shift();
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
    addPayment: (p) => api.addPayment(p),
    closeSplit: (p) => api.closeSplit(p),
    removePayment: (p) => api.removePayment(p),
    setServiceCharge: (p) => api.setServiceCharge(p),
    applyDiscount: (p) => api.applyDiscount(p),
    printCheckBill: (p) => api.printCheckBill(p),
    printBillDocument: (p) => api.printBillDocument(p),
    openShift: (p) => api.openShift(p),
    startCardPayment: (p) => api.startCardPayment(p),
    cancelCardPayment: (p) => api.cancelCardPayment(p),
    recordStrayCardCharge: (p) => api.recordStrayCardCharge(p),
    sendNow: (order_item_ids) => d.transport.command<unknown>(SEND_NOW_COMMAND, { order_item_ids }),
    // 05a v1.0.10 CD-1: the customer display is wired by DeskRoute (devices/display.ts `withDisplay`)
    showPayQr: () => undefined,
  };
}
