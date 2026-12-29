// ⚠️ 12 v1.4 §3.8 S-8, §6.1 #9 `RepayRiderShort`, #10 `WriteOffRiderShort` (05 v1.0.100 row BL-4; §11 task 10): the
// rider short ledger. A short a manager booked as owed (`RiderShortBooked`) is an open `rider_receivables` row.
// #9: `settle-rider-cash`; caller ≠ rider (403 own_request); cash into the caller's own open shift (05 DG-6
// `moneyShiftOf`, cash: another person's drawer → SHIFT_NOT_OPEN); `mode_id` an active cash mode (else
// PAYMENT_MODE_INVALID); amount ≤ open (RIDER_RECEIVABLE_EXCEEDED { open_minor }), closed → RIDER_RECEIVABLE_CLOSED.
// Event `RiderShortRepaid` (+ amount on that shift through the shifts fold). Statements 3: the receivable 1, the shift
// columns 1, (the open day is in memory) — plus the event.
// #10: `close-shift-for-others`, allowed (not approvable); caller ≠ rider; `other` needs the note; same amount errors.
// Event `RiderShortWrittenOff` (no cash); the note in `delivery_texts (write_off_id, write_off_note)`. Statements 2:
// the receivable 1, the note 0–1. Both audited (AU-1).
import { DomainError, ULID_RE } from '@pos/domain';
import { draftOf, RiderShortRepaid, RiderShortRepaidPayload, RiderShortWrittenOff, RiderShortWrittenOffPayload, type EventDraft } from '@pos/events';
import type { EngineState } from '@pos/engine';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hubBilling } from '../../billing/defaults.js';
import { MONEY_SHIFT_COLUMNS, moneyShiftOf, type MoneyShiftColumns } from '../../billing/commands/money-shift.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';

const Id = z.string().min(1).max(64);

export const RepayRiderShortPayload = z
  .object({ repayment_id: z.string().regex(ULID_RE), receivable_id: Id, amount_minor: z.number().int().min(1), mode_id: Id })
  .strict();

export const WriteOffRiderShortPayload = z
  .object({
    write_off_id: z.string().regex(ULID_RE),
    receivable_id: Id,
    amount_minor: z.number().int().min(1),
    reason_code: z.enum(['unrecoverable', 'left_job', 'other']),
    note: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .superRefine((p, c) => {
    if (p.reason_code === 'other' && p.note === undefined) c.addIssue({ code: 'custom', path: ['note'], message: 'required for other' });
  });

// 1: the receivable, what is left of it, and (⚠️ 12 v1.5 §6.1 common, review F-2) the move already under the client id
// ⚠️ Changed by 12r v0.10 DP-12b: less what a return covered; a lifted charge is no longer owed (closed)
const RECEIVABLE = `SELECT r.rider_staff_id, CASE WHEN r.lifted_at IS NULL THEN r.amount_minor - r.repaid_minor - r.written_off_minor - r.covered_minor ELSE 0 END AS open_minor,
  (SELECT m.receivable_id FROM rider_receivable_moves m WHERE m.move_id = @move_id) AS move_receivable,
  (SELECT m.kind FROM rider_receivable_moves m WHERE m.move_id = @move_id) AS move_kind
  FROM rider_receivables r WHERE r.receivable_id = @receivable_id`;

interface Receivable {
  rider_staff_id: string;
  open_minor: number;
  move_receivable: string | null;
  move_kind: 'repaid' | 'written_off' | 'covered' | 'lifted' | 'returned' | null;
}

/**
 * The receivable, open, ≥ amount; the caller is not its rider. `move` = the client id and its kind: the same move
 * already written → `same` (the caller answers `{ changed: false }` with what is open now, no other check); the id
 * on another receivable or kind → 409 DELIVERY_ID_ALREADY_EXISTS (no 500 on the moves key).
 */
function openReceivable(ctx: CommandCtx, receivable_id: string, amount_minor: number, move: { field: 'repayment_id' | 'write_off_id'; id: string; kind: 'repaid' | 'written_off' }): Receivable & { same: boolean } {
  const r = ctx.tx.db.prepare(RECEIVABLE).get({ receivable_id, move_id: move.id }) as Receivable | undefined; // 1
  if (r !== undefined && r.move_receivable !== null) {
    if (r.move_receivable === receivable_id && r.move_kind === move.kind) return { ...r, same: true };
    throw new DomainError('DELIVERY_ID_ALREADY_EXISTS', { field: move.field, id: move.id });
  }
  if (r === undefined) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'receivable_id', message: 'unknown receivable' }] });
  if (r.rider_staff_id === ctx.actor.staffId) throw new DomainError('PERMISSION_DENIED', { reason: 'own_request' });
  if (r.open_minor <= 0) throw new DomainError('RIDER_RECEIVABLE_CLOSED', { receivable_id });
  if (amount_minor > r.open_minor) throw new DomainError('RIDER_RECEIVABLE_EXCEEDED', { open_minor: r.open_minor });
  return { ...r, same: false };
}

