import { lineShareOf, summarizeView, type BillSummary, type LineShare } from '@pos/domain';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { withEnglishDate, withShortDate } from '../../i18n/token-label';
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
  /** ⚠️ 05 v1.0.65 QA10-6 (R10-6): an earlier day's unpaid bills (the hub's `from_earlier_day`), their own group */
  yesterday: DeskRow[];
}

/** DU-2: Waiting to pay (oldest asked first, DB-13) · Waiting for a manager · Still eating (oldest open first) */
/** ⚠️ 05 v1.0.62 QA9-15 (R9-15): the ONE "bills to pay" count — the rail's To pay chip and the Cash desk tab badge
 *  (02b SH-1) both: Waiting to pay + Waiting for a manager (the badge was one higher than the chip) */
export function toPayCount(g: Pick<RailGroups, 'asked' | 'manager'> & Partial<Pick<RailGroups, 'yesterday'>>): number {
  return toPayRows(g).length;
}
/** ⚠️ 12 v1.6 (QA, owner ruling R-4, D-9): the Cash desk tab badge — the To pay rows whose money the desk can take now
 *  (never a cash-at-door delivery still with the kitchen or the rider). */
export function deskBadgeCount(g: Pick<RailGroups, 'asked' | 'manager'> & Partial<Pick<RailGroups, 'yesterday'>>): number {
  return toPayRows(g).filter((r) => r.delivery_pay !== 'door').length;
}
/** ⚠️ 05 v1.0.90 QA25-10: the To pay rows in the rail's order — the count, the rush list and the next-bill pick read these */
export function toPayRows(g: Pick<RailGroups, 'asked' | 'manager'> & Partial<Pick<RailGroups, 'yesterday'>>): DeskRow[] {
  return [...g.asked, ...g.manager, ...(g.yesterday ?? [])];
}

/**
 * ⚠️ 05 v1.0.90 QA25-10 (lead ruling): a takeaway / parking token not paid whose food is still being made (not asked:
 * no bag ready, no check bill) and not handed over — a pay-later token. It is in Waiting to pay, marked "Pay later ·
 * being made" (the ONE test the rail's mark and the groups read).
 */
export const payLaterMaking = (r: Pick<DeskRow, 'order_type' | 'asked_at' | 'unpaid_handover'>): boolean => r.order_type !== 'dine_in' && r.asked_at === null && r.unpaid_handover !== true;

/**
 * ⚠️ 05 v1.0.91 QA26-11: THE words of a pay-later token's mark — its food ready now (counter items only: the hub's
 * `ready_now`, the rule its slip, receipt and the Pass read) → "Pay later · ready", else "Pay later · being made"; null =
 * not a pay-later token (`payLaterMaking`). The rail's chip reads it.
 */
// ⚠️ 12 v1.6 (QA) bug 20: a delivery is no pay-later token — a COD key is paid at the door, a prepaid one at the desk
// before dispatch (12 §3.4): no "Pay later" mark on its row
export const payLaterKey = (r: Pick<DeskRow, 'order_type' | 'asked_at' | 'unpaid_handover' | 'ready_now'>): 'billing.desk.pay_later_ready' | 'billing.desk.pay_later_making' | null =>
  r.order_type === 'delivery' || !payLaterMaking(r) ? null : r.ready_now === true ? 'billing.desk.pay_later_ready' : 'billing.desk.pay_later_making';

export function groupRows(rows: readonly DeskRow[]): RailGroups {
  const manager = rows.filter((r) => r.has_open_request);
  const yesterday = rows.filter((r) => !r.has_open_request && r.from_earlier_day === true).sort((a, b) => a.opened_at - b.opened_at);
  const rest = rows.filter((r) => !r.has_open_request && r.from_earlier_day !== true);
  // ⚠️ 05 v1.0.81 QA21-3: an approved unpaid hand-over (the customer has the food and owes the money) leads Waiting to pay
  // ⚠️ 05 v1.0.90 QA25-10 (lead ruling): every unpaid takeaway is To pay — handed over first, then the ready ones (oldest
  // asked first), then the pay-later tokens still being made (oldest placed first)
  const rank = (r: DeskRow) => (r.unpaid_handover === true ? 0 : payLaterMaking(r) ? 2 : 1);
  const asked = rest
    .filter((r) => r.asked_at !== null || payLaterMaking(r))
    .sort((a, b) => rank(a) - rank(b) || (a.asked_at ?? 0) - (b.asked_at ?? 0) || a.opened_at - b.opened_at);
  const eating = rest.filter((r) => r.asked_at === null && !payLaterMaking(r)).sort((a, b) => a.opened_at - b.opened_at);
  return { asked, manager, eating, yesterday };
}

