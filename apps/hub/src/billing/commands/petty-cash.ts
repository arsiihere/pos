// 05 §6.20 `RecordPettyCash` (approvable) and `SettlePettyAdvance`, B24, §3.12, §3.14 kind `petty_cash` (task 22).
// Petty cash is cash only, on the caller's money shift (B11; ⚠️ 05 v1.0.40 DG-6: the caller's OWN open shift, never
// another person's drawer shift). An advance stays open until it is settled (spent + returned = amount); the settle may run on another shift,
// and the returned cash lands there (the `shifts` fold moves that shift's expected cash).
// Order (00 §3.7 pipeline, then the handler): Zod `.strict()` (400) → the grant on `record-petty-cash` (403;
// `requires_approval` passes Record only, which is approvable) → state: the money shift (`409 SHIFT_NOT_OPEN
// { reason: 'no_shift' }`), the category active (`422 CONFIG_REFERENCE_INVALID { field: 'category_id' }`), an advance's
// `advance_staff_id` in the directory (`422 … 'advance_staff_id'`) → scope (C8: the last refusal; the permission
// takes `branch` only, 01b) → grant `allowed` and amount ≤ `petty_cash_limit_minor`: the event + the drawer kick;
// else the `petty_cash` request (dedupe `petty:<command_id>`), answered by holders of `close-shift-for-others`.
// H6-15: never a check against the shift's expected cash (an overdraw shows as variance at the count) — ⚠️ 05 v1.0.52
// QA4-2 (R4-2): except a drop (cash to the safe): above the expected cash → 409 DROP_OVER_DRAWER, here and at approval.
// Settle: Zod → grant `allowed` (Settle is not approvable) → the advance (`404 PETTY_CASH_NOT_FOUND`, `409
// PETTY_ADVANCE_SETTLED`) → spent + returned = amount (`422 PETTY_SETTLE_MISMATCH { amount_minor }`) → the money
// shift (`409 SHIFT_NOT_OPEN`) → scope → `PettyCashSettled` with its own `note_id` (H4-4).
// Statements (00 envelope and 01d's raise excluded), fixed: Record — the read (1), the texts into `bill_texts` (1,
// with a paid_to or a note), the drawer kick printDocument (2, on a drawer with its own route printer) — ≤ 4;
// Settle — the read (1), the note (1, with a note) — ≤ 2. The kind's `apply`: the shift's state (1), read-only.
// ⚠️ 05 v1.0.41 DB-9 (owner 2026-11-29 R7, R2-12): kind `drop` — cash to the safe, on the caller's own open shift
// (DG-6, cash: another person's drawer → `SHIFT_NOT_OPEN { reason: 'drawer_of_other' }`), no category, no recipient, no
// paid-to, an optional `bag_no` (≤ 20); it ALWAYS raises the `petty_cash` request (as an advance, DG-2), whatever
// the grant and `petty_cash_limit_minor`; approve → `PettyCashDropped` (expected cash − amount; not an expense).
// Privacy: `paid_to` and `note` are free text → `hashOmit` (row H-4, H16-7); their text only in `bill_texts` under the
// `entry_id` (H3-5, R-48: the values and the events carry no `note_id`, only `has_paid_to` / `has_note`).
import { currencyExponent, DomainError, PETTY_KINDS } from '@pos/domain';
import {
  ADVANCE_DAILY_CAP_MAJOR,
  DRAWER_DROP_LIMIT_MAJOR,
  draftOf,
  PettyCashAdvanced,
  PettyCashAdvancedPayload,
  PettyCashDropped,
  PettyCashDroppedPayload,
  PettyCashIn,
  PettyCashInPayload,
  PettyCashOut,
  PettyCashOutPayload,
  PettyCashSettled,
  PettyCashSettledPayload,
  type AlertDetails,
  type AlertDisplay,
  type EventDraft,
} from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AlertApplyCtx, AnswerFacts } from '../../alerts/kinds.js';
import { alerts } from '../../alerts/raise.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { printDocument } from '../../print/api.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { hubBilling } from '../defaults.js';
import { MONEY_SHIFT_COLUMNS, moneyShiftOf, type MoneyShiftColumns } from './money-shift.js';
import { registerBillKindApply } from '../kinds/seam.js';
import type { BillRequestDetails, PettyCashDetails, PettyCashValues, PettySettleValues } from '../kinds/values.js';

// ------------------------------------------------------------------------------------------------ payloads

/** §6.20 (H16-13 scale, as `AddPayment`): 1 … 10¹² minor units. */
export const MAX_PETTY_MINOR = 1_000_000_000_000;
const Amount = z.number().int().min(1).max(MAX_PETTY_MINOR);
/** §4.4: `note` ≤ 200; `paid_to` (free text, the same bound). */
const Text = z.string().max(200);

