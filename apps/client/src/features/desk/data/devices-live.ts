import type { RequestView } from '../../alerts/RequestsToAnswer';
import { alertText, isGiveBack, itemQty, reasonText, replacesText } from '../../alerts/labels';
import { t, type MessageKey } from '../../../i18n';
import { en } from '../../../i18n/en';
import { billingApi, type BillingTransport } from '../../billing/api';
import type { PhoneRequest, PhoneVerifyApi } from './devices-types';
import { FACT_KINDS, factsOf, noAnswer } from '../../alerts/request-facts';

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
function chipOf(v: RequestView): { chip?: string } {
  const key = isGiveBack(v) ? 'alert.remove_give_back.name' : `alert.${v.kind}.name`; // ⚠️ 05 v1.0.106 PC-6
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
    ...(v.door_return === undefined ? {} : { door_return: v.door_return }),
    raised_at: v.raised_at,
    // ⚠️ 05 v1.0.68 QA11 NIT: the card's Reason row says the reason — the title never repeats it ("… · Cold" twice)
    title: withoutReason(alertText(v), reasonText(d.reason ?? null, v.card ?? null)),
    ...chipOf(v),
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
 * ⚠️ 05 v1.0.56 L3 (R5-45) / ⚠️ 05 v1.0.65 QA10-3, QA10-4 (R10-3, R10-4): every manager request that has facts (a reason,
 * a note, a cash difference, the methods a return / reopen reverses, a removal's payment, a discount's bill now → after)
 * shows them on the approver's card — read by alert id (`GET /queries/request-note`, the cash difference folded in) and
 * worded by THE one place the desk and the inbox read (alerts/request-facts `factsOf`). One read per such card; a failed
 * read leaves the card as the row has it, and `missed` says that it got no answer: the page reads again. (The phone's own variance-reason read and note read are deleted.)
 */
export async function withRequestFacts(transport: BillingTransport, requests: readonly PhoneRequest[], missed?: () => void): Promise<PhoneRequest[]> {
  const api = billingApi(transport);
  return Promise.all(
    requests.map(async (r) => {
      if (!FACT_KINDS.has(r.kind)) return r;
      const v = await api.requestNote(r.alert_id, r.kind);
      if (!v.ok) {
        if (noAnswer(v.error)) missed?.(); // 12r QA R-88
        return r;
      }
      const f = factsOf(r.kind, v.data);
      const totals = f.discount === null ? {} : { total_minor: f.discount.now_minor, after_minor: f.discount.after_minor, amount_minor: f.discount.discount_minor, ...(f.discount.base_minor === null ? {} : { percent_base_minor: f.discount.base_minor }) };
      const pay = f.payment_of;
      return {
        ...r,
        reason: f.reason ?? r.reason,
        note: f.note,
        ...totals,
        ...(f.paid_by === null ? {} : { paid_by: f.paid_by }),
        ...(pay === null ? {} : { payment_of: { method: pay.method, name: pay.name, at: pay.at, given_back: pay.given_back }, amount_minor: r.amount_minor ?? pay.amount_minor }),
      };
    }),
  );
}

/** 05 v1.0.41 DB-4: To verify on the phone — desk-build's `toVerify` / `verifyPayment` on the shell's transport */
export function phoneVerifyApi(transport: BillingTransport): PhoneVerifyApi {
  const api = billingApi(transport);
  return { toVerify: (o) => api.toVerify(o), verifyPayment: (p) => api.verifyPayment(p), doorPayments: (c) => api.doorPayments(c) };
}

/** ⚠️ 05 v1.0.68 QA11 NIT: a card title without its trailing " · <reason>" (the card shows the reason on its own row) */
export function withoutReason(title: string, reason: string | null): string {
  return reason !== null && reason !== '' && title.endsWith(` · ${reason}`) ? title.slice(0, -(reason.length + 3)) : title;
}
