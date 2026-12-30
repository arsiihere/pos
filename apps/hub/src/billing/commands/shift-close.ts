// 05 §6.17 `CountShift`, §6.18 `CloseShift { skip_count }`, §6.19 `HandoverCount` and the §3.14 kind `shift_variance`
// (task 21), §3.11, B23, H8-1, R-42, R-44. A count closes the shift in the same transaction (owner Q-2): the drawer
// is free at once and no payment can land on it again (B11: a money shift is an `open` one).
// Order (00 §3.7 pipeline, then the handler): Zod `.strict()` (400) → the grant `manage-own-shift` (403, the
// pipeline) → the shift (404 SHIFT_NOT_FOUND) → OPEN (409 SHIFT_NOT_OPEN not_open) → [HandoverCount: a drawer shift,
// 409 no_drawer_shift] → [CloseShift: `skip-blind-count`, 403 skip_not_granted, after the state as §6.18 orders it]
// → another person's shift needs `close-shift-for-others` (403, the scope-like check last, C8).
// Blind count (B23): no refusal carries an amount; `expected_minor` / `variance_minor` appear only in the count's own
// response (CountShift, HandoverCount — a handover reveals its own expected only).
// R-42: the command compares |variance| with the branch's `variance_threshold_minor` (strictly greater → the
// `shift_variance` request, raised here, dedupe `variance:<shift_id>`); `ShiftCounted.variance_alert_id` = its
// alert_id, null within the threshold. The fold never reads the threshold. H7-6: the shift's open `petty_cash`
// requests are closed `obsolete` (note `shift_closed`) in the same transaction and listed (`closed_requests`).
// ⚠️ 12r v0.9 (row K-1): + 1 on all three: the shift's open door payment returns (kind, `values.shift_id`).
// Statements (handler; the append and its folds are 00's; 01d's raise / closeMany their own bound), fixed whatever
// the payments or petty rows: CountShift — the shift (1), its open petty requests (1), the note (1, with a note):
// 2 / 3 (≤ 4); CloseShift — the shift with its open advances (1), the petty requests (1), the note (1): 2 / 3 (≤ 5);
// HandoverCount — ⚠️ 05 v1.0.40 DG-7: the shift (1), the receiver's open shift (1), the petty requests (1) = 3 (≤ 6). The kind's `apply`: the shift (1) on approve, 0 on reject; read-only.
// ⚠️ 05 v1.0.46 DB-44: ExplainDifference — the shift (1), the note (1, with a note): 1 / 2.
// Privacy: the note is free text → `hashOmit: ['note']` (H-4, H16-7), its text only in `bill_texts` (H3-5); events,
// values and details carry ids and amounts only.
import { countedMinorOfNotes, currencyExponent, DIFF_REASONS, DomainError } from '@pos/domain';
import {
  CashNotes,
  draftOf,
  HandoverCounted,
  HandoverCountedPayload,
  ShiftClosed,
  ShiftClosedPayload,
  ShiftCounted,
  ShiftCountedPayload,
  ShiftCountSkipped,
  ShiftCountSkippedPayload,
  ShiftDifferenceExplained,
  ShiftDifferenceExplainedPayload,
  ShiftOpened,
  ShiftOpenedPayload,
  ShiftVarianceSignedOff,
  ShiftVarianceSignedOffPayload,
  type AlertDetails,
  type AlertDisplay,
  type EventDraft,
} from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AlertApplyCtx, AnswerFacts } from '../../alerts/kinds.js';
import { alerts, type CloseItem } from '../../alerts/raise.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { registerBillKindApply } from '../kinds/seam.js';
import type {
  ShiftVarianceDetails,
  ShiftVarianceValues,
} from '../kinds/values.js';
import { MAX_FLOAT_MINOR } from './open-shift.js';
import { notReceivedOfShift } from '../queries/desk-money.js';

// ------------------------------------------------------------------------------------------------ payloads

/** A counted amount: 0 … 10¹² minor units (the float's bound, §6.15 H16-13). */
const Counted = z.number().int().min(0).max(MAX_FLOAT_MINOR);
/** §4.4: `note` ≤ 200. */
const Note = z.string().max(200).optional();

/**
 * ⚠️ 05 v1.0.41 DB-10 (owner R8): the blind count by notes — `notes` optional; with it `counted_minor` may be omitted
 * (the hub computes it); without it `counted_minor` is required (400, path `counted_minor`).
 */
const countedOrNotes = (p: { counted_minor?: number | undefined; notes?: CashNotes | undefined }, ctx: z.RefinementCtx): void => {
  if (p.counted_minor === undefined && p.notes === undefined)
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['counted_minor'], message: 'counted_minor or notes is required' });
};

