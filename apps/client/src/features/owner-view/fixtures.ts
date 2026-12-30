import type {
  OwnerBranchesView,
  OwnerHomeView,
  OwnerLeakKindView,
  OwnerLeaksView,
  OwnerNames,
  OwnerRuleRow,
  OwnerSalesView,
  OwnerViewHead,
} from '@pos/domain';
import type { OwnerApi, OwnerDayRow, OwnerHomeRead, OwnerResult } from './api';

// Test-only: hand-made compose outputs (07 v0.9.3 §3.6 output types) for the screen tests. Figures follow the design
// hand-off's fixture day (Main Boulevard, Fri 11 Dec, 2:31 PM, a +05:00 hub). Nothing here is computed: each view is
// what compose would hand the screens.

export const PKT = 5 * 3_600_000;
const at = (h: number, m: number, day = 11): number => Date.UTC(2026, 11, day, h, m) - PKT;
export const NOW = at(14, 31);

export const NAMES: OwnerNames = {
  staff: { S1: 'Bilal A.', S2: 'Hina S.', S3: 'Omar F.', S4: 'Sana K.', S5: 'Ali R.' },
  items: { I1: 'Chicken burger', I2: 'Chicken biryani', I3: 'Daal', D1: 'Family deal' },
  stock_items: { K1: 'Chicken', K2: 'Bread buns' },
  categories: { C1: 'Burgers', C2: 'Rice', C3: 'Mains' },
  tables: { T4: '4', T9: '9' },
  discount_reasons: { regular: 'Regular customer' },
};

const SESSION_TODAY = {
  business_day_id: 'BD-11',
  business_date: '2026-12-11',
  weekday: 5,
  open_seq: 900,
  opened_at: at(9, 2),
  closed_at: null,
  closed: false,
  z_no: null,
  schema_version: 1,
};

const head = (over: Partial<OwnerViewHead> = {}): OwnerViewHead => ({
  branch_id: 'B1',
  dates: ['2026-12-11'],
  sessions: [SESSION_TODAY],
  now: NOW,
  as_of: NOW, // Q07-44: the data time (server contract v0.9.4)
  not_live_since: null,
  not_live: null,
  utc_offset_ms: PKT,
  earlier_hub: [],
  not_closed_earlier_hub: [],
  names: NAMES,
  ...over,
});

const hours = (list: number[]) => list.map((rs) => ({ sales_minor: rs * 100, bills: Math.max(1, Math.round(rs / 1500)) }));
// clock hours 0..14 of the business date (sales from 9 AM)
const TODAY_HOURS = hours([0, 0, 0, 0, 0, 0, 0, 0, 0, 3_000, 6_200, 9_400, 26_640, 78_600, 52_300, 31_500]);

const MONEY = {
  sales_minor: 20_764_000,
  sale_tax_minor: 2_561_000,
  sale_service_charge_minor: 642_000,
  credits_minor: 115_000,
  unrefunded_credits_minor: 0,
  bills: 138,
  bills_average_minor: 150_464,
  average_across_days: false,
  taxes: [
    // Q07-40: the report's lines 1:1 (lane D shows each line's payment class and rate)
    { payment_class: 'cash' as const, tax_code: 'GST', tax_profile_id: 'TC_STD', rate_bp: 1_600, label: 'Standard · 16%', tax_minor: 1_893_000 },
    { payment_class: 'digital' as const, tax_code: 'GST', tax_profile_id: 'TC_STD', rate_bp: 500, label: 'Standard · 16%', tax_minor: 394_000 },
    { payment_class: 'cash' as const, tax_code: 'GST', tax_profile_id: 'TC_DRINKS', rate_bp: 1_600, label: 'Drinks · 16%', tax_minor: 274_000 },
  ],
  hours: TODAY_HOURS,
  h_over: { sales_minor: 0, bills: 0 },
  order_type: {
    dine_in: { sales_minor: 11_212_600, bills: 70 },
    takeaway: { sales_minor: 7_267_400, bills: 52 },
    parking: { sales_minor: 2_284_000, bills: 16 },
  },
  by_mode: [
    { mode_name: 'Cash', net_minor: 9_821_000 },
    { mode_name: 'Card', net_minor: 7_693_000 },
    { mode_name: 'QR wallet', net_minor: 2_640_000 },
    { mode_name: 'Bank transfer', net_minor: 610_000 },
  ],
  takings: [
    { staff_id: 'S5', net_minor: 4_123_000 },
    { staff_id: 'S1', net_minor: 5_881_000 },
    { staff_id: 'S2', net_minor: 1_830_000 },
  ],
  by_date: [{ business_date: '2026-12-11', sales_minor: 20_764_000, bills: 138 }],
  fiscal: null, // ⚠️ 07 v0.9.13 FB-O1: no authority in the fixture
};

