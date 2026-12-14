import { describe, expect, it } from 'vitest';
import { buildReport, type ReportInput, type ReportInvoice } from './report.js';

// ⚠️ 05 v1.0.84 QA22-12 (lead ruling 11 Dec): the bills count and the average bill use ONE set — every bill with a paid
// sale invoice of the day, a Rs 0 bill and a bill refunded in full included. DR-0001 read "Bills 11 · Average 1,373"
// (13,730 ÷ 10: the Rs 0 T1 bill left the divisor while the count kept it).

const AT = Date.UTC(2026, 11, 11, 18, 0);

function sale(over: Partial<ReportInvoice> = {}): ReportInvoice {
  return {
    invoice_id: 's1',
    series: 'sale',
    bill_id: 'b1',
    subtotal_minor: 0,
    discount_minor: 0,
    service_charge_minor: 0,
    rounding_minor: 0,
    total_minor: 0,
    taxes: [],
    fiscal_state: 'acked',
    discount: null,
    credit_reason_code: null,
    ...over,
  };
}

function input(invoices: ReportInvoice[]): ReportInput {
  return {
    kind: 'z',
    z_no: 1,
    business_date: '2026-12-11',
    issued_at: AT,
    currency_code: 'PKR',
    invoices,
    takings: [],
    comps: [],
    comp_removals: [],
    voids: [],
    reopens: [],
    full_refunds: [],
    petty: [],
    open_advances: [],
    shifts: [],
    variance_signoffs: [],
    pending_signoffs: [],
    open_bills: [],
    open_bill_flag_minutes: 240,
    carried_over: [],
    brought_forward: [],
    carried_forward: [],
    unit_minor: 100,
  };
}

describe('[05 v1.0.84 QA22-12] bills count and average bill: one set, Rs 0 bills count', () => {
  it('DR-0001: 10 paid bills of Rs 13,730 net and a Rs 0 bill → Bills 11, Average Rs 1,248 (13,730 ÷ 11), never 1,373', () => {
    const paid = Array.from({ length: 10 }, (_, i) => sale({ invoice_id: `s${i}`, bill_id: `b${i}`, total_minor: 137_300 }));
    const r = buildReport(input([...paid, sale({ invoice_id: 'sT1', bill_id: 'bT1', total_minor: 0 })]));
    expect(r.bills).toEqual({ count: 11, average_minor: 124_800 });
  });

  it('a bill refunded in full stays in both (net Rs 0): (300 + 100 − 100) ÷ 2', () => {
    const r = buildReport(
      input([
        sale({ invoice_id: 's1', bill_id: 'b1', total_minor: 300_000 }),
        sale({ invoice_id: 's2', bill_id: 'b2', total_minor: 100_000 }),
        sale({ invoice_id: 'c1', series: 'credit', bill_id: 'b2', total_minor: 100_000, ref_invoice_id: 's2', credit_reason_code: 'cold' }),
      ]),
    );
    expect(r.bills).toEqual({ count: 2, average_minor: 150_000 });
  });
});
