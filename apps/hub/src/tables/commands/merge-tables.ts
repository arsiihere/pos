import { DomainError } from '@pos/domain';
import type { EventDraft, TablesMergedPayload } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { CommandCtx } from '../../commands/registry.js';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { alerts } from '../../alerts/raise.js';
import type { CloseItem } from '../../alerts/raise.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { claimIfUnclaimed } from '../claim.js';
import { HANDOVER_KIND, handoverDedupeKey } from '../handover.js';
import { checkMergeGuard } from '../merge-guard.js';
import { covers } from './move-table.js';

// 02a v1.1.3 §3.11, §6.10 `MergeTables` (T6, T17, T18, §3.14, §3.15, §4.1 row 04, C8).
// `table_id` FREE → joins S; `table_id` with seating S2 → S2 is absorbed (orders and tables move to S, S2 closes
// `merged`, its lock ends in the fold). Merge takes no lock.
// Statements: 3 reads (S + lock, the other side + lock, S2's orders; a join needs only 2) + the guard list's own
// + 2 `byDedupeKey` (1 for a join: there is no S2) + one `alerts.closeMany` when a handover is pending.
// Order of checks: S (T18, NEEDS_CLEANING), holder or force, the other side (T18, NEEDS_CLEANING, FREE and archived),
// R23, the floor (⚠️ v1.1.14 DN-16: MERGE_OTHER_FLOOR), locks on either side, the guard list (04 then 05, T-1), scope last over every table.
// §3.11 / §6.10: the pending handovers of S and S2 close `obsolete` in the same transaction, drafts after TablesMerged.

const MergeTablesPayload = z
  .object({
    into_table_id: z.string().min(1),
    into_seating_id: z.string().min(1),
    table_id: z.string().min(1),
    table_seating_id: z.string().min(1).nullable(),
  })
  .strict()
  .refine((p) => p.table_id !== p.into_table_id && p.table_seating_id !== p.into_seating_id, {
    message: 'the two sides of a merge must differ',
  });
type Payload = z.infer<typeof MergeTablesPayload>;

const SEATING_OF_TABLE = `SELECT s.seating_id AS seating_id, s.state AS state, s.holder_staff_id AS holder_staff_id, s.primary_table_id AS primary_table_id,
       l.staff_id AS lock_staff_id, l.device_id AS lock_device_id,
       (SELECT json_group_array(table_id) FROM (SELECT table_id FROM seating_tables WHERE seating_id = s.seating_id ORDER BY joined_at, table_id)) AS table_ids
  FROM seating_tables st
  JOIN seatings s ON s.seating_id = st.seating_id
  LEFT JOIN table_locks l ON l.table_id = s.primary_table_id
 WHERE st.table_id = ?`;

interface SeatingRow {
  seating_id: string;
  state: string;
  holder_staff_id: string;
  primary_table_id: string;
  lock_staff_id: string | null;
  lock_device_id: string | null;
  table_ids: string;
}

interface Result {
  seating_id: string;
  table_ids: string[];
}