const BASELINE = { weekday: 5, dates: ['2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04'], n: 4 };

export const RULES: OwnerRuleRow[] = [
  { id: 'E1', severity: 'high', value_minor: 240_000, target: { tab: 'leakage', kind: 'cash', ref: 'shift:SH1' }, shift_id: 'SH1', staff_id: 'S1', variance_minor: -240_000 },
  { id: 'E4', severity: 'medium', value_minor: 984_000, target: { tab: 'leakage', kind: 'discount', ref: null }, usual_minor: 615_000 },
  { id: 'E6', severity: 'medium', value_minor: 138_000, target: { tab: 'leakage', kind: 'void', ref: 'line:L7' }, kind: 'void', count: 1 },
  { id: 'E7', severity: 'medium', value_minor: 432_000, target: { tab: 'home', kind: 'open_bills', ref: 'bill:BL9' }, label: 'Table 9', opened_at: at(13, 17), minutes: 74 },
  { id: 'E2', severity: 'medium', value_minor: 315_000, target: { tab: 'leakage', kind: 'to_verify', ref: null }, count: 2, oldest_at: at(13, 51) },
];

export const HOME: OwnerHomeView = {
  ...head(),
  scope: 'date', // v0.9.4 Q07-5
  open: true,
  money: MONEY,
  leak_total_minor: 2_300_000,
  baseline: BASELINE,
  sales_usual: { at: { kind: 'clock', label_minute: 14 * 60 + 30 }, usual_minor: 18_887_700 },
  leak_usual_minor: 1_470_000,
  so_far: { hours: TODAY_HOURS, usual_hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 280_000, 600_000, 900_000, 2_500_000, 6_930_000, 5_800_000, 3_100_000, 2_200_000], now_hour: 14 },
  rules: { rows: RULES, total: 5, more: 0 },
  not_live: null,
  open_now: { due_minor: 2_208_600, bills: 6, too_long: 1, fiscal: { pending: 7, acked: 131, rejected: 0 } },
  open_bills: [
    { kind: 'bill', ref: 'bill:BL9', label: 'Table 9', opened_at: at(13, 17), due_minor: 432_000, minutes: 74, too_long: true },
    { kind: 'bill', ref: 'bill:BL4', label: 'Table 4', opened_at: at(14, 2), due_minor: 310_000, minutes: 29, too_long: false },
  ],
  yesterday: null,
};

export const HOME_READ: OwnerHomeRead = { building: false, home: HOME };

const kind = (k: OwnerLeakKindView['kind'], over: Partial<OwnerLeakKindView> = {}): OwnerLeakKindView => ({
  kind: k,
  value_minor: 0,
  count: 0,
  by_requester: {},
  by_approver: {},
  by_reason: {},
  unattributed_minor: 0,
  usual_minor: null,
  evidence: [],
  ...over,
});

