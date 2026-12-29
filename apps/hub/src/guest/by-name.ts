import type Database from 'better-sqlite3';
import type { BillView } from '../billing/queries/bill.js';
import { distinct } from './names.js';

// 02q §3.8: who added what, in money, before tax as the lines of the bill stand there. It says "Added by Sara", never "Sara
// owes" (R9-4). 1 statement.

/** `name` null = what the staff took down */
export type GuestByName = Array<{ name: string | null; minor: number }>;

const LINES = `
SELECT order_item_id, units, removed_units + voided_units AS gone, comped_units, guest_units_json FROM order_lines
 WHERE order_id IN (SELECT order_id FROM order_lines WHERE order_item_id IN (SELECT value FROM json_each(?)))`;

/** null = not said: a discount, a dish removed, given away or returned, a weight that is awaited (which of them had it?), or only one name */
export function byName(db: Database.Database, v: BillView, nameOf: (member_id: string) => string): GuestByName | null {
  if (v.summary.rows.some((r) => r.kind === 'discount') || v.returns.length > 0 || v.lines.some((l) => l.returned_units > 0 || l.tags.includes('weight_needed'))) return null;
  const rows = db.prepare(LINES).all(JSON.stringify(v.lines.map((l) => l.order_item_id))) as Array<{ order_item_id: string; units: number; gone: number; comped_units: number; guest_units_json: string | null }>;
  if (rows.some((r) => r.gone > 0 || r.comped_units > 0)) return null;
  const by = new Map(rows.map((r) => [r.order_item_id, r]));
  const sums = new Map<string | null, number>();
  const add = (member_id: string | null, minor: number) => sums.set(member_id, (sums.get(member_id) ?? 0) + minor);
  for (const l of v.lines) {
    // what a deal's part costs more belongs to whoever added the deal
    const own = by.get(l.order_item_id)?.guest_units_json ?? (l.parent_order_item_id === null ? null : by.get(l.parent_order_item_id)?.guest_units_json) ?? null;
    const shares = own === null ? [] : (JSON.parse(own) as Array<{ member_id: string; units: number }>);
    const units = shares.reduce((n, s) => n + s.units, 0);
    let dealt = 0;
    let given = 0;
    for (const s of shares) {
      dealt += s.units;
      const upTo = Math.round((l.base_minor * dealt) / units);
      add(s.member_id, upTo - given);
      given = upTo;
    }
    if (l.base_minor !== given) add(null, l.base_minor - given);
  }
  if (sums.size < 2) return null;
  // joined tables, or a phone that scanned again: members of more than one visit (V-10)
  const names = distinct([...sums.keys()].map((id) => (id === null ? null : nameOf(id))));
  return [...sums.values()].map((minor, k) => ({ name: names[k] ?? null, minor }));
}
