import { describe, expect, it } from 'vitest';
import { agreedOf, balanceOf, isLate, settleBills, statementRows, type SupplierLine } from './settle.js';

// 14 v0.3 P-8, P-11, P-12, P-39; tests T-1, T-2, T-3. Every name, date and amount is invented.
let n = 0;
const line = (kind: SupplierLine['kind'], debt_minor: number, date: string, more: Partial<SupplierLine> = {}): SupplierLine => ({
  line_id: `L${(n += 1)}`, kind, debt_minor, date, entry_id: `E${n}`, undoes_entry_id: null, bill_id: null, bill_date: null, settle: null, amount_minor: null, picks: [], ...more,
});
const bill = (id: string, amount: number | null, date: string, more: Partial<SupplierLine> = {}) =>
  line('delivery', amount ?? 0, date, { entry_id: id, bill_id: id, bill_date: date, settle: 'later', amount_minor: amount, ...more });
const paid = (amount: number, date: string, picks: string[] = [], more: Partial<SupplierLine> = {}) => line('paid', -amount, date, { picks, ...more });
const undo = (of: SupplierLine, more: Partial<SupplierLine> = {}) =>
  line('undone', -of.debt_minor, of.date, { undoes_entry_id: of.entry_id, bill_id: of.bill_id, bill_date: of.bill_date, settle: of.settle, amount_minor: of.bill_id === null ? null : 0, ...more });
const open = (lines: SupplierLine[]) => Object.fromEntries(settleBills(lines).bills.map((b) => [b.bill_id ?? 'back', [b.open_minor, b.state]]));

