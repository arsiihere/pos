import { seedName } from '../../../i18n/seed-names';
import { returnLineText } from '@pos/domain';
import { itemText, shareWords, type QtyLine } from '../../../i18n/line-qty';
import { t, type MessageKey } from '../../../i18n';
import { carriedText, codeWords, differenceText, owedBackText } from '../../audit/labels';
import { en, fill } from '../../../i18n/en';
import { seedReasonKey } from '../flows/Discount';
import { riderMoneyLines } from '../../billing/rider-lines';
import { ownerDiscountLabel } from '../../alerts/labels';
import type { AuditApi, AuditEntryView } from '../../audit/api';
import { billingApi, type BillingTransport } from '../../billing/api';
import type { XReportView, ZReportView } from '../../billing/contracts';
import { DESK_STRINGS } from '../strings.gen';
import { majorOf, minorOf } from '../format';
import { liveDesk } from './live';
import type { ByMode, ClosedDayRow, DayCheck, ManagerData, ShiftData, TodayView, TrailDay, TrailKind, TrailRow } from './manager-types';
import { sharedNo } from '../../audit/days';
import type { HubResult } from './types';

const shareText = (...a: Parameters<typeof returnLineText>): string => shareWords(returnLineText(...a)); // 08e QA P9-50

// 05 v1.0.43 DU-20 – DU-24 (PHASE 2): My shift and Manager tools over the hub — lane-05/desk-build's billing api
// (05 v1.0.41) on the shell's one transport. No made-up value: what no 05 row gives in one read is built from real
// reads only (G-5 day-close check, G-4 money trail from the 04 audit log) or left out / null ("—"), and the screens
// draw nothing for it.

const MIN = 60_000;
const DAY = 86_400_000;
const ok = <T>(data: T): HubResult<T> => ({ ok: true, data });

export interface ShiftLiveDeps {
  transport: BillingTransport;
  /** the sign-in roster (handover receivers) */
  roster?: () => Promise<HubResult<Array<{ staff_id: string; display_name: string }>>>;
  /** ⚠️ 05 v1.0.86 QA23-4 (ruling QA9-5 "one clock"): the hub-aligned clock (absent: Date.now, tests) */
  now?: () => number;
}

/** G-4: the 04 audit log (`GET /queries/audit-log`) and whether this person may read it (`view-audit-log`) */
export interface TrailSource {
  log: AuditApi['auditLog'];
  allowed: () => boolean;
  /** page time and the hub's UTC offset: the trail is today's whole hub day */
  now: () => number;
  utcOffsetMs: () => number;
  /** ⚠️ 05 v1.0.50 QD-13 (R3-21): the audit staff list (§6.5b) — an advance's recipient by name; read once when needed */
  staff?: AuditApi['auditStaff'];
}

export interface ManagerLiveDeps {
  transport: BillingTransport;
  /** the branch's active payment modes (billing config snapshot): the Card KPI is the card-kind modes */
  modes: () => ReadonlyArray<{ name: string; kind: string }>;
  /** G-4; absent = no trail source (the trail's empty state) */
  trail?: TrailSource;
}

export function liveShift(d: ShiftLiveDeps): ShiftData {
  const api = billingApi(d.transport);
  // §6.16 + DB-4 / DB-9 / DB-20 as desk-build gives them; U-4 bills_count as the desk counts it (data/live.ts)
  const desk = liveDesk({ transport: d.transport, now: d.now ?? (() => Date.now()) });
  return {
    shift: (shift_id?: string) => desk.shift(shift_id),
    // DB-10: the count by notes; the hub computes the amount (counted_minor may be left out with notes)
    countShift: (p) => api.countShift({ shift_id: p.shift_id, notes: p.notes, ...(p.reason_code === undefined ? {} : { reason_code: p.reason_code }), ...(p.note === undefined ? {} : { note: p.note }) }),
    countPreview: (p) => api.shiftCountPreview(p.shift_id, p.counted_minor),
    handoverCount: (p) => api.handoverCount({ shift_id: p.shift_id, notes: p.notes, to_staff_id: p.to_staff_id, ...(p.reason_code === undefined ? {} : { reason_code: p.reason_code }), ...(p.note === undefined ? {} : { note: p.note }) }),
    skipCount: (p) => api.closeShift({ shift_id: p.shift_id, skip_count: true, ...(p.note === undefined ? {} : { note: p.note }) }),
    // G-13: no hub field carries the reason of a difference after the count (spec question U3-Q1) — never claimed saved
    // ⚠️ 05 v1.0.46 DB-44 (G-13 closed): the reason and note are the hub's (ExplainDifference; the note in bill_texts)
    explainDifference: async (p) => {
      const r = await api.explainDifference({ shift_id: p.shift_id, reason_code: p.reason, ...(p.note !== undefined ? { note: p.note } : {}) });
      return r.ok ? ok({ saved: true }) : r;
    },
    roster: () => (d.roster ?? (async () => ok([])))(),
    printShiftReport: (shift_id) => api.printShiftReport({ shift_id }),
  };
}

