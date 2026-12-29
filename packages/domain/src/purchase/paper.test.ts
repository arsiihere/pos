import { describe, expect, it } from 'vitest';
import { orderDoc, orderQty, orderText, type OrderTextInput } from './paper.js';

// 15 v0.3 O-17 (T-9)
const order: OrderTextInput = {
  shop: 'Your restaurant', order_no: 41, supplier_name: 'Karim Traders', due_date: '2026-12-29', replaces: '4:02 PM',
  lines: [{ name: 'Chicken', stock_unit: 'g', qty: 12_000, pack_qty: null, rate_minor: 1_700 }, { name: 'Tissue', stock_unit: 'piece', qty: 20, pack_qty: 10, rate_minor: null }],
};
const f = (lang: 'en' | 'ur') => ({ lang, number: (n: number) => n.toLocaleString('en-US'), money: (n: number) => `Rs ${n.toLocaleString('en-US')}` });
const paper = (lang: 'en' | 'ur', cols: 32 | 48) => orderDoc(order, f(lang), cols, (x) => x);
const texts = (d: ReturnType<typeof paper>) => d.blocks.map((b) => ('text' in b ? b.text : '-'));

describe('orderText, orderDoc [15 O-17, T-9]', () => {
  it('English, as in the approved picture', () => {
    expect(orderText(order, f('en'))).toBe('Your restaurant\nOrder 41\nNeeded on: Tuesday 29 Dec\n\nChicken: 12 kg, Rs 1,700 per kg\nTissue: 2 packs (20 pcs)\n\nTotal Rs 20,400 + 1 item without a rate\nReplaces the order of 4:02 PM');
  });
  it('Urdu: the same lines, a figure kept apart', () => {
    expect(orderText(order, f('ur')).replace(/[\u2066-\u2069\u200f]/g, '')).toBe('Your restaurant\nآرڈر 41\nکب چاہیے: منگل 29 دسمبر\n\nChicken: 12 کلو، Rs 1,700 فی کلو\nTissue: 2 پیکٹ (20 عدد)\n\nٹوٹل Rs 20,400 + 1 آئٹم کا ریٹ نہیں\n4:02 PM والے آرڈر کی جگہ');
  });
  it('[QA P8A-04] Urdu in a box that runs left to right: every line is held right to left, a name typed in Latin letters apart from its amount', () => {
    const [shop, no, needed, blank, chicken] = orderText(order, f('ur')).split('\n');
    expect(blank).toBe('');
    for (const l of [shop, no, needed, chicken]) expect(l).toMatch(/^\u200f\u2067.*\u2069$/);
    expect(chicken).toBe('\u200f\u2067\u2068Chicken\u2069: \u206712 کلو\u2069، \u2067\u2066Rs 1,700\u2069 فی کلو\u2069\u2069');
    expect(orderText(order, f('en'))).not.toMatch(/[\u2066-\u2069\u200f]/);
  });
  it('[QA P8A-03] it replaces an order of another day: that day stands before the time', () => {
    const old = { ...order, replaces_date: '2026-12-28' };
    expect(orderText(old, f('en'))).toContain('Replaces the order of 28 Dec, 4:02 PM');
    expect(orderText(old, f('ur')).replace(/[\u2066-\u2069\u200f]/g, '')).toContain('28 دسمبر، 4:02 PM والے آرڈر کی جگہ');
    expect(texts(orderDoc(old, f('en'), 32, (x) => x)).join(' ')).toContain('28 Dec, 4:02 PM');
  });
  it('no rate at all: no total and no 0; nothing replaced: no such line; no restaurant name set: none', () => {
    const plain = { ...order, shop: '', replaces: null, lines: [order.lines[1]!] };
    expect(orderText(plain, f('en'))).toBe('Order 41\nNeeded on: Tuesday 29 Dec\n\nTissue: 2 packs (20 pcs)');
    expect(texts(orderDoc(plain, f('en'), 48, (x) => x)).join('\n')).not.toMatch(/Total|rate|Rs/);
  });
  it('80 and 58 mm: every row fits; Urdu is a picture', () => {
    for (const cols of [48, 32] as const) for (const t of texts(paper('en', cols))) expect(t.length).toBeLessThanOrEqual(cols);
    expect(texts(paper('en', 48))).toEqual(['Your restaurant', 'Order 41', 'Karim Traders', 'Needed on: Tuesday 29 Dec', '-', expect.stringMatching(/^Chicken +12 kg$/), 'Rs 1,700 per kg', expect.stringMatching(/^Tissue +2 packs \(20 pcs\)$/), '-', expect.stringMatching(/^Total +Rs 20,400$/), '+ 1 item without a rate', 'Replaces the order of 4:02 PM', '-']);
    expect(paper('en', 48).picture).toBeUndefined();
    expect(paper('ur', 48).picture).toBeDefined();
  });
  it('[14 P-42, P7B-07] a name typed in Urdu is drawn on the English paper of 80 mm, on a line of its own; 58 mm takes no picture', () => {
    const urdu = { ...order, supplier_name: 'کریم مرغی والا', lines: [{ ...order.lines[0]!, name: 'مرغی' }, order.lines[1]!] };
    const latin = (t: string): string => t.replace(/[^\x20-\x7e]/g, '');
    const doc = orderDoc(urdu, f('en'), 48, latin);
    expect(doc.picture).toBeDefined();
    expect(texts(doc).slice(2, 9)).toEqual(['کریم مرغی والا', 'Needed on: Tuesday 29 Dec', '-', 'مرغی', expect.stringMatching(/^ +12 kg$/), 'Rs 1,700 per kg', expect.stringMatching(/^Tissue +2 packs/)]);
    expect(orderDoc(urdu, f('en'), 32, latin).picture).toBeUndefined();
    expect(texts(orderDoc(urdu, f('en'), 32, latin)).join('')).not.toMatch(/[\u0600-\u06ff]/);
  });
  it('amounts: grams below a kilo, thousandths, a part of a pack is loose', () => {
    const q = (stock_unit: 'g' | 'ml' | 'piece', qty: number, pack_qty: number | null = null) => orderQty({ stock_unit, qty, pack_qty }, 'en');
    expect([q('g', 250), q('g', 1_250), q('ml', 500), q('ml', 2_000), q('piece', 1_200), q('g', 12_000, 5_000), q('g', 5_000, 5_000)]).toEqual(['250 g', '1.25 kg', '500 ml', '2 litre', '1,200 pcs', '12 kg', '1 pack (5 kg)']);
  });
});
