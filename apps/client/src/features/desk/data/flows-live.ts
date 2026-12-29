import { billingApi, type BillingTransport } from '../../billing/api';
import type { HubResult } from './types';
import { t, type MessageKey } from '../../../i18n';
import { en, fill } from '../../../i18n/en';
import type { DeskMe, FlowsData, RequestAnswer } from './flows-types';
import { waitingForOf } from '../../alerts/waiting-for';
import { GIVE_BACK_LOCK, supplierRequestText } from '../../alerts/labels';
import { factsOf } from '../../alerts/request-facts';
import { rs } from '../format';
import type { SuppliersToPayResponse } from '@pos/events';

// 05 v1.0.43 DU-4, DU-15 – DU-19 (PHASE 2): the desk flows over the hub — lane-05/desk-build's billing api (05 v1.0.41:
// DB-9 drop, DB-12 return / refund) and the hub's OpenCashDrawer (G-17: the command exists, the api file has no call, so
// it goes on the shell's transport as the api would send it). No made-up answers: a bill on the customer screen (G-18)
// has no 05a message, so the desk does not offer it (`showBillOnScreen` absent).

export interface FlowsLiveDeps {
  transport: BillingTransport;
  /** the shell's signed-in person */
  me: () => DeskMe | null;
  /** the sign-in roster (`shell.api.roster`) */
  roster: () => Promise<HubResult<{ staff: Array<{ staff_id: string; display_name: string }> }>>;
  /** the billing settings snapshot (`shell.config`) */
  settings: () => { petty_categories?: unknown; discount_reasons?: unknown } | null;
}

/** 05 defaults when the settings carry no list (billing/settings defaults' codes) */
const DEFAULT_CATEGORIES = [
  { category_id: 'ice', name: 'Ice' },
  { category_id: 'supplies', name: 'Supplies' },
  { category_id: 'gas', name: 'Gas cylinder' },
  { category_id: 'transport', name: 'Rickshaw / fuel' },
  { category_id: 'utilities', name: 'Bills' },
  { category_id: 'other', name: 'Other' },
];
const DEFAULT_REASONS = [
  { code: 'regular', label: 'Regular customer' },
  { code: 'staff', label: 'Staff' },
  { code: 'owner_guest', label: 'Owner guest' },
  { code: 'complaint', label: 'Complaint' },
  { code: 'other', label: 'Other' },
];

const asState = (s: unknown): RequestAnswer['state'] => (s === 'pending' || s === 'approved' || s === 'rejected' || s === 'withdrawn' ? s : 'closed');

