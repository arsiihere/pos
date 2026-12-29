import { createHash } from 'node:crypto';
import { DomainError } from '@pos/domain';
import type Database from 'better-sqlite3';
import type { WriterTx } from '../engine-host/writer.js';
import type { SecretGen } from '../lib/secrets.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { seatingOf } from '../tables/reads.js';
import { cleanName, freeName, shownName } from './names.js';

// 02q §3.2: visits, members and the scan. State tables, no events (Q-2). A visit is CHOOSING (of a table) or SEATED (of a
// party = seating + party_no); what it may do now is worked out by `shownOf`, never stored. The carts live in memory
// (cart.ts), so a scan only says which lines come along; the caller moves them after the commit.

export const MAX_PHONES = 50;
/** V-1b: lines of a visit that ended unpaid come along for this long */
const BRING_MS = 15 * 60_000;

export type EndReason = 'timeout' | 'not_together' | 'others_seated' | 'table_taken' | 'merged' | 'new_party' | 'cleaned' | 'day_closed' | 'closed';

export interface VisitRow {
  visit_id: string;
  table_id: string;
  seating_id: string | null;
  party_no: number | null;
  state: 'CHOOSING' | 'SEATED' | 'ENDED';
  end_reason: EndReason | null;
  party_size: number | null;
  bill_mode_id: string | null;
  created_at: number;
  last_active_at: number;
  ended_at: number | null;
}

export interface MemberRow {
  member_id: string;
  visit_id: string;
  name: string | null;
  n: number;
  left_at: number | null;
  removed_at: number | null;
}

type Db = Database.Database;
type Tx = Pick<WriterTx, 'db' | 'ids' | 'clock'> & { secrets: SecretGen };

const hashOf = (token: string): Buffer => createHash('sha256').update(token).digest();

export const visitById = (db: Db, visit_id: string): VisitRow | undefined =>
  db.prepare('SELECT * FROM qr_visits WHERE visit_id = ?').get(visit_id) as VisitRow | undefined;

export const visitOfSeating = (db: Db, seating_id: string): VisitRow | undefined =>
  db.prepare(`SELECT * FROM qr_visits WHERE seating_id = ? AND state = 'SEATED'`).get(seating_id) as VisitRow | undefined;

export const choosingVisit = (db: Db, table_id: string): VisitRow | undefined =>
  db.prepare(`SELECT * FROM qr_visits WHERE table_id = ? AND state = 'CHOOSING'`).get(table_id) as VisitRow | undefined;

/** The phones in the visit now: neither left (V-1b) nor removed (V-11), in join order. */
export const membersOf = (db: Db, visit_id: string): MemberRow[] =>
  db
    .prepare('SELECT member_id, visit_id, name, n, left_at, removed_at FROM qr_members WHERE visit_id = ? AND left_at IS NULL AND removed_at IS NULL ORDER BY n')
    .all(visit_id) as MemberRow[];

/** The member a token belongs to; a phone that left or was removed has none (K-2, V-11). */
export function memberOfToken(db: Db, token: string | undefined): MemberRow | undefined {
  if (token === undefined || token === '') return undefined;
  const row = db.prepare('SELECT member_id, visit_id, name, n, left_at, removed_at FROM qr_members WHERE token_hash = ?').get(hashOf(token)) as MemberRow | undefined;
  return row === undefined || row.left_at !== null || row.removed_at !== null ? undefined : row;
}

/** Also of a phone that has left or was removed: a token is never given twice. */
const knownToken = (db: Db, token: string): boolean => db.prepare('SELECT 1 FROM qr_members WHERE token_hash = ?').get(hashOf(token)) !== undefined;

/** A seating without a row is party 1 (§5.1). */
export const partyNoOf = (db: Db, seating_id: string): number =>
  (db.prepare('SELECT party_no FROM qr_parties WHERE seating_id = ?').pluck().get(seating_id) as number | undefined) ?? 1;

