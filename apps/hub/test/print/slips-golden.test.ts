import { buildCheckBillDoc, buildReceiptDoc, buildReportDoc, buildShiftReportDoc, paperProblems, renderDocText, type ReportDocInput, type ShiftReportDocInput, type CheckBillDocInput, type DocContext, type FiscalSaleInvoiceFields, type FiscalSnapshot, type ReceiptDocInput } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import { encodeDoc, JOB_START } from '../../src/print/escpos.js';
import { buildKitchenTicketDoc, type KitchenTicketInput } from '../../src/print/render/kitchen-ticket.js';
import { buildTakeawaySlipDoc, type TakeawaySlipInput } from '../../src/print/render/takeaway-slip.js';
import { buildRiderSlipDoc, collectLines, type RiderSlipInput } from '../../src/print/render/rider-slip.js';
import { buildPrinterTestDoc, TEST_SLIP_QR } from '../../src/print/render/test-slip.js';
import { goldenLines, qrPayloads } from './golden.js';
import { buildDoorReturnSlipDoc, type DoorReturnSlipInput } from '../../src/print/render/door-return-slip';
import { buildSettlementSlipDoc, type SettlementSlipInput } from '../../src/print/render/settlement-slip';

// ⚠️ 03c v1.0.17 SL-9 (owner 2026-11-29 DESK-BUILD, R14): every slip's text render equals its golden file
// (`apps/hub/test/print/golden/`, binding), QR rows by position and count, payloads compared separately.

const WIDTHS = [
  [48, '80'],
  [32, '58'],
] as const;

const KITCHEN: Record<string, (cols: 32 | 48) => KitchenTicketInput> = {
  'kitchen-takeaway': () => ({
    bar: 'TOKEN 57' /* ⚠️ 03c v1.0.20 PQ8-1 */, first: null, reprint: false, station: 'Tandoor', fired_text: '2:04 PM', ready_by_text: '2:16 PM', who: 'Ali - counter', returns: [],
    items: [{ units: 4, name: 'Naan', mods: ['kam ghee'] }, { units: 2, name: 'Kulcha', mods: ['extra makhan'] }], note: null,
  }),
  'kitchen-dine-in': () => ({
    bar: 'TABLE 7', first: null, reprint: false, station: 'Karahi', fired_text: '1:31 PM', ready_by_text: '1:52 PM', who: 'Bilal - 4 guests', returns: [],
    items: [{ units: 1, name: 'Chicken Karahi', mods: ['full', 'kam mirch', 'desi ghee'] }, { units: 1, name: 'Paye', mods: ['extra nalli'] }],
    note: 'birthday table, serve together',
  }),
  'kitchen-dine-in-first': () => ({
    bar: 'TABLE 7', first: 'FIRST - TABLE 7 IS EATING', reprint: false, station: 'Tandoor', fired_text: '1:58 PM', ready_by_text: '2:00 PM', who: 'Bilal', returns: [],
    items: [{ units: 6, name: 'Naan', mods: [] }], note: null,
  }),
  'kitchen-parking': () => ({
    bar: 'PARKING LEA-4471', first: null, reprint: false, station: 'Breakfast', fired_text: '8:12 AM', ready_by_text: '8:20 AM', who: 'White Corolla - runner Asad', returns: [],
    items: [{ units: 2, name: 'Halwa Puri', mods: ['aloo alag'] }, { units: 2, name: 'Chanay', mods: ['no onion'] }], note: null,
  }),
  // ⚠️ Changed by 12 v1.4 rows P-1, P-2 (D3-m37): the area in the who line, no rider line, no customer name; NOT PAID
  'kitchen-delivery': () => ({
    bar: 'DELIVERY D12', first: null, reprint: false, station: 'Biryani', fired_text: '2:10 PM', ready_by_text: '2:25 PM', who: 'Lake City', delivery_paid: false, returns: [],
    items: [{ units: 2, name: 'Chicken Biryani', mods: ['raita alag'] }, { units: 1, name: 'Zarda', mods: [] }], note: null,
  }),
  // ⚠️ 12 v1.5 DR-8 (03c v1.0.40, test 68): an unpaid COD delivery prints CASH AT DOOR; a paid one PAID
  'kitchen-delivery-cod': () => ({
    bar: 'DELIVERY D12', first: null, reprint: false, station: 'Biryani', fired_text: '2:10 PM', ready_by_text: '2:25 PM', who: 'Lake City', delivery_paid: false, delivery_cod: true, returns: [],
    items: [{ units: 2, name: 'Chicken Biryani', mods: ['raita alag'] }, { units: 1, name: 'Zarda', mods: [] }], note: null,
  }),
  'kitchen-delivery-paid': () => ({
    bar: 'DELIVERY D12', first: null, reprint: false, station: 'Biryani', fired_text: '2:10 PM', ready_by_text: '2:25 PM', who: 'Lake City', delivery_paid: true, delivery_cod: true, returns: [],
    items: [{ units: 2, name: 'Chicken Biryani', mods: ['raita alag'] }, { units: 1, name: 'Zarda', mods: [] }], note: null,
  }),
};

