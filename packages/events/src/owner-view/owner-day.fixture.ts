import { OWNER_LEAK_KINDS, type OwnerDay, type OwnerLeak, type OwnerLeakKind } from '@pos/domain';

// 07 v0.9.2 §5.3: one valid OwnerDay (a closed session) for the schema and hash tests.
const leak = (): OwnerLeak => ({ value_minor: 0, count: 0, by_requester: {}, by_approver: {}, by_reason: {}, unattributed_minor: 0 });
const perKind = <T>(f: () => T) => Object.fromEntries(OWNER_LEAK_KINDS.map((k) => [k, f()])) as Record<OwnerLeakKind, T>;
const sb = (sales_minor: number, bills: number) => ({ sales_minor, bills });

export function ownerDayFixture(): OwnerDay {
  const leaks: OwnerDay['sums']['leaks'] = perKind(leak);
  leaks.discount = { value_minor: 20_000, count: 1, by_requester: { ST_CASH: 20_000 }, by_approver: { ST_MGR: 20_000 }, by_reason: { 'Eid-Offer': 20_000 }, unattributed_minor: 0 };
  leaks.return = { value_minor: 5_000, count: 1, by_requester: {}, by_approver: { ST_MGR: 5_000 }, by_reason: { cold: 5_000 }, unattributed_minor: 0 };
  leaks.void = { ...leak(), value_minor: 2_400, count: 2, by_requester: { ST_CASH: 2_400 }, by_reason: { wrong_item: 2_400 }, after_print_count: 1, after_print_minor: 1_200 };
  const evidence: OwnerDay['sums']['evidence'] = perKind((): OwnerDay['sums']['evidence']['discount'] => []);
  evidence.discount = [{ at: 1_765_400_000_000, ref: 'bill:01KBILL0000000000000000001', label: 'Table T4', value_minor: 20_000, requester_id: 'ST_CASH', approver_id: 'ST_MGR', reason_code: 'Eid-Offer' }];
  evidence.void = [
    { at: 1_765_410_000_000, ref: 'line:L7', label: 'Chicken biryani × 1', value_minor: 1_200, requester_id: 'ST_CASH', approver_id: null, reason_code: 'wrong_item', after_print: true },
    { at: 1_765_400_500_000, ref: 'line:L3', label: 'Chicken biryani × 1', value_minor: 1_200, requester_id: 'ST_CASH', approver_id: null, reason_code: 'wrong_item', after_print: false },
  ];
  return {
    schema_version: 1,
    meta: {
      branch_id: 'BR_1',
      business_day_id: '01KDAY00000000000000000001',
      business_date: '2026-12-11',
      weekday: 5,
      utc_offset_ms: 5 * 3_600_000, // a +05:00 hub
      open_seq: 120,
      opened_at: 1_765_390_000_000,
      closed_at: 1_765_430_000_000,
      closed: true,
      z_no: 7,
      names: {
        staff: { ST_CASH: 'Asma', ST_MGR: 'Bilal' },
        items: { IT_BIRYANI: 'Chicken biryani' },
        stock_items: { SI_RICE: 'Rice' },
        categories: { CAT_MAIN: 'Mains' },
        tables: { T4: 'T4' },
        discount_reasons: { 'Eid-Offer': 'Eid offer' },
      },
    },
    sums: {
      money: {
        sales_minor: 95_000,
        sale_tax_minor: 12_000,
        sale_service_charge_minor: 0,
        credits_minor: 5_000,
        unrefunded_credits_minor: 0,
        bills: 4,
        bills_average_minor: 25_000,
        taxes: [{ payment_class: 'cash', tax_code: 'GST', tax_profile_id: 'TC_FOOD', rate_bp: 1_600, label: 'GST 16%', tax_minor: 12_000 }], // Q07-40
        hours: [sb(50_000, 2), sb(45_000, 2)],
        h_over: sb(0, 0),
        order_type: { dine_in: sb(70_000, 3), takeaway: sb(25_000, 1), parking: sb(0, 0) },
        by_mode: [
          { mode_name: 'Cash', net_minor: 60_000 },
          { mode_name: 'Card · HBL', net_minor: 35_000 },
        ],
        takings: [{ staff_id: 'ST_CASH', net_minor: 95_000 }],
      },
      items: [
        { item_id: 'IT_BIRYANI', line_kind: 'item', category_id: 'CAT_MAIN', units: 4, sales_minor: 80_000, cost_minor: 30_000, uncosted_units: 0, status: 'costed' },
        { deal_id: 'DL_FAMILY', line_kind: 'deal', category_id: null, units: 1, sales_minor: 15_000, cost_minor: 0, uncosted_units: 1, status: 'partial' },
      ],
      leaks,
      evidence,
      cash: {
        shifts: [
          { shift_id: 'SH1', staff_id: 'ST_CASH', opened_at: 1_765_390_000_000, closed_at: 1_765_429_000_000, expected_minor: 60_000, counted_minor: 59_000, variance_minor: -1_000, state: 'approved', reason_code: 'count_again', not_received_minor: 0 },
        ],
      },
      waste: { by_reason: { spoiled: 1_500 }, by_item: { SI_RICE: 1_500 } },
    },
    live: null,
  };
}
