import { describe, expect, it } from 'vitest';
import type { ReportDocInput } from '../billing/docs.js';
import { foldOwnerDay, type OwnerInputs, type OwnerInvoiceRow } from './fold.js';

// 07 v0.9.2 §3.2 (A3, T29 fold part): hourly buckets by CLOCK hour of the business date; order type; the open
// session's unrefunded credits. Pure: hand-made inputs; the report carries only what the fold reads.
const H = 3_600_000;
const OFFSET = 5 * H; // a +05:00 hub
const DATE = '2026-12-11';
const day0 = Date.UTC(2026, 11, 11) - OFFSET; // local midnight of the business date
const at = (hour: number, minute = 0) => day0 + hour * H + minute * 60_000;

function report(sales: number, credits: number): ReportDocInput {
  return {
    net_after_credits_minor: sales - credits,
    sales: { service_charge_minor: 0, taxes: [], discounts: { count: 0, value_minor: 0, by_reason: [], entries: [] } },
    credits: { value_minor: credits },
    comps: { value_minor: 0, voided_minor: 0, removals: { count: 0, value_minor: 0 } },
    reopens: { count: 0, value_minor: 0, entries: [] },
    shifts: [],
    bills: { count: 0, average_minor: 0 },
    payments_by_mode: [],
    takings_by_taker: [],
  } as unknown as ReportDocInput;
}

function inputs(invoices: OwnerInvoiceRow[], o: { closed?: boolean } = {}): OwnerInputs {
  const closed = o.closed ?? true;
  const sales = invoices.filter((i) => i.series === 'sale').reduce((n, i) => n + i.total_minor, 0);
  const credits = invoices.filter((i) => i.series === 'credit' && (closed || !i.unrefunded)).reduce((n, i) => n + i.total_minor, 0);
  return {
    branch_id: 'BR_1',
    utc_offset_ms: OFFSET,
    session: { business_day_id: 'D1', business_date: DATE, open_seq: 1, end_seq: null, opened_at: at(9), closed, closed_at: closed ? at(23) : null, z_no: closed ? 1 : null },
    report: report(sales, credits),
    names: { staff: {}, items: {}, stock_items: {}, categories: {}, tables: {}, discount_reasons: {} },
    invoices,
    items: [],
    audit: [],
    waste: [],
    labels: { bills: {}, orders: {}, seatings: {} },
    live: null,
  };
}
const sale = (bill_id: string, t: number, total: number, order_type: OwnerInvoiceRow['order_type'] = 'dine_in'): OwnerInvoiceRow => ({ series: 'sale', bill_id, issued_at: t, total_minor: total, order_type, unrefunded: false });
const credit = (bill_id: string, t: number, total: number, unrefunded = false, order_type: OwnerInvoiceRow['order_type'] = 'dine_in'): OwnerInvoiceRow => ({ series: 'credit', bill_id, issued_at: t, total_minor: total, order_type, unrefunded });

