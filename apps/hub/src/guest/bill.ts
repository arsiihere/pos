import type { BillSummary } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import type { StaffDirectory } from '../auth/staff-directory.js';
import type { BillRef } from '../billing/commands/ensure-bill.js';
import { hubBilling } from '../billing/defaults.js';
import { billView, unreturned, type BillView } from '../billing/queries/bill.js';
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
  }>;
  /** paid: as it was paid. open: one per payment mode of the branch, as if the rest were paid by it */
  sums: Array<{ mode_id: string | null; name: string | null } & GuestSum>;
  /** after Paid, the numbers of its invoices */
  invoices: string[];
}
interface GuestSum {
  rows: Array<{ kind: 'items' | 'discount' | 'service' | 'tax' | 'rounding'; minor: number; rate_bp: number | null; /** a tax row: the payment modes it belongs to, by name */ modes: string[] }>;
  total_minor: number;
  paid_minor: number;
  left_minor: number;
  /** given back for dishes that were returned after Paid */
  returned_minor: number;
}

const sumOf = (s: BillSummary): GuestSum => ({
  rows: s.rows.map((r) => ({ kind: r.kind, minor: r.minor, rate_bp: r.kind === 'tax' ? r.rate_bp : null, modes: r.kind === 'tax' ? r.method_names : [] })),
  total_minor: s.total_minor,
  paid_minor: s.paid_minor,
  left_minor: s.left_minor,
  returned_minor: -s.credits.reduce((n, c) => n + c.minor, 0),
});

/** The allow-list: a new field of 05's view is not in it until somebody writes it here (T-12). */
export function guestBillOf(v: BillView, modes: ReadonlyArray<{ mode_id: string; name: string }>): GuestBill {
  const lines = new Map<string, GuestBill['lines'][number]>();
  // opened again after a return: the new invoice leaves the returned units out, so their amount must not stand here
  const invoices = new Set(v.splits.map((s) => s.invoice?.invoice_id));
  const before = new Map<string, number>();
  for (const r of v.returns) if (!invoices.has(r.invoice_id)) for (const l of r.lines) before.set(l.order_item_id, (before.get(l.order_item_id) ?? 0) + l.units);
  for (const l of v.lines) {
    const base_minor = unreturned(l.units, l.base_minor, before.get(l.order_item_id) ?? 0).base_minor;
    // a deal shows as the deal; its parts cost nothing of their own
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
    });
  }
  const paid = v.state === 'closed';
  return {
    state: paid ? 'paid' : 'open',
    lines: [...lines.values()],
    sums: paid ? [{ mode_id: null, name: null, ...sumOf(v.summary) }] : modes.flatMap((m) => (v.summary_by_mode[m.mode_id] === undefined ? [] : [{ mode_id: m.mode_id, name: m.name, ...sumOf(v.summary_by_mode[m.mode_id]!) }])),
    invoices: v.splits.flatMap((s) => (s.invoice === null ? [] : [s.invoice.invoice_ref])),
  };
}

/** V-8b, oldest first: the party's bills, and what it has ordered while no bill is opened yet. */
export function guestBills(c: { db: Database.Database; config: BranchConfig; directory: StaffDirectory; openDay: string | null; now: number }, visit: VisitRow, o: { /** the seating whose orders have no bill yet and are this party's */ projected: string | null }): GuestBill[] {
  if (visit.seating_id === null || visit.party_no === null) return [];
  const refs: BillRef[] = billIdsOfParty(c.db, visit.seating_id, visit.party_no).map((bill_id) => ({ bill_id }));
  if (o.projected !== null) refs.push({ seating_id: o.projected });
  const modes = hubBilling(c.config).settings.payment_modes.filter((m) => m.is_active);
  return refs.map((ref) => guestBillOf(billView({ ...c, staffId: null, permissions: [], guest: true }, ref), modes)).filter((b) => b.lines.length > 0);
}
