import { describe, expect, it } from 'vitest';
import type { Doc } from '../print.js';
import {
  buildCheckBillDoc,
  buildCreditNoteDoc,
  buildReceiptDoc,
  buildReportDoc,
  buildShiftReportDoc,
  type CheckBillDocInput,
  type DocContext,
  type ReceiptDocInput,
  type ReportDocInput,
  type ShiftReportDocInput,
} from './docs.js';
import type { FiscalSaleInvoiceFields, FiscalSnapshot } from './fiscal-snapshot.js';
import { paperKindOf, paperProblems, type PaperKind } from './paper-check.js';
import { shiftCashLines } from './shift-cash.js';
import { reportRoundingShown } from './docs.js';
import { renderText } from '../print-render.js';

// ⚠️ 05 v1.0.71 QA13-11 (lead 2026-12-08, binding): THE PAPER GUARD — every printed money document (receipt, check
// bill, credit note, shift report, X / Today so far, Z / day report) adds up to its own totals, read off the paper.
// The golden fixtures: the golden slips' money (apps/hub/test/print/slips-golden.test.ts runs the same guard over the
// golden inputs themselves) and QA13's own day — Sana's shift with change given, Ali's with a cash give-back.

const AT = Date.UTC(2026, 11, 8, 7, 0);
const PKT = 5 * 3_600_000;
const ctx = (width_cols: 32 | 48): DocContext => ({
  width_cols,
  currency_exponent: 2,
  utc_offset_ms: PKT,
  branch_name: 'QA Desi Restaurant',
  template: { header_lines: ['{branch_name}'], footer_lines: ['Thank you'], show: { tax_reg_no: true, address: false, phone: false, cashier: true, order_no: true, bill_no: true }, address: null, phone: null },
});

const fiscal: FiscalSnapshot = {
  adapter_key: 'none',
  pos_id: null,
  required: false,
  capabilities: { ordering: 'none', credit: true },
  credit_support: 'credit_invoice',
  rounding: { step_minor: 100, mode: 'nearest', applies_to: 'cash' },
  receipt: { fiscal_number_label: null, tax_reg_labels: [], show_qr: false, qr_url_template: null, buyer_id_on_receipt: false },
  seller_registrations: [],
  payment_codes: [],
};

