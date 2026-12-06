import { describe, expect, it } from 'vitest';
import { refundRateParts } from './refund-rate.js';

const pin = (mode_id: string, amount_minor: number, tax_rate_bp: number | null) => ({ mode_id, direction: 'in' as const, amount_minor, tax_rate_bp });
const pout = (mode_id: string, amount_minor: number, tax_rate_bp: number | null) => ({ mode_id, direction: 'out' as const, amount_minor, tax_rate_bp });

describe('[05 v1.0.41 DB-34] a refund takes the ORIGINAL payment\'s frozen rate', () => {
  it('one original payment → its rate, never the mode\'s current rate', () => {
    expect(refundRateParts([pin('card', 600_00, 500)], 'card', 200_00, 400)).toEqual([{ tax_rate_bp: 500, amount_minor: 200_00 }]);
  });
  it('spread over several original payments of the mode, oldest first, each its own rate', () => {
    const payments = [pin('card', 300_00, 500), pin('cash', 100_00, 1_600), pin('card', 300_00, 400)];
    expect(refundRateParts(payments, 'card', 450_00, 400)).toEqual([
      { tax_rate_bp: 500, amount_minor: 300_00 },
      { tax_rate_bp: 400, amount_minor: 150_00 },
    ]);
  });
  it('earlier refunds of the mode used up the oldest payments first', () => {
    const payments = [pin('card', 300_00, 500), pin('card', 300_00, 400), pout('card', 300_00, 500)];
    expect(refundRateParts(payments, 'card', 100_00, 450)).toEqual([{ tax_rate_bp: 400, amount_minor: 100_00 }]);
  });
  it('the same rate on two payments is one part; an older payment with no stored rate takes the mode\'s current one', () => {
    expect(refundRateParts([pin('card', 100_00, 500), pin('card', 100_00, 500)], 'card', 150_00, 400)).toEqual([{ tax_rate_bp: 500, amount_minor: 150_00 }]);
    expect(refundRateParts([pin('card', 100_00, null)], 'card', 50_00, 400)).toEqual([{ tax_rate_bp: 400, amount_minor: 50_00 }]);
  });
  it('more than the mode took in (or no payment of the mode) → the rest at the mode\'s current rate', () => {
    expect(refundRateParts([pin('card', 100_00, 500)], 'card', 150_00, 400)).toEqual([
      { tax_rate_bp: 500, amount_minor: 100_00 },
      { tax_rate_bp: 400, amount_minor: 50_00 },
    ]);
    expect(refundRateParts([], 'cash', 50_00, 1_600)).toEqual([{ tax_rate_bp: 1_600, amount_minor: 50_00 }]);
  });
});