/** ⚠️ 05 v1.0.59 QA7-3 (R7-3, R6-9): `reason_code` — required when the count differs from the expected cash */
const DiffReason = z.enum(DIFF_REASONS);
export const CountShiftPayload = z
  .object({ shift_id: z.string().min(1), counted_minor: Counted.optional(), notes: CashNotes.optional(), note: Note, reason_code: DiffReason.optional() })
  .strict()
  .superRefine(countedOrNotes);
export const CloseShiftPayload = z
  .object({
    shift_id: z.string().min(1),
    skip_count: z.literal(true),
    note: Note,
  })
  .strict();
/** ⚠️ 05 v1.0.40 DG-7: `to_staff_id` (who takes over) is required. */
export const HandoverCountPayload = z
  // ⚠️ 05 v1.0.61 QA8-3 (R8-3): + `note` (additive, as CountShift's) — the handover's "Don't know" needs one too
  .object({ shift_id: z.string().min(1), counted_minor: Counted.optional(), notes: CashNotes.optional(), to_staff_id: z.string().min(1).max(64), reason_code: DiffReason.optional(), note: Note })
  .strict()
  .superRefine(countedOrNotes);
/** ⚠️ 05 v1.0.46 DB-44: the counter's explanation of a pending difference (`note` ≤ 200, text only in bill_texts). */
export const ExplainDifferencePayload = z
  .object({ shift_id: z.string().min(1), reason_code: z.enum(DIFF_REASONS), note: Note })
  .strict();

/**
 * ⚠️ 05 v1.0.41 DB-10: the counted amount — from `notes` (Σ count × value × 10^exponent + coins) when sent, and a sent
 * `counted_minor` that differs → `VALIDATION_FAILED { field: 'counted_minor' }` (nothing written; no amount in the
 * refusal, B23); else the typed `counted_minor`. 0 statements (the branch currency from the config in memory).
 */
