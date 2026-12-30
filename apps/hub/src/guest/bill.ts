import type { BillSummary } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import type { StaffDirectory } from '../auth/staff-directory.js';
import type { BillRef } from '../billing/commands/ensure-bill.js';
import { hubBilling } from '../billing/defaults.js';
import { billView, unreturned, type BillView } from '../billing/queries/bill.js';
import { byName, type GuestByName } from './by-name.js';
import { billIdsOfParty, type VisitRow } from './visits.js';

// 02q §3.7 M-4: the bill on the guest's phone. The figures are 05's own (`billView`, the summary the desk shows); this file
// only says which bills are the party's (V-8b) and which of their fields may leave the hub (R13-2).

export interface GuestBill {
  state: 'open' | 'paid';
  lines: Array<{
    name: string;
    options: string[];
    units: number;
    /** a weighed dish: its unit and weight; `quantity` null = not weighed yet */
    sale_unit: string;
    quantity: number | null;
    /** null = priced after weighing */
    amount_minor: number | null;
    returned_units: number;
    /** made again for one that went back: it costs nothing (QA P6-14) */
    again?: true;
  }>;
  /** paid: as it was paid. open: one per payment mode of the branch, as if the rest were paid by it */
  sums: Array<{ mode_id: string | null; name: string | null } & GuestSum>;
  /** after Paid, the numbers of its invoices */
  invoices: string[];
  /** their fiscal numbers, where the authority has given one */
  fiscal: string[];
  /** §3.8 */
  by_name: GuestByName | null;
}
interface GuestSum {
  rows: Array<{ kind: 'items' | 'discount' | 'service' | 'tax' | 'rounding'; minor: number; rate_bp: number | null; /** a tax row: the payment modes it belongs to, by name */ modes: string[]; /** a tax row: it is in the prices already and adds nothing */ included: boolean }>;
  total_minor: number;
  paid_minor: number;
  left_minor: number;
  /** given back for dishes that were returned after Paid */
  returned_minor: number;
}

type Row = GuestSum['rows'][number];
/**
 * 05's rows as they are; with the tax inside the prices they add the tax and take it away again as "rounding". A guest
 * reads what adds up: dishes, the service charge with its tax, the real rounding; then the tax that is in them.
 */
function rowsOf(s: BillSummary, included: { rounding_minor: number; unit: number } | null): Row[] {
  const rows = s.rows.map((r): Row => ({ kind: r.kind, minor: r.minor, rate_bp: r.kind === 'tax' ? r.rate_bp : null, modes: r.kind === 'tax' ? r.method_names : [], included: r.kind === 'tax' && included !== null }));
  if (included === null) return rows;
  const adds = rows.filter((r) => r.kind === 'items' || r.kind === 'discount' || r.kind === 'service');
  let rest = s.total_minor - adds.reduce((n, r) => n + r.minor, 0);
  const service = adds.find((r) => r.kind === 'service');
  if (service !== undefined) {
    const rounding = Math.round(included.rounding_minor / included.unit) * included.unit;
    service.minor += rest - rounding;
    rest = rounding;
  }
  if (rest !== 0) adds.push({ kind: 'rounding', minor: rest, rate_bp: null, modes: [], included: false });
  return [...adds, ...rows.filter((r) => r.kind === 'tax')];
}

const sumOf = (s: BillSummary, v: BillView, cls: 'cash' | 'digital'): GuestSum => ({
  rows: rowsOf(s, v.prices_include_tax ? { rounding_minor: v.splits.reduce((n, x) => n + x.totals[x.state === 'closed' ? 'as_paid' : cls].rounding_minor, 0), unit: 10 ** v.currency.exponent } : null),
  total_minor: s.total_minor,
  paid_minor: s.paid_minor,
  left_minor: s.left_minor,
  returned_minor: -s.credits.reduce((n, c) => n + c.minor, 0),
});