/** ⚠️ 12 v1.6 (QA R3-13, owner D-16): the day's delivery charges net of its credit notes' (absent field = 0). */
const deliveryChargesNet = (r: { sales: { delivery_charge_minor?: number | undefined }; credits: { delivery_charge_minor?: number | undefined } }): number =>
  (r.sales.delivery_charge_minor ?? 0) - (r.credits.delivery_charge_minor ?? 0);

const kindOf = (name: string, modes: ReadonlyArray<{ name: string; kind: string }>): ByMode['kind'] => {
  const k = modes.find((m) => m.name === name)?.kind ?? (/^cash$/i.test(name) ? 'cash' : /card/i.test(name) ? 'card' : 'other');
  return k === 'cash' ? 'cash' : k === 'card' ? 'card' : k === 'static_qr' ? 'wallet' : 'other';
};

function closedRow(z: ZReportView, latest: boolean, modes: ReadonlyArray<{ name: string; kind: string }>): ClosedDayRow {
  const r = z.report;
  const net = (kind: ByMode['kind']) => r.payments_by_mode.filter((p) => kindOf(p.mode_name, modes) === kind).reduce((a, p) => a + p.in_minor - p.out_minor, 0); // ⚠️ 05 v1.0.47 QA-1 (F8): `in` is already net of change
  const st = z.print?.state;
  return {
    business_date: z.business_date,
    z_no: z.z_no,
    net_minor: r.net_after_credits_minor,
    cash_minor: net('cash'),
    card_minor: net('card'),
    diff_minor: r.shifts.reduce((a, s) => a + (s.variance_minor ?? 0), 0),
    // ⚠️ 05 v1.0.50 QD-13 (R3-25): who closed the day — the z-reports row's additive `closed_by_name` (hub lane); an
    // older hub without it: "—"
    closed_by: (z as ZReportView & { closed_by_name?: string | null }).closed_by_name ?? null,
    print: st === 'printed' ? 'printed' : st === 'failed' ? 'failed' : st === 'waiting' || st === 'printing' ? 'waiting' : 'none',
    latest,
  };
}

// G-4: the audit actions that move money, as Money trail kinds (04 §3.6 / 05 audit-map); `petty_cash` by its kind
const TRAIL_ACTIONS: Readonly<Record<string, TrailKind>> = {
  discount_applied: 'discount',
  discount_removed: 'discount',
  line_comped: 'free',
  comp_removed: 'free',
  item_voided: 'void',
  bill_reopened: 'reopen',
  payment_removed: 'payment',
  payment_not_received: 'not_received', // ⚠️ 05 v1.0.47 R-Q4 (QA-6, F33)
  service_charge: 'service',
  service_charge_removed: 'service',
  service_charge_applied: 'service',
  shift_variance_signed_off: 'diff',
  drawer_opened: 'drawer',
  bill_items_returned: 'return',
  item_returned: 'return',
  petty_cash: 'advance',
  bill_taken_over: 'take_over', // ⚠️ 05 v1.0.50 S2: a bill's payment taken over by another counter (who, which device)
  item_removed: 'removed_after_check', // ⚠️ 05 v1.0.94 D7G-2: only a removal after a printed check bill (`after_check`); every other removal is no row
  door_payment_returned: 'door_back', // ⚠️ 12r v0.12 DP-12 (QA R-35): + the next two
  door_payment_charged_to_rider: 'rider_charge',
  door_payment_charge_lifted: 'rider_charge',
  held_removed: 'void', // ⚠️ 05 v1.0.72 QA14-12 (lead Q2): a held round removed at pay — items off the bill (who, the amount)
};
/** the desk key prefix of a kind's reason chips; a code with no desk key stays the code as given */
const REASON_PREFIX: Partial<Record<TrailKind, string>> = { discount: 'disc.r.', free: 'disc.r.', reopen: 'reopen.r.', payment: 'reopen.r.', void: 'reopen.r.', drawer: 'drawer.r.', diff: 'shift.r.', return: 'ret.r.' };
/** ⚠️ 05 v1.0.46 DU-43: the shared label keys of the hub's reason codes per audit action (en + ur) */
const MSG_PREFIX: Readonly<Record<string, string>> = {
  item_voided: 'audit.reason.',
  bill_reopened: 'billing.report.credit_reason.',
  payment_removed: 'billing.pay_remove.reason.',
  payment_not_received: 'desk.nr.reason.', // ⚠️ 05 v1.0.47 R-Q4: not_in_account · wrong_amount · other
  service_charge_removed: 'billing.sc.reason.',
  comp_removed: 'billing.comp_remove.reason.',
  bill_items_returned: 'billing.return_reason.',
  item_returned: 'billing.return_reason.',
};
/** a trail read stops after this many pages (≈ 1,000 entries): a day of one branch */
const TRAIL_PAGES = 5;

function detailOf(e: AuditEntryView): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(e.detail_json);
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * ⚠️ 05 v1.0.68 QA11-4 (R11-4): a Not received row marked after its shift closed reads "After close · <reason> · <note>";
 * the typed note is kept on every Not received row
 */
