// 14 v0.3: what the supplier commands read before they write, and the refusals they share.
import { DomainError, settleBills, type SettledBill } from '@pos/domain';
import type { SupplierWire } from '@pos/events';
import type Database from 'better-sqlite3';
import { alerts } from '../alerts/raise.js';
import type { CommandCtx } from '../commands/registry.js';
import { localDate } from '../commands/open-business-day.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import type { EventDraft } from '@pos/events';
import { supplierList } from './list.js';
import { linesOf } from './reads.js';

export const invalid = (path: string, message: string): DomainError => new DomainError('VALIDATION_FAILED', { issues: [{ path, message }] });

/** P-12: the open business day's date, else the branch's calendar date. */
export function supplierToday(day: { business_date: string; closed_at: number | null } | null, now_ms: number): string {
  return day !== null && day.closed_at === null ? day.business_date : localDate(now_ms);
}
export const todayOf = (ctx: CommandCtx): string => supplierToday(ctx.state.business_day, ctx.clock.branchNow());

/** P-7: no date is after today. */
export function notAfterToday(ctx: CommandCtx, date: string, path: string): void {
  if (Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw invalid(path, 'not a date');
  if (date > todayOf(ctx)) throw invalid(path, 'after today');
}

/** 1 statement. `for_new`: an inactive supplier takes no new goods or bills (P-4). */
export function requireSupplier(ctx: CommandCtx, supplier_id: string, for_new = false): SupplierWire {
  const s = supplierList(ctx.tx.db, branchConfig()).find((x) => x.supplier_id === supplier_id);
  if (s === undefined) throw new DomainError('SUPPLIER_NOT_FOUND', { supplier_id });
  if (for_new && !s.active) throw new DomainError('SUPPLIER_INACTIVE', { supplier_id });
  return s;
}

export interface PageState {
  /** the supplier's last line; 0 = none */
  last_seq: number;
  balance_minor: number;
  /** P-25: its open counter request */
  waiting: string | null;
}

/** 1 statement. */
export function pageState(db: Database.Database, supplier_id: string): PageState {
  return db
    .prepare(
      `SELECT COALESCE(MAX(seq), 0) AS last_seq, COALESCE(SUM(debt_minor), 0) AS balance_minor,
        (SELECT a.alert_id FROM alerts a WHERE a.kind = 'petty_cash' AND a.state = 'open' AND json_extract(a.values_json, '$.supplier_id') = @supplier_id LIMIT 1) AS waiting
       FROM supplier_lines WHERE supplier_id = @supplier_id`,
    )
    .get({ supplier_id }) as PageState;
}

/** P-25 */
export function requireNoneWaiting(p: PageState): void {
  if (p.waiting !== null) throw new DomainError('SUPPLIER_PAYMENT_WAITING', { alert_id: p.waiting });
}

/** P-25, P-28: nobody else's request waits, and the form saw the last line. 1 statement. */
export function requireSeen(ctx: CommandCtx, supplier_id: string, seen_seq: number): PageState {
  const p = pageState(ctx.tx.db, supplier_id);
  requireNoneWaiting(p);
  if (p.last_seq !== seen_seq) throw new DomainError('SUPPLIER_CHANGED', { seen_seq: p.last_seq });
  return p;
}

/** P-27: more than is owed only with the second tap. */
export function requireNotOver(amount_minor: number, balance_minor: number, confirm_advance: boolean | undefined): void {
  const over = amount_minor - Math.max(balance_minor, 0);
  if (over > 0 && confirm_advance !== true) throw new DomainError('SUPPLIER_OVERPAID', { advance_minor: over });
}

/** P-29: never more than they have of ours. */
export function requireAdvance(amount_minor: number, balance_minor: number): void {
  const advance_minor = Math.max(-balance_minor, 0);
  if (amount_minor > advance_minor) throw new DomainError('SUPPLIER_BACK_TOO_MUCH', { advance_minor });
}

/** What each picked bill still has open; one that is gone, or another supplier's → 404. 1 statement, none without picks. */
export function pickedBills(db: Database.Database, supplier_id: string, bill_ids: readonly string[]): SettledBill[] {
  if (bill_ids.length === 0) return [];
  const bills = new Map(settleBills(linesOf(db, supplier_id)).bills.map((b) => [b.bill_id, b]));
  return bill_ids.map((bill_id) => {
    const b = bills.get(bill_id);
    if (b === undefined || b.state === 'gone') throw new DomainError('SUPPLIER_BILL_NOT_FOUND', { bill_id });
    return b;
  });
}

export interface BillNow {
  bill_id: string;
  supplier_id: string | null;
  kind: 'delivery' | 'bill' | 'opening';
  receipt_event_id: string | null;
  date: string;
  seq: number;
  settle: 'later' | 'counter' | 'owner' | 'petty_cash';
  to_pay: number;
  amount_minor: number | null;
  first_amount_minor: number | null;
  reduced_minor: number;
  sent_back_minor: number;
  petty_minor: number;
}

/** A bill that stands, by its id or by the delivery it belongs to. 1 statement. */
export function billNow(db: Database.Database, by: 'bill_id' | 'receipt_event_id', id: string): BillNow | undefined {
  return db.prepare(`SELECT * FROM supplier_bills WHERE ${by} = ? AND gone = 0`).get(id) as BillNow | undefined;
}

const DAY_MS = 86_400_000;
export const shift = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * P-15: the same amount of the same supplier: a typed bill asks against every bill within a day; a delivery against
 * typed bills within a day and other deliveries of its own day. 1 statement, none when confirmed or to follow.
 */
export function guardSameBill(ctx: CommandCtx, b: { supplier_id: string; date: string; amount_minor: number | null; typed: boolean; but?: string }, confirm_same: boolean | undefined): void {
  if (confirm_same === true || b.amount_minor === null) return;
  const same = ctx.tx.db
    .prepare(
      `SELECT bill_id, date, amount_minor FROM supplier_bills
        WHERE supplier_id = @supplier_id AND gone = 0 AND amount_minor = @amount_minor AND date BETWEEN @from AND @to AND bill_id IS NOT @but
          AND (@typed = 1 OR kind <> 'delivery' OR date = @date)
        ORDER BY date DESC, seq DESC LIMIT 1`,
    )
    .get({ supplier_id: b.supplier_id, amount_minor: b.amount_minor, date: b.date, from: shift(b.date, -1), to: shift(b.date, 1), but: b.but ?? null, typed: b.typed ? 1 : 0 });
  if (same !== undefined) throw new DomainError('SUPPLIER_BILL_SAME', same as Record<string, unknown>);
}

const OPENING = `SELECT e.seq, json_extract(e.payload, '$.date') AS date,
    (SELECT l.kind FROM supplier_lines l WHERE l.supplier_id = @supplier_id AND l.bill_id = @bill_id AND l.seq < e.seq ORDER BY l.seq DESC, l.line_no DESC LIMIT 1) AS had
  FROM events e WHERE e.stream_type = 'supplier' AND e.stream_id = @supplier_id AND e.event_type = 'SupplierOpeningEntered'
    AND NOT EXISTS (SELECT 1 FROM supplier_lines u WHERE u.undoes_entry_id = json_extract(e.payload, '$.entry_id'))
  ORDER BY e.seq DESC LIMIT 1`;

/** P-14: a delivery from before the opening balance, and not on the page then, never comes onto it. `seq` null = new. 1 statement. */
export function guardOpening(ctx: CommandCtx, supplier_id: string, d: { date: string; seq: number | null; bill_id: string | null }): void {
  const o = ctx.tx.db.prepare(OPENING).get({ supplier_id, bill_id: d.bill_id }) as { seq: number; date: string; had: string | null } | undefined;
  if (o === undefined || (d.date >= o.date && (d.seq === null || d.seq > o.seq))) return;
  if (o.had === null || o.had === 'moved_out') throw new DomainError('SUPPLIER_BILL_IN_OPENING', { supplier_id, opening_date: o.date });
}

/** Whether an opening entry stands (P-13). 1 statement. */
export function openingStands(db: Database.Database, supplier_id: string): boolean {
  return db.prepare(OPENING).get({ supplier_id, bill_id: null }) !== undefined;
}

/** P-10: a waiting payment that names a bill which goes is taken back by the system. 1 statement (+ closeMany's). */
export function closeWaitingFor(ctx: CommandCtx, bill_ids: readonly string[]): EventDraft[] {
  if (bill_ids.length === 0) return [];
  const open = ctx.tx.db
    .prepare(
      `SELECT a.alert_id FROM alerts a WHERE a.kind = 'petty_cash' AND a.state = 'open'
        AND EXISTS (SELECT 1 FROM json_each(a.values_json, '$.bill_ids') b JOIN json_each(?) x ON x.value = b.value)`,
    )
    .pluck()
    .all(JSON.stringify(bill_ids)) as string[];
  return open.length === 0 ? [] : alerts.closeMany(ctx, open.map((alert_id) => ({ alert_id, reason: 'obsolete' as const, note: 'bill_changed' })));
}

export type SupplierTextField = 'note' | 'what' | 'reference';
/** P-34: free text stays in the hub's own table. 1 statement for each one given. */
export function writeSupplierTexts(ctx: CommandCtx, subject_id: string, texts: Partial<Record<SupplierTextField, string | undefined>>): void {
  const put = ctx.tx.db.prepare('INSERT INTO supplier_texts (subject_id, field, text) VALUES (?, ?, ?)');
  for (const [field, text] of Object.entries(texts)) if (text !== undefined) put.run(subject_id, field, text);
}
