// ⚠️ 05 v1.0.48 QB-19 (R2-38): kitchen tickets split "CHICKEN KARAHI -" / "FULL" across two lines. An item wraps at a
// word and its name stays together when it fits one line; and (QB-13) a packed line's ticket says PAID - PACK.
import { layoutDoc } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import { buildKitchenTicketDoc, PAID_PACK, type KitchenTicketInput } from '../../src/print/render/kitchen-ticket';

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

describe('[05 v1.0.48 QB-19, R2-38] kitchen ticket items wrap at a word', () => {
  it('[05 v1.0.48 QB-19, R2-38] "4 x CHICKEN KARAHI - FULL" on 80 mm (2×, 24 per line): the name stays on one line, no dangling "-"', () => {
    const r = rows(base, 48);
    expect(r).toContain('CHICKEN KARAHI - FULL');
    expect(r.some((t) => t.endsWith('-'))).toBe(false);
    expect(r.some((t) => t === 'FULL')).toBe(false);
  });

  it('[05 v1.0.48 QB-19] a short item stays on one line ("6 x NAAN"); 58 mm keeps the name together too', () => {
    expect(rows({ ...base, items: [{ units: 6, name: 'Naan', mods: [] }] }, 48)).toContain('6 x NAAN');
    const r = rows(base, 32);
    expect(r.some((t) => t.includes('CHICKEN KARAHI - FULL'))).toBe(true);
  });

  it('[05 v1.0.48 QB-13, R2-34] a packed ticket carries the PAID - PACK bar; an ordinary one does not', () => {
    expect(rows({ ...base, paid_pack: true }, 48)).toContain(PAID_PACK);
    expect(rows(base, 48)).not.toContain(PAID_PACK);
  });
});