function notReceivedText(e: AuditEntryView, key: string | null): string {
  const reason = key !== null && Object.hasOwn(en, key) ? t(key as MessageKey) : (e.reason ?? null);
  return [e.after_close === true ? t('desk.trail.after_close') : null, reason, e.note_text ?? null].filter((x): x is string => x !== null && x !== '').join(' · ');
}

/** ⚠️ 05 v1.0.84 QA22-13: the item rows of the trail — a void, a free item (and its undo) and a return */
// ⚠️ 05 v1.0.94 D7G-2: + a removal after a printed check bill
const ITEM_ROWS: ReadonlySet<string> = new Set(['item_voided', 'line_comped', 'comp_removed', 'bill_items_returned', 'item_removed']);

/**
 * ⚠️ 05 v1.0.81 QA21-9: a void row's bill text with its item and units ("T4 · 1 × Malai Boti"); any other row as given.
 * ⚠️ 05 v1.0.84 QA22-13: a free item row too ("T1 · 1 × Halwa Puri"), and a return its items ("T7 · 1 × Karahi, 2 × Roti")
 */
function voidItem(e: AuditEntryView, d: Record<string, unknown>, bill: string | null): string | null {
  if (!ITEM_ROWS.has(e.action)) return bill;
  const what =
    e.action === 'bill_items_returned'
      ? (e.return_items ?? [])
          .filter((l) => l.name !== null)
          .map((l) => shareText(l.name!, l.units, l.share ?? null, { sale_unit: (l.sale_unit ?? null) as QtyLine['sale_unit'], quantity: l.quantity ?? null })) // ⚠️ 05 v1.0.94 D7G-1 // ⚠️ 05 v1.0.91 QA26-9: "½ of 1 × …" on a split receipt
          .join(', ')
      : e.item_name == null
        ? ''
        : typeof d['units'] === 'number'
          ? itemText(e.item_name, { units: d['units'], sale_unit: (e.item_qty?.sale_unit ?? null) as QtyLine['sale_unit'], quantity: e.item_qty?.quantity ?? null }) // ⚠️ 05 v1.0.94 D7G-1
          : e.item_name;
  if (what === '') return bill;
  return bill === null ? what : `${bill} · ${what}`;
}