// QA13 T2 (QAS000003): items 1,650 + service charge 83 (5 %) + cash tax 16 % 277.28, rounding −0.28 → Rs 2,010
const lines = [
  { order_item_id: 'a', item_id: 'karahi', name: 'White Karahi Half', units: 1, unit_price_minor: 145_000, base_minor: 145_000, discount_minor: 0, tax_profile_id: 'tp', fiscal_category: 'restaurant_service', taxes: [] },
  { order_item_id: 'b', item_id: 'naan', name: 'Naan', units: 5, unit_price_minor: 4_000, base_minor: 20_000, discount_minor: 0, tax_profile_id: 'tp', fiscal_category: 'restaurant_service', taxes: [] },
];
const t2: FiscalSaleInvoiceFields = {
  series: 'sale',
  invoice_id: 'inv3',
  invoice_ref: 'QAS000003',
  issued_at: AT,
  order_type: 'dine_in',
  jurisdiction_id: 'PK-PB',
  currency_code: 'PKR',
  prices_include_tax: false,
  lines,
  service_charge: { amount_minor: 8_250, rate_bp: 500, tax_profile_id: 'tp', taxes: [{ tax_code: 'PST', payment_class: 'cash', rate_bp: 1600, tax_minor: 1_320 }] } as unknown as FiscalSaleInvoiceFields['service_charge'],
  subtotal_minor: 165_000,
  discount_minor: 0,
  taxes: [{ tax_profile_id: 'tp', tax_code: 'PST', label: 'Sales tax', seq: 1, compound: false, payment_class: 'cash', rate_bp: 1600, base_minor: 173_250, tax_minor: 27_720, rate_ref: null }],
  rounding_minor: 30,
  total_minor: 201_000,
  payment_ids: ['p3'],
  buyer_id_refused: false,
  fiscal,
};
const cashReceipt = (over: Partial<ReceiptDocInput> = {}): ReceiptDocInput => ({
  invoice: t2,
  payments: [{ mode_name: 'Cash', payment_class: 'cash', direction: 'in', amount_minor: 201_000, tendered_minor: 250_000 }],
  change_minor: 49_000,
  cashier_name: 'Sana',
  type_label: 'TABLE 2',
  waiter_name: 'Bilal',
  fiscal: { state: 'not_required' },
  buyer: null,
  duplicate: null,
  ...over,
});
const checkBill = (over: Partial<CheckBillDocInput> = {}): CheckBillDocInput => ({
  identifier: 'TABLE 6',
  who: 'Bilal',
  printed_at: AT,
  lines: [
    { name: 'Daal Mash', units: 1, unit_price_minor: 55_000, amount_minor: 55_000 },
    { name: 'Naan', units: 4, unit_price_minor: 4_000, amount_minor: 16_000 },
  ],
  subtotal_minor: 71_000,
  discount_minor: 0,
  service_charge_minor: 3_550,
  taxes: [{ label: 'Sales tax', rate_bp: 1600, payment_class: 'cash', tax_minor: 11_928 }],
  rounding_minor: 22,
  cash_total_minor: 86_500,
  paid_minor: 0,
  due_minor: 86_500,
  digital_total_minor: 78_300,
  totals_by_mode: [
    { name: 'Cash', rate_bp: null, total_minor: 86_500 },
    { name: 'Card', rate_bp: 500, total_minor: 78_300 },
  ],
  currency_code: 'PKR',
  prices_include_tax: false,
  service_charge_taxes: [],
  ...over,
});
const report = (kind: 'x' | 'z'): ReportDocInput => ({
  kind,
  z_no: kind === 'z' ? 7 : null,
  business_date: '2026-12-08',
  issued_at: AT,
  currency_code: 'PKR',
  sales: {
    invoice_count: 6,
    gross_minor: 624_000,
    discounts: { count: 0, value_minor: 0, by_reason: [], entries: [] },
    service_charge_minor: 31_500,
    net_minor: 624_000,
    taxes: [
      { tax_code: 'PST', label: 'Sales tax', tax_profile_id: 'tp', payment_class: 'cash', rate_bp: 1600, tax_minor: 66_400 },
      { tax_code: 'PST', label: 'Sales tax', tax_profile_id: 'tp', payment_class: 'digital', rate_bp: 500, tax_minor: 12_000 },
    ],
    rounding_minor: -100,
    total_minor: 733_800,
  },
  credits: { count: 1, value_minor: 201_000, by_reason: [{ reason_code: 'wrong_item_billed', count: 1, value_minor: 201_000 }] },
  net_after_credits_minor: 532_800,
  payments_by_mode: [
    { mode_name: 'Cash', in_minor: 481_200, out_minor: 201_000, change_minor: 49_000 },
    { mode_name: 'Card', in_minor: 252_600, out_minor: 0, change_minor: 0 },
  ],
  comps: { value_minor: 0, voided_minor: 0, removals: { count: 0, value_minor: 0 } },
  voids: [],
  reopens: { count: 0, value_minor: 0, entries: [] },
  petty_cash: [],
  open_advances: [],
  shifts: [{ staff_id: 'sana', float_minor: 500_000, expected_minor: 902_000, counted_minor: 902_000, variance_minor: 0, skipped: false, signoff_state: null }],
  variance_signoffs: [],
  pending_signoffs: [],
  // ⚠️ QA13-20: Ali's give-back on his own line, never netted into Sana's
  takings_by_taker: [
    { staff_id: 'sana', amount_minor: 402_000 },
    { staff_id: 'ali', amount_minor: 532_800 - 402_000, out_minor: 201_000 },
  ],
  full_refunds: { count: 1, value_minor: 201_000 },
  fiscal: { pending: 0, acked: 0, rejected: 0, not_required: 6 },
  bills: { count: 6, average_minor: 122_300 },
  open_bills: [],
  carried_over: [],
  brought_forward: [],
  carried_forward: [],
});

