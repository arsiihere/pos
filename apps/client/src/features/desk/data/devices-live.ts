import type { RequestView } from '../../alerts/RequestsToAnswer';
import { alertText, reasonText } from '../../alerts/labels';
import { billingApi, type BillingTransport } from '../../billing/api';
import type { PhoneRequest, PhoneVerifyApi } from './devices-types';

// 05 v1.0.43 DU-25 (PHASE 2): the approver's phone over the hub. A request is the 01d request row (`GET
// /queries/requests-to-answer`, live through the shell's alert store) as the phone card; To verify is desk-build's
// billing api (05 v1.0.41 DB-4) on the shell's one transport. No made-up value: what no hub row carries is null and its
// line is not drawn —
//   · the bill total after the discount (no field; the "Bill → " line is hidden),
//   · GAPS G-4 the requester's discounts today,
//   · shift_variance counted / expected and the cashier's note: the 01d row carries `details.amount` (the variance)
//     only and no shift id, so the shift view (`GET /queries/shift?shift_id=`) cannot be asked for that shift.

/** the open requests this person can answer, as phone cards, oldest first */
export function phoneRequests(views: readonly RequestView[]): PhoneRequest[] {
  return views
    .filter((v) => v.state === 'open' && v.can_answer && v.card !== undefined && (v.answers?.length ?? 0) > 0)
    .sort((a, b) => a.raised_at - b.raised_at)
    .map(phoneRequestOf);
}

export function phoneRequestOf(v: RequestView): PhoneRequest {
  const d = v.card?.details ?? {};
  const accept = (v.answers ?? []).includes('accept');
  return {
    alert_id: v.alert_id,
    kind: v.kind,
    raised_at: v.raised_at,
    title: alertText(v),
    bill: d.identifier !== undefined || v.card?.table_code != null ? { label: d.identifier ?? v.card?.table_code ?? '' } : null,
    amount_minor: d.amount ?? null,
    total_minor: d.total ?? null, // 05 v1.0.41 DB-7 (01d v1.3.13 DN-4) `details.total`
    after_minor: null, // no field carries the total after the discount: the line is not drawn
    percent_bp: d.percent_bp ?? null, // 05 v1.0.41 DB-7 (01d v1.3.13 DN-4) `details.percent_bp`
    reason: reasonText(d.reason ?? null, v.card ?? null),
    requester_name: v.card?.requester_name ?? v.lock.requester_name ?? null,
    requester_device: v.card?.device_name ?? null, // the device the request was raised on (01d display `device_name`)
    requester_today_minor: null, // GAPS G-4: no hub row
    counted_minor: null, // no shift id on the 01d row (see above)
    expected_minor: null,
    note: null, // the note is the request's values (`note_id`), never on the row
    needs_pin: v.needs_pin === 'always',
    yes: accept ? 'accept' : 'approve',
    no: accept ? 'decline' : 'reject',
  };
}

/** 05 v1.0.41 DB-4: To verify on the phone — desk-build's `toVerify` / `verifyPayment` on the shell's transport */
export function phoneVerifyApi(transport: BillingTransport): PhoneVerifyApi {
  const api = billingApi(transport);
  return { toVerify: (o) => api.toVerify(o), verifyPayment: (p) => api.verifyPayment(p) };
}
