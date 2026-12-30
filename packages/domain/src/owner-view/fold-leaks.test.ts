import { describe, expect, it } from 'vitest';
import type { ReportDocInput } from '../billing/docs.js';
import { foldOwnerDay, type OwnerAuditRow, type OwnerInputs, type OwnerWasteRow } from './fold.js';
import { OWNER_LEAK_KINDS } from './types.js';

// 07 v0.9.2 §3.4 (leakage), §3.5 (cash), §7.5 (label templates); T3 and the T30 fold part (A2, A5). Pure: hand-made
// report, audit rows (read 9) and waste rows (read 11); the hub test (build-leaks.int.test.ts) runs the reads.
const T = 1_765_000_000_000;
const S = { ali: 'S_ALI', sara: 'S_SARA', mgr: 'S_MGR', own: 'S_OWN' };

type Report = Record<string, unknown>;
function report(over: Report = {}): ReportDocInput {
  return {
    net_after_credits_minor: 0,
    sales: { service_charge_minor: 0, taxes: [], discounts: { count: 0, value_minor: 0, by_reason: [], entries: [] } },
    credits: { count: 0, value_minor: 0, by_reason: [] },
    bills: { count: 0, average_minor: 0 },
    payments_by_mode: [],
    takings_by_taker: [],
    comps: { value_minor: 0, voided_minor: 0, removals: { count: 0, value_minor: 0 } },
    reopens: { count: 0, value_minor: 0, entries: [] },
    shifts: [],
    ...over,
  } as unknown as ReportDocInput;
}

function inputs(r: ReportDocInput, audit: OwnerAuditRow[] = [], waste: OwnerWasteRow[] = []): OwnerInputs {
  return {
    branch_id: 'BR_1',
    utc_offset_ms: 0,
    session: { business_day_id: 'D1', business_date: '2026-12-11', open_seq: 1, end_seq: null, opened_at: T, closed: true, closed_at: T + 9e6, z_no: 1 },
    report: r,
    names: { staff: { [S.ali]: 'Ali', [S.sara]: 'Sara' }, items: { I_KAR: 'Karahi' }, stock_items: {}, categories: {}, tables: { T_5: '5' }, discount_reasons: {} },
    invoices: [],
    items: [],
    audit,
    waste,
    labels: {
      bills: { B1: { order_type: 'dine_in', table_id: 'T_5', token: null, car_type: null }, B2: { order_type: 'takeaway', table_id: null, token: 42, car_type: null } },
      orders: { O_P: { order_type: 'parking', table_id: null, token: null, car_type: 'sedan' } },
      seatings: {},
    },
    live: null,
  };
}

let seq = 100;
function row(action: OwnerAuditRow['action'], o: Partial<OwnerAuditRow> = {}): OwnerAuditRow {
  seq += 1;
  return {
    seq,
    action,
    actor_staff_id: S.ali,
    approver_staff_id: S.mgr,
    order_id: 'O_1',
    table_id: null,
    subject_id: 'O_1',
    amount_minor: null,
    recorded_at: T + seq * 1000,
    reason_code: null,
    comp_category: null,
    consumed_by_kind: null,
    refund_minor: null,
    units: 1,
    value_minor: null,
    order_item_id: `L_${seq}`,
    unit_price_minor: 1_000,
    item_id: 'I_KAR',
    after_print: false,
    ...o,
  };
}

const sum = (r: Record<string, number>) => Object.values(r).reduce((n, v) => n + v, 0);