/** The allow-list: a new field of 05's view is not in it until somebody writes it here (T-12). */
export function guestBillOf(v: BillView, modes: ReadonlyArray<{ mode_id: string; name: string; payment_class: 'cash' | 'digital' }>, by_name: GuestByName | null, again: ReadonlySet<string> = new Set()): GuestBill {
  const lines = new Map<string, GuestBill['lines'][number]>();
  // opened again after a return: the new invoice leaves the returned units out, so their amount must not stand here
  const invoices = new Set(v.splits.map((s) => s.invoice?.invoice_id));
  const before = new Map<string, number>();
  for (const r of v.returns) if (!invoices.has(r.invoice_id)) for (const l of r.lines) before.set(l.order_item_id, (before.get(l.order_item_id) ?? 0) + l.units);
  for (const l of v.lines) {
    const base_minor = unreturned(l.units, l.base_minor, before.get(l.order_item_id) ?? 0).base_minor;
    // a deal shows as the deal, its parts under it (below): they cost nothing of their own
    if (l.units === 0 || (l.parent_order_item_id !== null && l.base_minor === 0)) continue;
    const waits = l.tags.includes('weight_needed');
    // the parts of a split line are one line again
    const line = lines.get(l.part_of ?? l.order_item_id);
    if (line !== undefined && l.sale_unit === 'piece') {
      line.units += l.units;
      line.amount_minor = (line.amount_minor ?? 0) + base_minor;
      line.returned_units += l.returned_units;
      continue;
    }
    lines.set(l.part_of === null || line === undefined ? (l.part_of ?? l.order_item_id) : l.order_item_id, {
      name: l.name,
      options: l.options.map((o) => o.name),
      units: l.units,
      sale_unit: l.sale_unit,
      quantity: waits ? null : l.quantity,
      amount_minor: waits ? null : base_minor,
      returned_units: l.returned_units,
      ...(again.has(l.order_item_id) ? { again: true as const } : {}),
    });
  }
  // QA P8-8: what is in a deal stands where a dish's options stand, and so does a free option that is a dish itself
  const keyOf = new Map(v.lines.map((l) => [l.order_item_id, l.part_of ?? l.order_item_id]));
  const parts = new Map<string, { deal: string; units: number; said: string }>();
  for (const l of v.lines) {
    if (l.units === 0 || l.parent_order_item_id === null || l.base_minor !== 0) continue;
    const key = keyOf.get(l.order_item_id)!;
    const part = parts.get(key);
    if (part !== undefined) part.units += l.units;
    else parts.set(key, { deal: keyOf.get(l.parent_order_item_id) ?? l.parent_order_item_id, units: l.units, said: `${l.name}${l.options.length === 0 ? '' : ` (${l.options.map((o) => o.name).join(', ')})`}` });
  }
  for (const p of parts.values()) lines.get(p.deal)?.options.push(`${p.units} ${p.said}`);
  const paid = v.state === 'closed';
  return {
    state: paid ? 'paid' : 'open',
    lines: [...lines.values()],
    sums: paid ? [{ mode_id: null, name: null, ...sumOf(v.summary, v, 'cash') }] : modes.flatMap((m) => (v.summary_by_mode[m.mode_id] === undefined ? [] : [{ mode_id: m.mode_id, name: m.name, ...sumOf(v.summary_by_mode[m.mode_id]!, v, m.payment_class) }])),
    invoices: !paid ? [] : v.splits.flatMap((s) => (s.invoice === null ? [] : [s.invoice.invoice_ref])),
    fiscal: !paid ? [] : v.splits.flatMap((s) => (s.invoice?.fiscal_number == null ? [] : [s.invoice.fiscal_number])),
    by_name,
  };
}

/** §3.12: when each paid bill's (last) invoice was issued; null = not paid */
export function paidTimes(db: Database.Database, bills: ReadonlyArray<Pick<GuestBill, 'state' | 'invoices'>>): Array<number | null> {
  const refs = bills.flatMap((b) => (b.state === 'paid' ? b.invoices : []));
  const rows = refs.length === 0 ? [] : (db.prepare('SELECT invoice_ref, issued_at FROM invoices WHERE invoice_ref IN (SELECT value FROM json_each(?))').all(JSON.stringify(refs)) as Array<{ invoice_ref: string; issued_at: number }>);
  const at = new Map(rows.map((r) => [r.invoice_ref, r.issued_at]));
  return bills.map((b) => {
    const times = b.state === 'paid' ? b.invoices.flatMap((n) => at.get(n) ?? []) : [];
    return times.length === 0 ? null : Math.max(...times);
  });
}

/** V-8b, oldest first: the party's bills, and what it has ordered while no bill is opened yet. */
export function guestBills(c: { db: Database.Database; config: BranchConfig; directory: StaffDirectory; openDay: string | null; now: number }, visit: VisitRow, o: { /** the seating whose orders have no bill yet and are this party's */ projected: string | null; nameOf: (member_id: string) => string }): GuestBill[] {
  if (visit.seating_id === null || visit.party_no === null) return [];
  const refs: BillRef[] = billIdsOfParty(c.db, visit.seating_id, visit.party_no).map((bill_id) => ({ bill_id }));
  if (o.projected !== null) refs.push({ seating_id: o.projected });
  const modes = hubBilling(c.config).settings.payment_modes.filter((m) => m.is_active);
  const again = new Set(c.db.prepare('SELECT order_item_id FROM order_lines WHERE return_of IS NOT NULL AND order_id IN (SELECT order_id FROM seating_orders WHERE seating_id = ?)').pluck().all(visit.seating_id) as string[]);
  return refs.map((ref) => {
    const v = billView({ ...c, staffId: null, permissions: [], guest: true }, ref);
    return guestBillOf(v, modes, byName(c.db, v, o.nameOf), again);
  }).filter((b) => b.lines.length > 0);
}
