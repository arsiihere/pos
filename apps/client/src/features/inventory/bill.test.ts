import { describe, expect, it } from 'vitest';
import { afterChange, amountOf, billView, boxesOf, goodsOfReceipt, lineQty, type BillItem } from './bill';
import type { Line, OpenForm } from './draft';
import { valueAt } from './forms';
import { lastTime, receipt, receiptLine } from './test-fixtures';

// 08 v1.4.8 §8.7 E5-13, E5-14, test #80: the money of a Receive form, without a screen.

const item = (id: string, last: BillItem['last_delivery'] = null): BillItem => ({ stock_item_id: id, name: id, stock_unit: 'g', units: [{ unit_name: 'g', num: '1', den: '1' }, { unit_name: 'kg', num: '1000', den: '1' }], last_delivery: last });
const line = (over: Partial<Line> = {}): Line => ({ stock_item_id: 'A', unit: 'kg', qty: '', pieces: '', price: '', ...over });
const A = item('A', lastTime(700, 1_000));

describe('[08 #80; E5-13] a rate or an amount', () => {
  it('the rate leads: the amount follows the quantity and the unit', () => {
    expect(boxesOf(line({ qty: '20', rate: '720' }), A)).toMatchObject({ rate: '720', price: '14,400' });
    expect(boxesOf(line({ qty: '10.5', rate: '720' }), A).price).toBe('7,560');
    expect(boxesOf(line({ qty: '500', unit: 'g', rate: '0.72' }), A).price).toBe('360');
    expect(amountOf(line({ qty: '3', rate: '33.335' }), A).k).toBe('bad');
    expect(amountOf(line({ qty: '0.333', rate: '10' }), A), 'half a paisa up').toEqual({ k: 'typed', minor: 333n });
  });
  it('the amount leads: the rate follows', () => {
    expect(boxesOf(line({ qty: '20', price: '14,000' }), A)).toMatchObject({ rate: '700', price: '14,000' });
    expect(boxesOf(line({ qty: '150', price: '49,800' }), A).rate).toBe('332');
    expect(boxesOf(line({ qty: '152', price: '49,800' }), A).rate).toBe('327.63');
  });
  it('both empty: last time’s for the unit, exact; no earlier price: nothing', () => {
    expect(boxesOf(line({ qty: '20' }), A)).toEqual({ rate: '', price: '', greyRate: '700', greyPrice: '14,000' });
    expect(boxesOf(line({ qty: '2000', unit: 'g' }), A)).toMatchObject({ greyRate: '0.70', greyPrice: '1,400' });
    expect(boxesOf(line(), A), 'no quantity yet').toMatchObject({ greyRate: '700', greyPrice: '' });
    expect(amountOf(line({ qty: '152' }), item('A', lastTime(49_800, 152_000))), 'no rounding in between').toEqual({ k: 'grey', minor: 4_980_000n });
    expect(boxesOf(line({ qty: '20' }), item('A'))).toEqual({ rate: '', price: '', greyRate: '', greyPrice: '' });
  });
  it('bad numbers name their box; a rate without a quantity waits', () => {
    expect(amountOf(line({ qty: '2', rate: 'x' }), A)).toMatchObject({ k: 'bad', at: 'rate' });
    expect(amountOf(line({ qty: '2', price: '0' }), A)).toEqual({ k: 'bad', at: 'price', why: 'inventory.f.price_zero' });
    expect(amountOf(line({ qty: '200000', rate: '1000' }), A)).toEqual({ k: 'bad', at: 'rate', why: 'inventory.f.too_large' });
    expect(amountOf(line({ rate: '700' }), A).k).toBe('wait');
  });
});

describe('[08 #80; E5-14] the bill', () => {
  const B = item('B', lastTime(100, 1_000));
  const C = item('C');
  const a = line({ qty: '20' });
  const b = line({ stock_item_id: 'B', qty: '10' });
  const see = (lines: Line[], total = '', rounded?: string) => billView({ lines, total, rounded }, [A, B, C]);
  it('one item: no total is asked; a typed total stays', () => {
    expect(see([a])).toMatchObject({ ask: false, state: { k: 'one_grey' } });
    expect(see([{ ...a, price: '14,000' }])).toMatchObject({ ask: false, state: { k: 'idle' } });
    expect(see([a], '14,000')).toMatchObject({ ask: true, state: { k: 'match', rounded: null } });
  });
  it('[15 v0.3 O-18; QA P8B-01] whose rate the grey is: the order\'s, last time\'s, or both', () => {
    const O = { ...A, of_order: true as const };
    expect(billView({ lines: [a] }, [O, B]).greyOf).toBe('order');
    expect(billView({ lines: [a, b] }, [O, B]).greyOf).toBe('both');
    expect(billView({ lines: [{ ...a, rate: '700' }, b] }, [O, B]).greyOf).toBe('last');
  });
  it('no total: the typed sum; grey is not in it', () => {
    expect(see([{ ...a, rate: '700' }, b])).toMatchObject({ ask: true, together: 1_500_000n, state: { k: 'sum', sum: 1_400_000n, grey: true } });
  });
  it('match, different, rounded only for this difference, no rate', () => {
    expect(see([a, b], '15,000').state).toEqual({ k: 'match', rounded: null });
    expect(see([a, b], '15,600').state).toEqual({ k: 'different', diff: 60_000n, canRound: false, grey: true });
    expect(see([a, b], '14,980').state).toEqual({ k: 'different', diff: -2_000n, canRound: true, grey: true });
    expect(see([a, b], '14,980', '-2000').state).toEqual({ k: 'match', rounded: -2_000n });
    expect(see([a, { ...b, qty: '10.1' }], '14,980', '-2000').state, 'another difference').toMatchObject({ k: 'different', canRound: true });
    expect(see([a, line({ stock_item_id: 'C', qty: '2' })], '15,000').state).toEqual({ k: 'no_rate', names: ['C'], sum: 1_400_000n, total: 1_500_000n });
    expect(see([a, b], 'x')).toMatchObject({ total: null, totalBad: 'inventory.count.bad_number', state: { k: 'idle' } });
  });
});

