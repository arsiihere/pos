// 14 v0.3 §3.2, §3.3, §3.10 (P-8, P-11, P-12, P-39): a supplier's lines, the balance, which bill is paid, and the rows
// of the statement. Pure and browser-safe, one home for the hub, the owner app and the paper.

export type SupplierLineKind =
  | 'opening'
  | 'delivery'
  | 'amount_written'
  | 'amount_changed'
  | 'bill'
  | 'paid'
  | 'reduced'
  | 'money_back'
  | 'advance_before'
  | 'moved_out'
  | 'moved_in'
  | 'agreed'
  | 'undone';

export type SupplierSettle = 'later' | 'counter' | 'owner' | 'petty_cash';

/** P-7, P-7a: one entry of a supplier's page. Lines are never changed; every function here takes them as written. */
export interface SupplierLine {
  line_id: string;
  kind: SupplierLineKind;
  /** what it adds to the balance; below 0 = it lowers the debt */
  debt_minor: number;
  /** the day it is about */
  date: string;
  entry_id: string;
  undoes_entry_id: string | null;
  /** the lines of a bill */
  bill_id: string | null;
  bill_date: string | null;
  settle: SupplierSettle | null;
  /** the bill's amount after this line; null = to follow */
  amount_minor: number | null;
  /** `paid`: the bills it was given for */
  picks: readonly string[];
}

export type SupplierBillState = 'to_follow' | 'open' | 'part_paid' | 'paid' | 'gone';

export interface SettledBill {
  /** null = more money came back than there was (P-11) */
  bill_id: string | null;
  date: string;
  /** what it amounts to after its reductions; null = to follow */
  amount_minor: number | null;
  open_minor: number;
  state: SupplierBillState;
}

export interface Settled {
  /** by (bill date, order written) */
  bills: SettledBill[];
  advance_minor: number;
  /** which entry paid which bill */
  paid: Array<{ entry_id: string; bill_id: string; amount_minor: number }>;
}

/** P-8: the balance is the sum of the lines, nothing else. */
export const balanceOf = (lines: readonly SupplierLine[]): number => lines.reduce((sum, l) => sum + l.debt_minor, 0);

const MAKES_BILL: ReadonlySet<SupplierLineKind> = new Set(['opening', 'delivery', 'bill', 'moved_in']);

interface Bill {
  id: string;
  date: string;
  made_by: string;
  net: number;
  to_follow: boolean;
  gone: boolean;
  open: number;
}

/** P-11: worked out anew from all lines at every read. What is open − the advance = the balance, always. */
export function settleBills(lines: readonly SupplierLine[]): Settled {
  const bills = new Map<string, Bill>();
  const undone = new Set<string>(); // money entries taken back
  for (const l of lines) {
    if (l.bill_id === null) {
      if (l.kind === 'undone') undone.add(l.undoes_entry_id!);
      continue;
    }
    const b = bills.get(l.bill_id) ?? { id: l.bill_id, date: l.bill_date!, made_by: l.entry_id, net: 0, to_follow: false, gone: false, open: 0 };
    bills.set(l.bill_id, b);
    if (MAKES_BILL.has(l.kind)) {
      b.made_by = l.entry_id;
      b.gone = false;
    }
    if (l.kind === 'moved_out' || (l.kind === 'undone' && l.undoes_entry_id === b.made_by)) b.gone = true;
    b.net += l.debt_minor;
    b.to_follow = l.amount_minor === null && l.settle !== 'petty_cash';
  }

  const order = [...bills.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)); // stable: then as written
  const free: Array<{ entry_id: string | null; left: number }> = [];
  for (const b of order) {
    b.open = Math.max(b.net, 0);
    if (b.net < 0) free.push({ entry_id: null, left: -b.net });
  }
  const paid: Settled['paid'] = [];
  const pay = (from: { entry_id: string | null; left: number }, b: Bill) => {
    const amount = Math.min(from.left, b.open);
    if (amount <= 0) return;
    from.left -= amount;
    b.open -= amount;
    if (from.entry_id !== null) paid.push({ entry_id: from.entry_id, bill_id: b.id, amount_minor: amount });
  };

  let back = 0;
  let backDate = '';
  for (const l of lines) {
    if (l.bill_id !== null || l.kind === 'undone' || undone.has(l.entry_id)) continue;
    if (l.kind === 'money_back') {
      back += l.debt_minor;
      backDate = l.date;
      continue;
    }
    const from = { entry_id: l.entry_id, left: -l.debt_minor };
    for (const b of order) if (!b.gone && l.picks.includes(b.id)) pay(from, b);
    free.push(from);
  }
  // money that came back is the money given last
  for (const from of [...free].reverse()) {
    const amount = Math.min(from.left, back);
    from.left -= amount;
    back -= amount;
  }
  for (const from of free) for (const b of order) pay(from, b);

  const out = order.map((b): SettledBill => ({
    bill_id: b.id,
    date: b.date,
    amount_minor: b.to_follow ? null : Math.max(b.net, 0),
    open_minor: b.open,
    state: b.gone ? 'gone' : b.to_follow ? 'to_follow' : b.open === 0 ? 'paid' : b.open < b.net ? 'part_paid' : 'open',
  }));
  if (back > 0) out.push({ bill_id: null, date: backDate, amount_minor: back, open_minor: back, state: 'open' });
  return { bills: out, advance_minor: free.reduce((sum, f) => sum + f.left, 0), paid };
}