// QA13's Sana (slip 013): float 5,000; T1 2,010 exact + T2 2,010 (2,500 given, 490 change) → cash taken 4,020
const sanaTakings = [{ payment_class: 'cash' as const, in_minor: 402_000, out_minor: 0, change_minor: 49_000 }];
// Ali: took 2,404 cash, gave Rs 2,010 back (QAC000001)
const aliTakings = [{ payment_class: 'cash' as const, in_minor: 240_400, out_minor: 201_000, change_minor: 10_000 }];
const shiftInput = (takings: typeof sanaTakings, float: number, over: Partial<ShiftReportDocInput> = {}): ShiftReportDocInput => {
  const cash = shiftCashLines({ takings, float_minor: float, petty_in_minor: 0, petty_out_minor: 0, cash_to_safe_minor: 0, expected_minor: null });
  const expected = float + cash.net_cash_minor;
  return {
    staff_name: 'Sana',
    drawer_name: 'Counter 1',
    opened_at: AT - 3_600_000,
    closed_at: AT,
    float_minor: float,
    cash_taken_minor: cash.net_cash_minor,
    cash_back_minor: cash.cash_back_minor,
    methods: [{ name: 'Card · HBL', net_minor: 12_200 }],
    petty_in_minor: 0,
    petty_out_minor: 0,
    cash_to_safe_minor: 0,
    expected_minor: expected,
    counted_minor: expected,
    variance_minor: 0,
    not_received_minor: 0,
    ...over,
  };
};

const PAPERS: Array<[string, PaperKind, (cols: 32 | 48) => Doc]> = [
  ['receipt · cash with change (T2)', 'receipt', (c) => buildReceiptDoc(cashReceipt(), ctx(c))],
  ['receipt · card', 'receipt', (c) => buildReceiptDoc(cashReceipt({ payments: [{ mode_name: 'Card · HBL', payment_class: 'digital', direction: 'in', amount_minor: 201_000, reference: '1234' }], change_minor: 0 }), ctx(c))],
  ['receipt · reprint after the return names its credit note', 'receipt', (c) =>
    buildReceiptDoc(cashReceipt({ credits: [{ ref: 'QAC000001', amount_minor: 201_000 }], payments: [...cashReceipt().payments, { mode_name: 'Cash', payment_class: 'cash', direction: 'out', amount_minor: 201_000 }] }), ctx(c))],
  ['check bill', 'check_bill', (c) => buildCheckBillDoc(checkBill(), ctx(c))],
  ['check bill · part paid', 'check_bill', (c) => buildCheckBillDoc(checkBill({ paid_minor: 50_000, due_minor: 36_500 }), ctx(c))],
  ['credit note (QAC000001)', 'credit_note', (c) =>
    buildCreditNoteDoc({ invoice: { ...t2, series: 'credit', invoice_id: 'cr1', invoice_ref: 'QAC000001', ref_invoice_id: 'inv3', ref_invoice_ref: 'QAS000003' }, buyer_id: null, fiscal: { state: 'not_required' }, duplicate: null, cashier_name: 'Sana' }, ctx(c))],
  ['shift report · Sana, change given (QA13-11)', 'shift_report', (c) => buildShiftReportDoc(shiftInput(sanaTakings, 500_000), ctx(c))],
  ['shift report · Ali, a cash give-back', 'shift_report', (c) => buildShiftReportDoc(shiftInput(aliTakings, 902_000, { staff_name: 'Ali' }), ctx(c))],
  ['shift report · petty, safe, a short count', 'shift_report', (c) =>
    buildShiftReportDoc(shiftInput(sanaTakings, 500_000, { petty_in_minor: 10_000, petty_out_minor: 30_000, cash_to_safe_minor: 300_000, expected_minor: 582_000, counted_minor: 581_000, variance_minor: -1_000 }), ctx(c))],
  ['Today so far (X)', 'day_report', (c) => buildReportDoc(report('x'), { sana: 'Sana', ali: 'Ali' }, ctx(c))],
  ['day report (Z)', 'day_report', (c) => buildReportDoc(report('z'), { sana: 'Sana', ali: 'Ali' }, ctx(c))],
];