describe('[07 v0.9.2 §3.4; T3] leak values and splits', () => {
  it('discount: value and count from the report; splits from its entries; an entry with no reason is Other; evidence bill:<id> with its table label', () => {
    const doc = foldOwnerDay(
      inputs(
        report({
          sales: {
            service_charge_minor: 0,
            taxes: [],
            discounts: {
              count: 2,
              value_minor: 15_000,
              by_reason: [],
              entries: [
                { requester_staff_id: S.ali, approver_staff_id: S.mgr, method: 'pin', value_minor: 10_000, reason_code: 'Eid-Offer', bill_id: 'B1', at: T + 5 },
                { requester_staff_id: S.sara, approver_staff_id: null, method: 'session', value_minor: 5_000 },
              ],
            },
          },
        }),
      ),
    );
    const d = doc.sums.leaks.discount;
    expect(d).toEqual({ value_minor: 15_000, count: 2, by_requester: { [S.ali]: 10_000, [S.sara]: 5_000 }, by_approver: { [S.mgr]: 10_000 }, by_reason: { 'Eid-Offer': 10_000 }, unattributed_minor: 0 });
    expect(doc.sums.evidence.discount).toEqual([{ at: T + 5, ref: 'bill:B1', label: 'Table 5', value_minor: 10_000, requester_id: S.ali, approver_id: S.mgr, reason_code: 'Eid-Offer' }]);
  });

  it('A5 comp = comps − removals (the desk Free items); a comp_removed cancels its line_comped: both leave the splits, the count and the evidence; by_reason = comp_category (v0.9.3)', () => {
    const kept = row('line_comped', { order_item_id: 'L_A', amount_minor: 3_000, value_minor: 3_000, reason_code: 'quality', comp_category: 'remake_quality', units: 2 });
    const gone = row('line_comped', { order_item_id: 'L_B', amount_minor: 2_000, value_minor: 2_000, reason_code: 'late', actor_staff_id: S.sara });
    const removal = row('comp_removed', { order_item_id: 'L_B', amount_minor: 2_000 });
    const doc = foldOwnerDay(inputs(report({ comps: { value_minor: 5_000, voided_minor: 0, removals: { count: 1, value_minor: 2_000 } } }), [kept, gone, removal]));
    expect(doc.sums.leaks.comp).toEqual({ value_minor: 3_000, count: 1, by_requester: { [S.ali]: 3_000 }, by_approver: { [S.mgr]: 3_000 }, by_reason: { remake_quality: 3_000 }, unattributed_minor: 0 });
    expect(doc.sums.evidence.comp).toEqual([{ at: kept.recorded_at, ref: 'line:L_A', label: 'Karahi × 2', value_minor: 3_000, requester_id: S.ali, approver_id: S.mgr, reason_code: 'remake_quality' }]);
  });

  it('C-3: on a day with a reopen, reopen and return are each counted once; the return split is returns_by_reason; the return approver from bill_items_returned', () => {
    const ret = row('bill_items_returned', { subject_id: 'B2', order_id: null, amount_minor: 15_000, reason_code: 'cold', order_item_id: null, item_id: null, unit_price_minor: null, units: null });
    const doc = foldOwnerDay(
      inputs(
        report({
          credits: { count: 2, value_minor: 105_000, by_reason: [] },
          reopens: { count: 1, value_minor: 90_000, entries: [{ requester_staff_id: S.mgr, approver_staff_id: S.own, at: T + 7, reason_code: 'wrong_item', value_minor: 90_000, bill_id: 'B1' }] },
          returns_by_reason: { cold: { count: 1, value_minor: 15_000 } },
        }),
        [ret],
      ),
    );
    expect(doc.sums.leaks.reopen).toEqual({ value_minor: 90_000, count: 1, by_requester: { [S.mgr]: 90_000 }, by_approver: { [S.own]: 90_000 }, by_reason: { wrong_item: 90_000 }, unattributed_minor: 0 });
    expect(doc.sums.leaks.return).toEqual({ value_minor: 15_000, count: 1, by_requester: { [S.ali]: 15_000 }, by_approver: { [S.mgr]: 15_000 }, by_reason: { cold: 15_000 }, unattributed_minor: 0 });
    expect(doc.sums.evidence.reopen.map((e) => [e.ref, e.label])).toEqual([['bill:B1', 'Table 5']]);
    expect(doc.sums.evidence.return.map((e) => [e.ref, e.label, e.value_minor])).toEqual([['bill:B2', '#42', 15_000]]);
  });

  it('[final kit Q07-100] a weighed line (sale unit g / ml) is labelled "<name> · weighed", never "× N"; a counted one keeps "× N"', () => {
    const doc = foldOwnerDay(inputs(report(), [row('item_voided', { units: 1, unit_price_minor: 375_000, sale_unit: 'g' }), row('item_voided', { units: 2, sale_unit: 'each' }), row('line_comped', { units: 1, value_minor: 500, sale_unit: 'ml' })]));
    expect(doc.sums.evidence.void.map((e) => e.label).sort()).toEqual(['Karahi · weighed', 'Karahi × 2']);
    expect(doc.sums.evidence.comp.map((e) => e.label)).toEqual(['Karahi · weighed']);
  });

  it('void: refund_minor, else units × unit price; A2 after_print over ALL voids while evidence keeps the newest 50', () => {
    const voids = Array.from({ length: 60 }, (_, i) => row('item_voided', { units: 2, unit_price_minor: 500, reason_code: 'wrong_item', after_print: i === 0 }));
    voids.push(row('item_voided', { refund_minor: 700, units: 3, after_print: true }));
    const doc = foldOwnerDay(inputs(report(), voids));
    const v = doc.sums.leaks.void;
    expect(v.value_minor).toBe(60 * 1_000 + 700);
    expect(v.count).toBe(61);
    expect([v.after_print_count, v.after_print_minor]).toEqual([2, 1_000 + 700]); // the oldest void (outside the 50) still counts
    expect(doc.sums.evidence.void).toHaveLength(50);
    expect(doc.sums.evidence.void[0]).toMatchObject({ value_minor: 700, after_print: true, label: 'Karahi × 3' }); // newest first
    expect(doc.sums.evidence.void.at(-1)!.at).toBeGreaterThan(voids[0]!.recorded_at);
  });


  it('unpaid handover: the approved due; requester and approver; evidence order:<id> with its template label', () => {
    const doc = foldOwnerDay(inputs(report(), [row('unpaid_handover_approved', { order_id: 'O_P', subject_id: 'O_P', amount_minor: 4_400, order_item_id: null, item_id: null })]));
    expect(doc.sums.leaks.unpaid_handover).toMatchObject({ value_minor: 4_400, count: 1, by_requester: { [S.ali]: 4_400 }, by_approver: { [S.mgr]: 4_400 } });
    expect(doc.sums.evidence.unpaid_handover.map((e) => [e.ref, e.label])).toEqual([['order:O_P', 'Parking SEDAN']]); // Q07-36: the car type upper-cased
  });

  // ⚠️ 12r v0.10 (07 v0.9.17 row O-2; R9b): the cashier only while the charge stands on her
  it('[12r O-2] not received: taken off the cashier after her shift closed, or carried by the rider or the restaurant → a loss that names nobody', () => {
    const shift = (staff_id: string, not_received_minor: number, after: number[]) => ({ shift_id: `SH_${staff_id}`, staff_id, float_minor: 0, expected_minor: 0, counted_minor: 0, variance_minor: 0, not_received_minor, skipped: false, signoff_state: null, opened_at: T, closed_at: T + 100, after_close: after.map((amount_minor) => ({ mode_name: 'JazzCash', amount_minor, signoff_state: null, by_staff_id: S.mgr })) });
    const doc = foldOwnerDay(inputs(report({ shifts: [shift(S.ali, 1_580, [-1_580]), shift(S.sara, 3_000, [-1_000, 500])], not_received: { count: 4, amount_minor: 6_080, marked_by: [S.mgr] } })));
    expect(doc.sums.leaks.not_received).toEqual({ value_minor: 6_080, count: 4, by_requester: { [S.sara]: 2_500 }, by_approver: { [S.mgr]: 500 }, by_reason: {}, unattributed_minor: 3_580 });
    expect(doc.sums.evidence.not_received.map((e) => [e.ref, e.value_minor])).toEqual([[`shift:SH_${S.sara}`, 2_000]]);
    expect(doc.sums.cash.shifts.map((s) => s.not_received_minor)).toEqual([0, 2_500]);
  });

  it('§3.5 cash short (Σ negative variance) and not received split by shift (+ after close); cash.shifts from the report', () => {
    const doc = foldOwnerDay(
      inputs(
        report({
          shifts: [
            { shift_id: 'SH1', staff_id: S.ali, float_minor: 0, expected_minor: 10_000, counted_minor: 9_000, variance_minor: -1_000, not_received_minor: 2_000, skipped: false, signoff_state: 'Approved', opened_at: T, closed_at: T + 100, reason_code: 'count_again', after_close: [{ mode_name: 'Wallet', amount_minor: 500, signoff_state: null, by_staff_id: S.mgr }] },
            { shift_id: 'SH2', staff_id: S.sara, float_minor: 0, expected_minor: 5_000, counted_minor: 5_200, variance_minor: 200, not_received_minor: 0, skipped: false, signoff_state: null, opened_at: T, closed_at: null },
          ],
          not_received: { count: 2, amount_minor: 2_500, marked_by: [S.mgr] },
        }),
      ),
    );
    expect(doc.sums.leaks.cash_short).toEqual({ value_minor: 1_000, count: 1, by_requester: { [S.ali]: 1_000 }, by_approver: {}, by_reason: { count_again: 1_000 }, unattributed_minor: 0 });
    expect(doc.sums.evidence.cash_short).toEqual([{ at: T + 100, ref: 'shift:SH1', label: 'Ali shift', value_minor: 1_000, requester_id: S.ali, approver_id: null, reason_code: 'count_again' }]);
    expect(doc.sums.leaks.not_received).toEqual({ value_minor: 2_500, count: 2, by_requester: { [S.ali]: 2_500 }, by_approver: { [S.mgr]: 500 }, by_reason: {}, unattributed_minor: 0 });
    expect(doc.sums.cash.shifts).toEqual([
      { shift_id: 'SH1', staff_id: S.ali, opened_at: T, closed_at: T + 100, expected_minor: 10_000, counted_minor: 9_000, variance_minor: -1_000, state: 'Approved', reason_code: 'count_again', not_received_minor: 2_500 },
      { shift_id: 'SH2', staff_id: S.sara, opened_at: T, closed_at: null, expected_minor: 5_000, counted_minor: 5_200, variance_minor: 200, state: null, reason_code: null, not_received_minor: 0 },
    ]);
  });

  it('waste: Σ value (read 11) by reason and stock item; recorded by → requester', () => {
    const doc = foldOwnerDay(
      inputs(report(), [], [
        { stock_item_id: 'SI_BEEF', reason_code: 'spoiled', value_minor: 1_200, actor_id: S.ali },
        { stock_item_id: 'SI_BEEF', reason_code: 'burnt', value_minor: 300, actor_id: S.sara },
        { stock_item_id: 'SI_NAAN', reason_code: 'spoiled', value_minor: 0, actor_id: S.ali },
      ]),
    );
    expect(doc.sums.leaks.waste).toEqual({ value_minor: 1_500, count: 3, by_requester: { [S.ali]: 1_200, [S.sara]: 300 }, by_approver: {}, by_reason: { spoiled: 1_200, burnt: 300 }, unattributed_minor: 0 });
    expect(doc.sums.waste).toEqual({ by_reason: { spoiled: 1_200, burnt: 300 }, by_item: { SI_BEEF: 1_500, SI_NAAN: 0 } });
  });

  it('G-7: cooked waste (no frozen cost, value null) adds 0 and 1 to unvalued_count; it leaves the count, the splits and by_item', () => {
    const doc = foldOwnerDay(
      inputs(report(), [], [
        { stock_item_id: 'SI_BEEF', reason_code: 'spoiled', value_minor: 1_200, actor_id: S.ali },
        { stock_item_id: 'SI_KARAHI', reason_code: 'burnt', value_minor: null, actor_id: S.sara },
        { stock_item_id: 'SI_KARAHI', reason_code: 'burnt', value_minor: null, actor_id: S.sara },
      ]),
    );
    expect(doc.sums.leaks.waste).toEqual({ value_minor: 1_200, count: 1, by_requester: { [S.ali]: 1_200 }, by_approver: {}, by_reason: { spoiled: 1_200 }, unattributed_minor: 0 });
    expect(doc.sums.waste).toEqual({ by_reason: { spoiled: 1_200 }, by_item: { SI_BEEF: 1_200 }, unvalued_count: 2 });
  });

  it('T3: for every kind, by_requester + unattributed = value (Other holds what no row attributes)', () => {
    const doc = foldOwnerDay(
      inputs(
        report({
          sales: { service_charge_minor: 0, taxes: [], discounts: { count: 3, value_minor: 9_000, by_reason: [], entries: [{ requester_staff_id: S.ali, approver_staff_id: null, method: 'pin', value_minor: 4_000 }] } },
          comps: { value_minor: 2_500, voided_minor: 0, removals: { count: 0, value_minor: 0 } },
          credits: { count: 1, value_minor: 6_000, by_reason: [] },
          returns_by_reason: { cold: { count: 1, value_minor: 6_000 } },
        }),
        [row('line_comped', { amount_minor: 1_000, value_minor: 1_000 })],
      ),
    );
    for (const k of OWNER_LEAK_KINDS) {
      const l = doc.sums.leaks[k];
      expect(sum(l.by_requester) + l.unattributed_minor, k).toBe(l.value_minor);
    }
    expect(doc.sums.leaks.discount.unattributed_minor).toBe(5_000);
    expect(doc.sums.leaks.comp.unattributed_minor).toBe(1_500);
    expect(doc.sums.leaks.return).toMatchObject({ unattributed_minor: 6_000, by_reason: { cold: 6_000 } });
  });
});
