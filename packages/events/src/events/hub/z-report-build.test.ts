import { buildReport, type ReportInput } from '@pos/domain';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ZReportIssuedPayload, ZReportSchema } from './ZReportIssued.v1';

// 05 §6.25, §6.26, §11 task 26a: a Z built by the pure `buildReport` (domain) parses with the `ZReportIssued` report
// schema (strict), so the day-close appender (task 25) can append it as built. Lives in packages/events because
// events depends on domain, never the reverse. Amounts are PKR minor units.

const ISSUED_AT = Date.UTC(2026, 10, 19, 18, 0, 0);
const MIN = 60_000;
const tax = (payment_class: 'cash' | 'digital', rate_bp: number, tax_minor: number) => ({
  tax_code: 'PST',
  label: 'PST',
  tax_profile_id: 'tp1',
  payment_class,
  rate_bp,
  tax_minor,
});

/** Every list of the report non-empty (open bills excepted: a Z carries none). */
const FULL: ReportInput = {
  kind: 'z',
  z_no: 41,
  business_date: '2026-11-19',
  issued_at: ISSUED_AT,
  currency_code: 'PKR',
  invoices: [
    {
      invoice_id: 'inv-s1', series: 'sale', bill_id: 'b1', subtotal_minor: 571_000, discount_minor: 10_000, service_charge_minor: 0,
      rounding_minor: -60, total_minor: 650_700, taxes: [tax('cash', 1600, 89_760)], fiscal_state: 'acked',
      discount: { reason_code: 'regular_customer', requester_staff_id: 's1', approver_staff_id: 's9' }, credit_reason_code: null,
    },
    {
      invoice_id: 'inv-s2', series: 'sale', bill_id: 'b2', subtotal_minor: 571_000, discount_minor: 0, service_charge_minor: 28_550,
      rounding_minor: 50, total_minor: 629_000, taxes: [tax('digital', 500, 29_400)], fiscal_state: 'pending',
      discount: null, credit_reason_code: null,
    },
    {
      invoice_id: 'inv-c1', series: 'credit', bill_id: 'b0', subtotal_minor: 571_000, discount_minor: 0, service_charge_minor: 0,
      rounding_minor: -60, total_minor: 662_300, taxes: [tax('cash', 1600, 91_360)], fiscal_state: 'not_required',
      discount: null, credit_reason_code: 'wrong_item_billed',
    },
  ],
  takings: [
    { mode_id: 'cash', mode_name: 'Cash', taken_by_staff_id: 's1', in_minor: 1_400_000, out_minor: 662_300, change_minor: 86_900 },
    { mode_id: 'card', mode_name: 'Card', taken_by_staff_id: 's2', in_minor: 629_000, out_minor: 0, change_minor: 0 },
  ],
  comps: [{ value_minor: 45_000 }],
  comp_removals: [{ comp_minor: 45_000 }],
  voids: [
    { disposition: 'wastage', units: 1, refund_minor: 19_100, comp_voided_minor: 19_100 },
    { disposition: null, units: 2, refund_minor: 5_000 },
  ],
  reopens: [{ reopen_id: 'ev-r1', requester_staff_id: 's1', approver_staff_id: null, credit_invoice_ids: ['inv-c1'] }],
  full_refunds: [{ bill_id: 'b7', credit_totals_minor: [25_000] }],
  // ⚠️ 05 v1.0.41 DB-9: and a drop to the safe (its own cash_to_safe line)
  petty: [{ category_name: 'Vegetables', kind: 'out', amount_minor: 120_000 }, { category_name: 'drop', kind: 'drop', amount_minor: 400_000 }],
  open_advances: [{ staff_id: 's2', amount_minor: 50_000, at: ISSUED_AT - 300 * MIN }],
  shifts: [
    { shift_id: 'sh1', staff_id: 's1', float_minor: 500_000, expected_cash_minor: 1_150_700, counted_minor: 1_150_000, variance_minor: -700, count_skipped: false, variance_state: 'approved' },
    { shift_id: 'sh2', staff_id: 's2', float_minor: 0, expected_cash_minor: 200_000, counted_minor: null, variance_minor: null, count_skipped: true, variance_state: null },
  ],
  variance_signoffs: [{ shift_date: '2026-11-18', staff_id: 's3', variance_minor: -1_000, outcome: 'approved', approver_staff_id: 's9', signed_at: ISSUED_AT - MIN }],
  pending_signoffs: [{ shift_date: '2026-11-17', staff_id: 's4', variance_minor: -300 }],
  open_bills: [{ identifier: 'T4', open_minutes: 300 }],
  open_bill_flag_minutes: 240,
  carried_over: [{ label: '#12', carried_in: true }],
  brought_forward: [{ mode_id: 'cash', mode_name: 'Cash', shift_staff_id: 's1', direction: 'in', amount_minor: 20_000 }],
  carried_forward: [{ mode_id: 'card', mode_name: 'Card', shift_staff_id: 's2', direction: 'in', amount_minor: 30_000 }],
};