describe('[05 v1.0.71 QA13-11] the paper guard: every printed document adds up to its own totals', () => {
  for (const cols of [48, 32] as const) {
    for (const [name, kind, make] of PAPERS) {
      it(`${name} · ${cols} cols`, () => {
        const doc = make(cols);
        expect(paperKindOf(null, doc)).toBe(kind);
        expect(paperProblems(kind, doc)).toEqual([]);
      });
    }
  }

  it('Sana\'s slip reads Cash taken 4,020 · Cash back 0 · Net cash 4,020 and Opening 5,000 + 4,020 = Expected 9,020', () => {
    const doc = buildShiftReportDoc(shiftInput(sanaTakings, 500_000), ctx(48));
    const text = doc.blocks.flatMap((b) => ('text' in b ? [b.text] : [])).join('\n');
    expect(text).toMatch(/Cash taken\s+4,020\nCash back \(returns\)\s+0\nNet cash\s+4,020\n/);
    expect(text).toMatch(/Expected cash\s+9,020/);
  });

  it('the guard fails QA13-11\'s slip (the change taken off twice: Cash taken 3,530, Expected 9,020)', () => {
    const doc = buildShiftReportDoc(shiftInput(sanaTakings, 500_000, { cash_taken_minor: 353_000, cash_back_minor: 0 }), ctx(48));
    expect(paperProblems('shift_report', doc).map((p) => p.rule)).toContain('"Opening cash" + net cash + petty + cash to safe = "Expected cash"');
  });

  it('the guard fails a receipt whose rows do not reach its TOTAL, and payments that do not cover it', () => {
    const wrong = buildReceiptDoc(cashReceipt({ invoice: { ...t2, total_minor: 202_000 }, payments: [{ mode_name: 'Cash', payment_class: 'cash', direction: 'in', amount_minor: 201_000, tendered_minor: 250_000 }] }), ctx(48));
    expect(paperProblems('receipt', wrong).length).toBeGreaterThan(0);
  });

  it('the guard fails a day report whose takers do not add up to the modes', () => {
    const r = report('z');
    const wrong = buildReportDoc({ ...r, takings_by_taker: r.takings_by_taker.slice(0, 1) }, { sana: 'Sana', ali: 'Ali' }, ctx(48));
    expect(paperProblems('day_report', wrong).map((p) => p.rule)).toContain('Σ takings by taker = Σ each mode\'s In + Out');
  });
});

describe('[05 v1.0.71 QA13-11] shiftCashLines — one rule for the screen and the slip: cash taken = tendered − change, once', () => {
  it('Sana: in 4,020 (2,500 − 490 change already netted by the hub) → Cash taken 4,020, Cash back 0, Net 4,020', () => {
    expect(shiftCashLines({ takings: sanaTakings, float_minor: 500_000, petty_in_minor: 0, petty_out_minor: 0, cash_to_safe_minor: 0, expected_minor: 902_000 })).toEqual({
      cash_taken_minor: 402_000,
      cash_back_minor: 0,
      net_cash_minor: 402_000,
      advances_returned_minor: 0,
    });
  });
  it('a digital row never counts; an advance returned to this drawer is its own line so the slip still adds up', () => {
    const r = shiftCashLines({
      takings: [...aliTakings, { payment_class: 'digital' as const, in_minor: 99_900, out_minor: 0 }],
      float_minor: 500_000,
      petty_in_minor: 0,
      petty_out_minor: 20_000,
      cash_to_safe_minor: 0,
      expected_minor: 500_000 + 39_400 - 20_000 + 5_000,
    });
    expect(r).toEqual({ cash_taken_minor: 240_400, cash_back_minor: 201_000, net_cash_minor: 39_400, advances_returned_minor: 5_000 });
  });
});