function countedOf(p: { counted_minor?: number | undefined; notes?: CashNotes | undefined }): number {
  if (p.notes === undefined) return p.counted_minor as number;
  const config = branchConfig();
  if (config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const fromNotes = countedMinorOfNotes(p.notes, currencyExponent(config.currency_code));
  if (fromNotes > MAX_FLOAT_MINOR || (p.counted_minor !== undefined && p.counted_minor !== fromNotes))
    throw new DomainError('VALIDATION_FAILED', { field: 'counted_minor' });
  return fromNotes;
}

// ------------------------------------------------------------------------------------------------ shared steps

interface ShiftRow {
  shift_id: string;
  staff_id: string;
  drawer_device_id: string | null;
  state: 'open' | 'closed';
  expected_cash_minor: number;
  variance_state: string | null;
  /** ⚠️ 05 v1.0.50 S5 / v1.0.54 R5-39: the shift's wallet money marked Not received — its own line, never in expected cash */
  not_received_minor: number;
}

const SHIFT = `SELECT shift_id, staff_id, drawer_device_id, state, expected_cash_minor, variance_state,
    ${notReceivedOfShift('shifts.shift_id')} AS not_received_minor FROM shifts WHERE shift_id = ?`;

/** CloseShift's one read: the shift and its open advances (G1-8: listed, never blocking). */
const SHIFT_WITH_ADVANCES = `SELECT s.shift_id, s.staff_id, s.drawer_device_id, s.state, s.expected_cash_minor, s.variance_state,
    ${notReceivedOfShift('s.shift_id')} AS not_received_minor,
    (SELECT json_group_array(json_object('entry_id', p.entry_id, 'amount_minor', p.amount_minor, 'advance_staff_id', p.advance_staff_id))
       FROM (SELECT entry_id, amount_minor, advance_staff_id FROM petty_cash
              WHERE shift_id = s.shift_id AND kind = 'advance' AND settled_at IS NULL ORDER BY at, entry_id) p) AS advances_json
  FROM shifts s WHERE s.shift_id = ?`;

type Db = CommandCtx['tx']['db'];

/**
 * The count's figures — ONE function for CountShift and its preview (⚠️ 05 v1.0.55 QA5-44): §3.7, the running fold.
 * ⚠️ 05 v1.0.54 R5-39 (S5 clarified): expected cash counts CASH only — the shift's wallet money marked Not received is
 * its own line (`not_received_minor`), never in the expected or the difference.
 */
export function countFigures(row: Pick<ShiftRow, 'expected_cash_minor' | 'not_received_minor'>, counted_minor: number): { expected_minor: number; variance_minor: number; not_received_minor: number } {
  const expected_minor = row.expected_cash_minor;
  return { expected_minor, variance_minor: counted_minor - expected_minor, not_received_minor: row.not_received_minor };
}

/** 404 / 409 not_open. */
function requireOpen(row: ShiftRow | undefined, shift_id: string): ShiftRow {
  if (row === undefined) throw new DomainError('SHIFT_NOT_FOUND', { shift_id });
  if (row.state !== 'open')
    throw new DomainError('SHIFT_NOT_OPEN', { reason: 'not_open' });
  return row;
}

/** §6.17–§6.19 (H6-7): another person's shift also needs `close-shift-for-others` (branch only, 01b). Last (C8). */
function requireOwnOrOthers(ctx: CommandCtx, row: ShiftRow): string {
  const staff_id = ctx.actor.staffId;
  if (staff_id === null)
    throw new DomainError('PERMISSION_DENIED', {
      permission: 'manage-own-shift',
      grant: 'not_granted',
    });
  if (
    row.staff_id !== staff_id &&
    ctx.directory.resolve(staff_id, 'close-shift-for-others').grant !==
      'allowed'
  ) {
    throw new DomainError('PERMISSION_DENIED', {
      permission: 'close-shift-for-others',
    });
  }
  return staff_id;
}

/**
 * ⚠️ 05 v1.0.61 QA8-3 (R8-3): THE rule for a difference's reason — "Don't know" (`unknown`) is a reason only with a typed
 * note; one check for every path that takes one (CountShift, HandoverCount, ExplainDifference). The refusal names
 * the field only (the blind count holds).
 */
function requireNoteForUnknown(reason_code: string | undefined, note: string | undefined): void {
  if (reason_code === 'unknown' && (note === undefined || note.trim() === ''))
    throw new DomainError('VALIDATION_FAILED', { field: 'note', issues: [{ path: 'note', message: '"Don\'t know" needs a note' }] });
}

function noteOf(
  ctx: CommandCtx,
  note: string | undefined,
): { note_id: string | null; has_note: boolean; text: string | null } {
  if (note === undefined || note.trim() === '')
    return { note_id: null, has_note: false, text: null };
  return { note_id: ctx.ids.next(), has_note: true, text: note };
}

/** 1 statement (hub state, never synced): `bill_texts (subject_id = note_id, field 'note')`. */
function writeNote(
  db: Db,
  n: { note_id: string | null; text: string | null },
): void {
  if (n.note_id === null || n.text === null) return;
  db.prepare(
    `INSERT INTO bill_texts (subject_id, field, text) VALUES (?, 'note', ?)`,
  ).run(n.note_id, n.text);
}

function envelopeOf(ctx: CommandCtx): {
  occurred_at: number;
  actor_id: string | null;
  device_id: string;
} {
  return {
    occurred_at: ctx.clock.branchNow(),
    actor_id: ctx.actor.staffId,
    device_id: ctx.actor.deviceId,
  };
}

/**
 * H7-6: the shift's open `petty_cash` requests (1 statement, 01d listOpen by kind; `values.shift_id` is the shift
 * the entry would land on), closed `obsolete` with note `shift_closed` (01d closeMany, its own bound).
 */
function closePettyRequests(
  ctx: CommandCtx,
  shift_id: string,
): { events: EventDraft[]; closed: string[] } {
  // ⚠️ 05 v1.0.40 DG-3: and its open `petty_settle` requests; both kinds' subject is the shift (still 1 statement)
  const open = alerts
    .listOpen(ctx.tx.db, { subject: { stream_type: 'shift', stream_id: shift_id } })
    .filter((a) => (a.kind === 'petty_cash' || a.kind === 'petty_settle') && (a.values as { shift_id?: unknown }).shift_id === shift_id); // 1
  // ⚠️ 12r v0.9 (row K-1; 01d v1.3.50): and its open door payment returns — the drawer that would pay is closed; their subject
  // is the order, so a second lookup
  open.push(...alerts.listOpen(ctx.tx.db, { kind: 'door_payment_return' }).filter((a) => (a.values as { shift_id?: unknown }).shift_id === shift_id)); // 1
  if (open.length === 0) return { events: [], closed: [] };
  const items: CloseItem[] = open.map((a) => ({
    alert_id: a.alert_id,
    reason: 'obsolete',
    note: 'shift_closed',
  }));
  return {
    events: alerts.closeMany(ctx, items),
    closed: open.map((a) => a.alert_id),
  };
}

function closedDraft(
  ctx: CommandCtx,
  shift_id: string,
  closed_by: string,
  note: { note_id: string | null; has_note: boolean },
): EventDraft {
  const payload = ShiftClosedPayload.parse({
    shift_id,
    closed_by,
    has_note: note.has_note,
    note_id: note.note_id,
    alert_id: null,
    approver_staff_id: null,
  });
  return draftOf(ShiftClosed, {
    stream_type: 'shift',
    stream_id: shift_id,
    payload,
    ...envelopeOf(ctx),
  });
}

// ------------------------------------------------------------------------------------------------ CountShift

export interface CountShiftResult {
  shift_id: string;
  closed: true;
  expected_minor: number;
  variance_minor: number;
  /** ⚠️ 05 v1.0.54 R5-39: the shift's wallet money marked Not received — its own shortage line, never in the cash difference */
  not_received_minor: number;
  sign_off: { alert_id: string } | null;
  /** H7-6: the petty_cash requests closed obsolete by this count */
  closed_requests: string[];
}

function countShift(
  ctx: CommandCtx,
  p: z.infer<typeof CountShiftPayload>,
): { events: EventDraft[]; result: CountShiftResult } {
  const db = ctx.tx.db;
  const counted_minor = countedOf(p); // DB-10
  const row = requireOpen(
    db.prepare(SHIFT).get(p.shift_id) as ShiftRow | undefined,
    p.shift_id,
  ); // 1
  const by = requireOwnOrOthers(ctx, row);
  requireNoteForUnknown(p.reason_code, p.note); // QA8-3
  const note = noteOf(ctx, p.note);
  writeNote(db, note); // 1 with a note
  const c = countAndClose(ctx, row, counted_minor, by, note, p.notes, p.reason_code);
  return {
    events: c.events,
    result: {
      shift_id: row.shift_id,
      closed: true,
      expected_minor: c.expected_minor,
      variance_minor: c.variance_minor,
      not_received_minor: c.not_received_minor,
      sign_off: c.sign_off,
      closed_requests: c.closed_requests,
    },
  };
}

/**
 * §6.17's count + close, shared with §6.19 (⚠️ 05 v1.0.40 DG-7: a handover closes the giver's shift exactly as a count,
 * B16 — its shortage goes for sign-off like a close shortage). Statements: the open petty requests (1); the raise and
 * closeMany are 01d's.
 */
function countAndClose(
  ctx: CommandCtx,
  row: ShiftRow,
  counted_minor: number,
  by: string,
  note: { note_id: string | null; has_note: boolean },
  notes?: CashNotes | undefined,
  reason_code?: (typeof DIFF_REASONS)[number] | undefined,
): { events: EventDraft[]; expected_minor: number; variance_minor: number; not_received_minor: number; sign_off: { alert_id: string } | null; closed_requests: string[] } {
  const config = branchConfig();
  if (config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');

  const { expected_minor, variance_minor } = countFigures(row, counted_minor);
  // ⚠️ 05 v1.0.59 QA7-3 (R7-3, R6-9): a shift with ANY difference cannot close until a reason is given — the refusal
  // names the field only (never a figure: the blind count holds); nothing is written
  if (variance_minor !== 0 && reason_code === undefined) {
    throw new DomainError('VALIDATION_FAILED', { field: 'reason_code', issues: [{ path: 'reason_code', message: 'a reason is required when the count differs' }] });
  }

  // ⚠️ 05 v1.0.57 P7 (R6-9, replaces R-42's threshold for the count): any difference raises the request, in this transaction
  let raised: { alert_id: string; events: EventDraft[] } | null = null;
  if (variance_minor !== 0 /* ⚠️ 05 v1.0.57 P7 (R6-9): ANY difference, short or extra */) {
    const values: ShiftVarianceValues = {
      shift_id: row.shift_id,
      note_id: note.note_id,
      has_note: note.has_note,
    };
    // ⚠️ 05 v1.0.46 DB-44 (01d v1.3.14 DN-7): + counted / expected on the approver's card (the reason and note come
    // with ExplainDifference; the note never in an event, H3-5)
    const details: ShiftVarianceDetails = { amount: variance_minor, counted_minor, expected_minor };
    const display: AlertDisplay = {
      kind_label_key: 'alert.shift_variance.lock',
      table_code: null,
      point_code: null,
      requester_name: ctx.directory.get(by)?.display_name ?? null,
      device_name: null,
    };
    const r = alerts.raise(ctx, {
      kind: 'shift_variance',
      subject: { stream_type: 'shift', stream_id: row.shift_id },
      target: { kind: 'answerers' },
      values,
      details: details as AlertDetails,
      display,
      dedupe_key: `variance:${row.shift_id}`,
      requester_staff_id: by,
      request: {}, // §3.14, H1-1: holders of close-shift-for-others, whatever the requester's grant
    });
    raised = { alert_id: r.alert_id, events: r.events };
  }

  const counted = ShiftCountedPayload.parse({
    shift_id: row.shift_id,
    counted_minor,
    expected_minor,
    variance_minor,
    by_staff_id: by,
    ...(notes === undefined ? {} : { notes }), // DB-10, R29 additive
    variance_alert_id: raised?.alert_id ?? null,
  });
  const petty = closePettyRequests(ctx, row.shift_id); // 1
  const events: EventDraft[] = [
    draftOf(ShiftCounted, {
      stream_type: 'shift',
      stream_id: row.shift_id,
      payload: counted,
      ...envelopeOf(ctx),
    }),
    closedDraft(ctx, row.shift_id, by, note),
    // ⚠️ 05 v1.0.59 QA7-3: the reason, written with the count (ExplainDifference's event; the count's note rides with it)
    // before the request, so the manager's card has it from the first send
    ...(raised === null || reason_code === undefined
      ? []
      : [
          draftOf(ShiftDifferenceExplained, {
            stream_type: 'shift',
            stream_id: row.shift_id,
            payload: ShiftDifferenceExplainedPayload.parse({ shift_id: row.shift_id, alert_id: raised.alert_id, reason_code, note_id: note.note_id, has_note: note.has_note }),
            ...envelopeOf(ctx),
          }),
        ]),
    ...(raised?.events ?? []),
    ...petty.events,
  ];
  return {
    events,
    expected_minor,
    variance_minor,
    not_received_minor: row.not_received_minor,
    sign_off: raised === null ? null : { alert_id: raised.alert_id },
    closed_requests: petty.closed,
  };
}

// ------------------------------------------------------------------------------------------------ CloseShift

export interface CloseShiftResult {
  closed: { shift_id: string };
  /** G1-8: open advances of the shift, listed, never blocking */
  open_advances: Array<{
    entry_id: string;
    amount_minor: number;
    advance_staff_id: string | null;
  }>;
  closed_requests: string[];
}

function closeShift(
  ctx: CommandCtx,
  p: z.infer<typeof CloseShiftPayload>,
): { events: EventDraft[]; result: CloseShiftResult } {
  const db = ctx.tx.db;
  const got = db.prepare(SHIFT_WITH_ADVANCES).get(p.shift_id) as
    (ShiftRow & { advances_json: string }) | undefined; // 1
  const row = requireOpen(got, p.shift_id);
  const staff_id = ctx.actor.staffId;
  if (
    staff_id === null ||
    ctx.directory.resolve(staff_id, 'skip-blind-count').grant !== 'allowed'
  ) {
    throw new DomainError('PERMISSION_DENIED', { reason: 'skip_not_granted' });
  }
  const by = requireOwnOrOthers(ctx, row);
  const note = noteOf(ctx, p.note);
  writeNote(db, note); // 1 with a note
  const petty = closePettyRequests(ctx, row.shift_id); // 1
  const skipped = ShiftCountSkippedPayload.parse({ shift_id: row.shift_id });
  const events: EventDraft[] = [
    draftOf(ShiftCountSkipped, {
      stream_type: 'shift',
      stream_id: row.shift_id,
      payload: skipped,
      ...envelopeOf(ctx),
    }),
    closedDraft(ctx, row.shift_id, by, note),
    ...petty.events,
  ];
  const open_advances = JSON.parse(
    (got as { advances_json: string }).advances_json,
  ) as CloseShiftResult['open_advances'];
  return {
    events,
    result: {
      closed: { shift_id: row.shift_id },
      open_advances,
      closed_requests: petty.closed,
    },
  };
}

// ------------------------------------------------------------------------------------------------ HandoverCount

export interface HandoverCountResult {
  shift_id: string;
  counted_minor: number;
  expected_minor: number;
  variance_minor: number;
  /** ⚠️ 05 v1.0.54 R5-39 */
  not_received_minor: number;
  /** ⚠️ DG-7, B16: the giver's shortage / overage over the threshold goes for sign-off, as a close */
  sign_off: { alert_id: string } | null;
  /** ⚠️ DG-7: the receiver's new drawer shift on the same device */
  to_shift_id: string;
}

/** DG-7: the receiver's open shift, if any. 1 statement. */
const RECEIVER_SHIFT = `SELECT shift_id FROM shifts WHERE staff_id = ? AND state = 'open'`;

/**
 * ⚠️ 05 v1.0.40 DG-7 (owner 2026-11-29 DESK-QA, D-3): a handover names who takes over. The giver's drawer shift is
 * counted and closed as `CountShift` (sign-off over the threshold, B16; its open petty requests obsolete), and the
 * receiver's drawer shift opens on the same device with the counted cash as its float (no drawer kick: the drawer
 * already holds it). From then on the receiver's payments land in the receiver's own shift (DG-6).
 * Order: the shift (404 / 409 not_open) → a drawer shift (409 no_drawer_shift) → the receiver: not the shift's person
 * (422 VALIDATION_FAILED), in the directory with `manage-own-shift` allowed (422 CONFIG_REFERENCE_INVALID
 * `to_staff_id`), no open shift (409 SHIFT_ALREADY_OPEN) → another person's shift: `close-shift-for-others` (C8, last).
 * Statements: the shift (1), the receiver's shift (1), the open petty requests (1) = 3 (≤ 6; 01d's raise its own).
 */
function handoverCount(
  ctx: CommandCtx,
  p: z.infer<typeof HandoverCountPayload>,
): { events: EventDraft[]; result: HandoverCountResult } {
  const db = ctx.tx.db;
  const counted_minor = countedOf(p); // DB-10
  const row = requireOpen(
    db.prepare(SHIFT).get(p.shift_id) as ShiftRow | undefined,
    p.shift_id,
  ); // 1
  const drawer_device_id = row.drawer_device_id;
  if (drawer_device_id === null)
    throw new DomainError('SHIFT_NOT_OPEN', { reason: 'no_drawer_shift' });
  if (p.to_staff_id === row.staff_id)
    throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'to_staff_id', message: 'the receiver is the shift\'s own person' }] });
  if (ctx.directory.get(p.to_staff_id) === undefined || ctx.directory.resolve(p.to_staff_id, 'manage-own-shift').grant !== 'allowed')
    throw new DomainError('CONFIG_REFERENCE_INVALID', { field: 'to_staff_id', reason: 'not_found' });
  const theirs = db.prepare(RECEIVER_SHIFT).pluck().get(p.to_staff_id) as string | undefined; // 1
  if (theirs !== undefined) throw new DomainError('SHIFT_ALREADY_OPEN', { shift_id: theirs });
  const by = requireOwnOrOthers(ctx, row);
  const day = ctx.state.business_day;
  if (day === null || day.closed_at !== null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');

  // ⚠️ 05 v1.0.61 QA8-3 (R8-3): the handover's note is stored as the count's (was dropped: note_id null)
  requireNoteForUnknown(p.reason_code, p.note);
  const note = noteOf(ctx, p.note);
  writeNote(db, note); // 1 with a note
  const c = countAndClose(ctx, row, counted_minor, by, note, p.notes, p.reason_code); // 1
  const to_shift_id = ctx.ids.next();
  const handed = HandoverCountedPayload.parse({
    shift_id: row.shift_id,
    counted_minor,
    ...(p.notes === undefined ? {} : { notes: p.notes }), // DB-10
    expected_minor: c.expected_minor,
    variance_minor: c.variance_minor,
    by_staff_id: by,
    to_staff_id: p.to_staff_id,
    to_shift_id,
  });
  const opened = ShiftOpenedPayload.parse({
    shift_id: to_shift_id,
    staff_id: p.to_staff_id,
    drawer_device_id,
    float_minor: counted_minor,
    business_date: day.business_date,
  });
  return {
    events: [
      // the record first (the shift is still open for its fold), then the count + close, then the receiver's shift
      draftOf(HandoverCounted, { stream_type: 'shift', stream_id: row.shift_id, payload: handed, ...envelopeOf(ctx) }),
      ...c.events,
      draftOf(ShiftOpened, { stream_type: 'shift', stream_id: to_shift_id, payload: opened, ...envelopeOf(ctx) }),
    ],
    result: {
      shift_id: row.shift_id,
      counted_minor,
      expected_minor: c.expected_minor,
      variance_minor: c.variance_minor,
      not_received_minor: c.not_received_minor,
      sign_off: c.sign_off,
      to_shift_id,
    },
  };
}

