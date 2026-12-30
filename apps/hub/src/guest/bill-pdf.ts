import { createHash } from 'node:crypto';
import { currencyText, formatMoney, formatRateBp, isUrduText, kvBlocks, mapText, measureSlipText, slipMethodName, wrapSlipText, type Doc, type DocBlock } from '@pos/domain';
import { drawPicture } from '../print/picture.js';
import { picturesPdf } from '../print/pdf.js';
import type { GuestBill } from './bill.js';

// 02q §3.12: the bill to keep, drawn as the slips are, from what the phone may read (M-4) and nothing else.

export interface BillHead {
  name: string;
  /** the owner's address and phone of the receipt */
  lines: string[];
  table: string;
  /** the time of the look */
  at: string;
  currency: string;
  exponent: number;
}
const COLS = 48;
/** the dots `slipSvg` has for a dish's name and its amount, less the space between them */
const NAME_ROOM = 452;
/** Figtree is drawn up to 12 % wider than its 500 in the table of widths */
const DRAWN_WIDER = 1.12;
/** the dots of a line under a name; the small letters are drawn up to 15 % wider */
const UNDER_ROOM = 468 / 1.15;
const ROW = { items: 'Items', discount: 'Discount', service: 'Service charge', tax: 'Tax', rounding: 'Rounding' } as const;
const center = (text: string, bold = false): DocBlock => ({ text, align: 'center', bold });

