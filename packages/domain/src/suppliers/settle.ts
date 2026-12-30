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
  | 'petty' // 15 v0.3 O-32: a part of the bill joined to petty cash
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
  /** the bill's amount after this line, less what was taken off and joined to petty cash; null = to follow */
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

/** a payment or an advance from before; `picks`: the ticked bills in bill order, each with what it had open then */
interface Money {
  entry_id: string;
  amount: number;
  picks: Array<{ bill: Bill; most: number }>;
}

/** What is open of every bill (`b.open`), before the money that came back is known by entry. Money without a pick: oldest bill first. */
function openNow(order: readonly Bill[], money: readonly Money[], back: number): void {
  let free = -back;
  for (const b of order) {
    b.open = Math.max(b.net, 0);
    free += Math.max(-b.net, 0);
  }
  for (const m of money) {
    let left = m.amount;
    for (const p of m.picks) {
      const amount = Math.min(left, p.most, p.bill.open);
      left -= amount;
      p.bill.open -= amount;
    }
    free += left;
  }
  for (const b of order) {
    if (free <= 0) return;
    const amount = Math.min(free, b.open);
    free -= amount;
    b.open -= amount;
  }
}

/**
 * P-11: worked out anew from all lines at every read. What is open − the advance = the balance, always. A payment with
 * ticked bills pays of each what was open when it was given, as its form showed, and keeps that (KR-19): money that was
 * already on the bill stays there.
 */
export function settleBills(lines: readonly SupplierLine[]): Settled {
  const bills = new Map<string, Bill>();
  const order: Bill[] = []; // by (bill date, as written)
  let money: Money[] = [];
  const backs = new Map<string, SupplierLine>();
  for (const l of lines) {
    if (l.bill_id === null) {
      if (l.kind === 'undone') {
        money = money.filter((m) => m.entry_id !== l.undoes_entry_id);
        backs.delete(l.undoes_entry_id!);
      } else if (l.kind === 'money_back') backs.set(l.entry_id, l);
      else {
        const m: Money = { entry_id: l.entry_id, amount: -l.debt_minor, picks: [] };
        if (l.picks.length > 0) {
          openNow(order, money, [...backs.values()].reduce((sum, b) => sum + b.debt_minor, 0));
          m.picks = order.filter((b) => !b.gone && l.picks.includes(b.id)).map((bill) => ({ bill, most: bill.open }));
        }
        money.push(m);
      }
      continue;
    }
    let b = bills.get(l.bill_id);
    if (b === undefined) {
      b = { id: l.bill_id, date: l.bill_date!, made_by: l.entry_id, net: 0, to_follow: false, gone: false, open: 0 };
      bills.set(l.bill_id, b);
      let at = order.length;
      while (at > 0 && order[at - 1]!.date > b.date) at -= 1;
      order.splice(at, 0, b);
    }
    if (MAKES_BILL.has(l.kind)) {
      b.made_by = l.entry_id;
      b.gone = false;
    }
    if (l.kind === 'moved_out' || (l.kind === 'undone' && l.undoes_entry_id === b.made_by)) b.gone = true;
    b.net += l.debt_minor;
    b.to_follow = l.amount_minor === null && l.settle !== 'petty_cash';
  }

  const free: Array<{ entry_id: string | null; left: number }> = [];
  for (const b of order) {
    b.open = Math.max(b.net, 0);
    if (b.net < 0) free.push({ entry_id: null, left: -b.net });
  }
  const paid: Settled['paid'] = [];
  const pay = (from: { entry_id: string | null; left: number }, b: Bill, most = Infinity) => {
    const amount = Math.min(from.left, b.open, most);
    if (amount <= 0) return;
    from.left -= amount;
    b.open -= amount;
    if (from.entry_id === null) return;
    const same = paid.find((p) => p.entry_id === from.entry_id && p.bill_id === b.id); // a pick and the rest of it on one bill
    if (same === undefined) paid.push({ entry_id: from.entry_id, bill_id: b.id, amount_minor: amount });
    else same.amount_minor += amount;
  };

  let back = 0;
  let backDate = '';
  for (const l of backs.values()) {
    back += l.debt_minor;
    backDate = l.date;
  }
  for (const m of money) {
    const from = { entry_id: m.entry_id, left: m.amount };
    for (const p of m.picks) if (!p.bill.gone) pay(from, p.bill, p.most);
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
  /** what the row is about: the bill's amount; `agreed` and its undo: the balance that was agreed (P-39, D-11) */
  amount_minor: number | null;
  /** the amount of a delivery that came later, shown in the delivery's row */
  written: L | null;
}

/** P-39: the rows of a period, by date, then as written; each balance follows from the row above it. */
export function statementRows<L extends SupplierLine>(lines: readonly L[], from: string, to: string): { before_minor: number; rows: StatementRow<L>[]; after_minor: number } {
  const lateAmount = new Map<L, L>();
  const last = new Map<string, L>();
  const folded = new Set<L>();
  const agreed = new Map(lines.flatMap((l) => (l.kind === 'agreed' ? [[l.entry_id, l.amount_minor] as const] : [])));
  for (const l of lines) {
    if (l.bill_id === null) continue;
    const before = last.get(l.bill_id);
    if (l.kind === 'amount_written' && l.amount_minor !== null && before?.kind === 'delivery' && before.amount_minor === null) {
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
      const amount_minor = agreed.get(line.undoes_entry_id ?? line.entry_id) ?? written?.amount_minor ?? line.amount_minor;
      return { line, debt_minor, balance_minor: balance, amount_minor, written };
    });
  return { before_minor, rows, after_minor: balance };
}
