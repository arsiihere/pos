// 14 v0.3 P-42, T-18: the words of the statement, and that the paper and the text have the same rows
import { describe, expect, it } from 'vitest';
import { statementDoc, statementText, type StatementTextInput, type StatementTextRow } from './paper.js';

const row = (kind: string, date: string, debt_minor: number, balance_minor: number, over: Partial<StatementTextRow> = {}): StatementTextRow => ({ kind, date, debt_minor, balance_minor, amount_minor: null, settle: null, source: null, reason: null, what: null, items: [], undoes: null, ...over });
const S: StatementTextInput = {
  today: '2026-12-28', supplier_name: 'Karim Traders', from: '2026-12-16', to: '2026-12-28', before_minor: -3_500, after_minor: 600,
  rows: [
    row('delivery', '2026-12-16', 14_000, 10_500, { amount_minor: 14_000, items: [{ name: 'Rice' }, { name: 'Sugar' }, { name: 'Rice' }] }),
    row('paid', '2026-12-18', -8_900, 1_600, { source: 'counter' }),
    row('undone', '2026-12-18', 8_900, 10_500, { source: 'counter', undoes: { kind: 'paid' } }),
    row('reduced', '2026-12-20', -1_000, 9_500, { reason: 'sent_back' }),
    row('bill', '2026-12-21', 100, 9_600, { what: 'Gas' }),
    row('delivery', '2026-12-22', 0, 9_600),
    row('paid', '2026-12-23', -9_000, 600, { source: 'bank' }),
  ],
};
const number = (m: number): string => m.toLocaleString('en-US');
const f = (lang: 'en' | 'ur') => ({ lang, number, money: (m: number) => `Rs ${number(m)}` });