describe('[03c v1.0.17 SL-8, SL-9] kitchen tickets and the printer test slip = the golden renders', () => {
  for (const [cols, mm] of WIDTHS) {
    for (const [name, input] of Object.entries(KITCHEN)) {
      it(`[SL-8] ${name}.${mm}`, () => {
        const { actual, expected } = goldenLines(buildKitchenTicketDoc(input(cols), cols), cols, `${name}.${mm}`);
        expect(actual).toEqual(expected);
      });
    }
    it(`[SL-8] printer-test.${mm}`, () => {
      const doc = buildPrinterTestDoc(cols);
      const { actual, expected } = goldenLines(doc, cols, `printer-test.${mm}`);
      expect(actual).toEqual(expected);
      expect(qrPayloads(doc, cols)).toEqual([TEST_SLIP_QR]);
    });
  }
});

// ⚠️ 03c v1.0.17 SL-7, 02b v1.0.36 DO-5: the token slip — restaurant name and phone, first name only, no customer phone.
const TOKEN: TakeawaySlipInput = {
  reprint: false,
  branch_name: 'Arif Chatkhara',
  restaurant_phone: '042 3500 0000',
  customer_first_name: 'Ali',
  token: 57,
  ready_at_text: '2:20 PM',
  item_count: 4,
  total_text: 'Rs 1,210',
  placed_at_text: '2:04 PM',
  bill_code: 'POSB:9KD24M7A',
  paid: null,
};

describe('[03c v1.0.17 SL-7, 02b v1.0.36 DO-5] token slips = the golden renders', () => {
  for (const [cols, mm] of WIDTHS) {
    for (const [name, input] of [
      ['token-pay-at-counter', TOKEN],
      ['token-paid', { ...TOKEN, paid: { by: 'card' } }],
    ] as const) {
      it(`[SL-7] ${name}.${mm}`, () => {
        const doc = buildTakeawaySlipDoc(input, cols);
        const { actual, expected } = goldenLines(doc, cols, `${name}.${mm}`);
        expect(actual).toEqual(expected);
        expect(qrPayloads(doc, cols)).toEqual(['POSB:9KD24M7A']);
      });
    }
  }

  it('[DO-5] the slip input has no customer phone field, and nothing on paper is a phone but the restaurant one', () => {
    const doc = buildTakeawaySlipDoc({ ...TOKEN, ...({ phone: '0300 1234567' } as object) } as TakeawaySlipInput, 48);
    expect(JSON.stringify(doc)).not.toContain('0300');
    expect(JSON.stringify(doc)).toContain('042 3500 0000');
  });
});

// ⚠️ 05 v1.0.41 DB-16, DB-17; 03c v1.0.17 SL-4, SL-5, SL-6: the 05 documents (@pos/domain docs.ts) for the golden data
// (slips/gen/slips.py): ARIF CHATKHARA, Table 7 Rs 6,624, takeaway #13 / #57, PRA 1A2B3C4D5E6F0419.
const PKT = 5 * 3_600_000;
const at = (h: number, m: number): number => Date.UTC(2026, 10, 28, h - 5, m);
const PRA_NO = '1A2B3C4D5E6F0419';
const PRA_QR = `https://e.pra.punjab.gov.pk/v/${PRA_NO}`;

const docCtx = (cols: 32 | 48, over: Partial<DocContext['template']> = {}): DocContext => ({
  width_cols: cols,
  currency_exponent: 2,
  utc_offset_ms: PKT,
  branch_name: 'Arif Chatkhara',
  template: {
    header_lines: [],
    footer_lines: ['Shukriya! Phir aaiye - Thank you'],
    show: { tax_reg_no: true, address: true, phone: true, cashier: true, order_no: true, bill_no: true },
    address: 'Main Blvd, Lake City, Lahore',
    phone: '042 3500 0000',
    ...over,
  },
});

const fiscal: FiscalSnapshot = {
  adapter_key: 'PRA',
  pos_id: '1',
  required: true,
  capabilities: { ordering: 'none', credit: true },
  credit_support: 'credit_invoice',
  rounding: { step_minor: 100, mode: 'nearest', applies_to: 'all' },
  receipt: {
    fiscal_number_label: 'PRA invoice',
    tax_reg_labels: [
      { code: 'NTN', label: 'NTN' },
      { code: 'PRA', label: 'PRA' },
    ],
    show_qr: true,
    qr_url_template: 'https://e.pra.punjab.gov.pk/v/{fiscal_number}',
    buyer_id_on_receipt: false,
  },
  seller_registrations: [
    { code: 'NTN', number: '0000000-0' },
    { code: 'PRA', number: '0000000-0' },
  ],
  payment_codes: [],
};