/**
 * §6.20 `{ kind, amount_minor, category_id, paid_to?, advance_staff_id?, note? }`; `advance_staff_id` only on an advance.
 * ⚠️ 05 v1.0.41 DB-9: `{ kind: 'drop', amount_minor, bag_no?, note? }` — no category, recipient or paid-to; `bag_no`
 * (≤ 20) on a drop only; every other kind needs `category_id`.
 */
export const RecordPettyCashPayload = z
  .object({
    kind: z.enum(PETTY_KINDS),
    amount_minor: Amount,
    category_id: z.string().min(1).max(40).optional(),
    paid_to: Text.optional(),
    advance_staff_id: z.string().min(1).max(64).optional(),
    bag_no: z.string().max(20).optional(),
    note: Text.optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (p.kind !== 'advance' && p.advance_staff_id !== undefined) issue('advance_staff_id', 'only an advance names advance_staff_id');
    if (p.kind === 'drop') {
      if (p.category_id !== undefined) issue('category_id', 'a drop has no category');
      if (p.paid_to !== undefined) issue('paid_to', 'a drop has no paid_to');
    } else {
      if (p.category_id === undefined) issue('category_id', 'required');
      if (p.bag_no !== undefined) issue('bag_no', 'only a drop names bag_no');
    }
  });
type RecordPayload = z.infer<typeof RecordPettyCashPayload>;

/** §6.20 `{ entry_id, spent_minor, returned_minor, note? }`. */
export const SettlePettyAdvancePayload = z
  .object({
    entry_id: z.string().min(1).max(64),
    spent_minor: z.number().int().min(0).max(MAX_PETTY_MINOR),
    returned_minor: z.number().int().min(0).max(MAX_PETTY_MINOR),
    note: Text.optional(),
  })
  .strict();
type SettlePayload = z.infer<typeof SettlePettyAdvancePayload>;

export interface RecordPettyCashResult {
  entry_id: string;
  /** set when the entry waits for a `petty_cash` request (no event yet) */
  pending?: { alert_id: string; sent_to?: string[] }; // ⚠️ 05 v1.0.48 QB-7: sent_to on RecordPettyCash
}

/** ⚠️ 05 v1.0.40 DG-3 (D-1): a settle always waits for its `petty_settle` request. */
export interface SettlePettyAdvanceResult {
  entry_id: string;
  pending: { alert_id: string };
}

// ------------------------------------------------------------------------------------------------ shared steps

const LABELS = { lock: 'alert.petty_cash.lock' } as const;

// ⚠️ 05 v1.0.40 DG-4 (owner 2026-11-29 DESK-QA, D-1): what the recipient `@recipient` already has of the daily cap —
// every recorded advance to them on a shift of the business day `@today` (settled or not) plus the open `petty_cash`
// advance requests for them; 0 when `@recipient` is NULL (not an advance). A sub-select of the one read.
const ADVANCE_RECORDED = `(SELECT COALESCE(SUM(pc.amount_minor), 0) FROM petty_cash pc JOIN shifts sh ON sh.shift_id = pc.shift_id
    WHERE pc.kind = 'advance' AND pc.advance_staff_id = @recipient AND sh.business_date = @today)`;
// ⚠️ 05 v1.0.41 DB-18: exported — GET /queries/advances-today reads `used_minor` with this very sub-select (one Σ).
export const ADVANCE_USED = `(CASE WHEN @recipient IS NULL THEN 0 ELSE ${ADVANCE_RECORDED} +
  (SELECT COALESCE(SUM(json_extract(a.values_json, '$.amount_minor')), 0) FROM alerts a
    WHERE a.kind = 'petty_cash' AND a.state = 'open' AND json_extract(a.values_json, '$.kind') = 'advance'
      AND json_extract(a.values_json, '$.advance_staff_id') = @recipient) END)`;

/** ⚠️ 05 v1.0.40 DG-4: the branch cap, else 5 000 major units of the branch currency. */
export function advanceCapOf(settings: { advance_daily_cap_minor?: number | undefined } | null, currency_code: string): number {
  return settings?.advance_daily_cap_minor ?? ADVANCE_DAILY_CAP_MAJOR * 10 ** currencyExponent(currency_code);
}

/** ⚠️ 05 v1.0.41 DB-9 / DB-20: the branch's drawer limit for the cash-drop prompt, else 100 000 major units. */
export function drawerDropLimitOf(settings: { drawer_drop_limit_minor?: number | undefined } | null, currency_code: string): number {
  return settings?.drawer_drop_limit_minor ?? DRAWER_DROP_LIMIT_MAJOR * 10 ** currencyExponent(currency_code);
}