// ------------------------------------------------------------------------------------------------ ExplainDifference

export interface ExplainDifferenceResult {
  shift_id: string;
  alert_id: string;
  reason_code: (typeof DIFF_REASONS)[number];
  has_note: boolean;
}

/** DB-44: the shift's counter and its variance request. 1 statement. */
const SHIFT_VARIANCE = `SELECT shift_id, closed_by, variance_state, variance_alert_id FROM shifts WHERE shift_id = ?`;

/**
 * ⚠️ 05 v1.0.46 DB-44 (lead ruling 2026-11-29, G-13): after a count raised the `shift_variance` request, the counter
 * explains the difference (the desk's reason chip and an optional note); the approver's card reads it back
 * (`GET /queries/variance-reason`). A later explanation replaces the earlier one (the read takes the latest event).
 * Order: Zod (400) → `manage-own-shift` (403, the pipeline) → the shift (404 SHIFT_NOT_FOUND) → a pending variance
 * request (`variance_state` 'pending' with its alert, else 400 VALIDATION_FAILED `no_pending_difference`) → the
 * person who counted it (`closed_by`; else 403 PERMISSION_DENIED `not_counter`, the scope-like check last, C8).
 * Statements: the shift (1), the note (1, with a note) = 1 / 2. Privacy: the note's text only in bill_texts (H3-5).
 */