export interface Agreed<L extends SupplierLine> {
  /** the last "agreed up to" that stands */
  line: L;
  /** written after it, about its day or an earlier one */
  added: ReadonlySet<L>;
}

/** P-36 – P-38, 7B: what both sides agreed last, and what came onto the page behind it. Lines as written. */
export function agreedOf<L extends SupplierLine>(lines: readonly L[]): Agreed<L> | null {
  const gone = new Set(lines.flatMap((l) => (l.undoes_entry_id === null ? [] : [l.undoes_entry_id])));
  const at = lines.reduce((best, l, i) => (l.kind === 'agreed' && !gone.has(l.entry_id) && (best < 0 || l.date >= lines[best]!.date) ? i : best), -1);
  if (at < 0) return null;
  const line = lines[at]!;
  return { line, added: new Set(lines.slice(at + 1).filter((l) => l.date <= line.date && l.debt_minor !== 0)) };
}

const DAY_MS = 86_400_000;
/** P-12: late from the bill date + N days; an unknown N is never late. */
export function isLate(bill_date: string, late_after_days: number | null, today: string): boolean {
  return late_after_days !== null && Date.parse(`${today}T00:00:00Z`) - Date.parse(`${bill_date}T00:00:00Z`) >= late_after_days * DAY_MS;
}

/** P-1: "late after" as the owner app fills it in. */
export const SUPPLIER_LATE_AFTER = { daily: 2, weekly: 7, monthly: 30 } as const;

export interface StatementRow<L extends SupplierLine> {
  line: L;
  debt_minor: number;
  balance_minor: number;
  /** the amount of a delivery that came later, shown in the delivery's row */
  written: L | null;
}

/** P-39: the rows of a period, by date, then as written; each balance follows from the row above it. */
export function statementRows<L extends SupplierLine>(lines: readonly L[], from: string, to: string): { before_minor: number; rows: StatementRow<L>[]; after_minor: number } {
  const lateAmount = new Map<L, L>();
  const last = new Map<string, L>();
  const folded = new Set<L>();
  for (const l of lines) {
    if (l.bill_id === null) continue;
    const before = last.get(l.bill_id);
    if (l.kind === 'amount_written' && before?.kind === 'delivery' && before.amount_minor === null) {
      lateAmount.set(before, l);
      folded.add(l);
    }
    last.set(l.bill_id, l);
  }
  const before_minor = balanceOf(lines.filter((l) => l.date < from));
  let balance = before_minor;
  const rows = lines
    .filter((l) => l.date >= from && l.date <= to && !folded.has(l))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((line) => {
      const written = lateAmount.get(line) ?? null;
      const debt_minor = line.debt_minor + (written?.debt_minor ?? 0);
      balance += debt_minor;
      return { line, debt_minor, balance_minor: balance, written };
    });
  return { before_minor, rows, after_minor: balance };
}