/** The bill a new order of the seating would join (05 `bills_live_seating`: never one reopened for corrections). */
export const openBillOfSeating = (db: Db, seating_id: string): { bill_id: string; closed_before: 0 | 1 } | undefined =>
  db
    .prepare(
      `SELECT b.bill_id AS bill_id, EXISTS (SELECT 1 FROM qr_bills q WHERE q.bill_id = b.bill_id AND q.first_closed_at IS NOT NULL) AS closed_before
         FROM bills b WHERE b.seating_id = ? AND b.state <> 'closed' AND b.absorbed_into IS NULL AND b.reopen_mode IS NOT 'corrections' ORDER BY b.opened_at DESC, b.bill_id DESC LIMIT 1`,
    )
    .get(seating_id) as { bill_id: string; closed_before: 0 | 1 } | undefined;

interface PartyBills {
  bills: number;
  open: number;
  paid: number;
  last_closed_at: number | null;
}

/** V-6: the party, and every party it was joined into since (a chain: each join of tables adds one step). */
const PARTIES = `WITH RECURSIVE parties (seating_id, party_no) AS (
    SELECT @seating_id, @party_no
    UNION
    SELECT j.into_seating_id, j.into_party_no FROM parties p JOIN qr_party_joins j ON j.seating_id = p.seating_id AND j.party_no = p.party_no)`;

/** V-8b: the bills a party may read, oldest first; a bill that was joined into another is gone (05 §3.9). */
export const billIdsOfParty = (db: Db, seating_id: string, party_no: number): string[] =>
  db
    .prepare(
      `${PARTIES} SELECT b.bill_id FROM bills b WHERE b.absorbed_into IS NULL
          AND b.bill_id IN (SELECT q.bill_id FROM parties p JOIN qr_bills q ON q.seating_id = p.seating_id AND q.party_no = p.party_no)
        ORDER BY b.opened_at, b.bill_id`,
    )
    .pluck()
    .all({ seating_id, party_no }) as string[];

/** V-6: the party it is now, after every join of tables; itself when there was none. */
export function partyNow(db: Db, seating_id: string, party_no: number): { seating_id: string; party_no: number } {
  const next = db.prepare('SELECT into_seating_id AS seating_id, into_party_no AS party_no FROM qr_party_joins WHERE seating_id = ? AND party_no = ?');
  let at = { seating_id, party_no };
  for (;;) {
    const into = next.get(at.seating_id, at.party_no) as typeof at | undefined;
    if (into === undefined) return at;
    at = into;
  }
}

/** V-8b: what is known of a party's own bills. `paid` = closed as paid at least once (never only "closed empty", K-8). */
export const partyBills = (db: Db, seating_id: string, party_no: number): PartyBills =>
  db
    .prepare(
      `SELECT COUNT(*) AS bills, COALESCE(SUM(b.state <> 'closed'), 0) AS open,
              COALESCE(SUM(EXISTS (SELECT 1 FROM invoices i WHERE i.bill_id = q.bill_id)), 0) AS paid, MAX(q.last_closed_at) AS last_closed_at
         FROM qr_bills q JOIN bills b ON b.bill_id = q.bill_id AND b.absorbed_into IS NULL WHERE q.seating_id = ? AND q.party_no = ?`,
    )
    .get(seating_id, party_no) as PartyBills;

/** V-1 row 3: may a new phone join the seating's own party? */
function mayJoinSeating(db: Db, seating: { seating_id: string; state: string }, party_no: number): boolean {
  if (seating.state === 'NEEDS_CLEANING') return false;
  const bill = openBillOfSeating(db, seating.seating_id);
  return bill === undefined ? partyBills(db, seating.seating_id, party_no).bills === 0 : bill.closed_before === 0;
}

/** Ends a visit. Its members keep their tokens: they read their bills for 2 h, and bring their own lines (V-1b). */
export function endVisit(db: Db, visit_id: string, reason: EndReason, now: number): void {
  db.prepare(`UPDATE qr_visits SET state = 'ENDED', end_reason = ?, ended_at = ? WHERE visit_id = ? AND state <> 'ENDED'`).run(reason, now, visit_id);
}

