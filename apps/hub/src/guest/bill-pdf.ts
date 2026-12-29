import { createHash } from 'node:crypto';
import { currencyText, formatMoney, formatRateBp, isUrduText, kvBlocks, slipMethodName, type Doc, type DocBlock } from '@pos/domain';
import { drawPicture } from '../print/picture.js';
import { picturesPdf } from '../print/pdf.js';
import type { GuestBill } from './bill.js';

// 02q §3.12: the bill to keep, drawn as the slips are, from what the phone may read (M-4) and nothing else.

export interface BillHead {
  name: string;
  /** the owner's address and phone of the receipt */
  lines: string[];
  table: string;
  at: string;
  currency: string;
  exponent: number;
}
const COLS = 48;
const ROW = { items: 'Items', discount: 'Discount', service: 'Service charge', tax: 'Tax', rounding: 'Rounding' } as const;
const center = (text: string, bold = false): DocBlock => ({ text, align: 'center', bold });

export function guestBillDoc(b: GuestBill, h: BillHead): Doc {
  const m = (minor: number) => formatMoney(minor, h.exponent);
  const total = (minor: number) => `${currencyText(h.currency)} ${m(minor)}`;
  const kv = (left: string, right: string, o: Parameters<typeof kvBlocks>[3] = {}) => kvBlocks(left, right, COLS, o);
  // an Urdu name is drawn only on a line of its own
  const dish = (name: string, many: string, amount: string): DocBlock[] => (isUrduText(name) ? [{ text: name }, ...kv(`${many} x`, amount)] : kv(`${many} ${name}`, amount));
  const totals = new Map<number, string[]>();
  for (const s of b.sums) totals.set(s.total_minor, [...(totals.get(s.total_minor) ?? []), slipMethodName(s.name ?? '')]);
  const sum = b.sums[0];
  const blocks: DocBlock[] = [
    ...(h.name === '' ? [] : [{ text: h.name.toUpperCase(), w: 2, h: 2, bold: true, align: 'center' } as const]),
    ...h.lines.map((l) => center(l)),
    { text: b.state === 'paid' ? 'COPY' : 'PROVISIONAL - NOT A TAX INVOICE', bold: true, inverse: true, align: 'center' },
    ...b.invoices.flatMap((n) => kv('Invoice', n, { bold: true })),
    ...b.fiscal.flatMap((n) => kv('Fiscal no.', n)),
    ...kv(h.table, h.at),
    { rule: true },
    ...b.lines.flatMap((l) => [
      ...dish(l.name, l.sale_unit === 'piece' ? String(l.units) : l.quantity === null ? '1' : `${l.quantity / 1000} ${l.sale_unit === 'g' ? 'kg' : 'l'}`, l.amount_minor === null ? 'after weighing' : m(l.amount_minor)),
      ...(l.options.length === 0 ? [] : [{ text: `  ${l.options.join(', ')}` }]),
      ...(l.returned_units === 0 ? [] : [{ text: `  Returned: ${l.returned_units}` }]),
    ]),
    { rule: true },
    ...(sum === undefined || sum.rows.length < 2 ? [] : sum.rows.flatMap((r) => kv(`${ROW[r.kind]}${r.rate_bp === null ? '' : ` ${formatRateBp(r.rate_bp)}`}${r.included ? ' (in the prices)' : ''}${r.kind === 'tax' && totals.size > 1 && r.modes.length > 0 ? ` (${r.modes.map(slipMethodName).join(', ')})` : ''}`, m(r.minor)))),
    ...[...totals].flatMap(([minor, names], i) => kv(totals.size === 1 ? 'TOTAL' : `By ${names.join(' / ')}`, total(minor), i === 0 ? { bold: true, w: 2, h: 2 } : { bold: true })),
    ...(sum === undefined || b.state === 'paid' || sum.paid_minor === 0 ? [] : kv('Already paid', m(sum.paid_minor))),
    ...(sum === undefined || sum.returned_minor === 0 ? [] : kv('Given back', m(sum.returned_minor))),
    { feed: 1 },
    center(b.state === 'paid' ? 'Thank you' : 'Please pay the staff. This is not a receipt.'),
    { feed: 2 },
  ];
  return { width_cols: COLS, blocks, picture: { brand: h.name, initials: null } };
}

const KEPT = 20;
/** One at a time, beside the cashier's work; the same bill asked for again is not drawn again. */
export class BillPdfs {
  private readonly kept = new Map<string, Promise<Buffer>>();
  private last: Promise<unknown> = Promise.resolve();

  of(bills: readonly GuestBill[], head: BillHead): Promise<Buffer> {
    const docs = bills.map((b) => guestBillDoc(b, head));
    // the time on it is that of the first look
    const key = createHash('sha256').update(JSON.stringify([bills, { ...head, at: '' }])).digest('hex');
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
