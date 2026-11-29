import { billingApi, type BillingTransport } from '../../billing/api';
import type { HubResult } from './types';
import type { DeskMe, FlowsData, RequestAnswer } from './flows-types';

// PHASE 1 (lane U2, 05 v1.0.42 DU-4, DU-15 – DU-19): the desk flows on today's hub. Every command that exists goes
// through the shell's one transport (billing/api.ts, unchanged): SetSplits, WithdrawRequest, ReopenBill, RecordPettyCash,
// SettlePettyAdvance. What lane-05/desk-build adds (DB-9 drop, DB-12 return, G-17 drawer, G-18 customer screen) answers
// from the FIXTURE defaults below, each marked with its row; PHASE 2 replaces this file with desk-build's api.

export interface FlowsHybridDeps {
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

const missing = <T>(code: string): Promise<HubResult<T>> => Promise.resolve({ ok: false, error: { kind: 'api', status: 404, code, details: {} } });

const asState = (s: unknown): RequestAnswer['state'] => (s === 'pending' || s === 'approved' || s === 'rejected' || s === 'withdrawn' ? s : 'closed');

export function hybridFlows(d: FlowsHybridDeps): FlowsData {
  const api = billingApi(d.transport);
  return {
    me: d.me,
    setSplits: (p) => api.setSplits(p),
    withdrawRequest: (alert_id) => api.withdrawRequest(alert_id),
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
          answered_at: typeof row['answered_at'] === 'number' ? row['answered_at'] : null,
        },
      };
    },
    reopenBill: (p) => api.reopenBill(p),
    returnFromInvoice: () => missing('NOT_FOUND'), // FIXTURE DB-12: ReturnFromInvoice is not on today's hub
    recordReturnRefund: () => missing('NOT_FOUND'), // FIXTURE DB-12: RecordReturnRefund is not on today's hub
    async recordPettyCash(p) {
      if (p.kind === 'drop') return missing('NOT_FOUND'); // FIXTURE DB-9: no `drop` kind on today's hub
      return api.recordPettyCash({ kind: p.kind, amount_minor: p.amount_minor, category_id: p.category_id ?? 'other', ...(p.paid_to ? { paid_to: p.paid_to } : {}), ...(p.advance_staff_id ? { advance_staff_id: p.advance_staff_id } : {}), ...(p.note ? { note: p.note } : {}) });
    },
    settlePettyAdvance: (p) => api.settlePettyAdvance(p),
    openCashDrawer: () => missing('NOT_FOUND'), // FIXTURE G-17: OpenCashDrawer is not on today's hub
    async people() {
      const r = await d.roster();
      return r.ok ? { ok: true, data: r.data.staff.map((s) => ({ staff_id: s.staff_id, name: s.display_name })) } : r;
    },
    pettyCategories() {
      const list = d.settings()?.petty_categories;
      if (!Array.isArray(list)) return DEFAULT_CATEGORIES;
      return (list as Array<{ category_id: string; name: string; is_active?: boolean }>).filter((c) => c.is_active !== false).map((c) => ({ category_id: c.category_id, name: c.name }));
    },
    discountReasons() {
      const list = d.settings()?.discount_reasons;
      return Array.isArray(list) ? (list as Array<{ code: string; label: string }>) : DEFAULT_REASONS;
    },
    showBillOnScreen: () => undefined, // FIXTURE G-18: no customer-screen bill message yet (05a)
  };
}