function capError(cap_minor: number, used_minor: number): DomainError {
  return new DomainError('PETTY_ADVANCE_CAP', { cap_minor, used_minor, left_minor: Math.max(0, cap_minor - used_minor) });
}

// B11 (⚠️ DG-6: the caller's own open shift; the device's drawer holder only to refuse cash at another's drawer); the device's own route printer for the
// drawer kick (R-57 pattern, as OpenShift: no zone / floor / default fallback). 1 statement.
// ⚠️ 05 v1.0.40 DG-6: the caller's own open shift only (money-shift.ts); petty cash is cash.
/**
 * ⚠️ 05 v1.0.50 R3-Q2 (QD-4, R3-4): the caller's open shift's petty cash out taken WITHOUT a manager — out + advance
 * entries of that shift that no `petty_cash` request approved (an approved entry carries its request's `entry_id` in
 * the request's values). The limit compares this total + the new entry, so 5,000 + 5,000 with limit 5,000 asks.
 */
const SHIFT_OUT_UNAPPROVED = `(SELECT COALESCE(SUM(pc.amount_minor), 0) FROM petty_cash pc
    WHERE pc.shift_id = (SELECT shift_id FROM shifts WHERE staff_id = @staff_id AND state = 'open') AND pc.kind IN ('out', 'advance')
      AND NOT EXISTS (SELECT 1 FROM alerts a WHERE a.kind = 'petty_cash' AND json_extract(a.values_json, '$.entry_id') = pc.entry_id))`;

const MONEY_SHIFT = `
SELECT ${MONEY_SHIFT_COLUMNS},
  (SELECT r.printer_id FROM bill_routes r JOIN printers p ON p.printer_id = r.printer_id AND p.archived_at IS NULL
    WHERE r.scope = 'device' AND r.ref_id = @device_id) AS device_route_printer,
  ${ADVANCE_USED} AS advance_used_minor,
  ${SHIFT_OUT_UNAPPROVED} AS shift_out_unapproved_minor`;

interface MoneyShiftRow extends MoneyShiftColumns {
  device_route_printer: string | null;
  advance_used_minor: number;
  /** ⚠️ 05 v1.0.50 R3-Q2 (QD-4): SHIFT_OUT_UNAPPROVED */
  shift_out_unapproved_minor: number;
}

// Settle: the advance and the caller's money shift in one read. 1 statement.
const SETTLE_READ = `
SELECT
  (SELECT kind FROM petty_cash WHERE entry_id = @entry_id) AS kind,
  (SELECT amount_minor FROM petty_cash WHERE entry_id = @entry_id) AS amount_minor,
  (SELECT settled_at FROM petty_cash WHERE entry_id = @entry_id) AS settled_at,
  (SELECT advance_staff_id FROM petty_cash WHERE entry_id = @entry_id) AS advance_staff_id,
  ${MONEY_SHIFT_COLUMNS},
  (SELECT alert_id FROM alerts WHERE kind = 'petty_settle' AND state = 'open' AND dedupe_key = 'petty_settle:' || @entry_id)
    AS pending_alert_id`;

interface SettleRow extends MoneyShiftColumns {
  kind: string | null;
  amount_minor: number | null;
  settled_at: number | null;
  /** ⚠️ 05 v1.0.47 QA-7 (01d DN-8): the advance's holder, the settle request's beneficiary */
  advance_staff_id: string | null;
  /** ⚠️ 05 v1.0.40 DG-3: the advance's open `petty_settle` request */
  pending_alert_id: string | null;
}

/** C8, last: `record-petty-cash` takes `branch` only (01b PERMISSION_SCOPES). 0 statements. */
function requireScope(ctx: CommandCtx): void {
  const scope =
    ctx.permission !== null && 'scope' in ctx.permission
      ? ctx.permission.scope
      : null;
  if (ctx.actor.staffId === null || scope !== 'branch')
    throw new DomainError('PERMISSION_DENIED', { reason: 'outside_scope' });
}

const present = (s: string | undefined): s is string =>
  s !== undefined && s.trim() !== '';

/**
 * 1 statement (hub state, never synced): the entry's texts under its `entry_id` (H3-5, R-48) — `paid_to` and / or
 * `note` in one INSERT; none when both are absent.
 */
function writeTexts(
  ctx: CommandCtx,
  entry_id: string,
  texts: { paid_to: string | null; note: string | null },
): void {
  const rows: Array<[string, string]> = [];
  if (texts.paid_to !== null) rows.push(['paid_to', texts.paid_to]);
  if (texts.note !== null) rows.push(['note', texts.note]);
  if (rows.length === 0) return;
  ctx.tx.db
    .prepare(
      `INSERT INTO bill_texts (subject_id, field, text) VALUES ${rows.map(() => '(?, ?, ?)').join(', ')}`,
    )
    .run(...rows.flatMap(([field, text]) => [entry_id, field, text]));
}

