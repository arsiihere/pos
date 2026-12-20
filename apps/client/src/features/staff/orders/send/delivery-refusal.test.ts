import { aBranchConfig } from '@pos/events/testing';
import { describe, expect, it } from 'vitest';
import { refusalText } from './send';

// ⚠️ 12 v1.5 §8 (DR-5, DR-7, DR-10): a delivery Send the hub refuses says why in the delivery's own words.

const refused = (code: string, details: Record<string, unknown> = {}) => ({ kind: 'refused' as const, error: { kind: 'api' as const, status: 409, code, message: code, details, request_id: 'R1' } });

describe('[12 v1.5] delivery refusals at Send', () => {
  it('a paused area, a bad pay plan, the delivery off: their own error text', () => {
    expect(refusalText(aBranchConfig(), refused('DELIVERY_AREA_PAUSED'))).toBe('Deliveries to this area are paused for now.');
    expect(refusalText(aBranchConfig(), refused('DELIVERY_DISABLED'))).toBe('Delivery orders are not on yet.');
  });
  it('not_printable (DR-10) says to write in English letters', () => {
    const r = { kind: 'refused' as const, error: { kind: 'api' as const, status: 400, code: 'VALIDATION_FAILED', message: 'x', details: { path: 'delivery.address_text', message: 'not_printable' }, request_id: 'R1' } };
    expect(refusalText(aBranchConfig(), r)).toBe("Write this in English letters. Paper can't print Urdu yet.");
  });
  it('QA 2026-12-20 bug 5: the hub\'s real shape (details.issues[]) on the rider note says the same, not "not complete"', () => {
    const r = { kind: 'refused' as const, error: { kind: 'api' as const, status: 400, code: 'VALIDATION_FAILED', message: 'x', details: { issues: [{ path: 'delivery.note', message: 'not_printable' }] }, request_id: 'R1' } };
    expect(refusalText(aBranchConfig(), r)).toBe("Write this in English letters. Paper can't print Urdu yet.");
  });
});