/** ⚠️ 05 v1.0.90 QA25-10: the rush layout's trigger — the asked bills only (a pay-later token being made never turns it on) */
export const rushCount = (g: Pick<RailGroups, 'asked'>): number => g.asked.filter((r) => !payLaterMaking(r)).length;

/**
 * ⚠️ 05 v1.0.58 QA6-20 (R6-20): the rail never reorders under the finger — a row keeps the sort facts (`asked_at`,
 * `opened_at`) it had when the desk first listed it, as long as it stays in the same group (asked or still eating).
 * Starting a payment turns a projected row into a bill whose times the hub reads again; that once moved the paid row
 * above its neighbour while the cashier was on it. `memo` is the desk's (row key → first facts); rows gone from the
 * list leave it. While the cashier is on a pay screen (`frozen`) no known row moves at all; new rows still come in.
 */
export function stableOrder(rows: readonly DeskRow[], memo: Map<string, { asked_at: number | null; opened_at: number; seq?: number }>, keyOf: (r: DeskRow) => string, pinned: string | readonly string[] | null = null, frozen = false): DeskRow[] {
  // the row the cashier is on, by every id it has had (its pick key, and its bill id once payment started — the hub's row
  // for a key bill may then carry the bill id only)
  const pins = pinned === null ? [] : typeof pinned === 'string' ? [pinned] : pinned.filter((x) => x !== '');
  // a row is known by any of its ids (a projected row gets its bill id when payment starts; its key may change)
  const idsOf = (r: DeskRow): string[] => [keyOf(r), r.seating_id, r.order_id, r.bill_id].filter((x): x is string => typeof x === 'string' && x !== '');
  let next = Math.max(0, ...[...memo.values()].map((m) => (m.seq ?? -1) + 1));
  const seen = new Set<string>();
  const out = rows.map((r) => {
    const own = idsOf(r);
    const isPinned = own.some((k) => pins.includes(k));
    const ids = isPinned ? [...new Set([...own, ...pins])] : own;
    ids.forEach((k) => seen.add(k));
    const hit = ids.find((k) => memo.has(k));
    const m = hit === undefined ? undefined : memo.get(hit)!;
    // ⚠️ 05 v1.0.74 QA16-5 (MAJOR): an ask (or any group change) moves the row AT ONCE on every counter — the open one,
    // the pinned one and while paying included (Counter 2 listed its open T2 under "Still eating" after Bill asked, To
    // pay 11 against Counter 1's 12). Within its group a known row still keeps its place (QA6-20): pinned / paying rows
    // and every other row keep their sort facts.
    void isPinned;
    void frozen;
    const keep = m !== undefined && (m.asked_at === null) === (r.asked_at === null);
    const facts = keep ? { asked_at: m.asked_at, opened_at: m.opened_at, seq: m.seq ?? next++ } : { asked_at: r.asked_at, opened_at: r.opened_at, seq: m?.seq ?? next++ };
    for (const k of ids) memo.set(k, facts);
    const row = facts.asked_at === r.asked_at && facts.opened_at === r.opened_at ? r : { ...r, asked_at: facts.asked_at, opened_at: facts.opened_at };
    return { row, seq: facts.seq };
  });
  for (const k of [...memo.keys()]) if (!seen.has(k)) memo.delete(k);
  // equal times (the same second, a pinned test clock) keep the order the desk first listed them in — never the hub's
  // list order of the moment (a bill row and a projected row are listed apart)
  return out.sort((a, b) => a.seq - b.seq).map((x) => x.row);
}