describe('[08 #80; E5-17, E5-18] a form filled from the hub', () => {
  const was = receipt({ bill_total_minor: '1498000', rounded: true, lines: [receiptLine({ qty_num: 185, qty_den: 10, price_total_minor: '1400000', piece_count: 92 }), receiptLine({ line_no: 2, stock_item_id: 'ONION', qty_num: 1, qty_den: 3, qty_stock_units: 333, price_total_minor: '100000' })] });
  it('quantities, pieces, amounts, total, rounding', () => {
    expect(goodsOfReceipt(was)).toEqual({
      supplier: 'Haji',
      total: '14,980',
      rounded: '-2000',
      lines: [
        { stock_item_id: 'BEEF', unit: 'kg', qty: '18.5', pieces: '92', price: '14,000', from: 1 },
        { stock_item_id: 'ONION', unit: 'g', qty: '333', pieces: '', price: '1,000', from: 2 },
      ],
    });
  });
  it('read again: only what the other person changed is replaced', () => {
    const g = goodsOfReceipt(was);
    const typed = { ...g, total: '15,500', lines: [{ ...g.lines[0]!, price: '14,500' }, { ...g.lines[1]!, price: '', rate: '9' }] };
    const now = { ...was, lines: [was.lines[0]!, { ...was.lines[1]!, price_total_minor: '120000' }] };
    const got = afterChange(typed, was, now);
    expect(got.lines.map((l) => [l.price, l.rate ?? ''])).toEqual([['14,500', ''], ['1,200', '']]);
    expect(got.total).toBe('15,500');
    expect(afterChange(typed, was, { ...now, bill_total_minor: '1600000', rounded: false })).toMatchObject({ total: '16,000', rounded: undefined });
  });
});

describe('[08 S1a-8] which change makes a red line go: valueAt', () => {
  const base = line({ qty: '2.5', unit: 'g', price: '450', pieces: '3' });
  const forms = {
    receive: (l: Line): OpenForm => ({ kind: 'receive', supplier: '', lines: [l] }),
    transfer: (l: Line): OpenForm => ({ kind: 'transfer', from: '', lines: [l] }),
    waste: (l: Line): OpenForm => ({ kind: 'waste', stage: 'raw', reason: null, note: '', line: l }),
    undo: (l: Line): OpenForm => ({ kind: 'undo', event_id: 'E', entry_type: 'GoodsReceived', summary: '', note: '', correct: { kind: 'receive', supplier: '', lines: [l] } }),
  };
  it('QA P5-14: the unit put right, in Receive, Transfer in, Waste and a correction', () => {
    for (const [name, form] of Object.entries(forms)) expect(valueAt(form({ ...base, unit: 'kg' }), 'qty.0'), name).not.toBe(valueAt(form(base), 'qty.0'));
  });
  it('a line about money goes with the quantity and the unit it was worked out from; one about the quantity stays while money is typed', () => {
    const at = (l: Partial<Line>, box: string) => valueAt(forms.receive({ ...base, ...l }), box);
    for (const box of ['price.0', 'rate.0']) {
      expect(at({ unit: 'kg' }, box)).not.toBe(at({}, box));
      expect(at({ qty: '3' }, box)).not.toBe(at({}, box));
    }
    expect(at({ price: '500' }, 'qty.0')).toBe(at({}, 'qty.0'));
    expect(at({ unit: 'kg' }, 'pieces.0')).toBe(at({}, 'pieces.0'));
  });
});

it('[15 O-26; QA P8B-44] a row in words: as typed; with bad goods the good, and the bad beside it', () => {
  const row = (over: Partial<Line>) => {
    const q = lineQty({ stock_item_id: 'X', unit: 'kg', qty: '6', pieces: '', price: '', ...over } as Line);
    return [q.qty, q.bad?.replace(/[\u2066-\u2069]/g, '')];
  };
  expect(row({})).toEqual(['6 kg', undefined]);
  expect(row({ bad: { qty: '0', charged: false } })).toEqual(['6 kg', undefined]);
  expect(row({ bad: { qty: '1', charged: true } })).toEqual(['5 kg', '(1 kg bad, sent back)']);
  expect(row({ qty: '6.25', bad: { qty: '1.5', charged: false } })).toEqual(['4.75 kg', '(1.5 kg bad, sent back)']);
});
