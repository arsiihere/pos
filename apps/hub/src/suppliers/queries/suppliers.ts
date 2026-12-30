// 14 v0.3 §6: the hub's four supplier queries. Each has a fixed number of statements, whatever the number of suppliers
// or lines; every figure is worked out from the lines at the read (P-8, P-11), none is stored.
import { agreedOf, balanceOf, DomainError, isLate, settleBills, statementRows, type Permission, type SettledBill } from '@pos/domain';
import {
  type GoodsRefused,
  SupplierStatementQuery,
  type LastRefused,
  type SupplierBillWire,
  type SupplierLineWire,
  type SupplierOwed,
  type SuppliersOwedResponse,
  type SuppliersResponse,
  type SupplierStatementResponse,
  type SuppliersToPayResponse,
} from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hubBilling } from '../../billing/defaults.js';
import { itemNamer } from '../../inventory/item-names.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { counterLimit } from '../commands/counter.js';
import { supplierList } from '../list.js';
import { invalid, supplierToday, type BillNow } from '../page.js';
import { WORDS } from '../petty.js';
import { bySupplier, linesOf, LINE_REASON, type HubSupplierLine } from '../reads.js';
import { isUndoable, undoFor } from '../undo-rules.js';
import { pettyJoins } from './petty-joins.js';

const MAX_ROWS = 500;
/** an old bill and the advance before it are one entry: only money pays a bill */
const PAYS: ReadonlySet<string> = new Set(['paid', 'advance_before']);

function requireOneOf(ctx: QueryCtx, permissions: readonly Permission[], asking = false): string {
  const staff_id = ctx.session?.staff_id ?? null;
  const grants = permissions.map((p) => (staff_id === null ? 'not_granted' : ctx.directory.resolve(staff_id, p).grant));
  if (staff_id === null || !grants.some((g) => g === 'allowed' || (asking && g === 'requires_approval'))) {
    throw new DomainError('PERMISSION_DENIED', { permission: permissions[0], grant: grants[0] });
  }
  return staff_id;
}

type ReadCtx = Pick<QueryCtx, 'db' | 'directory' | 'state' | 'branchConfig' | 'now'>;

const nameOf = (ctx: ReadCtx, id: string | null): string | null => (id === null ? null : (ctx.directory.get(id)?.display_name ?? null));

type Waiting = NonNullable<SupplierOwed['waiting']>;
/** P-25: the open counter requests by supplier. 1 statement. */
function waitingBySupplier(ctx: ReadCtx): Map<string, Waiting> {
  const rows = ctx.db
    .prepare(
      `SELECT alert_id, requester_staff_id, json_extract(values_json, '$.supplier_id') AS supplier_id, json_extract(values_json, '$.amount_minor') AS amount_minor, json_extract(values_json, '$.kind') AS direction
         FROM alerts WHERE kind = 'petty_cash' AND state = 'open' AND json_extract(values_json, '$.supplier_id') IS NOT NULL`,
    )
    .all() as Array<Omit<Waiting, 'requester_name' | 'requester_staff_id'> & { requester_staff_id: string; supplier_id: string }>;
  return new Map(rows.map(({ requester_staff_id, supplier_id, ...w }) => [supplier_id, { ...w, requester_staff_id, requester_name: nameOf(ctx, requester_staff_id) }]));
}

const openDayId = (db: Database.Database): string | null => (db.prepare('SELECT business_day_id FROM supplier_day').pluck().get() as string | null | undefined) ?? null;

/** P-23, as the command's own sum (counter.ts USED_TODAY). In memory. */
export const usedToday = (lines: readonly HubSupplierLine[], business_day_id: string | null): number =>
  business_day_id === null
    ? 0
    : lines.reduce((sum, l) => (l.business_day_id === business_day_id && l.shift_id !== null && !l.approved && (l.kind === 'paid' || l.undoes_kind === 'paid') ? sum - l.debt_minor : sum), 0);

