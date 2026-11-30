import type { Totals } from '../billing/contracts';
import type { DeskMethod } from './keymap';
import type { DeskBill, DeskRow, PaymentModeRow } from './data/types';

// 05 v1.0.43 DU-2, DU-3, DU-6, DU-8: the desk's pure reads of what the hub (or the PHASE 1 fixture) returns — grouping,
// ages, search, the totals of a method. No money is computed here beyond picking the hub's figures.

const MIN = 60_000;

export interface RailGroups {
  asked: DeskRow[];
  manager: DeskRow[];
  eating: DeskRow[];
}

/** DU-2: Waiting to pay (oldest asked first, DB-13) · Waiting for a manager · Still eating (oldest open first) */
export function groupRows(rows: readonly DeskRow[]): RailGroups {
  const manager = rows.filter((r) => r.has_open_request);
  const rest = rows.filter((r) => !r.has_open_request);
  const asked = rest.filter((r) => r.asked_at !== null).sort((a, b) => a.asked_at! - b.asked_at! || a.opened_at - b.opened_at);
  const eating = rest.filter((r) => r.asked_at === null).sort((a, b) => a.opened_at - b.opened_at);
  return { asked, manager, eating };
}

/** DU-2 "Part paid": the hub's `partly_paid` (a split closed) or any money on the bill (a payment on an unsplit open
 *  bill keeps the state `open`, build-shots A-2) */
export const partPaid = (r: Pick<DeskRow, 'partly_paid' | 'paid_minor'>) => r.partly_paid || r.paid_minor > 0;

/** ⚠️ 05 v1.0.50 QD-11 (R3-12, F43): THE amount of a paid bill — its row in Paid today, its head and its footer's total.
 *  The money it keeps (the hub's `paid_minor`: payments in − refunds out): a return counts once its refund is recorded
 *  (R2-Q2), a reopen's new invoice already leaves the returned lines out — the row once subtracted the return from
 *  that new invoice again (T13: Rs 3,758 for Rs 3,932). */
export const paidBillMinor = (r: { paid_minor: number }): number => r.paid_minor;

export type AgeKind = 'asked' | 'counter' | 'open';
export function ageOf(r: Pick<DeskRow, 'asked_at' | 'opened_at' | 'order_type'>, now: number): { kind: AgeKind; min: number } {
  if (r.asked_at === null) return { kind: 'open', min: Math.max(0, Math.floor((now - r.opened_at) / MIN)) };
  return { kind: r.order_type === 'dine_in' ? 'asked' : 'counter', min: Math.max(0, Math.floor((now - r.asked_at) / MIN)) };
}

/** D-1: amber at 6 min, red at 10 (never on still-eating rows) */
export function ageClass(a: { kind: AgeKind; min: number }): string {
  if (a.kind === 'open') return 'dk-age';
  if (a.min >= 10) return 'dk-age dk-age--hot';
  if (a.min >= 6) return 'dk-age dk-age--warm';
  return 'dk-age';
}

/** "T4+T5" → "4 + 5", "T7" → "7" (the title's number); a plate or token as it is */
export function placeNumber(identifier: string): string {
  return identifier
    .split('+')
    .map((s) => s.trim().replace(/^T(?=\d)/, ''))
    .join(' + ');
}

export const isPlate = (r: Pick<DeskRow, 'order_type'>) => r.order_type === 'parking';
export const isLongId = (identifier: string) => identifier.includes('+');

const digits = (s: string) => s.replace(/\D/g, '');

/** DU-3: the search over the rail rows — identifier / place (contains, frame DeskSearch: "7" finds T7, LEA 4471, 57; case- and space-insensitive), else ≥ 4 digits
 *  matching no identifier look at `phone_last4` (last 4, 03xx…, +92… all end in the same 4). */
export function searchRows(rows: readonly DeskRow[], q: string): { hits: DeskRow[]; phone: string | null } {
  // ⚠️ 05 v1.0.50 QD-13 (R3-17): the words people type before a number — "token 7" is Token 7, "table 7" is T7
  const said = q.trim().toLowerCase().replace(/\s+/g, ' ');
  const word = /^(token|tok|ٹوکن)\s*(\d+)$/.exec(said) ?? null;
  const table = /^(table|ٹیبل|میز)\s*(\d+)$/.exec(said) ?? null;
  const query = word !== null ? word[2]! : table !== null ? `t${table[2]!}` : said.replace(/\s+/g, '');
  if (query === '') return { hits: [...rows], phone: null };
  if (word !== null) return { hits: rows.filter((r) => r.order_type !== 'dine_in' && r.order_type !== 'parking' && r.identifier === query), phone: null };
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');
  const byId = rows.filter((r) => {
    const id = norm(r.identifier);
    return id === query || id.includes(query) || norm(placeNumber(r.identifier)).startsWith(query) || id.replace(/^t/, '') === query || (r.place_name !== null && norm(r.place_name).startsWith(query));
  });
  // exact identifier first, then the rest in rail order
  byId.sort((a, b) => Number(norm(b.identifier).replace(/^t/, '') === query || norm(b.identifier) === query) - Number(norm(a.identifier).replace(/^t/, '') === query || norm(a.identifier) === query));
  const d = digits(q);
  if (byId.length === 0 && d.length >= 4) {
    const last4 = d.slice(-4);
    return { hits: rows.filter((r) => r.phone_last4 === last4), phone: last4 };
  }
  return { hits: byId, phone: null };
}

/**
 * the payment mode of a method button; `sel` = the wallet (QR) or ⚠️ 05 v1.0.50 S1 the card method picked (a card is a
 * payment method like a wallet: several allowed, "Card · HBL", "Card · Meezan"); none picked = the first of its kind
 */