type Line = [units: number, name: string, rupees: number];
const T7: Line[] = [[1, 'Chicken Karahi Full', 2200], [1, 'Seekh Kabab (6)', 900], [6, 'Naan', 360], [2, 'Raita', 240], [1, 'Paye', 1450], [4, 'Soft drink', 560]];
const TK: Line[] = [[1, 'Chicken Biryani', 650], [4, 'Naan', 240], [2, 'Kulcha', 200], [1, 'Raita', 120]];
const TB: Line[] = [...TK, [1, 'Mutton Karahi Half', 1550]];

function invoiceOf(o: { ref: string; issued_at: number; order_type: 'dine_in' | 'takeaway'; lines: Line[]; tax: { rate_bp: number; cls: 'cash' | 'digital'; minor: number }; rounding: number; inclusive?: boolean }): FiscalSaleInvoiceFields {
  const subtotal = o.lines.reduce((n, l) => n + l[2] * 100, 0);
  return {
    series: 'sale',
    invoice_id: `inv-${o.ref}`,
    invoice_ref: o.ref,
    issued_at: o.issued_at,
    order_type: o.order_type,
    jurisdiction_id: 'PK-PB',
    currency_code: 'PKR',
    prices_include_tax: o.inclusive ?? false,
    lines: o.lines.map(([units, name, rupees], i) => ({
      order_item_id: `oi${i}`, item_id: `it${i}`, name, units, unit_price_minor: (rupees * 100) / units, base_minor: rupees * 100,
      discount_minor: 0, tax_profile_id: 'tp1', fiscal_category: 'restaurant_service', taxes: [],
    })),
    service_charge: null,
    subtotal_minor: subtotal,
    discount_minor: 0,
    taxes: [{ tax_profile_id: 'tp1', tax_code: 'PST', label: 'Sales tax', seq: 1, compound: false, payment_class: o.tax.cls, rate_bp: o.tax.rate_bp, base_minor: subtotal, tax_minor: o.tax.minor, rate_ref: null }],
    rounding_minor: o.rounding,
    total_minor: (o.inclusive === true ? subtotal : subtotal + o.tax.minor) + o.rounding,
    payment_ids: ['p1'],
    buyer_id_refused: false,
    fiscal,
  };
}

const dineIn = invoiceOf({ ref: 'AC1-S000419', issued_at: at(14, 4), order_type: 'dine_in', lines: T7, tax: { rate_bp: 1600, cls: 'cash', minor: 91_360 }, rounding: 40 });
const ACKED = { state: 'acked', fiscal_number: PRA_NO, qr_payload: null } as const;
const cashDineIn = (over: Partial<ReceiptDocInput> = {}): ReceiptDocInput => ({
  invoice: dineIn,
  payments: [{ mode_name: 'Cash', payment_class: 'cash', direction: 'in', amount_minor: 662_400, tendered_minor: 1_000_000 }],
  change_minor: 337_600,
  cashier_name: 'Sana',
  type_label: 'TABLE 7',
  waiter_name: 'Bilal',
  fiscal: ACKED,
  buyer: null,
  duplicate: null,
  ...over,
});
const cardTakeaway = (): ReceiptDocInput => ({
  invoice: invoiceOf({ ref: 'AC1-S000420', issued_at: at(14, 4), order_type: 'takeaway', lines: TK, tax: { rate_bp: 500, cls: 'digital', minor: 6_050 }, rounding: -50 }),
  payments: [{ mode_name: 'Card', payment_class: 'digital', direction: 'in', amount_minor: 127_000, reference: '482913' }],
  change_minor: 0,
  cashier_name: 'Sana',
  type_label: 'TAKEAWAY #57',
  waiter_name: null,
  fiscal: ACKED,
  buyer: null,
  duplicate: null,
  token_block: { token: 57, ready_text: '2:20 PM' },
});
const takeawayCash = (): ReceiptDocInput => ({
  invoice: invoiceOf({ ref: 'AC1-S000007', issued_at: at(13, 22), order_type: 'takeaway', lines: TB, tax: { rate_bp: 1600, cls: 'cash', minor: 38_069 }, rounding: 0, inclusive: true }),
  payments: [{ mode_name: 'Cash', payment_class: 'cash', direction: 'in', amount_minor: 276_000, tendered_minor: 400_000 }],
  change_minor: 124_000,
  cashier_name: 'Sana',
  type_label: 'TAKEAWAY #13',
  waiter_name: null,
  fiscal: ACKED,
  buyer: null,
  duplicate: null,
  token_block: { token: 13, ready_text: '2:16 PM' },
});

