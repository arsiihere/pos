import { inflateSync } from 'node:zlib';
import { measureSlipText, slipSvg } from '@pos/domain';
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
    expect(text(urdu)).toEqual(expect.arrayContaining(['چکن کڑاہی', '1×  2,320']));
    expect((await a).length).toBeLessThan(120_000);
  });

  const one = (o: Partial<GuestBill['lines'][number]>) => bill({ lines: [{ name: 'Fish (per kg)', options: [], units: 1, sale_unit: 'piece', quantity: 1, amount_minor: 405_000, returned_units: 0, ...o }] });
  /** what is drawn, line by line: [x, the text] */
  const drawn = (b: GuestBill) => [...slipSvg(guestBillDoc(b, HEAD), () => [], () => ({ dx: 0, width: 30 })).svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*font-size="([\d.]+)"[^>]*>([^<]*)</g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]), size: Number(m[3]), t: m[4]! }));

  it('QA P8-1: a weight never lies on the name: it stands on its own line under it', () => {
    for (const [sale_unit, quantity, said] of [['g', 1250, '1.25 kg'], ['g', 12_500, '12.5 kg'], ['ml', 750, '0.75 l']] as const) {
      const all = drawn(one({ sale_unit, quantity, options: ['Extra chutney'] }));
      const name = all.find((d) => d.t === 'Fish (per kg)')!;
      expect(all.filter((d) => d.y === name.y).map((d) => d.t)).toEqual(['1×', 'Fish (per kg)', '4,050']);
      const weight = all.find((d) => d.t === said)!;
      expect(weight.x).toBe(name.x);
      expect(weight.y).toBeGreaterThan(name.y);
      expect(all.map((d) => d.t)).toContain('Extra chutney');
    }
  });

  it('QA P8-2: an Urdu name keeps clear of the price above, and its price line says how many once', () => {
    const blocks = guestBillDoc(bill({ lines: [...one({}).lines, ...one({ name: 'چکن کڑاہی' }).lines] }), HEAD).blocks;
    const at = blocks.findIndex((x) => 'text' in x && x.text === 'چکن کڑاہی');
    expect(blocks[at - 1]).toEqual({ feed: 1 });
    expect(drawn(one({ name: 'چکن کڑاہی' })).map((d) => d.t)).toEqual(expect.arrayContaining(['1×', '4,050']));
    expect(drawn(one({ name: 'چکن کڑاہی' })).map((d) => d.t)).not.toContain('x');
  });

  it('QA P8-2: a long name looks as every other dish does, and none of it is cut', () => {
    for (const name of ['Slow cooked mutton shank, bone marrow, whole spices, 2 naans', 'MUTTON WWWWW MMMMM WWWWW MMMMM WWWWW MMMMM WWWWW MMMMM WWWWW'])
      for (const amount_minor of [225_000, null]) {
        const all = drawn(one({ name, amount_minor }));
        const count = all.find((d) => d.t === '1×')!;
        const first = all.find((d) => d.y === count.y && name.startsWith(d.t))!;
        expect(first.size).toBe(22);
        const rest = all.filter((d) => d.x === first.x && d.y >= first.y);
        expect(rest.map((d) => d.t).join(' ')).toBe(name);
        // the font is drawn up to 12 % wider than the table of widths says
        const amount = amount_minor === null ? 'after weighing' : '2,250';
        expect(first.x + measureSlipText(first.t, 'figtree500', 22) * 1.12).toBeLessThan(548 - measureSlipText(amount, 'mono500', 21));
      }
  });

  it('QA P8-3: paid in part: what is left is the big number, each way to pay; no invoice number before Paid', () => {
    const part = (paid: number) => ({ invoices: ['A000012'], fiscal: ['F-99'], sums: [sum('cash', 'Cash', 278_400, 38_400), sum('card', 'Card', 252_000, 12_000)].map((x) => ({ ...x, paid_minor: paid, left_minor: Math.max(0, x.total_minor - paid) })) });
    const t = text(bill(part(100_000)));
    expect(t.join()).not.toMatch(/Invoice|A000012|F-99/);
    const from = t.indexOf('By Cash  Rs 2,784');
    expect(t.slice(from)).toEqual(['By Cash  Rs 2,784', 'By Card  Rs 2,520', 'Already paid  1,000', 'Left by Cash  Rs 1,784', 'Left by Card  Rs 1,520', 'Please pay the staff. This is not a receipt.']);
    const big = (b: GuestBill) => guestBillDoc(b, HEAD).blocks.flatMap((x) => ('text' in x && x.w === 2 && x.align !== 'center' ? [x.text.replace(/ {2,}/g, '  ').trim()] : []));
    expect(big(bill(part(100_000)))).toEqual(['Left by Cash  Rs 1,784']);
    expect(big(bill())).toEqual(['By Cash  Rs 2,784']);
    // opened again after a return: all of it is paid
    const none = text(bill(part(300_000)));
    expect(none.slice(-2)).toEqual(['Left to pay  Rs 0', 'This is not a receipt.']);
  });

  it('QA P8-5: a paid bill has the time of its invoice, also when it is drawn anew; one that is not paid the time of the look', async () => {
    const paid = bill({ state: 'paid', invoices: ['A000012'] });
    const drawnAt = (at: string) => new BillPdfs().of([paid], { ...HEAD, at }, ['2026-12-29 20:58']);
    expect(await drawnAt('2026-12-29 21:05')).toEqual(await drawnAt('2026-12-29 22:40'));
    expect(await drawnAt('2026-12-29 21:05')).toEqual(await new BillPdfs().of([paid], { ...HEAD, at: '2026-12-29 20:58' }));
    expect(await new BillPdfs().of([bill()], HEAD, [null])).toEqual(await new BillPdfs().of([bill()], HEAD));
  });

  it('QA P8-8: all of a big deal is named, on as many lines as it needs', () => {
    const options = ['1 Chicken Karahi Full (Hot)', '4 Roghni Naan', '2 Seekh Kabab (Extra chutney)', '2 Raita', '1 Chicken Biryani (Leg)', '4 Soft drink', '1 Kheer', '2 Gulab Jamun'];
    const all = drawn(one({ name: 'Family deal', options }));
    const name = all.find((d) => d.t === 'Family deal')!;
    const under = all.filter((d) => d.x === name.x && d.y > name.y);
    expect(under.map((d) => d.t).join(' ')).toBe(options.join(', '));
    for (const d of under) expect(d.x + measureSlipText(d.t, 'figtree400', 17) * 1.15).toBeLessThanOrEqual(549);
  });

  it('QA P6-14: a dish made again says that it costs nothing, as the page does', () => {
    const t = drawn(one({ name: 'Naan', amount_minor: 0, again: true })).map((d) => d.t);
    expect(t).toContain('Made again, no charge');
    expect(drawn(one({ name: 'Naan' })).map((d) => d.t)).not.toContain('Made again, no charge');
  });
});
