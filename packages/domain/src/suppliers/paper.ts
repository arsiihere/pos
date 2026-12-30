// 14 v0.3 P-42: a supplier's statement as the words that go to the supplier, on paper and as text, from one home: the
// two can never differ. No name of ours, no note, no reason. Pure.
import type { Doc, DocBlock } from '../print.js';
import { kvBlocks } from '../print-layout.js';
import { isUrduText } from '../slip-svg.js';

export type StatementLang = 'en' | 'ur';

export interface StatementTextRow {
  kind: string;
  date: string;
  debt_minor: number;
  balance_minor: number;
  amount_minor: number | null;
  settle: string | null;
  source: string | null;
  reason: string | null;
  /** a typed bill's own words */
  what: string | null;
  items: ReadonlyArray<{ name: string }>;
  undoes: { kind: string } | null;
  /** of a bill that is "already paid": the part joined to petty cash */
  joined_minor?: number | null | undefined;
}
export interface StatementTextInput {
  /** the branch's day it is written on */
  today: string;
  supplier_name: string;
  from: string;
  to: string;
  before_minor: number;
  after_minor: number;
  rows: readonly StatementTextRow[];
}

const MONTHS: Record<StatementLang, readonly string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  ur: ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'],
};
const DAY_MS = 86_400_000;
/** "14 Dec" / "14 دسمبر"; with its year when the day alone could be read as another year's: 11 months or more from `today` (P7-22) */
export const statementDay = (date: string, lang: StatementLang, today: string): string => {
  const far = Math.abs(Date.parse(today) - Date.parse(date)) >= 330 * DAY_MS;
  return `${Number(date.slice(8, 10))} ${MONTHS[lang][Number(date.slice(5, 7)) - 1]!}${far ? ` ${date.slice(0, 4)}` : ''}`;
};

const WORDS = {
  en: {
    to: (a: string, b: string) => `${a} to ${b}`, before: 'Balance before', left: 'Balance', balance: (d: string) => `Balance, ${d}`, advance: (m: string) => `${m} advance`,
    opening: 'Old bill', advance_before: 'Advance from before', delivery: 'Delivery', bill: 'Bill', counter: 'Paid from the counter', owner: 'Owner paid', bank: 'Paid by bank',
    sent_back: 'Goods sent back', let_off: 'Price let off', money_back: 'Money given back', moved_out: 'Delivery taken off this page', amount_changed: 'Amount of a delivery corrected',
    amount_written: 'Amount of a delivery written', to_follow: 'amount to follow', paid_already: 'already paid', petty: 'Paid from petty cash', of_bill: (part: string, bill: string) => `${part} of the bill of ${bill}`, later_now: 'Not paid from petty cash, pay later', undone: (what: string, m: string, d: string) => `Undone: ${what}, ${m} of ${d}`, undone_none: (what: string, d: string) => `Undone: ${what} of ${d}`, list: ', ',
    agreed: (d: string, m: string) => `Agreed up to ${d}: ${m}`, agreed_undone: (d: string, m: string) => `No longer agreed: up to ${d}, ${m}`,
  },
  ur: {
    to: (a: string, b: string) => `${a} سے ${b} تک`, before: 'پچھلا باقی', left: 'باقی', balance: (d: string) => `باقی، ${d}`, advance: (m: string) => `${m} ایڈوانس`,
    opening: 'پرانا بل', advance_before: 'پچھلا ایڈوانس', delivery: 'مال آیا', bill: 'بل', counter: 'کاؤنٹر سے دیے', owner: 'مالک نے دیے', bank: 'بینک سے دیے',
    sent_back: 'مال واپس گیا', let_off: 'رعایت ملی', money_back: 'پیسے واپس ملے', moved_out: 'ڈیلیوری یہاں سے ہٹائی گئی', amount_changed: 'ڈیلیوری کی رقم درست کی گئی',
    amount_written: 'ڈیلیوری کی رقم لکھی گئی', to_follow: 'رقم باقی ہے لکھنی', paid_already: 'پیسے دیے جا چکے', petty: 'پیٹی کیش سے دیے', of_bill: (part: string, bill: string) => `${bill} کے بل میں سے ${part}`, later_now: 'پیٹی کیش سے نہیں دیے، بعد میں دیں گے', undone: (what: string, m: string, d: string) => `واپس لیا: ${what}، ${d} کے ${m}`, undone_none: (what: string, d: string) => `واپس لیا: ${what}، ${d}`, list: '، ',
    agreed: (d: string, m: string) => `${d} تک حساب برابر: ${m}`, agreed_undone: (d: string, m: string) => `${d} تک کا حساب برابر، واپس لیا: ${m}`,
  },
} as const;

