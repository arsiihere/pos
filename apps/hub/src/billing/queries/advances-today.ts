// ⚠️ 05 v1.0.41 DB-18 (owner 2026-11-29 DESK-BUILD; G-37 (1), (4), R2-8; new §6.20a): `GET /queries/advances-today
// ?staff_id` — what a person already has of the daily advance cap (DG-4) and their unsettled advances (the settle
// sheet). Permission: `record-petty-cash` or `take-payment` (any grant: a read cannot be approved), before any read.
// `used_minor` is the DG-4 check's own Σ (`ADVANCE_USED` of petty-cash.ts: recorded advances to the person on a shift
// of the business day + the open `petty_cash` advance requests for them), `left_minor = max(0, cap − used)`.
// Statements: 2, fixed — the Σ with the open-request count (1), the person's unsettled advances of any day (1).
import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { ADVANCE_USED, advanceCapOf } from '../commands/petty-cash.js';
import { hubBilling } from '../defaults.js';

export const AdvancesTodayQuery = z.object({ staff_id: z.string().min(1).max(64) }).strict();

export interface AdvancesToday {
  staff_id: string;
  used_minor: number;
  cap_minor: number;
  left_minor: number;
  /** the open `petty_cash` advance requests for the person (inside `used_minor`) */
  open_requests: number;
  open_advances: Array<{ entry_id: string; amount_minor: number; recorded_at: number; recipient_name: string | null }>;
}

const USED = `SELECT ${ADVANCE_USED} AS used_minor,
  (SELECT COUNT(*) FROM alerts a WHERE a.kind = 'petty_cash' AND a.state = 'open' AND json_extract(a.values_json, '$.kind') = 'advance'
     AND json_extract(a.values_json, '$.advance_staff_id') = @recipient) AS open_requests`;

const OPEN_ADVANCES = `SELECT entry_id, amount_minor, at FROM petty_cash
  WHERE kind = 'advance' AND settled_at IS NULL AND advance_staff_id = ? ORDER BY at, entry_id`;

export function advancesToday(ctx: QueryCtx, staff_id: string): AdvancesToday {
  const caller = ctx.session?.staff_id ?? null;
  const granted = (p: 'record-petty-cash' | 'take-payment') => {
    const g = caller === null ? 'not_granted' : ctx.directory.resolve(caller, p).grant;
    return g === 'allowed' || g === 'requires_approval';
  };
  if (!granted('record-petty-cash') && !granted('take-payment')) throw new DomainError('PERMISSION_DENIED', { permission: 'record-petty-cash' });
  const person = ctx.directory.get(staff_id);
  if (person === undefined) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: 'staff_id', reason: 'not_found' });

  const row = ctx.db.prepare(USED).get({ recipient: staff_id, today: ctx.state.business_day?.business_date ?? null, today_opened_at: ctx.state.business_day?.opened_at ?? 0 }) as { used_minor: number; open_requests: number }; // 1
  const open = ctx.db.prepare(OPEN_ADVANCES).all(staff_id) as Array<{ entry_id: string; amount_minor: number; at: number }>; // 2

  const config = ctx.branchConfig;
  const settings = config === null ? null : hubBilling(config).settings;
  const cap_minor = advanceCapOf(settings, config?.currency_code ?? 'PKR');
  return {
    staff_id,
    used_minor: row.used_minor,
    cap_minor,
    left_minor: Math.max(0, cap_minor - row.used_minor),
    open_requests: row.open_requests,
    open_advances: open.map((a) => ({ entry_id: a.entry_id, amount_minor: a.amount_minor, recorded_at: a.at, recipient_name: person.display_name ?? null })),
  };
}

export function registerAdvancesTodayQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'advances-today',
      sessionKind: 'device',
      session: 'required',
      querySchema: AdvancesTodayQuery,
      handle(ctx: QueryCtx, q) {
        return { data: advancesToday(ctx, q.staff_id) };
      },
    }),
  );
}
