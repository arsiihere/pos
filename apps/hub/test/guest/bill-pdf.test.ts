import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { GuestBill } from '../../src/guest/bill';
import { BillPdfs, guestBillDoc, type BillHead } from '../../src/guest/bill-pdf';
import { picturesPdf } from '../../src/print/pdf';

// 02q §3.12: the bill as a PDF.
const HEAD: BillHead = { name: 'Arif Chatkhara', lines: ['Lake City, Lahore'], table: 'Table 7', at: '2026-12-29 21:05', currency: 'PKR', exponent: 2 };
const sum = (mode_id: string, name: string, total: number, tax: number) => ({ mode_id, name, rows: [{ kind: 'items' as const, minor: 240_000, rate_bp: null, modes: [], included: false }, { kind: 'tax' as const, minor: tax, rate_bp: tax / 24, modes: [name], included: false }], total_minor: total, paid_minor: 0, left_minor: total, returned_minor: 0 });
const bill = (o: Partial<GuestBill> = {}): GuestBill => ({
  state: 'open',
  lines: [
    { name: 'Chicken Karahi', options: ['Extra spicy'], units: 1, sale_unit: 'piece', quantity: 1, amount_minor: 232_000, returned_units: 0 },
    { name: 'Naan', options: [], units: 2, sale_unit: 'piece', quantity: 2, amount_minor: 8_000, returned_units: 0 },
    { name: 'Mutton', options: [], units: 1, sale_unit: 'g', quantity: null, amount_minor: null, returned_units: 0 },
  ],
  sums: [sum('cash', 'Cash', 278_400, 38_400), sum('card', 'Card · HBL', 252_000, 12_000)],
  invoices: [],
  fiscal: [],
  by_name: [{ name: 'Sara', minor: 1 }],
  ...o,
});
const text = (b: GuestBill) => guestBillDoc(b, HEAD).blocks.flatMap((x) => ('text' in x ? [x.text.replace(/ {2,}/g, '  ').trim()] : []));

describe('02q §3.12: the bill to keep', () => {
  it('not paid: provisional, a total for each way to pay that differs, no name of a guest', () => {
    const t = text(bill());
    expect(t).toContain('PROVISIONAL - NOT A TAX INVOICE');
    expect(t).toEqual(expect.arrayContaining(['1 Chicken Karahi  2,320', 'Extra spicy', '2 Naan  80', '1 Mutton  after weighing', 'By Cash  Rs 2,784', 'By Card - HBL  Rs 2,520']));
    expect(t.join()).not.toMatch(/Sara|COPY|Invoice/);
  });
  it('paid: a copy, with the invoice and the fiscal number', () => {
    const t = text(bill({ state: 'paid', invoices: ['A000012'], fiscal: ['F-99'], sums: [{ ...sum('cash', 'Cash', 278_400, 38_400), mode_id: null, name: null }] }));
    expect(t).toEqual(expect.arrayContaining(['COPY', 'Invoice  A000012', 'Fiscal no.  F-99', 'TOTAL  Rs 2,784']));
    expect(t.join()).not.toContain('PROVISIONAL');
  });

  it('a file whose parts are where its table says, one page a picture', () => {
    const bits = Uint8Array.from([0b10000000, 0b00000001]);
    const pdf = picturesPdf([{ width: 8, height: 2, bits }, { width: 8, height: 2, bits }]);
    const s = pdf.toString('latin1');
    expect(s).toContain('/Count 2 /Kids [3 0 R 6 0 R]');
    const table = s.slice(Number(/startxref\n(\d+)/.exec(s)![1]));
    expect(table.startsWith('xref\n0 9\n')).toBe(true);
    const offsets = [...table.matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
    expect(offsets.map((at, i) => s.slice(at).startsWith(`${i + 1} 0 obj`))).toEqual(Array(8).fill(true));
    const from = s.indexOf('stream\n', offsets[4]) + 7;
    expect([...inflateSync(pdf.subarray(from, s.indexOf('\nendstream', from)))]).toEqual([...bits]);
  });

  it('the same bill is drawn once; an Urdu name too; small enough for a phone', async () => {
    const pdfs = new BillPdfs();
    const urdu = bill({ lines: [{ name: 'چکن کڑاہی', options: [], units: 1, sale_unit: 'piece', quantity: 1, amount_minor: 232_000, returned_units: 0 }] });
    const [a, b] = [pdfs.of([urdu], HEAD), pdfs.of([urdu], { ...HEAD, at: 'later' })];
    expect(a).toBe(b);
    expect(pdfs.of([bill()], HEAD)).not.toBe(a);
    expect(text(urdu)).toEqual(expect.arrayContaining(['چکن کڑاہی', '1 x  2,320']));
    expect((await a).length).toBeLessThan(120_000);
  });
});