function handle(ctx: CommandCtx, p: Payload): { events: EventDraft[]; result: Result } {
  const db = ctx.tx.db;
  const seatingOfTable = db.prepare(SEATING_OF_TABLE);
  const intoRow = seatingOfTable.get(p.into_table_id) as SeatingRow | undefined;
  // T18: no seating, or another one (into_seating_id is always the one shown).
  if (intoRow === undefined || intoRow.seating_id !== p.into_seating_id) {
    throw new DomainError('TABLE_SEATING_CHANGED', { table_id: p.into_table_id, seating_id: p.into_seating_id });
  }
  if (intoRow.state === 'NEEDS_CLEANING') throw new DomainError('TABLE_NEEDS_CLEANING', { table_id: p.into_table_id });
  // 02q H-3: nobody's table → the caller takes it in this batch and passes as its holder (both sides)
  const intoClaim = claimIfUnclaimed(ctx, intoRow);
  const into = { ...intoRow, holder_staff_id: intoClaim.holder_staff_id };

  const actor = ctx.actor.staffId;
  const holder = actor !== null && into.holder_staff_id === actor;
  // §3.15: only an `allowed` grant counts; requires_approval is denied.
  const force = actor === null ? null : ctx.directory.resolve(actor, 'force-release-table-lock');
  const forceScope = force !== null && force.grant === 'allowed' ? force.scope : null;
  if (!holder && forceScope === null) {
    throw new DomainError('PERMISSION_DENIED', {
      reason: 'not_holder',
      table_id: p.into_table_id,
      assigned_staff_id: ctx.directory.assignedOrderTaker(p.into_table_id),
      holder_staff_id: into.holder_staff_id,
    });
  }

  // The other side: FREE (join) or S2 (absorb); T18 both ways (a seating while null was shown, or none / another one).
  const other = seatingOfTable.get(p.table_id) as SeatingRow | undefined;
  if (other === undefined ? p.table_seating_id !== null : other.seating_id !== p.table_seating_id) {
    throw new DomainError('TABLE_SEATING_CHANGED', { table_id: p.table_id, seating_id: p.table_seating_id });
  }
  if (other !== undefined && other.state === 'NEEDS_CLEANING') {
    throw new DomainError('TABLE_NEEDS_CLEANING', { table_id: p.table_id });
  }
  if (other === undefined) {
    // §3.14 (AD-2): a free table absent from the branch config (or no config at all) is archived or unknown: fail closed.
    const config = branchConfig();
    if (config === null || !config.floors.some((f) => f.tables.some((t) => t.table_id === p.table_id))) {
      throw new DomainError('TABLE_NOT_FOUND', { table_id: p.table_id });
    }
  }

  const intoTables = JSON.parse(into.table_ids) as string[];
  const otherTables = other === undefined ? [p.table_id] : (JSON.parse(other.table_ids) as string[]);
  const otherClaim = other === undefined ? null : claimIfUnclaimed(ctx, other);
  const otherHolder = otherClaim === null ? null : otherClaim.holder_staff_id;

  // R23 (T6): any table of either side assigned to someone other than the caller, or S2 held by someone else,
  // needs the force grant. The first offender names the table. 02q H-3 (02a X-5b): a side the caller has just claimed is
  // his for every check of this command, whoever its tables are assigned to.
  let usedForceScope = holder ? null : forceScope;
  const offender = r23Offender(ctx, actor, [
    ...(intoClaim.drafts.length > 0 ? [] : intoTables.map((t) => ({ table_id: t, holder_staff_id: into.holder_staff_id }))),
    ...((otherClaim?.drafts.length ?? 0) > 0 ? [] : otherTables.map((t) => ({ table_id: t, holder_staff_id: otherHolder }))),
  ]);
  const s2Foreign = otherHolder !== null && otherHolder !== actor;
  if (offender !== null || s2Foreign) {
    if (forceScope === null) {
      throw new DomainError('PERMISSION_DENIED', {
        reason: 'other_owner',
        ...(offender ?? {
          table_id: p.table_id,
          assigned_staff_id: ctx.directory.assignedOrderTaker(p.table_id),
          holder_staff_id: otherHolder,
        }),
      });
    }
    usedForceScope = forceScope;
  }

  // ⚠️ 02a v1.1.14 §3.11 DN-16 (DN-G16; built v1.1.16 DN-25): same floor only — the joining table must be on the floor of
  // S's primary table (the config, memory; 0 statements). After the T18 checks and R23, before the locks and the guards.
  const config = branchConfig();
  const floorOf = (table_id: string) => config?.floors.find((f) => f.tables.some((t) => t.table_id === table_id))?.floor_id ?? null;
  const intoFloor = floorOf(into.primary_table_id);
  const otherFloor = floorOf(p.table_id);
  if (intoFloor !== null && otherFloor !== null && intoFloor !== otherFloor) {
    throw new DomainError('MERGE_OTHER_FLOOR', { table_id: p.table_id, floor_id: otherFloor, into_floor_id: intoFloor });
  }

  // A lock on either side by anyone other than (caller, this device), even the caller's own other device, blocks.
  checkLock(ctx, actor, into, p.into_table_id);
  if (other !== undefined) checkLock(ctx, actor, other, p.table_id);

  // §4.1 row 04, ⚠️ 02a v1.1.8 (05 row T-1): the guard list over either seating (04's pending void →
  // MERGE_BLOCKED_BY_VOID; 05's bill → BILL_HAS_PAYMENTS); the first non-null result is thrown.
  const seatingIds = other === undefined ? [into.seating_id] : [into.seating_id, other.seating_id];
  const blocked = checkMergeGuard(db, { seating_ids: seatingIds });
  if (blocked !== null) throw new DomainError(blocked.code, blocked.details);

  // Scope last (C8) over every table of both sides, for the take-order grant and for the force grant when it was used.
  // `own_tables` covers S's tables and a FREE table joining S when the caller holds S, and S2's when he holds S2.
  const named = [...intoTables, ...otherTables];
  const owned = new Map<string, boolean>([
    ...intoTables.map((t): [string, boolean] => [t, holder]),
    ...otherTables.map((t): [string, boolean] => [t, other === undefined ? holder : otherHolder === actor]),
  ]);
  const outside = new Set<string>();
  // Fail closed: no granting permission in the context means no scope, which covers nothing.
  const takeScope = ctx.permission !== null && 'scope' in ctx.permission ? ctx.permission.scope : 'none';
  for (const scope of [takeScope, usedForceScope]) {
    if (scope === null) continue;
    for (const t of named) if (!covers(ctx, scope, actor, owned.get(t) === true, t)) outside.add(t);
  }
  if (outside.size > 0) {
    throw new DomainError('PERMISSION_DENIED', { reason: 'outside_scope', table_ids: named.filter((t) => outside.has(t)) });
  }

  // T17: whole orders; every order of S2 (cancelled ones too) moves with the party.
  const orderIds =
    other === undefined
      ? []
      : (db.prepare('SELECT order_id FROM seating_orders WHERE seating_id = ? ORDER BY order_id').pluck().all(other.seating_id) as string[]);

  const payload: TablesMergedPayload = {
    into_seating_id: into.seating_id,
    into_table_id: p.into_table_id,
    table_ids: otherTables,
    absorbed_seating_id: other === undefined ? null : other.seating_id,
    order_ids: orderIds,
    by_staff_id: actor ?? '',
  };
  const event: EventDraft = {
    stream_type: 'table',
    stream_id: p.into_table_id,
    event_type: 'TablesMerged',
    schema_version: 1,
    payload,
    occurred_at: ctx.clock.branchNow(),
    actor_id: actor,
    device_id: ctx.actor.deviceId,
  };
  const pending: CloseItem[] = [];
  const note = `merged: ${p.table_id} into ${p.into_table_id}`;
  for (const seatingId of seatingIds) {
    const alertId = alerts.byDedupeKey(db, HANDOVER_KIND, handoverDedupeKey(seatingId));
    if (alertId !== null) pending.push({ alert_id: alertId, reason: 'obsolete', note });
  }
  const closed = pending.length === 0 ? [] : alerts.closeMany(ctx, pending);
  return { events: [...intoClaim.drafts, ...(otherClaim?.drafts ?? []), event, ...closed], result: { seating_id: into.seating_id, table_ids: [...intoTables, ...otherTables] } };
}

