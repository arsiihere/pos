import { describe, expect, it } from 'vitest';
import type { Doc, DocBlock } from '../print.js';
import {
  buildCheckBillDoc,
  buildCreditNoteDoc,
  buildReceiptDoc,
  buildReportDoc,
  buildShiftReportDoc,
  saleInvoiceRef,
  formatMinor,
  formatRateBp,
  optionLines,
  lineAmountText,
  CHECK_BILL_BAR,
  type CheckBillDocInput,
  type DocContext,
  type ReportDocInput,
} from './docs.js';
import type { FiscalCreditInvoiceFields, FiscalSaleInvoiceFields, FiscalSnapshot } from './fiscal-snapshot.js';
import { renderText } from '../print-render.js';
import { computeBill, computeSplit, spreadLineTaxes, type ComputeSplitInput, type ComputeSplitLine } from './compute.js';
import { line as billLine, pkPbProfile, PK_PB_RULES, TODAY } from './compute.fixtures.js';
import { paperProblems } from './paper-check.js';

// 05 §3.16, B17, B21, B29, §6.26; §11 task 4a: pure Doc builders over 03c's Doc / DocBlock. They lay out the
// numbers they are given (no tax, rounding or due is computed here). Task 4b (rows P-3 / P-5, R-11, G-24, G-25): the
// fiscal state, the QR block, the buyer fill block and the inclusive memo — the last describe blocks of this file.

const texts = (doc: Doc): string[] => doc.blocks.flatMap((b) => ('text' in b ? b.text.split('\n') : []));
const joined = (doc: Doc): string => texts(doc).join('\n');
const has = (doc: Doc, pred: (b: DocBlock) => boolean): boolean => doc.blocks.some(pred);
const hasDrawer = (doc: Doc) => has(doc, (b) => 'drawer' in b);
const lineWith = (doc: Doc, needle: string) => texts(doc).find((t) => t.includes(needle));

// 2026-11-19 13:22 PKT (UTC+5)
const ISSUED_AT = Date.UTC(2026, 10, 19, 8, 22);
const PKT = 5 * 3_600_000;

function ctx(width_cols: 32 | 48 = 48, over: Partial<DocContext['template']> = {}): DocContext {
  return {
    width_cols,
    currency_exponent: 2,
    utc_offset_ms: PKT,
    branch_name: 'Arif Chatkhara Lake City',
    template: {
      header_lines: ['{branch_name}'],
      footer_lines: ['Thank you'],
      show: { tax_reg_no: true, address: true, phone: true, cashier: true, order_no: true, bill_no: true },
      address: 'Lake City, Lahore',
      phone: '042-1111111',
      ...over,
    },
  };
}

/** A test-only adapter key (not `none`, not PRA): a `required` snapshot under it is fiscalized (§3.1). */
const TEST_ADAPTER = 'TEST';

function snapshot(over: Partial<FiscalSnapshot> = {}): FiscalSnapshot {
  return {
    adapter_key: 'none',
    pos_id: null,
    required: false,
    capabilities: { ordering: 'none', credit: true },
    credit_support: 'credit_invoice',
    rounding: { step_minor: 100, mode: 'nearest', applies_to: 'all' },
    receipt: {
      fiscal_number_label: null,
      tax_reg_labels: [{ code: 'NTN', label: 'NTN' }],
      show_qr: false,
      qr_url_template: null,
      buyer_id_on_receipt: false,
    },
    seller_registrations: [{ code: 'NTN', number: '1234567-8' }],
    payment_codes: [],
    ...over,
  };
}

// §6.31 shape: Rs 5,710 of food, one tax (PST), card 5 % → tax 285.50, exact 5 995.50, rounding +0.50, total 5 996.00.
function sale(over: Partial<FiscalSaleInvoiceFields> = {}): FiscalSaleInvoiceFields {
  return {
    series: 'sale',
    invoice_id: 'inv1',
    invoice_ref: 'AC1S000123',
    issued_at: ISSUED_AT,
    order_type: 'dine_in',
    jurisdiction_id: 'PK-PB',
    currency_code: 'PKR',
    prices_include_tax: false,
    lines: [
      {
        order_item_id: 'oi1',
        item_id: 'karahi',
        name: 'Chicken Karahi Full',
        units: 1,
        unit_price_minor: 380_000,
        base_minor: 380_000,
        discount_minor: 0,
        tax_profile_id: 'tp1',
        fiscal_category: 'restaurant_service',
        taxes: [],
      },
      {
        order_item_id: 'oi2',
        item_id: 'naan',
        name: 'Naan',
        units: 10,
        unit_price_minor: 19_100,
        base_minor: 191_000,
        discount_minor: 0,
        tax_profile_id: 'tp1',
        fiscal_category: 'restaurant_service',
        taxes: [],
      },
    ],
    service_charge: null,
    subtotal_minor: 571_000,
    discount_minor: 0,
    taxes: [
      {
        tax_profile_id: 'tp1',
        tax_code: 'PST',
        label: 'PST',
        seq: 1,
        compound: false,
        payment_class: 'digital',
        rate_bp: 500,
        base_minor: 571_000,
        tax_minor: 28_550,
        rate_ref: 'PRA.32-24/2026/1313',
      },
    ],
    rounding_minor: 50,
    total_minor: 599_600,
    payment_ids: ['p1'],
    buyer_id_refused: false,
    fiscal: snapshot(),
    ...over,
  };
}

// R-11 / G-2: the invoice's fiscal state as the hub holds it (outbox row state; number + QR payload once acked).
const NOT_REQUIRED = { state: 'not_required' } as const;
const PENDING = { state: 'pending' } as const;
const REJECTED = { state: 'rejected' } as const;
const acked = (fiscal_number: string, qr_payload: string | null = null) => ({ state: 'acked', fiscal_number, qr_payload }) as const;

const card = { mode_name: 'Card', payment_class: 'digital', direction: 'in', amount_minor: 599_600 } as const;
const cash = (amount_minor: number) => ({ mode_name: 'Cash', payment_class: 'cash', direction: 'in', amount_minor }) as const;

// ⚠️ 05 v1.0.41 DB-16, DB-17; 03c v1.0.17 SL-4, SL-5 (owner 2026-11-29 DESK-BUILD, R14): the golden layouts (whole
// rupees, `Items`, "PST 5% (card)", TOTAL 2×2, `Cash given` / `Change`, the inverse bars, `DUPLICATE #n`); the exact
// layouts are pinned by apps/hub/test/print/slips-golden.test.ts. These tests keep the money and fiscal rules.
const receiptInput = (over: Partial<Parameters<typeof buildReceiptDoc>[0]> = {}): Parameters<typeof buildReceiptDoc>[0] => ({
  invoice: sale(),
  payments: [card],
  change_minor: 0,
  cashier_name: 'Bilal',
  type_label: 'T7',
  waiter_name: null,
  fiscal: NOT_REQUIRED,
  buyer: null,
  duplicate: null,
  ...over,
});
const DUP = { n: 2, by_name: 'Sana', at: ISSUED_AT } as const;

describe('formatters', () => {
  it('[05 F-6] formatMinor uses the currency exponent, groups thousands, keeps the sign', () => {
    expect(formatMinor(599_600, 2)).toBe('5,996.00');
    expect(formatMinor(50, 2)).toBe('0.50');
    expect(formatMinor(-2, 2)).toBe('-0.02');
    expect(formatMinor(12_049, 0)).toBe('12,049');
    expect(formatMinor(1_234_567, 3)).toBe('1,234.567');
    expect(formatMinor(0, 2)).toBe('0.00');
    expect(() => formatMinor(1.5, 2)).toThrow();
  });

  it('[05 §3.16] formatRateBp prints basis points as a percent', () => {
    expect(formatRateBp(1600)).toBe('16%');
    expect(formatRateBp(500)).toBe('5%');
    expect(formatRateBp(1650)).toBe('16.5%');
    expect(formatRateBp(1625)).toBe('16.25%');
    expect(formatRateBp(0)).toBe('0%');
  });
});

describe('check bill (B17)', () => {
  function checkBill(over: Partial<CheckBillDocInput> = {}): CheckBillDocInput {
    return {
      identifier: 'T7',
      printed_at: ISSUED_AT,
      lines: [
        { name: 'Chicken Karahi Full', units: 1, unit_price_minor: 380_000, amount_minor: 380_000 },
        { name: 'Naan', units: 10, unit_price_minor: 19_100, amount_minor: 191_000 },
      ],
      subtotal_minor: 571_000,
      discount_minor: 0,
      service_charge_minor: 0,
      taxes: [{ label: 'PST', rate_bp: 1600, payment_class: 'cash', tax_minor: 91_360 }],
      rounding_minor: 40,
      cash_total_minor: 662_400,
      paid_minor: 0,
      due_minor: 662_400,
      digital_total_minor: 599_600,
      prices_include_tax: false,
      service_charge_taxes: [],
      ...over,
    };
  }

  it('[05 #59 doc half] banner, no invoice number, fiscal number or QR, the cash total and the digital-rate line', () => {
    const doc = buildCheckBillDoc(checkBill(), ctx());
    // ⚠️ SL-6: the inverse CHECK BILL bar, CASH 2×2 and "By card", no rounding line (each total is rounded)
    expect(texts(doc)).toContain(CHECK_BILL_BAR);
    const all = texts(doc).join('\n');
    expect(all).not.toMatch(/invoice|fiscal|AC1S/i);
    expect(all).not.toContain('QR');
    expect(lineWith(doc, 'CASH')).toContain('Rs 6,624');
    expect(lineWith(doc, 'By Card')).toContain('Rs 5,996'); // ⚠️ 05 v1.0.54 QA5-51: as named
    expect(lineWith(doc, 'PST 16% (cash)')).toContain('913.60');
    // ⚠️ 03c v1.0.20 PQ8-2 (05 v1.0.61 QA8-21; supersedes SL-6's "no rounding line"): the lines add up to CASH
    expect(lineWith(doc, 'Rounding')).toContain('+0.40');
    expect(hasDrawer(doc)).toBe(false);
    expect(has(doc, (b) => 'cut' in b)).toBe(true);
  });

  // ⚠️ 05 v1.0.61 QA8-21 (R8-21, 03c v1.0.20 PQ8-2): T7's check bill printed "Service charge 276.50" and no rounding
  // line — 5,530 + 276.50 + 929.04 = 6,735.54 against "CASH Rs 6,736". As a receipt: whole rupees, and a rounding line
  it('[05 v1.0.61 QA8-21 R8-21] the service charge in whole rupees and the rounding line: the paper adds up to CASH', () => {
    const doc = buildCheckBillDoc(
      checkBill({ lines: [{ name: 'Mutton Karahi Full', units: 1, unit_price_minor: 553_000, amount_minor: 553_000 }], subtotal_minor: 553_000, service_charge_minor: 27_650, taxes: [{ label: 'PST', rate_bp: 1600, payment_class: 'cash', tax_minor: 92_904 }], rounding_minor: 46, cash_total_minor: 673_600, due_minor: 673_600, digital_total_minor: null }),
      ctx(),
    );
    expect(lineWith(doc, 'Service charge')).toMatch(/277$/);
    expect(lineWith(doc, 'Service charge')).not.toContain('276.50');
    expect(lineWith(doc, 'Rounding')).toContain('-0.04');
    expect(lineWith(doc, 'CASH')).toContain('Rs 6,736');
  });

  it('[05 #59 doc half] the digital-rate line is left out when the digital total is the same or absent', () => {
    expect(lineWith(buildCheckBillDoc(checkBill({ digital_total_minor: 662_400 }), ctx()), 'By Card')).toBeUndefined();
    expect(lineWith(buildCheckBillDoc(checkBill({ digital_total_minor: null }), ctx()), 'By Card')).toBeUndefined();
  });

  it('[05 #59 doc half] {bill_no} in a header line never prints a number on the check bill', () => {
    const doc = buildCheckBillDoc(checkBill(), ctx(48, { header_lines: ['{branch_name}', 'Bill {bill_no}'] }));
    expect(texts(doc)).toContain('Arif Chatkhara Lake City');
    expect(texts(doc)).toContain('Bill');
  });

  it('[05 #59 doc half] shows discount and service charge when present', () => {
    const doc = buildCheckBillDoc(checkBill({ discount_minor: 50_000, service_charge_minor: 25_000 }), ctx());
    expect(lineWith(doc, 'Discount')).toContain('-500');
    expect(lineWith(doc, 'Service charge')).toContain('250');
  });

  it('[05 #59 doc half] one tax row per (label, rate, class) on the check bill too', () => {
    const row = { label: 'PST', rate_bp: 1600, payment_class: 'cash', tax_minor: 50_000 } as const;
    const doc = buildCheckBillDoc(checkBill({ taxes: [row, { ...row, tax_minor: 41_360 }] }), ctx());
    const pst = texts(doc).filter((x) => x.startsWith('PST'));
    expect(pst).toHaveLength(1);
    expect(pst[0]).toContain('913.60');
  });

  // ⚠️ 05 v1.0.35 §6.3 (run 3 R3-M-1, D3; owner 2026-11-26: no duplicate figure). "Total if paid in cash" is the gross total.
  it('[05 §6.3, R3-M-1] nothing paid → one total line: no "Already paid", no "Remaining payable", no second gross line', () => {
    const out = texts(buildCheckBillDoc(checkBill({ cash_total_minor: 100_000, digital_total_minor: null, paid_minor: 0, due_minor: 100_000 }), ctx()));
    expect(out.filter((t) => t.includes('1,000'))).toEqual([expect.stringMatching(/^CASH +Rs 1,000$/)]);
    expect(out.some((t) => /Already paid|Remaining payable|Gross total/.test(t))).toBe(false);
  });

  it('[05 §6.3, R3-M-1, D3] Rs 600 of Rs 1,000 paid → the total, then "Already paid 600", then "Remaining payable 400"', () => {
    const doc = buildCheckBillDoc(checkBill({ cash_total_minor: 100_000, digital_total_minor: null, paid_minor: 60_000, due_minor: 40_000 }), ctx());
    const out = texts(doc);
    const total = out.findIndex((t) => /^CASH +Rs 1,000$/.test(t));
    const paid = out.findIndex((t) => /^Already paid +600$/.test(t));
    const left = out.findIndex((t) => /^Remaining payable +Rs 400$/.test(t));
    expect([total >= 0, paid > total, left === paid + 1]).toEqual([true, true, true]);
    expect(out.filter((t) => t.includes('1,000'))).toHaveLength(1); // the gross figure prints once
    expect(lineWith(doc, 'Gross total')).toBeUndefined();
    // a reopened bill with a lower total keeps a negative remainder
    expect(lineWith(buildCheckBillDoc(checkBill({ paid_minor: 70_000, due_minor: -25_000 }), ctx()), 'Remaining payable')).toContain('-250');
  });

  // 05 v1.0.33 §3.16 (STAB-5)
  it('[05 #94 doc half] five karahi parts print one row "5,750" with "5 x 1,150"; two separate cart lines stay two rows', () => {
    const part = (n: number) => ({ name: 'Karahi', units: 1, unit_price_minor: 115_000, amount_minor: 115_000, part_of: n > 0 ? 'K' : null });
    const lines = [part(1), part(2), part(3), part(4), part(5), { name: 'Karahi', units: 1, unit_price_minor: 115_000, amount_minor: 115_000, part_of: null }, { name: 'Karahi', units: 1, unit_price_minor: 115_000, amount_minor: 115_000 }];
    const out = texts(buildCheckBillDoc(checkBill({ lines }), ctx()));
    // ⚠️ SL-4 / SL-6: one row per line with its units in front (" 5 Karahi  5,750"), no unit-price line
    const rows = out.filter((x) => x.includes('Karahi'));
    expect(rows).toEqual([expect.stringMatching(/^ 5 Karahi +5,750$/), expect.stringMatching(/^ 1 Karahi +1,150$/), expect.stringMatching(/^ 1 Karahi +1,150$/)]);
  });
});

