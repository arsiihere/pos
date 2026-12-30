import { GUEST_ACTOR_ID } from '@pos/domain';
import type {
  OrderPlacedPayload,
  PosEvent,
  SeatingSplitPayload,
  TableCleanedPayload,
  TableMovedPayload,
  TableOpenedPayload,
  TablesMergedPayload,
} from '@pos/events';
import type Database from 'better-sqlite3';
import type { Writer } from '../engine-host/writer.js';
import { choosingVisit, endVisit, openBillOfSeating, partyBills, partyNoOf, visitOfSeating, type EndReason } from './visits.js';

// 02q §3.2 V-9a: what the staff's commands do to visits, parties and bills. One `addBeforeCommit` hook: it sees the
// projections of the same transaction and writes only qr_* tables. It runs in a savepoint: a failure takes back only its
// own writes, is logged and marks the visits for repair; it never fails the staff's command. It runs with QR off too.

type Db = Database.Database;

export interface VisitChange {
  visit_id: string;
  reason: EndReason;
}

/** The events the hook reads. The bill ones are those that store a bill or change its state (05). */
const FOLDED = new Set([
  'OrderPlaced',
  'TableOpened',
  'TableMoved',
  'TablesMerged',
  'SeatingSplit',
  'TableCleaned',
  'BillClosedEmpty',
  'BillOpened',
  'InvoiceIssued',
  'BillReopened',
  'BusinessDayClosed',
  'BillRequested',
]);
const BILL_EVENTS = new Set(['BillOpened', 'InvoiceIssued', 'BillClosedEmpty', 'BillReopened']);
const DINE_IN = 'dine_in:';

/** V-9a, for the events of one transaction, in their order. Returns the visits it ended. */
export function foldVisits(db: Db, events: readonly PosEvent[]): VisitChange[] {
  const changes: VisitChange[] = [];
  for (const event of events) if (FOLDED.has(event.event_type)) foldOne(db, event, changes);
  return changes;
}

function foldOne(db: Db, event: PosEvent, changes: VisitChange[]): void {
  const at = event.recorded_at;
  const end = (visit: { visit_id: string } | undefined, reason: EndReason): void => {
    if (visit === undefined) return;
    endVisit(db, visit.visit_id, reason, at);
    changes.push({ visit_id: visit.visit_id, reason });
  };
  if (BILL_EVENTS.has(event.event_type)) linkBill(db, (event.payload as { bill_id: string }).bill_id);
  switch (event.event_type) {
    case 'OrderPlaced': {
      // V-8a: an order that opens another bill after the party's own is a new party's
      const p = event.payload as OrderPlacedPayload;
      if (p.order_type !== 'dine_in' || !p.table_key.startsWith(DINE_IN)) return;
      const seating_id = p.table_key.slice(DINE_IN.length);
      if (partyIsOver(db, seating_id)) newParty(db, seating_id, end);
      return;
    }
    case 'TableOpened': {
      // V-4: "same guests" and a guest's own order have made the visit SEATED before this hook; what still chooses is others
      const p = event.payload as TableOpenedPayload;
      return end(choosingVisit(db, p.table_id), 'others_seated');
    }
    case 'TableMoved': {
      // V-5: the visit and the pause (V-12) go with the party
      const p = event.payload as TableMovedPayload;
      end(choosingVisit(db, p.to_table_id), 'table_taken');
      db.prepare(`UPDATE qr_visits SET table_id = ? WHERE seating_id = ? AND state = 'SEATED'`).run(p.to_table_id, p.seating_id);
      db.prepare('DELETE FROM qr_pauses WHERE table_id = ?').run(p.to_table_id);
      db.prepare('UPDATE qr_pauses SET table_id = ? WHERE table_id = ?').run(p.to_table_id, p.from_table_id);
      return;
    }
    case 'TablesMerged': {
      const p = event.payload as TablesMergedPayload;
      if (p.absorbed_seating_id === null) {
        for (const table_id of p.table_ids) end(choosingVisit(db, table_id), 'table_taken');
        return;
      }
      return mergeParties(db, p.into_seating_id, p.absorbed_seating_id, end);
    }
    case 'SeatingSplit': {
      const p = event.payload as SeatingSplitPayload;
      if (p.new_seating_id !== null) end(choosingVisit(db, p.to_table_id), 'table_taken');
      return;
    }
    case 'TableCleaned': {
      const p = event.payload as TableCleanedPayload;
      end(visitOfSeating(db, p.seating_id), 'cleaned');
      db.prepare('DELETE FROM qr_pauses WHERE table_id IN (SELECT value FROM json_each(?))').run(JSON.stringify(p.table_ids));
      return;
    }
    case 'BillRequested': {
      // B-3a: the staff's own ask has no mode, also when the guests had chosen one before
      if (event.actor_id !== GUEST_ACTOR_ID) db.prepare(`UPDATE qr_visits SET bill_mode_id = NULL WHERE seating_id = ? AND state = 'SEATED'`).run((event.payload as { seating_id: string }).seating_id);
      return;
    }
    case 'BusinessDayClosed': {
      for (const visit of db.prepare(`SELECT visit_id FROM qr_visits WHERE state = 'CHOOSING'`).all() as Array<{ visit_id: string }>) end(visit, 'day_closed');
      db.prepare('DELETE FROM qr_pauses').run();
      return;
    }
    default:
      return;
  }
}