describe('buildReport → ZReportIssued (05 §6.25, §6.26)', () => {
  it('[task 26a] a fully populated Z built by buildReport parses with ZReportSchema and ZReportIssuedPayload', () => {
    const report = buildReport(FULL);
    const parsed = ZReportSchema.safeParse(report);
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual(report);
    // every list the fixture fills is non-empty in the built report (the parse is not vacuous)
    for (const [k, v] of Object.entries(report)) if (Array.isArray(v) && k !== 'open_bills') expect(v.length, k).toBeGreaterThan(0);
    expect(report.sales.taxes.length).toBeGreaterThan(0);
    // ⚠️ 05 v1.0.41 DB-9 (#65u): the drop is the Z's cash_to_safe, never a petty row; a Z stored before v1.0.41 (no key) still parses
    expect(parsed.data?.cash_to_safe).toEqual({ count: 1, amount_minor: 400_000 });
    expect(report.petty_cash.map((p) => p.kind)).toEqual(['out']);
    const older: Partial<typeof report> = { ...report };
    delete older.cash_to_safe;
    expect(ZReportSchema.safeParse(older).success).toBe(true);
    expect(report.sales.discounts.entries.length).toBeGreaterThan(0);
    const payload = ZReportIssuedPayload.safeParse({ business_date: '2026-11-19', z_no: 41, report });
    expect(payload.success).toBe(true);
  });

  it('[05 v1.0.101 FB-3] a Z with by_fiscal (and sent_later) parses; a stray key is refused', () => {
    const report = buildReport({ ...FULL, fiscal_authority: 'pra' });
    expect(report.sales.by_fiscal?.authority).toBe('PRA');
    expect(ZReportSchema.safeParse(report).success).toBe(true);
    const later = { ...report, sales: { ...report.sales, by_fiscal: { ...report.sales.by_fiscal!, sent_later: { invoice_count: 1, gross_minor: 1, tax_minor: 0 } } } };
    expect(ZReportSchema.safeParse(later).success).toBe(true);
    const stray = { ...report, sales: { ...report.sales, by_fiscal: { ...report.sales.by_fiscal!, extra: 1 } } };
    expect(ZReportSchema.safeParse(stray).success).toBe(false);
  });

  // ⚠️ 05 DZ-7 (QA, owner 2026-12-21, D-4): the delivery charges, an optional key of sales (R29 additive, no version)
  it('[05 DZ-7] a Z with sales.delivery_charge_minor parses; an older Z without it still parses; a negative one is refused', () => {
    const report = buildReport({ ...FULL, invoices: FULL.invoices.map((i) => (i.invoice_id === 'inv-s2' ? { ...i, delivery_charge_minor: 10_000 } : i)) });
    expect(report.sales.delivery_charge_minor).toBe(10_000);
    const parsed = ZReportSchema.safeParse(report);
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.data?.sales.delivery_charge_minor).toBe(10_000);
    expect(ZReportSchema.safeParse(buildReport(FULL)).success).toBe(true);
    expect(ZReportSchema.safeParse({ ...report, sales: { ...report.sales, delivery_charge_minor: -1 } }).success).toBe(false);
  });

  // ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the Returns line, an optional key of the report (R29 additive, no version)
  it('[05 v1.0.103 D-19] a Z with returns parses; an older Z without it still parses; a name in it is refused', () => {
    const credit = { ...FULL.invoices[0]!, invoice_id: 'inv-c9', series: 'credit' as const, total_minor: 65_000, credit_reason_code: 'delivery_cancelled', return_approver_staff_id: 'mgr-1' };
    const report = buildReport({ ...FULL, invoices: [...FULL.invoices, credit] });
    expect(report.returns).toEqual({ count: 1, value_minor: 65_000, approvers: [{ approver_staff_id: 'mgr-1', count: 1, value_minor: 65_000 }] });
    const parsed = ZReportSchema.safeParse(report);
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.data?.returns?.count).toBe(1);
    expect(ZReportSchema.safeParse(buildReport(FULL)).success).toBe(true);
    expect(ZReportSchema.safeParse({ ...report, returns: { ...report.returns!, approvers: [{ ...report.returns!.approvers[0]!, approver_name: 'Imran' }] } }).success).toBe(false);
  });

  it('[H16-5] the strict schema refuses a staff name smuggled into the built report', () => {
    const report = buildReport(FULL);
    const bad = { ...report, shifts: report.shifts.map((s) => ({ ...s, staff_name: 'Bilal' })) };
    expect(ZReportSchema.safeParse(bad).success).toBe(false);
  });
});

