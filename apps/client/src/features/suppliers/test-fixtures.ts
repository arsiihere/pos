import type { SupplierBillWire, SupplierLineWire, SupplierOwed, SuppliersOwedResponse, SupplierStatementResponse } from '@pos/events';
import type { HubResult } from '../../api/hub-admin';
import type { Resolution } from '../staff/api';
import type { Shell } from '../staff/shell/hooks';
import { ALLOW, ok, refused, shellFor } from '../inventory/test-fixtures';

// 14 v0.3: a hub for the suppliers' screens (tests and pictures): every read answers from `hub`, every command is kept.

export const TODAY = '2026-12-28';
export const PERMS: Record<string, Resolution> = { 'manage-suppliers': ALLOW, 'record-petty-cash': ALLOW, 'record-waste': ALLOW, 'receive-stock': ALLOW, 'close-shift-for-others': ALLOW };

export const owed = (supplier_id: string, name: string, rupees: number, over: Partial<SupplierOwed> = {}): SupplierOwed => ({
  supplier_id, name, cadence: 'weekly', late_after_days: 7, active: true, balance_minor: rupees * 100, open_bills: 1, late_bills: 0, late_minor: 0, to_follow: 0, oldest_open: '2026-12-16', waiting: null, ...over,
});
export const owedView = (suppliers: SupplierOwed[], over: Partial<SuppliersOwedResponse> = {}): SuppliersOwedResponse => ({
  today: TODAY,
  total_owed_minor: suppliers.reduce((n, s) => n + Math.max(s.balance_minor, 0), 0),
  total_advance_minor: suppliers.reduce((n, s) => n + Math.max(-s.balance_minor, 0), 0),
  to_follow: suppliers.reduce((n, s) => n + s.to_follow, 0),
  suppliers,
  no_supplier: [],
  ...over,
});

export const line = (line_id: string, date: string, kind: string, rupees: number, over: Partial<SupplierLineWire> = {}): SupplierLineWire => ({
  line_id, entry_id: line_id, kind, date, debt_minor: rupees * 100, balance_minor: 0, amount_minor: null, bill_id: null, bill_date: null, settle: null, source: null, reason: null, what: null, note: null, reference: null,
  by_name: 'Hamza', recorded_at: Date.UTC(2026, 11, 20, 11, 10), written_on: null, amount_written: null, approved: false, undoes: null, undone: false, paid: [], items: [], receipt_event_id: null, can_undo: null, can_correct: false, added_after: false, ...over,
});
export const bill = (bill_id: string, date: string, rupees: number, over: Partial<SupplierBillWire> = {}): SupplierBillWire => ({
  bill_id, kind: 'delivery', date, amount_minor: rupees * 100, open_minor: rupees * 100, state: 'open', late: false, settle: 'later', to_pay: false, what: null, receipt_event_id: `R-${bill_id}`,
  first_amount_minor: rupees * 100, reduced_minor: 0, sent_back_minor: 0, day_has_sheet: true, ...over,
});
/** the lines in their order: each balance follows from the one above it */
export function page(lines: SupplierLineWire[], over: Partial<SupplierStatementResponse> = {}): SupplierStatementResponse {
  let n = over.before_minor ?? 0;
  const rows = lines.map((l) => ({ ...l, balance_minor: (n += l.debt_minor) }));
  return {
    supplier: { supplier_id: 'KT', name: 'Karim Traders', cadence: 'weekly', late_after_days: 7, active: true },
    today: TODAY, from: '2026-12-01', to: TODAY, before_minor: 0, after_minor: n, balance_minor: n, seen_seq: 40, opening_entered: true, agreed: null, rows, bills: [], waiting: null, last_refused: null, used_minor: 0, limit_minor: 1_000_000, ...over,
  };
}

export type Sent = { name: string; payload: Record<string, unknown>; id: string };
export interface FakeHub {
  owed: SuppliersOwedResponse;
  pages: Record<string, SupplierStatementResponse>;
  toPay?: unknown;
  /** every page is answered with this */
  failRead?: HubResult<unknown>;
  /** my open shift; absent = none (404) */
  shift?: { petty: unknown[] };
  /** the answers to come, by command; none left = saved */
  answers: Record<string, HubResult<unknown>[]>;
  sent: Sent[];
  asked: string[];
}
export const fakeHub = (over: Partial<FakeHub> = {}): FakeHub => ({ owed: owedView([owed('KT', 'Karim Traders', 25_000)]), pages: {}, answers: {}, sent: [], asked: [], ...over });

export function supplierShell(hub: FakeHub, perms: Record<string, Resolution> = PERMS, over: Partial<Shell> = {}): Shell {
  const api = {
    query: async (path: string) => {
      hub.asked.push(path);
      if (path === '/queries/suppliers-owed') return ok(hub.owed);
      if (path === '/queries/suppliers') return ok({ suppliers: hub.owed.suppliers });
      if (path === '/queries/suppliers-to-pay') return ok(hub.toPay ?? { today: '2026-12-28', limit_minor: 1_000_000, suppliers: [] });
      if (path.startsWith('/queries/shift')) return hub.shift === undefined ? refused(404, 'SHIFT_NOT_FOUND') : ok({ state: 'open', ...hub.shift });
      if (hub.failRead !== undefined) return hub.failRead;
      const q = new URLSearchParams(path.split('?')[1]);
      const p = hub.pages[q.get('supplier_id')!]!;
      return ok({ ...p, from: q.get('from')!, to: q.get('to')! });
    },
    command: async (name: string, payload: unknown, o?: { commandId?: string }) => {
      hub.sent.push({ name, payload: payload as Record<string, unknown>, id: o?.commandId ?? '' });
      return hub.answers[name]?.shift() ?? ok({ entry_id: 'E1', seen_seq: 41 });
    },
  };
  return { ...shellFor(perms), api, live: { subscribe: () => () => {} }, ...over } as unknown as Shell;
}