function explainDifference(
  ctx: CommandCtx,
  p: z.infer<typeof ExplainDifferencePayload>,
): { events: EventDraft[]; result: ExplainDifferenceResult } {
  const db = ctx.tx.db;
  const row = db.prepare(SHIFT_VARIANCE).get(p.shift_id) as
    | { shift_id: string; closed_by: string | null; variance_state: string | null; variance_alert_id: string | null }
    | undefined; // 1
  if (row === undefined) throw new DomainError('SHIFT_NOT_FOUND', { shift_id: p.shift_id });
  const alert_id = row.variance_alert_id;
  if (row.variance_state !== 'pending' || alert_id === null)
    throw new DomainError('VALIDATION_FAILED', { field: 'shift_id', issue: 'no_pending_difference' });
  const staff_id = ctx.actor.staffId;
  if (staff_id === null || row.closed_by !== staff_id) throw new DomainError('PERMISSION_DENIED', { reason: 'not_counter' });
  requireNoteForUnknown(p.reason_code, p.note); // QA8-3
  const note = noteOf(ctx, p.note);
  writeNote(db, note); // 1 with a note
  const payload = ShiftDifferenceExplainedPayload.parse({
    shift_id: row.shift_id,
    alert_id,
    reason_code: p.reason_code,
    note_id: note.note_id,
    has_note: note.has_note,
  });
  return {
    events: [draftOf(ShiftDifferenceExplained, { stream_type: 'shift', stream_id: row.shift_id, payload, ...envelopeOf(ctx) })],
    result: { shift_id: row.shift_id, alert_id, reason_code: p.reason_code, has_note: note.has_note },
  };
}