const isOpen = (b: SettledBill): boolean => b.open_minor > 0;

/** P-43, P-44: names only. 1 statement. */
export function suppliers(ctx: QueryCtx): SuppliersResponse {
  requireOneOf(ctx, ['manage-suppliers', 'receive-stock', 'order-stock']); // ⚠️ 15 v0.3 S-4: names only, never what is owed
  return { suppliers: supplierList(ctx.db, ctx.branchConfig) };
}

// P-18: whose it is, the goods and the one who wrote it tell; 08's typed name, when there was one
const LOOSE = `SELECT b.receipt_event_id, b.date, b.amount_minor, e.actor_id, e.recorded_at, json_extract(e.payload, '$.supplier_name_freetext') AS typed,
    (SELECT json_group_array(json_extract(l.value, '$.stock_item_id')) FROM json_each(e.payload, '$.lines') l) AS items_json
  FROM supplier_bills b JOIN events e ON e.event_id = b.receipt_event_id WHERE b.supplier_id IS NULL AND b.gone = 0 ORDER BY b.date DESC, b.seq DESC LIMIT 200`;

/** 4 statements. */
export function suppliersOwed(ctx: QueryCtx): SuppliersOwedResponse {
  requireOneOf(ctx, ['manage-suppliers']);
  const today = supplierToday(ctx.state.business_day, ctx.now);
  const list = supplierList(ctx.db, ctx.branchConfig); // 1
  const lines = bySupplier(linesOf(ctx.db)); // 2
  const waiting = waitingBySupplier(ctx); // 3
  const itemName = itemNamer(ctx.branchConfig, ctx.db);
  const loose = ctx.db.prepare(LOOSE).all() as Array<{ receipt_event_id: string; date: string; amount_minor: number | null; actor_id: string | null; recorded_at: number; typed: string | null; items_json: string }>; // 4
  const no_supplier = loose.map(({ actor_id, items_json, ...r }) => ({ ...r, by_name: nameOf(ctx, actor_id), goods: [...new Set((JSON.parse(items_json) as string[]).map((id) => itemName(id)))] }));
  const all = list.map((s): SupplierOwed => {
    const own = lines.get(s.supplier_id) ?? [];
    const { bills } = settleBills(own);
    const open = bills.filter(isOpen);
    const late = open.filter((b) => isLate(b.date, s.late_after_days, today));
    return {
      ...s,
      balance_minor: balanceOf(own),
      open_bills: open.length,
      late_bills: late.length,
      late_minor: late.reduce((sum, b) => sum + b.open_minor, 0),
      to_follow: bills.filter((b) => b.state === 'to_follow').length,
      oldest_open: open.map((b) => b.date).sort()[0] ?? null,
      waiting: waiting.get(s.supplier_id) ?? null,
    };
  });
  // P-4: an inactive one's page stays; with nothing open it comes last
  const rank = (s: SupplierOwed): string => s.oldest_open ?? (s.active || s.balance_minor !== 0 || s.to_follow > 0 || s.waiting !== null ? '9' : '99');
  all.sort((a, b) => rank(a).localeCompare(rank(b))); // stable: then by name
  return {
    today,
    total_owed_minor: all.reduce((sum, s) => sum + Math.max(s.balance_minor, 0), 0),
    total_advance_minor: all.reduce((sum, s) => sum + Math.max(-s.balance_minor, 0), 0),
    to_follow: all.reduce((sum, s) => sum + s.to_follow, 0),
    suppliers: all,
    no_supplier,
  };
}