export function liveFlows(d: FlowsLiveDeps): FlowsData {
  const api = billingApi(d.transport);
  return {
    me: d.me,
    setSplits: (p) => api.setSplits(p),
    withdrawRequest: (alert_id) => api.withdrawRequest(alert_id),
    // ⚠️ 05 v1.0.47 QA-29 (F23): my waiting requests — the row's lock line (01d display: label key, table, requester)
    async myRequests() {
      const r = await d.transport.query<{ requests?: unknown }>('/queries/my-requests');
      if (!r.ok) return r;
      const rows = Array.isArray(r.data.requests) ? (r.data.requests as Array<Record<string, unknown>>) : [];
      // ⚠️ 14 v0.3 P-24: the lock line has no name; whose payment waits is in the desk's own list (read only with one waiting)
      const paying = new Map<string, string>();
      if (rows.some((x) => x['state'] === 'pending' && x['kind'] === 'petty_cash')) {
        const to = await d.transport.query<SuppliersToPayResponse>('/queries/suppliers-to-pay');
        for (const s of to.ok && Array.isArray(to.data.suppliers) ? to.data.suppliers : []) {
          if (s.waiting !== null) paying.set(s.waiting.alert_id, supplierRequestText(s.waiting.direction, s.name, s.waiting.amount_minor));
        }
      }
      // ⚠️ 05 v1.0.106 PC-6: a give-back to take back says its amount and method (the note's query; one of these at a time)
      const given = new Map<string, string>();
      for (const x of rows) {
        const lock = x['lock'] as { kind_label_key?: unknown } | null | undefined;
        if (x['state'] !== 'pending' || typeof x['alert_id'] !== 'string' || lock?.kind_label_key !== GIVE_BACK_LOCK) continue;
        const note = await billingApi(d.transport).requestNote(x['alert_id']);
        const pay = note.ok ? factsOf('remove_payment', note.data).payment_of : null;
        if (pay !== null) given.set(x['alert_id'], ` · ${rs(pay.amount_minor)} · ${pay.method}`);
      }
      return {
        ok: true,
        data: rows
          .filter((x) => x['state'] === 'pending' && typeof x['alert_id'] === 'string')
          .map((x) => {
            const lock = (x['lock'] ?? {}) as { kind_label_key?: unknown; table_code?: unknown; requester_name?: unknown };
            const key = typeof lock.kind_label_key === 'string' ? lock.kind_label_key : '';
            const text = key in en ? fill(t(key as MessageKey), { table: typeof lock.table_code === 'string' ? lock.table_code : '—', requester: typeof lock.requester_name === 'string' ? lock.requester_name : '', point: '' }) : String(x['kind'] ?? '');
            const supplier = paying.get(x['alert_id'] as string);
            return { alert_id: x['alert_id'] as string, kind: String(x['kind'] ?? ''), raised_at: typeof x['raised_at'] === 'number' ? x['raised_at'] : 0, text: supplier ?? `${text}${given.get(x['alert_id'] as string) ?? ''}`, waiting_for: waitingForOf(x), ...(supplier === undefined ? {} : { withdraw: true }) };
          }),
      };
    },
    // 01d my-requests: the row of this alert (answerer from the row; the device is UI gap U-5 → null)
    async request(alert_id) {
      const r = await d.transport.query<{ requests?: unknown }>('/queries/my-requests');
      if (!r.ok) return r;
      const rows = Array.isArray(r.data.requests) ? (r.data.requests as Array<Record<string, unknown>>) : [];
      const row = rows.find((x) => x['alert_id'] === alert_id);
      // not listed any more = answered and closed; the desk re-reads the bill for the outcome
      if (row === undefined) return { ok: true, data: { alert_id, kind: '', state: 'closed', raised_at: 0, answerer_name: null, answer_device_name: null, answered_at: null } };
      return {
        ok: true,
        data: {
          alert_id,
          kind: typeof row['kind'] === 'string' ? row['kind'] : '',
          state: asState(row['state']),
          raised_at: typeof row['raised_at'] === 'number' ? row['raised_at'] : 0,
          answerer_name: typeof row['answerer_name'] === 'string' ? row['answerer_name'] : null,
          answer_device_name: null, // UI gap U-5
          // ⚠️ 05 v1.0.45 DU-39: 01d §6.8 gives no answered_at — a closed row's waiting_ms = closed_at − raised_at
          answered_at:
            typeof row['answered_at'] === 'number'
              ? row['answered_at']
              : asState(row['state']) !== 'pending' && typeof row['raised_at'] === 'number' && typeof row['waiting_ms'] === 'number'
                ? row['raised_at'] + row['waiting_ms']
                : null,
        },
      };
    },
    reopenBill: (p) => api.reopenBill(p),
    async returnFromInvoice(p) {
      const r = await api.returnFromInvoice(p);
      return r.ok ? { ok: true, data: { pending: r.data.pending } } : r;
    },
    returnPreview: (invoice_id, lines) => api.returnPreview(invoice_id, lines),
    async recordReturnRefund(p) {
      const r = await api.recordReturnRefund(p);
      if (!r.ok) return r;
      // ⚠️ 05 v1.0.50 QD-7: the credit note's invoice id (additive on the hub's result; absent from an older hub)
      const credit = (r.data as { credit_invoice_id?: string }).credit_invoice_id;
      return { ok: true, data: { return_id: r.data.return_id, refunds: r.data.payments.map((x) => ({ mode_id: x.mode_id, amount_minor: x.amount_minor })), ...(credit !== undefined ? { credit_invoice_id: credit } : {}) } };
    },
    async recordPettyCash(p) {
      if (p.kind === 'drop') return api.recordPettyCash({ kind: 'drop', amount_minor: p.amount_minor, ...(p.bag_no ? { bag_no: p.bag_no } : {}), ...(p.note ? { note: p.note } : {}) });
      return api.recordPettyCash({ kind: p.kind, amount_minor: p.amount_minor, category_id: p.category_id ?? 'other', ...(p.paid_to ? { paid_to: p.paid_to } : {}), ...(p.advance_staff_id ? { advance_staff_id: p.advance_staff_id } : {}), ...(p.note ? { note: p.note } : {}) });
    },
    settlePettyAdvance: (p) => api.settlePettyAdvance(p),
    // G-17: the hub's OpenCashDrawer { reason_code, note } (no api call in billing/api.ts)
    async openCashDrawer(p) {
      const r = await d.transport.command<unknown>('OpenCashDrawer', { reason_code: p.reason_code, ...(p.note ? { note: p.note } : {}) });
      return r.ok ? { ok: true, data: { opened: true } } : r;
    },
    async people() {
      const r = await d.roster();
      return r.ok ? { ok: true, data: r.data.staff.map((s) => ({ staff_id: s.staff_id, name: s.display_name })) } : r;
    },
    pettyCategories() {
      const list = d.settings()?.petty_categories;
      if (!Array.isArray(list)) return DEFAULT_CATEGORIES;
      return (list as Array<{ category_id: string; name: string; is_active?: boolean }>).filter((c) => c.is_active !== false).map((c) => ({ category_id: c.category_id, name: c.name }));
    },
    discountPreview: (ref, d) => api.discountPreview(ref, d),
    splitPreview: (ref, n) => api.splitPreview(ref, n), // ⚠️ 05 v1.0.86 QA23-2
    discountReasons() {
      const list = d.settings()?.discount_reasons;
      return Array.isArray(list) ? (list as Array<{ code: string; label: string }>) : DEFAULT_REASONS;
    },
  };
}
