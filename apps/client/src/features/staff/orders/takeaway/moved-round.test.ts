import { describe, expect, it } from 'vitest';
import { createLiveBus } from '../../shell/live';
import { createTokenBook, summaryOf } from './book';

// 21 §4: the takeaway book when a round's dishes go elsewhere, or come.
const bookWith = () => {
  const live = createLiveBus();
  const book = createTokenBook(live);
  let seq = 0;
  const say = (event_type: string, payload: object) => live.frame({ type: 'event', seq: ++seq, event: { event_id: `E${seq}`, event_type, schema_version: 1, payload } } as never);
  say('OrderPlaced', { order_id: 'A', order_type: 'takeaway', token: 5, business_date: '2027-01-02' });
  say('ItemAdded', { order_id: 'A', order_item_id: 'L1', name: 'Naan', sale_unit: 'piece', quantity: 4 });
  say('ItemAdded', { order_id: 'A', order_item_id: 'L2', name: 'Karahi', sale_unit: 'piece', quantity: 1 });
  return { book, say };
};
const to = (order_type: string, token: number | null) => ({ order_type, token, business_date: '2027-01-02', adds_to_order_id: null });

describe('[21 §4] the takeaway book and a moved round', () => {
  it('two of four go to a new token: both tokens say what they have', () => {
    const { book, say } = bookWith();
    say('OrderLinesMoved', { order_id: 'B', from_order_id: 'A', order: to('takeaway', 6), lines: [{ order_item_id: 'L1', from_units: 4, units: 2, new_order_item_id: 'L9' }] });
    expect(summaryOf(book.get('A')!)).toBe('2× Naan · Karahi');
    expect(summaryOf(book.get('B')!)).toBe('2× Naan');
    expect(book.get('B')!.token).toBe(6);
    say('ItemServed', { order_item_ids: ['L9'] });
    expect(book.get('B')!.lines.get('L9')!.served).toBe(true);
    expect(book.get('A')!.lines.get('L1')!.served).toBe(false);
  });

  it('all go to a table: nothing of it is left to hand over, and the table is no token', () => {
    const { book, say } = bookWith();
    say('OrderLinesMoved', { order_id: 'B', from_order_id: 'A', order: to('dine_in', null), lines: [{ order_item_id: 'L1', from_units: 4, units: 4 }, { order_item_id: 'L2', from_units: 1, units: 1 }] });
    say('OrderEmptied', { order_id: 'A', to_order_id: 'B' });
    expect(book.get('A')).toMatchObject({ cancelled: true });
    expect(book.get('A')!.lines.size).toBe(0);
    expect(book.get('B')).toBeUndefined();
  });

  it('dishes come from a table: the round says nothing of its own, so the open-orders row speaks', () => {
    const { book, say } = bookWith();
    say('OrderLinesMoved', { order_id: 'B', from_order_id: 'T', order: to('takeaway', 7), lines: [{ order_item_id: 'X1', from_units: 1, units: 1 }] });
    expect(book.get('B')).toMatchObject({ token: 7 });
    expect(summaryOf(book.get('B')!)).toBe('');
  });
});