const RECEIPTS: Record<string, { input: () => ReceiptDocInput; template?: Partial<DocContext['template']>; qr: string[] }> = {
  'receipt-cash-dine-in': { input: () => cashDineIn(), qr: [PRA_QR] },
  'receipt-with-logo': { input: () => cashDineIn(), template: { logo: true }, qr: [PRA_QR] },
  'receipt-pra-pending': { input: () => cashDineIn({ fiscal: { state: 'pending' } }), qr: [] },
  // ⚠️ 05 v1.0.101 FB-4, 03c v1.0.41 FB-R1: a "Final bill" (system only) at a PRA branch — the bar, no number, no QR
  'receipt-final-bill': { input: () => cashDineIn({ invoice: { ...dineIn, fiscal: { ...dineIn.fiscal, required: false, choice: 'system_only' } }, fiscal: { state: 'not_required' } }), qr: [] },
  'receipt-duplicate': { input: () => cashDineIn({ duplicate: { n: 2, by_name: 'Sana', at: at(14, 31) } }), qr: [PRA_QR] },
  'receipt-card-takeaway': { input: cardTakeaway, qr: [PRA_QR] },
  'receipt-takeaway-cash': { input: takeawayCash, qr: [PRA_QR] },
};

// ⚠️ 05 v1.0.41 DB-32 (lead ruling 1): the design generator fixed `receipt-card-takeaway.58` (origin/lane-05-desk/design
// @ 682b8b74, time alone when the date does not fit) — every golden is compared exactly, no mapping.

describe('[05 v1.0.41 DB-16, DB-17; 03c v1.0.17 SL-4, SL-5] receipts = the golden renders', () => {
  for (const [cols, mm] of WIDTHS) {
    for (const [name, r] of Object.entries(RECEIPTS)) {
      it(`[SL-4] ${name}.${mm}`, () => {
        const doc = buildReceiptDoc(r.input(), docCtx(cols, r.template));
        const { actual, expected } = goldenLines(doc, cols, `${name}.${mm}`);
        expect(actual).toEqual(expected);
        expect(qrPayloads(doc, cols)).toEqual(r.qr);
        expect(paperProblems('receipt', doc), '05 v1.0.71 QA13-11: the paper guard').toEqual([]);
      });
    }
  }
});

describe('[05 v1.0.41 DB-17; 03c v1.0.17 SL-6] check bill = the golden render', () => {
  const input = (): CheckBillDocInput => ({
    identifier: 'TABLE 7',
    who: 'Bilal - 4 guests',
    printed_at: at(14, 1),
    lines: T7.map(([units, name, rupees]) => ({ name, units, unit_price_minor: (rupees * 100) / units, amount_minor: rupees * 100 })),
    subtotal_minor: 571_000,
    discount_minor: 0,
    service_charge_minor: 0,
    taxes: [{ label: 'Sales tax', rate_bp: 1600, payment_class: 'cash', tax_minor: 91_360 }],
    rounding_minor: 40,
    cash_total_minor: 662_400,
    paid_minor: 0,
    due_minor: 662_400,
    digital_total_minor: 599_600,
    totals_by_mode: [
      { name: 'Cash', rate_bp: null, total_minor: 662_400 },
      { name: 'Card', rate_bp: 500, total_minor: 599_600 },
    ],
    bill_code: 'POSB:7F3K21Q9',
    currency_code: 'PKR',
    prices_include_tax: false,
    service_charge_taxes: [],
  });
  for (const [cols, mm] of WIDTHS) {
    it(`[SL-6] check-bill.${mm}`, () => {
      const doc = buildCheckBillDoc(input(), docCtx(cols));
      const { actual, expected } = goldenLines(doc, cols, `check-bill.${mm}`);
      expect(actual).toEqual(expected);
      expect(paperProblems('check_bill', doc), '05 v1.0.71 QA13-11: the paper guard').toEqual([]);
      expect(qrPayloads(doc, cols), 'the bill code is the only QR (DB-14)').toEqual(['POSB:7F3K21Q9']);
    });
  }
});