interface PettyEntry {
  entry_id: string;
  kind: (typeof PETTY_KINDS)[number];
  shift_id: string;
  amount_minor: number;
  /** null on a drop (DB-9) */
  category_id: string | null;
  has_paid_to: boolean;
  advance_staff_id: string | null;
  has_note: boolean;
  /** DB-9: a drop's bag number or null; absent on every other kind */
  bag_no?: string | null | undefined;
}

/** The petty-cash event of `kind` on the shift's stream. */
function pettyDraft(
  ctx: CommandCtx,
  e: PettyEntry,
  who: { requester: string; approver: string | null; alert_id: string | null },
): EventDraft {
  const payload = {
    entry_id: e.entry_id,
    shift_id: e.shift_id,
    amount_minor: e.amount_minor,
    category_id: e.category_id,
    has_paid_to: e.has_paid_to,
    advance_staff_id: e.advance_staff_id,
    has_note: e.has_note,
    requester_staff_id: who.requester,
    approver_staff_id: who.approver,
    alert_id: who.alert_id,
  };
  const envelope = {
    stream_type: 'shift' as const,
    stream_id: e.shift_id,
    occurred_at: ctx.clock.branchNow(),
    actor_id: ctx.actor.staffId,
    device_id: ctx.actor.deviceId,
  };
  if (e.kind === 'drop') {
    // ⚠️ 05 v1.0.41 DB-9
    return draftOf(PettyCashDropped, {
      ...envelope,
      payload: PettyCashDroppedPayload.parse({
        entry_id: e.entry_id,
        shift_id: e.shift_id,
        amount_minor: e.amount_minor,
        bag_no: e.bag_no ?? null,
        has_note: e.has_note,
        requester_staff_id: who.requester,
        approver_staff_id: who.approver,
        alert_id: who.alert_id,
      }),
    });
  }
  switch (e.kind) {
    case 'advance':
      return draftOf(PettyCashAdvanced, {
        ...envelope,
        payload: PettyCashAdvancedPayload.parse(payload),
      });
    case 'out':
      return draftOf(PettyCashOut, {
        ...envelope,
        payload: PettyCashOutPayload.parse(payload),
      });
    case 'in':
      return draftOf(PettyCashIn, {
        ...envelope,
        payload: PettyCashInPayload.parse(payload),
      });
  }
}

// ------------------------------------------------------------------------------------------------ RecordPettyCash