export function trailRow(e: AuditEntryView): TrailRow | null {
  const kind = TRAIL_ACTIONS[e.action];
  if (kind === undefined) return null;
  // ⚠️ 05 v1.0.94 D7G-2: a removal is a trail row only when the hub says it came after a printed check bill
  if (e.action === 'item_removed' && e.after_check !== true) return null;
  // petty cash: an advance (or its settle) and ⚠️ 05 v1.0.54 QA5-16 (R5-16) a cash drop to the safe are trail rows;
  // ⚠️ 05 v1.0.80 QA19-18: cash out / in too ("Every money change today"; they were left to the drawer's own lines)
  const pk = e.action === 'petty_cash' ? detailOf(e)['kind'] : undefined;
  if (e.action === 'petty_cash' && pk !== 'advance' && pk !== 'drop' && pk !== 'out' && pk !== 'in') return null;
  // ⚠️ 05 v1.0.48 QB-10 (R2-13; was 05 v1.0.47 QA-11 F16: the add hidden): one tap = one row each way — the one-tap
  // service charge on (true) / off (false), an approved removal off, a manual re-add on; the rule charge a bill opens
  // with is nobody's tap (no row)
  const d = detailOf(e);
  if (e.action === 'service_charge_applied' && d['source'] === 'rule') return null;
  // ⚠️ 05 v1.0.76 QA17-14: a comp undone (Charge it again) is the comp's pair — off (Comp removed, the money back)
  const on = kind === 'rider_charge' ? e.action === 'door_payment_charged_to_rider' : e.action === 'service_charge' ? d['on'] === true : e.action === 'service_charge_applied' ? true : e.action === 'service_charge_removed' || e.action === 'comp_removed' ? false : undefined;
  const prefix = REASON_PREFIX[kind];
  const key = e.reason === null || prefix === undefined ? null : `${prefix}${e.reason}`;
  // ⚠️ 05 v1.0.46 DU-43 (R2-1): no hand-off key → the discount seed alias, else the shared billing / audit label key
  // ⚠️ 05 v1.0.96 DR-1: a seed reason the owner renamed reads the owner's label (owner data, never a key)
  const discountish = e.reason !== null && (kind === 'discount' || kind === 'free');
  const ownerLabel = discountish ? ownerDiscountLabel(e.reason!) : undefined;
  const ownerWord = discountish && ownerLabel !== undefined && seedReasonKey(e.reason!, ownerLabel) === null ? ownerLabel : null;
  const alias = discountish ? seedReasonKey(e.reason!, ownerLabel) : null;
  const shared = e.reason === null || MSG_PREFIX[e.action] === undefined ? null : `${MSG_PREFIX[e.action]}${e.reason}`;
  const isBill = e.subject_type === 'bill';
  return {
    id: e.event_id,
    // ⚠️ 05 v1.0.65 QA10-18 (R10-18): a cash difference is stamped at its COUNT, never at the sign-off
    at: kind === 'diff' && e.difference?.counted_at != null ? e.difference.counted_at : e.recorded_at,
    kind: pk === 'drop' ? 'drop' : pk === 'out' ? 'petty_out' : pk === 'in' ? 'petty_in' : kind,
    bill_id: isBill ? e.subject_id : null,
    // ⚠️ 05 v1.0.47 QA-12 (F17): the bill's own identifier (DB-40 form), else the table
    // ⚠️ 05 v1.0.81 QA21-9 (QA19-7): a void names what was voided — "T4 · 1 × Malai Boti" (the amount in its column)
    bill: voidItem(e, d, e.bill_identifier ?? e.table_name ?? e.table_code ?? null),
    // ⚠️ 05 v1.0.62 QA9-3 (R9-3): a sign-off row — the signed difference, "Extra Rs 62 · Don’t know · <note>"
    amount_minor: kind === 'diff' && e.difference != null ? e.difference.variance_minor : e.amount_minor,
    // ⚠️ 05 v1.0.56 L4 (S3 restored): one's own one-tap removal reads "Removed by Sana (own payment)", never a reason
    // ⚠️ 05 v1.0.81 QA21-31: petty cash out / in read their category ("Supplies"; the reason was blank)
    // ⚠️ 12r v0.12 DP-12 (QA R-35): to whom the cash went; whose charge, and what is owed back to him
    reason: kind === 'door_back' || kind === 'rider_charge' ? [d['to'] === 'customer' ? t('dpay.customer') : (e.advance_staff_name ?? null), owedBackText(e)].filter((x) => x !== null).join(' · ') : ownerWord !== null ? ownerWord : (pk === 'out' || pk === 'in') && (e.category_name ?? '') !== '' ? [seedName(e.category_name!), e.note_text ?? null].filter((x) => x != null && x !== '').join(' · ') : e.action === 'held_removed' ? t('audit.action.held_removed') : kind === 'diff' && e.difference != null ? differenceText(e.difference) : kind === 'not_received' && (e.after_close === true || (e.note_text ?? '') !== '') ? notReceivedText(e, shared) : e.action === 'payment_removed' && e.reason === 'own_payment' ? fill(t('billing.pay_remove.own_row'), { name: e.actor_name ?? '—' }) : key !== null && Object.hasOwn(DESK_STRINGS, key) ? key : alias !== null ? alias : shared !== null && Object.hasOwn(en, shared) ? shared : (e.reason ?? ''),
    // ⚠️ 05 v1.0.86 QA23-8: the typed note of every request row (a return's "Guest left"), after its reason — the rows
    // whose reason already reads it (petty out / in, a difference, a Not received mark) keep their own text
    ...((e.note_text ?? '') !== '' && pk !== 'out' && pk !== 'in' && kind !== 'diff' && kind !== 'not_received' ? { note: e.note_text! } : {}),
    asked: { name: e.actor_name ?? '—', device: e.device_name ?? null },
    approved: e.approver_staff_id === null || e.approver_staff_id === e.actor_staff_id ? null : { name: e.approver_name ?? '—', device: null },
    ...(on === undefined ? {} : { on }),
    // ⚠️ 12r v0.12 DP-12 (QA R-35)
    ...(e.carried_by == null ? {} : { carried: carriedText(e.carried_by) }),
    ...(kind !== 'not_received' || e.stands == null ? {} : { stands: e.stands }),
    ...(kind === 'rider_charge' && typeof d['receivable_id'] === 'string' ? { item: d['receivable_id'] } : {}),
    // ⚠️ 05 v1.0.50 QD-13 (R3-21): the advance's recipient (its id here; the name is filled from the staff list)
    ...(kind === 'advance' && typeof d['advance_staff_id'] === 'string' ? { to: d['advance_staff_id'] } : {}),
    // ⚠️ 05 v1.0.79 QA18-10: the comped line, so its removal nets against the comp in By person
    ...(kind === 'free' && typeof d['order_item_id'] === 'string' ? { item: d['order_item_id'] } : {}),
  };
}

/**
 * ⚠️ 05 v1.0.61 QA8-25 (lead 2026-12-04): Today so far's returns and cash to safe, from the X report — given back = Σ
 * every method's money out (only a return pays out, S8); cash to safe = the X's `cash_to_safe` (absent on an old Z).
 */
export function todayLines(r: {
  payments_by_mode: ReadonlyArray<{ out_minor: number }>;
  cash_to_safe?: { count: number; amount_minor: number } | undefined;
}): Pick<TodayView, 'given_back' | 'cash_to_safe'> {
  return {
    given_back: { value_minor: r.payments_by_mode.reduce((a, p) => a + p.out_minor, 0) },
    cash_to_safe: { count: r.cash_to_safe?.count ?? 0, value_minor: r.cash_to_safe?.amount_minor ?? 0 },
  };
}

/** Petty cash out, and in beside it when there is some (05 v1.0.57 P13, R6-30). 08e QA P9-30: a row is a category and a kind, never one payment, so nothing here is counted. */
export function pettyLines(rows: ReadonlyArray<{ kind: string; amount_minor: number }>): Pick<TodayView, 'petty' | 'petty_in'> {
  const of = (kind: string) => rows.filter((p) => p.kind === kind);
  const sum = (kind: string) => ({ value_minor: of(kind).reduce((a, p) => a + p.amount_minor, 0) });
  return { petty: sum('out'), ...(of('in').length === 0 ? {} : { petty_in: sum('in') }) };
}