// ⚠️ 12 v1.7 DB-1 (test 82; owner 2026-12-22): the delivery bill — the check bill of a COD key with the delivery block
// (name, by-time, address, landmark, phone, rider and bag, note), door methods only (no card), the tender's change, no QR
describe('[12 v1.7 DB-1] delivery bill = the golden render', () => {
  const input = (): CheckBillDocInput => ({
    identifier: 'DELIVERY D12',
    who: null,
    printed_at: at(14, 30),
    lines: [
      { name: 'Chicken Biryani', units: 2, unit_price_minor: 55_000, amount_minor: 110_000 },
      { name: 'Zarda', units: 1, unit_price_minor: 15_000, amount_minor: 15_000 },
      { name: 'Delivery charge', units: 1, unit_price_minor: 25_000, amount_minor: 25_000 },
    ],
    subtotal_minor: 150_000,
    discount_minor: 0,
    service_charge_minor: 0,
    taxes: [{ label: 'Sales tax', rate_bp: 1600, payment_class: 'cash', tax_minor: 24_000 }],
    rounding_minor: 0,
    cash_total_minor: 174_000,
    paid_minor: 0,
    due_minor: 174_000,
    digital_total_minor: 157_500,
    totals_by_mode: [
      { name: 'Cash', rate_bp: null, total_minor: 174_000 },
      { name: 'JazzCash / Easypaisa', rate_bp: 500, total_minor: 157_500 },
    ],
    bill_code: null,
    currency_code: 'PKR',
    prices_include_tax: false,
    service_charge_taxes: [],
    delivery: {
      reprint: false,
      not_sent: false,
      customer_name: 'Ahmed Raza',
      by_text: '2:55 PM',
      address: 'House 5, Street 2, Block C',
      landmark: 'Near the mosque',
      phone: '0300 1234567',
      rider_line: 'Rider Asad - bag 1 of 3',
      note: 'Gate 2, do not ring the bell',
      tender_line: 'THEY GIVE Rs 2,000 - BRING CHANGE Rs 260',
    },
  });
  for (const [cols, mm] of WIDTHS) {
    it(`[DB-1] delivery-bill.${mm}`, () => {
      const doc = buildCheckBillDoc(input(), docCtx(cols));
      const { actual, expected } = goldenLines(doc, cols, `delivery-bill.${mm}`);
      expect(actual).toEqual(expected);
      expect(paperProblems('check_bill', doc), '05 v1.0.71 QA13-11: the paper guard').toEqual([]);
      expect(qrPayloads(doc, cols), 'no bill-code QR on the delivery bill').toEqual([]);
    });

    // ⚠️ 12r v0.10 DP-2 (03c v1.0.46 P-1): `door_card_enabled` on
    it(`[12r DP-2] delivery-bill-card.${mm}`, () => {
      const base = input();
      const doc = buildCheckBillDoc({ ...base, totals_by_mode: [...base.totals_by_mode!, { name: 'Card', rate_bp: 500, total_minor: 157_500 }] }, docCtx(cols));
      const { actual, expected } = goldenLines(doc, cols, `delivery-bill-card.${mm}`);
      expect(actual).toEqual(expected);
      expect(paperProblems('check_bill', doc), '05 v1.0.71 QA13-11: the paper guard').toEqual([]);
    });
  }
});

// ⚠️ 03c v1.0.17 SL-1, SL-2 (README P1, P2): every slip's bytes start with the job start, and nothing feeds before the
// cut: the last printed line's LF, then GS V 66 0 (then the drawer kick on a cash receipt) — no blank line, no ESC d.
describe('[03c v1.0.17 SL-1, SL-2] the bytes of every golden slip', () => {
  const LF = 0x0a;
  const CUT = [0x1d, 0x56, 66, 0];
  const docs = (cols: 32 | 48) => [
    ...Object.values(RECEIPTS).map((r) => buildReceiptDoc(r.input(), docCtx(cols, r.template))),
    ...Object.values(KITCHEN).map((k) => buildKitchenTicketDoc(k(cols), cols)),
    buildTakeawaySlipDoc(TOKEN, cols),
    buildPrinterTestDoc(cols),
  ];
  for (const [cols, mm] of WIDTHS) {
    it(`[SL-2] ${mm} mm: JOB_START first; one LF then the cut; no feed block`, () => {
      for (const doc of docs(cols)) {
        const bytes = [...encodeDoc(doc, cols)];
        expect(bytes.slice(0, JOB_START.length)).toEqual([...JOB_START]);
        const at = bytes.findIndex((_, i) => CUT.every((b, k) => bytes[i + k] === b));
        expect(at).toBeGreaterThan(0);
        expect(bytes.slice(at - 2, at)).not.toEqual([LF, LF]);
        expect(bytes.slice(at + 4).filter((b) => b === LF)).toEqual([]);
        expect(doc.blocks.some((b) => 'feed' in b)).toBe(false);
        expect(doc.blocks.filter((b) => 'text' in b)[0]).toBeDefined(); // something prints on line 1
      }
    });
  }
});