// ------------------------------------------------------------------------------------------------ the sign-off

/**
 * §3.14 `apply` of `shift_variance`, a sign-off: approve → `outcome: 'approved'`, reject → `'disputed'` (a record
 * only, Q-4); never reopens the shift. Approve re-checks, read-only, the shift's `variance_state` is still `pending`
 * (1 statement), else throws and the answer is refused; reject re-checks nothing (H7-5, 0 statements).
 * R-44: `business_date` = the open business day in this answer transaction (`ctx.state`), not the shift's day.
 * The approver is `answer.answerer_staff_id` (01d), never `actor_id`.
 */
export function applyShiftVariance(
  ctx: AlertApplyCtx<ShiftVarianceValues, ShiftVarianceDetails>,
  answer: AnswerFacts,
): EventDraft[] {
  const v = ctx.alert.values;
  // ⚠️ 05 v1.0.57 P8 (R6-10): an After close sign-off is its answer (on the alert) — the closed shift never changes
  if (v.after_close === true) return [];
  const day = ctx.state.business_day;
  // Defence only: the event needs an open day. Unreachable under the owner ruling of 2026-11-20 (05 v1.0.18, built in
  // task 25): CloseBusinessDay is refused while any shift_variance request is pending, so an answer always has a day.
  if (day === null || day.closed_at !== null)
    throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  if (answer.decision === 'approve') {
    const row = ctx.tx.db.prepare(SHIFT).get(v.shift_id) as
      ShiftRow | undefined; // 1
    if (row === undefined || row.variance_state !== 'pending') {
      throw new DomainError('SHIFT_NOT_OPEN', { reason: 'not_open' }); // inferred: no pending variance to sign off
    }
  }
  const payload = ShiftVarianceSignedOffPayload.parse({
    shift_id: v.shift_id,
    outcome: answer.decision === 'approve' ? 'approved' : 'disputed',
    alert_id: ctx.alert.alert_id,
    approver_staff_id: answer.answerer_staff_id,
    business_date: day.business_date,
  });
  return [
    draftOf(ShiftVarianceSignedOff, {
      stream_type: 'shift',
      stream_id: v.shift_id,
      payload,
      ...envelopeOf(ctx),
    }),
  ];
}