describe('receipt (#34, #20, #61 doc halves)', () => {
  it('[05 #34 doc half] number, lines, tax row, rounding, total, payments, registration, header / footer', () => {
    const doc = buildReceiptDoc(receiptInput(), ctx());
    expect(lineWith(doc, 'Bill AC1S000123')).toContain('Bilal');
    expect(lineWith(doc, 'Chicken Karahi Full')).toMatch(/^ 1 Chicken Karahi Full +3,800$/);
    expect(lineWith(doc, 'Naan')).toMatch(/^10 Naan +1,910$/);
    expect(lineWith(doc, 'Items')).toContain('5,710');
    expect(lineWith(doc, 'PST 5% (card)')).toContain('285.50');
    expect(lineWith(doc, 'TOTAL')).toContain('Rs 5,996');
    expect(lineWith(doc, 'Card')).toContain('5,996');
    expect(texts(doc)).toContain('NTN 1234567-8');
    expect(texts(doc)).toContain('ARIF CHATKHARA LAKE CITY');
    expect(texts(doc)).toContain('Arif Chatkhara Lake City');
    expect(texts(doc)).toContain('Thank you');
    expect(texts(doc)).toContain('Lake City, Lahore');
    expect(lineWith(doc, 'T7')).toContain('19 Nov 2026  1:22 PM');
    expect(lineWith(doc, 'Discount')).toBeUndefined();
    expect(lineWith(doc, 'Change')).toBeUndefined();
  });

  // ⚠️ 05 v1.0.61 QA8-22 (R8-22): T9's re-close receipt printed "Cash given 816" though no new cash was taken
  it('[05 v1.0.61 QA8-22 R8-22] a re-close receipt: the carried payments are one "Already paid" line; Cash given / change only for this close', () => {
    const carried = { mode_name: 'Cash', payment_class: 'cash', direction: 'in', amount_minor: 81_600, tendered_minor: 100_000, carried: true } as const;
    const carriedCard = { ...card, amount_minor: 20_000, carried: true } as const;
    const carriedRefund = { mode_name: 'Cash', payment_class: 'cash', direction: 'out', amount_minor: 5_000, carried: true } as const;
    const only = buildReceiptDoc(receiptInput({ payments: [carried, carriedCard, carriedRefund], change_minor: 0 }), ctx());
    expect(lineWith(only, 'Already paid'), 'net of a refund given before the reopen').toContain('966');
    expect(lineWith(only, 'refund')).toBeUndefined();
    expect(lineWith(only, 'Cash given')).toBeUndefined();
    expect(lineWith(only, 'Change')).toBeUndefined();
    expect(texts(only).filter((t) => t.startsWith('Card'))).toEqual([]);
    expect(hasDrawer(only), 'no cash moved at this close').toBe(false);
    const more = buildReceiptDoc(receiptInput({ payments: [carried, { mode_name: 'Cash', payment_class: 'cash', direction: 'in', amount_minor: 30_000, tendered_minor: 50_000 }], change_minor: 20_000 }), ctx());
    expect(lineWith(more, 'Already paid')).toContain('816');
    expect(texts(more).filter((t) => t.startsWith('Cash given'))).toHaveLength(1);
    expect(lineWith(more, 'Cash given')).toContain('500');
    expect(lineWith(more, 'Change')).toContain('200');
    expect(hasDrawer(more)).toBe(true);
    expect(texts(more).findIndex((t) => t.startsWith('Already paid'))).toBeLessThan(texts(more).findIndex((t) => t.startsWith('Cash given')));
  });

  it('[05 #20 receipt half] the rounding line is outside every tax row and no tax row changes with it (§25)', () => {
    const doc = buildReceiptDoc(receiptInput(), ctx());
    const t = texts(doc);
    const taxAt = t.findIndex((x) => x.startsWith('PST'));
    const roundAt = t.findIndex((x) => x.startsWith('Rounding'));
    const totalAt = t.findIndex((x) => x.startsWith('TOTAL'));
    expect(t[roundAt]).toContain('+0.50');
    expect(t[taxAt]).toContain('285.50');
    expect(taxAt).toBeLessThan(roundAt);
    expect(roundAt).toBeLessThan(totalAt);
    // negative adjustment
    const down = buildReceiptDoc(receiptInput({ invoice: sale({ rounding_minor: -2, total_minor: 599_548 }) }), ctx());
    expect(lineWith(down, 'Rounding')).toContain('-0.02');
    // no adjustment → no line
    const none = buildReceiptDoc(receiptInput({ invoice: sale({ rounding_minor: 0, total_minor: 599_550 }) }), ctx());
    expect(lineWith(none, 'Rounding')).toBeUndefined();
  });

  it('[05 #34 doc half] one tax row per (label, rate, payment class): two profiles with the same tax merge', () => {
    const base = sale().taxes[0]!;
    const invoice = sale({
      taxes: [
        { ...base, tax_profile_id: 'tp1', tax_minor: 20_000 },
        { ...base, tax_profile_id: 'tp2', tax_minor: 8_550 },
        { ...base, tax_profile_id: 'tp3', tax_code: 'FED', label: 'FED', rate_bp: 100, tax_minor: 1_000 },
      ],
    });
    const doc = buildReceiptDoc(receiptInput({ invoice }), ctx());
    const pst = texts(doc).filter((x) => x.startsWith('PST'));
    expect(pst).toHaveLength(1);
    expect(pst[0]).toContain('285.50');
    expect(lineWith(doc, 'FED 1% (card)')).toMatch(/ 10$/);
  });

  // ⚠️ SL-4: the registrations on one line ("NTN 1234567-8   Sales tax reg. 32-…"), wrapped when too long
  it('[05 #34 doc half H9-5, SL-4] every seller registration prints with its label, on one line', () => {
    const invoice = sale({
      fiscal: snapshot({
        receipt: { ...snapshot().receipt, tax_reg_labels: [{ code: 'NTN', label: 'NTN' }, { code: 'STRN', label: 'Sales tax reg.' }] },
        seller_registrations: [
          { code: 'NTN', number: '1234567-8' },
          { code: 'STRN', number: '32-77-8761-123-45' },
        ],
      }),
    });
    const doc = buildReceiptDoc(receiptInput({ invoice }), ctx());
    expect(texts(doc)).toContain('NTN 1234567-8   Sales tax reg. 32-77-8761-123-45');
  });

  it('[05 B29] {tax_reg_no} in a header line expands to every registration; variables are substituted', () => {
    const invoice = sale({
      fiscal: snapshot({
        seller_registrations: [
          { code: 'NTN', number: '1' },
          { code: 'XX', number: '2' },
        ],
      }),
    });
    const template = {
      header_lines: ['{tax_reg_no}', '{address} / {phone}', 'Bill {bill_no} {date} {cashier}'],
      show: { tax_reg_no: false, address: false, phone: false, cashier: false, order_no: false, bill_no: false },
    };
    const doc = buildReceiptDoc(receiptInput({ invoice }), ctx(48, template));
    expect(texts(doc)).toContain('NTN 1');
    // a value is never re-read as a replacement pattern or a variable
    const odd = sale({ fiscal: snapshot({ seller_registrations: [{ code: 'NTN', number: "$& $' {cashier}" }] }) });
    expect(texts(buildReceiptDoc(receiptInput({ invoice: odd }), ctx(48, template)))).toContain("NTN $& $' {cashier}");
    // a code with no label in the snapshot prints its code
    expect(texts(doc)).toContain('XX 2');
    expect(texts(doc)).toContain('Lake City, Lahore / 042-1111111');
    expect(texts(doc)).toContain('Bill AC1S000123 19 Nov 2026 1:22 PM Bilal');
    expect(lineWith(doc, 'Bill AC1S000123 ')).toBe('Bill AC1S000123 19 Nov 2026 1:22 PM Bilal'); // show.bill_no / cashier off: no Bill line
  });

  it('[05 B29] show toggles hide address, phone, registrations, cashier, order and bill lines', () => {
    const show = { tax_reg_no: false, address: false, phone: false, cashier: false, order_no: false, bill_no: false };
    const doc = buildReceiptDoc(receiptInput(), ctx(48, { show }));
    const all = joined(doc);
    expect(all).not.toContain('Lake City, Lahore');
    expect(all).not.toContain('042-1111111');
    expect(all).not.toContain('1234567-8');
    expect(all).not.toContain('Bilal');
    expect(all).not.toContain('AC1S000123');
    expect(lineWith(doc, 'T7')).toContain('1:22 PM');
  });

  it('[05 #34 doc half] discount, service charge, cash payment, change and the drawer block', () => {
    const invoice = sale({
      discount_minor: 10_000,
      service_charge: { amount_minor: 20_000, tax_profile_id: null, taxes: [] },
    });
    const doc = buildReceiptDoc(
      receiptInput({ invoice, payments: [cash(700_000)], change_minor: 100_400 }),
      ctx(),
    );
    expect(lineWith(doc, 'Discount')).toContain('-100');
    expect(lineWith(doc, 'Service charge')).toContain('200');
    expect(lineWith(doc, 'Cash given'), 'no tendered amount → the amount').toMatch(/ 7,000$/);
    expect(lineWith(doc, 'Change')).toMatch(/ 1,004$/);
    // README P6: the tendered amount, then the change (bold)
    const given = buildReceiptDoc(receiptInput({ invoice, payments: [{ ...cash(700_000), tendered_minor: 1_000_000 }], change_minor: 400_400 }), ctx());
    expect(lineWith(given, 'Cash given')).toMatch(/ 10,000$/);
    expect(given.blocks.find((b) => 'text' in b && b.text.startsWith('Change'))).toMatchObject({ bold: true });
    expect(hasDrawer(doc)).toBe(true);
  });

  it('[05 #34 doc half] drawer block only with a cash in or out payment', () => {
    expect(hasDrawer(buildReceiptDoc(receiptInput({ payments: [card] }), ctx()))).toBe(false);
    expect(hasDrawer(buildReceiptDoc(receiptInput({ payments: [] }), ctx()))).toBe(false);
    const out = { mode_name: 'Cash', payment_class: 'cash', direction: 'out', amount_minor: 500 } as const;
    const doc = buildReceiptDoc(receiptInput({ payments: [card, out] }), ctx());
    expect(hasDrawer(doc)).toBe(true);
    expect(lineWith(doc, 'Cash refund')).toMatch(/ -5$/);
  });

  it('[05 #34 doc half B21] fiscalized and unanswered → FISCAL NUMBER PENDING; not fiscalized → no fiscal block', () => {
    const fiscalized = sale({
      fiscal: snapshot({ adapter_key: 'PRA', pos_id: 'P1', required: true, receipt: { ...snapshot().receipt, fiscal_number_label: 'PRA invoice no.' } }),
    });
    const pending = buildReceiptDoc(receiptInput({ invoice: fiscalized, fiscal: PENDING }), ctx());
    // ⚠️ SL-4 (README P8): the inverse "PRA NUMBER PENDING" bar and "ask for a reprint"
    expect(pending.blocks).toContainEqual({ text: 'PRA NUMBER PENDING', w: 1, h: 1, bold: true, inverse: true, align: 'center' });
    expect(texts(pending)).toContain('Ask for a reprint to get the number');
    expect(joined(pending)).not.toContain('PRA invoice no.');
    const plain = buildReceiptDoc(receiptInput(), ctx());
    expect(joined(plain)).not.toContain('NUMBER');
  });

  it('[05 P0.19a §3.1, §3.15, §6.12 step 7, G-1] fiscal block only when fiscalized: required + adapter none → none; required + a real adapter → PENDING', () => {
    // §3.15 "Not fiscalized (adapter none …)": the receipt has no fiscal block, whatever `required` says.
    const noneRequired = sale({ fiscal: snapshot({ adapter_key: 'none', required: true }) });
    const plain = buildReceiptDoc(receiptInput({ invoice: noneRequired }), ctx());
    expect(joined(plain)).not.toContain('NUMBER');
    // R-11: a fiscal state that disagrees with the snapshot is a caller bug, refused (outbox and docs agree, P0.19a)
    expect(() => buildReceiptDoc(receiptInput({ invoice: noneRequired, fiscal: acked('N9') }), ctx())).toThrow(RangeError);
    const noneCredit = { ...noneRequired, series: 'credit' as const, invoice_id: 'cr1', invoice_ref: 'AC1C000007', ref_invoice_id: 'inv1', ref_invoice_ref: 'AC1S000123' };
    expect(joined(buildCreditNoteDoc({ invoice: noneCredit, buyer_id: null, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null }, ctx()))).not.toContain('NUMBER');
    // A required snapshot under a real (test) adapter is fiscalized: PENDING until the answer.
    const testRequired = sale({ fiscal: snapshot({ adapter_key: TEST_ADAPTER, pos_id: 'P1', required: true }) });
    expect(texts(buildReceiptDoc(receiptInput({ invoice: testRequired, fiscal: PENDING }), ctx()))).toContain('TEST NUMBER PENDING');
    // Not required under a real adapter (fiscalize: false order type): no block.
    const testNotRequired = sale({ fiscal: snapshot({ adapter_key: TEST_ADAPTER, pos_id: 'P1', required: false }) });
    expect(joined(buildReceiptDoc(receiptInput({ invoice: testNotRequired }), ctx()))).not.toContain('NUMBER');
  });

  it('[05 #61 doc half, DB-16] a reprint after the answer shows DUPLICATE #n and the fiscal number with its label; before it, PENDING', () => {
    const fiscalized = sale({
      fiscal: snapshot({ adapter_key: 'PRA', pos_id: 'P1', required: true, receipt: { ...snapshot().receipt, fiscal_number_label: 'PRA invoice no.' } }),
    });
    const before = buildReceiptDoc(receiptInput({ invoice: fiscalized, fiscal: PENDING, duplicate: DUP }), ctx());
    // ⚠️ SL-5: the inverse 2×2 DUPLICATE #n bar and who / when, first (replaces ** REPRINT **)
    expect(before.blocks.slice(0, 2)).toEqual([
      { text: 'DUPLICATE #2', w: 2, h: 2, bold: true, inverse: true, align: 'center' },
      { text: 'Reprinted by Sana - 1:22 PM', align: 'center', bold: true },
    ]);
    expect(joined(before)).not.toContain('REPRINT');
    expect(texts(before)).toContain('PRA NUMBER PENDING');
    const after = buildReceiptDoc(receiptInput({ invoice: fiscalized, duplicate: DUP, fiscal: acked('1234ABC') }), ctx());
    expect(lineWith(after, 'PRA invoice no.')).toContain('1234ABC');
    expect(joined(after)).not.toContain('PENDING');
    // no label in the snapshot → a neutral label
    const unlabelled = sale({ fiscal: snapshot({ adapter_key: TEST_ADAPTER, pos_id: 'P1', required: true }) });
    expect(lineWith(buildReceiptDoc(receiptInput({ invoice: unlabelled, fiscal: acked('N9') }), ctx()), 'N9')).toBe(
      lineWith(buildReceiptDoc(receiptInput({ invoice: unlabelled, fiscal: acked('N9') }), ctx()), 'TEST invoice'),
    );
    // a fiscal number never prints on an invoice that is not fiscalized: the builder refuses the state (R-11)
    expect(() => buildReceiptDoc(receiptInput({ fiscal: acked('N9') }), ctx())).toThrow(RangeError);
  });

});