// ⚠️ 03c v1.0.42 IM-1, IM-2 (test IM-T2): a picture slip on 80 mm is JOB_START, GS v 0 bands of ≤ 255 rows × 72 bytes,
// one LF and the cut; on 58 mm and for kitchen tickets the text bytes; a picture that fails prints the text
describe('[03c v1.0.42 IM-1] picture slips', () => {
  const bands = (bytes: number[]) => {
    const out: Array<{ w: number; rows: number }> = [];
    let i = JOB_START.length;
    while (bytes[i] === 0x1d && bytes[i + 1] === 0x76 && bytes[i + 2] === 0x30) {
      const w = bytes[i + 4]! + 256 * bytes[i + 5]!;
      const rows = bytes[i + 6]! + 256 * bytes[i + 7]!;
      out.push({ w, rows });
      i += 8 + w * rows;
    }
    return { out, rest: bytes.slice(i) };
  };
  it('[IM-T2] the receipts, the check bill and the token slip print as GS v 0 bands on 80 mm, then LF and the cut', () => {
    const docs = [...Object.values(RECEIPTS).map((r) => buildReceiptDoc(r.input(), docCtx(48, r.template))), buildTakeawaySlipDoc(TOKEN, 48)];
    for (const doc of docs) {
      expect(doc.picture).toBeDefined();
      const bytes = [...encodeDoc(doc, 48)];
      expect(bytes.slice(0, JOB_START.length)).toEqual([...JOB_START]);
      const { out, rest } = bands(bytes);
      expect(out.length).toBeGreaterThan(1);
      for (const b of out) {
        expect(b.w).toBe(72);
        expect(b.rows).toBeGreaterThan(0);
        expect(b.rows).toBeLessThanOrEqual(255);
      }
      expect(rest.slice(0, 5)).toEqual([0x0a, 0x1d, 0x56, 66, 0]);
    }
  });
  it('[IM-T2] 58 mm docs and kitchen tickets carry no picture and print text', () => {
    expect(buildReceiptDoc(RECEIPTS[Object.keys(RECEIPTS)[0]!]!.input(), docCtx(32)).picture).toBeUndefined();
    expect(buildTakeawaySlipDoc(TOKEN, 32).picture).toBeUndefined();
    for (const k of Object.values(KITCHEN)) expect(buildKitchenTicketDoc(k(48), 48).picture).toBeUndefined();
  });
  it('[IM-T2] a picture that fails to draw prints the text bytes and reports the error', () => {
    const doc = buildTakeawaySlipDoc(TOKEN, 48);
    const errors: string[] = [];
    const bytes = encodeDoc(doc, 48, {
      onPictureError: (e) => errors.push(e.message),
      drawPicture: () => {
        throw new Error('resvg: no font');
      },
    });
    expect(bytes.equals(encodeDoc({ ...doc, picture: undefined }, 48))).toBe(true);
    expect(errors.length).toBe(1);
    expect([...bytes.subarray(JOB_START.length, JOB_START.length + 3)]).not.toEqual([0x1d, 0x76, 0x30]);
  });
});

// ⚠️ 05 v1.0.81 QA21-11: a token of counter-station lines only (Chai, "ready at once") prints "Ready now" on its receipt,
// as its kitchen ticket's READY NOW — never the stored padded time (was "Ready ~12:31")
describe('[05 v1.0.81 QA21-11] a counter-only token\'s receipt says Ready now', () => {
  for (const cols of [48, 32] as const) {
    it(`[05 v1.0.81 QA21-11] ${cols} cols: "Ready now - show this at pickup", no time`, () => {
      const text = renderDocText(buildReceiptDoc({ ...cardTakeaway(), token_block: { token: 57, ready_text: null, ready_now: true } }, docCtx(cols)), cols);
      expect(text).toContain('Ready now - show this at pickup');
      expect(text).not.toMatch(/Ready ~/);
    });
  }
});

// ⚠️ 12 v1.4 §3.6 R-6 (03c row P-1, owner 12-Q37, T5-M2): the rider slip — COLLECT with each door price (one line per
// price), or PAID; no customer name, no internal ids.
const RIDER: RiderSlipInput = {
  reprint: false,
  token_label: 'D12',
  area: 'Lake City',
  time_text: '2:30 PM',
  address: 'House 5, Street 2, Block C',
  landmark: 'Near the mosque',
  phone: '0300 1234567',
  items: [{ units: 2, name: 'Chicken Biryani' }, { units: 1, name: 'Zarda' }],
  collect: ['Cash Rs 1,740', 'JazzCash / Easypaisa Rs 1,580'],
};