// ⚠️ 05 v1.0.71 QA13-20 (MINOR): "Takings by taker" showed Ali at Rs 394 (his Rs 2,404 less the Rs 2,010 he paid out
// on Sana's bill, netted silently) and the credit note named Sana only. The give-back is Ali's, on its own line.
describe('[05 v1.0.71 QA13-20] takings by taker and the credit note name who paid a give-back out', () => {
  it('the day report: "Ali" (what he took) then "Ali (cash back)" (what he paid out) on its own line; the paper adds up', () => {
    const doc = buildReportDoc(report('z'), { sana: 'Sana', ali: 'Ali' }, ctx(48));
    const text = renderText(doc, 48).split('\n');
    const at = text.findIndex((l) => l.includes('TAKINGS BY TAKER'));
    const rows = text.slice(at + 1, at + 4);
    expect(rows[0]).toMatch(/^Sana\s+4,020$/);
    expect(rows[1]).toMatch(/^Ali\s+3,318$/);
    expect(rows[2]).toMatch(/^Ali \(cash back\)\s+-2,010$/);
    expect(paperProblems('day_report', doc)).toEqual([]);
  });

  it('a credit note paid out by another person: "Return by Sana, paid out by Ali"; not paid out yet: as before', () => {
    const credit = { ...t2, series: 'credit' as const, invoice_id: 'cr1', invoice_ref: 'QAC000001', ref_invoice_id: 'i2', ref_invoice_ref: 'QAS000003' };
    const both = renderText(buildCreditNoteDoc({ invoice: credit, buyer_id: null, fiscal: { state: 'not_required' }, duplicate: null, cashier_name: 'Sana', give_back: { returned_by: 'Sana', paid_out_by: 'Ali' } }, ctx(48)), 48);
    expect(both).toContain('Return by Sana, paid out by Ali');
    expect(both).not.toContain('Given back in cash');
    const waiting = renderText(buildCreditNoteDoc({ invoice: credit, buyer_id: null, fiscal: { state: 'not_required' }, duplicate: null, cashier_name: 'Sana' }, ctx(48)), 48);
    expect(waiting).toContain('Given back in cash');
  });
});

