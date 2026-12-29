// 14 v0.3 §3.2, §5: the projection `suppliers`. It writes the lines of every supplier's page from the supplier events and
// from 08's deliveries. The one rule behind every line of a bill: debt = what the bill weighs after the event − what it
// weighed before (`weightOf`), so the sum of the lines is the balance whatever order things happen in (P-8, P-9, P-7b).
// 08's amounts are folded here from the receipt's own events, never read from an `inventory_*` table, which in a rebuild
// is already at its end (P-9). Live and catch-up run the same code.
import { settleBills, type SupplierLineKind, type SupplierSettle } from '@pos/domain';
import type {
  SupplierBalanceAgreedPayload,
  DeliverySupplierChangedPayload,
  GoodsReceivedPayload,
  InventoryEntryReversedPayload,
  PettyCashJoinedPayload,
  PettyCashUnjoinedPayload,
  PosEvent,
  ReceiptPricedPayload,
  SupplierAddedPayload,
  SupplierBillAddedPayload,
  SupplierBillMarkedPayload,
  SupplierBillReducedPayload,
  SupplierEntryUndonePayload,
  SupplierMoneyBackPayload,
  SupplierOpeningEnteredPayload,
  SupplierPaidPayload,
} from '@pos/events';
import type Database from 'better-sqlite3';
import type { Projection, ProjectionRegistry } from '../projections/registry.js';
import { linesOf } from './reads.js';

export const SUPPLIERS_PROJECTION = 'suppliers';
export const SUPPLIERS_EVENT_TYPES = [
  'SupplierAdded',
  'SupplierOpeningEntered',
  'SupplierBillAdded',
  'SupplierBillReduced',
  'SupplierPaid',
  'SupplierMoneyBack',
  'SupplierEntryUndone',
  'SupplierBillMarked',
  'SupplierBalanceAgreed',
  'DeliverySupplierChanged',
  'PettyCashJoined', // 15 v0.3 O-31
  'PettyCashUnjoined',
  'GoodsReceived',
  'ReceiptPriced',
  'InventoryEntryReversed',
  'BusinessDayOpened',
  'BusinessDayClosed',
] as const;
export const SUPPLIERS_TABLES = ['supplier_lines', 'supplier_bills', 'suppliers_added', 'supplier_day', 'petty_joins', 'petty_join_parts'] as const;

interface BillRow {
  bill_id: string;
  supplier_id: string | null;
  kind: 'delivery' | 'bill' | 'opening';
  entry_id: string;
  receipt_event_id: string | null;
  date: string;
  seq: number;
  settle: SupplierSettle;
  to_pay: number;
  amounts_json: string | null;
  bill_total_minor: number | null;
  amount_minor: number | null;
  first_amount_minor: number | null;
  reduced_minor: number;
  sent_back_minor: number;
  /** 15 O-32: joined to petty cash */
  petty_minor: number;
  moved: number;
  gone: number;
}

interface LineRow {
  kind: SupplierLineKind;
  supplier_id: string;
  debt_minor: number;
  date: string;
  entry_id: string;
  undoes_entry_id?: string;
  undoes_kind?: string;
  bill?: BillRow;
  actor_id?: string | null;
  source?: string | null;
  picks?: readonly string[];
  reason?: string | null;
  shift_id?: string | null;
  approved?: boolean;
  corrects_entry_id?: string | null;
  /** `agreed`: what both said */
  amount_minor?: number;
}

const BILL_COLUMNS = ['bill_id', 'supplier_id', 'kind', 'entry_id', 'receipt_event_id', 'date', 'seq', 'settle', 'to_pay', 'amounts_json', 'bill_total_minor', 'amount_minor', 'first_amount_minor', 'reduced_minor', 'sent_back_minor', 'petty_minor', 'moved', 'gone'] as const;
const PUT_BILL = `INSERT OR REPLACE INTO supplier_bills (${BILL_COLUMNS.join(', ')}) VALUES (${BILL_COLUMNS.map((c) => `@${c}`).join(', ')})`;
const PUT_LINE = `INSERT INTO supplier_lines (seq, line_no, supplier_id, kind, debt_minor, date, recorded_at, business_day_id, actor_id, source,
    entry_id, undoes_entry_id, undoes_kind, bill_id, bill_date, settle, amount_minor, picks_json, reason, shift_id, approved, corrects_entry_id)
  VALUES (@seq, @line_no, @supplier_id, @kind, @debt_minor, @date, @recorded_at, (SELECT business_day_id FROM supplier_day), @actor_id, @source,
    @entry_id, @undoes_entry_id, @undoes_kind, @bill_id, @bill_date, @settle, @amount_minor, @picks_json, @reason, @shift_id, @approved, @corrects_entry_id)`;