export function liveManager(d: ManagerLiveDeps): ManagerData {
  const api = billingApi(d.transport);
  /** the view of one day's report (the X, or a closed day's Z) — `open` = §6.2's open bills (null: the report's own) */
  const viewOf = (
    r: XReportView['report'],
    names: Record<string, string>,
    open: Awaited<ReturnType<typeof api.openBills>> | null,
    prev_day: TodayView['prev_day'],
  ): HubResult<TodayView> => {
    const modes = d.modes();
    // ⚠️ 05 v1.0.50 QD-4 (R3-9, F10): a wallet line carries its payments still to verify (the X's `unverified`, by mode)
    const toVerify = new Map<string, { count: number; amount_minor: number }>();
    for (const e of r.unverified?.entries ?? []) {
      const v = toVerify.get(e.mode_name) ?? { count: 0, amount_minor: 0 };
      toVerify.set(e.mode_name, { count: v.count + 1, amount_minor: v.amount_minor + e.amount_minor });
    }
    const by_mode: ByMode[] = r.payments_by_mode.map((p) => {
      const kind = kindOf(p.mode_name, modes);
      const v = kind === 'wallet' ? toVerify.get(p.mode_name) : undefined;
      return { mode_name: p.mode_name, kind, net_minor: p.in_minor - p.out_minor, change_minor: p.change_minor, count: null, ...(v === undefined ? {} : { to_verify: v }) };
    });
    const rows = open !== null && open.ok
      ? open.data.bills.map((b) => ({ identifier: b.identifier, opened_at: b.opened_at, flagged: b.flagged }))
      : r.open_bills.map((b) => ({ identifier: b.identifier, opened_at: r.issued_at - b.open_minutes * MIN, flagged: b.flagged }));
    return ok({
      business_date: r.business_date,
      ...(prev_day === undefined ? {} : { prev_day }), // ⚠️ 05 v1.0.74 QA16-15
      issued_at: r.issued_at,
      net_minor: r.net_after_credits_minor,
      bills: r.bills.count,
      // ⚠️ 05 v1.0.48 QB-6 (R2-6): the hub's count and average on every read (⚠️ 05 v1.0.50 S5: a Not received bill stays in them);
      // QB-11 (R2-17): the average in whole rupees
      average_minor: minorOf(majorOf(r.bills.average_minor)),
      open: { due_minor: open !== null && open.ok ? open.data.bills.reduce((a, b) => a + b.due_minor, 0) : 0, rows },
      by_mode,
      card_minor: by_mode.filter((m) => m.kind === 'card').reduce((a, m) => a + m.net_minor, 0),
      discounts: { count: r.sales.discounts.count, value_minor: r.sales.discounts.value_minor },
      // ⚠️ 05 v1.0.76 QA17-14: a free item undone (Charge it again) nets out — the comps less the comp removals
      free: { count: null, value_minor: r.comps.value_minor - (r.comps.removals?.value_minor ?? 0) },
      // ⚠️ 05 v1.0.74 QA16-8 (MAJOR): a held round removed at pay counts under Voids, as on the DR and the Money trail (T2's
      // Rs 160 read "Voids · 0 / Rs 0" here)
      voids: { count: r.voids.reduce((a, v) => a + v.count, 0) + (r.held_removed?.count ?? 0), value_minor: r.voids.reduce((a, v) => a + v.value_minor, 0) + (r.held_removed?.value_minor ?? 0) },
      reopens: { count: r.reopens.count, value_minor: r.reopens.value_minor },
      // ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the returns on their own line (their return-voids are out of Voids)
      ...(r.returns === undefined ? {} : { returns: { count: r.returns.count, value_minor: r.returns.value_minor, approvers: r.returns.approvers.map((a) => names[a.approver_staff_id] ?? a.approver_staff_id) } }),
      not_received: { count: r.not_received?.count ?? 0, value_minor: r.not_received?.amount_minor ?? 0, ...((r.not_received?.by_charge ?? []).length === 0 ? {} : { by_charge: r.not_received!.by_charge!.map((c) => ({ charge: c.charge, count: c.count, value_minor: c.amount_minor })) }) }, // ⚠️ 05 v1.0.50 S5
      ...(r.delivery?.door === undefined
        ? {}
        : { door: { returned: { count: r.delivery.door.returned.count, value_minor: r.delivery.door.returned.amount_minor }, proved_later: r.delivery.door.proved_later.map((x) => ({ mode_name: x.mode_name, value_minor: x.amount_minor })) } }),
      ...pettyLines(r.petty_cash),
      advances: { value_minor: r.petty_cash.filter((p) => p.kind === 'advance').reduce((a, p) => a + p.amount_minor, 0) }, // ⚠️ 05 v1.0.48 QB-7 (R2-8)
      ...todayLines(r), // ⚠️ 05 v1.0.61 QA8-25
      ...(r.suppliers === undefined ? {} : { suppliers: r.suppliers }), // ⚠️ 14 v0.3 P-46
      // the X has no shift times; open = not counted and not skipped
      shifts: r.shifts.map((s) => ({ name: names[s.staff_id] ?? s.staff_id, opened_at: s.opened_at ?? null, closed_at: s.closed_at ?? null, open: s.counted_minor === null && !s.skipped, variance_minor: s.variance_minor, ...((s.not_received_minor ?? 0) > 0 ? { not_received_minor: s.not_received_minor } : {}) })), // ⚠️ 05 v1.0.54 R5-39
      fiscal: { acked: r.fiscal.acked, pending: r.fiscal.pending, rejected: r.fiscal.rejected, not_required: r.fiscal.not_required },
      // ⚠️ 12 v1.6 (QA, owner D-16 2026-12-21): the day's delivery charges on their own line (05 DZ-7);
      // ⚠️ 12 v1.6 (QA R3-13): net, as "Sales after returns" — the sale invoices' less the X's credit notes' (a reopen's
      // credit, a refunded whole bill); a stored Z has no credits figure (its sales figure)
      ...(deliveryChargesNet(r) === 0 ? {} : { delivery_charge_minor: deliveryChargesNet(r) }),
      // ⚠️ 12 v1.6 (QA 2026-12-21, R3-19 (3)): the X's Riders (05 DZ-4), as the Reports screen; absent = no delivery money
      ...((r.delivery?.riders ?? []).length === 0
        ? {}
        : { riders: r.delivery!.riders.map((x) => ({ name: names[x.rider_staff_id] ?? x.rider_staff_id, lines: riderMoneyLines(x), trips: x.trips, delivered: x.delivered, came_back: x.came_back })) }),
    });
  };
  const today = async (): Promise<HubResult<TodayView>> => {
    // 2 reads: the X (§6.26) and §6.2's open bills (DG-12: the same rows and due as the Cash desk)
    const [x, open] = await Promise.all([api.xReport(), api.openBills()]);
    if (x.ok) return viewOf(x.data.report, x.data.staff_names, open, x.data.prev_day);
    // ⚠️ 05 v1.0.83 QA21-F2a (lead 11 Dec): between a close and the next Start day the X is refused (no open day); Today
    // so far, the Manager tools figures and the day close show the LAST CLOSED business day from its day report —
    // read-only, "Closed · 10 Dec" — never an empty page. +2 reads only then (the business day, its Z).
    if (x.error.kind !== 'api' || x.error.code !== 'BUSINESS_DAY_NOT_OPEN') return x;
    const b = await api.businessDay();
    if (!b.ok || b.data.day === null || b.data.day.closed_at === null) return x;
    const day = b.data.day;
    const z = await api.zReportOf(day.business_date);
    if (!z.ok) return z;
    // two days on one date: the one this business day closed (its DR number), else the latest of the date
    const zr = z.data.data.reports.find((y) => day.z_no === null || y.z_no === day.z_no) ?? z.data.data.reports[0];
    if (zr === undefined) return x;
    const v = viewOf(zr.report, zr.staff_names, null, null);
    // ⚠️ 05 v1.0.84 QA22-8: another close on the same date → every label of this day names its DR number
    const shared = z.data.data.reports.some((y) => y.z_no !== zr.z_no);
    return v.ok ? ok({ ...v.data, open: { due_minor: 0, rows: [] }, closed: { business_date: zr.business_date, z_no: zr.z_no, ...(shared ? { shared } : {}) } }) : v;
  };
  return {
    today,
    async printToday() {
      const r = await api.printReport({ doc: 'x_report' });
      return r.ok ? ok({ printed: r.data.printed, printer_name: r.data.printer_name, job_id: r.data.job_id }) : r;
    },
    async closedDays(cursor) {
      const r = await api.zReports(cursor);
      if (!r.ok) return r;
      const seen = new Set<string>();
      const modes = d.modes();
      const rows = r.data.data.reports.map((z) => {
        const latest = !seen.has(z.business_date);
        seen.add(z.business_date);
        return closedRow(z, latest, modes);
      });
      return ok({ rows, next_cursor: r.data.next_cursor });
    },
    async printDay(business_date) {
      const r = await api.printReport({ doc: 'z_report', ref_id: business_date });
      return r.ok ? ok({ printed: r.data.printed, printer_name: r.data.printer_name, job_id: r.data.job_id }) : r;
    },
    // DB-4: the first page (50, oldest first) — a manager's whole branch, a cashier's own shift
    async toVerify(state) {
      const r = await api.toVerify({ state });
      return r.ok ? ok(r.data.data.payments) : r;
    },
    doorPayments: (cursor) => api.doorPayments(cursor),
    async verifyPayment(p) {
      const r = await api.verifyPayment(p);
      return r.ok ? ok({ changed: r.data.changed }) : r;
    },
    async moneyTrail() {
      // G-4 (no 05 row): today's money acts from the 04 audit log; without `view-audit-log` the trail stays empty
      const t = d.trail;
      if (t === undefined || !t.allowed()) return ok([]);
      // ⚠️ 05 v1.0.62 QA9-11 (R9-11): "today" is the business day, never the calendar day. ⚠️ 05 v1.0.81 QA21-6 (MAJOR):
      // the hub's business day — the open one, else the last closed one — so right after the close (and until the next
      // Start day) the trail is still that whole day, before and after midnight (it fell back to the calendar day and
      // lost the 23:xx void and discounts). ⚠️ 05 v1.0.72 QA14-10 (lead Q2): from the PREVIOUS day's close — a mark made
      // between days is on this day's trail; a closed day's trail runs on to now (a mark made after its close shows).
      const b = await api.businessDay();
      if (!b.ok) return b;
      const day = b.data.day;
      if (day === null) return ok([]); // no business day yet: nothing happened
      const from = day.prev_closed_at ?? day.opened_at;
      const q = { from, to: Math.min(Math.max(from, day.closed_at ?? 0, t.now()) + DAY, from + 31 * DAY), staff_id: null, actions: Object.keys(TRAIL_ACTIONS) };
      const rows: TrailRow[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < TRAIL_PAGES; i++) {
        const r = await t.log(q, cursor, 200);
        if (!r.ok) return r;
        for (const e of r.data.entries) {
          const row = trailRow(e);
          if (row !== null) rows.push(row);
        }
        cursor = r.data.next_cursor;
        if (cursor === null) break;
      }
      // ⚠️ 05 v1.0.50 QD-13 (R3-21): an advance names its recipient — one staff read when the day has an advance
      if (rows.some((r) => r.to != null) && t.staff !== undefined) {
        const s = await t.staff();
        const names = new Map(s.ok ? s.data.map((x) => [x.staff_id, x.display_name] as const) : []);
        for (const r of rows) if (r.to != null) r.to = names.get(r.to) ?? null;
      } else for (const r of rows) if (r.to != null) r.to = null;
      // newest first, as the frame lists them
      return ok(rows.sort((a, b) => b.at - a.at));
    },
    // ⚠️ 05 v1.0.84 QA22-14: the trail's day for its subtitle — 1 read (the same business day the trail reads)
    async trailDay(): Promise<HubResult<TrailDay | null>> {
      if (d.trail === undefined || !d.trail.allowed()) return ok(null);
      const b = await api.businessDay();
      if (!b.ok) return b;
      const day = b.data.day;
      if (day === null) return ok(null);
      const z_no = sharedNo(day);
      return ok({ business_date: day.business_date, closed: day.closed_at !== null, ...(z_no === undefined ? {} : { z_no }) });
    },
    moneyFlags: () => api.moneyFlags(),
    async dayCheck() {
      // G-5 (no single 05 query): 3 reads, fixed (+ 1 on an X without DB-4's block) — the X (pending sign-offs, PRA
      // waiting, DB-4 `unverified`, S1 `card_methods`), S1 card-settlement and §6.2 open bills (orders not paid,
      // unconfirmed); DB-4 to-verify only when the X has no `unverified` block. Open shifts and void requests have no read: they show when
      // CloseBusinessDay refuses (409 DAY_CLOSE_BLOCKED, the hub's guard order), as do the hub's own unbilled orders.
      const [x, card, open] = await Promise.all([api.xReport(), api.cardSettlement(), api.openBills()]);
      if (!x.ok) return x;
      const r = x.data.report;
      let verify = r.unverified === undefined ? null : { count: r.unverified.count, amount_minor: r.unverified.amount_minor };
      if (verify === null) {
        const v = await api.toVerify({ state: 'unverified' });
        verify = v.ok ? { count: v.data.data.payments.length, amount_minor: v.data.data.payments.reduce((a, p) => a + p.amount_minor, 0) } : { count: 0, amount_minor: 0 };
      }
      const check: DayCheck = {
        ...(x.data.inventory_count === undefined ? {} : { inventory: x.data.inventory_count }), // ⚠️ 08 v1.4.7 E4-6
        // ⚠️ 05 v1.0.54 QA5-9 (R5-9): the hub's waiting requests (X `waiting`), red before Close is tried; ⚠️ 05 v1.0.57 P6
        // (R6-8): EVERY waiting request — voids, discounts, service-charge removals, reopens, comp and payment removals,
        // returns — each named (a void by its item, the others by their kind)
        voids: ((w) => ({ count: w.length, rows: w.map((v) => ({ identifier: v.identifier ?? v.table_code ?? '—', item: v.kind === 'void_approval' ? (v.item ?? '') : waitingKindName(v.kind), requester_name: v.requester_name ?? '—' })) }))(x.data.waiting ?? []),
        // ⚠️ 05 v1.0.47 QA-3 (F39): every open shift blocks with its person (never "All counted" while one is open)
        // the hub's own list (X `open_shifts`, with ids and drawers); an older X: its shifts not counted and not skipped
        shifts:
          x.data.open_shifts !== undefined
            ? x.data.open_shifts.map((s) => ({ shift_id: s.shift_id, staff_name: s.staff_name ?? '—', opened_at: s.opened_at, is_drawer: s.is_drawer, drawer_name: s.drawer_name }))
            : r.shifts
                .filter((s) => s.counted_minor === null && !s.skipped)
                .map((s) => ({ shift_id: null, staff_name: x.data.staff_names[s.staff_id] ?? s.staff_id, opened_at: null, is_drawer: false })),
        diffs: r.pending_signoffs.map((s, i) => ({ shift_id: `pending-${i}`, staff_name: x.data.staff_names[s.staff_id] ?? s.staff_id, amount_minor: s.amount_minor, reason: null })),
        // ⚠️ 05 v1.0.65 QA10-8 (R10-8): the hub's own day-close list (X `unbilled_orders`, every order id) — red from the
        // start, Carry offered at once; §6.2's open bills only for an older hub (unconfirmed)
        unbilled:
          x.data.unbilled_orders !== undefined
            ? x.data.unbilled_orders.map((o) => ({ order_ids: o.order_ids, identifier: o.identifier, due_minor: o.due_minor, open_minutes: o.open_minutes, confirmed: true }))
            : open.ok
              ? open.data.bills.map((b) => ({ order_ids: b.order_id === null ? [] : [b.order_id], identifier: b.identifier, due_minor: b.due_minor, open_minutes: b.open_minutes, confirmed: false }))
              : [],
        // ⚠️ 05 v1.0.74 QA16-17: the held rounds, named before Carry or Close is tried
        ...((x.data.held_orders ?? []).length === 0 ? {} : { held: x.data.held_orders!.map((o) => ({ identifier: o.identifier, lines: o.lines })) }),
        // ⚠️ 05 v1.0.76 QA17-19: the kitchen still working (paid not fired blocks; the rest is a warning to tick)
        ...(x.data.kitchen_open === undefined ? {} : { kitchen: x.data.kitchen_open }),
        // ⚠️ 05 v1.0.102 DZ-3: the delivery warnings and the riders' names
        ...(x.data.delivery_open === undefined ? {} : { delivery: x.data.delivery_open, riderNames: x.data.staff_names }),
        // ⚠️ 05 v1.0.50 S1: per card method; ⚠️ 05 v1.0.80 QA19-31: the X's list read as the hub's card-settlement read
        // (a method with no card money today and nothing typed is not asked — no Rs 0 total to save)
        card: card.ok ? card.data : (r.card_methods ?? []).filter((c) => c.pos_total_minor !== 0 || c.typed_total_minor !== null).map((c) => ({ ...c })),
        verify,
        // ⚠️ 05 v1.0.62 QA9-11 (R9-11): Day 2's checklist names the wallet money carried from Day 1 (the X's brought_forward)
        ...((r.brought_forward ?? []).length === 0 ? {} : { carried: r.brought_forward.map((b) => ({ mode_name: b.mode_name, name: x.data.staff_names[b.staff_id] ?? '—', amount_minor: b.amount_minor })) }),
        // ⚠️ 05 v1.0.65 QA10-6 (R10-6): an earlier day's wallet payment still to verify (already in `verify.count`)
        ...((e) => (e.length === 0 ? {} : { verify_from: e.map((u) => ({ business_date: u.from_business_date!, ...(u.from_z_no === undefined ? {} : { z_no: u.from_z_no }), mode_name: u.mode_name, name: x.data.staff_names[u.taken_by_staff_id] ?? '—', amount_minor: u.amount_minor })) }))(
          (r.unverified?.entries ?? []).filter((u) => u.from_business_date !== undefined),
        ),
        // ⚠️ 05 v1.0.76 QA17-13: and today's, each named (never only the earlier days')
        ...((e) => (e.length === 0 ? {} : { verify_today: e.map((u) => ({ mode_name: u.mode_name, name: x.data.staff_names[u.taken_by_staff_id] ?? '—', amount_minor: u.amount_minor })) }))(
          (r.unverified?.entries ?? []).filter((u) => u.from_business_date === undefined),
        ),
        fiscal_pending: r.fiscal.pending,
        fiscal_not_needed: r.fiscal.not_required > 0 && r.fiscal.acked === 0 && r.fiscal.pending === 0 && r.fiscal.rejected === 0,
      };
      return ok(check);
    },
    recordCardSettlement: (p) => api.recordCardSettlement(p),
    async carryOver(p) {
      const r = await api.carryOverOrders(p);
      return r.ok ? ok({ order_ids: r.data.order_ids }) : r;
    },
    async inventoryCount() {
      const x = await api.xReport();
      return x.ok ? ok(x.data.inventory_count) : x;
    },
    closeDay: () => api.closeBusinessDay(),
    async zOf(business_date) {
      const r = await api.zReportOf(business_date);
      if (!r.ok) return r;
      const z = r.data.data.reports[0];
      // ⚠️ 05 v1.0.70 QA12-2: + the day report's print (the done screen follows it to Printed / Not printed)
      return ok(z === undefined ? null : { z_no: z.z_no, print: z.print });
    },
    backupStatus: () => api.backupStatus(), // 05 v1.0.97 B-2
  };
}

/** ⚠️ 05 v1.0.57 P6 (R6-8): a waiting request's kind as the day close names it ("Discount", "Reopen bill", …). */
export function waitingKindName(kind: string): string {
  const key = `alert.${kind}.name`;
  return key in en ? t(key as MessageKey) : codeWords(kind); // ⚠️ 05 v1.0.61 QA8-8: never the raw kind
}