function recordPettyCash(
  ctx: CommandCtx,
  p: RecordPayload,
  command_id: string,
): { events: EventDraft[]; result: RecordPettyCashResult } {
  const staff_id = ctx.actor.staffId;
  if (staff_id === null)
    throw new DomainError('PERMISSION_DENIED', {
      permission: 'record-petty-cash',
      grant: 'not_granted',
    });

  // the money shift (B11), state open
  const recipient = p.kind === 'advance' ? (p.advance_staff_id ?? null) : null;
  const r = ctx.tx.db
    .prepare(MONEY_SHIFT)
    .get({
      device_id: ctx.actor.deviceId,
      staff_id,
      recipient,
      today: ctx.state.business_day?.business_date ?? null,
    }) as MoneyShiftRow; // 1
  const shift_id = moneyShiftOf(ctx, r, true); // DG-6

  // the category: active in the branch's billing settings (owner-edited, built-in defaults otherwise); a drop has none
  const config = branchConfig();
  const settings = config === null ? null : hubBilling(config).settings;
  const category = settings?.petty_categories.find(
    (c) => c.category_id === p.category_id,
  );
  if (p.kind !== 'drop' && (category === undefined || !category.is_active))
    throw new DomainError('CONFIG_REFERENCE_INVALID', {
      field: 'category_id',
      reason: 'not_found',
    });

  // an advance names a person of the directory
  if (
    p.kind === 'advance' &&
    (p.advance_staff_id === undefined ||
      ctx.directory.get(p.advance_staff_id) === undefined)
  ) {
    throw new DomainError('CONFIG_REFERENCE_INVALID', {
      field: 'advance_staff_id',
      reason: 'not_found',
    });
  }

  if (p.kind === 'advance') {
    // ⚠️ 05 v1.0.40 DG-1 (D-1): never an advance to yourself
    if (p.advance_staff_id === staff_id)
      throw new DomainError('PETTY_ADVANCE_SELF');
    // ⚠️ 05 v1.0.40 DG-4 (D-1): the recipient's daily cap, every entry of the day and the open requests counted
    const cap = advanceCapOf(settings, config!.currency_code);
    if (r.advance_used_minor + p.amount_minor > cap)
      throw capError(cap, r.advance_used_minor);
  }

  // ⚠️ 05 v1.0.52 QA4-2 (R4-2): cash to the safe never exceeds what the drawer should hold now — the shift's expected
  // cash (1 statement, drops only); ⚠️ 05 v1.0.57 P10 (R6-13): less the drops still waiting for a manager (they leave
  // the drawer once approved) → 409 DROP_OVER_DRAWER {} (no figure: blind count)
  const drawer = p.kind === 'drop' ? drawerNowOf(ctx.tx.db, shift_id) : null;
  const drawerExpected = drawer === null ? null : drawer.expected_minor;
  if (drawer !== null && p.amount_minor > drawer.available_minor) throw dropOver(drawer, p.amount_minor);

  requireScope(ctx); // the last refusal (C8)

  const paid_to = present(p.paid_to) ? p.paid_to : null;
  const note = present(p.note) ? p.note : null;
  const entry: PettyEntry = {
    entry_id: ctx.ids.next(),
    kind: p.kind,
    shift_id,
    amount_minor: p.amount_minor,
    category_id: p.kind === 'drop' ? null : (p.category_id as string),
    has_paid_to: paid_to !== null,
    advance_staff_id:
      p.kind === 'advance' ? (p.advance_staff_id as string) : null,
    has_note: note !== null,
    // DB-9: trimmed; blank = none
    ...(p.kind === 'drop' ? { bag_no: present(p.bag_no) ? p.bag_no.trim() : null } : {}),
  };

  const limit = settings?.petty_cash_limit_minor ?? 0;
  // ⚠️ 05 v1.0.40 DG-2 (D-1): an advance always asks a manager, whatever the grant and the limit;
  // ⚠️ 05 v1.0.41 DB-9 (R2-12): so does a drop
  const needsRequest =
    p.kind === 'advance' ||
    p.kind === 'drop' ||
    ctx.permission === null ||
    ctx.permission.grant !== 'allowed' ||
    // ⚠️ 05 v1.0.50 R3-Q2 (QD-4): the shift's unapproved cash out so far + this entry (an `in` never asks)
    (p.kind === 'in' ? p.amount_minor > limit : r.shift_out_unapproved_minor + p.amount_minor > limit);
  if (needsRequest) {
    // §3.14, H3-5, R-48: values carry the entry without text; details in AlertDetailsBase keys (H2-6)
    const values: PettyCashValues = { ...entry };
    // ⚠️ 05 v1.0.47 QA-7 (F31): the advance card names its recipient (`identifier`, the directory's display name,
    // ≤ 40) and reads `reason: 'advance'` ("Advance · {name} · {amount}")
    const recipient =
      entry.advance_staff_id === null
        ? null
        : (ctx.directory.get(entry.advance_staff_id)?.display_name ?? null);
    const details: PettyCashDetails = {
      amount: p.amount_minor,
      reason:
        p.kind === 'drop'
          ? 'drop'
          : p.kind === 'advance'
            ? 'advance'
            : (p.category_id as string),
      ...(recipient === null ? {} : { identifier: recipient.slice(0, 40) }),
      // ⚠️ 05 v1.0.55 QA5-22 (R5-22): the approver sees the drop's bag number (`identifier` on a drop card)
      ...(p.kind === 'drop' && typeof p.bag_no === 'string' && p.bag_no.trim() !== '' ? { identifier: p.bag_no.trim().slice(0, 40) } : {}),
      // ⚠️ 05 v1.0.52 QA4-2 (R4-8): the drop card shows the drawer's expected cash next to the amount
      ...(drawerExpected === null ? {} : { expected_minor: drawerExpected }),
    };
    const display: AlertDisplay = {
      kind_label_key: LABELS.lock,
      table_code: null,
      point_code: null,
      requester_name: ctx.directory.get(staff_id)?.display_name ?? null,
      device_name: null,
    };
    const raised = alerts.raise(ctx, {
      kind: 'petty_cash',
      subject: { stream_type: 'shift', stream_id: shift_id },
      target: { kind: 'answerers' },
      values,
      details: details as AlertDetails,
      display,
      dedupe_key: `petty:${command_id}`,
      requester_staff_id: staff_id,
      // ⚠️ 05 v1.0.47 QA-7 (R-Q5, 01d DN-8): the advance's recipient never answers it
      request:
        entry.advance_staff_id === null
          ? {}
          : { beneficiary_staff_id: entry.advance_staff_id },
    });
    // The dedupe key is per command_id, and a retransmit is replayed by the pipeline before the handler runs, so a
    // dedupe hit cannot happen here; were it ever to, no second text is written for the open request.
    if (!raised.deduped) writeTexts(ctx, entry.entry_id, { paid_to, note }); // 1
    return {
      events: raised.events,
      result: {
        entry_id: entry.entry_id,
        // ⚠️ 05 v1.0.48 QB-7 (R2-8): who the request went to — the display names of the step-0 answerers (never the
        // recipient, DN-8), so the counter says "Sent to Nadia"; from the raise's own AttemptSent (0 statements)
        pending: { alert_id: raised.alert_id, sent_to: sentTo(ctx, raised.events) },
      },
    };
  }

  writeTexts(ctx, entry.entry_id, { paid_to, note }); // 1
  const event = pettyDraft(ctx, entry, {
    requester: staff_id,
    approver: null,
    alert_id: null,
  });
  // §6.20: the drawer kick, on a drawer with its own route printer (R8: print never blocks the caller); a shift that
  // is not this device's drawer has no drawer to open here
  if (r.drawer_shift_id === shift_id && r.device_route_printer !== null) {
    printDocument(ctx.tx, r.device_route_printer, {
      blocks: [{ drawer: true }],
    }); // 2
  }
  return { events: [event], result: { entry_id: entry.entry_id } };
}