// 07 v0.9.1 §4.3 (05 patch, owner Y-4), N-1: every field the patch adds to `buildReport` is an optional key of the
// strict Z schema, so Close day (which parses the Z, day-close.ts) still appends it.
describe('[07 T27] the 05 patch fields pass the strict Z schema (07 §4.3, N-1)', () => {
  it('a Z carrying every 05 patch field (discount at / reason / bill, reopen at / reason / value / bill, returns_by_reason, shift id / reason) parses with ZReportIssuedPayload', () => {
    const withPatch: ReportInput = {
      ...FULL,
      reopens: FULL.reopens.map((r) => ({ ...r, at: ISSUED_AT - 20 * MIN })),
      shifts: FULL.shifts.map((s) => ({ ...s, reason_code: 'counting_error' })),
      // a return's credit (no reopen names it) → returns_by_reason (07 §4.3 row 5)
      invoices: [
        ...FULL.invoices.map((i) => (i.discount === null ? i : { ...i, discount: { ...i.discount, at: ISSUED_AT - 30 * MIN } })),
        { ...FULL.invoices[2]!, invoice_id: 'inv-c2', bill_id: 'b2', total_minor: 15_000, credit_reason_code: 'cold_food', ref_invoice_id: 'inv-s2' },
      ],
    };
    const report = buildReport(withPatch);
    expect(report.sales.discounts.entries[0]).toMatchObject({ reason_code: 'regular_customer', bill_id: 'b1', at: ISSUED_AT - 30 * MIN });
    expect(report.reopens.entries[0]).toMatchObject({ at: ISSUED_AT - 20 * MIN });
    expect(report.shifts[0]).toMatchObject({ shift_id: 'sh1', reason_code: 'counting_error' });
    expect(report.reopens.entries[0]).toMatchObject({ reason_code: 'wrong_item_billed', value_minor: 662_300, bill_id: 'b0' });
    expect(report.returns_by_reason).toEqual({ cold_food: { count: 1, value_minor: 15_000 } });
    expect(ZReportIssuedPayload.parse({ business_date: '2026-11-19', z_no: 41, report }).report).toEqual(report);
  });
});

// 07 v0.9.1 T27: "existing X/Z outputs are byte-identical apart from the added keys". The baseline is the pre-patch
// `buildReport` (commit c6178015, before 07 §4.3) run on this file's FULL input as a Z and as an X, stored verbatim.
describe('[07 T27] byte-identical to the pre-patch report apart from the 05 patch keys (07 §4.3)', () => {
  /** the keys 07 §4.3 adds, and only those (FULL gives no `at` and no shift reason) */
  const omit = <T extends object>(o: T, keys: readonly string[]): Partial<T> => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k))) as Partial<T>;
  const strip = (r: ReturnType<typeof buildReport>) => ({
    ...r,
    sales: { ...r.sales, discounts: { ...r.sales.discounts, entries: r.sales.discounts.entries.map((e) => omit(e, ['reason_code', 'bill_id', 'at'])) } },
    reopens: { ...r.reopens, entries: r.reopens.entries.map((e) => omit(e, ['at', 'reason_code', 'value_minor', 'bill_id'])) },
    shifts: r.shifts.map((x) => omit(x, ['shift_id', 'reason_code'])),
  });

  it('Z and X: JSON equal byte for byte once the added keys are removed', () => {
    const pre = JSON.parse(readFileSync(new URL('./__fixtures__/report-pre-07.json', import.meta.url), 'utf8')) as { z: unknown; x: unknown };
    const z = buildReport(FULL);
    const x = buildReport({ ...FULL, kind: 'x', z_no: null });
    expect('returns_by_reason' in z).toBe(false); // FULL's only credit is the reopen's
    expect(JSON.stringify(strip(z))).toBe(JSON.stringify(pre.z));
    expect(JSON.stringify(strip(x))).toBe(JSON.stringify(pre.x));
  });
});