describe('settleBills (P-11)', () => {
  it('money without a pick pays the oldest bill first, whatever the order they were written in', () => {
    const lines = [bill('B2', 22_000, '2026-12-22'), paid(25_000, '2026-12-23')];
    expect(open(lines)).toEqual({ B2: [0, 'paid'] });
    expect(settleBills(lines).advance_minor).toBe(3_000);
    // an older bill entered later takes the money first
    expect(open([...lines, bill('B1', 20_000, '2026-12-16')])).toEqual({ B1: [0, 'paid'], B2: [17_000, 'part_paid'] });
  });

  it('a pick pays its bill first; the rest of it goes to the oldest', () => {
    const lines = [bill('B1', 20_000, '2026-12-16'), bill('B2', 22_000, '2026-12-20'), paid(25_000, '2026-12-21', ['B2'])];
    expect(open(lines)).toEqual({ B1: [17_000, 'part_paid'], B2: [0, 'paid'] });
    expect(settleBills(lines).paid.map((p) => [p.bill_id, p.amount_minor])).toEqual([['B2', 22_000], ['B1', 3_000]]);
  });

  it('[P7-05] a pick pays what its bill had open then: other money that was already on it stays there', () => {
    // B0 40,000 and 10,000 of B1 are paid by 50,000 without a pick; the form shows B1 25,500, B2 20,000, B3 6,500
    const before = [bill('B0', 40_000, '2026-10-20'), bill('B1', 35_500, '2026-11-01'), bill('B2', 20_000, '2026-11-28'), bill('B3', 6_500, '2026-12-10'), paid(50_000, '2026-12-24')];
    expect(open(before)).toEqual({ B0: [0, 'paid'], B1: [25_500, 'part_paid'], B2: [20_000, 'open'], B3: [6_500, 'open'] });
    const p = paid(28_000, '2026-12-29', ['B3', 'B1']);
    const lines = [...before, p];
    expect(open(lines)).toEqual({ B0: [0, 'paid'], B1: [0, 'paid'], B2: [20_000, 'open'], B3: [4_000, 'part_paid'] });
    expect(settleBills(lines).paid.filter((x) => x.entry_id === p.entry_id).map((x) => [x.bill_id, x.amount_minor])).toEqual([['B1', 25_500], ['B3', 2_500]]);
    // KR-19: the pick keeps its payment, the rest is worked out again: an older bill entered late takes the other money
    expect(open([...lines, bill('A0', 10_000, '2026-10-01')])).toEqual({ A0: [0, 'paid'], B0: [0, 'paid'], B1: [10_000, 'part_paid'], B2: [20_000, 'open'], B3: [4_000, 'part_paid'] });
    // the other money undone: what it had paid is open again, the pick stands
    expect(open([...lines, undo(before[4]!)])).toEqual({ B0: [40_000, 'open'], B1: [10_000, 'part_paid'], B2: [20_000, 'open'], B3: [4_000, 'part_paid'] });
  });

  it('[P7-05] a picked bill to follow again, then written, still has its payment', () => {
    const at = { bill_id: 'B1', bill_date: '2026-12-20', settle: 'later' as const };
    const lines = [bill('B1', 10_000, '2026-12-20'), paid(10_000, '2026-12-20', ['B1']), line('amount_changed', -10_000, '2026-12-20', { ...at, amount_minor: null }), line('amount_written', 10_000, '2026-12-20', { ...at, amount_minor: 10_000 })];
    expect(open([bill('B0', 5_000, '2026-12-01'), ...lines])).toEqual({ B0: [5_000, 'open'], B1: [0, 'paid'] });
  });

  it('[P7-05] a random history: a pick never takes more than its bill had open when it was given', () => {
    let seed = 11;
    const rnd = (max: number) => Math.floor((seed = (seed * 48_271) % 2_147_483_647) / 1_000) % max;
    for (let round = 0; round < 200; round += 1) {
      const lines: SupplierLine[] = [];
      for (let i = 0; i < 20; i += 1) {
        const ids = lines.filter((l) => l.kind === 'delivery').map((l) => l.bill_id!);
        if (ids.length < 2 || rnd(3) === 0) lines.push(bill(`R${round}-${i}`, 1 + rnd(9_000), `2026-12-${String(1 + rnd(28)).padStart(2, '0')}`));
        else {
          const was = settleBills(lines).bills;
          const picks = rnd(2) === 0 ? [] : [ids[rnd(ids.length)]!, ids[rnd(ids.length)]!];
          const p = paid(1 + rnd(9_000), '2026-12-28', picks);
          lines.push(p);
          const now = settleBills(lines);
          const sum = was.filter((b) => picks.includes(b.bill_id!)).reduce((n, b) => n + b.open_minor, 0);
          const got = now.bills.filter((b) => picks.includes(b.bill_id!)).reduce((n, b) => n + b.open_minor, 0);
          // what was paid went to the ticked bills, as far as they were open
          if (picks.length > 0) expect(sum - got).toBeGreaterThanOrEqual(Math.min(sum, -p.debt_minor));
          expect(now.bills.reduce((n, b) => n + b.open_minor, 0) - now.advance_minor).toBe(balanceOf(lines));
        }
      }
    }
  });

  it('an advance is used by the next bill; an undone payment leaves nothing behind', () => {
    const p = paid(5_000, '2026-12-01');
    expect(settleBills([p]).advance_minor).toBe(5_000);
    expect(open([p, bill('B1', 8_000, '2026-12-02')])).toEqual({ B1: [3_000, 'part_paid'] });
    expect(open([p, bill('B1', 8_000, '2026-12-02'), undo(p)])).toEqual({ B1: [8_000, 'open'] });
  });

  it('a paid bill that is reduced frees its money for the others, else it is an advance', () => {
    const lines = [bill('B1', 22_000, '2026-12-20'), paid(22_000, '2026-12-20', ['B1']), line('reduced', -2_200, '2026-12-21', { bill_id: 'B1', bill_date: '2026-12-20', settle: 'later', amount_minor: 22_000 })];
    expect(open(lines)).toEqual({ B1: [0, 'paid'] });
    expect(settleBills(lines).advance_minor).toBe(2_200);
  });

  it('a reduction larger than the later price: what falls below 0 joins the other money', () => {
    const at = { bill_id: 'B1', bill_date: '2026-12-20', settle: 'later' as const };
    const lines = [bill('B1', 10_000, '2026-12-20'), line('reduced', -8_000, '2026-12-20', { ...at, amount_minor: 10_000 }), line('amount_changed', -5_000, '2026-12-20', { ...at, amount_minor: 5_000 })];
    expect(open(lines)).toEqual({ B1: [0, 'paid'] });
    expect(settleBills(lines).advance_minor).toBe(3_000);
  });

  it('an undone delivery is gone and its payment stands as an advance; an undone reduction does not take the bill away', () => {
    const b = bill('B1', 22_000, '2026-12-20');
    const r = line('reduced', -2_000, '2026-12-20', { bill_id: 'B1', bill_date: '2026-12-20', settle: 'later', amount_minor: 22_000 });
    expect(open([b, r, undo(r, { amount_minor: 22_000 })])).toEqual({ B1: [22_000, 'open'] });
    const lines = [b, paid(22_000, '2026-12-20', ['B1']), undo(b)];
    expect(open(lines)).toEqual({ B1: [0, 'gone'] });
    expect(settleBills(lines).advance_minor).toBe(22_000);
  });

  it('money back and then the payment behind it undone: the rest is an open bill of its own', () => {
    const p = paid(5_000, '2026-12-01');
    const back = line('money_back', 5_000, '2026-12-20');
    expect(settleBills([p, back])).toMatchObject({ advance_minor: 0, bills: [] });
    const s = settleBills([p, back, undo(p)]);
    expect(s.bills).toEqual([{ bill_id: null, date: '2026-12-20', amount_minor: 5_000, open_minor: 5_000, state: 'open' }]);
  });

  it('to follow owes nothing and is not paid; its reduction waits; already paid from petty cash never owes', () => {
    const at = { bill_id: 'B1', bill_date: '2026-12-20', settle: 'later' as const };
    const cut = [bill('B1', 10_000, '2026-12-20'), line('reduced', -2_000, '2026-12-20', { ...at, amount_minor: 10_000 }), line('amount_changed', -8_000, '2026-12-20', { ...at, amount_minor: null })];
    expect(open(cut)).toEqual({ B1: [0, 'to_follow'] });
    expect(open([...cut, line('amount_written', 8_000, '2026-12-20', { ...at, amount_minor: 10_000 })])).toEqual({ B1: [8_000, 'open'] });
    expect(open([bill('P1', 2_600, '2026-12-20', { debt_minor: 0, settle: 'petty_cash' })])).toEqual({ P1: [0, 'paid'] });
  });

  it('a bill moved to another supplier is gone here, and its pick with it', () => {
    const lines = [bill('B1', 9_000, '2026-12-20'), paid(9_000, '2026-12-20', ['B1']), line('moved_out', -9_000, '2026-12-20', { bill_id: 'B1', bill_date: '2026-12-20', settle: 'later', amount_minor: 9_000 })];
    expect(open(lines)).toEqual({ B1: [0, 'gone'] });
    expect(settleBills(lines).advance_minor).toBe(9_000);
  });

  it('[15 O-32] joined to petty cash: 10,000 less 4,000 is 6,000 open; undone it is 10,000; more joined than the bill joins the other money', () => {
    const at = { bill_id: 'B1', bill_date: '2026-12-28', settle: 'later' as const };
    const j = line('petty', -4_000, '2026-12-28', { ...at, amount_minor: 6_000 });
    const lines = [bill('B1', 10_000, '2026-12-28'), j];
    expect(balanceOf(lines)).toBe(6_000);
    expect(open(lines)).toEqual({ B1: [6_000, 'open'] });
    expect(settleBills([...lines, paid(6_000, '2026-12-28', ['B1'])]).bills).toMatchObject([{ open_minor: 0, state: 'paid' }]);
    expect(open([...lines, undo(j, { amount_minor: 10_000 })])).toEqual({ B1: [10_000, 'open'] });
    const lower = settleBills([...lines, line('amount_changed', -6_200, '2026-12-28', { ...at, amount_minor: -200 })]);
    expect([lower.bills[0]!.open_minor, lower.advance_minor]).toEqual([0, 200]);
  });

  it('always: what is open less the advance is the balance (random histories)', () => {
    let seed = 7;
    const rnd = (max: number) => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) % max;
    for (let round = 0; round < 400; round += 1) {
      const lines: SupplierLine[] = [];
      for (let i = 0; i < 25; i += 1) {
        const date = `2026-12-${String(1 + rnd(28)).padStart(2, '0')}`;
        const bills = lines.filter((l) => l.kind === 'delivery');
        const some = bills.length === 0 ? null : bills[rnd(bills.length)]!;
        const what = rnd(7);
        if (what < 2 || some === null) lines.push(bill(`R${round}-${i}`, rnd(5) === 0 ? null : 1 + rnd(9_000), date));
        else if (what === 2) lines.push(paid(1 + rnd(12_000), date, rnd(2) === 0 ? [] : [some.bill_id!]));
        else if (what === 3) lines.push(line('reduced', -(1 + rnd(3_000)), date, { bill_id: some.bill_id, bill_date: some.bill_date, settle: 'later', amount_minor: some.amount_minor }));
        else if (what === 6) lines.push(line('petty', -(1 + rnd(3_000)), date, { bill_id: some.bill_id, bill_date: some.bill_date, settle: 'later', amount_minor: some.amount_minor }));
        else if (what === 4) lines.push(line('money_back', 1 + rnd(6_000), date));
        else {
          const money = lines.filter((l) => (l.kind === 'paid' || l.kind === 'money_back') && !lines.some((u) => u.undoes_entry_id === l.entry_id));
          if (money.length > 0) lines.push(undo(money[rnd(money.length)]!));
        }
      }
      const s = settleBills(lines);
      expect(s.bills.reduce((sum, b) => sum + b.open_minor, 0) - s.advance_minor).toBe(balanceOf(lines));
      expect(s.bills.every((b) => b.open_minor >= 0) && s.advance_minor >= 0).toBe(true);
    }
  });
});