/** P-21, P-22: the marked bills with something open, and what waits or came back; never what is owed in all (P-44). 6 statements. */
export function suppliersToPay(ctx: QueryCtx): SuppliersToPayResponse {
  requireOneOf(ctx, ['record-petty-cash'], true);
  type Kind = SuppliersToPayResponse['suppliers'][number]['bills'][number]['kind'];
  const marked = new Map(ctx.db.prepare('SELECT bill_id, kind FROM supplier_bills WHERE to_pay = 1 AND gone = 0 AND supplier_id IS NOT NULL').raw().all() as Array<[string, Kind]>); // 1
  const waiting = waitingBySupplier(ctx); // 2
  const day = openDayId(ctx.db); // 3
  const names = new Map(supplierList(ctx.db, ctx.branchConfig).map((s) => [s.supplier_id, s.name])); // 4
  const lines = bySupplier(linesOf(ctx.db)); // 5
  const refused = refusedOf(ctx, null, (id) => lines.get(id) ?? []); // 6
  const out: SuppliersToPayResponse['suppliers'] = [];
  for (const [supplier_id, own] of lines) {
    const settled = settleBills(own);
    const at = (is: (l: HubSupplierLine) => boolean) => own.findIndex(is);
    const bills = settled.bills.flatMap((b) => {
      const kind = b.bill_id === null ? undefined : marked.get(b.bill_id);
      if (b.bill_id === null || b.amount_minor === null || kind === undefined || !isOpen(b)) return [];
      const made = at((l) => l.bill_id === b.bill_id);
      const before = settled.paid.filter((p) => p.bill_id === b.bill_id && at((l) => l.entry_id === p.entry_id) < made);
      return [{ bill_id: b.bill_id, kind, date: b.date, amount_minor: b.amount_minor, open_minor: b.open_minor, advance_minor: before.reduce((sum, p) => sum + p.amount_minor, 0) }];
    });
    const waits = waiting.get(supplier_id) ?? null;
    if (bills.length === 0 && waits === null) continue;
    out.push({ supplier_id, name: names.get(supplier_id) ?? supplier_id, seen_seq: own.at(-1)!.seq, bills, waiting: waits, last_refused: refused.get(supplier_id) ?? null, used_minor: usedToday(own, day) });
  }
  return { today: supplierToday(ctx.state.business_day, ctx.now), limit_minor: counterLimit(), suppliers: out.sort((a, b) => a.name.localeCompare(b.name)) };
}

// `moves_json`: where it went, by the event that moved it. A bill that left this page is read too, for the lines it left here
const BILLS = `SELECT b.*, (SELECT json_group_array(json_array(m.seq, m.supplier_id)) FROM supplier_lines m WHERE m.bill_id = b.bill_id AND m.kind = 'moved_in') AS moves_json, COALESCE(CASE WHEN r.already_counted = 1
      THEN EXISTS (SELECT 1 FROM daily_sheets s WHERE s.business_day_id = r.business_day_id AND s.seq > r.seq)
      ELSE EXISTS (SELECT 1 FROM daily_sheets s WHERE s.day_seq >= r.day_seq) END, 0) AS day_has_sheet
  FROM supplier_bills b LEFT JOIN inventory_receipts r ON r.event_id = b.receipt_event_id WHERE b.supplier_id = @id OR b.bill_id IN (SELECT bill_id FROM supplier_lines WHERE supplier_id = @id)`;

// P-24: the requests that were not approved, the last one first, with what the system closed them for
const REFUSED = `SELECT json_extract(a.values_json, '$.supplier_id') AS supplier_id, a.close_reason, a.closed_by_staff_id, a.closed_at, json_extract(a.values_json, '$.amount_minor') AS amount_minor,
    (SELECT json_extract(e.payload, '$.note') FROM events e WHERE e.stream_type = a.subject_stream_type AND e.stream_id = a.subject_stream_id
        AND e.event_type = 'AlertClosed' AND json_extract(e.payload, '$.alert_id') = a.alert_id) AS note
  FROM alerts a
 WHERE a.kind = 'petty_cash' AND a.state = 'closed' AND json_extract(a.values_json, '$.supplier_id') = COALESCE(?, json_extract(a.values_json, '$.supplier_id'))
   AND NOT EXISTS (SELECT 1 FROM supplier_lines l WHERE l.entry_id = json_extract(a.values_json, '$.entry_id'))
 ORDER BY a.closed_at DESC`;
