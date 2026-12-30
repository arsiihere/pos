import { describe, expect, it } from 'vitest';
import { ur } from './ur';

// QA P9-14 (the lead's ruling 2026-12-30): one Urdu word for a piece, and the units of the Stock page in Urdu.
describe('[QA P9-14] the units in Urdu', () => {
  it('a piece is "عدد" everywhere', () => {
    expect([ur['quantity.pcs'], ur['owner.item.unit_piece'], ur['item.per_piece'], ur['admin_stock.unit.piece']]).toEqual(['عدد', 'عدد', 'فی عدد', 'عدد']);
    const other = Object.entries(ur).filter(([, text]) => text.split(/[^\p{L}]+/u).includes('نگ'));
    expect(other).toEqual([]);
  });
  it('the Stock page says in what an item is counted', () => {
    expect([ur['admin_stock.unit.g'], ur['admin_stock.unit.ml']]).toEqual(['کلو میں گنا جاتا ہے', 'لیٹر میں گنا جاتا ہے']);
  });
});
