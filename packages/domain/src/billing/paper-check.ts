// ⚠️ 05 v1.0.71 QA13-11 (lead 2026-12-08, binding): THE PAPER GUARD — every printed money document adds up to its own
// totals, read from the paper itself (the Doc's printed rows: label + the amount as printed), never from the inputs that
// made it. A builder or a hub caller that feeds a wrong figure (QA13-11: the shift report took the change off twice,
// "Cash taken 3,530" with "Expected cash 9,020" on the same slip) fails here. Pure; no I/O.
//
// Rules per paper (an amount is read as printed: "1,234", "-0.50", "+0.40", "Rs 6,624"; paise kept):
// - receipt / credit note / check bill: Σ item rows = "Items" (+ the receipt's "Delivery charge" row under it, 05
//   v1.0.103 D-15) (none → the items are the total); "Items" + every row
//   between it and the total (discount, service charge, tax rows, rounding, as signed on the paper) = the total
//   ("TOTAL", "TOTAL CREDIT", the check bill's first method "CASH"); a check bill's "Already paid" + "Remaining
//   payable" = its total. A receipt's payments ("<mode> given" − "Change", each other method, "<mode> refund", "Already
//   paid") = TOTAL + its "Credit note …" rows.
// - shift report: "Cash taken" + "Cash back (returns)" = "Net cash"; "Opening cash" + net cash + petty in + petty out +
//   cash to safe + advances returned (each as signed) = "Expected cash"; "Counted" − "Expected cash" = "Difference".
// - day report (Z) / Today so far (X): "Gross" + "Discounts" = "Net sales (items)"; that + "Service charge" + the tax
//   rows + "Rounding" = "Total"; "Total" − "Credits" = "Net (sales - credits)"; Σ the discount and credit reason rows =
//   their head; Σ TAKINGS BY TAKER = Σ each mode's "In" + "Out". Whole rupees on this paper (R5-17): each rounded row
//   may move the sum by half a rupee, so a sum of n rows may differ by ≤ n × 0.5 (exact papers get no such slack).
import type { Doc, DocBlock } from '../print.js';

export type PaperKind = 'receipt' | 'credit_note' | 'check_bill' | 'shift_report' | 'day_report';

export interface PaperProblem {
  /** which sum failed, in the paper's own words */
  rule: string;
  /** the rows' sum and the printed total, in hundredths of the currency unit (paisa) */
  sum: number;
  printed: number;
}

interface Row {
  label: string;
  /** hundredths; null = no amount on this row */
  amount: number | null;
  /** the amount carried a currency prefix ("Rs 6,624"): a total's row */
  currency: boolean;
  /** printed in whole units (no decimals) */
  whole: boolean;
}

type Part = { rule: true } | Row;

const AMOUNT = /^(.*?)\s*(?:^|\s)((?:[A-Z][A-Za-z.]{0,3}\s)?[+-]?\d[\d,]*(?:\.\d{1,3})?)$/;

/** "Rs 1,234.50" → 123450 hundredths; whole numbers ×100. */
function parseAmount(text: string): { value: number; currency: boolean; whole: boolean } | null {
  const m = /^(?:([A-Z][A-Za-z.]{0,3})\s)?([+-]?)(\d[\d,]*)(?:\.(\d{1,3}))?$/.exec(text.trim());
  if (m === null) return null;
  const int = Number(m[3]!.replace(/,/g, ''));
  const frac = m[4] === undefined ? 0 : Number(m[4].padEnd(2, '0').slice(0, 2));
  const v = int * 100 + frac;
  return { value: m[2] === '-' ? -v : v, currency: m[1] !== undefined, whole: m[4] === undefined };
}

/** The paper's rows in order, rules kept; a right-aligned amount on its own line belongs to the label above it. */
function partsOf(doc: Doc): Part[] {
  const out: Part[] = [];
  for (const b of doc.blocks as readonly DocBlock[]) {
    if ('rule' in b) {
      out.push({ rule: true });
      continue;
    }
    if (!('text' in b)) continue;
    for (const raw of b.text.split('\n')) {
      const text = raw.trim();
      if (text === '') continue;
      const alone = b.align === 'right' ? parseAmount(text) : null;
      const prev = out[out.length - 1];
      if (alone !== null && prev !== undefined && !('rule' in prev) && prev.amount === null) {
        prev.amount = alone.value;
        prev.currency = alone.currency;
        prev.whole = alone.whole;
        continue;
      }
      const m = AMOUNT.exec(text);
      const a = m === null ? null : parseAmount(m[2]!);
      if (m !== null && a !== null && m[1]!.trim() !== '') out.push({ label: m[1]!.trim(), amount: a.value, currency: a.currency, whole: a.whole });
      else out.push({ label: text, amount: null, currency: false, whole: false });
    }
  }
  return out;
}

const isRow = (p: Part | undefined): p is Row => p !== undefined && !('rule' in p);
const sections = (parts: Part[]): Row[][] => {
  const s: Row[][] = [[]];
  for (const p of parts) {
    if ('rule' in p) s.push([]);
    else s[s.length - 1]!.push(p);
  }
  return s;
};