function r23Offender(
  ctx: CommandCtx,
  actor: string | null,
  tables: Array<{ table_id: string; holder_staff_id: string | null }>,
): { table_id: string; assigned_staff_id: string; holder_staff_id: string | null } | null {
  for (const t of tables) {
    const assignee = ctx.directory.assignedOrderTaker(t.table_id);
    if (assignee !== null && assignee !== actor) return { table_id: t.table_id, assigned_staff_id: assignee, holder_staff_id: t.holder_staff_id };
  }
  return null;
}

function checkLock(ctx: CommandCtx, actor: string | null, s: SeatingRow, table_id: string): void {
  if (s.lock_staff_id !== null && !(s.lock_staff_id === actor && s.lock_device_id === ctx.actor.deviceId)) {
    throw new DomainError('TABLE_ALREADY_LOCKED', {
      table_id,
      locked_by_staff_id: s.lock_staff_id,
      locked_by_name: ctx.directory.get(s.lock_staff_id)?.display_name ?? null,
    });
  }
}

export function registerMergeTables(app: FastifyInstance): void {
  commandRegistry(app).register(
    defineCommand({
      commandType: 'MergeTables',
      payloadSchema: MergeTablesPayload,
      sessionKind: 'device',
      permission: 'take-order',
      handle: (ctx, payload) => handle(ctx, payload),
    }),
  );
}