export function guestBillDoc(b: GuestBill, h: BillHead): Doc {
  const m = (minor: number) => formatMoney(minor, h.exponent);
  const total = (minor: number) => `${currencyText(h.currency)} ${m(minor)}`;
  const kv = (left: string, right: string, o: Parameters<typeof kvBlocks>[3] = {}) => kvBlocks(left, right, COLS, o);
  // one line for the drawing, which breaks a long name itself (QA P8-2): `kvBlocks` would break it for the paper's columns
  const row = (left: string, amount: string, cols = COLS) => ({ text: `${left}${' '.repeat(Math.max(2, cols - left.length - amount.length))}${amount}` });
  const under = (text: string): DocBlock => ({ text: `  ${text}` });
  const dish = (name: string, many: string, amount: string): DocBlock[] => {
    // an Urdu name is drawn only on a line of its own; the feed keeps its strokes off the price above
    if (isUrduText(name)) return [{ feed: 1 }, { text: name }, row(`${many}×`, amount)];
    // the drawing has two lines for a name: what does not fit stands under it, and so does a second line that it would
    // pull up into the first one, against the amount
    const room = NAME_ROOM - measureSlipText(amount, 'mono500', 21);
    const lines = wrapSlipText(mapText(name), 'figtree500', 22, room / DRAWN_WIDER, Infinity);
    const two = lines.slice(0, 2).join(' ');
    const fits = wrapSlipText(two, 'figtree500', 22, room)[0] === lines[0] ? 2 : 1;
    return [row(`${many} ${fits === 2 ? two : lines[0]!}`, amount), ...(lines.length > fits ? [under(lines.slice(fits).join(' '))] : [])];
  };
  /** one line for each amount that differs, with the ways to pay that come to it */
  const each = (of: (s: GuestBill['sums'][number]) => number, all: string, by: string, big: boolean): DocBlock[] => {
    const amounts = new Map<number, string[]>();
    for (const s of b.sums) amounts.set(of(s), [...(amounts.get(of(s)) ?? []), slipMethodName(s.name ?? '')]);
    return [...amounts].flatMap(([minor, names], i) => {
      const label = amounts.size === 1 ? all : `${by} ${names.join(' / ')}`;
      return i === 0 && big ? [{ ...row(label, total(minor), COLS / 2), bold: true, w: 2, h: 2 } as const] : kv(label, total(minor), { bold: true });
    });
  };
  const sum = b.sums[0];
  const several = new Set(b.sums.map((s) => s.total_minor)).size > 1;
  // QA P8-3: paid in part: the big number is what is left
  const part = b.state === 'open' && sum !== undefined && sum.paid_minor > 0;
  const blocks: DocBlock[] = [
    ...(h.name === '' ? [] : [{ text: h.name.toUpperCase(), w: 2, h: 2, bold: true, align: 'center' } as const]),
    ...h.lines.map((l) => center(l)),
    { text: b.state === 'paid' ? 'COPY' : 'PROVISIONAL - NOT A TAX INVOICE', bold: true, inverse: true, align: 'center' },
    ...(b.state === 'paid' ? [...b.invoices.flatMap((n) => kv('Invoice', n, { bold: true })), ...b.fiscal.flatMap((n) => kv('Fiscal no.', n))] : []),
    ...kv(h.table, h.at),
    { rule: true },
    ...b.lines.flatMap((l) => [
      ...dish(l.name, l.sale_unit === 'piece' ? String(l.units) : '1', l.amount_minor === null ? 'after weighing' : m(l.amount_minor)),
      // QA P8-1: the count's column has no room for a weight
      ...(l.sale_unit === 'piece' || l.quantity === null ? [] : [under(`${l.quantity / 1000} ${l.sale_unit === 'g' ? 'kg' : 'l'}`)]),
      // the drawing cuts them after two lines
      ...wrapSlipText(l.options.join(', '), 'figtree400', 17, UNDER_ROOM, Infinity).map(under),
      ...(l.again === true ? [under('Made again, no charge')] : []), // §3.6, as on the page
      ...(l.returned_units === 0 ? [] : [{ text: `  Returned: ${l.returned_units}` }]),
    ]),
    { rule: true },
    ...(sum === undefined || sum.rows.length < 2 ? [] : sum.rows.flatMap((r) => kv(`${ROW[r.kind]}${r.rate_bp === null ? '' : ` ${formatRateBp(r.rate_bp)}`}${r.included ? ' (in the prices)' : ''}${r.kind === 'tax' && several && r.modes.length > 0 ? ` (${r.modes.map(slipMethodName).join(', ')})` : ''}`, m(r.minor)))),
    ...each((x) => x.total_minor, 'TOTAL', 'By', !part),
    ...(part ? [...kv('Already paid', m(sum.paid_minor)), ...each((x) => x.left_minor, 'Left to pay', 'Left by', true)] : []),
    ...(sum === undefined || sum.returned_minor === 0 ? [] : kv('Given back', m(sum.returned_minor))),
    { feed: 1 },
    center(b.state === 'paid' ? 'Thank you' : part && b.sums.every((x) => x.left_minor === 0) ? 'This is not a receipt.' : 'Please pay the staff. This is not a receipt.'),
    { feed: 2 },
  ];
  return { width_cols: COLS, blocks, picture: { brand: h.name, initials: null } };
}

const KEPT = 20;
/** One at a time, beside the cashier's work; the same bill asked for again is not drawn again. */
export class BillPdfs {
  private readonly kept = new Map<string, Promise<Buffer>>();
  private last: Promise<unknown> = Promise.resolve();

  /** `paid_at`: for each bill the time of its invoice, which stays (QA P8-5); null = not paid */
  of(bills: readonly GuestBill[], head: BillHead, paid_at: ReadonlyArray<string | null> = []): Promise<Buffer> {
    const docs = bills.map((b, i) => guestBillDoc(b, { ...head, at: paid_at[i] ?? head.at }));
    // the time on one that is not paid is that of the first look
    const key = createHash('sha256').update(JSON.stringify([bills, { ...head, at: '' }, paid_at])).digest('hex');
    const found = this.kept.get(key);
    if (found !== undefined) return found;
    const made = this.last.then(async () => {
      const pages = [];
      for (const doc of docs) pages.push(await drawPicture(doc));
      return picturesPdf(pages);
    });
    this.last = made.catch(() => this.kept.delete(key));
    this.kept.set(key, made);
    if (this.kept.size > KEPT) this.kept.delete(this.kept.keys().next().value!);
    return made;
  }
}