// ⚠️ 05 v1.0.74 QA16-9 (MAJOR): DR-0002 printed tax lines rounded (354.56 → 355, 42.55 → 43) and "Rounding +1" worked
// out from paise (+0.89), so the paper read 2,920 + 147 + 355 + 43 + 1 = 3,466 against a Total of 3,465. The rounding
// row is now what the PRINTED lines leave to the Total; the guard holds that sum exactly (no half-rupee slack).
describe('[05 v1.0.74 QA16-9] every report adds up from its printed lines (DR-0002: cash + card + wallet + carried bills)', () => {
  const dr2 = (kind: 'x' | 'z'): ReportDocInput => ({
    ...report(kind),
    z_no: kind === 'z' ? 2 : null,
    sales: {
      invoice_count: 3,
      gross_minor: 292_000,
      discounts: { count: 0, value_minor: 0, by_reason: [], entries: [] },
      service_charge_minor: 14_700,
      net_minor: 292_000,
      taxes: [
        { tax_code: 'PST', label: 'Sales tax', tax_profile_id: 'tp', payment_class: 'cash', rate_bp: 1600, tax_minor: 35_456 },
        { tax_code: 'PST', label: 'Sales tax', tax_profile_id: 'tp', payment_class: 'digital', rate_bp: 500, tax_minor: 4_255 },
      ],
      rounding_minor: 89,
      total_minor: 346_500,
    },
    credits: { count: 0, value_minor: 0, by_reason: [] },
    full_refunds: { count: 0, value_minor: 0 },
    net_after_credits_minor: 346_500,
    // Token 8 cash 1,827 (2,000 given, 173 change) · T13 Meezan 894 · Token 9 Easypaisa 744 — all three carried
    payments_by_mode: [
      { mode_name: 'Cash', in_minor: 182_700, out_minor: 0, change_minor: 17_300 },
      { mode_name: 'Card · Meezan', in_minor: 89_400, out_minor: 0, change_minor: 0 },
      { mode_name: 'Easypaisa', in_minor: 74_400, out_minor: 0, change_minor: 0 },
    ],
    brought_bills: { count: 3, amount_minor: 355_800 },
    takings_by_taker: [
      { staff_id: 'sana', amount_minor: 182_700 + 74_400 },
      { staff_id: 'ali', amount_minor: 89_400 },
    ],
    bills: { count: 3, average_minor: 115_500 },
  });
  const lines = (doc: Doc) => renderText(doc, 48).split('\n');

  for (const kind of ['z', 'x'] as const) {
    for (const cols of [48, 32] as const) {
      it(`${kind === 'z' ? 'DR-0002' : 'Today so far'} · ${cols} cols: 2,920 + 147 + 355 + 43 + 0 = 3,465, and the guard is clean`, () => {
        const doc = buildReportDoc(dr2(kind), { sana: 'Sana', ali: 'Ali' }, ctx(cols));
        expect(paperProblems('day_report', doc)).toEqual([]);
        const text = renderText(doc, cols);
        expect(text).toMatch(/Sales tax 16% cash\s+355\n/);
        expect(text).toMatch(/Sales tax 5% (card|digital)[^\n]*\s+43\n/);
        expect(text).toMatch(/Rounding\s+0\n/);
        expect(text).toMatch(/Total\s+3,465/);
      });
    }
  }

  it('the guard now fails DR-0002 as it printed (Rounding +1 from paise: 3,466 ≠ 3,465)', () => {
    const doc = buildReportDoc(dr2('z'), { sana: 'Sana', ali: 'Ali' }, ctx(48));
    const asPrinted: Doc = { ...doc, blocks: doc.blocks.map((b) => ('text' in b && /^Rounding\s+0$/.test(b.text) ? { ...b, text: b.text.replace(/0$/, '1') } : b)) };
    expect(lines(asPrinted).some((l) => /^Rounding\s+1$/.test(l))).toBe(true);
    expect(paperProblems('day_report', asPrinted).map((p) => p.rule)).toContain('"Net sales (items)" + service charge + tax + rounding = "Total"');
  });

  it('reportRoundingShown: the rounding a whole-rupee report shows = Total − (net + service charge + each tax), as printed', () => {
    expect(reportRoundingShown(dr2('z').sales, 2)).toBe(0);
    expect(reportRoundingShown(report('z').sales, 2)).toBe(-100);
  });
});

// ⚠️ 05 DZ-7 (QA, owner 2026-12-21, D-4 → 12 v1.6 R-2; QA R3-13 (4)): "Delivery charges" is its own row under "Net sales
// (items)"; both sums still hold from the paper alone — Gross + Discounts = Net sales (items), and Net + Delivery
// charges + service charge + tax + rounding = Total (the charge row sits inside that second sum).
describe('[05 DZ-7, owner D-4] the day report adds up with the delivery charges on their own line', () => {
  const withCharge = (kind: 'x' | 'z'): ReportDocInput => ({
    ...report(kind),
    // the same Rs 6,240 of sales, of which Rs 350 delivery charges: the items Rs 5,890
    sales: { ...report(kind).sales, gross_minor: 589_000, net_minor: 589_000, delivery_charge_minor: 35_000 },
  });
  for (const kind of ['z', 'x'] as const) {
    for (const cols of [48, 32] as const) {
      it(`${kind} · ${cols} cols: the guard is clean and the row reads "Delivery charges 350"`, () => {
        const doc = buildReportDoc(withCharge(kind), { sana: 'Sana', ali: 'Ali' }, ctx(cols));
        expect(paperProblems('day_report', doc)).toEqual([]);
        expect(renderText(doc, cols)).toMatch(/Net sales \(items\)\s+5,890\nDelivery charges\s+350\n/);
      });
    }
  }
  it('reportRoundingShown takes the delivery charges row too (what the printed rows leave to the Total)', () => {
    expect(reportRoundingShown(withCharge('z').sales, 2)).toBe(reportRoundingShown(report('z').sales, 2));
  });
  it('the Rounding row stays as without the charge (-1); a Net still holding the charge would print it as -351', () => {
    const rounding = (r: ReportDocInput) => renderText(buildReportDoc(r, { sana: 'Sana', ali: 'Ali' }, ctx(48)), 48).match(/Rounding\s+(\S+)\n/)?.[1];
    expect(rounding(withCharge('z'))).toBe('-1');
    expect(rounding({ ...withCharge('z'), sales: { ...withCharge('z').sales, gross_minor: 624_000, net_minor: 624_000 } })).toBe('-351');
  });
  it('the shift paper with its "Delivery charges" memo still adds up (the memo is never a cash move)', () => {
    const doc = buildShiftReportDoc(shiftInput(sanaTakings, 500_000, { delivery_charge_minor: 35_000 }), ctx(48));
    expect(renderText(doc, 48)).toContain('Delivery charges');
    expect(paperProblems('shift_report', doc)).toEqual([]);
  });
});