type End = (visit: { visit_id: string } | undefined, reason: EndReason) => void;

const setParty = (db: Db, seating_id: string, party_no: number): void =>
  void db.prepare('INSERT INTO qr_parties (seating_id, party_no) VALUES (?, ?) ON CONFLICT (seating_id) DO UPDATE SET party_no = excluded.party_no').run(seating_id, party_no);

/**
 * V-8a: the present party has had its bill, that bill can take no more orders (paid, or open for corrections only), and
 * there is an order outside it: another party eats here now. One rule for the fold and for the repair.
 */
function partyIsOver(db: Db, seating_id: string): boolean {
  if (partyBills(db, seating_id, partyNoOf(db, seating_id)).bills === 0 || openBillOfSeating(db, seating_id) !== undefined) return false;
  return (
    db
      .prepare(
        `SELECT 1 FROM seating_orders so JOIN orders o ON o.order_id = so.order_id
          WHERE so.seating_id = ? AND o.billed_at IS NULL AND o.cancelled_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM bill_orders x JOIN bills b ON b.bill_id = x.bill_id WHERE x.order_id = o.order_id AND b.state <> 'closed') LIMIT 1`,
      )
      .get(seating_id) !== undefined
  );
}

const choosingOnTablesOf = (db: Db, seating_id: string): Array<{ visit_id: string }> =>
  db
    .prepare(`SELECT v.visit_id FROM qr_visits v JOIN seating_tables t ON t.table_id = v.table_id WHERE t.seating_id = ? AND v.state = 'CHOOSING'`)
    .all(seating_id) as Array<{ visit_id: string }>;

function newParty(db: Db, seating_id: string, end: End): void {
  setParty(db, seating_id, partyNoOf(db, seating_id) + 1);
  end(visitOfSeating(db, seating_id), 'new_party');
  for (const visit of choosingOnTablesOf(db, seating_id)) end(visit, 'new_party');
}

/** V-6 (K-1): both visits end; the joined seating is a new party, whose bills the two old ones may read too. */
function mergeParties(db: Db, into: string, absorbed: string, end: End): void {
  const next = partyNoOf(db, into) + 1;
  const join = db.prepare('INSERT OR IGNORE INTO qr_party_joins (seating_id, party_no, into_seating_id, into_party_no) VALUES (?, ?, ?, ?)');
  for (const seating_id of [into, absorbed]) {
    join.run(seating_id, partyNoOf(db, seating_id), into, next);
    end(visitOfSeating(db, seating_id), 'merged');
  }
  setParty(db, into, next);
  for (const visit of choosingOnTablesOf(db, into)) end(visit, 'merged');
  // the bill that is open now is the new party's; one that was closed once stays closed to new phones (V-1 row 3)
  const live = openBillOfSeating(db, into);
  if (live !== undefined) {
    db.prepare(
      `INSERT OR IGNORE INTO qr_bills (bill_id, seating_id, party_no, first_closed_at)
       SELECT @bill_id, @into, @next, (SELECT MIN(first_closed_at) FROM qr_bills WHERE bill_id = @bill_id)`,
    ).run({ bill_id: live.bill_id, into, next });
  }
}

/**
 * V-9a (K-3): a bill's row is made with the seating's present party when the bill is first stored; the closing times follow
 * `bills.state`, never `BillClosed`, which names no bill and is not always written.
 */
function linkBill(db: Db, bill_id: string): void {
  const bill = db.prepare('SELECT seating_id, state, closed_at FROM bills WHERE bill_id = ?').get(bill_id) as { seating_id: string | null; state: string; closed_at: number | null } | undefined;
  if (bill === undefined || bill.seating_id === null) return;
  db.prepare(
    `INSERT INTO qr_bills (bill_id, seating_id, party_no) SELECT @bill_id, @seating_id, @party_no
      WHERE NOT EXISTS (SELECT 1 FROM qr_bills WHERE bill_id = @bill_id)`,
  ).run({ bill_id, seating_id: bill.seating_id, party_no: partyNoOf(db, bill.seating_id) });
  if (bill.state === 'closed') {
    db.prepare('UPDATE qr_bills SET first_closed_at = COALESCE(first_closed_at, @at), last_closed_at = @at WHERE bill_id = @bill_id').run({ bill_id, at: bill.closed_at ?? 0 });
  }
}