export interface ScanInput {
  code: string;
  token?: string;
  /** made by the page before it calls: the same one again is a join whose answer was lost */
  new_token?: string;
  name?: string;
  party_size?: number;
  /** V-1a: the answer to "Are you together?" */
  together?: boolean;
  /** the visit that answer is about; another one is asked about again */
  asked?: string;
}

export interface ScanCarts {
  /** units in the cart now, for the question (V-1a) */
  unitsOf(visit_id: string): number;
  /** a send of the visit is in its 5 s (§3.4): the answer waits */
  locked(visit_id: string): boolean;
  /** the restaurant has switched phone ordering off: only a phone that is at the table already goes on */
  off?: boolean;
}

export type ScanResult =
  | { ask: { visit_id: string; name: string; items: number } }
  | {
      ask?: undefined;
      visit_id: string;
      member_id: string;
      /** a new token; null = the phone keeps the one it has */
      token: string | null;
      /** V-1b: take this member's own unsent lines out of that visit's cart and put them into this one, after the commit */
      brings: { visit_id: string; member_id: string } | null;
      /** the visit that "no, not together" ended */
      ended: string | null;
    };

/** 02q V-1, V-1a, V-1b, V-10: one scan of a card, in the caller's writer transaction. No event (R1-4: a scan seats nobody). */
export function scan(tx: Tx, input: ScanInput, carts: ScanCarts): ScanResult {
  const { db } = tx;
  const now = tx.clock.branchNow();
  const table_id = db.prepare('SELECT table_id FROM table_qr_codes WHERE code = ?').pluck().get(input.code.toUpperCase()) as string | undefined;
  const known = table_id !== undefined && (branchConfig()?.floors.some((f) => f.tables.some((t) => t.table_id === table_id)) ?? false);
  if (table_id === undefined || !known) throw new DomainError('QR_CODE_INVALID');

  const seating = seatingOf(db, table_id);
  const party_no = seating === null ? 0 : partyNoOf(db, seating.seating_id);
  const again = memberOfToken(db, input.new_token);
  const before = again ?? memberOfToken(db, input.token);
  const beforeVisit = before === undefined ? undefined : visitById(db, before.visit_id);

  // Row 2: the same phone at the same table
  if (before !== undefined && beforeVisit !== undefined) {
    const here =
      (beforeVisit.state === 'CHOOSING' && beforeVisit.table_id === table_id) ||
      (beforeVisit.state === 'SEATED' && seating !== null && beforeVisit.seating_id === seating.seating_id && beforeVisit.party_no === party_no);
    if (here) return { visit_id: beforeVisit.visit_id, member_id: before.member_id, token: again === undefined ? null : input.new_token!, brings: null, ended: null };
  }
  if (carts.off === true) throw new DomainError('QR_NOT_ALLOWED', { reason: 'off' });
  // V-1b: its order waits at the table it would leave, and only a phone of that table can take it back
  if (beforeVisit?.state === 'CHOOSING' && before!.left_at === null && carts.locked(beforeVisit.visit_id)) throw new DomainError('QR_NOT_ALLOWED', { reason: 'cart_locked' });

  let ended: string | null = null;
  let visit: VisitRow | undefined;
  const seated = seating !== null && mayJoinSeating(db, seating, party_no) ? seating : null;
  if (seated !== null) {
    visit = visitOfSeating(db, seated.seating_id);
    // V-1a (B-7): "not together" with guests whom the staff have seated since: it joins nothing
    if (visit !== undefined && input.together === false && input.asked === visit.visit_id) throw new DomainError('QR_NOT_ALLOWED', { reason: 'ask_staff' });
  } else {
    visit = choosingVisit(db, table_id);
    // V-1a: another phone is choosing here already
    const others = visit === undefined ? [] : membersOf(db, visit.visit_id);
    if (visit !== undefined && others.length === 0) {
      // all its phones have left (V-1b): the next guests get neither their cart nor their number
      endVisit(db, visit.visit_id, 'not_together', now);
      ended = visit.visit_id;
      visit = undefined;
    } else if (visit !== undefined) {
      if (carts.locked(visit.visit_id)) throw new DomainError('QR_NOT_ALLOWED', { reason: 'cart_locked' });
      if (input.together === undefined || input.asked !== visit.visit_id) return { ask: { visit_id: visit.visit_id, name: shownName(others[0]!), items: carts.unitsOf(visit.visit_id) } };
      if (!input.together) {
        endVisit(db, visit.visit_id, 'not_together', now);
        ended = visit.visit_id;
        visit = undefined;
      }
    }
  }

  const visit_id = visit?.visit_id ?? tx.ids.next();
  const present = visit === undefined ? [] : membersOf(db, visit_id);
  if (present.length >= MAX_PHONES) throw new DomainError('QR_NOT_ALLOWED', { reason: 'phones_full' });
  if (visit === undefined) {
    db.prepare(
      `INSERT INTO qr_visits (visit_id, table_id, seating_id, party_no, state, created_at, last_active_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(visit_id, seated?.primary_table_id ?? table_id, seated?.seating_id ?? null, seated === null ? null : party_no, seated === null ? 'CHOOSING' : 'SEATED', now, now);
  }

  const last = db.prepare('SELECT COALESCE(MAX(n), 0) FROM qr_members WHERE visit_id = ?').pluck().get(visit_id) as number;
  const member_id = tx.ids.next();
  const token = again === undefined && input.new_token !== undefined && !knownToken(db, input.new_token) ? input.new_token : tx.secrets.token256();
  const name = freeName(cleanName(input.name) ?? before?.name ?? null, present.map((m) => m.name));
  db.prepare('INSERT INTO qr_members (member_id, visit_id, token_hash, name, n, joined_at) VALUES (?, ?, ?, ?, ?, ?)').run(member_id, visit_id, hashOf(token), name, last + 1, now);
  setPartySize(db, visit_id, member_id, input.party_size);

  return { visit_id, member_id, token, brings: bringsOf(db, before, beforeVisit, now), ended };
}

/** V-1b (K-2): a phone leaves a CHOOSING visit; from one that ended unpaid in the last 15 min it still brings its lines. */
function bringsOf(db: Db, before: MemberRow | undefined, visit: VisitRow | undefined, now: number): { visit_id: string; member_id: string } | null {
  if (before === undefined || visit === undefined) return null;
  if (visit.state === 'CHOOSING') {
    db.prepare('UPDATE qr_members SET left_at = ? WHERE member_id = ?').run(now, before.member_id);
  } else {
    const paid = visit.seating_id !== null && visit.party_no !== null && partyBills(db, visit.seating_id, visit.party_no).paid > 0;
    if (visit.state !== 'ENDED' || paid || now - (visit.ended_at ?? 0) > BRING_MS) return null;
  }
  return { visit_id: visit.visit_id, member_id: before.member_id };
}

/** V-10: asked of the first member only, while neither the visit nor its seating has one; never guessed (R1-3). */
export function setPartySize(db: Db, visit_id: string, member_id: string, size: number | undefined): void {
  if (size === undefined) return;
  db.prepare(
    `UPDATE qr_visits SET party_size = @size WHERE visit_id = @visit_id AND party_size IS NULL
        AND NOT EXISTS (SELECT 1 FROM seatings s WHERE s.seating_id = qr_visits.seating_id AND s.party_size IS NOT NULL)
        AND @member_id = (SELECT member_id FROM qr_members WHERE visit_id = @visit_id AND left_at IS NULL AND removed_at IS NULL ORDER BY n LIMIT 1)`,
  ).run({ size, visit_id, member_id });
}

/** V-10: `PATCH /g/v1/me { name }`. */
export function renameMember(db: Db, member: MemberRow, raw: string): string | null {
  const name = freeName(cleanName(raw), membersOf(db, member.visit_id).filter((m) => m.member_id !== member.member_id).map((m) => m.name));
  db.prepare('UPDATE qr_members SET name = ? WHERE member_id = ?').run(name, member.member_id);
  return name;
}

export type Shown = 'open' | 'being_cleaned' | 'ask_staff' | 'paid' | 'removed' | 'paused' | 'ended';

/** §3.2 "What a visit may do now": worked out on every request and every view. Only `open` may send. */
export function shownOf(db: Db, visit: VisitRow): Shown {
  if (visit.state === 'ENDED') return 'ended';
  if (visit.state === 'CHOOSING') {
    const seating = seatingOf(db, visit.table_id);
    if (seating === null) return paused(db, [visit.table_id]) ? 'paused' : 'open';
    return seating.state === 'NEEDS_CLEANING' ? 'being_cleaned' : 'ask_staff';
  }
  const { seating_id, party_no } = visit as { seating_id: string; party_no: number };
  const own = partyBills(db, seating_id, party_no);
  if (own.bills > 0 && own.open === 0) return own.paid > 0 ? 'paid' : 'removed';
  const live = openBillOfSeating(db, seating_id);
  // K-7: another party's bill, or only an own one that is open for corrections: a new order would open a second bill
  if (live === undefined ? own.bills > 0 : !isPartyBill(db, live.bill_id, seating_id, party_no)) return 'ask_staff';
  const tables = db.prepare('SELECT table_id FROM seating_tables WHERE seating_id = ?').pluck().all(seating_id) as string[];
  return paused(db, tables) ? 'paused' : 'open';
}

/** A bill that no fold has linked yet is the present party's (V-9a makes the row when the bill is first stored). */
function isPartyBill(db: Db, bill_id: string, seating_id: string, party_no: number): boolean {
  const links = db.prepare('SELECT seating_id, party_no FROM qr_bills WHERE bill_id = ?').all(bill_id) as Array<{ seating_id: string; party_no: number }>;
  return links.length === 0 ? party_no === partyNoOf(db, seating_id) : links.some((l) => l.seating_id === seating_id && l.party_no === party_no);
}

const paused = (db: Db, table_ids: string[]): boolean =>
  db.prepare('SELECT 1 FROM qr_pauses WHERE table_id IN (SELECT value FROM json_each(?)) LIMIT 1').get(JSON.stringify(table_ids)) !== undefined;

/** The visit at a table now: the party's that sits there, else the one that chooses. */
export function visitAt(db: Db, table_id: string): VisitRow | undefined {
  const seating = seatingOf(db, table_id);
  return (seating === null ? undefined : visitOfSeating(db, seating.seating_id)) ?? choosingVisit(db, table_id);
}

/** V-12, for the staff's screen */
export const pausedAt = (db: Db, table_id: string): boolean => paused(db, seatingOf(db, table_id)?.table_ids ?? [table_id]);

/** V-4: the staff said "same guests" of this visit. Only while it still chooses at that table: another one is others', and ends. */
export function seatSameGuests(db: Db, visit_id: string | undefined, seating: { seating_id: string; primary_table_id: string }): void {
  if (visit_id !== undefined && choosingVisit(db, seating.primary_table_id)?.visit_id === visit_id) seatVisit(db, visit_id, seating);
}

/** A CHOOSING visit becomes the party's (V-4 "same guests", §6.3 step 6). In the transaction that opens the seating, before its folds run. */
export function seatVisit(db: Db, visit_id: string, seating: { seating_id: string; primary_table_id: string }): void {
  db.prepare(`UPDATE qr_visits SET state = 'SEATED', seating_id = ?, table_id = ?, party_no = ? WHERE visit_id = ? AND state = 'CHOOSING'`).run(
    seating.seating_id,
    seating.primary_table_id,
    partyNoOf(db, seating.seating_id),
    visit_id,
  );
}