class Checker {
  readonly problems: PaperProblem[] = [];
  constructor(private readonly slackPerRow: number) {}
  eq(rule: string, terms: ReadonlyArray<Row | number>, printed: Row | number, o: { exact?: boolean } = {}): void {
    const val = (x: Row | number) => (typeof x === 'number' ? x : (x.amount ?? 0));
    const rounded = o.exact === true ? 0 : [...terms, printed].filter((x) => typeof x !== 'number' && x.whole).length;
    const sum = terms.reduce<number>((a, x) => a + val(x), 0);
    const want = val(printed);
    if (Math.abs(sum - want) > this.slackPerRow * rounded) this.problems.push({ rule, sum, printed: want });
  }
}

const find = (rows: readonly Row[], label: string | RegExp): Row | undefined =>
  rows.find((r) => r.amount !== null && (typeof label === 'string' ? r.label === label : label.test(r.label)));

function billPaper(kind: 'receipt' | 'credit_note' | 'check_bill', rows: Row[][], c: Checker): void {
  // the totals section: the one holding the total's row (a currency amount; a credit note's "TOTAL CREDIT")
  const ti = rows.findIndex((s) => s.some((r) => r.currency && r.amount !== null));
  if (ti < 1) {
    c.problems.push({ rule: 'no total on the paper', sum: 0, printed: 0 });
    return;
  }
  const totals = rows[ti]!;
  const totalAt = totals.findIndex((r) => r.currency && r.amount !== null);
  const total = totals[totalAt]!;
  const items = rows[ti - 1]!.filter((r) => r.amount !== null);
  const itemsRow = totals[0]?.label === 'Items' ? totals[0] : undefined;
  if (itemsRow === undefined) c.eq('items = the total', items, total);
  else {
    // ⚠️ 05 v1.0.103 D-15 (owner D-15): a receipt's "Delivery charge" row right under Items — the charge line is an item row
    const charge = totals[1]?.label === 'Delivery charge' ? (totals[1].amount ?? null) : null;
    c.eq('items = "Items"', items, charge === null ? itemsRow : (itemsRow.amount ?? 0) + charge);
    c.eq('"Items" + discount, service charge, tax, rounding = the total', totals.slice(0, totalAt).filter((r) => r.amount !== null), total);
  }
  if (kind === 'check_bill') {
    const paid = find(totals, 'Already paid');
    const left = find(totals, 'Remaining payable');
    if (paid !== undefined && left !== undefined) c.eq('"Already paid" + "Remaining payable" = the total', [paid, left], total);
  }
  if (kind === 'receipt') {
    const credits = totals.filter((r) => r.amount !== null && r.label.startsWith('Credit note '));
    const pay = rows[ti + 1] ?? [];
    const terms: Array<Row | number> = [];
    for (const r of pay) {
      if (r.amount === null || r.label === 'Approval code' || r.label === 'Reference') continue;
      terms.push(r.label === 'Change' ? -(r.amount) : r);
    }
    if (terms.length > 0) c.eq('payments (given − change, each method, refunds) = TOTAL + credit notes', terms, total.amount! + credits.reduce((a, r) => a + r.amount!, 0));
  }
}

function shiftPaper(all: Row[], c: Checker): void {
  const get = (l: string) => find(all, l);
  const taken = get('Cash taken');
  const back = get('Cash back (returns)');
  const net = get('Net cash');
  if (taken !== undefined && back !== undefined && net !== undefined) c.eq('"Cash taken" + "Cash back (returns)" = "Net cash"', [taken, back], net);
  const expected = get('Expected cash');
  const opening = get('Opening cash');
  if (expected !== undefined && opening !== undefined) {
    const cash = net ?? taken;
    // ⚠️ 05 v1.0.102 DZ-5 / ⚠️ 05 v1.0.103 DZ-8 (owner D-13): the rider lines inside the sum (the memo lines below never are)
    const moves = ['Petty cash in', 'Petty cash out', 'Cash to safe', 'Change money out', 'Change money back', 'Rider short', 'Rider extra', 'Rider extra used', 'Rider cash back', 'Rider short repaid', 'Door payment returned', 'Advances returned'].flatMap((l) => get(l) ?? []);
    c.eq('"Opening cash" + net cash + petty + cash to safe = "Expected cash"', [opening, ...(cash === undefined ? [] : [cash]), ...moves], expected);
    const counted = get('Counted');
    const diff = get('Difference');
    if (counted !== undefined && diff !== undefined) c.eq('"Counted" − "Expected cash" = "Difference"', [counted, -expected.amount!], diff);
  }
  // ⚠️ 05 v1.0.103 DZ-8: what the riders handed in = for bills (in Cash taken) + change money back − short + extra
  const handedIn = get('Riders handed in');
  if (handedIn !== undefined) {
    const parts = [find(all, /^For bills/), ...['Change money back', 'Rider short', 'Rider extra', 'Rider extra used'].map(get)].flatMap((r) => r ?? []);
    c.eq('"For bills" + "Change money back" + "Rider short" + "Rider extra" = "Riders handed in"', parts, handedIn);
  }
}