interface RefusedRow {
  supplier_id: string;
  close_reason: string;
  closed_by_staff_id: string | null;
  closed_at: number;
  amount_minor: number;
  note: string | null;
}
/** By supplier: the last one, unless it was paid since. 1 statement. */
function refusedOf(ctx: ReadCtx, supplier_id: string | null, linesBy: (supplier_id: string) => readonly HubSupplierLine[]): Map<string, NonNullable<LastRefused>> {
  const out = new Map<string, NonNullable<LastRefused>>();
  const seen = new Set<string>();
  for (const r of ctx.db.prepare(REFUSED).all(supplier_id) as RefusedRow[]) {
    if (seen.has(r.supplier_id)) continue;
    seen.add(r.supplier_id);
    if (linesBy(r.supplier_id).some((l) => l.kind === 'paid' && l.recorded_at > r.closed_at)) continue;
    const why = r.close_reason === 'answered' ? 'declined' : r.close_reason === 'withdrawn' ? 'withdrawn' : r.note === 'shift_closed' ? 'shift_closed' : 'changed';
    out.set(r.supplier_id, { why, by_name: nameOf(ctx, r.closed_by_staff_id), amount_minor: r.amount_minor, at: r.closed_at });
  }
  return out;
}

// by entry, and by line for a reason that is not under the line's own entry (one bill can come to a page twice)
const TEXTS = `SELECT * FROM (SELECT l.seq || ':' || l.line_no AS subject_id, 'note' AS field, ${LINE_REASON} AS text FROM supplier_lines l WHERE l.supplier_id = @id) WHERE text IS NOT NULL
  UNION ALL SELECT subject_id, field, text FROM supplier_texts WHERE subject_id IN (SELECT value FROM json_each(@ids))`;
const WITH_DELIVERY: ReadonlySet<string> = new Set(['delivery', 'moved_in', 'amount_written', 'amount_changed', 'reduced', 'moved_out', 'undone', 'petty']);
// what each join put on a bill, and the petty cash behind it
const JOINED = `SELECT p.join_id, p.bill_id, p.amount_minor, j.entry_date, e.category_id, e.advance_staff_id, ${WORDS} AS words
  FROM petty_join_parts p JOIN petty_joins j ON j.join_id = p.join_id JOIN petty_cash e ON e.entry_id = j.entry_id WHERE p.join_id IN (SELECT value FROM json_each(?))`;
interface JoinedRow {
  join_id: string;
  bill_id: string;
  amount_minor: number;
  entry_date: string;
  category_id: string | null;
  advance_staff_id: string | null;
  words: string | null;
}