/** What a bill adds to the balance: nothing when gone, to follow (its reductions wait) or already paid from petty cash. */
export const weightOf = (b: Pick<BillRow, 'gone' | 'amount_minor' | 'settle' | 'reduced_minor' | 'petty_minor'>): number =>
  b.gone === 1 || b.amount_minor === null || b.settle === 'petty_cash' ? 0 : b.amount_minor - b.reduced_minor - b.petty_minor;
/** P-7a: what the bill amounts to now. Of one that is already paid the join only explains the amount (15 O-32). */
const amountNow = (b: BillRow): number | null => (b.amount_minor === null ? null : b.amount_minor - b.reduced_minor - (b.settle === 'petty_cash' ? 0 : b.petty_minor));

/** P-9: 08's one amount of a delivery: the paper's total, else its lines when all have one, else to follow. */
export function deliveryAmount(amounts: readonly (number | null)[], bill_total: number | null): number | null {
  if (bill_total !== null) return bill_total;
  return amounts.includes(null) ? null : (amounts as readonly number[]).reduce((sum, a) => sum + a, 0);
}

function applySuppliers(tx: Database.Database, e: PosEvent): void {
  let line_no = 0;
  const line = (l: LineRow): void => {
    line_no += 1;
    tx.prepare(PUT_LINE).run({
      seq: e.seq,
      line_no,
      supplier_id: l.supplier_id,
      kind: l.kind,
      debt_minor: l.debt_minor,
      date: l.date,
      recorded_at: e.recorded_at,
      actor_id: l.actor_id === undefined ? e.actor_id : l.actor_id,
      source: l.source ?? null,
      entry_id: l.entry_id,
      undoes_entry_id: l.undoes_entry_id ?? null,
      undoes_kind: l.undoes_kind ?? null,
      bill_id: l.bill?.bill_id ?? null,
      bill_date: l.bill?.date ?? null,
      settle: l.bill?.settle ?? null,
      amount_minor: l.bill === undefined ? (l.amount_minor ?? null) : amountNow(l.bill),
      picks_json: JSON.stringify(l.picks ?? []),
      reason: l.reason ?? null,
      shift_id: l.shift_id ?? null,
      approved: l.approved === true ? 1 : 0,
      corrects_entry_id: l.corrects_entry_id ?? null,
    });
  };
  const put = (b: BillRow): void => void tx.prepare(PUT_BILL).run(b);
  const billBy = (column: 'bill_id' | 'receipt_event_id', id: string) => tx.prepare(`SELECT * FROM supplier_bills WHERE ${column} = ?`).get(id) as BillRow | undefined;
  /** The bill as it is now, and the one line its change makes on its supplier's page. */
  const change = (before: BillRow, after: BillRow, l: Omit<LineRow, 'supplier_id' | 'debt_minor' | 'bill' | 'date'> & { date?: string }): void => {
    put(after);
    if (after.supplier_id === null) return;
    line({ date: after.date, ...l, supplier_id: after.supplier_id, debt_minor: weightOf(after) - weightOf(before), bill: after });
  };
  const amountChanged = (before: BillRow, after: BillRow): void => {
    const first_amount_minor = before.first_amount_minor ?? after.amount_minor;
    const now = { ...after, first_amount_minor };
    if (before.amount_minor === after.amount_minor) return put(now); // no line for no difference (P-10)
    change(before, now, { kind: before.amount_minor === null ? 'amount_written' : 'amount_changed', entry_id: e.event_id });
  };
  /** 15 O-32: a part of petty cash on a bill, or off it, on the page it is on now. A bill that is gone has no line more. */
  const joined = (bill_id: string, amount_minor: number, entry_date: string, l: Pick<LineRow, 'kind' | 'entry_id' | 'undoes_entry_id' | 'undoes_kind'>): void => {
    const b = billBy('bill_id', bill_id);
    if (b === undefined) return;
    const after = { ...b, petty_minor: b.petty_minor + amount_minor };
    if (b.gone === 1) put(after);
    else change(b, after, { ...l, date: entry_date > b.date ? entry_date : b.date });
  };
  /** P-17: what stands leaves one page and comes onto the other. A delivery without a supplier only comes. */
  const move = (b: BillRow, supplier_id: string, settle: SupplierSettle, entry_id: string): void => {
    const weight = weightOf({ ...b, settle });
    // P-21: the mark goes along while there is something to pay
    const open = b.to_pay === 1 && b.supplier_id !== null && settleBills(linesOf(tx, b.supplier_id)).bills.some((x) => x.bill_id === b.bill_id && x.open_minor > 0);
    if (b.supplier_id !== null) line({ kind: 'moved_out', supplier_id: b.supplier_id, debt_minor: -weightOf(b), date: b.date, entry_id, bill: b });
    const now: BillRow = { ...b, supplier_id, settle, to_pay: open ? 1 : 0, moved: b.supplier_id === null ? 0 : 1 };
    put(now);
    line({ kind: b.supplier_id === null ? 'delivery' : 'moved_in', supplier_id, debt_minor: weight, date: b.date, entry_id: b.bill_id, bill: now });
  };

  switch (e.event_type) {
    case 'BusinessDayOpened':
      tx.prepare('INSERT OR REPLACE INTO supplier_day (one, business_day_id) VALUES (1, ?)').run(e.event_id);
      tx.prepare('UPDATE supplier_lines SET business_day_id = ? WHERE business_day_id IS NULL').run(e.event_id); // P-46: written between two days
      return;
    case 'BusinessDayClosed':
      tx.prepare('UPDATE supplier_day SET business_day_id = NULL').run();
      return;
    case 'SupplierAdded': {
      const p = e.payload as SupplierAddedPayload;
      tx.prepare('INSERT OR IGNORE INTO suppliers_added (supplier_id, name, seq) VALUES (?, ?, ?)').run(p.supplier_id, p.name, e.seq);
      return;
    }
    case 'GoodsReceived': {
      const p = e.payload as GoodsReceivedPayload;
      const amounts = p.lines.map((l): [number, number | null] => [l.line_no, l.price_total_minor === undefined ? null : Number(l.price_total_minor)]);
      const bill_total_minor = p.bill_total_minor === undefined ? null : Number(p.bill_total_minor);
      const money = { amounts_json: JSON.stringify(amounts), bill_total_minor, amount_minor: deliveryAmount(amounts.map(([, a]) => a), bill_total_minor) };
      const old = p.replaces_event_id === undefined ? undefined : billBy('receipt_event_id', p.replaces_event_id);
      if (old !== undefined) {
        // P-10: a correction is one bill; first its amount on the page it stands on, then the other page
        const after = { ...old, ...money, receipt_event_id: e.event_id };
        amountChanged(old, after);
        if (typeof p.supplier_id === 'string' && p.supplier_id !== old.supplier_id) move(billBy('bill_id', old.bill_id)!, p.supplier_id, p.settle ?? old.settle, e.event_id);
        return;
      }
      if (p.supplier_id === undefined) return; // from before the list of suppliers (I-1)
      // P-14: a correction of a delivery from before the list keeps the place of the one it corrects
      const seq = p.replaces_event_id === undefined ? undefined : (tx.prepare('SELECT seq FROM events WHERE event_id = ?').pluck().get(p.replaces_event_id) as number | undefined);
      const bill: BillRow = {
        bill_id: e.event_id, supplier_id: p.supplier_id, kind: 'delivery', entry_id: e.event_id, receipt_event_id: e.event_id,
        date: p.business_date, seq: seq ?? e.seq, settle: p.settle ?? 'later', to_pay: p.settle === 'counter' ? 1 : 0,
        ...money, first_amount_minor: money.amount_minor, reduced_minor: 0, sent_back_minor: 0, petty_minor: 0, moved: 0, gone: 0,
      };
      change({ ...bill, gone: 1 }, bill, { kind: 'delivery', entry_id: bill.bill_id });
      return;
    }
    case 'ReceiptPriced': {
      const p = e.payload as ReceiptPricedPayload;
      const old = billBy('receipt_event_id', p.receipt_event_id);
      if (old === undefined) return;
      const amounts = new Map(JSON.parse(old.amounts_json!) as Array<[number, number | null]>);
      for (const l of p.lines) amounts.set(l.line_no, l.price_total_minor === null ? null : Number(l.price_total_minor));
      const bill_total_minor = p.bill_total_minor === undefined ? old.bill_total_minor : p.bill_total_minor === null ? null : Number(p.bill_total_minor);
      amountChanged(old, { ...old, amounts_json: JSON.stringify([...amounts]), bill_total_minor, amount_minor: deliveryAmount([...amounts.values()], bill_total_minor) });
      return;
    }
    case 'InventoryEntryReversed': {
      const p = e.payload as InventoryEntryReversedPayload;
      if (p.replaced === true || p.reversed_event_type !== 'GoodsReceived') return;
      const old = billBy('receipt_event_id', p.reversed_event_id);
      if (old !== undefined) change(old, { ...old, gone: 1, to_pay: 0 }, { kind: 'undone', entry_id: e.event_id, undoes_entry_id: old.bill_id, undoes_kind: 'delivery' });
      return;
    }
    case 'DeliverySupplierChanged': {
      const p = e.payload as DeliverySupplierChangedPayload;
      const b = billBy('bill_id', p.bill_id);
      if (b === undefined) return;
      // 15 O-34: "already paid" by mistake; the same page, so no move
      if (p.supplier_id === b.supplier_id) change(b, { ...b, settle: p.settle ?? b.settle }, { kind: 'amount_written', entry_id: p.entry_id });
      else move(b, p.supplier_id, p.settle ?? b.settle, p.entry_id);
      return;
    }
    case 'PettyCashJoined': {
      const p = e.payload as PettyCashJoinedPayload;
      tx.prepare('INSERT INTO petty_joins (join_id, entry_id, entry_date, spent_minor, rest_other, at, actor_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(p.join_id, p.entry_id, p.entry_date, p.spent_minor, p.rest_other_minor, e.recorded_at, e.actor_id);
      for (const part of p.parts) {
        tx.prepare('INSERT INTO petty_join_parts (join_id, bill_id, amount_minor) VALUES (?, ?, ?)').run(p.join_id, part.bill_id, part.amount_minor);
        joined(part.bill_id, part.amount_minor, p.entry_date, { kind: 'petty', entry_id: p.join_id });
      }
      return;
    }
    case 'PettyCashUnjoined': {
      const p = e.payload as PettyCashUnjoinedPayload;
      const entry_date = tx.prepare('SELECT entry_date FROM petty_joins WHERE join_id = ?').pluck().get(p.join_id) as string | undefined;
      if (entry_date === undefined) return;
      tx.prepare('UPDATE petty_joins SET undone = 1, undone_at = ?, undone_by = ?, undo_entry_id = ? WHERE join_id = ?').run(e.recorded_at, e.actor_id, p.entry_id, p.join_id);
      for (const part of tx.prepare('SELECT bill_id, amount_minor FROM petty_join_parts WHERE join_id = ? ORDER BY rowid').all(p.join_id) as Array<{ bill_id: string; amount_minor: number }>) {
        joined(part.bill_id, -part.amount_minor, entry_date, { kind: 'undone', entry_id: p.entry_id, undoes_entry_id: p.join_id, undoes_kind: 'petty' });
      }
      return;
    }
    case 'SupplierBillAdded': {
      const p = e.payload as SupplierBillAddedPayload;
      const bill = typedBill(p.entry_id, p.entry_id, 'bill', p.supplier_id, p.date, p.amount_minor, e.seq);
      change({ ...bill, gone: 1 }, bill, { kind: 'bill', entry_id: p.entry_id });
      return;
    }
    case 'SupplierOpeningEntered': {
      const p = e.payload as SupplierOpeningEnteredPayload;
      for (const b of p.bills) {
        const bill = typedBill(b.bill_id, p.entry_id, 'opening', p.supplier_id, b.date, b.amount_minor, e.seq);
        change({ ...bill, gone: 1 }, bill, { kind: 'opening', entry_id: p.entry_id });
      }
      if (p.advance_minor !== null) line({ kind: 'advance_before', supplier_id: p.supplier_id, debt_minor: -p.advance_minor, date: p.date, entry_id: p.entry_id });
      return;
    }
    case 'SupplierBillReduced': {
      const p = e.payload as SupplierBillReducedPayload;
      const b = billBy('bill_id', p.bill_id);
      if (b === undefined) return;
      const back = p.reason === 'sent_back' ? p.amount_minor : 0;
      change(b, { ...b, reduced_minor: b.reduced_minor + p.amount_minor, sent_back_minor: b.sent_back_minor + back }, { kind: 'reduced', entry_id: p.entry_id, date: p.date, reason: p.reason });
      return;
    }
    case 'SupplierBillMarked': {
      const p = e.payload as SupplierBillMarkedPayload;
      tx.prepare('UPDATE supplier_bills SET to_pay = ? WHERE bill_id = ?').run(p.to_pay ? 1 : 0, p.bill_id);
      return;
    }
    case 'SupplierBalanceAgreed': {
      const p = e.payload as SupplierBalanceAgreedPayload;
      line({ kind: 'agreed', supplier_id: p.supplier_id, debt_minor: 0, date: p.up_to, entry_id: p.entry_id, amount_minor: p.claimed_minor });
      return;
    }
    case 'SupplierPaid': {
      const p = e.payload as SupplierPaidPayload;
      line({ kind: 'paid', supplier_id: p.supplier_id, debt_minor: -p.amount_minor, date: p.date, entry_id: p.entry_id, actor_id: p.requester_staff_id, source: p.source, picks: p.bill_ids, shift_id: p.shift_id, approved: p.alert_id !== null, corrects_entry_id: p.corrects_entry_id });
      return;
    }
    case 'SupplierMoneyBack': {
      const p = e.payload as SupplierMoneyBackPayload;
      line({ kind: 'money_back', supplier_id: p.supplier_id, debt_minor: p.amount_minor, date: p.date, entry_id: p.entry_id, actor_id: p.requester_staff_id, source: p.source, shift_id: p.shift_id, approved: p.alert_id !== null });
      return;
    }
    case 'SupplierEntryUndone': {
      const p = e.payload as SupplierEntryUndonePayload;
      const undone = tx.prepare('SELECT kind, debt_minor, date, source, approved, bill_id, reason FROM supplier_lines WHERE entry_id = ? AND undoes_entry_id IS NULL ORDER BY seq, line_no').all(p.undone_entry_id) as Array<{ kind: SupplierLineKind; debt_minor: number; date: string; source: string | null; approved: number; bill_id: string | null; reason: string | null }>;
      for (const u of undone) {
        const of = { kind: 'undone' as const, entry_id: p.entry_id, undoes_entry_id: p.undone_entry_id, undoes_kind: u.kind, reason: u.reason };
        const b = u.bill_id === null ? undefined : billBy('bill_id', u.bill_id);
        if (u.kind === 'reduced' && b !== undefined) {
          const amount = reductionOf(tx, p.undone_entry_id);
          change(b, { ...b, reduced_minor: b.reduced_minor - amount, sent_back_minor: b.sent_back_minor - (u.reason === 'sent_back' ? amount : 0) }, { ...of, date: u.date });
        } else if (b !== undefined) change(b, { ...b, gone: 1, to_pay: 0 }, of);
        else line({ ...of, supplier_id: p.supplier_id, debt_minor: 0 - u.debt_minor, date: u.date, source: u.source, shift_id: p.shift_id, approved: u.approved === 1 });
      }
      return;
    }
    default:
      return;
  }
}

/** What a reduction took off; its line's debt, since a bill to follow or gone takes none (P-16). */
function reductionOf(tx: Database.Database, entry_id: string): number {
  return -(tx.prepare(`SELECT debt_minor FROM supplier_lines WHERE entry_id = ? AND kind = 'reduced'`).pluck().get(entry_id) as number);
}

function typedBill(bill_id: string, entry_id: string, kind: 'bill' | 'opening', supplier_id: string, date: string, amount_minor: number, seq: number): BillRow {
  return { bill_id, supplier_id, kind, entry_id, receipt_event_id: null, date, seq, settle: 'later', to_pay: 0, amounts_json: null, bill_total_minor: null, amount_minor, first_amount_minor: amount_minor, reduced_minor: 0, sent_back_minor: 0, petty_minor: 0, moved: 0, gone: 0 };
}

export function suppliersProjection(): Projection {
  return {
    name: SUPPLIERS_PROJECTION,
    eventTypes: [...SUPPLIERS_EVENT_TYPES],
    apply(tx, e) {
      applySuppliers(tx, e);
    },
    reset(tx) {
      for (const t of SUPPLIERS_TABLES) tx.prepare(`DELETE FROM ${t}`).run();
    },
  };
}

export function registerSuppliersProjection(projections: ProjectionRegistry): void {
  projections.register(suppliersProjection());
}