/**
 * ⚠️ 05 v1.0.57 P10 (R6-13): the drawer now — the shift's expected cash (the `shifts` fold) and its drops still waiting
 * for a manager (open `petty_cash` requests of kind drop), `except` one request (a card read for itself). 1 statement.
 */
export function drawerNowOf(db: { prepare: CommandCtx['tx']['db']['prepare'] }, shift_id: string, except: string | null = null): { expected_minor: number; pending_minor: number; available_minor: number } {
  const r = db
    .prepare(
      `SELECT s.expected_cash_minor AS expected,
              COALESCE((SELECT SUM(json_extract(a.values_json, '$.amount_minor')) FROM alerts a
                WHERE a.kind = 'petty_cash' AND a.state = 'open' AND json_extract(a.values_json, '$.kind') = 'drop'
                  AND json_extract(a.values_json, '$.shift_id') = s.shift_id AND a.alert_id IS NOT @except), 0) AS pending
       FROM shifts s WHERE s.shift_id = @shift_id`,
    )
    .get({ shift_id, except }) as { expected: number; pending: number } | undefined;
  const expected_minor = r?.expected ?? 0;
  const pending_minor = r?.pending ?? 0;
  return { expected_minor, pending_minor, available_minor: Math.max(0, expected_minor - pending_minor) };
}

/**
 * ⚠️ 05 v1.0.52 QA4-2 (R4-2): a drop above the drawer's expected cash; ⚠️ 05 v1.0.57 P10 (R6-13, lead ruling 2026-12-02,
 * reverses R5-22's figure): less the drops waiting — and the refusal carries NO figure (blind count, B23): the cashier
 * reads "More than this drawer can drop — ask a manager". Only the manager's approval card shows the drawer.
 */
function dropOver(_d: { expected_minor: number; pending_minor: number; available_minor: number }, _amount_minor: number): DomainError {
  return new DomainError('DROP_OVER_DRAWER', {});
}

/** ⚠️ 05 v1.0.48 QB-7: the display names of a raise's step-0 answerer rows (its AttemptSent), in recipient order. */
function sentTo(ctx: CommandCtx, events: readonly EventDraft[]): string[] {
  const names: string[] = [];
  for (const e of events) {
    if (e.event_type !== 'AttemptSent') continue;
    for (const r of (e.payload as { recipients: Array<{ staff_id: string | null; set: string }> }).recipients) {
      if (r.set !== 'answerer' || r.staff_id === null) continue;
      const name = ctx.directory.get(r.staff_id)?.display_name;
      if (name !== undefined && !names.includes(name)) names.push(name);
    }
  }
  return names;
}

/**
 * §3.14 `apply` (approve only, H6-2 / H7-5): re-checks, read-only, that the entry's shift is still `open` (1 statement),
 * else throws `409 SHIFT_NOT_OPEN { reason: 'not_open' }` and the answer is refused; then the petty-cash event from
 * the values, its requester, this alert's id and the answerer as approver (01d: never `actor_id`). No drawer kick
 * (§6.20: the requester's next `OpenCashDrawer`). H6-15: no check against expected cash; the limit and the category
 * are not re-read. Reject → [] (0 statements).
 */