/** DU-2 "Part paid": the hub's `partly_paid` (a split closed) or any money on the bill (a payment on an unsplit open
 *  bill keeps the state `open`, build-shots A-2) */
export const partPaid = (r: Pick<DeskRow, 'partly_paid' | 'paid_minor'>) => r.partly_paid || r.paid_minor > 0;

/** ⚠️ 05 v1.0.50 QD-11 (R3-12, F43): THE amount of a paid bill — its row in Paid today, its head and its footer's total.
 *  The money it keeps (the hub's `paid_minor`: payments in − refunds out): a return counts once its refund is recorded
 *  (R2-Q2), a reopen's new invoice already leaves the returned lines out — the row once subtracted the return from
 *  that new invoice again (T13: Rs 3,758 for Rs 3,932). */
export const paidBillMinor = (r: { paid_minor: number }): number => r.paid_minor;

/** ⚠️ 05 v1.0.71 QA13-17: a bill returned in full (the hub's net after returns is 0) — "Refunded · net Rs 0", no Return */
export const refundedInFull = (r: { total_minor: number; returned_minor: number; net_minor?: number }): boolean =>
  r.returned_minor > 0 && (r.net_minor ?? r.total_minor - r.returned_minor) <= 0;

/** ⚠️ 05 v1.0.59 QA7-10 (R7-10 / R7-21): a closed bill's total as paid — every part, every split, after returns (money in −
 *  money out): the done screen's headline and the header chip, never the last part ("Paid · Rs 407" on a Rs 907 bill) */
export const billPaidMinor = (bill: Pick<DeskBill, 'splits'>): number =>
  bill.splits.flatMap((s) => s.payments).reduce((a, p) => a + (p.direction === 'in' ? p.amount_minor : -p.amount_minor), 0);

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

/** the day the hub writes behind a carried token or delivery: "#3 2027-03-07" (05 v1.0.114 TR-1) */
const EARLIER_DAY = /\s+\d{4}-\d{2}-\d{2}$/;