/** P-39, P-41. 12 statements. The caller has checked the right; `me` is whose undo the rows offer. */
export function supplierStatement(ctx: ReadCtx, me: string, q: SupplierStatementQuery): SupplierStatementResponse {
  const { db } = ctx;
  const all = supplierList(db, ctx.branchConfig); // 1
  const supplier = all.find((s) => s.supplier_id === q.supplier_id);
  if (supplier === undefined) throw new DomainError('SUPPLIER_NOT_FOUND', { supplier_id: q.supplier_id });
  const today = supplierToday(ctx.state.business_day, ctx.now);
  const lines = linesOf(db, q.supplier_id); // 2
  const { before_minor, after_minor, rows } = statementRows(lines, q.from, q.to);
  if (rows.length > MAX_ROWS) throw invalid('from', `more than ${MAX_ROWS} lines: a shorter period`);

  const settled = settleBills(lines);
  const agreed = agreedOf(lines);
  const added = [...(agreed?.added ?? [])];
  const bills = new Map((db.prepare(BILLS).all({ id: q.supplier_id }) as Array<BillNow & { gone: number; day_has_sheet: number; moves_json: string }>).map((b) => [b.bill_id, b])); // 3
  const ids = (list: Iterable<string | null>): string => JSON.stringify([...new Set(list)].filter((x) => x !== null));
  const texts = new Map<string, string>(); // 4
  for (const t of db.prepare(TEXTS).all({ ids: ids(lines.map((l) => l.entry_id)), id: q.supplier_id }) as Array<{ subject_id: string; field: string; text: string }>) {
    texts.set(`${t.subject_id}:${t.field}`, t.text);
  }
  const text = (id: string, field: string): string | null => texts.get(`${id}:${field}`) ?? null;
  const days = new Map((db.prepare(`SELECT event_id, seq, json_extract(payload, '$.business_date') AS date FROM events WHERE event_id IN (SELECT value FROM json_each(?))`).all(ids(lines.map((l) => l.business_day_id))) as Array<{ event_id: string; seq: number; date: string }>).map((d) => [d.event_id, d])); // 5
  const shifts = new Map((db.prepare('SELECT shift_id, state, staff_id FROM shifts WHERE shift_id IN (SELECT value FROM json_each(?))').all(ids(rows.map((r) => r.line.shift_id))) as Array<{ shift_id: string; state: string; staff_id: string }>).map((s) => [s.shift_id, s])); // 6
  /** P-41: the delivery a line is about; a typed bill has none */
  const receiptOf = (l: HubSupplierLine): string | null => (l.bill_id === null || !WITH_DELIVERY.has(l.kind) ? null : (bills.get(l.bill_id)?.receipt_event_id ?? null));
  const goods = new Map<string, SupplierLineWire['items']>(); // 7
  const names = itemNamer(ctx.branchConfig, ctx.db);
  for (const g of db
    .prepare(
      `SELECT e.event_id, json_extract(l.value, '$.stock_item_id') AS stock_item_id, json_extract(l.value, '$.unit_name') AS unit_name, json_extract(l.value, '$.qty_num') AS qty_num, json_extract(l.value, '$.qty_den') AS qty_den
         FROM json_each(?) j JOIN events e ON e.event_id = j.value JOIN json_each(e.payload, '$.lines') l ORDER BY e.event_id, l.key`,
    )
    .all(ids(rows.map((r) => receiptOf(r.line)))) as Array<{ event_id: string; stock_item_id: string; unit_name: string; qty_num: number; qty_den: number }>) {
    const { event_id, stock_item_id, ...qty } = g;
    goods.set(event_id, [...(goods.get(event_id) ?? []), { name: names(stock_item_id), ...qty }]);
  }

  // 11: ⚠️ 15 v0.3 O-28
  const refused = new Map(
    (db.prepare(`SELECT event_id, json_extract(payload, '$.refused') FROM events WHERE event_id IN (SELECT value FROM json_each(?)) AND json_extract(payload, '$.refused') IS NOT NULL`).raw().all(ids([...bills.values()].map((b) => b.receipt_event_id))) as Array<[string, string]>).map(
      ([event_id, json]) => [event_id, (JSON.parse(json) as GoodsRefused[]).map((r) => ({ name: names(r.stock_item_id), stock_unit: r.stock_unit, qty: r.qty_stock_units, charged: r.charged }))] as const,
    ),
  );
  // 12: ⚠️ 15 v0.3 O-31: the join a line is about. One to an "already paid" bill weighs nothing, so its line's own figure is 0
  const joinOf = (l: HubSupplierLine): string | null => (l.kind === 'petty' ? l.entry_id : l.kind === 'undone' && l.undoes_kind === 'petty' ? l.undoes_entry_id : null);
  const joins = new Map((db.prepare(JOINED).all(ids(rows.map((r) => joinOf(r.line)))) as JoinedRow[]).map((j) => [`${j.join_id}:${j.bill_id}`, j]));
  const categories = new Map((ctx.branchConfig === null ? [] : hubBilling(ctx.branchConfig).settings.petty_categories).map((c) => [c.category_id, c.name]));
  const undone = new Set(lines.flatMap((l) => (l.undoes_entry_id === null ? [] : [l.undoes_entry_id])));
  const billDates = new Map(settled.bills.map((b) => [b.bill_id, b.date]));
  const movedAfter = (l: HubSupplierLine): boolean => lines.some((m) => m.kind === 'moved_out' && m.bill_id === l.bill_id && m.seq > l.seq);
  const movedTo = (l: HubSupplierLine): string | null => {
    if (l.kind !== 'moved_out') return null;
    const to = (JSON.parse(bills.get(l.bill_id!)?.moves_json ?? '[]') as Array<[number, string]>).find(([seq]) => seq === l.seq)?.[1];
    return all.find((s) => s.supplier_id === to)?.name ?? null;
  };
  /** P-7: the day it was written on. One written between two days counts for the next (P-46), but was written before that opened (08e P7B-05). */
  const writtenOn = (l: HubSupplierLine): string => {
    const d = l.business_day_id === null ? undefined : days.get(l.business_day_id);
    return d !== undefined && d.seq < l.seq ? d.date : supplierToday(null, l.recorded_at);
  };

  const wire = ({ line: l, debt_minor, balance_minor, amount_minor, written }: (typeof rows)[number]): SupplierLineWire => {
    const shift = l.shift_id === null ? undefined : shifts.get(l.shift_id);
    const bill = l.bill_id === null ? undefined : bills.get(l.bill_id);
    const over = undone.has(l.entry_id) || !isUndoable(l.kind) || (l.kind === 'reduced' && (bill === undefined || bill.gone === 1 || movedAfter(l)));
    const can_undo = over ? null : undoFor(ctx.directory, me, { source: l.source, approved: l.approved, shift_id: l.shift_id, shift_state: shift?.state ?? null, shift_staff_id: shift?.staff_id ?? null });
    const on = writtenOn(l);
    const join = joins.get(`${joinOf(l)}:${l.bill_id}`);
    const receipt_event_id = receiptOf(l);
    return {
      line_id: l.line_id,
      entry_id: l.entry_id,
      kind: l.kind,
      date: l.date,
      debt_minor,
      balance_minor,
      amount_minor,
      bill_id: l.bill_id,
      bill_date: l.bill_date,
      settle: l.settle,
      source: l.source,
      reason: l.reason,
      what: text(l.entry_id, 'what') ?? (l.bill_id === null ? null : text(l.bill_id, 'what')),
      note: text(l.entry_id, 'note') ?? text(l.line_id, 'note'),
      reference: text(l.entry_id, 'reference'),
      by_name: nameOf(ctx, l.actor_id),
      recorded_at: l.recorded_at,
      written_on: on === l.date ? null : on,
      amount_written: written === null ? null : { by_name: nameOf(ctx, written.actor_id), written_on: writtenOn(written) },
      approved: l.approved,
      undoes: l.undoes_entry_id === null ? null : { kind: l.undoes_kind!, entry_id: l.undoes_entry_id },
      undone: undone.has(l.entry_id),
      moved_to: movedTo(l),
      joined_minor: join === undefined || l.settle !== 'petty_cash' ? null : join.amount_minor,
      petty:
        join === undefined
          ? null
          : { category_name: categories.get(join.category_id ?? '') ?? null, person_name: nameOf(ctx, join.advance_staff_id), date: join.entry_date, words: join.words, bill_minor: bill === undefined || bill.amount_minor === null ? null : bill.amount_minor - bill.reduced_minor },
      paid: !PAYS.has(l.kind) ? [] : settled.paid.filter((p) => p.entry_id === l.entry_id).map((p) => ({ bill_id: p.bill_id, date: billDates.get(p.bill_id)!, amount_minor: p.amount_minor })),
      items: receipt_event_id === null ? [] : (goods.get(receipt_event_id) ?? []),
      receipt_event_id,
      can_undo,
      added_after: agreed !== null && (agreed.added.has(l) || (written !== null && agreed.added.has(written))),
      can_correct: can_undo === 'page' && l.kind === 'paid' && l.source === 'counter',
    };
  };

  const inPeriod = new Set(rows.map((r) => r.line.bill_id));
  const opening_entered = lines.some((l) => (l.kind === 'opening' || l.kind === 'advance_before') && !undone.has(l.entry_id));
  // P-14: until the old balance is entered, the page says every bill that is on it already
  const every = !opening_entered && settled.bills.length <= MAX_ROWS;
  const billWire = (b: SettledBill): SupplierBillWire[] => {
    if (b.state === 'gone' || !(every || isOpen(b) || b.state === 'to_follow' || inPeriod.has(b.bill_id))) return [];
    const row = b.bill_id === null ? undefined : bills.get(b.bill_id);
    return [
      {
        bill_id: b.bill_id,
        kind: row?.kind ?? 'money_back',
        date: b.date,
        amount_minor: row?.settle === 'petty_cash' ? row.amount_minor : b.amount_minor,
        open_minor: b.open_minor,
        state: b.state as SupplierBillWire['state'],
        late: isOpen(b) && isLate(b.date, supplier.late_after_days, today),
        settle: row?.settle ?? 'later',
        to_pay: row?.to_pay === 1 && isOpen(b),
        what: b.bill_id === null ? null : text(b.bill_id, 'what'),
        receipt_event_id: row?.receipt_event_id ?? null,
        first_amount_minor: row?.first_amount_minor ?? null,
        reduced_minor: row?.reduced_minor ?? 0,
        sent_back_minor: row?.sent_back_minor ?? 0,
        petty_minor: row?.petty_minor ?? 0,
        petty_over_minor: row === undefined || row.petty_minor === 0 || row.amount_minor === null ? 0 : Math.max(row.petty_minor + row.reduced_minor - row.amount_minor, 0),
        day_has_sheet: row?.day_has_sheet === 1,
        refused: refused.get(row?.receipt_event_id ?? '') ?? [],
      },
    ];
  };

  return {
    supplier,
    today,
    from: q.from,
    to: q.to,
    before_minor,
    after_minor,
    balance_minor: balanceOf(lines),
    seen_seq: lines.at(-1)?.seq ?? 0,
    opening_entered,
    agreed: agreed === null ? null : { up_to: agreed.line.date, added: added.length, added_minor: balanceOf(added), added_from: added.map((l) => l.date).sort()[0] ?? null },
    rows: rows.map(wire),
    bills: settled.bills.flatMap(billWire),
    waiting: waitingBySupplier(ctx).get(q.supplier_id) ?? null, // 9
    last_refused: refusedOf(ctx, q.supplier_id, () => lines).get(q.supplier_id) ?? null, // 8
    used_minor: usedToday(lines, openDayId(db)), // 10
    limit_minor: counterLimit(),
  };
}