describe('[07 v0.9.2 §3.2, A3; T29 fold] clock-hour buckets', () => {
  it('h = floor((t − day0) / 1 h) with day0 = local midnight (+05:00); a bill counts in the bucket of its sale', () => {
    const doc = foldOwnerDay(inputs([sale('B1', at(9, 5), 1_000), sale('B2', at(9, 59), 2_000), sale('B3', at(14, 41), 4_000)]));
    expect(doc.meta.utc_offset_ms).toBe(OFFSET);
    const hours = doc.sums.money.hours;
    expect(hours).toHaveLength(15);
    expect(hours[9]).toEqual({ sales_minor: 3_000, bills: 2 });
    expect(hours[14]).toEqual({ sales_minor: 4_000, bills: 1 });
    expect(hours.filter((_, h) => h !== 9 && h !== 14).every((b) => b.sales_minor === 0 && b.bills === 0)).toBe(true);
  });

  it('past midnight keeps going (24, 25); before day0 (a clock change) counts in 0; 36 and later go to h_over; Σ = Sales', () => {
    const doc = foldOwnerDay(inputs([sale('B0', day0 - 10 * 60_000, 500), sale('B1', at(24, 10), 1_000), sale('B2', at(25, 30), 2_000), sale('B3', at(35, 59), 3_000), sale('B4', at(36), 4_000), sale('B5', at(40), 5_000)]));
    const { hours, h_over, sales_minor } = doc.sums.money;
    expect(hours).toHaveLength(36);
    expect([hours[0], hours[24], hours[25], hours[35]]).toEqual([{ sales_minor: 500, bills: 1 }, { sales_minor: 1_000, bills: 1 }, { sales_minor: 2_000, bills: 1 }, { sales_minor: 3_000, bills: 1 }]);
    expect(h_over).toEqual({ sales_minor: 9_000, bills: 2 });
    expect(hours.reduce((n, b) => n + b.sales_minor, 0) + h_over.sales_minor).toBe(sales_minor);
  });

  it('a credit counts at its own time, negative; a second sale invoice of a bill (a split) adds no bill', () => {
    const doc = foldOwnerDay(inputs([sale('B1', at(10), 5_000), sale('B1', at(10, 20), 3_000), credit('B1', at(12), 2_000)]));
    const { hours, sales_minor } = doc.sums.money;
    expect(hours[10]).toEqual({ sales_minor: 8_000, bills: 1 });
    expect(hours[12]).toEqual({ sales_minor: -2_000, bills: 0 });
    expect(hours.reduce((n, b) => n + b.sales_minor, 0)).toBe(sales_minor);
  });

  it('order type: sales − credits and bills per type; Σ = Sales', () => {
    const doc = foldOwnerDay(inputs([sale('B1', at(10), 5_000, 'dine_in'), sale('B2', at(11), 3_000, 'takeaway'), sale('B3', at(12), 2_000, 'parking'), credit('B2', at(13), 1_000, false, 'takeaway')]));
    expect(doc.sums.money.order_type).toEqual({ dine_in: { sales_minor: 5_000, bills: 1 }, takeaway: { sales_minor: 2_000, bills: 1 }, parking: { sales_minor: 2_000, bills: 1 }, delivery: { sales_minor: 0, bills: 0 } }); // ⚠️ D-2 (owner 2026-12-21): + delivery
  });

  it('[12 v1.6 (QA) R3-02; owner D-2 2026-12-21] a delivery bill (rider settle) folds: it counts in Sales, Bills, its hour and its own Delivery row', () => {
    const doc = foldOwnerDay(inputs([sale('B1', at(10), 5_000, 'dine_in'), sale('B2', at(11), 1_520, 'delivery'), credit('B2', at(12), 520, false, 'delivery')]));
    const { order_type, hours, sales_minor } = doc.sums.money;
    const bills = hours.reduce((n, b) => n + b.bills, 0);
    expect(order_type).toEqual({ dine_in: { sales_minor: 5_000, bills: 1 }, takeaway: { sales_minor: 0, bills: 0 }, parking: { sales_minor: 0, bills: 0 }, delivery: { sales_minor: 1_000, bills: 1 } }); // D-2: Σ rows = Sales
    expect(hours[11]).toEqual({ sales_minor: 1_520, bills: 1 });
    expect(hours[12]).toEqual({ sales_minor: -520, bills: 0 });
    expect(hours.reduce((n, b) => n + b.sales_minor, 0)).toBe(sales_minor);
    expect([sales_minor, bills]).toEqual([6_000, 2]);
  });

  it('[v0.9.8 §22 Q-21] a sale a reopen undid (undone) adds no bill; the bill counts once, at its next sale if paid again; Σ order-type bills = Σ hour bills = the report\'s bills', () => {
    const undone = (v: OwnerInvoiceRow): OwnerInvoiceRow => ({ ...v, undone: true });
    const doc = foldOwnerDay(
      inputs([
        sale('B1', at(10), 5_000, 'dine_in'),
        undone(sale('B2', at(11), 521, 'takeaway')), // reopened, money given back, never paid again
        credit('B2', at(12), 521, false, 'takeaway'),
        undone(sale('B3', at(11), 3_000, 'parking')), // reopened and paid again at 13:00
        credit('B3', at(12, 30), 3_000, false, 'parking'),
        sale('B3', at(13), 3_200, 'parking'),
      ]),
    );
    const { order_type, hours } = doc.sums.money;
    expect(order_type).toEqual({ dine_in: { sales_minor: 5_000, bills: 1 }, takeaway: { sales_minor: 0, bills: 0 }, parking: { sales_minor: 3_200, bills: 1 }, delivery: { sales_minor: 0, bills: 0 } }); // ⚠️ D-2: + delivery
    expect([hours[10]!.bills, hours[11]!.bills, hours[13]!.bills]).toEqual([1, 0, 1]);
    expect(hours.reduce((n, b) => n + b.bills, 0)).toBe(2);
  });

  it('an open session leaves out an unrefunded credit (as the X) and reports it; a closed one counts every credit', () => {
    const rows = [sale('B1', at(10), 5_000), credit('B1', at(11), 1_500, true)];
    const open = foldOwnerDay(inputs(rows, { closed: false }));
    expect(open.sums.money.unrefunded_credits_minor).toBe(1_500);
    expect(open.sums.money.hours.reduce((n, b) => n + b.sales_minor, 0)).toBe(open.sums.money.sales_minor);
    expect(open.sums.money.sales_minor).toBe(5_000);
    const closed = foldOwnerDay(inputs(rows));
    expect(closed.sums.money.unrefunded_credits_minor).toBe(0);
    expect(closed.sums.money.hours.reduce((n, b) => n + b.sales_minor, 0)).toBe(3_500);
  });

  it('no invoices: no buckets', () => {
    expect(foldOwnerDay(inputs([])).sums.money.hours).toEqual([]);
  });
});