// 05 §3.14, PL-5 seam (task 9 reviewers' rule): module top level, a module-level function, never a closure.
registerBillKindApply('shift_variance', { apply: applyShiftVariance });

// ------------------------------------------------------------------------------------------------ commands

export const CountShift = defineCommand({
  commandType: 'CountShift',
  payloadSchema: CountShiftPayload,
  sessionKind: 'device',
  permission: 'manage-own-shift',
  hashOmit: ['note'], // row H-4, H16-7
  handle: (ctx, p) => countShift(ctx, p),
});

export const CloseShift = defineCommand({
  commandType: 'CloseShift',
  payloadSchema: CloseShiftPayload,
  sessionKind: 'device',
  permission: 'manage-own-shift',
  hashOmit: ['note'],
  handle: (ctx, p) => closeShift(ctx, p),
});

export const HandoverCount = defineCommand({
  commandType: 'HandoverCount',
  payloadSchema: HandoverCountPayload,
  sessionKind: 'device',
  permission: 'manage-own-shift',
  handle: (ctx, p) => handoverCount(ctx, p),
});

export const ExplainDifference = defineCommand({
  commandType: 'ExplainDifference',
  payloadSchema: ExplainDifferencePayload,
  sessionKind: 'device',
  permission: 'manage-own-shift',
  hashOmit: ['note'], // H-4, H16-7
  handle: (ctx, p) => explainDifference(ctx, p),
});