export function applyPettyCash(
  ctx: AlertApplyCtx<PettyCashValues, PettyCashDetails>,
  answer: AnswerFacts,
): EventDraft[] {
  if (answer.decision !== 'approve') return [];
  const v = ctx.alert.values;
  const requester = ctx.alert.requester_staff_id;
  if (requester === null)
    throw new Error(
      `petty_cash ${ctx.alert.alert_id}: a request always has a requester`,
    );
  // ⚠️ 05 v1.0.40 DG-1 (D-1): the recipient is never the requester
  if (v.kind === 'advance' && v.advance_staff_id === requester)
    throw new DomainError('PETTY_ADVANCE_SELF');
  const row = ctx.tx.db
    .prepare(
      `SELECT (SELECT state FROM shifts WHERE shift_id = @shift_id) AS state,
              ${ADVANCE_RECORDED} AS recorded_minor`,
    )
    .get({
      shift_id: v.shift_id,
      recipient: v.advance_staff_id,
      today: ctx.state.business_day?.business_date ?? null,
    }) as { state: string | null; recorded_minor: number }; // 1
  if (row.state !== 'open')
    throw new DomainError('SHIFT_NOT_OPEN', { reason: 'not_open' });
  // ⚠️ 05 v1.0.52 QA4-2 (R4-2): re-checked at the approval — the drawer's expected cash at that moment (1 statement)
  // ⚠️ 05 v1.0.57 P10 (R6-13): less the OTHER drops still waiting
  if (v.kind === 'drop') {
    const drawer = drawerNowOf(ctx.tx.db, v.shift_id, ctx.alert.alert_id);
    if (v.amount_minor > drawer.available_minor) throw dropOver(drawer, v.amount_minor);
  }
  if (v.kind === 'advance') {
    // ⚠️ 05 v1.0.40 DG-4: re-checked against the recorded entries of the day
    const config = branchConfig();
    const settings = config === null ? null : hubBilling(config).settings;
    const cap = advanceCapOf(settings, config?.currency_code ?? 'PKR');
    if (row.recorded_minor + v.amount_minor > cap)
      throw capError(cap, row.recorded_minor);
  }
  return [
    pettyDraft(ctx, v, {
      requester,
      approver: answer.answerer_staff_id,
      alert_id: ctx.alert.alert_id,
    }),
  ];
}

// 05 §3.14, PL-5 seam (task 9 reviewers' rule): module top level, a module-level function, never a closure.
registerBillKindApply('petty_cash', { apply: applyPettyCash });

// ------------------------------------------------------------------------------------------------ SettlePettyAdvance

function settlePettyAdvance(
  ctx: CommandCtx,
  p: SettlePayload,
): { events: EventDraft[]; result: SettlePettyAdvanceResult } {
  const staff_id = ctx.actor.staffId;
  if (staff_id === null)
    throw new DomainError('PERMISSION_DENIED', {
      permission: 'record-petty-cash',
      grant: 'not_granted',
    });
  const r = ctx.tx.db
    .prepare(SETTLE_READ)
    .get({
      entry_id: p.entry_id,
      device_id: ctx.actor.deviceId,
      staff_id,
    }) as SettleRow; // 1
  // an entry that is not an advance (an out / in, or one still waiting for its request) is not an advance to settle
  if (r.kind !== 'advance' || r.amount_minor === null)
    throw new DomainError('PETTY_CASH_NOT_FOUND', { entry_id: p.entry_id });
  if (r.settled_at !== null)
    throw new DomainError('PETTY_ADVANCE_SETTLED', { entry_id: p.entry_id });
  if (p.spent_minor + p.returned_minor !== r.amount_minor)
    throw new DomainError('PETTY_SETTLE_MISMATCH', {
      amount_minor: r.amount_minor,
    });
  // ⚠️ 05 v1.0.40 DG-3: one open settle request per advance
  if (r.pending_alert_id !== null)
    throw new DomainError('PETTY_SETTLE_PENDING', {
      alert_id: r.pending_alert_id,
    });
  const shift_id = moneyShiftOf(ctx, r, true); // DG-6: the returned cash lands in the caller's own shift
  requireScope(ctx); // the last refusal (C8)

  // H4-4: the settle's own note_id, never the advance's (entry_id, 'note') row; written at raise
  const note = present(p.note) ? p.note : null;
  const note_id = note === null ? null : ctx.ids.next();
  if (note_id !== null && note !== null) {
    ctx.tx.db
      .prepare(
        `INSERT INTO bill_texts (subject_id, field, text) VALUES (?, 'note', ?)`,
      )
      .run(note_id, note); // 1
  }
  // ⚠️ 05 v1.0.40 DG-3 (D-1): every settle asks a manager (holders of close-shift-for-others, on their own device)
  const values: PettySettleValues = {
    entry_id: p.entry_id,
    shift_id,
    spent_minor: p.spent_minor,
    returned_minor: p.returned_minor,
    has_note: note_id !== null,
    note_id,
  };
  const details: BillRequestDetails = { amount: p.spent_minor, reason: 'settle' };
  const display: AlertDisplay = {
    kind_label_key: 'alert.petty_settle.lock',
    table_code: null,
    point_code: null,
    requester_name: ctx.directory.get(staff_id)?.display_name ?? null,
    device_name: null,
  };
  const raised = alerts.raise(ctx, {
    kind: 'petty_settle',
    subject: { stream_type: 'shift', stream_id: shift_id },
    target: { kind: 'answerers' },
    values,
    details: details as AlertDetails,
    display,
    dedupe_key: `petty_settle:${p.entry_id}`,
    requester_staff_id: staff_id,
    // ⚠️ 05 v1.0.47 QA-7 (R-Q5, 01d DN-8): the advance's holder never answers its settle
    request:
      r.advance_staff_id === null
        ? {}
        : { beneficiary_staff_id: r.advance_staff_id },
  });
  return {
    events: raised.events,
    result: { entry_id: p.entry_id, pending: { alert_id: raised.alert_id } },
  };
}