export const LEAKS: OwnerLeaksView = {
  ...head(),
  total_minor: 2_300_000,
  total_usual_minor: 1_470_000,
  baselines: [{ ...BASELINE, business_date: '2026-12-11' }],
  kinds: [
    kind('discount', {
      value_minor: 984_000,
      count: 14,
      by_requester: { S5: 500_000, S4: 404_000 },
      by_approver: { S3: 904_000 },
      by_reason: { regular: 600_000, staff: 304_000 },
      unattributed_minor: 80_000,
      usual_minor: 615_000,
      evidence: [
        { at: at(14, 5), ref: 'bill:BL21', label: 'Table 4', value_minor: 60_000, requester_id: 'S5', approver_id: 'S3', reason_code: 'regular' },
        { at: at(12, 40), ref: 'bill:BL12', label: '#41', value_minor: 40_000, requester_id: 'S4', approver_id: null, reason_code: 'staff' },
      ],
    }),
    kind('comp', { value_minor: 165_000, count: 3, by_reason: { staff_meal: 165_000 }, usual_minor: 120_000 }),
    kind('reopen', { value_minor: 228_000, count: 2, usual_minor: 100_000 }),
    kind('return', { value_minor: 115_000, count: 1 }),
    kind('void', {
      value_minor: 372_000,
      count: 5,
      after_print_count: 1,
      after_print_minor: 138_000,
      by_requester: { S5: 140_000, S4: 168_000, S2: 64_000 },
      by_approver: { S3: 342_000 },
      unattributed_minor: 30_000,
      usual_minor: 290_000,
      evidence: [
        { at: at(14, 10), ref: 'line:L9', label: '#57 · Masala fries × 1', value_minor: 48_000, requester_id: 'S5', approver_id: 'S3', reason_code: 'changed_mind' },
        { at: at(13, 12), ref: 'line:L7', label: 'Table 4 · Chicken burger × 2', value_minor: 138_000, requester_id: 'S4', approver_id: 'S3', reason_code: 'wrong_item', after_print: true },
        { at: at(10, 5), ref: 'line:L2', label: 'Table 2 · Mint lemonade × 1', value_minor: 30_000, requester_id: 'S4', approver_id: null, reason_code: 'changed_mind' },
      ],
    }),
    kind('unpaid_handover'),
    kind('cash_short', {
      value_minor: 240_000,
      count: 1,
      evidence: [{ at: at(13, 5), ref: 'shift:SH1', label: 'Bilal A. shift', value_minor: 240_000, requester_id: 'S1', approver_id: null, reason_code: 'unknown' }],
    }),
    kind('not_received'),
    kind('waste', { value_minor: 196_000, count: 4, by_reason: { spoiled: 196_000 } }),
  ],
  cash: {
    shifts: [
      { shift_id: 'SH1', staff_id: 'S1', opened_at: at(9, 0), closed_at: at(13, 5), expected_minor: 6_482_000, counted_minor: 6_242_000, variance_minor: -240_000, state: 'pending sign-off', reason_code: 'unknown', not_received_minor: 0 },
      { shift_id: 'SH2', staff_id: 'S2', opened_at: at(9, 0), closed_at: at(12, 0), expected_minor: 1_830_000, counted_minor: 1_830_000, variance_minor: 0, state: 'approved', reason_code: null, not_received_minor: 0 },
      { shift_id: 'SH3', staff_id: 'S4', opened_at: at(13, 5), closed_at: null, expected_minor: null, counted_minor: null, variance_minor: null, state: null, reason_code: null, not_received_minor: 0 },
    ],
  },
  to_verify: { count: 2, value_minor: 315_000, oldest_at: at(13, 51) },
  waste: { by_reason: { spoiled: 196_000 }, by_item: { K1: 112_000, K2: 48_000 } },
};

export const SALES: OwnerSalesView = {
  ...head(),
  money: MONEY,
  by_hour: {
    hours: TODAY_HOURS,
    h_over: { sales_minor: 0, bills: 0 },
    usual_hours: HOME.so_far!.usual_hours,
    baseline: BASELINE,
  },
  by_date: [{ business_date: '2026-12-11', sales_minor: 20_764_000, bills: 138, usual_minor: 60_280_000, baseline: { ...BASELINE, business_date: '2026-12-11' } }],
  items: [
    { item_id: 'I1', line_kind: 'item', category_id: 'C1', units: 86, sales_minor: 4_730_000, cost_minor: 1_990_000, uncosted_units: 0, status: 'costed' },
    { item_id: 'I2', line_kind: 'item', category_id: 'C2', units: 41, sales_minor: 2_665_000, cost_minor: 1_120_000, uncosted_units: 0, status: 'costed' },
    { item_id: 'I3', line_kind: 'item', category_id: 'C3', units: 22, sales_minor: 660_000, cost_minor: 0, uncosted_units: 22, status: 'partial' },
    { deal_id: 'D1', line_kind: 'deal', category_id: null, units: 9, sales_minor: 540_000, cost_minor: 210_000, uncosted_units: 0, status: 'costed' },
  ],
  items_coverage: null, // Q07-1: lane D's screens set their own
  items_open_units: null, // Q07-9
  qr: null, // 02q X-10a
  categories: [
    { category_id: 'C1', units: 86, sales_minor: 4_730_000, cost_minor: 1_990_000, uncosted_units: 0, status: 'costed' },
    { category_id: 'C2', units: 41, sales_minor: 2_665_000, cost_minor: 1_120_000, uncosted_units: 0, status: 'costed' },
    { category_id: 'C3', units: 22, sales_minor: 660_000, cost_minor: 0, uncosted_units: 22, status: 'partial' },
  ],
};