describe('[Q07-1, Q07-9] items_meta', () => {
  it('the hub-read coverage and open units go into sums.items_meta as read; none read → none in the doc', () => {
    const meta = { coverage_bp: 9_250, revenue_minor: 40_000, open_units: 3 };
    expect(foldOwnerDay({ ...inputs([]), items_meta: meta }).sums.items_meta).toEqual(meta);
    expect('items_meta' in foldOwnerDay(inputs([])).sums).toBe(false);
  });
});

describe('[Q07-40] money.taxes = the report\'s tax lines 1:1', () => {
  it('one row per report line, in its order, with payment class, tax code, profile, rate and label; never merged by label', () => {
    const lines = [
      { tax_code: 'GST', label: 'GST 16%', tax_profile_id: 'TC_FOOD', payment_class: 'cash' as const, rate_bp: 1_600, tax_minor: 175_360 },
      { tax_code: 'GST', label: 'GST 16%', tax_profile_id: 'TC_FOOD', payment_class: 'digital' as const, rate_bp: 500, tax_minor: 16_150 },
      { tax_code: 'GST', label: 'Reduced 5%', tax_profile_id: 'TC_RED', payment_class: 'cash' as const, rate_bp: 500, tax_minor: 2_750 },
    ];
    const i = inputs([]);
    const doc = foldOwnerDay({ ...i, report: { ...i.report, sales: { ...i.report.sales, taxes: lines } } as ReportDocInput });
    expect(doc.sums.money.taxes).toEqual(lines.map(({ payment_class, tax_code, tax_profile_id, rate_bp, label, tax_minor }) => ({ payment_class, tax_code, tax_profile_id, rate_bp, label, tax_minor })));
    expect(doc.sums.money.sale_tax_minor).toBe(175_360 + 16_150 + 2_750);
  });
});

// ⚠️ 07 v0.9.13 FB-O1 (05 FB-3, FB-9): the day doc carries the report's by_fiscal split; no authority → absent
describe('[07 v0.9.13 FB-O1] money.fiscal = the report\'s by_fiscal', () => {
  it('copies sent / system only / sent later (gross, tax); a report without by_fiscal → no fiscal field', () => {
    const i = inputs([sale('B1', at(12), 10_000)]);
    const k = (n: number, g: number, t: number) => ({ invoice_count: n, gross_minor: g, tax_minor: t });
    i.report = { ...i.report, sales: { ...i.report.sales, by_fiscal: { authority: 'PRA', sent: k(3, 30_000, 4_800), system_only: k(1, 10_000, 1_600), sent_later: k(1, 5_000, 800) } } };
    expect(foldOwnerDay(i).sums.money.fiscal).toEqual({ authority: 'PRA', sent_gross_minor: 30_000, sent_tax_minor: 4_800, system_only_gross_minor: 10_000, system_only_tax_minor: 1_600, sent_later_gross_minor: 5_000, sent_later_tax_minor: 800 });
    expect('fiscal' in foldOwnerDay(inputs([sale('B1', at(12), 10_000)])).sums.money).toBe(false);
  });
});