describe('credit note', () => {
  function credit(over: Partial<FiscalCreditInvoiceFields> = {}): FiscalCreditInvoiceFields {
    return { ...sale(), series: 'credit', invoice_id: 'cr1', invoice_ref: 'AC1C000007', ref_invoice_id: 'inv1', ref_invoice_ref: 'AC1S000123', ...over };
  }

  it('[05 §3.16 Q-3] credit note: title, its number, the original, amounts, and the last 4 of a buyer ID only', () => {
    const doc = buildCreditNoteDoc(
      { invoice: credit(), buyer_id: { type_label: 'CNIC', last4: '4567' }, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null },
      ctx(),
    );
    expect(texts(doc)).toContain('CREDIT NOTE');
    expect(lineWith(doc, 'Credit note')).toContain('AC1C000007');
    expect(lineWith(doc, 'Against invoice')).toContain('AC1S000123');
    expect(lineWith(doc, 'PST 5% (card)')).toContain('285.50');
    expect(lineWith(doc, 'Rounding')).toContain('+0.50');
    expect(lineWith(doc, 'TOTAL CREDIT')).toContain('Rs 5,996');
    expect(lineWith(doc, 'CNIC')).toBe('CNIC: ****4567');
    expect(hasDrawer(doc)).toBe(false);
  });

  it('[05 §3.16 Q-3] a longer value passed as last4 still prints 4 characters only', () => {
    const doc = buildCreditNoteDoc(
      { invoice: credit(), buyer_id: { type_label: 'CNIC', last4: '3520212345671' }, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null },
      ctx(),
    );
    expect(joined(doc)).not.toContain('352021234');
    expect(lineWith(doc, 'CNIC')).toBe('CNIC: ****5671');
  });

  it('[05 B21] fiscalized credit: PENDING before the answer, the number after; no buyer line without a buyer', () => {
    const invoice = credit({ fiscal: snapshot({ adapter_key: TEST_ADAPTER, pos_id: 'P1', required: true, receipt: { ...snapshot().receipt, fiscal_number_label: 'PRA invoice no.' } }) });
    const before = buildCreditNoteDoc({ invoice, buyer_id: null, fiscal: PENDING, duplicate: null, cashier_name: null }, ctx());
    expect(texts(before)).toContain('TEST NUMBER PENDING');
    const after = buildCreditNoteDoc({ invoice, buyer_id: null, fiscal: acked('C55'), duplicate: { ...DUP, n: 3 }, cashier_name: null }, ctx());
    expect(lineWith(after, 'PRA invoice no.')).toContain('C55');
    expect(texts(after)[0]).toBe('DUPLICATE #3'); // ⚠️ SL-5
    expect(joined(after)).not.toContain('****');
  });
});