export const DAYS: OwnerDayRow[] = [
  { business_day_id: 'BD-11', business_date: '2026-12-11', z_no: null, closed: false, sales_minor: 20_764_000, bills: 138, earlier_hub: false, building: false },
  { business_day_id: 'BD-10', business_date: '2026-12-10', z_no: 341, closed: true, sales_minor: 48_692_000, bills: 312, earlier_hub: false, building: false },
  { business_day_id: 'BD-5b', business_date: '2026-12-05', z_no: 337, closed: true, sales_minor: 42_130_000, bills: 286, earlier_hub: false, building: false },
  { business_day_id: 'BD-5a', business_date: '2026-12-05', z_no: 336, closed: true, sales_minor: 16_290_000, bills: 110, earlier_hub: false, building: false },
  { business_day_id: 'BD-1', business_date: '2026-12-01', z_no: null, closed: false, sales_minor: 28_940_000, bills: 196, earlier_hub: true, building: false },
  { business_day_id: 'BD-N2', business_date: '2026-11-02', z_no: null, closed: true, sales_minor: null, bills: null, earlier_hub: false, building: true },
];

export const BRANCHES: OwnerBranchesView = {
  business_date: '2026-12-11',
  cards: [
    { branch_id: 'B1', business_date: '2026-12-11', business_day_id: 'BD-11', open: true, sales_minor: 20_764_000, sales_usual: { at: { kind: 'clock', label_minute: 870 }, usual_minor: 18_887_700 }, baseline: BASELINE, leak_total_minor: 2_300_000, rules_n: 5, not_live: null, earlier_hub: false, not_closed_earlier_hub: false, synced: true, last_push_at: null, backup_alert: false, utc_offset_ms: 18_000_000, as_of: NOW, not_live_since: null },
    { branch_id: 'B2', business_date: '2026-12-11', business_day_id: 'BD-C', open: true, sales_minor: 118_430_000, sales_usual: { at: { kind: 'clock', label_minute: 840 }, usual_minor: 113_870_000 }, baseline: BASELINE, leak_total_minor: 4_120_000, rules_n: 4, not_live: 'hub_offline', earlier_hub: false, not_closed_earlier_hub: false, synced: true, last_push_at: null, backup_alert: false, utc_offset_ms: 18_000_000, as_of: NOW - 9 * 60_000, not_live_since: NOW - 9 * 60_000 },
    { branch_id: 'B3', business_date: '2026-12-11', business_day_id: 'BD-R', open: true, sales_minor: 6_190_000, sales_usual: { at: { kind: 'clock', label_minute: 870 }, usual_minor: null }, baseline: { weekday: 5, dates: ['2026-12-04'], n: 1 }, leak_total_minor: 210_000, rules_n: 0, not_live: null, earlier_hub: false, not_closed_earlier_hub: false, synced: true, last_push_at: null, backup_alert: false, utc_offset_ms: 18_000_000, as_of: NOW, not_live_since: null },
  ],
  total: { sales_minor: 145_384_000, sales_usual_minor: null, leak_total_minor: 6_630_000, rules_n: 9 },
};

/** An OwnerApi answering from fixtures; each read can be replaced, and every call is recorded. */
/** The Home read of a listed session: today's figures, under that session's own date, number and state. */
function homeReadOf(id: string | null): OwnerHomeRead {
  const row = DAYS.find((d) => d.business_day_id === id);
  if (row === undefined || row.business_day_id === HOME.sessions[0]!.business_day_id) return HOME_READ;
  const session = { ...HOME.sessions[0]!, business_day_id: row.business_day_id, business_date: row.business_date, closed: row.closed, z_no: row.z_no };
  return { building: false, home: { ...HOME, open: !row.closed, sessions: [session], dates: [row.business_date] } };
}

export function fixtureApi(over: Partial<OwnerApi> = {}, where: 'hub' | 'cloud' = 'cloud') {
  const calls: string[] = [];
  const answer = <T,>(data: T): Promise<OwnerResult<T>> => Promise.resolve({ ok: true, data });
  const api: OwnerApi = {
    where,
    days: () => (calls.push('days'), answer(DAYS)),
    home: (id) => (calls.push(`home:${id ?? ''}`), answer(homeReadOf(id))),
    sales: (from, to) => (calls.push(`sales:${from}..${to}`), answer({ building: false as const, view: SALES })),
    leaks: (from, to) => (calls.push(`leaks:${from}..${to}`), answer({ building: false as const, view: LEAKS })),
    ...over,
  };
  return { api, calls };
}