describe('[05 v1.0.103 DZ-8, owner D-13] the shift paper with the riders\' money adds up on its own', () => {
  // Sana's shift + a rider: 1,000 change money out, 1,000 back, a 120 short; 1,750 handed in = 870 for bills + 1,000 − 120
  const rider = { floats_out_minor: 100_000, cash_back_minor: 88_000, short_repaid_minor: 5_000, handed_in_minor: 175_000, floats_back_minor: 100_000, short_minor: 12_000, extra_minor: 0, written_off_minor: 12_000 };
  const base = shiftInput(sanaTakings, 500_000);
  const paper = (over: Partial<ShiftReportDocInput> = {}) => ({ ...base, rider, expected_minor: base.expected_minor! - 100_000 + 88_000 + 5_000, counted_minor: base.expected_minor! - 100_000 + 88_000 + 5_000, delivery_charge_minor: 35_000, ...over });
  for (const cols of [48, 32] as const) {
    it(`${cols} cols: the guard is clean with Change money out / back, Rider short, Rider short repaid and the memo lines`, () => {
      expect(paperProblems('shift_report', buildShiftReportDoc(paper(), ctx(cols)))).toEqual([]);
    });
  }
  it('an older view (DZ-5 "Rider cash back") adds up too', () => {
    const old = { floats_out_minor: 100_000, cash_back_minor: 88_000, short_repaid_minor: 5_000 };
    expect(paperProblems('shift_report', buildShiftReportDoc(paper({ rider: old }), ctx(48)))).toEqual([]);
  });
  it('a "Riders handed in" that is not for bills + back − short + extra is caught', () => {
    const rules = paperProblems('shift_report', buildShiftReportDoc(paper({ rider: { ...rider, handed_in_minor: 175_000, cash_back_minor: 88_000, floats_back_minor: 110_000 } }), ctx(48))).map((p) => p.rule);
    expect(rules).toContain('"For bills" + "Change money back" + "Rider short" + "Rider extra" = "Riders handed in"');
  });
});

// ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21; CI golden day 37 on ca09c715d): the Returns line and its "approved by"
// rows sit in CREDITS after Full refunds — they are a view of the day's returns, never credit reasons of their own
describe('[05 v1.0.103 D-19] the day report adds up with the Returns line and its approvers', () => {
  const withReturns = (kind: 'x' | 'z'): ReportDocInput => ({
    ...report(kind),
    returns: { count: 1, value_minor: 201_000, approvers: [{ approver_staff_id: 'ali', count: 1, value_minor: 201_000 }] },
  });
  for (const kind of ['z', 'x'] as const) {
    for (const cols of [48, 32] as const) {
      it(`${kind} · ${cols} cols: the guard is clean; "Returns (1)" and "approved by Ali (1)" are printed`, () => {
        const doc = buildReportDoc(withReturns(kind), { sana: 'Sana', ali: 'Ali' }, ctx(cols));
        expect(renderText(doc, cols)).toMatch(/Returns \(1\)\s+2,010\n\s+approved by Ali \(1\)\s+2,010\n/);
        expect(paperProblems('day_report', doc)).toEqual([]);
      });
    }
  }
});