export function modeOf(modes: readonly PaymentModeRow[], method: DeskMethod, sel: string | null = null): PaymentModeRow | null {
  if (method === 'cash') return modes.find((m) => m.kind === 'cash') ?? null;
  const kind = method === 'card' ? 'card' : 'static_qr';
  return (sel === null ? undefined : modes.find((m) => m.mode_id === sel && m.kind === kind)) ?? modes.find((m) => m.kind === kind) ?? null;
}

export const walletModes = (modes: readonly PaymentModeRow[]) => modes.filter((m) => m.kind === 'static_qr');
/** ⚠️ 05 v1.0.50 S1: the branch's card methods (each its own reference pattern and rate) */
export const cardModes = (modes: readonly PaymentModeRow[]) => modes.filter((m) => m.kind === 'card');

/** DB-2 (4): the due at a method, from the hub's `totals_by_mode` */
export function dueAt(bill: DeskBill, mode: PaymentModeRow | null): number | null {
  if (mode === null) return null;
  // DU-34 (A-23): while more than one split is open, the person paying now pays the first open split's due
  const open = bill.splits.filter((s) => s.state === 'open');
  const own = open.length > 1 ? open[0]!.dues_by_mode?.find((d) => d.mode_id === mode.mode_id) : undefined;
  if (own !== undefined) return own.due_minor;
  return bill.totals_by_mode.find((t) => t.mode_id === mode.mode_id)?.total_minor ?? null;
}

export const openSplit = (bill: DeskBill) => bill.splits.find((s) => s.state === 'open') ?? null;

/** the split's totals for the method's class (the totals card under the lines) */
export function totalsFor(bill: DeskBill, method: DeskMethod | null): Totals {
  const s = openSplit(bill) ?? bill.splits[0];
  if (s === undefined) return bill.totals_default;
  if (method === null) return s.totals.cash;
  return method === 'cash' ? s.totals.cash : s.totals.digital;
}

/** ⚠️ 05 v1.0.50 QD-12 (R2-15): a part-paid bill's footer that adds up — the part paid by each class with its own tax
 *  line, the rest at the picked method with its own, and their sum as the total. Each tax line is the hub's class tax
 *  shared pro rata to that part (the hub's cash / digital totals of the open split, its due at the picked mode); the
 *  total is the money (paid + due), the rounding row what is left between. null = nothing paid on the open split. */
export interface PartTotals {
  lines: Array<{ cls: 'cash' | 'digital'; rate: number; minor: number; qr: boolean }>;
  rounding: number;
  total: number;
}
export function partTotals(bill: DeskBill, rest: { cls: 'cash' | 'digital'; rate: number; due: number; qr: boolean } | null): PartTotals | null {
  const s = openSplit(bill);
  if (s == null) return null;
  const paidBy = new Map<'cash' | 'digital', { amount: number; qr: boolean }>();
  for (const p of s.payments) {
    const cls = p.mode_id === 'cash' ? 'cash' : 'digital';
    const x = paidBy.get(cls) ?? { amount: 0, qr: false };
    paidBy.set(cls, { amount: x.amount + (p.direction === 'in' ? p.amount_minor : -p.amount_minor), qr: x.qr || (cls === 'digital' && p.mode_id !== 'card') });
  }
  const paid = [...paidBy.values()].reduce((a, x) => a + x.amount, 0);
  if (paid <= 0) return null;
  const share = (cls: 'cash' | 'digital', amount: number) => {
    const t = s.totals[cls];
    const tax = t.taxes.reduce((a, x) => a + x.tax_minor, 0);
    return { rate: t.taxes[0]?.rate_bp ?? 0, minor: t.total_minor === 0 ? 0 : Math.round((tax * amount) / t.total_minor) };
  };
  const lines: PartTotals['lines'] = [];
  for (const [cls, x] of paidBy) if (x.amount > 0) lines.push({ cls, qr: x.qr, ...share(cls, x.amount) });
  if (rest !== null && rest.due > 0) {
    const r = share(rest.cls, rest.due);
    const same = lines.find((l) => l.cls === rest.cls && l.rate === r.rate);
    if (same !== undefined) same.minor += r.minor;
    else lines.push({ cls: rest.cls, rate: r.rate, minor: r.minor, qr: rest.qr });
  }
  const total = paid + (rest?.due ?? 0);
  const t0 = s.totals.cash;
  const base = t0.subtotal_minor - t0.discount_minor + t0.service_charge_minor;
  return { lines, rounding: total - base - lines.reduce((a, l) => a + l.minor, 0), total };
}

/** net paid on the open split */
export function paidOn(bill: DeskBill): number {
  const s = openSplit(bill);
  return (s?.payments ?? []).reduce((a, p) => a + (p.direction === 'in' ? p.amount_minor : -p.amount_minor), 0);
}

/** the lines' units, for "15 items" (returned units struck off, 05 v1.0.41 DB-12 / DB-25: frame ReopenGiveBack "14 items") */
export const itemCount = (bill: DeskBill) => bill.lines.reduce((a, l) => a + l.units - (l.returned_units ?? 0), 0);

/** DB-3: the effective reference rule of a mode — card default ^[A-Z0-9]{6}$ */
export function referenceOk(mode: PaymentModeRow, ref: string): boolean {
  const r = ref.trim();
  if (mode.reference_required && r === '') return false;
  const pattern = mode.reference_pattern ?? (mode.kind === 'card' ? '^[A-Z0-9]{6}$' : null);
  if (pattern === null) return r.length <= 60;
  try {
    return new RegExp(pattern).test(mode.kind === 'card' ? r.toUpperCase() : r);
  } catch {
    return true; // the owner page refuses a pattern that does not compile (DB-3); never block on our side
  }
}
