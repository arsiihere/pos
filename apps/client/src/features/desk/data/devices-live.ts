import type { RequestView } from '../../alerts/RequestsToAnswer';
import { DESK_STRINGS } from '../strings.gen';
import { dt, type DeskKey } from '../i18n';
import { alertText, itemQty, reasonText, replacesText } from '../../alerts/labels';
import { t, type MessageKey } from '../../../i18n';
import { en } from '../../../i18n/en';
import { billingApi, type BillingTransport } from '../../billing/api';
import type { PhoneRequest, PhoneVerifyApi } from './devices-types';
import { methodName } from '../PayCol';

// 05 v1.0.43 DU-25 (PHASE 2): the approver's phone over the hub. A request is the 01d request row (`GET
// /queries/requests-to-answer`, live through the shell's alert store) as the phone card; To verify is desk-build's
// billing api (05 v1.0.41 DB-4) on the shell's one transport. No made-up value: what no hub row carries is null and its
// line is not drawn. ⚠️ 05 v1.0.46 DU-44: the row carries the requester's discounts today (DB-43) and the counted /
// expected cash (DB-44 (1)); the total after a discount is before − amount; a cash difference's reason and note are read
// by alert id (DB-44 (3)).

/** the open requests this person can answer, as phone cards, oldest first */
export function phoneRequests(views: readonly RequestView[]): PhoneRequest[] {
  return views
    .filter((v) => v.state === 'open' && v.can_answer && v.card !== undefined && (v.answers?.length ?? 0) > 0)
    .sort((a, b) => a.raised_at - b.raised_at)
    .map(phoneRequestOf);
}

/** ⚠️ 05 v1.0.48 QB-11 (R2-30): the kind's name for the card's chip ("Remove service charge"), when 01d has one */
function chipOf(kind: string): { chip?: string } {
  const key = `alert.${kind}.name`;
  return Object.hasOwn(en, key) ? { chip: t(key as MessageKey) } : {};
}

/** ⚠️ 05 v1.0.58 QA6 NIT: the item and its count, as the alert labels word it (`itemQty`) */
const itemText = (item: string | undefined, quantity: number | undefined): string | null => (item === undefined ? null : itemQty(item, quantity));

export function phoneRequestOf(v: RequestView): PhoneRequest {
  const d = v.card?.details ?? {};
  const accept = (v.answers ?? []).includes('accept');
  return {
    alert_id: v.alert_id,
    kind: v.kind,
    raised_at: v.raised_at,
    title: alertText(v),
    ...chipOf(v.kind),
    bill: d.identifier !== undefined || v.card?.table_code != null ? { label: d.identifier ?? v.card?.table_code ?? '' } : null,
    item: itemText(d.item, d.quantity), // ⚠️ 05 v1.0.47 QA-14 (F44)
    amount_minor: d.amount ?? null,
    total_minor: d.total ?? null, // 05 v1.0.41 DB-7 (01d v1.3.13 DN-4) `details.total`
    // ⚠️ 05 v1.0.59 QA7-11 (R7-11): the bill now → after is the hub's (request-note `discount`), never before − amount on
    // the client (QA: "Rs 1,000 off Rs 12,911" read the pre-discount total of a bill that had Rs 500 off)
    after_minor: null,
    replaces: replacesText(v),
    percent_bp: d.percent_bp ?? null, // 05 v1.0.41 DB-7 (01d v1.3.13 DN-4) `details.percent_bp`
    reason: reasonText(d.reason ?? null, v.card ?? null),
    requester_name: v.card?.requester_name ?? v.lock.requester_name ?? null,
    requester_device: v.card?.device_name ?? null, // the device the request was raised on (01d display `device_name`)
    requester_today_minor: d.requester_discounts_today_minor ?? null, // ⚠️ 05 v1.0.46 DB-43 (01d v1.3.14 DN-7)
    counted_minor: d.counted_minor ?? null, // ⚠️ 05 v1.0.46 DB-44 (1) (01d v1.3.14 DN-7)
    expected_minor: d.expected_minor ?? null,
    note: null, // ⚠️ 05 v1.0.46 DB-44 (3): the reason and the note come from GET /queries/variance-reason (never on the row)
    needs_pin: v.needs_pin === 'always',
    yes: accept ? 'accept' : 'approve',
    no: accept ? 'decline' : 'reject',
  };
}