/** ⚠️ 08e QA P9-66: the typed text is a carried bill's name with its day, as the list shows it: "3 · 7 Mar", "token 3 7 mar", "D1 · 7 Mar" */
const bare = (s: string) => s.toLowerCase().replace(/^(token|tok|ٹوکن|delivery|ڈیلیوری)\s*/, '').replace(/[\s·#]+/g, '');
const saysDay = (identifier: string, q: string): boolean => EARLIER_DAY.test(identifier) && !/^\s*\d+\s*$/.test(q) && [withShortDate(identifier), withEnglishDate(identifier)].some((s) => bare(s) === bare(q.trim()));

/** DU-3: the search over the rail rows — identifier / place (contains, frame DeskSearch: "7" finds T7, LEA 4471, 57; case- and space-insensitive), else ≥ 4 digits
 *  matching no identifier look at `phone_last4` (last 4, 03xx…, +92… all end in the same 4). */
export function searchRows(rows: readonly DeskRow[], q: string): { hits: DeskRow[]; phone: string | null } {
  // ⚠️ 05 v1.0.50 QD-13 (R3-17): the words people type before a number — "token 7" is Token 7, "table 7" is T7
  const said = q.trim().toLowerCase().replace(/\s+/g, ' ');
  const word = /^(token|tok|ٹوکن)\s*(\d+)$/.exec(said) ?? null;
  const table = /^(table|ٹیبل|میز)\s*(\d+)$/.exec(said) ?? null;
  const query = word !== null ? word[2]! : table !== null ? `t${table[2]!}` : said.replace(/\s+/g, '');
  if (query === '') return { hits: [...rows], phone: null };
  // ⚠️ 05 v1.0.52 QA4-10 (R4-10): the hub names a token "#7" (an older day's "#7 2026-11-30") — "token 7" finds it
  if (word !== null) return { hits: rows.filter((r) => r.order_type !== 'dine_in' && r.order_type !== 'parking' && r.identifier.replace(/^#/, '').split(' ')[0] === query), phone: null };
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');
  const byId = rows.filter((r) => {
    if (saysDay(r.identifier, q)) return true;
    const id = norm(r.identifier);
    // ⚠️ 05 v1.0.81 QA21-3: the customer name the row shows ("Hamza" finds Token 4 · Hamza); a name is letters only
    const named = /\p{L}/u.test(query) && r.who_name != null && r.who_name.toLowerCase().split(/\s+/).some((w) => w.startsWith(query) || norm(r.who_name!).startsWith(query));
    return id === query || id.includes(query) || norm(placeNumber(r.identifier)).startsWith(query) || id.replace(/^t/, '') === query || (r.place_name !== null && norm(r.place_name).startsWith(query)) || named;
  });
  // exact identifier first (a carried token's number with its day too: 08e QA P9-66), then the rest in rail order
  const first = (r: DeskRow) => {
    const id = norm(r.identifier.replace(EARLIER_DAY, ''));
    return id === query || id.replace(/^t/, '') === query || id.replace(/^#/, '') === query;
  };
  byId.sort((a, b) => Number(first(b)) - Number(first(a)));
  const d = digits(q);
  // ⚠️ 05 v1.0.70 QA12-5: a phone-shaped query only — a bill number's digits ("QAS000001") are not a phone
  if (byId.length === 0 && d.length >= 4 && /^[\d\s+()-]+$/.test(q.trim())) {
    const last4 = d.slice(-4);
    return { hits: rows.filter((r) => r.phone_last4 === last4), phone: last4 };
  }
  return { hits: byId, phone: null };
}

/**
 * ⚠️ 05 v1.0.70 QA12-3: the give-backs a desk search finds — by its table / token / plate (the rail rows' rule,
 * `searchRows`) or by its bill or credit note number (contains, case- and space-insensitive)
 */
export function searchGiveBacks<G extends { identifier: string; order_type: string; invoice_ref: string; credit_invoice_ref: string }>(list: readonly G[], q: string): G[] {
  if (q.trim() === '') return [...list];
  const want = q.toLowerCase().replace(/\s+/g, '');
  const asRows = list.map((g) => ({ identifier: g.identifier, order_type: g.order_type, place_name: null, phone_last4: null, g }));
  const byId = new Set(searchRows(asRows as unknown as DeskRow[], q).hits.map((r) => (r as unknown as { g: G }).g));
  return list.filter((g) => byId.has(g) || g.invoice_ref.toLowerCase().includes(want) || g.credit_invoice_ref.toLowerCase().includes(want));
}

/**
 * ⚠️ 05 v1.0.58 QA6-23 (R6-23): Enter opens the best match across both tabs. ⚠️ 05 v1.0.68 QA11-1 (R11-1, lead ruling):
 * ONLY an EXACT match — a table / token / plate name, or a paid bill's number (its invoice or fiscal number,
 * "QAS000002") — never the first row of a partial search: no exact match → null (nothing opens; the results stay).
 */
export function bestMatch<O extends { identifier: string }, P extends { identifier: string; invoices?: ReadonlyArray<{ invoice_ref: string; fiscal_number: string | null }> }>(q: string, open: readonly O[], paid: readonly P[], tab: 'pay' | 'paid'): { tab: 'pay'; row: O } | { tab: 'paid'; row: P } | null {
  const said = q.trim().toLowerCase().replace(/\s+/g, ' ');
  if (said === '') return null;
  const m = /^(token|tok|ٹوکن|table|ٹیبل|میز)\s*(\d+)$/.exec(said) ?? /^(delivery|ڈیلیوری)\s*(d\d+)$/.exec(said);
  const want = (m !== null ? m[2]! : said.replace(/\s+/g, '')).replace(/^#/, '');
  const exact = (id: string) => {
    // ⚠️ 12 v1.6 (QA) bug 20: "D12" is the exact match of the delivery key "DELIVERY D12"
    const n = id.replace(/^PARKING\s+(.*?)\s*\S+$/, '$1').replace(/^DELIVERY\s+/i, '').toLowerCase().replace(/\s+/g, '').replace(/^#/, '').split(/(?=\d{4}-)/)[0]!;
    return n === want || n.replace(/^t(?=\d)/, '') === want;
  };
  const billNo = (r: P) => (r.invoices ?? []).some((x) => x.invoice_ref.toLowerCase() === want || (x.fiscal_number != null && x.fiscal_number.toLowerCase().replace(/\s+/g, '') === want));
  // ⚠️ 08e QA P9-66: today's token 3 and a carried "3 · 7 Mar" are both "3" to the cashier, and two customers: Enter picks neither
  const twoDays = (rows: ReadonlyArray<{ identifier: string }>) => {
    const ids = [...new Set(rows.filter((r) => exact(r.identifier)).map((r) => r.identifier))];
    return ids.some((a) => EARLIER_DAY.test(a) && ids.some((b) => a !== b && a.replace(EARLIER_DAY, '') === b.replace(EARLIER_DAY, '')));
  };
  // the number with its day, as the list shows it ("3 · 7 Mar"), is that bill
  const dated = (rows: ReadonlyArray<{ identifier: string }>) => rows.filter((r) => saysDay(r.identifier, q));
  const od = dated(open);
  const pd = dated(paid);
  if (od.length + pd.length > 0) {
    const inPay = tab === 'pay' ? od.length > 0 : pd.length === 0;
    if (inPay) return od.length === 1 ? { tab: 'pay', row: od[0] as O } : null;
    return new Set(pd.map((r) => r.identifier)).size === 1 ? { tab: 'paid', row: pd[0] as P } : null;
  }
  // two open bills written the same (a day that began twice on one date) are two customers as well
  const openHere = open.filter((r) => exact(r.identifier)).map((r) => r.identifier.replace(EARLIER_DAY, ''));
  if (tab === 'pay' && new Set(openHere).size < openHere.length) return null;
  if (twoDays(tab === 'pay' ? open : paid)) return null;
  const o = open.find((r) => exact(r.identifier));
  const p = paid.find((r) => exact(r.identifier)) ?? paid.find(billNo);
  if ((tab === 'pay' ? o : p) === undefined && twoDays(tab === 'pay' ? paid : open)) return null;
  if (tab === 'pay' && o !== undefined) return { tab: 'pay', row: o };
  if (tab === 'paid' && p !== undefined) return { tab: 'paid', row: p };
  if (o !== undefined) return { tab: 'pay', row: o };
  if (p !== undefined) return { tab: 'paid', row: p };
  // ⚠️ 05 v1.0.72 QA14-24 (lead ruling): no exact bill → the ONLY bill (both tabs) that one of its tables is exactly
  // ("T3" → "T3 + T2") or whose name starts with the typed words ("Family" → "Family 1"); two or more → nothing
  const only = (id: string) =>
    id.split('+').some((part) => {
      const x = part.trim().toLowerCase().replace(/\s+/g, ' ');
      return exact(part) || x === said || x.startsWith(`${said} `);
    });
  const os = open.filter((r) => only(r.identifier));
  const ps = paid.filter((r) => only(r.identifier));
  if (os.length + ps.length !== 1) return null;
  return os.length === 1 ? { tab: 'pay', row: os[0]! } : { tab: 'paid', row: ps[0]! };
}

/** ⚠️ 05 v1.0.52 QA4-10 (R4-10): what the Paid list sends the hub — "token 7" / "ٹوکن 7" is the number ("7") */
export function hubSearchQ(q: string): string {
  const m = /^(token|tok|ٹوکن)\s*(\d+)$/.exec(q.trim().toLowerCase().replace(/\s+/g, ' '));
  return m === null ? q : m[2]!;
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

// ⚠️ 05 v1.0.54 QA5-3 (R5-3): the desk's own footer (billFooter / partTotals, QA4-5 / QD-12) is gone — the footer is the
// hub's bill summary (`summaryOf`).
export type FooterTaxKey = 'cash' | 'card' | 'qr';

/**
 * ⚠️ 05 v1.0.54 QA5-3 (R5-3): the hub's bill summary for the picked method (`summary_by_mode`), else as the bill stands
 * (`summary`). An older hub (or a test fake) without the field: the hub's own function (`summarizeView`) over the same
 * view figures — never a desk-made footer.
 */
export function summaryOf(bill: DeskBill, modes: ReadonlyArray<{ mode_id: string; kind: string; name: string; payment_class: 'cash' | 'digital' }>, mode_id: string | null): BillSummary {
  const hub = mode_id === null ? bill.summary : bill.summary_by_mode?.[mode_id];
  if (hub !== undefined) return hub;
  // the open split's dues by mode: its own, else the bill's `totals_by_mode` (the hub's due at each mode, DB-2 (4))
  const byMode = bill.totals_by_mode.filter((t) => t.total_minor !== null).map((t) => ({ mode_id: t.mode_id, due_minor: t.total_minor! }));
  const view = { returns: bill.returns, splits: bill.splits.map((x) => (x.state === 'open' && (x.dues_by_mode ?? []).length === 0 && bill.splits.filter((y) => y.state === 'open').length === 1 ? { ...x, dues_by_mode: byMode } : x)) };
  const s = summarizeView(view, modes, bill.currency?.exponent ?? 2);
  return mode_id === null ? s.summary : (s.summary_by_mode[mode_id] ?? s.summary);
}
/** net paid on the open split */
export function paidOn(bill: DeskBill): number {
  const s = openSplit(bill);
  return (s?.payments ?? []).reduce((a, p) => a + (p.direction === 'in' ? p.amount_minor : -p.amount_minor), 0);
}

/** the lines' units, for "15 items" (returned units struck off, 05 v1.0.41 DB-12 / DB-25: frame ReopenGiveBack "14 items")
 *  ⚠️ 05 v1.0.86 QA23-6: each line by `unitsLeft` — never below 0 ("0 items" with Halwa Puri still on T7's bill) */
export const itemCount = (bill: Pick<DeskBill, 'lines' | 'splits'>, receipts: readonly DeskSplit[] = receiptsOf(bill)) => bill.lines.reduce((a, l) => a + unitsLeft(receipts, l), 0);

/**
 * ⚠️ 05 v1.0.86 QA23-6: THE units of a bill line still on the bill — the header's count and the line's strike-through
 * both read it. A line one receipt carries (or none yet): its units less those returned, never below 0. A line an equal
 * / amount split bills on every receipt (each its share, v1.0.81 QA21-1): its units while any receipt still has its
 * share, else 0 (both halves of T7's one Paye back → 0, never 1 − 2). `receipts`: the bill's receipts (`receiptsOf`; the
 * desk column passes the paid bill's own, its bill being the split bill folded into one).
 */
export function unitsLeft(receipts: readonly DeskSplit[], l: { order_item_id: string; units: number; returned_units?: number | null }): number {
  const on = receipts.filter((s) => (s.invoice?.lines ?? []).some((y) => y.order_item_id === l.order_item_id));
  if (on.length > 1) return on.some((s) => (receiptLeft(s, l.order_item_id) ?? 0) > 0) ? l.units : 0;
  return Math.max(0, l.units - (l.returned_units ?? 0));
}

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

/** ⚠️ 05 v1.0.103 D-10 (owner D-10, 2026-12-21): the reference box a refund by this mode shows — the card machine's
 *  code (a card), the reference (a wallet, or a mode that requires one), none (cash) */
export function refundRefBox(mode: PaymentModeRow): 'card' | 'ref' | null {
  if (mode.kind === 'card') return 'card';
  if (mode.kind === 'static_qr' || mode.reference_required) return 'ref';
  return null;
}

/** ⚠️ 05 v1.0.103 D-10: a refund can go — a mode is picked (no default) and its reference passes the payment's rule */
export function refundReady(mode: PaymentModeRow | null, ref: string): boolean {
  if (mode === null) return false;
  const box = refundRefBox(mode);
  if (box === null) return true;
  if (box === 'ref' && ref.trim() === '') return false;
  return referenceOk(mode, ref);
}

// ⚠️ 05 v1.0.81 QA21-1 (BLOCKER): a split bill is many receipts — every per-receipt action (the paid panel, Return an
// item and its preview, Whole bill, Print again, the done screen) takes the receipt the cashier tapped, never the first.
export type DeskSplit = DeskBill['splits'][number];

/** The bill's receipts (closed splits with their sale invoice), in split order. */
export const receiptsOf = (bill: Pick<DeskBill, 'splits'>): DeskSplit[] => bill.splits.filter((s) => s.invoice !== null);

/** The receipt `invoice_id` names; the first receipt when it names none (an unsplit bill, an older caller). */
export function receiptSplit(bill: Pick<DeskBill, 'splits'>, invoice_id: string | null | undefined): DeskSplit | null {
  const all = receiptsOf(bill);
  return all.find((s) => s.invoice!.invoice_id === invoice_id) ?? all[0] ?? null;
}

/** Units of a line left to return on a receipt (its units less those returned from it); null = the hub names no
 *  receipt lines (an older hub: the bill's lines stand for its one receipt). */
export function receiptLeft(s: DeskSplit | null, order_item_id: string): number | null {
  const lines = s?.invoice?.lines;
  if (lines === undefined) return null;
  const l = lines.find((x) => x.order_item_id === order_item_id);
  return l === undefined ? 0 : Math.max(0, l.units - l.returned_units);
}

/**
 * ⚠️ 05 v1.0.90 QA25-9: the ONE text of a bill line's returns (the desk's bill column), from the same rule as the struck
 * line (`unitsLeft`): every unit / share back → "returned" (no count: a 1 × line split in two read "2 returned"); a line
 * billed on several receipts (equal / amount split) with some shares back → "{n} of {m} shares returned"; else the units
 * back, never more than the line's units → "{n} returned". Null when nothing came back.
 */
export function returnedText(receipts: readonly DeskSplit[], parts: ReadonlyArray<{ order_item_id: string; units: number; returned_units?: number | null }>): string | null {
  if (!parts.some((x) => (x.returned_units ?? 0) > 0)) return null;
  if (parts.every((x) => unitsLeft(receipts, x) === 0)) return t('billing.desk.returned_all');
  let shares = 0;
  let sharesBack = 0;
  for (const x of parts) {
    const on = receipts.filter((s) => (s.invoice?.lines ?? []).some((y) => y.order_item_id === x.order_item_id));
    if (on.length < 2) continue;
    shares += on.length;
    sharesBack += on.filter((s) => (receiptLeft(s, x.order_item_id) ?? 0) === 0).length;
  }
  if (shares > 0) return fill(t('billing.desk.returned_shares'), { n: String(sharesBack), m: String(shares) });
  return fill(t('billing.desk.returned_units'), { n: String(parts.reduce((a, x) => a + Math.min(x.units, x.returned_units ?? 0), 0)) });
}

/** Units of a line returned from a receipt (0 when the hub names no receipt lines). */
export const receiptReturned = (s: DeskSplit | null, order_item_id: string): number => s?.invoice?.lines?.find((x) => x.order_item_id === order_item_id)?.returned_units ?? 0;

/** The OTHER receipts where a line still has units left — an equal or amount split bills the whole line on every
 *  receipt, each its share: returning it on one receipt gives back that receipt's share only. */
export function sharesElsewhere(bill: Pick<DeskBill, 'splits'>, invoice_id: string, order_item_id: string): Array<{ invoice_id: string; invoice_ref: string; left: number }> {
  return receiptsOf(bill)
    .filter((s) => s.invoice!.invoice_id !== invoice_id)
    .map((s) => ({ invoice_id: s.invoice!.invoice_id, invoice_ref: s.invoice!.invoice_ref, left: receiptLeft(s, order_item_id) ?? 0 }))
    .filter((x) => x.left > 0);
}

/**
 * ⚠️ 05 v1.0.91 QA26-9: the share of each line on the receipt `invoice_id` (its split's plan: an equal split's ½, an
 * amount split's part; none otherwise) — read with `returnLineText`, as the hub's return request reads it
 */
export function receiptShare(bill: Pick<DeskBill, 'splits'>, invoice_id: string | null | undefined): LineShare {
  if (invoice_id == null) return null;
  const s = bill.splits.find((x) => x.invoice?.invoice_id === invoice_id);
  return s === undefined ? null : lineShareOf(s.plan);
}

/** The receipts with anything left to return (Whole bill on a split bill covers every one of them). */
export const receiptsWithLeft = (bill: Pick<DeskBill, 'splits'>): DeskSplit[] => receiptsOf(bill).filter((s) => (s.invoice!.lines ?? []).some((l) => l.units - l.returned_units > 0));