describe('late (P-12)', () => {
  it('is late from the bill date + N days', () => {
    expect(isLate('2026-12-16', 7, '2026-12-22')).toBe(false);
    expect(isLate('2026-12-16', 7, '2026-12-23')).toBe(true);
    expect(isLate('2026-12-25', 2, '2026-12-27')).toBe(true);
    expect(isLate('2026-12-15', 30, '2027-01-14')).toBe(true);
    expect(isLate('2026-12-15', 30, '2027-01-13')).toBe(false);
    expect(isLate('2020-01-01', null, '2027-01-13')).toBe(false);
  });
});

describe('statementRows (P-39)', () => {
  const b = bill('B1', null, '2026-12-20');
  const written = line('amount_written', 22_000, '2026-12-20', { bill_id: 'B1', bill_date: '2026-12-20', settle: 'later', amount_minor: 22_000 });
  const p = paid(22_900, '2026-12-28');
  const lines = [bill('B0', 1_000, '2026-11-30'), b, paid(500, '2026-12-20'), written, p, undo(p)];

  it('starts with the balance before, shows a late amount in its delivery\'s row, and every row follows from the one above', () => {
    const s = statementRows(lines, '2026-12-01', '2026-12-31');
    expect(s.before_minor).toBe(1_000);
    expect(s.rows.map((r) => [r.line.kind, r.debt_minor, r.balance_minor])).toEqual([
      ['delivery', 22_000, 23_000],
      ['paid', -500, 22_500],
      ['paid', -22_900, -400],
      ['undone', 22_900, 22_500],
    ]);
    expect(s.rows[0]!.written).toBe(written);
    expect(s.after_minor).toBe(22_500);
    expect(statementRows(lines, '2026-12-01', '2027-12-31').after_minor).toBe(balanceOf(lines));
  });

  it('an amount taken away and written again keeps its own rows', () => {
    const at = { bill_id: 'B1', bill_date: '2026-12-20', settle: 'later' as const };
    const again = [...lines, line('amount_changed', -22_000, '2026-12-20', { ...at, amount_minor: null }), line('amount_written', 21_000, '2026-12-20', { ...at, amount_minor: 21_000 })];
    expect(statementRows(again, '2026-12-01', '2026-12-31').rows.map((r) => r.line.kind)).toEqual(['delivery', 'paid', 'amount_changed', 'amount_written', 'paid', 'undone']);
  });
});