describe('[14 P-42] the statement in words', () => {
  it('English, for the clipboard', () => {
    expect(statementText(S, f('en'))).toBe(
      ['Karim Traders', '16 Dec to 28 Dec', 'Balance before: Rs 3,500 advance', '16 Dec Delivery: Rice, Sugar: +14,000', '18 Dec Paid from the counter: -8,900', '18 Dec Undone: Paid from the counter, 8,900 of 18 Dec: +8,900',
        '20 Dec Goods sent back: -1,000', '21 Dec Gas: +100', '22 Dec Delivery (amount to follow): 0', '23 Dec Paid by bank: -9,000', 'Balance, 28 Dec: Rs 600'].join('\n'),
    );
  });
  it('[P-7b, P7-02] already paid from petty cash: no debt, but its amount, on every line of the bill', () => {
    const petty = (kind: string, amount_minor: number | null, over: Partial<StatementTextRow> = {}) => row(kind, '2026-12-22', 0, 0, { settle: 'petty_cash', amount_minor, items: [{ name: 'Salt' }], ...over });
    const said = (lang: 'en' | 'ur', r: StatementTextRow) => statementText({ ...S, rows: [r] }, f(lang)).split('\n')[3];
    expect(said('en', petty('delivery', null))).toBe('22 Dec Delivery: Salt (amount to follow, already paid): 0');
    expect(said('en', petty('delivery', 2_600))).toBe('22 Dec Delivery: Salt (already paid: 2,600): 0');
    expect(said('en', petty('amount_changed', 2_400))).toBe('22 Dec Amount of a delivery corrected (already paid: 2,400): 0');
    expect(said('en', petty('moved_out', 2_400))).toBe('22 Dec Delivery taken off this page (already paid: 2,400): 0');
    expect(said('en', petty('undone', 2_400, { undoes: { kind: 'delivery' } }))).toBe('22 Dec Undone: Delivery, 2,400 of 22 Dec (already paid): 0');
    expect(said('ur', petty('delivery', 2_600))).toBe('22 دسمبر مال آیا: Salt (پیسے دیے جا چکے: \u20662,600\u2069): \u20660\u2069');
  });
  it('[15 O-31; QA P8B-26] a part of an "already paid" bill is joined: the part is named, not the bill alone', () => {
    const said = (lang: 'en' | 'ur', r: StatementTextRow) => statementText({ ...S, rows: [r] }, f(lang)).split('\n')[3];
    const part = (kind: string, joined_minor: number, over: Partial<StatementTextRow> = {}) => row(kind, '2026-12-28', 0, 0, { settle: 'petty_cash', amount_minor: 600, joined_minor, ...over });
    expect(said('en', part('petty', 400))).toBe('28 Dec Paid from petty cash (400 of the bill of 600): 0');
    expect(said('en', part('petty', 600))).toBe('28 Dec Paid from petty cash (already paid: 600): 0');
    expect(said('en', part('undone', 400, { undoes: { kind: 'petty' } }))).toBe('28 Dec Undone: Paid from petty cash, 400 of 28 Dec (already paid): 0');
    expect(said('ur', part('petty', 400))).toContain('\u2066600\u2069 کے بل میں سے \u2066400\u2069');
  });
  it('[15 O-32, O-34] paid from petty cash, undone, and a delivery that is to be paid after all', () => {
    const said = (lang: 'en' | 'ur', r: StatementTextRow) => statementText({ ...S, rows: [r] }, f(lang)).split('\n')[3];
    const at = { settle: 'later', amount_minor: 6_000 };
    expect(said('en', row('petty', '2026-12-28', -4_000, 6_000, at))).toBe('28 Dec Paid from petty cash: -4,000');
    expect(said('ur', row('petty', '2026-12-28', -4_000, 6_000, at))).toBe('28 دسمبر پیٹی کیش سے دیے: \u2066-4,000\u2069');
    expect(said('en', row('undone', '2026-12-28', 4_000, 10_000, { ...at, undoes: { kind: 'petty' } }))).toBe('28 Dec Undone: Paid from petty cash, 4,000 of 28 Dec: +4,000');
    // a delivery that was "already paid": the join only explains it
    expect(said('en', row('petty', '2026-12-28', 0, 0, { settle: 'petty_cash', amount_minor: 2_600 }))).toBe('28 Dec Paid from petty cash (already paid: 2,600): 0');
    expect(said('en', row('undone', '2026-12-28', 0, 0, { settle: 'petty_cash', amount_minor: 2_600, undoes: { kind: 'petty' } }))).toBe('28 Dec Undone: Paid from petty cash, 2,600 of 28 Dec (already paid): 0');
    expect(said('en', row('amount_written', '2026-12-28', 0, 0, { settle: 'later' }))).toBe('28 Dec Not paid from petty cash, pay later (amount to follow): 0');
  });
  it('Urdu: every figure stands apart', () => {
    const lines = statementText(S, f('ur')).split('\n');
    expect(lines[1]).toBe('16 دسمبر سے 28 دسمبر تک');
    expect(lines[2]).toBe('پچھلا باقی: \u2066Rs 3,500\u2069 ایڈوانس');
    expect(lines[4]).toBe('18 دسمبر کاؤنٹر سے دیے: \u2066-8,900\u2069');
  });
  it('the paper has the same rows with the balance after each, and Urdu is a picture', () => {
    const texts = (lang: 'en' | 'ur') => statementDoc(S, f(lang), 48, (t) => t).blocks.flatMap((b) => ('text' in b ? [b.text] : []));
    const en = texts('en');
    for (const line of statementText(S, f('en')).split('\n').slice(3, -1)) expect(en).toContain(line.slice(0, line.lastIndexOf(': ')));
    expect(en).toContain('  -8,900                                Rs 1,600');
    expect(statementDoc(S, f('en'), 48, (t) => t).picture).toBeUndefined();
    expect(statementDoc(S, f('ur'), 48, (t) => t).picture).toBeDefined();
    expect(texts('ur')).toHaveLength(en.length);
  });

  it('[P-40, P-42, 08e P7B-06] the Urdu paper says "advance" in Urdu beside every row, as in the last line', () => {
    const paper = { ...S, rows: S.rows.map((r) => ({ ...r, balance_minor: -8_500 })), after_minor: -8_500 };
    const texts = (lang: 'en' | 'ur') => statementDoc(paper, f(lang), 48, (t) => t).blocks.flatMap((b) => ('text' in b ? [b.text] : []));
    expect(texts('ur').join('\n')).not.toMatch(/advance/i);
    expect(texts('ur').filter((x) => x.includes('Rs 8,500 ایڈوانس'))).toHaveLength(paper.rows.length + 1);
    expect(texts('en').filter((x) => x.endsWith('Rs 8,500 advance'))).toHaveLength(paper.rows.length + 1);
    expect(texts('ur')).toHaveLength(texts('en').length);
  });

  it('[P-42, 08e P7B-07] on the English paper a name, words or goods typed in Urdu are drawn, not left out', () => {
    const latin = (t: string): string => t.replace(/[^\x20-\x7e]/g, '');
    const doc = (over: Partial<StatementTextInput>) => statementDoc({ ...S, ...over }, f('en'), 48, latin);
    const texts = (d: ReturnType<typeof doc>) => d.blocks.flatMap((b) => ('text' in b ? [b.text] : []));
    const named = doc({ supplier_name: 'عمران مرغی والا' });
    expect(texts(named)[0]).toBe('عمران مرغی والا');
    expect(named.picture).toBeDefined();
    const bill = doc({ rows: [row('bill', '2026-12-21', 100, 9_600, { what: 'شاپر بڑے' }), row('delivery', '2026-12-22', 50, 9_650, { amount_minor: 50, items: [{ name: 'Rice' }, { name: 'پیاز' }] })] });
    expect(bill.picture).toBeDefined();
    expect(texts(bill).slice(3, 9)).toEqual(['21 Dec', 'شاپر بڑے', expect.stringContaining('+100'), '22 Dec Delivery:', 'Rice, پیاز', expect.stringContaining('+50')]);
    expect(texts(bill).slice(3).join('')).toContain('Balance, 28 Dec');
    expect(doc({}).picture).toBeUndefined();
  });

  it('[QA P8B-33] on the English paper what stands in brackets after goods named in Urdu has its own line, so the picture cannot turn it round', () => {
    const texts = (r: StatementTextRow) => statementDoc({ ...S, rows: [r] }, f('en'), 48, (t) => t).blocks.flatMap((b) => ('text' in b ? [b.text] : [])).slice(3, 6);
    const goods = { settle: 'petty_cash', items: [{ name: 'پیاز (چھوٹی)' }] };
    expect(texts(row('delivery', '2026-12-28', 0, 0, { ...goods, amount_minor: 600 }))).toEqual(['28 Dec Delivery:', 'پیاز (چھوٹی)', '(already paid: 600)']);
    expect(texts(row('delivery', '2026-12-28', 0, 0, { ...goods, settle: 'later' }))).toEqual(['28 Dec Delivery:', 'پیاز (چھوٹی)', '(amount to follow)']);
  });
  it('[QA P8B-33] a delivery without an amount that was undone: no 0, its amount was to follow', () => {
    const said = (lang: 'en' | 'ur', over: Partial<StatementTextRow>) => statementText({ ...S, rows: [row('undone', '2026-12-28', 0, 0, { undoes: { kind: 'delivery' }, ...over })] }, f(lang)).split('\n')[3];
    expect(said('en', { settle: 'later' })).toBe('28 Dec Undone: Delivery of 28 Dec (amount to follow): 0');
    expect(said('en', { settle: 'petty_cash' })).toBe('28 Dec Undone: Delivery of 28 Dec (amount to follow, already paid): 0');
    expect(said('ur', { settle: 'later' })).toContain('(رقم باقی ہے لکھنی)');
  });
  it('[T-17; P-39, D-11] the agreed line names the amount that was agreed: owed, an advance, 0 and undone; the text ends with it', () => {
    const agreed = (amount_minor: number, over: Partial<StatementTextRow> = {}) => row('agreed', '2026-12-28', 0, 12_700, { amount_minor, ...over });
    const gone = (amount_minor: number) => agreed(amount_minor, { kind: 'undone', undoes: { kind: 'agreed' } });
    const text = (lang: 'en' | 'ur', r: StatementTextRow) => statementText({ ...S, rows: [r] }, f(lang)).split('\n')[3];
    expect(text('en', agreed(12_200))).toBe('28 Dec Agreed up to 28 Dec: Rs 12,200');
    expect(text('en', agreed(-5_000))).toBe('28 Dec Agreed up to 28 Dec: Rs 5,000 advance');
    expect(text('en', agreed(0))).toBe('28 Dec Agreed up to 28 Dec: Rs 0');
    expect(text('en', gone(12_200))).toBe('28 Dec No longer agreed: up to 28 Dec, Rs 12,200');
    expect(text('ur', agreed(12_200))).toBe('28 دسمبر 28 دسمبر تک حساب برابر: \u2066Rs 12,200\u2069');
    expect(text('ur', agreed(-5_000))).toBe('28 دسمبر 28 دسمبر تک حساب برابر: \u2066Rs 5,000\u2069 ایڈوانس');
    expect(text('ur', gone(12_200))).toBe('28 دسمبر 28 دسمبر تک کا حساب برابر، واپس لیا: \u2066Rs 12,200\u2069');
    const paper = (lang: 'en' | 'ur', r: StatementTextRow) => statementDoc({ ...S, rows: [r] }, f(lang), 48, (t) => t).blocks.flatMap((b) => ('text' in b ? [b.text] : [])).slice(3, 5);
    expect(paper('en', agreed(12_200))).toEqual(['28 Dec Agreed up to 28 Dec: Rs 12,200', 'Rs 12,700']);
    // P7B-08: no 0 beside it or beside its undo; the balance after it stays where it stands in every row
    const under = (lang: 'en' | 'ur', cols: 32 | 48, r: StatementTextRow) => statementDoc({ ...S, rows: [r] }, f(lang), cols, (t) => t).blocks.slice(-4)[0];
    for (const r of [agreed(12_200), gone(12_200)]) {
      for (const cols of [32, 48] as const) expect(under('en', cols, r)).toEqual({ text: 'Rs 12,700', bold: true, align: 'right' });
      expect(under('ur', 48, r)).toEqual({ text: 'Rs 12,700', bold: true, align: 'left' });
      expect(under('ur', 48, { ...r, balance_minor: -5_000 })).toEqual({ text: 'باقی: Rs 5,000 ایڈوانس', bold: true });
    }
    expect(under('en', 48, row('delivery', '2026-12-22', 0, 9_600))).toMatchObject({ text: expect.stringMatching(/^ {2}0 +Rs 9,600$/) });
    // on 58 mm the amount stands on its own line, never "Rs" on one and the figure on the next
    const narrow = (r: StatementTextRow) => statementDoc({ ...S, rows: [r] }, f('en'), 32, (t) => t).blocks.flatMap((b) => ('text' in b ? [b.text] : [])).slice(3, 5);
    expect(narrow(agreed(12_200))).toEqual(['28 Dec Agreed up to 28 Dec:', 'Rs 12,200']);
    expect(narrow(gone(-5_000))).toEqual(['28 Dec No longer agreed: up to 28 Dec,', 'Rs 5,000 advance']);
    expect(narrow(agreed(0))[0]).toBe('28 Dec Agreed up to 28 Dec: Rs 0');
    expect(paper('ur', agreed(-5_000))[0]).toBe('28 دسمبر 28 دسمبر تک حساب برابر: Rs 5,000 ایڈوانس');
  });

  it('[P7-22] a day of long ago stands with its year, on the line, in the period and on paper; one of last month never does', () => {
    const old = { ...S, today: '2027-01-05', from: '2006-12-01', to: '2027-01-05', rows: [{ ...S.rows[0]!, date: '2006-12-30' }, { ...S.rows[0]!, date: '2026-12-30' }] };
    const text = statementText(old, f('en')).split('\n');
    expect(text[1]).toBe('1 Dec 2006 to 5 Jan');
    expect(text[3]).toMatch(/^30 Dec 2006 /);
    expect(text[4]).toMatch(/^30 Dec (?!2)/);
    expect(statementText(old, f('ur'))).toContain('30 دسمبر 2006 ');
    expect(statementDoc(old, f('en'), 48, (t) => t).blocks.some((b) => 'text' in b && b.text.startsWith('30 Dec 2006 '))).toBe(true);
  });
});