function openDate(ctx: CommandCtx): string {
  const date = (ctx.state as EngineState).business_day?.business_date ?? null;
  if (date === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  return date;
}

const envelopeOf = (ctx: CommandCtx) => ({ occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId });

export const RepayRiderShort = defineCommand({
  commandType: 'RepayRiderShort',
  payloadSchema: RepayRiderShortPayload,
  sessionKind: 'device',
  permission: 'settle-rider-cash',
  handle(ctx, p): { events: EventDraft[]; result: { receivable_id: string; open_minor: number; changed: boolean } } {
    const r = openReceivable(ctx, p.receivable_id, p.amount_minor, { field: 'repayment_id', id: p.repayment_id, kind: 'repaid' });
    if (r.same) return { events: [], result: { receivable_id: p.receivable_id, open_minor: r.open_minor, changed: false } };
    const business_date = openDate(ctx);
    const config = branchConfig();
    const mode = config === null ? undefined : hubBilling(config).settings.payment_modes.find((m) => m.mode_id === p.mode_id && m.is_active);
    if (mode === undefined || mode.payment_class !== 'cash') throw new DomainError('PAYMENT_MODE_INVALID', { mode_id: p.mode_id });
    const cols = ctx.tx.db.prepare(`SELECT ${MONEY_SHIFT_COLUMNS}`).get({ device_id: ctx.actor.deviceId, staff_id: ctx.actor.staffId }) as MoneyShiftColumns; // 1
    const shift_id = moneyShiftOf(ctx, cols, true);
    const payload = RiderShortRepaidPayload.parse({ receivable_id: p.receivable_id, repayment_id: p.repayment_id, rider_staff_id: r.rider_staff_id, amount_minor: p.amount_minor, mode_id: p.mode_id, shift_id, business_date });
    const event = draftOf(RiderShortRepaid, { stream_type: 'delivery', stream_id: p.receivable_id, payload, ...envelopeOf(ctx) });
    return { events: [event], result: { receivable_id: p.receivable_id, open_minor: r.open_minor - p.amount_minor, changed: true } };
  },
});

export const WriteOffRiderShort = defineCommand({
  commandType: 'WriteOffRiderShort',
  payloadSchema: WriteOffRiderShortPayload,
  sessionKind: 'device',
  permission: 'close-shift-for-others',
  hashOmit: ['note'],
  handle(ctx, p): { events: EventDraft[]; result: { receivable_id: string; open_minor: number; changed: boolean } } {
    const r = openReceivable(ctx, p.receivable_id, p.amount_minor, { field: 'write_off_id', id: p.write_off_id, kind: 'written_off' });
    if (r.same) return { events: [], result: { receivable_id: p.receivable_id, open_minor: r.open_minor, changed: false } };
    const business_date = openDate(ctx);
    if (p.note !== undefined) ctx.tx.db.prepare("INSERT INTO delivery_texts (subject_id, field, text) VALUES (?, 'write_off_note', ?)").run(p.write_off_id, p.note); // 0–1
    const payload = RiderShortWrittenOffPayload.parse({ receivable_id: p.receivable_id, write_off_id: p.write_off_id, rider_staff_id: r.rider_staff_id, amount_minor: p.amount_minor, reason_code: p.reason_code, has_note: p.note !== undefined, business_date });
    const event = draftOf(RiderShortWrittenOff, { stream_type: 'delivery', stream_id: p.receivable_id, payload, ...envelopeOf(ctx) });
    return { events: [event], result: { receivable_id: p.receivable_id, open_minor: r.open_minor - p.amount_minor, changed: true } };
  },
});

export function registerRiderShortCommands(app: FastifyInstance): void {
  commandRegistry(app).register(RepayRiderShort);
  commandRegistry(app).register(WriteOffRiderShort);
}