function dayPaper(parts: Part[], c: Checker): void {
  // the paper's sections by their bold titles
  const rows = parts.filter(isRow);
  const at = (title: string) => rows.findIndex((r) => r.amount === null && r.label === title);
  const slice = (title: string) => {
    const i = at(title);
    if (i < 0) return [];
    const j = rows.findIndex((r, k) => k > i && r.amount === null && /^[A-Z ,]+$/.test(r.label) && r.label.length > 3);
    return rows.slice(i + 1, j < 0 ? undefined : j);
  };
  const sales = slice('SALES');
  const gross = find(sales, 'Gross');
  const disc = find(sales, /^Discounts \(\d+\)$/);
  const net = find(sales, 'Net sales (items)');
  const total = find(sales, 'Total');
  if (gross !== undefined && disc !== undefined && net !== undefined) {
    c.eq('"Gross" + "Discounts" = "Net sales (items)"', [gross, disc], net);
    const reasons = sales.slice(sales.indexOf(disc) + 1, sales.indexOf(net)).filter((r) => r.amount !== null && /\(\d+\)$/.test(r.label));
    if (reasons.length > 0) c.eq('Σ discount reasons = "Discounts"', reasons, -disc.amount!);
  }
  if (net !== undefined && total !== undefined) {
    // ⚠️ 05 v1.0.74 QA16-9: exact — the rounding row is what the printed lines leave to the Total (DR-0002 read 3,466)
    c.eq('"Net sales (items)" + service charge + tax + rounding = "Total"', sales.slice(sales.indexOf(net), sales.indexOf(total)).filter((r) => r.amount !== null), total, { exact: true });
  }
  const credits = slice('CREDITS');
  const head = find(credits, /^Credits \(\d+\)$/);
  const after = find(credits, 'Net (sales - credits)');
  if (head !== undefined) {
    // ⚠️ 05 v1.0.103 D-19: the reasons end at "Full refunds" / "Returns" — the Returns line and its "approved by" rows are
    // a view of the day's returns, never credit reasons of their own
    const rest = credits.slice(credits.indexOf(head) + 1);
    const end = rest.findIndex((r) => /^(Full refunds|Returns) \(\d+\)$|^Net \(/.test(r.label.trim()));
    const reasons = (end === -1 ? rest : rest.slice(0, end)).filter((r) => r.amount !== null && r.label.startsWith('  ') === false && !/^Full refunds|^Net \(/.test(r.label) && /\(\d+\)$/.test(r.label));
    if (reasons.length > 0) c.eq('Σ credit reasons = "Credits"', reasons, head);
    if (total !== undefined && after !== undefined) c.eq('"Total" − "Credits" = "Net (sales - credits)"', [total, -head.amount!], after);
  }
  const modes = slice('PAYMENTS BY MODE').filter((r) => r.amount !== null && (r.label === 'In' || r.label === 'Out'));
  const takers = slice('TAKINGS BY TAKER').filter((r) => r.amount !== null);
  if (modes.length > 0 && takers.length > 0) c.eq('Σ takings by taker = Σ each mode\'s In + Out', takers, modes.reduce((a, r) => a + r.amount!, 0));
}

/** Every sum on `doc` that does not add up; [] = the paper adds up on its own. */
export function paperProblems(kind: PaperKind, doc: Doc): PaperProblem[] {
  const parts = partsOf(doc);
  // the day report prints whole rupees everywhere (R5-17): half a rupee per rounded row; every other paper exact
  const c = new Checker(kind === 'day_report' ? 50 : 0);
  if (kind === 'shift_report') shiftPaper(parts.filter(isRow), c);
  else if (kind === 'day_report') dayPaper(parts, c);
  else billPaper(kind, sections(parts), c);
  return c.problems;
}

/** The kind of a stored document job by its `kind_label` (03c), null = not a money paper (a test slip, a ticket). */
export function paperKindOf(kind_label: string | null | undefined, doc: Doc): PaperKind | null {
  const first = (doc.blocks as readonly DocBlock[]).flatMap((b) => ('text' in b ? [b.text] : []));
  const has = (re: RegExp) => first.some((t) => re.test(t));
  if (kind_label === 'Shift report' || has(/^SHIFT REPORT$/)) return 'shift_report';
  if (has(/^DAY REPORT\b|^TODAY SO FAR\b/)) return 'day_report';
  if (has(/^CREDIT NOTE$/)) return 'credit_note';
  // ⚠️ 12 v1.7 DB-1: the delivery bill is a check bill
  if (has(/^CHECK BILL\b|^DELIVERY BILL\b/) || kind_label === 'Check bill' || kind_label === 'Delivery bill') return 'check_bill';
  if (has(/^TOTAL\b/) || kind_label === 'Receipt') return 'receipt';
  return null;
}