/**
 * ⚠️ 05 v1.0.40 DG-3: the `petty_settle` `apply` (approve only; reject → []): re-checks, read-only, in 1 statement
 * that the advance is still unsettled (`409 PETTY_ADVANCE_SETTLED`) and the settle's shift still open (`409
 * SHIFT_NOT_OPEN`), then `PettyCashSettled` with the requester, the answerer as approver and this alert's id.
 */
export function applyPettySettle(
  ctx: AlertApplyCtx<PettySettleValues, BillRequestDetails>,
  answer: AnswerFacts,
): EventDraft[] {
  if (answer.decision !== 'approve') return [];
  const v = ctx.alert.values;
  const requester = ctx.alert.requester_staff_id;
  if (requester === null)
    throw new Error(
      `petty_settle ${ctx.alert.alert_id}: a request always has a requester`,
    );
  const row = ctx.tx.db
    .prepare(
      `SELECT (SELECT settled_at FROM petty_cash WHERE entry_id = @entry_id) AS settled_at,
              (SELECT state FROM shifts WHERE shift_id = @shift_id) AS state`,
    )
    .get({ entry_id: v.entry_id, shift_id: v.shift_id }) as {
    settled_at: number | null;
    state: string | null;
  }; // 1
  if (row.settled_at !== null)
    throw new DomainError('PETTY_ADVANCE_SETTLED', { entry_id: v.entry_id });
  if (row.state !== 'open')
    throw new DomainError('SHIFT_NOT_OPEN', { reason: 'not_open' });
  const payload = PettyCashSettledPayload.parse({
    entry_id: v.entry_id,
    shift_id: v.shift_id,
    spent_minor: v.spent_minor,
    returned_minor: v.returned_minor,
    has_note: v.has_note,
    note_id: v.note_id,
    requester_staff_id: requester,
    approver_staff_id: answer.answerer_staff_id,
    alert_id: ctx.alert.alert_id,
  });
  return [
    draftOf(PettyCashSettled, {
      stream_type: 'shift',
      stream_id: v.shift_id,
      payload,
      occurred_at: ctx.clock.branchNow(),
      actor_id: ctx.actor.staffId,
      device_id: ctx.actor.deviceId,
    }),
  ];
}

registerBillKindApply('petty_settle', { apply: applyPettySettle });

// ------------------------------------------------------------------------------------------------ registration

export const RecordPettyCash = defineCommand({
  commandType: 'RecordPettyCash',
  payloadSchema: RecordPettyCashPayload,
  sessionKind: 'device',
  permission: 'record-petty-cash',
  approvable: true,
  hashOmit: ['paid_to', 'note'], // row H-4, H16-7: free text never reaches payload_hash
  handle: (ctx, p, cmd) => recordPettyCash(ctx, p, cmd.command_id),
});

export const SettlePettyAdvance = defineCommand({
  commandType: 'SettlePettyAdvance',
  payloadSchema: SettlePettyAdvancePayload,
  sessionKind: 'device',
  permission: 'record-petty-cash',
  approvable: true, // ⚠️ 05 v1.0.40 DG-3: a settle is always a request
  hashOmit: ['note'],
  handle: (ctx, p) => settlePettyAdvance(ctx, p),
});

export function registerPettyCash(app: FastifyInstance): void {
  const registry = commandRegistry(app);
  registry.register(RecordPettyCash);
  registry.register(SettlePettyAdvance);
}