describe('[15 O-34] a delivery that was not paid from petty cash after all', () => {
  const at = { bill_id: 'B1', bill_date: '2026-12-20' };
  const made = (amount_minor: number | null) => bill('B1', amount_minor, '2026-12-20', { debt_minor: 0, settle: 'petty_cash' });
  it('owes from then on, in a row of its own; to follow, the amount that comes later has its own row too', () => {
    const now = [made(10_000), line('amount_written', 10_000, '2026-12-20', { ...at, settle: 'later', amount_minor: 10_000 })];
    expect(settleBills(now).bills).toMatchObject([{ open_minor: 10_000, state: 'open' }]);
    expect(statementRows(now, '2026-12-01', '2026-12-31').rows.map((r) => [r.line.kind, r.debt_minor])).toEqual([['delivery', 0], ['amount_written', 10_000]]);
    const follow = [made(null), line('amount_written', 0, '2026-12-20', { ...at, settle: 'later', amount_minor: null })];
    expect(settleBills(follow).bills).toMatchObject([{ state: 'to_follow' }]);
    const written = [...follow, line('amount_written', 9_000, '2026-12-20', { ...at, settle: 'later', amount_minor: 9_000 })];
    expect(statementRows(written, '2026-12-01', '2026-12-31').rows.map((r) => [r.line.kind, r.debt_minor, r.written])).toEqual([['delivery', 0, null], ['amount_written', 0, null], ['amount_written', 9_000, null]]);
  });
});

