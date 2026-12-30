// 12r v0.10 DP-10 (05 v1.0.111 row B-1 (a)): a payment's number counts once. One statement reads every number that counts in the
// last 30 days for the asked modes; the match is in memory, because two spellings of one number ("tx-90 12", "TX9012") are
// the same and SQLite cannot normalise them. What counts: a live 05 payment `in` that is not marked "not received" (every
// ticked door payment is one), a ticked door payment of an order with nothing due (it has no 05 payment), and a return that
// is asked and still open, or approved: every approved one (`delivery_door_returns`), not only a payment's last (row 6b gives back
// twice, and the second time no number is asked). Scope 'door' (#8, #17, the correction to Received): all of it. Scope 'counter' (05's
// AddPayment): 05's own one-day rule as before, else only the door side; a card has no one-day rule of 05 ('counter_card').
// A leaf: SQL only, so `billing` and `delivery` both import it.
import type Database from 'better-sqlite3';

/** ⚠️ 05 v1.0.48 R2-Q3 (QB-3, R2-5): a wallet reference's duplicate key — upper-case, only A–Z / 0–9 kept. */
export function referenceKey(reference: string): string {
  return reference.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export const NUMBER_DAYS = 30;
const DAY_MS = 86_400_000;

const BOOK = `
SELECT pr.reference AS reference, bp.mode_id, bp.payment_id, d.door_payment_id, bp.bill_id, d.root_order_id AS order_id, sh.business_date = @today AS today
  FROM shifts sh JOIN bill_payments bp ON bp.shift_id = sh.shift_id JOIN payment_references pr ON pr.payment_id = bp.payment_id
  LEFT JOIN payment_verifications v ON v.payment_id = bp.payment_id
  LEFT JOIN delivery_door_payments d ON d.payment_id = bp.payment_id
 WHERE sh.business_date >= @from AND bp.mode_id IN (SELECT value FROM json_each(@modes)) AND bp.direction = 'in' AND bp.removed_at IS NULL
   AND CASE WHEN @own_day = 1 AND sh.business_date = @today THEN 1
            WHEN v.outcome = 'not_received' THEN 0
            ELSE @door_only = 0 OR d.door_payment_id IS NOT NULL END
UNION ALL
SELECT p.reference, d.mode_id, NULL, d.door_payment_id, NULL, d.root_order_id, d.recorded_at >= @opened_at
  FROM delivery_door_payments d JOIN door_payment_proofs p ON p.door_payment_id = d.door_payment_id
 WHERE d.state = 'settled' AND d.payment_id IS NULL AND p.reference IS NOT NULL
   -- given back with a number of its own: the next part counts that one
   AND NOT EXISTS (SELECT 1 FROM delivery_door_returns x JOIN door_return_requests q ON q.alert_id = x.alert_id WHERE x.door_payment_id = d.door_payment_id AND q.reference IS NOT NULL)
   AND d.recorded_at >= @from_ms AND d.mode_id IN (SELECT value FROM json_each(@modes))
UNION ALL
SELECT r.reference, r.mode_id, NULL, r.door_payment_id, NULL, r.order_id, r.asked_at >= @opened_at
  FROM door_return_requests r
 WHERE r.reference IS NOT NULL AND r.asked_at >= @from_ms AND r.mode_id IN (SELECT value FROM json_each(@modes))
   AND (EXISTS (SELECT 1 FROM alerts a WHERE a.alert_id = r.alert_id AND a.state = 'open')
     OR EXISTS (SELECT 1 FROM delivery_door_returns x WHERE x.alert_id = r.alert_id))`;

export interface NumberHit {
  /** used on the open business day (a card code: refused; an older one is a warning, codes are short and repeat) */
  today: boolean;
  bill_id: string | null;
  /** the root order of a door payment or a return */
  order_id: string | null;
}

interface BookRow {
  reference: string;
  mode_id: string;
  payment_id: string | null;
  door_payment_id: string | null;
  bill_id: string | null;
  order_id: string | null;
  today: 0 | 1;
}

/** The numbers that count for these modes. 1 statement (0 for no mode). */
export function numbersThatCount(db: Database.Database, o: { mode_ids: readonly string[]; business_date: string; opened_at: number; scope: 'door' | 'counter' | 'counter_card' }): ReadonlyMap<string, readonly BookRow[]> {
  const book = new Map<string, BookRow[]>();
  if (o.mode_ids.length === 0) return book;
  const from = new Date(Date.parse(`${o.business_date}T00:00:00Z`) - NUMBER_DAYS * DAY_MS).toISOString().slice(0, 10);
  const rows = db.prepare(BOOK).all({ modes: JSON.stringify(o.mode_ids), today: o.business_date, from, from_ms: o.opened_at - NUMBER_DAYS * DAY_MS, opened_at: o.opened_at, own_day: o.scope === 'counter' ? 1 : 0, door_only: o.scope === 'door' ? 0 : 1 }) as BookRow[]; // 1
  for (const r of rows) {
    const k = `${r.mode_id} ${referenceKey(r.reference)}`;
    book.set(k, [...(book.get(k) ?? []), r]);
  }
  return book;
}

/**
 * DP-10: where this number already counts, null = free. `except` = this payment's own row and its own 05 payment. A hit of
 * today comes before an older one. Memory.
 */
export function numberCountsAt(book: ReadonlyMap<string, readonly BookRow[]>, mode_id: string, reference: string, except: { door_payment_id?: string | null; payment_id?: string | null } = {}): NumberHit | null {
  const hits = (book.get(`${mode_id} ${referenceKey(reference)}`) ?? []).filter(
    (r) => (r.door_payment_id === null || r.door_payment_id !== except.door_payment_id) && (r.payment_id === null || r.payment_id !== except.payment_id),
  );
  const hit = hits.find((r) => r.today === 1) ?? hits[0];
  return hit === undefined ? null : { today: hit.today === 1, bill_id: hit.bill_id, order_id: hit.order_id };
}
