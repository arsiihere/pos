// ⚠️ 05 v1.0.48 QB-19 (R2-38): kitchen tickets split "CHICKEN KARAHI -" / "FULL" across two lines. ⚠️ 03c v1.0.24 PQ2-3
// (QA2 D2-41, D1-38) replaces QB-19's split: the quantity is on the name's line and the item wraps under itself — the
// quantity is never alone on a line ("4 x"); and (⚠️ 05 v1.0.50 S6, was QB-13's PAID - PACK) food fired by
// the closing payment says PAID.
import { layoutDoc } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import { buildKitchenTicketDoc, PAID, type KitchenTicketInput } from '../../src/print/render/kitchen-ticket';

const base: KitchenTicketInput = {
  bar: 'TABLE 7',
  first: null,
  reprint: false,
  station: 'Karahi',
  fired_text: '2:41 PM',
  ready_by_text: null,
  who: null,
  returns: [],
  items: [{ units: 4, name: 'Chicken Karahi - Full', mods: [] }],
  note: null,
};
const rows = (t: KitchenTicketInput, cols: 32 | 48) => layoutDoc(buildKitchenTicketDoc(t, cols), cols).map((r) => ('text' in r ? String(r.text).trim() : ''));

describe('[03c v1.0.24 PQ2-3] kitchen ticket items: the quantity on the name line, wrapping at a word', () => {
  // ⚠️ 03c v1.0.30 PQ18-26 (QA18-26) narrows PQ2-3: on 80 mm a line past 24 prints double height only (48 per line), so
  // "1 x CHICKEN KARAHI FULL PLATE" is one line; it wraps under itself only past 48
  it('[03c v1.0.24 PQ2-3; v1.0.30 PQ18-26] on 80 mm a long item starts with its quantity, is one tall line up to 48 and wraps under itself past it; never "1 x" alone', () => {
    expect(rows({ ...base, items: [{ units: 1, name: 'Chicken Karahi Full Plate', mods: [] }] }, 48)).toContain('1 x CHICKEN KARAHI FULL PLATE');
    const r = rows({ ...base, items: [{ units: 1, name: 'Chicken Karahi Full Plate With Extra Butter Naan', mods: [] }] }, 48);
    expect(r).toEqual(expect.arrayContaining(['1 x CHICKEN KARAHI FULL PLATE WITH EXTRA BUTTER', 'NAAN']));
    expect(r.indexOf('NAAN')).toBe(r.indexOf('1 x CHICKEN KARAHI FULL PLATE WITH EXTRA BUTTER') + 1);
    expect(r.some((t) => /^\d+ x$/.test(t)), 'the quantity is never alone on a line').toBe(false);
    const four = rows(base, 48);
    expect(four.some((t) => t.startsWith('4 x CHICKEN'))).toBe(true);
    expect(four.some((t) => /^\d+ x$/.test(t))).toBe(false);
  });

  it('[03c v1.0.24 PQ2-3] a short item stays on one line ("6 x NAAN"); 58 mm keeps the quantity on the name line too', () => {
    expect(rows({ ...base, items: [{ units: 6, name: 'Naan', mods: [] }] }, 48)).toContain('6 x NAAN');
    expect(rows(base, 32)).toContain('4 x CHICKEN KARAHI - FULL');
  });

  it('[05 v1.0.50 S6] a ticket fired by the closing payment carries the PAID bar (no more PAID - PACK); an ordinary one does not', () => {
    expect(PAID).toBe('PAID');
    expect(rows({ ...base, paid: true }, 48)).toContain(PAID);
    expect(rows(base, 48)).not.toContain(PAID);
    expect(rows({ ...base, paid: true }, 48).join('\n')).not.toContain('PACK');
  });
});
