// ⚠️ 05 v1.0.46 DB-44 (lead ruling 2026-11-29, closes G-13): `GET /queries/variance-reason?alert_id=` — the reason
// and note the counter gave for the difference of the `shift_variance` request `alert_id` (`ExplainDifference`), for the
// approver's card. The latest `ShiftDifferenceExplained` of the request's shift wins; none yet → reason and note null.
// Permission: a holder of `close-shift-for-others` (allowed: the request's answerers, §3.14) or the shift's own
// counter (`shifts.closed_by`); anyone else → 403 PERMISSION_DENIED, after the request is found. An alert that is not a
// shift's variance request (`shifts.variance_alert_id`) → 404 ALERT_NOT_FOUND.
// Statements: the request with its shift (1, two primary-key reads), the latest explanation (1, index events_stream),
// its note from the hub-only bill_texts (1, only with a note) = 2 / 3. Privacy: the note's text is read from
// bill_texts only, never from an event (H3-5).
import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';

export const VarianceReasonQuery = z.object({ alert_id: z.string().min(1).max(64) }).strict();

export interface VarianceReason {
  alert_id: string;
  shift_id: string;
  /** a `DIFF_REASONS` code; null until the counter explains */
  reason_code: string | null;
  /** the note's text (bill_texts); null without one */
  note: string | null;
}

const REQUEST = `SELECT s.shift_id, s.closed_by FROM alerts a
  JOIN shifts s ON s.shift_id = a.subject_stream_id AND s.variance_alert_id = a.alert_id
  WHERE a.alert_id = ? AND a.kind = 'shift_variance' AND a.subject_stream_type = 'shift'`;

const LATEST = `SELECT payload FROM events
  WHERE stream_type = 'shift' AND stream_id = ? AND event_type = 'ShiftDifferenceExplained' ORDER BY seq DESC LIMIT 1`;

const NOTE = `SELECT text FROM bill_texts WHERE subject_id = ? AND field = 'note'`;

export function varianceReason(ctx: QueryCtx, alert_id: string): VarianceReason {
  const row = ctx.db.prepare(REQUEST).get(alert_id) as { shift_id: string; closed_by: string | null } | undefined; // 1
  if (row === undefined) throw new DomainError('ALERT_NOT_FOUND', { alert_id });
  const caller = ctx.session?.staff_id ?? null;
  const answerer = caller !== null && ctx.directory.resolve(caller, 'close-shift-for-others').grant === 'allowed';
  if (caller === null || (!answerer && row.closed_by !== caller))
    throw new DomainError('PERMISSION_DENIED', { permission: 'close-shift-for-others' });

  const latest = ctx.db.prepare(LATEST).pluck().get(row.shift_id) as string | undefined; // 2
  if (latest === undefined) return { alert_id, shift_id: row.shift_id, reason_code: null, note: null };
  const p = JSON.parse(latest) as { reason_code: string; note_id: string | null };
  const note = p.note_id === null ? null : ((ctx.db.prepare(NOTE).pluck().get(p.note_id) as string | undefined) ?? null); // 3
  return { alert_id, shift_id: row.shift_id, reason_code: p.reason_code, note };
}

export function registerVarianceReasonQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'variance-reason',
      sessionKind: 'device',
      session: 'required',
      querySchema: VarianceReasonQuery,
      handle(ctx: QueryCtx, q) {
        return { data: varianceReason(ctx, q.alert_id) };
      },
    }),
  );
}