type Words = (typeof WORDS)[StatementLang];
const kindWord = (w: Words, r: Pick<StatementTextRow, 'kind' | 'source' | 'reason' | 'amount_minor'>): string => {
  if (r.kind === 'paid') return w[(r.source ?? 'counter') as 'counter' | 'owner' | 'bank'];
  if (r.kind === 'reduced') return w[(r.reason ?? 'let_off') as 'sent_back' | 'let_off'];
  if (r.kind === 'moved_in') return w.delivery;
  if (r.kind === 'amount_written' && r.amount_minor === null) return w.later_now; // 15 O-34: its amount is still to follow
  return (w as unknown as Record<string, string>)[r.kind] ?? r.kind;
};

/** `agreed`, or its undo */
const isAgreed = (r: StatementTextRow): boolean => r.kind === 'agreed' || (r.kind === 'undone' && r.undoes?.kind === 'agreed');

/** What happened, in words: the screen, the paper and the text say the same. */
export function statementWords(r: StatementTextRow, f: StatementFormat, today: string): string {
  const { lang, number: money } = f;
  const w = WORDS[lang];
  // P-39, D-11: with the balance that was agreed, never the one of now
  if (isAgreed(r)) return w[r.kind === 'agreed' ? 'agreed' : 'agreed_undone'](statementDay(r.date, lang, today), balanceText(r.amount_minor ?? 0, f));
  const petty = r.settle === 'petty_cash'; // P-7b: no debt, so its amount stands in the words
  if (r.kind === 'undone') {
    const amount = petty ? (r.joined_minor ?? r.amount_minor ?? Math.abs(r.debt_minor)) : Math.abs(r.debt_minor);
    const [what, on] = [kindWord(w, { ...r, kind: r.undoes?.kind ?? 'bill' }), statementDay(r.date, lang, today)];
    if (amount === 0 && r.amount_minor === null) return `${w.undone_none(what, on)} (${w.to_follow}${petty ? `${w.list}${w.paid_already}` : ''})`;
    return `${w.undone(what, money(amount), on)}${petty ? ` (${w.paid_already})` : ''}`;
  }
  if (r.kind === 'bill' && r.what !== null) return r.what;
  const goods = r.kind === 'delivery' || r.kind === 'moved_in';
  const names = goods && r.items.length > 0 ? `: ${[...new Set(r.items.map((i) => i.name))].join(w.list)}` : '';
  const paid = r.amount_minor === null ? `${w.to_follow}${w.list}${w.paid_already}` : `${w.paid_already}: ${money(r.amount_minor)}`;
  const part = r.kind === 'petty' && r.joined_minor != null && r.amount_minor !== null && r.joined_minor !== r.amount_minor ? w.of_bill(money(r.joined_minor), money(r.amount_minor)) : paid;
  const more = petty ? ` (${part})` : (goods || r.kind === 'amount_written') && r.amount_minor === null ? ` (${w.to_follow})` : '';
  return `${kindWord(w, r)}${names}${more}`;
}

export interface StatementFormat {
  lang: StatementLang;
  /** digits only: "14,000" */
  number: (minor: number) => string;
  /** with the currency: "Rs 14,000" */
  money: (minor: number) => string;
}

const signed = (minor: number, f: StatementFormat): string => (minor === 0 ? '0' : `${minor > 0 ? '+' : '-'}${f.number(Math.abs(minor))}`);
const balanceText = (minor: number, f: StatementFormat): string => (minor < 0 ? WORDS[f.lang].advance(f.money(-minor)) : f.money(minor));

/** For the clipboard: a figure stands apart, so an Urdu line keeps its order. */
export function statementText(s: StatementTextInput, f: StatementFormat): string {
  const w = WORDS[f.lang];
  const apart = (x: string): string => (f.lang === 'ur' ? `\u2066${x}\u2069` : x);
  const g: StatementFormat = { ...f, number: (m) => apart(f.number(m)), money: (m) => apart(f.money(m)) };
  return [
    s.supplier_name,
    w.to(statementDay(s.from, f.lang, s.today), statementDay(s.to, f.lang, s.today)),
    `${w.before}: ${balanceText(s.before_minor, g)}`,
    ...s.rows.map((r) => `${statementDay(r.date, f.lang, s.today)} ${statementWords(r, g, s.today)}${isAgreed(r) ? '' : `: ${apart(signed(r.debt_minor, f))}`}`),
    `${w.balance(statementDay(s.to, f.lang, s.today))}: ${balanceText(s.after_minor, g)}`,
  ].join('\n');
}