/**
 * ⚠️ 05 v1.0.56 L3 (lead 2026-12-02, R5-45): every manager request that has a reason or a note shows them on the
 * approver's card — a payment removal, a discount, a service-charge removal, a reopen, a comp removal, closing without
 * a buyer id, petty cash and its settle, a return — read by alert id (`GET /queries/request-note`, the note from the
 * hub's bill_texts); a cash difference keeps DB-44's read (`withVarianceReasons`). One read per such card; a failed
 * read leaves the card as the row has it.
 */
export const NOTE_KINDS: ReadonlySet<string> = new Set([
  'remove_payment', 'discount', 'remove_service_charge', 'reopen_bill', 'remove_comp', 'close_without_buyer_id', 'petty_cash', 'petty_settle', 'return_items',
]);
export async function withRequestNotes(transport: BillingTransport, requests: readonly PhoneRequest[]): Promise<PhoneRequest[]> {
  const api = billingApi(transport);
  return Promise.all(
    requests.map(async (r) => {
      if (!NOTE_KINDS.has(r.kind)) return r;
      const v = await api.requestNote(r.alert_id);
      if (!v.ok) return r;
      const reason = v.data.reason_code === null ? r.reason : (reasonText(v.data.reason_code, { kind_label_key: `alert.${r.kind}.card` }) ?? r.reason);
      // ⚠️ 05 v1.0.58 QA6-12 (R6-12): a removal names the payment — its real method and who took it
      const pay = v.data.payment;
      const payment_of = pay === undefined ? null : { method: methodName({ mode_id: pay.mode_id, name: pay.mode_name, kind: pay.mode_kind, wallet: pay.wallet }), name: pay.taken_by_name, at: pay.taken_at };
      // ⚠️ 05 v1.0.59 QA7-11 (R7-11): a discount's bill as it is now and with this discount instead (the hub's compute)
      const disc = v.data.discount;
      const totals =
        disc === undefined
          ? {}
          : { total_minor: disc.now_minor, after_minor: disc.after_minor, amount_minor: disc.discount_minor, ...(disc.base_minor === undefined ? {} : { percent_base_minor: disc.base_minor }) }; // ⚠️ QA8-24
      // ⚠️ 05 v1.0.61 QA8-16 (R8-16): a return names the money it reverses, by the same full-name rule (methodName)
      const paid = v.data.paid_by ?? [];
      const paid_by = paid.length === 0 ? null : paid.map((m) => methodName({ mode_id: m.mode_id, name: m.mode_name, kind: m.mode_kind, wallet: m.wallet })).join(' + ');
      return { ...r, reason, note: v.data.note, ...totals, ...(paid_by === null ? {} : { paid_by }), ...(payment_of === null ? {} : { payment_of, amount_minor: r.amount_minor ?? pay!.amount_minor }) };
    }),
  );
}

/** 05 v1.0.41 DB-4: To verify on the phone — desk-build's `toVerify` / `verifyPayment` on the shell's transport */
export function phoneVerifyApi(transport: BillingTransport): PhoneVerifyApi {
  const api = billingApi(transport);
  return { toVerify: (o) => api.toVerify(o), verifyPayment: (p) => api.verifyPayment(p) };
}

/**
 * ⚠️ 05 v1.0.46 DU-44 (DB-44 (3)): each cash-difference card's reason (its label) and note, read by alert id
 * (`GET /queries/variance-reason`); one read per such card (a phone holds one or two); a failed read or a difference
 * not explained yet leaves the card as the row has it.
 */
export async function withVarianceReasons(transport: BillingTransport, requests: readonly PhoneRequest[]): Promise<PhoneRequest[]> {
  const api = billingApi(transport);
  return Promise.all(
    requests.map(async (r) => {
      if (r.kind !== 'shift_variance') return r;
      const v = await api.varianceReason(r.alert_id);
      if (!v.ok) return r;
      const key = v.data.reason_code === null ? null : `shift.r.${v.data.reason_code}`;
      const reason = key === null ? null : Object.hasOwn(DESK_STRINGS, key) ? dt(key as DeskKey) : v.data.reason_code;
      return { ...r, reason, note: v.data.note };
    }),
  );
}