describe('[12 R-6, 03c P-1] rider slips = the golden renders', () => {
  for (const [cols, mm] of WIDTHS) {
    for (const [name, input] of [
      ['rider-slip-collect', RIDER],
      // ⚠️ 12r v0.10 DP-2 (03c v1.0.46 P-1): `door_card_enabled` on, the card at the wallets' price and at its own
      ['rider-slip-collect-card', { ...RIDER, collect: ['Cash Rs 1,740', 'JazzCash / Easypaisa / Card Rs 1,580'] }],
      ['rider-slip-collect-card-own-price', { ...RIDER, collect: [...RIDER.collect!, 'Card Rs 1,620'] }],
      ['rider-slip-paid', { ...RIDER, landmark: null, collect: null }],
      // ⚠️ 12 v1.5 DR-9, DR-3, 12-Q44 (tests 69, 81): name, by-time, the charge line, rider and bag, tender, note
      ['rider-slip-full', { ...RIDER, customer_name: 'Ahmed Raza', by_text: '2:55 PM', items: [...RIDER.items, { units: 1, name: 'Delivery charge' }], rider_line: 'Rider Asad - bag 1 of 3', collect: ['Rs 1,740'], tender_line: 'THEY GIVE Rs 2,000 - BRING CHANGE Rs 260', note: 'Gate 2, do not ring the bell' }],
      // ⚠️ 12 v1.5 DR-6 (test 66): a reprint before dispatch — REPRINT, NOT SENT YET, no rider line
      ['rider-slip-reprint-unsent', { ...RIDER, reprint: true, not_sent: true, customer_name: 'Ahmed Raza', by_text: '2:55 PM', rider_line: 'Rider Asad - bag 1 of 3', collect: ['Rs 1,740'] }],
    ] as const) {
      it(`[P-1] ${name}.${mm}`, () => {
        const { actual, expected } = goldenLines(buildRiderSlipDoc(input, cols), cols, `${name}.${mm}`);
        expect(actual).toEqual(expected);
      });
    }
  }

  it('[test 57] collect lines: methods with one price merged, cash first; one bare amount when every price is equal', () => {
    const rs = (m: number) => `Rs ${(m / 100).toLocaleString('en-US')}`;
    expect(collectLines([{ name: 'Cash', due_minor: 174_000 }, { name: 'JazzCash', due_minor: 158_000 }, { name: 'Easypaisa', due_minor: 158_000 }], rs)).toEqual(['Cash Rs 1,740', 'JazzCash / Easypaisa Rs 1,580']);
    expect(collectLines([{ name: 'Cash', due_minor: 174_000 }, { name: 'JazzCash', due_minor: 174_000 }], rs)).toEqual(['Rs 1,740']);
  });

  // ⚠️ Changed by 12 v1.5 DR-9 (owner 12-Q40 (18)): the rider slip now prints the customer's name (the kitchen ticket
  // still prints none — its own golden test above)
  it('[12 v1.5 DR-9] the customer name prints only when given', () => {
    expect(JSON.stringify(buildRiderSlipDoc(RIDER, 48))).not.toContain('Ahmed');
    expect(JSON.stringify(buildRiderSlipDoc({ ...RIDER, customer_name: 'Ahmed Raza' }, 48))).toContain('Ahmed Raza');
  });
});

// ⚠️ 12 v1.6 S-4 (03c P-1, test 25): the settlement slip = the golden renders
const SETTLEMENT: SettlementSlipInput = {
  rider_name: 'Faisal',
  time_text: '10 Dec 1:34 PM',
  rows: [
    { token_label: 'D3', amount: 'Rs 1,320', paid: false },
    { token_label: 'D4', amount: 'Rs 2,480', paid: false },
    { token_label: 'D5', amount: 'Rs 0', paid: true },
    { token_label: 'D6', amount: 'Rs 1,650', paid: false },
  ],
  float_text: 'Rs 2,000',
  should_text: 'Rs 7,450',
  given_text: 'Rs 7,300',
  outcome: { kind: 'short_owed', amount: 'Rs 150' },
  counted_by: 'Sana, Counter 1',
  approved_by: 'Imran',
};

describe('[12 v1.6 S-4, 03c P-1] the settlement slip = the golden renders', () => {
  for (const [cols, mm] of WIDTHS) {
    for (const [name, input] of [
      ['settlement-slip-short', SETTLEMENT],
      ['settlement-slip-exact', { ...SETTLEMENT, float_text: null, given_text: 'Rs 5,450', should_text: 'Rs 5,450', outcome: { kind: 'exact' }, approved_by: null }],
    ] as const) {
      it(`[P-1] ${name}.${mm}`, () => {
        const { actual, expected } = goldenLines(buildSettlementSlipDoc(input as SettlementSlipInput, cols), cols, `${name}.${mm}`);
        expect(actual).toEqual(expected);
      });
    }
  }
});

// 12r v0.10 §6.4a (03c v1.0.46 row P-1): the door return slip = the golden renders
const DOOR_RETURN: DoorReturnSlipInput = {
  copy: false,
  branch_name: 'Arif Chatkhara - Lake City',
  token_label: 'D12',
  time_text: '30 Dec 9:41 PM',
  rider_name: 'Owais',
  cash_text: 'Rs 1,740',
  found: { mode_name: 'JazzCash', seen_text: 'Rs 1,580' },
  asked_by: 'Sana',
  approved_by: 'Mr Tariq',
};

describe('[12r §6.4a, 03c P-1] the door return slip = the golden renders', () => {
  for (const [cols, mm] of WIDTHS) {
    for (const [name, input] of [
      ['door-return-slip-rider', DOOR_RETURN],
      ['door-return-slip-customer-copy', { ...DOOR_RETURN, copy: true, token_label: 'D7 2026-12-29', rider_name: null, cash_text: 'Rs 180', found: null }],
    ] as const) {
      it(`[P-1] ${name}.${mm}`, () => {
        const { actual, expected } = goldenLines(buildDoorReturnSlipDoc(input as DoorReturnSlipInput, cols), cols, `${name}.${mm}`);
        expect(actual).toEqual(expected);
      });
    }
  }
});