describe('X / Z report', () => {
  function report(over: Partial<ReportDocInput> = {}): ReportDocInput {
    return {
      kind: 'z',
      z_no: 41,
      business_date: '2026-11-19',
      issued_at: ISSUED_AT,
      currency_code: 'PKR',
      sales: {
        invoice_count: 2,
        gross_minor: 1_142_000,
        discounts: { count: 1, value_minor: 10_000, by_reason: [{ reason_code: 'regular_customer', count: 1, value_minor: 10_000 }], entries: [{ requester_staff_id: 's1', approver_staff_id: 's9', method: 'approval', value_minor: 10_000 }] },
        service_charge_minor: 0,
        net_minor: 1_132_000,
        taxes: [{ tax_code: 'PST', label: 'PST', tax_profile_id: 'tp1', payment_class: 'cash', rate_bp: 1600, tax_minor: 181_120 }],
        rounding_minor: -20,
        total_minor: 1_313_100,
      },
      credits: { count: 1, value_minor: 662_400, by_reason: [{ reason_code: 'wrong_item_billed', count: 1, value_minor: 662_400 }] },
      net_after_credits_minor: 650_700,
      payments_by_mode: [{ mode_name: 'Cash', in_minor: 1_400_000, out_minor: 662_400, change_minor: 86_900 }],
      comps: { value_minor: 0, voided_minor: 0, removals: { count: 0, value_minor: 0 } },
      voids: [{ disposition: 'wastage', count: 1, value_minor: 19_100 }, { disposition: null, count: 2, value_minor: 5_000 }],
      reopens: { count: 1, value_minor: 662_400, entries: [{ requester_staff_id: 's1', approver_staff_id: null }] },
      petty_cash: [{ category_name: 'Vegetables', kind: 'out', amount_minor: 120_000 }],
      open_advances: [{ staff_id: 's2', amount_minor: 50_000, age_minutes: 300 }],
      shifts: [
        { staff_id: 's1', float_minor: 500_000, expected_minor: 1_150_700, counted_minor: 1_150_000, variance_minor: -700, skipped: false, signoff_state: 'pending sign-off' },
        { staff_id: 's2', float_minor: 0, expected_minor: 200_000, counted_minor: null, variance_minor: null, skipped: true, signoff_state: null },
      ],
      variance_signoffs: [{ shift_date: '2026-11-18', staff_id: 's3', amount_minor: -1_000, outcome: 'approved', approver_staff_id: 's9', at: ISSUED_AT }],
      pending_signoffs: [{ shift_date: '2026-11-19', staff_id: 's1', amount_minor: -700 }],
      takings_by_taker: [{ staff_id: 's1', amount_minor: 737_600 }],
      full_refunds: { count: 0, value_minor: 0 },
      fiscal: { pending: 1, acked: 3, rejected: 0, not_required: 0 },
      bills: { count: 2, average_minor: 656_550 },
      open_bills: [],
      carried_over: [{ label: '#12', carried_in: true }],
      brought_forward: [{ mode_name: 'Cash', staff_id: 's1', amount_minor: 0 }],
      carried_forward: [{ mode_name: 'Card', staff_id: 's1', amount_minor: 30_000 }],
      ...over,
    };
  }
  const names = { s1: 'Bilal', s2: 'Usman', s3: 'Ali', s9: 'Arslan' };

  it('[05 v1.0.70 QA12-10] SALES reads Gross → Discounts → Net sales (items) → Service charge → Tax → Rounding → Total; the figures unchanged', () => {
    const r = buildReportDoc(report({ sales: { ...report().sales, service_charge_minor: 44_100, total_minor: 1_357_200 } }), names, ctx(48));
    const at = (label: string) => texts(r).findIndex((l) => l.startsWith(label));
    const order = ['Gross', 'Discounts', 'Net sales (items)', 'Service charge', 'PST', 'Rounding', 'Total'].map(at);
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(lineWith(r, 'Net sales (items)')).toMatch(/ 11,320$/);
    expect(lineWith(r, 'Service charge')).toMatch(/ 441$/);
    expect(texts(r).some((l) => /^Net\s+\d/.test(l))).toBe(false);
  });
  // ⚠️ 05 DZ-7 (QA, owner 2026-12-21, D-4 → 12 v1.6 R-2; QA R3-13 (4)): delivery charges their own line, under Net sales
  it('[05 DZ-7, owner D-4] "Delivery charges" right under "Net sales (items)", before the service charge; absent → no line', () => {
    const sales = { ...report().sales, gross_minor: 1_122_000, net_minor: 1_112_000, delivery_charge_minor: 20_000 };
    const r = buildReportDoc(report({ sales }), names, ctx(48));
    const at = (label: string) => texts(r).findIndex((l) => l.startsWith(label));
    const order = ['Gross', 'Discounts', 'Net sales (items)', 'Delivery charges', 'Service charge', 'PST', 'Rounding', 'Total'].map(at);
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(at('Delivery charges')).toBe(at('Net sales (items)') + 1);
    expect(lineWith(r, 'Delivery charges')).toMatch(/ 200$/);
    expect(lineWith(r, 'Net sales (items)')).toMatch(/ 11,120$/);
    expect(lineWith(r, 'Rounding')).toMatch(/ 0$/);
    for (const cols of [32, 48] as const) expect(lineWith(buildReportDoc(report({ sales }), names, ctx(cols)), 'Delivery charges')).toBeDefined();
    expect(lineWith(buildReportDoc(report(), names, ctx(48)), 'Delivery charges')).toBeUndefined();
  });
  // ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the returns on their own line, with the approving manager(s)
  it('[05 v1.0.103 D-19, owner D-19] CREDITS: "Returns (n)" after Full refunds, then one row per approver; absent → no line', () => {
    const returns = { count: 3, value_minor: 95_000, approvers: [{ approver_staff_id: 's3', count: 1, value_minor: 20_000 }, { approver_staff_id: 's9', count: 2, value_minor: 75_000 }] };
    for (const cols of [32, 48] as const) {
      const r = buildReportDoc(report({ returns }), names, ctx(cols));
      const t = texts(r);
      const i = t.findIndex((l) => l.startsWith('Returns (3)'));
      expect(i).toBe(t.findIndex((l) => l.startsWith('Full refunds')) + 1);
      expect(t[i]).toMatch(/ 950$/);
      expect(t[i + 1]).toMatch(/^ {2}approved by Ali \(1\)\s+200$/);
      expect(t[i + 2]).toMatch(/^ {2}approved by Arslan \(2\)\s+750$/);
      expect(t[i + 3]).toMatch(/^Net \(sales - credits\)/);
    }
    expect(lineWith(buildReportDoc(report(), names, ctx(48)), 'Returns (')).toBeUndefined();
  });
  it('[05 v1.0.67 SM-11 (system map B10.6)] "Invoices (each split part)" and "Bills (split bill = 1)" — numbers unchanged, fit 32 cols', () => {
    for (const cols of [32, 48] as const) {
      const r = buildReportDoc(report(), names, ctx(cols));
      expect(lineWith(r, 'Invoices (each split part)')).toMatch(/ 2$/);
      expect(lineWith(r, 'Bills (split bill = 1)')).toMatch(/ \d+$/);
    }
  });

  it('[05 §6.26 doc half] Z: title, date, currency, sales, tax by code / profile / class with rate, rounding on its own line', () => {
    const doc = buildReportDoc(report(), names, ctx());
    expect(texts(doc)).toContain('DAY REPORT DR-0041'); // ⚠️ 05 v1.0.50 R3-Q5 (F45): was 'Z REPORT #41'; ⚠️ v1.0.54 R5-53: the DR number
    expect(texts(doc).join('\n')).not.toMatch(/\bZ\b/);
    expect(joined(doc)).toContain('2026-11-19');
    expect(joined(doc)).toContain('PKR');
    expect(lineWith(doc, 'Invoices')).toContain('2');
    expect(lineWith(doc, 'Gross')).toMatch(/ 11,420$/); // ⚠️ 05 v1.0.54 R5-17: whole rupees
    expect(lineWith(doc, 'PST 16% cash')).toMatch(/ 1,811$/);
    expect(joined(doc)).not.toContain('tp1'); // ⚠️ 05 v1.0.54 R5-53: no profile id
    expect(lineWith(doc, 'Rounding')).toMatch(/ 0$/);
    expect(lineWith(doc, 'Net (sales - credits)')).toMatch(/ 6,507$/);
    expect(lineWith(doc, 'Regular customer')).toMatch(/ 100$/); // ⚠️ 05 v1.0.54 R5-53: a label, never the key
  });

  // ⚠️ 05 v1.0.76 QA17-13 (MINOR, lead ruling): the DR lists its own unverified wallets (today's too) under their own
  // heading, never under COMPS, VOIDS, REOPENS; none → no heading
  it('[05 v1.0.76 QA17-13] WALLETS TO VERIFY: today\'s and the earlier day\'s, under their own heading (never under COMPS, VOIDS, REOPENS)', () => {
    const unverified = {
      count: 2,
      amount_minor: 136_000,
      entries: [
        { payment_id: 'p1', mode_name: 'JazzCash', amount_minor: 86_000, taken_by_staff_id: 's3', state: 'unverified' as const },
        { payment_id: 'p0', mode_name: 'Easypaisa', amount_minor: 50_000, taken_by_staff_id: 's3', state: 'unverified' as const, from_business_date: '2026-12-08' },
      ],
    };
    const t = texts(buildReportDoc(report({ unverified }), names, ctx()));
    const head = t.indexOf('WALLETS TO VERIFY');
    expect(head).toBeGreaterThan(t.indexOf('COMPS, VOIDS, REOPENS'));
    expect(t.slice(head + 1, head + 3).map((x) => x.replace(/\s+/g, ' '))).toEqual(['To verify JazzCash Ali 860', 'To verify Easypaisa Ali from 2026-12-08 500']);
    const comps = t.slice(t.indexOf('COMPS, VOIDS, REOPENS'), head);
    expect(comps.some((x) => x.includes('To verify'))).toBe(false);
    expect(joined(buildReportDoc(report(), names, ctx()))).not.toContain('WALLETS TO VERIFY');
  });

  it('[05 v1.0.41 DB-9, #65u] the "Cash to safe" line when the report has it; an older Z without it prints none', () => {
    expect(lineWith(buildReportDoc(report({ cash_to_safe: { count: 2, amount_minor: 7_500_000 } }), names, ctx()), 'Cash to safe (2)')).toMatch(/ 75,000$/);
    expect(joined(buildReportDoc(report(), names, ctx()))).not.toContain('Cash to safe');
  });

  it('[05 §6.26 H16-5] staff ids are shown by the names passed in; an unknown id prints the id', () => {
    const doc = buildReportDoc(report(), { s1: 'Bilal' }, ctx());
    expect(joined(doc)).toContain('Bilal');
    expect(joined(doc)).toContain('s2');
    expect(joined(doc)).not.toContain('Arslan');
  });

  it('[05 §6.26] shifts: float, expected, counted, variance, skipped flag and sign-off state; payments by mode', () => {
    const doc = buildReportDoc(report(), names, ctx());
    const all = joined(doc);
    expect(all).toContain('Bilal');
    expect(lineWith(doc, 'Expected cash')).toMatch(/ 11,507$/);
    expect(lineWith(doc, '  Difference')).toMatch(/ -7$/); // ⚠️ 05 v1.0.54 R5-49: "Difference", never "Variance"
    expect(all).toContain('pending sign-off');
    expect(all).toContain('count skipped');
    expect(lineWith(doc, 'Change')).toMatch(/ 869$/);
    expect(lineWith(doc, 'Carried forward')).toMatch(/ 300$/);
    expect(all).toContain('carried in');
  });

  it('[05 §6.26 B23] X: expected cash is hidden for a shift not counted; open bills listed with the flag', () => {
    const doc = buildReportDoc(
      report({ kind: 'x', z_no: null, open_bills: [{ identifier: 'T4', open_minutes: 300, flagged: true }] }),
      names,
      ctx(),
    );
    expect(texts(doc)).toContain('TODAY SO FAR (DAY NOT CLOSED)'); // ⚠️ 05 v1.0.50 R3-Q5: was 'X REPORT (DAY NOT CLOSED)'
    const usman = texts(doc).indexOf('Usman - count skipped');
    expect(usman).toBeGreaterThan(-1);
    const nextShift = texts(doc).slice(usman + 1);
    expect(nextShift.find((t) => t.trim().startsWith('Expected'))).toContain('hidden');
    expect(nextShift.find((t) => t.trim().startsWith('Difference'))).not.toContain('-7');
    // the counted shift still shows its expected cash on the X
    expect(lineWith(doc, 'Expected')).toMatch(/ 11,507$/);
    expect(lineWith(doc, 'T4')).toContain('OPEN TOO LONG');
    // the Z never hides it
    const z = buildReportDoc(report(), names, ctx());
    expect(joined(z)).not.toContain('hidden');
  });

  it('[03c v1.0.17 SL-2] no document ends with a feed: the cut alone (receipt + its drawer kick after it)', () => {
    const credit = { ...sale(), series: 'credit' as const, invoice_id: 'cr1', invoice_ref: 'AC1C000007', ref_invoice_id: 'inv1', ref_invoice_ref: 'AC1S000123' };
    const all = [
      buildReportDoc(report(), names, ctx()),
      buildReceiptDoc(receiptInput(), ctx()),
      buildCreditNoteDoc({ invoice: credit, buyer_id: null, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null }, ctx()),
    ];
    for (const doc of all) {
      expect(doc.blocks.some((b) => 'feed' in b)).toBe(false);
      expect(doc.blocks.at(-1)).toEqual({ cut: true });
    }
    expect(buildReceiptDoc(receiptInput({ payments: [cash(599_600)] }), ctx()).blocks.slice(-2)).toEqual([{ cut: true }, { drawer: true }]);
  });

  it('[05 §6.26] fiscal counts and voids by disposition', () => {
    const doc = buildReportDoc(report(), names, ctx());
    expect(lineWith(doc, 'Pending')).toContain('1');
    expect(lineWith(doc, 'Acked')).toContain('3');
    expect(lineWith(doc, 'wastage')).toMatch(/ 191$/);
    expect(lineWith(doc, 'no disposition')).toMatch(/ 50$/);
  });

  it('[05 v1.0.76 QA17 NIT 36] a return reason prints the words the cashier picked ("Took too long", never "Late")', () => {
    const by_reason = [{ reason_code: 'late', count: 1, value_minor: 10_000 }, { reason_code: 'cold', count: 1, value_minor: 5_000 }];
    const r = buildReportDoc(report({ credits: { count: 2, value_minor: 15_000, by_reason } }), names, ctx(48));
    expect(lineWith(r, '  Took too long (1)')).toMatch(/ 100$/);
    expect(lineWith(r, '  Cold / not fresh (1)')).toMatch(/ 50$/);
    expect(texts(r).some((x) => /^ {2}Late \(/.test(x))).toBe(false);
  });

  it('[05 v1.0.76 QA17 NIT 29] the 5% on wallets and card is "digital", never "card"', () => {
    const r = buildReportDoc(report({ sales: { ...report().sales, taxes: [{ tax_code: 'PST', label: 'PST', tax_profile_id: 'tp1', payment_class: 'digital', rate_bp: 500, tax_minor: 5_000 }] } }), names, ctx(48));
    expect(lineWith(r, 'PST 5% digital')).toMatch(/ 50$/);
    expect(texts(r).some((x) => /% card\b/.test(x))).toBe(false);
  });

  it('[05 v1.0.76 QA17 NIT 42] a discount nobody had to approve reads "Zain · direct", never "Zain / - Direct"', () => {
    const entries = [{ requester_staff_id: 's1', approver_staff_id: null, method: 'direct', value_minor: 20_100 }];
    const r = buildReportDoc(report({ sales: { ...report().sales, discounts: { ...report().sales.discounts, entries } } }), names, ctx(48));
    expect(texts(r).some((x) => /^ {2}Bilal \/ - Direct/.test(x))).toBe(false);
    expect(lineWith(r, '  Bilal · direct')).toMatch(/ 201$/);
    expect(lineWith(buildReportDoc(report(), names, ctx(48)), '  Bilal / Arslan')).toMatch(/ 100$/);
  });
});

describe('[05 v1.0.54 QA5] the day report slip: its number, cash-only expected, spec words, labels, whole rupees', () => {
  const day = (over: Partial<ReportDocInput> = {}): ReportDocInput => ({
    kind: 'z',
    z_no: 1,
    business_date: '2026-12-01',
    issued_at: ISSUED_AT,
    currency_code: 'PKR',
    sales: {
      invoice_count: 33,
      gross_minor: 7_000_000,
      discounts: { count: 1, value_minor: 10_000, by_reason: [{ reason_code: 'regular_customer', count: 1, value_minor: 10_000 }], entries: [] },
      service_charge_minor: 0,
      net_minor: 6_990_000,
      taxes: [{ tax_code: 'PST', label: 'Sales tax', tax_profile_id: '01M8RZAE8S0FJ3K8NMR967NBHR', payment_class: 'cash', rate_bp: 1600, tax_minor: 515_652 }], // ⚠️ 05 v1.0.74 QA16-9: the fixture adds up (69,900 + 5,156.52 + 1.48 = 75,058; was 11,184.48, which never reached its Total)
      rounding_minor: 148,
      total_minor: 7_505_800,
    },
    credits: { count: 1, value_minor: 54_800, by_reason: [{ reason_code: 'cold', count: 1, value_minor: 54_800 }] },
    net_after_credits_minor: 7_505_800,
    payments_by_mode: [{ mode_name: 'Cash', in_minor: 4_548_500, out_minor: 54_800, change_minor: 20_800 }],
    comps: { value_minor: 0, voided_minor: 0, removals: { count: 0, value_minor: 0 } },
    voids: [{ disposition: 'wastage', count: 1, value_minor: 190_000 }],
    reopens: { count: 0, value_minor: 0, entries: [] },
    petty_cash: [],
    open_advances: [],
    shifts: [{ staff_id: 'sana', float_minor: 500_000, expected_minor: 1_273_800, counted_minor: 1_280_000, variance_minor: 6_200, not_received_minor: 303_100, skipped: false, signoff_state: null }],
    variance_signoffs: [{ shift_date: '2026-12-01', staff_id: 'ali', amount_minor: -70_000, outcome: 'approved', approver_staff_id: 'imran', at: ISSUED_AT }],
    pending_signoffs: [],
    takings_by_taker: [],
    full_refunds: { count: 0, value_minor: 0 },
    fiscal: { pending: 0, acked: 0, rejected: 0, not_required: 33 },
    bills: { count: 31, average_minor: 242_123 },
    open_bills: [],
    carried_over: [],
    brought_forward: [],
    carried_forward: [],
    not_received: { count: 2, amount_minor: 303_100 },
    ...over,
  });
  const names = { sana: 'Sana', ali: 'Ali', imran: 'Imran' };

  it('[R5-53] the title carries the number "DR-0001"', () => {
    expect(texts(buildReportDoc(day(), names, ctx()))).toContain('DAY REPORT DR-0001');
  });

  it('[05 v1.0.56 L2 R5-51] the day report\'s methods print "Card - HBL" (payments by mode, brought / carried forward)', () => {
    const all = joined(buildReportDoc(day({
      payments_by_mode: [{ mode_name: 'Card · HBL', in_minor: 449_300, out_minor: 0, change_minor: 0 }],
      brought_forward: [{ mode_name: 'Card · Meezan', staff_id: 'sana', amount_minor: 100 }],
      carried_forward: [{ mode_name: 'Card · Meezan', staff_id: 'ali', amount_minor: 100 }],
    }), names, ctx()));
    expect(all).toMatch(/^Card - HBL$/m);
    expect(all).toContain('Brought forward Card - Meezan Sana');
    expect(all).toContain('Carried forward Card - Meezan Ali');
    expect(all).not.toContain('·');
  });

  it('[R5-39 BLOCKER] Sana: Expected 12,738 (cash only), Counted 12,800, Difference +62, Wallet not received 3,031 its own line', () => {
    const doc = buildReportDoc(day(), names, ctx());
    expect(lineWith(doc, 'Expected cash')).toMatch(/12,738$/);
    expect(lineWith(doc, 'Counted')).toMatch(/12,800$/);
    expect(lineWith(doc, '  Difference')).toMatch(/\+62$/);
    expect(lineWith(doc, '  Wallet not received')).toMatch(/-3,031$/);
    expect(joined(doc)).not.toContain('15,769');
    expect(joined(doc)).not.toContain('2,969');
  });

  it('[05 v1.0.62 QA9-20 (R9-20)] two shifts of one person are told apart by their times: "Ali 9:00 AM-1:30 PM"; an open shift "-open"', () => {
    const at = (h: number, m: number) => Date.UTC(2026, 10, 19, h - 5, m); // PKT
    const sh = { float_minor: 0, expected_minor: 0, counted_minor: 0, variance_minor: 0, skipped: false, signoff_state: null };
    const doc = buildReportDoc(day({ shifts: [
      { staff_id: 'ali', ...sh, opened_at: at(9, 0), closed_at: at(13, 30) },
      { staff_id: 'ali', ...sh, opened_at: at(14, 5), closed_at: null },
      { staff_id: 'sana', ...sh },
    ] }), names, ctx());
    const t = texts(doc);
    expect(t).toContain('Ali 9:00 AM-1:30 PM');
    expect(t).toContain('Ali 2:05 PM-open');
    expect(t, 'a Z issued before v1.0.62 has no times: the name alone (R29)').toContain('Sana');
  });

  it('[05 v1.0.62 QA9-3 (R9-3)] a sign-off line says Extra / Short and the counter\'s reason; a pending one too', () => {
    const doc = buildReportDoc(day({
      variance_signoffs: [{ shift_date: '2026-12-01', staff_id: 'sana', amount_minor: 6_200, outcome: 'approved', approver_staff_id: 'imran', at: ISSUED_AT, reason_code: 'unknown' }],
      pending_signoffs: [{ shift_date: '2026-12-01', staff_id: 'ali', amount_minor: -1_000, reason_code: 'change' }],
    }), names, ctx());
    const t = texts(doc);
    expect(lineWith(doc, '2026-12-01 Sana Extra')).toMatch(/\+62$/);
    expect(t).toContain("  Don't know - approved Imran 19 Nov 2026 1:22 PM");
    expect(lineWith(doc, '2026-12-01 Ali Short')).toMatch(/-10$/);
    expect(t).toContain('  Wrong change given');
    // a Z issued before v1.0.62: no reason, the line as before (Extra / Short from the sign)
    expect(texts(buildReportDoc(day(), names, ctx()))).toContain('  approved Imran 19 Nov 2026 1:22 PM');
  });

  it('[R5-49] the spec words: Opening cash, Difference, DIFFERENCE SIGN-OFFS — never Float / Variance', () => {
    const all = joined(buildReportDoc(day(), names, ctx()));
    expect(all).toContain('Opening cash');
    expect(all).toContain('DIFFERENCE SIGN-OFFS');
    expect(all).not.toMatch(/float|variance|machine|tender/i);
  });

  it('[R5-53] no raw IDs or keys: "Sales tax 16% cash", "Regular customer", "Cold"', () => {
    const doc = buildReportDoc(day(), names, ctx());
    const all = joined(doc);
    expect(all).not.toContain('01M8RZAE8S0FJ3K8NMR967NBHR');
    expect(all).not.toMatch(/regular_customer|\bcold\b|_/);
    expect(lineWith(doc, 'Sales tax 16% cash')).toBeDefined();
    expect(lineWith(doc, 'Regular customer')).toBeDefined();
    expect(lineWith(doc, 'Cold')).toBeDefined();
  });

  it('[R5-49 GLOBAL GUARD] no banned word on any slip: receipt, credit note, day report, today so far', () => {
    const BANNED = /\b(tender(ed)?|variances?|floats?|machines?)\b|(^|\s)[XZ](\s|$)|\b[XZ][- ]?reports?\b/i;
    const credit = { ...sale(), series: 'credit' as const, invoice_id: 'cr1', invoice_ref: 'AC1C000007', ref_invoice_id: 'inv1', ref_invoice_ref: 'AC1S000123' };
    const docs = [
      buildReportDoc(day(), names, ctx()),
      buildReportDoc(day({ kind: 'x', z_no: null }), names, ctx()),
      buildReceiptDoc(receiptInput(), ctx()),
      buildCreditNoteDoc({ invoice: credit, buyer_id: null, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null }, ctx()),
    ];
    for (const doc of docs) for (const line of texts(doc)) expect(BANNED.test(line), line).toBe(false);
  });

  it('[R5-18 GLOBAL GUARD] no token written "#7" on a customer slip or the day report (DUPLICATE #n is the reprint counter)', () => {
    const credit = { ...sale(), series: 'credit' as const, invoice_id: 'cr1', invoice_ref: 'QAC000001', ref_invoice_id: 'inv1', ref_invoice_ref: 'QAS000014' };
    const docs = [
      buildReportDoc(day({ kind: 'x', z_no: null, open_bills: [{ identifier: '#7', open_minutes: 5, flagged: false }], carried_over: [{ label: '#12', carried_in: true }] }), names, ctx()),
      buildReceiptDoc(receiptInput({ type_label: 'TOKEN 57' }), ctx()),
      buildCreditNoteDoc({ invoice: credit, buyer_id: null, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null }, ctx()),
    ];
    for (const doc of docs) for (const line of texts(doc)) expect(line.replace(/DUPLICATE #\d+/, ''), line).not.toMatch(/#\d/);
    expect(joined(docs[0]!)).toContain('Token 7 open');
  });

  it('[05 v1.0.68 QA11-6 R11-6, QA11 NIT] the day report: Brought / Carried forward name the carried bills (count + money); the carried list reads "Token 10" / "Parking · LEB 118"', () => {
    const doc = buildReportDoc(
      day({
        brought_bills: { count: 9, amount_minor: 2_679_800 },
        carried_bills: { count: 1, amount_minor: 120_000 },
        carried_over: [{ label: '#10', carried_in: false }, { label: 'PARKING LEB 118 SEDAN', carried_in: false }],
      }),
      names,
      ctx(),
    );
    expect(lineWith(doc, 'Brought forward (9 bills)')).toMatch(/26,798$/);
    expect(lineWith(doc, 'Carried forward (1 bill)')).toMatch(/1,200$/);
    expect(joined(doc)).toContain('Token 10 carried over');
    expect(joined(doc)).toContain('Parking · LEB 118 carried over');
    expect(joined(doc)).not.toContain('PARKING LEB');
  });

  it('[R5-17] whole rupees on the day report: no ".00", rounding Rs 1.48 prints 1', () => {
    const doc = buildReportDoc(day(), names, ctx());
    expect(joined(doc)).not.toMatch(/\d\.\d\d\b/);
    expect(lineWith(doc, 'Rounding')).toMatch(/ 1$/);
    expect(lineWith(doc, 'Gross')).toMatch(/70,000$/);
  });
});

describe('[05 v1.0.54 QA5-56 R5-56] the credit note says how the money went back; a reprinted receipt names its credit notes', () => {
  it('the credit note: "Given back in cash" (S8: always cash from the drawer)', () => {
    const credit = { ...sale(), series: 'credit' as const, invoice_id: 'cr1', invoice_ref: 'QAC000001', ref_invoice_id: 'inv1', ref_invoice_ref: 'QAS000014' };
    const doc = buildCreditNoteDoc({ invoice: credit, buyer_id: null, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null }, ctx());
    expect(lineWith(doc, 'Given back in cash')).toBeDefined();
  });
  it('a receipt reprinted after a return: "Credit note QAC000001  -548" under the total', () => {
    const doc = buildReceiptDoc(receiptInput({ credits: [{ ref: 'QAC000001', amount_minor: 54_800 }] }), ctx());
    expect(lineWith(doc, 'Credit note QAC000001')).toMatch(/-548$/);
    expect(joined(buildReceiptDoc(receiptInput(), ctx()))).not.toContain('Credit note');
  });
});

describe('[05 v1.0.54 QA5-51 R5-51] the check bill lists each method by its real name and tax', () => {
  it('"By Card · HBL / Card · Meezan (tax 5%)", "By Easypaisa (tax 8%)" — never "By card hbl" for every card', () => {
    const doc = buildCheckBillDoc(
      {
        identifier: 'T9', printed_at: ISSUED_AT, lines: [{ name: 'Naan', units: 1, unit_price_minor: 10_000, amount_minor: 10_000 }], subtotal_minor: 10_000, discount_minor: 0, service_charge_minor: 0, taxes: [], rounding_minor: 0,
        cash_total_minor: 11_600, paid_minor: 0, due_minor: 11_600, digital_total_minor: 10_500, prices_include_tax: false, service_charge_taxes: [],
        totals_by_mode: [{ name: 'Cash', rate_bp: null, total_minor: 11_600 }, { name: 'Card · HBL / Card · Meezan', rate_bp: 500, total_minor: 10_500 }, { name: 'Easypaisa', rate_bp: 800, total_minor: 10_800 }],
      },
      ctx(),
    );
    // ⚠️ 05 v1.0.56 L2 (R5-51): on paper "·" in a method name prints "-" (never the space of 03c §3.6's table)
    expect(lineWith(doc, 'By Card - HBL / Card - Meezan (tax 5%)')).toContain('Rs 105');
    expect(lineWith(doc, 'By Easypaisa (tax 8%)')).toContain('Rs 108');
    expect(joined(doc)).not.toMatch(/By card hbl/);
  });
});

describe('[05 v1.0.56 L2 R5-51] "·" in a method name prints "-" on every slip ("Card - HBL"); screens keep "·"', () => {
  const hbl = { mode_name: 'Card · HBL', payment_class: 'digital', direction: 'in', amount_minor: 36_900, reference: '48K291', mode_kind: 'card' } as const;
  it('the receipt: "Card - HBL  369", never "Card   HBL"', () => {
    const doc = buildReceiptDoc(receiptInput({ payments: [hbl] }), ctx());
    expect(lineWith(doc, 'Card - HBL')).toMatch(/^Card - HBL +369$/);
    expect(joined(doc)).not.toMatch(/Card {2,}HBL|Card · HBL/);
  });
  it('a refund out on a card method: "Card - Meezan refund"', () => {
    const out = { ...hbl, mode_name: 'Card · Meezan', direction: 'out', amount_minor: 10_000 } as const;
    expect(lineWith(buildReceiptDoc(receiptInput({ payments: [hbl, out] }), ctx()), 'Card - Meezan refund')).toBeDefined();
  });
  it('the check bill\'s first (2×2) method too', () => {
    const doc = buildCheckBillDoc(
      {
        identifier: 'T9', printed_at: ISSUED_AT, lines: [{ name: 'Naan', units: 1, unit_price_minor: 10_000, amount_minor: 10_000 }], subtotal_minor: 10_000, discount_minor: 0, service_charge_minor: 0, taxes: [], rounding_minor: 0,
        cash_total_minor: 10_500, paid_minor: 0, due_minor: 10_500, digital_total_minor: 10_500, prices_include_tax: false, service_charge_taxes: [],
        totals_by_mode: [{ name: 'Card · HBL', rate_bp: null, total_minor: 10_500 }],
      },
      ctx(),
    );
    expect(lineWith(doc, 'CARD - HBL')).toContain('Rs 105');
  });
});

describe('[05 v1.0.54 QA5-52 R5-52] a split-by-person receipt shows the person\'s real quantities', () => {
  it('QAS000015: "1 Halwa Puri 225" was a half share → "1/2 Halwa Puri 225"; "2 Chai 110" (2 × 110 on the bill, half each) → "1 Chai 110"', () => {
    const inv = sale({
      lines: [
        { order_item_id: 'HP', item_id: 'HP', name: 'Halwa Puri', units: 1, unit_price_minor: 45_000, base_minor: 22_500, discount_minor: 0, tax_profile_id: null, fiscal_category: null, taxes: [] },
        { order_item_id: 'CH', item_id: 'CH', name: 'Chai', units: 2, unit_price_minor: 11_000, base_minor: 11_000, discount_minor: 0, tax_profile_id: null, fiscal_category: null, taxes: [] },
        { order_item_id: 'NA', item_id: 'NA', name: 'Naan', units: 3, unit_price_minor: 6_000, base_minor: 18_000, discount_minor: 0, tax_profile_id: null, fiscal_category: null, taxes: [] },
      ],
    } as never);
    const doc = buildReceiptDoc(receiptInput({ invoice: inv }), ctx());
    expect(lineWith(doc, 'Halwa Puri')).toMatch(/^1\/2 of 1 Halwa Puri +225$/); // ⚠️ 05 v1.0.76 QA17 NIT 41
    expect(lineWith(doc, 'Chai')).toMatch(/^ 1 Chai +110$/);
    expect(lineWith(doc, 'Naan')).toMatch(/^ 3 Naan +180$/);
  });

  // ⚠️ 05 v1.0.76 QA17 NIT 41: "1/2 Paye 650" read as half a Paye for 650 — it was half of the 2 Paye (1,300)
  it('[05 v1.0.76 QA17 NIT 41] a share that is not whole units names the whole line: "1/2 of 3 Paye 975", "1/2 of 1 Paye 650"', () => {
    const inv = sale({
      lines: [
        { order_item_id: 'PA', item_id: 'PA', name: 'Paye', units: 3, unit_price_minor: 65_000, base_minor: 97_500, discount_minor: 0, tax_profile_id: null, fiscal_category: null, taxes: [] },
        { order_item_id: 'PB', item_id: 'PB', name: 'Paye', units: 1, unit_price_minor: 130_000, base_minor: 65_000, discount_minor: 0, tax_profile_id: null, fiscal_category: null, taxes: [] },
        { order_item_id: 'HP', item_id: 'HP', name: 'Halwa Puri', units: 1, unit_price_minor: 45_000, base_minor: 22_500, discount_minor: 0, tax_profile_id: null, fiscal_category: null, taxes: [] },
      ],
    } as never);
    const all = texts(buildReceiptDoc(receiptInput({ invoice: inv }), ctx()));
    expect(all.filter((x) => /Paye/.test(x)).map((x) => x.replace(/ +[0-9.,]+$/, ''))).toEqual(['1/2 of 3 Paye', '1/2 of 1 Paye']);
    expect(all.find((x) => x.includes('Halwa Puri'))).toMatch(/^1\/2 of 1 Halwa Puri +225$/);
  });
});

describe('32 and 48 columns', () => {
  it.each([32, 48] as const)('[05 §3.16] %i cols: every two-column line fits the width exactly, the doc carries width_cols', (cols) => {
    const docs = [
      buildReceiptDoc(receiptInput(), ctx(cols)),
      buildCheckBillDoc(
        {
          identifier: 'T7',
          printed_at: ISSUED_AT,
          lines: [{ name: 'Naan', units: 10, unit_price_minor: 19_100, amount_minor: 191_000 }],
          subtotal_minor: 191_000,
          discount_minor: 0,
          service_charge_minor: 0,
          taxes: [],
          rounding_minor: 0,
          cash_total_minor: 191_000,
          paid_minor: 0,
          due_minor: 191_000,
          digital_total_minor: null,
          prices_include_tax: false,
          service_charge_taxes: [],
        },
        ctx(cols),
      ),
    ];
    for (const doc of docs) {
      expect(doc.width_cols).toBe(cols);
      for (const t of texts(doc)) expect(t.length).toBeLessThanOrEqual(cols);
      expect(lineWith(doc, 'Naan')).toHaveLength(cols);
    }
  });

  it('[05 §3.16, SL-4] a label too long for one line wraps beside its amount', () => {
    const longName = 'Special Mutton Karahi With Extra Butter Half Kg';
    const invoice = sale({ lines: [{ ...sale().lines[0]!, name: longName }] });
    const doc = buildReceiptDoc(receiptInput({ invoice }), ctx(32));
    // ⚠️ SL-4 (golden KV): the label wraps beside the amount, which ends its last line
    const i = doc.blocks.findIndex((b) => 'text' in b && b.text.startsWith(' 1 Special Mutton'));
    expect(texts({ blocks: doc.blocks.slice(i, i + 2) })).toEqual([' 1 Special Mutton Karahi', `With Extra Butter Half Kg${' '.repeat(2)}3,800`]);
  });
});

// =============================================================================================================== 4b

/** `left` and `right` spread over `cols` (the builders' two-column line). */
const row = (left: string, right: string, cols: 32 | 48 = 48) => left + ' '.repeat(cols - left.length - right.length) + right;

/** A fiscalized (test adapter) sale whose snapshot asks for a QR from `template`. */
function qrSale(template: string | null, show_qr = true, over: Partial<FiscalSnapshot['receipt']> = {}): FiscalSaleInvoiceFields {
  return sale({
    fiscal: snapshot({
      adapter_key: TEST_ADAPTER,
      pos_id: 'P1',
      required: true,
      receipt: { ...snapshot().receipt, fiscal_number_label: 'PRA invoice no.', show_qr, qr_url_template: template, ...over },
    }),
  });
}
const TEMPLATE = 'https://verify.test/inv?n={fiscal_number}';
const qrBlocks = (doc: Doc) => doc.blocks.filter((b): b is Extract<DocBlock, { qr: string }> => 'qr' in b);

describe('[05 4b] fiscal state (R-11 / G-2, B21, §3.16, §6.22)', () => {
  it('[05 #61 QR half, R-11] rejected → "FISCAL NUMBER NOT ISSUED" on the receipt and its reprint; never PENDING, no number, no QR', () => {
    for (const duplicate of [null, DUP]) {
      const doc = buildReceiptDoc(receiptInput({ invoice: qrSale(TEMPLATE), fiscal: REJECTED, duplicate }), ctx());
      expect(texts(doc)).toContain('TEST NUMBER NOT ISSUED');
      expect(joined(doc)).not.toContain('PENDING');
      expect(joined(doc)).not.toContain('PRA invoice no.');
      expect(qrBlocks(doc)).toEqual([]);
      expect(texts(doc).includes('DUPLICATE #2')).toBe(duplicate !== null);
    }
  });

  it('[05 #61 QR half, R-11] pending → PENDING and no QR, even when the snapshot asks for one', () => {
    const doc = buildReceiptDoc(receiptInput({ invoice: qrSale(TEMPLATE), fiscal: PENDING }), ctx());
    expect(texts(doc)).toContain('TEST NUMBER PENDING');
    expect(joined(doc)).not.toContain('NOT ISSUED');
    expect(qrBlocks(doc)).toEqual([]);
  });

  it('[05 R-11, P0.19a] a state that disagrees with the snapshot is refused: not_required on a fiscalized invoice, any other on a plain one', () => {
    expect(() => buildReceiptDoc(receiptInput({ invoice: qrSale(TEMPLATE), fiscal: NOT_REQUIRED }), ctx())).toThrow(RangeError);
    for (const fiscal of [PENDING, REJECTED, acked('N9')]) {
      expect(() => buildReceiptDoc(receiptInput({ fiscal }), ctx())).toThrow(RangeError);
    }
    expect(() => buildReceiptDoc(receiptInput({ fiscal: NOT_REQUIRED }), ctx())).not.toThrow();
  });

  it('[05 #78, R-11] the credit note follows the same states: rejected → NOT ISSUED, acked → number + QR', () => {
    const invoice = { ...qrSale(TEMPLATE), series: 'credit' as const, invoice_id: 'cr1', invoice_ref: 'AC1C000007', ref_invoice_id: 'inv1', ref_invoice_ref: 'AC1S000123' };
    const base = { invoice, buyer_id: null, duplicate: null, cashier_name: null };
    const rejected = buildCreditNoteDoc({ ...base, fiscal: REJECTED }, ctx());
    expect(texts(rejected)).toContain('TEST NUMBER NOT ISSUED');
    expect(joined(rejected)).not.toContain('PENDING');
    const ok = buildCreditNoteDoc({ ...base, fiscal: acked('C55') }, ctx());
    expect(texts(ok)).toContain(row('PRA invoice no.', 'C55'));
    expect(qrBlocks(ok)).toEqual([{ qr: 'https://verify.test/inv?n=C55' }]);
    expect(() => buildCreditNoteDoc({ ...base, fiscal: NOT_REQUIRED }, ctx())).toThrow(RangeError);
  });
});

describe('[05 4b] QR block (row P-3; B21, §6.22, A3, R-26)', () => {
  it('[05 #61 QR half] acked: the fiscal number line, then the QR block from the snapshot template; no size (the printer decides, R-26)', () => {
    for (const duplicate of [null, DUP]) {
      const doc = buildReceiptDoc(receiptInput({ invoice: qrSale(TEMPLATE), fiscal: acked('FN-000777'), duplicate }), ctx());
      const at = doc.blocks.findIndex((b) => 'qr' in b);
      expect(doc.blocks[at]).toEqual({ qr: 'https://verify.test/inv?n=FN-000777' });
      expect(doc.blocks[at - 1]).toEqual({ text: row('PRA invoice no.', 'FN-000777'), bold: true });
      expect(qrBlocks(doc)).toHaveLength(1);
      expect(joined(doc)).not.toMatch(/PENDING|NOT ISSUED/);
    }
  });

  it('[05 #61 QR half] the answer\'s own qr_payload wins over the template (Appendix P: "unless the answer carries its own payload")', () => {
    const doc = buildReceiptDoc(receiptInput({ invoice: qrSale(TEMPLATE), fiscal: acked('FN-1', 'AUTH-QR-PAYLOAD-1') }), ctx());
    expect(qrBlocks(doc)).toEqual([{ qr: 'AUTH-QR-PAYLOAD-1' }]);
    // and with no template at all
    const noTemplate = buildReceiptDoc(receiptInput({ invoice: qrSale(null), fiscal: acked('FN-1', 'AUTH-QR-PAYLOAD-1') }), ctx());
    expect(qrBlocks(noTemplate)).toEqual([{ qr: 'AUTH-QR-PAYLOAD-1' }]);
  });

  it('[05 #61 QR half] no QR when the snapshot does not ask (show_qr false), or asks with neither template nor payload; the number still prints', () => {
    const off = buildReceiptDoc(receiptInput({ invoice: qrSale(TEMPLATE, false), fiscal: acked('FN-1', 'AUTH-QR') }), ctx());
    expect(qrBlocks(off)).toEqual([]);
    expect(texts(off)).toContain(row('PRA invoice no.', 'FN-1'));
    const nothing = buildReceiptDoc(receiptInput({ invoice: qrSale(null), fiscal: acked('FN-1') }), ctx());
    expect(qrBlocks(nothing)).toEqual([]);
    expect(texts(nothing)).toContain(row('PRA invoice no.', 'FN-1'));
  });

  it('[05 #61 QR half, H9-6] the template is the invoice snapshot\'s; every {fiscal_number} is replaced', () => {
    const doc = buildReceiptDoc(receiptInput({ invoice: qrSale('https://a.test/{fiscal_number}?again={fiscal_number}'), fiscal: acked('N9') }), ctx());
    expect(qrBlocks(doc)).toEqual([{ qr: 'https://a.test/N9?again=N9' }]);
  });

  it('[05 row P-3] the 400 limit counts code points: 400 kept (also 400 astral characters), 401 → no QR block, the number line stays', () => {
    const astral = '\u{1F600}'.repeat(400); // 800 UTF-16 units, 400 code points
    expect(qrBlocks(buildReceiptDoc(receiptInput({ invoice: qrSale(null), fiscal: acked('N9', 'a'.repeat(400)) }), ctx()))).toHaveLength(1);
    expect(qrBlocks(buildReceiptDoc(receiptInput({ invoice: qrSale(null), fiscal: acked('N9', astral) }), ctx()))).toHaveLength(1);
    const over = buildReceiptDoc(receiptInput({ invoice: qrSale(null), fiscal: acked('N9', 'a'.repeat(401)) }), ctx());
    expect(qrBlocks(over)).toEqual([]);
    expect(texts(over)).toContain(row('PRA invoice no.', 'N9'));
    // an empty payload is no QR either (03c's encoder refuses it)
    expect(qrBlocks(buildReceiptDoc(receiptInput({ invoice: qrSale(null), fiscal: acked('N9', '') }), ctx()))).toEqual([]);
  });

  it('[05 #61 QR half, row P-3] renderText at 48 columns: rule, number line, `[QR] <payload>` on one line', () => {
    const doc = buildReceiptDoc(receiptInput({ invoice: qrSale(TEMPLATE), fiscal: acked('FN-000777') }), ctx(48));
    const out = renderText(doc, 48).split('\n');
    const at = out.indexOf(row('PRA invoice no.', 'FN-000777', 48));
    expect(out.slice(at - 1, at + 3)).toEqual(['-'.repeat(48), row('PRA invoice no.', 'FN-000777', 48), '[QR] https://verify.test/inv?n=FN-000777', `${' '.repeat(13)}Scan to verify on TEST`]);
  });

  it('[05 #61 QR half, row P-3, SL-4] renderText at 32 columns: the label, the number on its own line, the `[QR] <payload>` line wrapped at 32', () => {
    const doc = buildReceiptDoc(receiptInput({ invoice: qrSale(TEMPLATE), fiscal: acked('FN-000777') }), ctx(32));
    const out = renderText(doc, 48).split('\n'); // doc.width_cols (32) wins
    const qrLine = '[QR] https://verify.test/inv?n=FN-000777';
    const at = out.indexOf('PRA invoice no.');
    expect(out.slice(at - 1, at + 4)).toEqual(['-'.repeat(32), 'PRA invoice no.', `${' '.repeat(11)}FN-000777`, qrLine.slice(0, 32), qrLine.slice(32)]);
    for (const l of out) expect(l.length).toBeLessThanOrEqual(32);
  });

  it('[05 B17] the check bill never carries a QR or a fill block', () => {
    const doc = buildCheckBillDoc(
      {
        identifier: 'T7',
        printed_at: ISSUED_AT,
        lines: [],
        subtotal_minor: 0,
        discount_minor: 0,
        service_charge_minor: 0,
        taxes: [],
        rounding_minor: 0,
        cash_total_minor: 0,
        paid_minor: 0,
        due_minor: 0,
        digital_total_minor: null,
        prices_include_tax: false,
        service_charge_taxes: [],
      },
      ctx(),
    );
    expect(doc.blocks.some((b) => 'qr' in b || 'fill' in b)).toBe(false);
  });
});

describe('[05 4b] buyer fill block (row P-5; B19, §6.12 step 7, §6.22)', () => {
  // An obviously fake ID, used only in this file; the scan below proves no Doc / preview carries it.
  const FULL_ID = '9999900001234';
  const buyerOn = (on: boolean) =>
    sale({ fiscal: snapshot({ adapter_key: TEST_ADAPTER, pos_id: 'P1', required: true, receipt: { ...snapshot().receipt, buyer_id_on_receipt: on } }) });

  /** Every place a Doc could carry the ID to: the stored JSON (print_jobs.payload's doc) and both previews. */
  const leaksOf = (secret: string, doc: Doc): string[] =>
    [
      ['Doc JSON', JSON.stringify(doc)],
      ['renderText 48', renderText(doc, 48)],
      ['renderText 32', renderText(doc, 32)],
    ]
      .filter(([, text]) => text!.includes(secret))
      .map(([place]) => place!);

  it('[05 row P-5, B19] the receipt carries { fill: "buyer_id", ref: invoice_id, last4 } when the snapshot prints the buyer ID; renderText prints last4', () => {
    const doc = buildReceiptDoc(receiptInput({ invoice: buyerOn(true), fiscal: PENDING, buyer: { type_label: 'CNIC', last4: '1234' } }), ctx());
    const fills = doc.blocks.filter((b) => 'fill' in b);
    expect(fills).toEqual([{ fill: 'buyer_id', ref: 'inv1', last4: 'CNIC: ****1234' }]);
    // right after the invoice number line, before the item lines
    const at = doc.blocks.findIndex((b) => 'fill' in b);
    expect(doc.blocks[at - 1]).toEqual({ text: row('Bill AC1S000123', 'Bilal') });
    expect(renderText(doc, 48).split('\n')).toContain('CNIC: ****1234');
  });

  it('[05 B19] the full ID never enters the Doc: a full value passed as last4 is cut to its last 4 (scan: Doc JSON, renderText 48 / 32)', () => {
    for (const duplicate of [null, DUP]) {
      const doc = buildReceiptDoc(
        receiptInput({ invoice: buyerOn(true), fiscal: PENDING, duplicate, buyer: { type_label: 'CNIC', last4: FULL_ID } }),
        ctx(),
      );
      expect(doc.blocks.filter((b) => 'fill' in b)).toEqual([{ fill: 'buyer_id', ref: 'inv1', last4: 'CNIC: ****1234' }]);
      expect(leaksOf('1234', doc).length).toBeGreaterThan(0); // the scan is live
      expect(leaksOf(FULL_ID, doc)).toEqual([]);
      expect(leaksOf(FULL_ID.slice(0, 9), doc)).toEqual([]);
    }
  });

  it('[05 §6.12 step 7] no fill block when the snapshot does not print the buyer ID, or the invoice has no buyer', () => {
    const off = buildReceiptDoc(receiptInput({ invoice: buyerOn(false), fiscal: PENDING, buyer: { type_label: 'CNIC', last4: '1234' } }), ctx());
    expect(off.blocks.some((b) => 'fill' in b)).toBe(false);
    expect(joined(off)).not.toContain('****');
    const none = buildReceiptDoc(receiptInput({ invoice: buyerOn(true), fiscal: PENDING, buyer: null }), ctx());
    expect(none.blocks.some((b) => 'fill' in b)).toBe(false);
  });

  it('[05 Q-3] the credit note keeps the last 4 as plain text, never a fill block', () => {
    const invoice = { ...buyerOn(true), series: 'credit' as const, invoice_id: 'cr1', invoice_ref: 'AC1C000007', ref_invoice_id: 'inv1', ref_invoice_ref: 'AC1S000123' };
    const doc = buildCreditNoteDoc({ invoice, buyer_id: { type_label: 'CNIC', last4: FULL_ID }, fiscal: PENDING, duplicate: null, cashier_name: null }, ctx());
    expect(doc.blocks.some((b) => 'fill' in b)).toBe(false);
    expect(leaksOf(FULL_ID, doc)).toEqual([]);
  });
});

describe('[05 4b] inclusive prices: the memo tax block (G-24)', () => {
  // PK-PB's profile with prices including tax, a discount share on one line and a 10 % service charge taxed under the
  // same profile; no payment → cash class (16 %). The invoice is mapped from computeSplit + spreadLineTaxes as task 17 does.
  const rules = { ...PK_PB_RULES, prices_include_tax: true };
  const splitLines: ComputeSplitLine[] = [
    { ...billLine('oi1', 116_000, 'restaurant'), discount_minor: 1_160 },
    { ...billLine('oi2', 58_050, 'restaurant', { units: 3, unit_price_minor: 19_350 }), discount_minor: 0 },
  ];
  const input: ComputeSplitInput = {
    split_no: 1,
    business_date: TODAY,
    rules,
    // PK-PB's rates under a short label, so every printed row fits one 48-column line
    tax_profiles: [{ ...pkPbProfile(), taxes: [{ ...pkPbProfile().taxes[0]!, label: 'PST' }] }],
    lines: splitLines,
    service_charge: { rate_bp: 1000, removed: false, tax_profile_id: 'restaurant' },
    payments: [],
  };
  const split = computeSplit(input);
  const spread = spreadLineTaxes(input);
  const t = split.totals.as_paid;
  const inclusive = sale({
    prices_include_tax: true,
    lines: splitLines.map((l, i) => ({
      order_item_id: l.order_item_id,
      item_id: l.order_item_id,
      name: `Item ${i + 1}`,
      units: l.units,
      unit_price_minor: l.unit_price_minor,
      base_minor: l.base_minor,
      discount_minor: l.discount_minor,
      tax_profile_id: l.tax_profile_id,
      fiscal_category: 'restaurant_service',
      taxes: spread.lines[i]!.taxes,
    })),
    service_charge: spread.service_charge,
    subtotal_minor: t.subtotal_minor,
    discount_minor: t.discount_minor,
    taxes: t.taxes,
    rounding_minor: t.rounding_minor,
    total_minor: t.total_minor,
  });
  const amount = (text: string): number => Math.round(Number(text.trim().split(/\s+/).pop()!.replace(/,/g, '')) * 100);

  it('[05 P0.G G-24] the printed lines add up: subtotal − discount + charge + the charge\'s taxes + rounding = TOTAL; the memo holds the included tax', () => {
    expect(t.service_charge_minor).toBeGreaterThan(0);
    expect(spread.service_charge!.taxes[0]!.tax_minor).toBeGreaterThan(0);
    const out = texts(buildReceiptDoc(receiptInput({ invoice: inclusive }), ctx()));
    const get = (prefix: string) => out.filter((l) => l.startsWith(prefix));
    const total = amount(get('TOTAL')[0]!);
    const tot = out.indexOf(get('TOTAL')[0]!);
    const above = out.slice(0, tot);
    const sum =
      amount(above.find((l) => l.startsWith('Items'))!) +
      amount(above.find((l) => l.startsWith('Discount'))!) +
      amount(above.find((l) => l.startsWith('Service charge '))!) +
      above.filter((l) => l.includes('on service charge')).reduce((a, l) => a + amount(l), 0) +
      above.filter((l) => l.startsWith('Rounding')).reduce((a, l) => a + amount(l), 0);
    expect(sum).toBe(total);
    expect(total).toBe(t.total_minor);
    // no full tax row above TOTAL (it is inside the menu prices); the memo below TOTAL holds the lines' part
    expect(above.some((l) => /^PST 16% \(cash\)\s+[\d,.]+$/.test(l))).toBe(false);
    // ⚠️ SL-4 (README P5): the memo is one "incl." line per row under TOTAL
    const memo = out.slice(tot + 1).filter((l) => l.startsWith('incl. PST 16% (cash)'));
    expect(memo).toHaveLength(1);
    const scTax = spread.service_charge!.taxes.reduce((a, x) => a + x.tax_minor, 0);
    // memo + the charge's taxes = the invoice's tax rows (Σ printed tax = Σ invoice tax rows, §3.5 (8))
    expect(amount(memo[0]!) + scTax).toBe(t.taxes.reduce((a, x) => a + x.tax_minor, 0));
  });

  it('[05 P0.G G-24] exclusive prices are unchanged: full tax rows above TOTAL, no memo block', () => {
    const out = texts(buildReceiptDoc(receiptInput(), ctx()));
    expect(out.some((l) => l.startsWith('incl.'))).toBe(false);
    expect(out).toContain(row('PST 5% (card)', '285.50'));
  });

  it('[05 P0.G G-24] the check bill too: inclusive → the charge\'s taxes above the total, the rest as a memo', () => {
    const scRows = spread.service_charge!.taxes.map((x) => ({ label: 'PST', rate_bp: x.rate_bp, payment_class: x.payment_class, tax_minor: x.tax_minor }));
    const doc = buildCheckBillDoc(
      {
        identifier: 'T7',
        printed_at: ISSUED_AT,
        lines: [],
        subtotal_minor: t.subtotal_minor,
        discount_minor: t.discount_minor,
        service_charge_minor: t.service_charge_minor,
        taxes: t.taxes.map((x) => ({ label: x.label, rate_bp: x.rate_bp, payment_class: x.payment_class, tax_minor: x.tax_minor })),
        rounding_minor: t.rounding_minor,
        cash_total_minor: t.total_minor,
        paid_minor: 0,
        due_minor: t.total_minor,
        digital_total_minor: null,
        prices_include_tax: true,
        service_charge_taxes: scRows,
      },
      ctx(),
    );
    const out = texts(doc);
    const tot = out.findIndex((l) => l.startsWith('CASH'));
    const above = out.slice(0, tot);
    const sum =
      amount(above.find((l) => l.startsWith('Items'))!) +
      amount(above.find((l) => l.startsWith('Discount'))!) +
      amount(above.find((l) => l.startsWith('Service charge '))!) +
      above.filter((l) => l.includes('on service charge')).reduce((a, l) => a + amount(l), 0) +
      above.filter((l) => l.startsWith('Rounding')).reduce((a, l) => a + amount(l), 0);
    // ⚠️ 03c v1.0.20 PQ8-2 (05 v1.0.61 QA8-21; supersedes SL-6): the rounding line prints, so the paper adds up alone
    expect(sum, 'the check bill\'s lines add up to CASH').toBe(amount(out[tot]!));
    expect(out.findIndex((l) => l.startsWith('incl.'))).toBeGreaterThan(tot);
  });
});

describe('[05 4b] check bill digital line from totals_default_digital (G-25, P0.19d)', () => {
  it('[05 P0.G G-25] computeBill → the slip: cash 6,624.00 from totals_default, card 5,996.00 from totals_default_digital', () => {
    const r = computeBill({
      business_date: TODAY,
      rules: PK_PB_RULES,
      tax_profiles: [pkPbProfile()],
      lines: [billLine('L1', 571_000, 'restaurant')],
      discount: null,
      service_charge: null,
      plan: { mode: 'none', split_no: 1 },
      payments: [],
    });
    const c = r.totals_default;
    const doc = buildCheckBillDoc(
      {
        identifier: 'T7',
        printed_at: ISSUED_AT,
        lines: [{ name: 'Food', units: 1, unit_price_minor: 571_000, amount_minor: 571_000 }],
        subtotal_minor: c.subtotal_minor,
        discount_minor: c.discount_minor,
        service_charge_minor: c.service_charge_minor,
        taxes: c.taxes.map((x) => ({ label: 'PST', rate_bp: x.rate_bp, payment_class: x.payment_class, tax_minor: x.tax_minor })),
        rounding_minor: c.rounding_minor,
        cash_total_minor: c.total_minor,
        paid_minor: 0,
        due_minor: c.total_minor,
        digital_total_minor: r.totals_default_digital.total_minor,
        prices_include_tax: false,
        service_charge_taxes: [],
      },
      ctx(),
    );
    expect(texts(doc)).toContain(row('CASH', 'Rs 6,624', 24 as 48)); // 2×2: 24 characters on 80 mm
    expect(texts(doc)).toContain(row('By Card', 'Rs 5,996'));
  });
});

// ⚠️ 05 v1.0.48 QB-19 (R2-38): wallet receipts said "Approval code" for an Easypaisa reference.
describe('[05 v1.0.48 QB-19, R2-38] a receipt labels a wallet reference "Reference", a card\'s "Approval code"', () => {
  it('[05 v1.0.48 QB-19, R2-38] Easypaisa TX10007 → "Reference  TX10007"; Card 48K291 → "Approval code  48K291"', () => {
    const wallet = { mode_name: 'Easypaisa', payment_class: 'digital', direction: 'in', amount_minor: 168_000, reference: 'TX10007', mode_kind: 'static_qr' } as const;
    const card = { mode_name: 'Card', payment_class: 'digital', direction: 'in', amount_minor: 168_000, reference: '48K291', mode_kind: 'card' } as const;
    const w = joined(buildReceiptDoc(receiptInput({ payments: [wallet] }), ctx()));
    expect(w).toMatch(/^Reference +TX10007$/m);
    expect(w).not.toContain('Approval code');
    expect(joined(buildReceiptDoc(receiptInput({ payments: [card] }), ctx()))).toMatch(/^Approval code +48K291$/m);
  });
});

// ⚠️ 05 v1.0.48 QB-15 (R2-11): "PRA required → the receipt prints the PRA line, the PRA invoice number and its QR; not
// required → the receipt says nothing about PRA". Pinned (the build already does it; the QA kit was not fiscalized).
describe('[05 v1.0.48 QB-15, R2-11] the receipt prints the PRA block only when PRA is required', () => {
  it('[05 v1.0.48 QB-15, R2-11] required + acked: "PRA invoice <number>" and its QR; not required: no PRA text, no QR', () => {
    const pra = sale({ fiscal: snapshot({ adapter_key: 'pra', required: true, receipt: { ...snapshot().receipt, show_qr: true } }) });
    const acked1 = buildReceiptDoc(receiptInput({ invoice: pra, fiscal: acked('1A2B3C4D5E6F0419', 'https://e.pra.punjab.gov.pk/v/1A2B3C4D5E6F0419') }), ctx());
    expect(joined(acked1)).toMatch(/^PRA invoice +1A2B3C4D5E6F0419$/m);
    expect(acked1.blocks.some((b) => 'qr' in b)).toBe(true);
    const plain = buildReceiptDoc(receiptInput(), ctx());
    expect(joined(plain)).not.toMatch(/PRA/);
    expect(plain.blocks.some((b) => 'qr' in b)).toBe(false);
  });
});

describe('[05 v1.0.103 D-10b, owner correction 2026-12-21; QA R3-08] the credit note says how the refund went back, never the code', () => {
  const credit = () => ({ ...sale({ fiscal: snapshot({ adapter_key: 'none', required: false }) }), series: 'credit' as const, invoice_id: 'cr1', invoice_ref: 'C000002', ref_invoice_id: 'inv1', ref_invoice_ref: 'S000001' });
  it('a card give-back: "Refunded - Card" with the credit\'s amount ("·" is "-" on paper), then the people line; no "Given back in cash"', () => {
    const doc = buildCreditNoteDoc({ invoice: credit(), buyer_id: null, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null, give_back: { returned_by: 'Sana', paid_out_by: 'Ali', mode_name: 'Card · HBL' } }, ctx());
    expect(lineWith(doc, 'Refunded - Card - HBL')).toMatch(/Rs 5,996$/);
    const text = joined(doc);
    expect(text).toContain('Return by Sana, paid out by Ali');
    expect(text).not.toContain('Given back in cash');
    expect(text.indexOf('Refunded - Card - HBL')).toBeLessThan(text.indexOf('Return by Sana'));
  });
  it('a cash give-back reads "Refunded - Cash"; without the mode (an older caller, not given back yet) it reads as before', () => {
    const cash = joined(buildCreditNoteDoc({ invoice: credit(), buyer_id: null, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null, give_back: { returned_by: null, paid_out_by: 'Ali', mode_name: 'Cash' } }, ctx()));
    expect(cash).toContain('Refunded - Cash');
    expect(cash).toContain('Paid out by Ali');
    const before = joined(buildCreditNoteDoc({ invoice: credit(), buyer_id: null, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null }, ctx()));
    expect(before).toContain('Given back in cash');
    expect(before).not.toContain('Refunded');
  });
});

describe('[05 v1.0.57 P5 R6-18] a reopen is not a give-back', () => {
  it('the reopen\'s credit note says "Bill reopened"; a return\'s says "Given back in cash"', () => {
    const credit = { ...sale({ fiscal: snapshot({ adapter_key: 'none', required: false }) }), series: 'credit' as const, invoice_id: 'cr1', invoice_ref: 'QAC000002', ref_invoice_id: 'inv1', ref_invoice_ref: 'QAS000022' };
    const reopen = joined(buildCreditNoteDoc({ invoice: credit, buyer_id: null, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null, cause: 'reopen' }, ctx()));
    expect(reopen).toContain('Bill reopened');
    expect(reopen).not.toContain('Given back in cash');
    const ret = joined(buildCreditNoteDoc({ invoice: credit, buyer_id: null, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null, cause: 'return' }, ctx()));
    expect(ret).toContain('Given back in cash');
    expect(ret).not.toContain('Bill reopened');
  });
});

describe('[05 v1.0.57 P14 R6-31] receipts: paise only on the tax and rounding lines', () => {
  it('a service charge of 86.50 prints 87 and a discount of 500.06 prints −500; the rounding line takes the difference', () => {
    const invoice = sale({ discount_minor: 50_006, service_charge: { amount_minor: 8_650, tax_profile_id: null, taxes: [] }, rounding_minor: -40 });
    const doc = buildReceiptDoc(receiptInput({ invoice }), ctx());
    expect(lineWith(doc, 'Service charge')).toMatch(/ 87$/);
    expect(lineWith(doc, 'Discount')).toMatch(/ -500$/);
    // the receipt still adds up: −0.40 − (87.00 − 86.50) − (500.06 − 500.00) = −0.96
    expect(lineWith(doc, 'Rounding')).toMatch(/-0\.96$/);
  });
});

// ⚠️ 05 v1.0.79 QA18-24: #035 credited a split part's charge (5 of 110) as "Service charge 5" — it is the part's share
describe('[05 v1.0.79 QA18-24] a split part\'s papers name the charge a share', () => {
  const service_charge = { amount_minor: 500, tax_profile_id: null, taxes: [] };
  const charge = (doc: ReturnType<typeof buildReceiptDoc>) => texts(doc).filter((x) => x.startsWith('Service charge')).map((x) => x.replace(/ +[0-9.,]+$/, ''));
  it('the credit note of a split part prints "Service charge (share)"; of a whole bill "Service charge"', () => {
    const invoice = { ...sale({ service_charge }), series: 'credit', invoice_id: 'cr1', invoice_ref: 'C000007', ref_invoice_id: 'inv1', ref_invoice_ref: 'S000029' } as never;
    const note = (split_part?: boolean) => buildCreditNoteDoc({ invoice, buyer_id: null, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null, ...(split_part === undefined ? {} : { split_part }) }, ctx());
    expect(charge(note(true))).toEqual(['Service charge (share)']);
    expect(charge(note())).toEqual(['Service charge']);
  });
  it('the receipt of a split part prints "Service charge (share)"', () => {
    expect(charge(buildReceiptDoc({ ...receiptInput({ invoice: sale({ service_charge }) }), split_part: true }, ctx()))).toEqual(['Service charge (share)']);
  });
});

describe('[05 v1.0.67 SM-10 (system map B10.5)] a wallet receipt names its own method on the tax row', () => {
  const wallet = { mode_name: 'Easypaisa', payment_class: 'digital' as const, direction: 'in' as const, amount_minor: 599_600, mode_kind: 'static_qr' };
  it('Easypaisa paid the digital part → "PST 5% (Easypaisa)", never "(card)"; the amount is unchanged', () => {
    const doc = buildReceiptDoc(receiptInput({ payments: [wallet] }), ctx());
    expect(lineWith(doc, 'PST 5% (Easypaisa)')).toContain('285.50');
    expect(texts(doc).some((x) => x.includes('(card)'))).toBe(false);
  });
  it('a card (or a payment with no kind) keeps "(card)"; card + wallet at one rate → "(card/Easypaisa)"', () => {
    expect(lineWith(buildReceiptDoc(receiptInput(), ctx()), 'PST 5% (card)')).toContain('285.50');
    const card = { mode_name: 'Card · HBL', payment_class: 'digital' as const, direction: 'in' as const, amount_minor: 300_000, mode_kind: 'card' };
    const both = buildReceiptDoc(receiptInput({ payments: [card, { ...wallet, amount_minor: 299_600 }] }), ctx());
    expect(lineWith(both, 'PST 5% (card/Easypaisa)')).toContain('285.50');
  });
});

describe('[05 v1.0.67 SM-9 (system map B10.4)] saleInvoiceRef — the bill number as the hub writes it', () => {
  it('prefix + S + six digits: "QB" → QBS000001; no prefix → S000001', () => {
    expect(saleInvoiceRef('QB', 1)).toBe('QBS000001');
    expect(saleInvoiceRef('', 42)).toBe('S000042');
  });
});

describe('[05 v1.0.67 SM-4 (system map B7.2)] buildShiftReportDoc — the shift report slip at shift close', () => {
  it('names the person and the times; opening cash, cash taken, each other method, petty, cash to safe, expected, counted, difference — whole rupees', () => {
    const at = Date.UTC(2026, 11, 5, 8, 0); // 1:00 PM PKT
    const doc = buildShiftReportDoc(
      {
        staff_name: 'Nadia',
        drawer_name: 'Counter 3',
        opened_at: at,
        closed_at: at + 6 * 3_600_000,
        float_minor: 500_000,
        cash_taken_minor: 278_400,
        methods: [{ name: 'Card · HBL', net_minor: 120_000 }],
        petty_in_minor: 0,
        petty_out_minor: 50_000,
        cash_to_safe_minor: 0,
        expected_minor: 728_400,
        counted_minor: 728_400,
        variance_minor: 0,
        not_received_minor: 0,
      },
      { width_cols: 48, currency_exponent: 2, utc_offset_ms: 5 * 3_600_000 },
    );
    const text = renderText(doc, 48);
    expect(text).toContain('SHIFT REPORT');
    expect(text).toMatch(/Nadia 1:00 PM-7:00 PM/);
    expect(text).toContain('Counter 3');
    expect(text).toMatch(/Opening cash\s+5,000\n/);
    expect(text).toMatch(/Cash taken\s+2,784\n/);
    expect(text).toMatch(/Card - HBL\s+1,200\n/);
    expect(text).toMatch(/Petty cash out\s+-500\n/);
    expect(text).toMatch(/Expected cash\s+7,284\n/);
    expect(text).toMatch(/Counted\s+7,284\n/);
    expect(text).toMatch(/Difference\s+0$/m);
    expect(text).not.toMatch(/Cash to safe|Petty cash in|Wallet not received/);
  });
});

// ⚠️ 05 v1.0.70 QA12-11 (lead 2026-12-07): cash in and cash back on their own lines — labels only, the net unchanged
describe('[05 v1.0.70 QA12-11] the shift report: "Cash taken 4,506 · Cash back (returns) -198 · Net cash 4,308"', () => {
  const at = Date.UTC(2026, 11, 7, 6, 0);
  const input = { staff_name: 'Sana', drawer_name: 'Counter 1', opened_at: at, closed_at: at + 3_600_000, float_minor: 500_000, cash_taken_minor: 430_800, methods: [], petty_in_minor: 0, petty_out_minor: 0, cash_to_safe_minor: 0, expected_minor: 930_800, counted_minor: 930_800, variance_minor: 0, not_received_minor: 0 };
  const c = { width_cols: 48 as const, currency_exponent: 2, utc_offset_ms: 5 * 3_600_000 };
  it('a shift that gave cash back: three lines, the net = the old "Cash taken" figure', () => {
    const text = renderText(buildShiftReportDoc({ ...input, cash_back_minor: 19_800 }, c), 48);
    expect(text).toMatch(/Cash taken\s+4,506\nCash back \(returns\)\s+-198\nNet cash\s+4,308\n/);
    expect(text).toMatch(/Expected cash\s+9,308\n/);
  });
  // ⚠️ 05 v1.0.71 QA13-11 (lead 2026-12-08: "lacks the QA12-11 lines"): no cash back still prints all three lines
  it('no cash back: the three lines, "Cash back (returns) 0" (05 v1.0.71 QA13-11; was the one line)', () => {
    const text = renderText(buildShiftReportDoc({ ...input, cash_back_minor: 0 }, c), 48);
    expect(text).toMatch(/Cash taken\s+4,308\nCash back \(returns\)\s+0\nNet cash\s+4,308\n/);
  });
});

// ⚠️ 05 DZ-7 (QA, owner 2026-12-21, D-4 "also on the shift paper"; 12 v1.6 R-2): the shift's delivery charges on their
// own line — a memo after the count (they are inside the takings above, never added to the expected cash again)
describe('[05 DZ-7, owner D-4] the shift paper names the shift\'s delivery charges on their own line', () => {
  const at = Date.UTC(2026, 11, 21, 6, 0);
  const input = { staff_name: 'Sana', drawer_name: 'Counter 1', opened_at: at, closed_at: at + 3_600_000, float_minor: 500_000, cash_taken_minor: 430_800, cash_back_minor: 0, methods: [], petty_in_minor: 0, petty_out_minor: 0, cash_to_safe_minor: 0, expected_minor: 930_800, counted_minor: 930_800, variance_minor: 0, not_received_minor: 0 };
  const c = { width_cols: 48 as const, currency_exponent: 2, utc_offset_ms: 5 * 3_600_000 };
  it('"Delivery charges 350" after the difference, behind its own rule; none → no line', () => {
    for (const cols of [32, 48] as const) {
      const doc = buildShiftReportDoc({ ...input, delivery_charge_minor: 35_000 }, { ...c, width_cols: cols });
      const text = renderText(doc, cols);
      expect(text).toMatch(/Difference\s+0\n[-=]+\nDelivery charges\s+350/);
    }
    expect(renderText(buildShiftReportDoc(input, c), 48)).not.toContain('Delivery charges');
    expect(renderText(buildShiftReportDoc({ ...input, delivery_charge_minor: 0 }, c), 48)).not.toContain('Delivery charges');
  });
});

// ⚠️ 05 v1.0.69 DQ2-1 (lead 2026-12-06, dine-in QA2 D2-18 / D1-7): every plain option under its line, by NAME only
describe('[05 v1.0.69 DQ2-1] options under their line, name only, on every bill paper', () => {
  const BUTTER = [{ name: 'Add butter', quantity: 1 }];
  const HOT = [{ name: 'Hot', quantity: 1 }];
  const rowsAfter = (doc: Doc, needle: string): string[] => {
    const t = texts(doc);
    const i = t.findIndex((x) => x.includes(needle));
    return i < 0 ? [] : t.slice(i + 1, i + 3);
  };

  it('optionLines: "+ name", "+ 2 x name" for more than one per unit; none → []', () => {
    expect(optionLines(BUTTER)).toEqual(['+ Add butter']);
    expect(optionLines([{ name: 'Extra chutney', quantity: 2 }, ...HOT])).toEqual(['+ 2 x Extra chutney', '+ Hot']);
    expect(optionLines(undefined)).toEqual([]);
    expect(optionLines([])).toEqual([]);
  });

  it('check bill: "+ Add butter" (priced) and "+ Hot" (free) indented under their lines, no amount; totals unchanged', () => {
    const input: CheckBillDocInput = {
      identifier: 'T7',
      printed_at: ISSUED_AT,
      lines: [
        { name: 'Chicken Karahi Full', units: 1, unit_price_minor: 270_000, amount_minor: 270_000, options: HOT },
        { name: 'Naan', units: 4, unit_price_minor: 6_000, amount_minor: 24_000, options: BUTTER },
      ],
      subtotal_minor: 294_000,
      discount_minor: 0,
      service_charge_minor: 0,
      taxes: [{ label: 'Sales tax', rate_bp: 1600, payment_class: 'cash', tax_minor: 47_040 }],
      rounding_minor: -40,
      cash_total_minor: 341_000,
      paid_minor: 0,
      due_minor: 341_000,
      digital_total_minor: null,
      prices_include_tax: false,
      service_charge_taxes: [],
    };
    const doc = buildCheckBillDoc(input, ctx());
    const plain = buildCheckBillDoc({ ...input, lines: input.lines.map((l) => ({ ...l, options: [] })) }, ctx());
    expect(rowsAfter(doc, 'Chicken Karahi Full')[0]).toBe('   + Hot');
    expect(rowsAfter(doc, ' 4 Naan')[0]).toBe('   + Add butter');
    expect(lineWith(doc, ' 4 Naan')).toMatch(/240$/);
    // the option rows are the only difference: no figure on them, every other row as before
    expect(texts(doc).filter((t) => t.includes('+ ')).every((t) => !/\d/.test(t))).toBe(true);
    expect(texts(doc).filter((t) => !t.includes('+ '))).toEqual(texts(plain));
  });

  it('receipt, its DUPLICATE reprint and the credit note print the options of each invoice line (by order_item_id)', () => {
    const line_options = { oi1: HOT, oi2: BUTTER };
    const receipt = buildReceiptDoc(receiptInput({ line_options }), ctx());
    expect(rowsAfter(receipt, 'Chicken Karahi Full')[0]).toBe('   + Hot');
    expect(rowsAfter(receipt, '10 Naan')[0]).toBe('   + Add butter');
    const again = buildReceiptDoc(receiptInput({ line_options, duplicate: DUP }), ctx());
    expect(rowsAfter(again, '10 Naan')[0]).toBe('   + Add butter');
    const credit = buildCreditNoteDoc(
      { invoice: { ...sale(), series: 'credit', invoice_id: 'cr1', invoice_ref: 'AC1C000007', ref_invoice_id: 'inv1', ref_invoice_ref: 'AC1S000123' }, buyer_id: null, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null, line_options },
      ctx(32),
    );
    expect(rowsAfter(credit, 'Chicken Karahi Full')[0]).toBe('   + Hot');
    expect(rowsAfter(credit, '10 Naan')[0]).toBe('   + Add butter');
    // no options given → no option rows (an older caller)
    expect(texts(buildReceiptDoc(receiptInput(), ctx())).some((t) => t.includes('+ '))).toBe(false);
  });

  it('a split line\'s parts print their options once, on the grouped row', () => {
    const part = { name: 'Naan', units: 1, unit_price_minor: 6_000, amount_minor: 6_000, part_of: 'n1', options: BUTTER };
    const input: CheckBillDocInput = {
      identifier: 'T7',
      printed_at: ISSUED_AT,
      lines: [part, { ...part }, { ...part }],
      subtotal_minor: 18_000,
      discount_minor: 0,
      service_charge_minor: 0,
      taxes: [],
      rounding_minor: 0,
      cash_total_minor: 18_000,
      paid_minor: 0,
      due_minor: 18_000,
      digital_total_minor: null,
      prices_include_tax: false,
      service_charge_taxes: [],
    };
    const doc = buildCheckBillDoc(input, ctx());
    expect(texts(doc).filter((t) => t === '   + Add butter')).toHaveLength(1);
    expect(lineWith(doc, ' 3 Naan')).toMatch(/180$/);
  });
});

// ⚠️ 03c v1.0.35 PQ24-16 (05 v1.0.88 QA24-16): a comped line with nothing to pay prints "Free", never a bare "0"
describe('[03c v1.0.35 PQ24-16] lineAmountText: a comped 0 is "Free"', () => {
  const m = (minor: number) => String(minor / 100);
  it('the one rule: comped + 0 → "Free"; comped with money (a share) → the money; a deal part\'s 0 (not comped) → "0"', () => {
    expect(lineAmountText({ amount_minor: 0, free: true }, m)).toBe('Free');
    expect(lineAmountText({ amount_minor: 65_000, free: true }, m)).toBe('650');
    expect(lineAmountText({ amount_minor: 0 }, m)).toBe('0');
  });

  it('the receipt prints the comped Paye "Free" (free_lines), the paid Halwa Puri its money; without free_lines, "0" as before', () => {
    const paye = { ...sale().lines[0]!, order_item_id: 'paye', item_id: 'paye', name: 'Paye', unit_price_minor: 65_000, base_minor: 0 };
    const halwa = { ...sale().lines[0]!, order_item_id: 'halwa', item_id: 'halwa', name: 'Halwa Puri', unit_price_minor: 45_000, base_minor: 45_000 };
    const invoice = sale({ lines: [paye, halwa] });
    const doc = buildReceiptDoc(receiptInput({ invoice, free_lines: ['paye'] }), ctx());
    expect(lineWith(doc, 'Paye')).toMatch(/^ 1 Paye\s+Free$/);
    expect(lineWith(doc, 'Halwa Puri')).toMatch(/450\.00$|450$/);
    expect(lineWith(buildReceiptDoc(receiptInput({ invoice }), ctx()), 'Paye')).toMatch(/\s0(\.00)?$/);
  });

  it('the check bill reads the same rule (a DocLine marked free): "1 Paye  Free", the paid line its money', () => {
    const input: CheckBillDocInput = {
      identifier: 'T1',
      printed_at: ISSUED_AT,
      lines: [
        { name: 'Paye', units: 1, unit_price_minor: 65_000, amount_minor: 0, free: true },
        { name: 'Halwa Puri', units: 1, unit_price_minor: 45_000, amount_minor: 45_000 },
      ],
      subtotal_minor: 45_000,
      discount_minor: 0,
      service_charge_minor: 0,
      taxes: [{ label: 'Sales tax', rate_bp: 1600, payment_class: 'cash', tax_minor: 7_200 }],
      rounding_minor: 0,
      cash_total_minor: 52_200,
      paid_minor: 0,
      due_minor: 52_200,
      digital_total_minor: null,
      prices_include_tax: false,
      service_charge_taxes: [],
    };
    const doc = buildCheckBillDoc(input, ctx());
    expect(lineWith(doc, 'Paye')).toMatch(/^ 1 Paye\s+Free$/);
    expect(lineWith(doc, 'Halwa Puri')).toMatch(/450(\.00)?$/);
  });
});

// ⚠️ 05 v1.0.101 FB-4, 03c v1.0.41 FB-R1 (owner 2026-12-20): a "Final bill" (system only) says so where the fiscal block goes.
describe('[05 FB-4, 03c FB-R1] system-only receipt bar', () => {
  const pra = { adapter_key: 'pra', required: false, pos_id: 'POS-1' } as const;
  it('choice system_only → NOT A PRA INVOICE bar and the tax line; no fiscal number', () => {
    const doc = buildReceiptDoc(receiptInput({ invoice: sale({ fiscal: snapshot({ ...pra, choice: 'system_only' }) }) }), ctx());
    expect(texts(doc)).toContain('NOT A PRA INVOICE');
    expect(texts(doc)).toContain('Tax is recorded in the system.');
    expect(joined(doc)).not.toContain('PRA invoice');
  });
  it('choice absent (no authority, or before v1.0.101) → today’s receipt, no bar', () => {
    const doc = buildReceiptDoc(receiptInput({ invoice: sale({ fiscal: snapshot(pra) }) }), ctx());
    expect(joined(doc)).not.toContain('NOT A PRA INVOICE');
  });
  it('the credit note of a system-only invoice carries the bar too (FB-2: the credit copies choice)', () => {
    const fiscal = snapshot({ ...pra, choice: 'system_only' });
    const invoice = { ...sale({ fiscal }), series: 'credit' as const, ref_invoice_id: 'inv0', ref_invoice_ref: 'AC1S000100', reason_code: 'price_error' };
    const doc = buildCreditNoteDoc({ invoice: invoice as never, buyer_id: null, fiscal: NOT_REQUIRED, duplicate: null, cashier_name: null }, ctx());
    expect(texts(doc)).toContain('NOT A PRA INVOICE');
  });
});

describe('[05 FB-3] X / Z by_fiscal lines', () => {
  it('prints Sent to PRA / System only with their tax; absent → no lines', async () => {
    const { buildReportDoc: build } = await import('./docs.js');
    const base = (await import('./report.js')).buildReport;
    const r = base({
      kind: 'z', z_no: 1, business_date: '2026-12-20', issued_at: ISSUED_AT, currency_code: 'PKR', fiscal_authority: 'pra',
      invoices: [{ invoice_id: 'a', series: 'sale', bill_id: 'b', subtotal_minor: 100_000, discount_minor: 0, service_charge_minor: 0, rounding_minor: 0, total_minor: 116_000, taxes: [{ tax_code: 'PST', label: 'PST', tax_profile_id: 'tp1', payment_class: 'cash', rate_bp: 1600, tax_minor: 16_000 }], fiscal_state: 'not_required', discount: null, credit_reason_code: null }],
      takings: [], comps: [], comp_removals: [], voids: [], reopens: [], full_refunds: [], petty: [], open_advances: [], shifts: [], variance_signoffs: [], pending_signoffs: [], open_bills: [], open_bill_flag_minutes: 240, carried_over: [], brought_forward: [], carried_forward: [],
    } as never);
    const doc = build(r, {}, ctx());
    expect(lineWith(doc, 'Sent to PRA (0)')).toBeDefined();
    expect(lineWith(doc, 'System only (1)')).toContain('1,160');
    const plain = build({ ...r, sales: { ...r.sales, by_fiscal: undefined } } as never, {}, ctx());
    expect(lineWith(plain, 'System only')).toBeUndefined();
  });
});

// ⚠️ 05 v1.0.103 D-15 (owner D-15 2026-12-21, 12 v1.6 CH-1; QA R3-07 (5)): paid bill S000001 printed "Items Rs 1,520"
// with the Rs 150 delivery charge inside — the receipt prints the charge on its own row under Items.
describe('05 v1.0.103 D-15: the delivery charge row on the receipt', () => {
  const food = { order_item_id: 'oi1', item_id: 'karahi', name: 'Chicken Karahi Half', units: 1, unit_price_minor: 137_000, base_minor: 137_000, discount_minor: 0, tax_profile_id: 'tp1', fiscal_category: 'restaurant_service', taxes: [] };
  const charge = (base_minor: number) => ({ order_item_id: 'dc1', item_id: 'charge-item', name: 'Delivery charge', units: 1, unit_price_minor: base_minor, base_minor, discount_minor: 0, tax_profile_id: 'tp1', fiscal_category: 'restaurant_service', taxes: [] });
  const delivery = (charge_minor: number) => {
    const subtotal = 137_000 + charge_minor;
    const tax = Math.round((subtotal * 500) / 10_000);
    return sale({ order_type: 'delivery', lines: [food, charge(charge_minor)], subtotal_minor: subtotal, taxes: [{ ...sale().taxes[0]!, base_minor: subtotal, tax_minor: tax }], rounding_minor: 0, total_minor: subtotal + tax });
  };
  const amount = (t: string | undefined) => Number((/([\d,]+(?:\.\d+)?)$/.exec(t ?? '')?.[1] ?? 'NaN').replace(/,/g, ''));

  it('"Items 1,370" then "Delivery charge 150" before the tax row; the totals add up to TOTAL', () => {
    const doc = buildReceiptDoc(receiptInput({ invoice: delivery(15_000), payments: [{ ...card, amount_minor: 159_600 }], charge_item_id: 'charge-item' }), ctx());
    const all = texts(doc);
    const items = all.findIndex((t) => /^Items +1,370$/.test(t));
    expect(items).toBeGreaterThan(0);
    expect(all[items + 1]).toMatch(/^Delivery charge +150$/);
    expect(all[items + 2]).toMatch(/^PST 5% \(card\) +76$/);
    expect(amount(all[items]) + amount(all[items + 1]) + amount(all[items + 2])).toBe(1_596);
    expect(lineWith(doc, 'TOTAL')).toContain('Rs 1,596');
    // the charge line stays among the lines above
    expect(lineWith(doc, '1 Delivery charge')).toMatch(/^ 1 Delivery charge +150$/);
    // the paper guard (QA13-11): the item rows = Items + Delivery charge; the totals = TOTAL; the payments cover it
    expect(paperProblems('receipt', doc)).toEqual([]);
    expect(paperProblems('receipt', buildReceiptDoc(receiptInput({ invoice: delivery(15_000), payments: [{ ...card, amount_minor: 159_600 }], charge_item_id: 'charge-item' }), ctx(32)))).toEqual([]);
  });

  it('a comped charge → "Delivery charge  Free"; Items the food alone', () => {
    const doc = buildReceiptDoc(receiptInput({ invoice: delivery(0), payments: [{ ...card, amount_minor: 143_850 }], charge_item_id: 'charge-item', free_lines: ['dc1'] }), ctx());
    expect(texts(doc)).toContainEqual(expect.stringMatching(/^Items +1,370$/));
    expect(texts(doc)).toContainEqual(expect.stringMatching(/^Delivery charge +Free$/));
    expect(paperProblems('receipt', doc)).toEqual([]);
  });

  it('no charge_item_id, or no line of it → no row, "Items" as before', () => {
    const plain = buildReceiptDoc(receiptInput({ invoice: delivery(15_000) }), ctx());
    expect(texts(plain)).toContainEqual(expect.stringMatching(/^Items +1,520$/));
    expect(texts(plain).filter((t) => t.startsWith('Delivery charge'))).toEqual([]);
    const other = buildReceiptDoc(receiptInput({ charge_item_id: 'charge-item' }), ctx());
    expect(lineWith(other, 'Items')).toContain('5,710');
    expect(lineWith(other, 'Delivery charge')).toBeUndefined();
  });
});

// ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the shift's returns on their own line — count, amount refunded out of this
// shift, the approving manager(s); a memo after the count (the cash part is already in Cash back (returns))
describe('[05 v1.0.103 D-19, owner D-19] the shift paper names the shift\'s returns', () => {
  const at = Date.UTC(2026, 11, 21, 6, 0);
  const input = { staff_name: 'Sana', drawer_name: 'Counter 1', opened_at: at, closed_at: at + 3_600_000, float_minor: 500_000, cash_taken_minor: 365_800, cash_back_minor: 65_000, methods: [], petty_in_minor: 0, petty_out_minor: 0, cash_to_safe_minor: 0, expected_minor: 865_800, counted_minor: 865_800, variance_minor: 0, not_received_minor: 0 };
  const c = { width_cols: 48 as const, currency_exponent: 2, utc_offset_ms: 5 * 3_600_000 };
  it('"Returns (1) 650" and "approved by Imran, Ali" after the difference, behind its own rule; none → no line', () => {
    for (const cols of [32, 48] as const) {
      const doc = buildShiftReportDoc({ ...input, returns: { count: 1, amount_minor: 65_000, approvers: ['Imran', 'Ali'] } }, { ...c, width_cols: cols });
      expect(renderText(doc, cols)).toMatch(/Difference\s+0\n[-=]+\nReturns \(1\)\s+650\n {2}approved by Imran, Ali/);
    }
    expect(renderText(buildShiftReportDoc(input, c), 48)).not.toContain('Returns (');
    expect(renderText(buildShiftReportDoc({ ...input, returns: { count: 1, amount_minor: 65_000, approvers: ['Imran'] }, delivery_charge_minor: 15_000 }, c), 48)).toMatch(/Returns \(1\)\s+650\n {2}approved by Imran\nDelivery charges\s+150/);
  });
});