const Empty = z.object({}).strict();

export function registerSupplierQueries(app: FastifyInstance): void {
  const queries = queryRegistry(app);
  const device = { sessionKind: 'device', session: 'required' } as const;
  queries.register(defineQuery({ resource: 'suppliers', ...device, querySchema: Empty, handle: (ctx) => ({ data: suppliers(ctx) }) }));
  queries.register(defineQuery({ resource: 'suppliers-owed', ...device, querySchema: Empty, handle: (ctx) => ({ data: suppliersOwed(ctx) }) }));
  queries.register(defineQuery({ resource: 'suppliers-to-pay', ...device, querySchema: Empty, handle: (ctx) => ({ data: suppliersToPay(ctx) }) }));
  queries.register(defineQuery({ resource: 'supplier-statement', ...device, querySchema: SupplierStatementQuery, handle: (ctx, q) => ({ data: supplierStatement(ctx, requireOneOf(ctx, ['manage-suppliers']), q) }) }));
  queries.register(
    defineQuery({
      resource: 'petty-joins', // ⚠️ 15 v0.3 O-35
      ...device,
      querySchema: Empty,
      handle(ctx) {
        requireOneOf(ctx, ['manage-suppliers']);
        return { data: pettyJoins(ctx) };
      },
    }),
  );
}