// ------------------------------------------------------------------------------------------------ the preview

/**
 * ⚠️ 05 v1.0.55 QA5-44 (R5-44; lead ruling: blind close = count → show the difference → confirm close; the shift
 * closes only on the confirm): `GET /queries/shift-count-preview?shift_id&counted_minor` → `{ shift_id, counted_minor,
 * expected_minor, variance_minor, not_received_minor, sign_off }` — CountShift's own figures (`countFigures`) for a count the cashier has
 * ALREADY entered, written nowhere: no event, no request, the shift stays open. B23 holds: the expected figure is
 * only ever read back with a count. Order as CountShift: the grant `manage-own-shift` (403) → the shift (404
 * SHIFT_NOT_FOUND) → open (409 SHIFT_NOT_OPEN not_open) → another person's shift: `close-shift-for-others` (403, last).
 * `sign_off` = |variance| > the branch's `variance_threshold_minor` (the reason the close will ask). 1 statement.
 */
export const ShiftCountPreviewQuery = z.object({ shift_id: z.string().min(1).max(64), counted_minor: z.coerce.number().int().min(0).max(MAX_FLOAT_MINOR) }).strict();

function countPreview(ctx: QueryCtx, q: z.infer<typeof ShiftCountPreviewQuery>): { shift_id: string; counted_minor: number; expected_minor: number; variance_minor: number; not_received_minor: number; sign_off: boolean } {
  const staff_id = ctx.session?.staff_id ?? null;
  const grant = staff_id === null ? 'not_granted' : ctx.directory.resolve(staff_id, 'manage-own-shift').grant;
  if (grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'manage-own-shift', grant });
  const row = requireOpen(ctx.db.prepare(SHIFT).get(q.shift_id) as ShiftRow | undefined, q.shift_id); // 1
  if (row.staff_id !== staff_id && ctx.directory.resolve(staff_id as string, 'close-shift-for-others').grant !== 'allowed')
    throw new DomainError('PERMISSION_DENIED', { permission: 'close-shift-for-others' });
  const { expected_minor, variance_minor, not_received_minor } = countFigures(row, q.counted_minor);
  return { shift_id: row.shift_id, counted_minor: q.counted_minor, expected_minor, variance_minor, not_received_minor, sign_off: variance_minor !== 0 /* ⚠️ 05 v1.0.57 P7 (R6-9): ANY difference, short or extra */ };
}

export function registerShiftClose(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'shift-count-preview',
      sessionKind: 'device',
      session: 'required',
      querySchema: ShiftCountPreviewQuery,
      handle(ctx: QueryCtx, q) {
        return { data: countPreview(ctx, q) };
      },
    }),
  );
  const registry = commandRegistry(app);
  registry.register(CountShift);
  registry.register(ExplainDifference); // ⚠️ 05 v1.0.46 DB-44
  registry.register(CloseShift);
  registry.register(HandoverCount);
}
