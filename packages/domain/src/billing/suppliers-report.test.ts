import { describe, expect, it } from 'vitest';
import type { Doc } from '../print.js';
import { buildReportDoc, type ReportDocInput } from './docs.js';

// 14 v0.3 P-46 (05 row M-2): the Z / X SUPPLIERS section; a report without the block prints as before.

const texts = (doc: Doc): string[] => doc.blocks.flatMap((b) => ('text' in b ? b.text.split('\n') : []));
const ctx = { width_cols: 48 as const, currency_exponent: 2, utc_offset_ms: 5 * 3_600_000 };
const ISSUED_AT = Date.UTC(2026, 11, 20, 18, 0);

function report(over: Partial<ReportDocInput> = {}): ReportDocInput {
  return {
    kind: 'z',
    z_no: 7,
    business_date: '2026-12-20',
    issued_at: ISSUED_AT,
    currency_code: 'PKR',
    sales: { invoice_count: 0, gross_minor: 0, discounts: { count: 0, value_minor: 0, by_reason: [], entries: [] }, service_charge_minor: 0, net_minor: 0, taxes: [], rounding_minor: 0, total_minor: 0 },
    credits: { count: 0, value_minor: 0, by_reason: [] },
    net_after_credits_minor: 0,
    payments_by_mode: [],
    comps: { value_minor: 0, voided_minor: 0, removals: { count: 0, value_minor: 0 } },
    voids: [],
    reopens: { count: 0, value_minor: 0, entries: [] },
    petty_cash: [],
    open_advances: [],
    shifts: [],
    variance_signoffs: [],
    pending_signoffs: [],
    takings_by_taker: [],
    full_refunds: { count: 0, value_minor: 0 },
    fiscal: { pending: 0, acked: 0, rejected: 0, not_required: 0 },
    bills: { count: 0, average_minor: 0 },
    open_bills: [],
    carried_over: [],
    brought_forward: [],
    carried_forward: [],
    ...over,
  } as ReportDocInput;
}

const NONE: NonNullable<ReportDocInput['suppliers']> = { counter_minor: 0, counter_back_minor: 0, owner_minor: 0, bank_minor: 0, owner_back_minor: 0, put_right: [], owed_minor: 0, advance_minor: 0, to_follow: 0 };
const flat = (doc: Doc): string => texts(doc).join(' ').replace(/ +/g, ' ');

describe('[14 P-46] the day report SUPPLIERS section', () => {
  it('drawer money, other money and what we owe stand apart; a zero line is left out', () => {
    const t = flat(buildReportDoc(report({ suppliers: { ...NONE, counter_minor: 950_000, owner_minor: 2_200_000, owed_minor: 6_300_000, to_follow: 2, put_right: [{ from_minor: 890_000, to_minor: null }] } }), {}, ctx));
    for (const part of ['SUPPLIERS', 'Paid from the counter (in petty cash) 9,500', 'Paid by the owner (not from the drawer) 22,000', 'We owe now 63,000', 'Bills without an amount 2', '8,900 -> 0']) expect(t).toContain(part);
    for (const part of ['by bank', 'They have money', 'Money back']) expect(t).not.toContain(part);
  });
  it('nobody has a line, or an older report: no section', () => {
    expect(flat(buildReportDoc(report(), {}, ctx))).not.toContain('SUPPLIERS');
  });
});