describe('agreedOf (P-36 – P-38, 7B)', () => {
  it('[P-39, D-11] the undo of an agreed line carries the amount that was agreed', () => {
    const at = line('agreed', 0, '2026-12-28', { amount_minor: 12_200 });
    const lines = [bill('B1', 12_200, '2026-12-20'), at, undo(at), bill('B2', 500, '2026-12-29')];
    expect(statementRows(lines, '2026-12-01', '2026-12-31').rows.map((r) => r.amount_minor)).toEqual([12_200, 12_200, 12_200, 500]);
  });

  const agreed = (date: string) => line('agreed', 0, date);
  const a = agreed('2026-11-30');
  const b = agreed('2026-12-31');
  const before = [bill('B1', 1_000, '2026-11-20'), a, bill('B2', 500, '2026-12-10'), b];

  it('nothing agreed: null; else the last one that stands, and one taken back gives the one before it', () => {
    expect(agreedOf([before[0]!])).toBeNull();
    expect(agreedOf(before)!.line).toBe(b);
    expect(agreedOf([...before, undo(b)])!.line).toBe(a);
    expect(agreedOf([before[0]!, a, undo(a)])).toBeNull();
  });

  it('what was written after it about its day or earlier is marked; later days and lines of 0 are not', () => {
    const late = bill('B3', 2_200, '2026-12-31');
    const lines = [...before, late, bill('B4', null, '2026-12-01'), bill('B5', 900, '2027-01-01')];
    expect([...agreedOf(lines)!.added]).toEqual([late]);
  });

  it('it is no money: the balance and the bills stay', () => {
    const p = paid(700, '2026-12-11');
    const s = settleBills([...before, p]);
    expect(balanceOf([...before, p])).toBe(800);
    expect(s.advance_minor).toBe(0);
    expect(s.bills.map((x) => x.open_minor)).toEqual([300, 500]);
  });
});
