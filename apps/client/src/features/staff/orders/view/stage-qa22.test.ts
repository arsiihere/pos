import { describe, expect, it } from 'vitest';
import { setLanguage } from '../../../../i18n';
import type { SeatingLine } from '../contracts';
import { lineStage, servable, stageText } from './stage';

// ⚠️ 02b v1.0.58 DN-B78 (05 v1.0.84 QA22-1, QA22 T9): a line a return closed (`refunded`, the hub's served_refunded)
// reads "Refunded" — never "Sent to kitchen" or "Served · {time}" — and cannot be marked served.

const OFFSET = 5 * 3_600_000;
const AT = Date.UTC(2026, 11, 11, 18, 33);

function line(over: Partial<SeatingLine> = {}): SeatingLine {
  return {
    order_item_id: 'L_HALWA',
    order_id: 'O1',
    parent_order_item_id: null,
    line_kind: 'item',
    item_id: 'I_HALWA',
    deal_id: null,
    name: 'Halwa Puri',
    sale_unit: 'piece',
    quantity: 1,
    units: 1,
    live_units: 1,
    comped_units: 0,
    removed_units: 0,
    voided_units: 0,
    returned_units: 0,
    refundable_minor: 45_000,
    comp_minor: 0,
    comp_voided_minor: 0,
    removed_minor: 0,
    refund_minor: 0,
    line_total_minor: 45_000,
    billed_minor: 45_000,
    return_of: null,
    served_from_zone_id: null,
    zone_served: false,
    added_at: AT - 60_000,
    served_at: null,
    served_source: null,
    is_food: true,
    kitchen_note: null,
    stage: 'added',
    fired: true,
    ...over,
  };
}

describe('[02b v1.0.58 DN-B78] QA22-1: a returned line reads "Refunded" on the tablet', () => {
  it('closed by its return → "Refunded" (muted), not servable; the same line before the return read "Sent to kitchen"', () => {
    setLanguage('en');
    expect(stageText(lineStage(line())!, OFFSET)).toBe('Sent to kitchen');
    const refunded = line({ served_at: AT, served_source: 'estimated', stage: 'served', refunded: true });
    const s = lineStage(refunded)!;
    expect(stageText(s, OFFSET)).toBe('Refunded');
    expect(s.tone).toBe('mute');
    expect(servable(refunded)).toBe(false);
  });

  it('out of the engine too (a closed day), and in Urdu', () => {
    const refunded = line({ served_at: AT, served_source: 'estimated', stage: 'out_of_engine', refunded: true });
    setLanguage('ur');
    expect(stageText(lineStage(refunded)!, OFFSET)).toBe('رقم واپس');
    setLanguage('en');
    expect(stageText(lineStage(refunded)!, OFFSET)).toBe('Refunded');
  });

  it('an estimated serve with no return still reads "Served · {time}"', () => {
    setLanguage('en');
    expect(stageText(lineStage(line({ served_at: AT, served_source: 'estimated', stage: 'served' }))!, OFFSET)).toMatch(/^Served · /);
  });
});