// ⚠️ 05 v1.0.102 DZ-4, DZ-5 (12 v1.6 §4.3 BL-4; tests 45, 25 paper part): the day report's RIDERS and DELIVERY OPEN and the
// shift paper's rider rows = the golden renders.
const DAY_REPORT: ReportDocInput = {
  kind: 'z',
  z_no: 7,
  business_date: '2026-12-20',
  issued_at: Date.UTC(2026, 11, 20, 18, 0),
  currency_code: 'PKR',
  sales: { invoice_count: 4, gross_minor: 812_000, discounts: { count: 0, value_minor: 0, by_reason: [], entries: [] }, service_charge_minor: 0, net_minor: 812_000, taxes: [], rounding_minor: 0, total_minor: 812_000 },
  credits: { count: 0, value_minor: 0, by_reason: [] },
  net_after_credits_minor: 812_000,
  payments_by_mode: [{ mode_name: 'Cash', in_minor: 812_000, out_minor: 0, change_minor: 0 }],
  comps: { value_minor: 0, voided_minor: 0, removals: { count: 0, value_minor: 0 } },
  voids: [],
  reopens: { count: 0, value_minor: 0, entries: [] },
  petty_cash: [],
  open_advances: [],
  shifts: [{ staff_id: 'S1', float_minor: 500_000, expected_minor: 1_127_000, counted_minor: 1_127_000, variance_minor: 0, skipped: false, signoff_state: null }],
  variance_signoffs: [],
  pending_signoffs: [],
  takings_by_taker: [{ staff_id: 'S1', amount_minor: 812_000 }],
  full_refunds: { count: 0, value_minor: 0 },
  fiscal: { pending: 0, acked: 0, rejected: 0, not_required: 4 },
  bills: { count: 4, average_minor: 203_000 },
  open_bills: [],
  carried_over: [],
  brought_forward: [],
  carried_forward: [],
  delivery: {
    riders: [{ rider_staff_id: 'R1', floats_out_minor: 200_000, floats_returned_minor: 200_000, cod_collected_minor: 545_000, short_loss_minor: 0, short_owed_minor: 15_000, owed_repaid_minor: 5_000, owed_written_off_minor: 0, extra_minor: 0, trips: 2, delivered: 4, came_back: 1, avg_delivered_minutes: 38 }],
    open: {
      paid_out: { count: 1, amount_minor: 174_000 },
      refunds_owed: { count: 1, amount_minor: 66_000 },
      money_held: { count: 0, amount_minor: 0 },
      floats: [{ rider_staff_id: 'R1', amount_minor: 50_000, age_minutes: 95 }],
      receivables: [{ rider_staff_id: 'R1', amount_minor: 10_000, from_business_date: '2026-12-18' }],
    },
  },
} as ReportDocInput;

const SHIFT_PAPER: ShiftReportDocInput = {
  staff_name: 'Sana',
  drawer_name: 'Counter 1',
  opened_at: Date.UTC(2026, 11, 20, 5, 0),
  closed_at: Date.UTC(2026, 11, 20, 13, 0),
  float_minor: 500_000,
  cash_taken_minor: 300_000,
  cash_back_minor: 0,
  advances_returned_minor: 0,
  methods: [],
  petty_in_minor: 0,
  petty_out_minor: 0,
  cash_to_safe_minor: 0,
  expected_minor: 790_000,
  counted_minor: 790_000,
  variance_minor: 0,
  not_received_minor: 0,
  // ⚠️ 05 v1.0.103 DZ-8 (owner D-13): gross — 2,850 handed in = 1,000 for bills + 2,000 change money back − 150 short (a loss)
  rider: { floats_out_minor: 200_000, cash_back_minor: 185_000, short_repaid_minor: 5_000, handed_in_minor: 285_000, floats_back_minor: 200_000, short_minor: 15_000, extra_minor: 0, written_off_minor: 15_000 },
};

describe('[05 v1.0.102 DZ-4, DZ-5; 05 v1.0.103 DZ-8] the day report delivery sections and the shift paper rider rows = the golden renders', () => {
  const docCtx = (cols: 32 | 48) => ({ width_cols: cols, currency_exponent: 2, utc_offset_ms: 5 * 3_600_000 });
  for (const [cols, mm] of WIDTHS) {
    it(`[DZ-4] day-report-delivery.${mm}`, () => {
      const { actual, expected } = goldenLines(buildReportDoc(DAY_REPORT, { S1: 'Sana', R1: 'Faisal' }, docCtx(cols)), cols, `day-report-delivery.${mm}`);
      expect(actual).toEqual(expected);
    });
    it(`[DZ-5] shift-paper-rider.${mm}`, () => {
      const { actual, expected } = goldenLines(buildShiftReportDoc(SHIFT_PAPER, docCtx(cols)), cols, `shift-paper-rider.${mm}`);
      expect(actual).toEqual(expected);
    });
  }
});
