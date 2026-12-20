// ⚠️ 05 v1.0.103 row FB-13 (1) (owner 2026-12-20): the `close_system_only` request — "Final bill" over a "Final with
// {AUTHORITY}" default by a cashier whose `close-bill-system-only` grant is requires_approval. The approve writes
// nothing of its own: the approved request IS the permit. The requester's next CloseSplit / SettleRider with
// `approval_alert_id` = that alert and the same values uses it once; "used" = the close it allowed has happened (an
// invoice of that bill / split issued after the approval, or the settlement row) — so nothing new is stored and the
// permit is consumed in the close's own transaction. A used, rejected, withdrawn, open or another person's permit, or
// other values → 403 PERMISSION_DENIED { permission: 'close-bill-system-only', grant: 'requires_approval' }.
// Statements: the permit read (1, only with `approval_alert_id`) + the "used" read (1).
import { DomainError } from '@pos/domain';
import type { AlertDetails, AlertDisplay } from '@pos/events';
import type Database from 'better-sqlite3';
import { alerts } from '../alerts/raise.js';
import type { CommandCtx } from '../commands/registry.js';
import type { EventDraft } from '@pos/events';
import type { AlertApplyCtx, AnswerFacts } from '../alerts/kinds.js';
import { registerBillKindApply } from './kinds/seam.js';
import type { CloseSystemOnlyDetails, CloseSystemOnlyValues } from './kinds/values.js';

export const CLOSE_SYSTEM_ONLY = 'close_system_only';
const LOCK = `alert.${CLOSE_SYSTEM_ONLY}.lock`;

const PERMIT = `SELECT kind, requester_staff_id, values_json, state, close_reason, decision, closed_at FROM alerts WHERE alert_id = ?`;
const SPLIT_USED = `SELECT 1 AS used FROM invoices WHERE bill_id = ? AND split_no = ? AND series = 'sale' AND issued_at >= ? LIMIT 1`;
const SETTLE_USED = `SELECT 1 AS used FROM rider_settlements WHERE settlement_id = ? LIMIT 1`;

const denied = () => new DomainError('PERMISSION_DENIED', { permission: 'close-bill-system-only', grant: 'requires_approval' });

const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join('\u0000') === [...b].sort().join('\u0000');

/** The desk close's values, or the rider settle's. */
export type SystemOnlyWant =
  | { bill_id: string; split_no: number; expected_total_minor: number }
  | { settlement_id: string; rider_staff_id: string; order_ids: string[] };

function sameValues(stored: CloseSystemOnlyValues, want: SystemOnlyWant): boolean {
  if ('bill_id' in want) return stored.bill_id === want.bill_id && stored.split_no === want.split_no && stored.expected_total_minor === want.expected_total_minor && stored.settlement_id === undefined;
  return stored.settlement_id === want.settlement_id && stored.rider_staff_id === want.rider_staff_id && stored.order_ids !== undefined && sameIds(stored.order_ids, want.order_ids) && stored.bill_id === undefined;
}

/** FB-13: the approved request `alert_id` of `staff_id` for exactly `want`, not used yet; else 403. 2 statements. */
export function useSystemOnlyPermit(db: Database.Database, alert_id: string, staff_id: string, want: SystemOnlyWant): void {
  const row = db.prepare(PERMIT).get(alert_id) as
    | { kind: string; requester_staff_id: string | null; values_json: string; state: string; close_reason: string | null; decision: string | null; closed_at: number | null }
    | undefined; // 1
  if (row === undefined || row.kind !== CLOSE_SYSTEM_ONLY || row.state !== 'closed' || row.close_reason !== 'answered' || row.decision !== 'approve') throw denied();
  if (row.requester_staff_id !== staff_id) throw denied();
  if (!sameValues(JSON.parse(row.values_json) as CloseSystemOnlyValues, want)) throw denied();
  const used =
    'bill_id' in want
      ? db.prepare(SPLIT_USED).get(want.bill_id, want.split_no, row.closed_at ?? 0) // 1
      : db.prepare(SETTLE_USED).get(want.settlement_id); // 1
  if (used !== undefined) throw denied();
}

/** FB-13: raise (or meet the open) `close_system_only` request; the caller writes nothing else. */
export function raiseSystemOnly(
  ctx: CommandCtx,
  o: {
    subject: { stream_type: 'bill' | 'delivery'; stream_id: string };
    dedupe_key: string;
    values: SystemOnlyWant;
    details: CloseSystemOnlyDetails;
    table_code: string | null;
  },
) {
  const requester = ctx.actor.staffId as string;
  const grant = ctx.directory.resolve(requester, 'close-bill-system-only');
  const approver_role_ids = grant.grant === 'requires_approval' ? grant.approver_role_ids : [];
  const display: AlertDisplay = { kind_label_key: LOCK, table_code: o.table_code, point_code: null, requester_name: ctx.directory.get(requester)?.display_name ?? null, device_name: null };
  return alerts.raise(ctx, {
    kind: CLOSE_SYSTEM_ONLY,
    subject: o.subject,
    target: { kind: 'answerers' },
    values: o.values,
    details: o.details as AlertDetails,
    display,
    dedupe_key: o.dedupe_key,
    requester_staff_id: requester,
    request: { approver_role_ids },
  });
}

/** FB-13 (1) `apply`: approve and reject write nothing — the approved request is the permit (0 statements). */
export function applyCloseSystemOnly(ctx: AlertApplyCtx<CloseSystemOnlyValues, CloseSystemOnlyDetails>, answer: AnswerFacts): EventDraft[] {
  void ctx;
  void answer;
  return [];
}

// 05 §3.14, PL-5 seam: module top level, a module-level function, never a closure.
registerBillKindApply('close_system_only', { apply: applyCloseSystemOnly });