/** V-9a: at boot, and before the next guest request after a fold failed. The visits and links as the projections say. */
export function reconcileVisits(db: Db, now: number): VisitChange[] {
  const changes: VisitChange[] = [];
  const end: End = (visit, reason) => {
    if (visit === undefined) return;
    endVisit(db, visit.visit_id, reason, now);
    changes.push({ visit_id: visit.visit_id, reason });
  };
  // bills of open seatings without a row, and closing times that were missed
  const bills = db
    .prepare(
      `SELECT b.bill_id FROM bills b JOIN seatings s ON s.seating_id = b.seating_id AND s.state <> 'CLOSED'
        WHERE b.absorbed_into IS NULL
          AND (NOT EXISTS (SELECT 1 FROM qr_bills q WHERE q.bill_id = b.bill_id)
               OR (b.state = 'closed' AND EXISTS (SELECT 1 FROM qr_bills q WHERE q.bill_id = b.bill_id AND q.last_closed_at IS NOT b.closed_at)))`,
    )
    .pluck()
    .all() as string[];
  for (const bill_id of bills) linkBill(db, bill_id);
  // V-8a: another party's order whose fold was lost
  for (const seating_id of db.prepare(`SELECT seating_id FROM seatings WHERE state <> 'CLOSED'`).pluck().all() as string[]) if (partyIsOver(db, seating_id)) newParty(db, seating_id, end);
  // SEATED visits of a seating that is gone, or of a party that is not the present one
  const seated = db.prepare(`SELECT v.visit_id, v.seating_id, v.party_no, v.table_id, s.primary_table_id FROM qr_visits v LEFT JOIN seatings s ON s.seating_id = v.seating_id AND s.state <> 'CLOSED' WHERE v.state = 'SEATED'`).all() as Array<{
    visit_id: string;
    seating_id: string;
    party_no: number;
    table_id: string;
    primary_table_id: string | null;
  }>;
  for (const v of seated) {
    if (v.primary_table_id === null || v.party_no !== partyNoOf(db, v.seating_id)) end(v, 'closed');
    else if (v.primary_table_id !== v.table_id) db.prepare('UPDATE qr_visits SET table_id = ? WHERE visit_id = ?').run(v.primary_table_id, v.visit_id);
  }
  return changes;
}

export interface VisitFolds {
  /** Called after the commit, outside it, with the visits a staff command ended. */
  onChanges(listener: (changes: readonly VisitChange[]) => void): void;
  /** V-9a: true at boot and after a failed fold, until `reconcileVisits` has run (before the next guest request). */
  needsRepair(): boolean;
  repaired(): void;
}

export function registerVisitFolds(
  writer: Pick<Writer, 'addBeforeCommit' | 'addAfterCommit'>,
  db: Db,
  log: (line: { qr_fold_failed: true; err: unknown }) => void,
  testHooks?: { beforeFold?: () => void },
): VisitFolds {
  const listeners: Array<(changes: readonly VisitChange[]) => void> = [];
  // true at the start: after a crash between a commit and its fold, or an update while guests sit. The staff's side needs
  // none of it, so the hub's boot does no work for it; the guest door repairs before its first request.
  let repair = true;
  // the changes of the transaction whose first event this is: a transaction that rolls back never hands them over
  let staged: { first: string; changes: VisitChange[] } | null = null;
  const inSavepoint = db.transaction((events: readonly PosEvent[]) => {
    testHooks?.beforeFold?.();
    return foldVisits(db, events);
  });
  writer.addBeforeCommit(({ appended }) => {
    staged = null;
    if (!appended.some((e) => FOLDED.has(e.event_type))) return;
    try {
      const changes = inSavepoint(appended); // inside the writer's transaction: a savepoint
      if (changes.length > 0) staged = { first: appended[0]!.event_id, changes };
    } catch (err) {
      repair = true;
      log({ qr_fold_failed: true, err });
    }
  });
  writer.addAfterCommit((appended) => {
    const mine = staged;
    staged = null;
    if (mine === null || appended[0]?.event_id !== mine.first) return;
    // a throw here would skip the later hooks and the publish of a saved command
    setImmediate(() => {
      for (const listener of listeners) {
        try {
          listener(mine.changes);
        } catch (err) {
          repair = true;
          log({ qr_fold_failed: true, err });
        }
      }
    });
  });
  return { onChanges: (l) => void listeners.push(l), needsRepair: () => repair, repaired: () => void (repair = false) };
}
