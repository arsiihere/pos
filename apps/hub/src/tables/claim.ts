import { DomainError, GUEST_ACTOR_ID, UNCLAIMED_HOLDER } from '@pos/domain';
import type { EventDraft, TableHolderChangedPayload, TableOpenedPayload } from '@pos/events';
import type { StaffDirectory } from '../auth/staff-directory.js';
import type { CommandCtx } from '../commands/registry.js';
import { branchConfig } from '../sync/branch-config-holder.js';

// 02q §3.5 H-1 – H-3 (02a row X-5): a seating that a guest's order opened belongs to the table's order taker when he is
// signed in, else to nobody (`UNCLAIMED_HOLDER`), until the first person who may take it does.

const LIVE_STAFF_SESSION = `SELECT 1 FROM staff_sessions WHERE staff_id = ? AND kind = 'staff' AND ended_at IS NULL LIMIT 1`;
const OPEN_SEATING = `SELECT s.state FROM seating_tables st JOIN seatings s ON s.seating_id = st.seating_id WHERE st.table_id = ?`;

/** H-2: an `allowed` take-order grant of `branch`, of `own_tables`, or of `my_floors` with this table's floor. 0 statements. */
export function mayClaim(directory: StaffDirectory, staff_id: string, table_id: string): boolean {
  const grant = directory.resolve(staff_id, 'take-order');
  if (grant.grant !== 'allowed') return false;
  if (grant.scope === 'branch' || grant.scope === 'own_tables') return true;
  const floor = branchConfig()?.floors.find((f) => f.tables.some((t) => t.table_id === table_id));
  return grant.scope === 'my_floors' && floor !== undefined && directory.floorsOf(staff_id).includes(floor.floor_id);
}

/** The claim: the holder change from nobody to `staff_id`, on the seating's primary table. */
export function claimDraft(ctx: Pick<CommandCtx, 'clock' | 'actor'>, seating: { seating_id: string; primary_table_id: string }, staff_id: string): EventDraft {
  const payload: TableHolderChangedPayload = {
    table_id: seating.primary_table_id,
    seating_id: seating.seating_id,
    from_staff_id: UNCLAIMED_HOLDER,
    to_staff_id: staff_id,
    reason: 'claimed',
    by_staff_id: staff_id,
  };
  return {
    stream_type: 'table',
    stream_id: seating.primary_table_id,
    event_type: 'TableHolderChanged',
    schema_version: 1,
    payload,
    occurred_at: ctx.clock.branchNow(),
    actor_id: staff_id,
    device_id: ctx.actor.deviceId,
  };
}

/**
 * H-3: called before a command's own holder check. The seating is nobody's, the call is live and the caller may claim →
 * the claim's draft (append it first) and the caller as the holder; else no draft and the holder as he is. 0 statements.
 */
export function claimIfUnclaimed(
  ctx: Pick<CommandCtx, 'clock' | 'actor' | 'directory' | 'queuedAt'>,
  seating: { seating_id: string; primary_table_id: string; holder_staff_id: string },
): { holder_staff_id: string; drafts: EventDraft[] } {
  const actor = ctx.actor.staffId;
  if (seating.holder_staff_id !== UNCLAIMED_HOLDER || actor === null || ctx.queuedAt !== null || !mayClaim(ctx.directory, actor, seating.primary_table_id)) {
    return { holder_staff_id: seating.holder_staff_id, drafts: [] };
  }
  return { holder_staff_id: actor, drafts: [claimDraft(ctx, seating, actor)] };
}

/**
 * H-1: a guest's order opens a FREE table. No TableLocked (the lock belongs to a tablet, T-1). Statements: 1 (the table's
 * seating) + 1 (the assigned order taker's live session, only when there is one).
 */
export function openSeatingForGuest(
  ctx: Pick<CommandCtx, 'tx' | 'ids' | 'clock'> & { directory: StaffDirectory },
  o: { table_id: string; party_size: number | null },
): { seating_id: string; primary_table_id: string; drafts: EventDraft[] } {
  const { table_id, party_size } = o;
  const known = branchConfig()?.floors.some((f) => f.tables.some((t) => t.table_id === table_id)) ?? false;
  if (!known) throw new DomainError('TABLE_NOT_FOUND', { table_id });
  const state = ctx.tx.db.prepare(OPEN_SEATING).pluck().get(table_id) as string | undefined;
  if (state !== undefined) throw new DomainError(state === 'NEEDS_CLEANING' ? 'TABLE_NEEDS_CLEANING' : 'TABLE_NOT_FREE', { table_id });
  const assigned = ctx.directory.assignedOrderTaker(table_id);
  const present = assigned !== null && ctx.tx.db.prepare(LIVE_STAFF_SESSION).get(assigned) !== undefined;
  const seating_id = ctx.ids.next();
  const payload: TableOpenedPayload = { table_id, seating_id, holder_staff_id: present ? assigned : UNCLAIMED_HOLDER, party_size };
  return {
    seating_id,
    primary_table_id: table_id,
    drafts: [
      {
        stream_type: 'table',
        stream_id: table_id,
        event_type: 'TableOpened',
        schema_version: 1,
        payload,
        occurred_at: ctx.clock.branchNow(),
        actor_id: GUEST_ACTOR_ID,
        device_id: GUEST_ACTOR_ID,
      },
    ],
  };
}
