import type { RequestView } from '../../alerts/RequestsToAnswer';
import { alertText, reasonText } from '../../alerts/labels';
import type { PhoneRequest } from './devices-types';

// PHASE 1 (05 v1.0.42 DU-25, lane U4): the approver's phone on today's hub — a 01d request row (`GET
// /queries/requests-to-answer`, live through the shell's alert store) as the phone card. What the row does not carry yet
// is null and its line is not drawn, each marked with its row: 01d v1.3.13 DN-4 (05 DB-7) `total` / `percent_bp`, GAPS
// G-4 (the requester's discounts today), the shift view's counted / expected. PHASE 2 reads them from the row.

/** the open requests this person can answer, as phone cards, oldest first */
export function phoneRequests(views: readonly RequestView[]): PhoneRequest[] {
  return views
    .filter((v) => v.state === 'open' && v.can_answer && v.card !== undefined && (v.answers?.length ?? 0) > 0)
    .sort((a, b) => a.raised_at - b.raised_at)
    .map(phoneRequestOf);
}

export function phoneRequestOf(v: RequestView): PhoneRequest {
  const d = (v.card?.details ?? {}) as NonNullable<NonNullable<RequestView['card']>['details']> & { total?: number; percent_bp?: number };
  const accept = (v.answers ?? []).includes('accept');
  return {
    alert_id: v.alert_id,
    kind: v.kind,
    raised_at: v.raised_at,
    title: alertText(v),
    bill: d.identifier !== undefined || v.card?.table_code != null ? { label: d.identifier ?? v.card?.table_code ?? '' } : null,
    amount_minor: d.amount ?? null,
    total_minor: typeof d.total === 'number' ? d.total : null, // FIXTURE DB-7 (01d v1.3.13 DN-4): not on today's row
    after_minor: null, // no DB row carries the total after the discount
    percent_bp: typeof d.percent_bp === 'number' ? d.percent_bp : null, // FIXTURE DB-7 (01d v1.3.13 DN-4)
    reason: reasonText(d.reason ?? null, v.card ?? null),
    requester_name: v.card?.requester_name ?? v.lock.requester_name ?? null,
    requester_device: v.card?.device_name ?? null, // G-4: today's row names one device (where it was raised)
    requester_today_minor: null, // FIXTURE G-4
    counted_minor: null, // FIXTURE G-4 (shift view)
    expected_minor: null, // FIXTURE G-4 (shift view)
    note: null,
    needs_pin: v.needs_pin === 'always',
    yes: accept ? 'accept' : 'approve',
    no: accept ? 'decline' : 'reject',
  };
}