/** On paper each row also has the balance after it. Urdu is drawn as a picture (03c IM-1). */
export function statementDoc(s: StatementTextInput, f: StatementFormat, cols: 32 | 48, printable: (text: string) => string): Doc {
  const w = WORDS[f.lang];
  const ur = f.lang === 'ur';
  // the figures of a line: in Urdu the first one stands on the right
  const figures = (a: string, b: string): DocBlock[] => (ur ? kvBlocks(b, a, cols, { bold: true }) : kvBlocks(`  ${a}`, b, cols, { bold: true }));
  /** P7B-07: a name or words typed in Urdu on the English paper: the paper is drawn, and they stand on a line of their own. 58 mm takes no picture. */
  const drawn = !ur && cols === 48 && [s.supplier_name, ...s.rows.map((r) => statementWords(r, f, s.today))].some(isUrduText);
  const words = (text: string, bold = false): DocBlock => ({ text: ur || (drawn && isUrduText(text)) ? text : printable(text), ...(bold ? { bold: true } : {}) });
  const told = (day: string, said: string): DocBlock[] => {
    if (!drawn || !isUrduText(said)) return [words(`${day} ${said}`)];
    // ours in brackets behind an Urdu name would be drawn from the right, its words turned round (QA P8B-33)
    const more = Math.max(said.lastIndexOf(` (${w.paid_already}`), said.lastIndexOf(` (${w.to_follow}`));
    const [names, rest] = more < 0 ? [said, []] : [said.slice(0, more), [words(said.slice(more + 1))]];
    const at = names.lastIndexOf(': ', names.split('').findIndex(isUrduText));
    return at < 0 ? [words(day), { ...words(names), align: 'right' }, ...rest] : [words(`${day} ${names.slice(0, at + 1)}`), { ...words(names.slice(at + 2)), align: 'right' }, ...rest];
  };
  /** D-11: an agreed line too long for the paper has its amount on a line of its own, never cut in two */
  const line = (r: StatementTextRow): DocBlock[] => {
    const [day, said, amount] = [statementDay(r.date, f.lang, s.today), statementWords(r, f, s.today), balanceText(r.amount_minor ?? 0, f)];
    if (ur || !isAgreed(r) || `${day} ${said}`.length <= cols) return told(day, said);
    return [words(`${day} ${said.slice(0, -amount.length).trimEnd()}`), words(amount)];
  };
  // P7B-06: "advance" is a word, so in Urdu the line is drawn as words, from the right: what moved, then the balance
  const after = (r: StatementTextRow & { balance_minor: number }): DocBlock[] => {
    const [moved, balance] = [signed(r.debt_minor, f), balanceText(r.balance_minor, f)];
    const drawnWords = ur && r.balance_minor < 0;
    if (!isAgreed(r)) return drawnWords ? [words(`${moved}، ${w.left}: ${balance}`, true)] : figures(moved, balance);
    // P7B-08: it moves nothing, so no 0 beside it: the balance alone, on its own side
    return [drawnWords ? words(`${w.left}: ${balance}`, true) : { text: balance, bold: true, align: ur ? 'left' : 'right' }];
  };
  const total = (label: string, minor: number): DocBlock[] => (ur ? [words(`${label}: ${balanceText(minor, f)}`, true)] : kvBlocks(label, balanceText(minor, f), cols, { bold: true }));
  return {
    width_cols: cols,
    blocks: [
      { ...words(s.supplier_name, true), h: 2, ...(drawn && isUrduText(s.supplier_name) ? { align: 'right' as const } : {}) },
      words(w.to(statementDay(s.from, f.lang, s.today), statementDay(s.to, f.lang, s.today))),
      { rule: true },
      ...total(w.before, s.before_minor),
      { rule: true },
      ...s.rows.flatMap((r) => [...line(r), ...after(r)]),
      { rule: true },
      ...total(w.balance(statementDay(s.to, f.lang, s.today)), s.after_minor),
      { cut: true },
    ],
    ...(ur || drawn ? { picture: { brand: '', initials: null, latin_digits: true } } : {}),
  };
}
