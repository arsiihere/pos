import type { ReportDocInput } from '@pos/domain';
import { describe, expect, it, vi } from 'vitest';
import type { HubResult } from '../../../api/hub-admin';
import type { AuditEntryView, AuditPage, AuditQuery } from '../../audit/api';
import type { BillingTransport } from '../../billing/api';
import type { CardSettlementRow, MoneyFlagRow, OpenBillRow, ShiftView, ToVerifyRow, XReportView, ZReportView } from '../../billing/contracts';
import { liveManager, liveShift, trailRow, type TrailSource } from './manager-live';

// 05 v1.0.43 DU-20 – DU-24 (PHASE 2): My shift and Manager tools over desk-build's billing api (05 v1.0.41) on a
// scripted transport — each former FIXTURE default now reads (or sends) the hub's own row: DB-10 notes, DB-4 To verify,
// DB-5 / DB-28 card settlement, DB-15 money flags, DB-20 / DB-9 shift fields; G-5 from real reads only, G-4 from the
// 04 audit log, G-13 honestly unsaved.

const ok = <T>(data: T): HubResult<T> => ({ ok: true, data });
const NOTES = { n5000: 4, n1000: 23, n500: 11, n100: 47, n50: 18, n20: 12, n10: 9, coins_minor: 7_000 };

/** a scripted transport: reads answer by path (exact, else by the path before `?`), commands by type */
function transport(reads: Record<string, unknown>, commands: Record<string, HubResult<unknown>> = {}) {
  const answer = (path: string): HubResult<never> => {
    // ⚠️ 05 v1.0.81 QA21-6: the business day defaults to one opened at the hub midnight of 28 Nov (PKT), still open
    const v = Object.hasOwn(reads, path) ? reads[path] : path === '/queries/business-day' && !Object.hasOwn(reads, path) ? { day: { business_date: '2026-11-28', opened_at: Date.UTC(2026, 10, 28) - 5 * 3_600_000, closed_at: null, prev_closed_at: null, z_no: null } } : reads[path.split('?')[0]!];
    if (v === undefined) return { ok: false, error: { kind: 'api', status: 404, code: 'NOT_SCRIPTED', details: { path } } };
    return (typeof v === 'object' && v !== null && 'ok' in v ? v : ok(v)) as HubResult<never>;
  };
  const query = vi.fn(async (path: string) => answer(path));
  const page = vi.fn(async (path: string) => answer(path));
  const command = vi.fn<(type: string, payload: unknown, opts?: { commandId?: string }) => Promise<HubResult<never>>>(async (type) => (commands[type] ?? ok({})) as HubResult<never>);
  return { t: { query, page, command } as unknown as BillingTransport, query, page, command };
}

const SHIFT: ShiftView = {
  shift_id: 'SH1',
  staff_name: 'Sana',
  state: 'open',
  is_drawer: true,
  opened_at: 1_000,
  float_minor: 500_000,
  takings: [
    { mode_id: 'cash', mode_name: 'Cash', payment_class: 'cash', in_minor: null, out_minor: null, change_minor: null, payments_count: 96, by: [] },
    { mode_id: 'card', mode_name: 'Card', payment_class: 'digital', in_minor: 4_820_000, out_minor: 0, change_minor: 0, payments_count: 36, by: [] },
  ],
  petty: [],
  open_advances_minor: 0,
  handovers: [],
  counted_minor: null,
  expected_minor: null,
  variance_minor: null,
  unverified: { count: 3, amount_minor: 842_000 },
  cash_to_safe: { count: 1, amount_minor: 5_000_000, entries: [] },
  drawer_held_by: { staff_name: 'Ali' },
  limits: { petty_cash_limit_minor: 300_000, advance_daily_cap_minor: 200_000, drawer_drop_limit_minor: 8_000_000 },
  drop_prompt: true,
};

function report(over: Partial<ReportDocInput> = {}): ReportDocInput {
  return {
    kind: 'x',
    z_no: null,
    business_date: '2026-11-28',
    issued_at: 5_000_000,
    currency_code: 'PKR',
    sales: { invoice_count: 2, gross_minor: 0, discounts: { count: 1, value_minor: 100, by_reason: [], entries: [] }, service_charge_minor: 0, net_minor: 0, taxes: [], rounding_minor: 0, total_minor: 0 },
    credits: { count: 0, value_minor: 0, by_reason: [] },
    net_after_credits_minor: 10_000,
    payments_by_mode: [
      { mode_name: 'Cash', in_minor: 8_000, out_minor: 0, change_minor: 1_000 }, // ⚠️ 05 v1.0.47 F8: `in` is net of change (was 9_000, read as 9_000 − 1_000)
      { mode_name: 'Card', in_minor: 2_000, out_minor: 0, change_minor: 0 },
    ],
    comps: { value_minor: 0, voided_minor: 0, removals: { count: 0, value_minor: 0 } },
    voids: [],
    reopens: { count: 0, value_minor: 0, entries: [] },
    petty_cash: [],
    open_advances: [],
    shifts: [{ staff_id: 'S-ALI', float_minor: 0, expected_minor: 1, counted_minor: 1, variance_minor: -55_000, skipped: false, signoff_state: 'pending' }],
    variance_signoffs: [],
    pending_signoffs: [{ shift_date: '2026-11-28', staff_id: 'S-ALI', amount_minor: -55_000 }],
    takings_by_taker: [],
    full_refunds: { count: 0, value_minor: 0 },
    fiscal: { pending: 3, acked: 10, rejected: 0, not_required: 0 },
    bills: { count: 2, average_minor: 5_000 },
    open_bills: [],
    carried_over: [],
    brought_forward: [],
    carried_forward: [],
    ...over,
  };
}
const X = (over: Partial<ReportDocInput> = {}): XReportView => ({ report: report(over), staff_names: { 'S-ALI': 'Ali' } });

const openRow = (over: Partial<OpenBillRow>): OpenBillRow => ({
  bill_id: null,
  seating_id: null,
  order_id: null,
  identifier: 'T3',
  order_type: 'dine_in',
  state: 'open',
  total_default_minor: 0,
  paid_minor: 0,
  due_minor: 0,
  open_total_minor: 0,
  open_paid_minor: 0,
  check_printed_at: null,
  opened_at: 0,
  open_minutes: 0,
  flagged: false,
  partly_paid: false,
  has_open_request: false,
  phone_last4: null,
  asked_at: null,
  block_reasons: [],
  ...over,
});
// ⚠️ 05 v1.0.50 S1: one row per card METHOD
const CARD: CardSettlementRow[] = [{ mode_id: 'card', name: 'Card', pos_total_minor: 4_820_000, typed_total_minor: null, difference_minor: null, flagged: false }];
const VER: ToVerifyRow = {
  payment_id: 'P-1',
  bill_id: 'B-1',
  identifier: 'T7',
  mode_id: 'qr_easypaisa',
  mode_name: 'Easypaisa',
  wallet: 'easypaisa',
  amount_minor: 599_600,
  reference: 'TID 7041',
  taken_by_name: 'Sana',
  recorded_at: 1,
  state: 'unverified',
  by_name: null,
  at: null,
};
const modes = () => [
  { name: 'Cash', kind: 'cash' },
  { name: 'Card', kind: 'card' },
];

describe('[05 v1.0.43 DU-20; 05 v1.0.41 DB-4, DB-9, DB-10, DB-20] My shift on the hub', () => {
  it('the shift view as desk-build gives it (drawer_held_by, limits, drop_prompt, unverified, cash_to_safe); U-4 bills = Σ payments', async () => {
    const { t, query } = transport({ '/queries/shift': SHIFT });
    const r = await liveShift({ transport: t }).shift();
    expect(query.mock.calls).toEqual([['/queries/shift']]);
    expect(r).toEqual({ ok: true, data: { ...SHIFT, bills_count: 132, not_received_minor: 0 } }); // ⚠️ 05 v1.0.50 S5: absent on an older hub = 0
  });

  it('an older shift view without `unverified` reads none; 404 SHIFT_NOT_FOUND passes through', async () => {
    const { unverified: _u, ...older } = SHIFT;
    void _u;
    const a = await liveShift({ transport: transport({ '/queries/shift': older }).t }).shift();
    expect(a.ok && a.data.unverified).toEqual({ count: 0, amount_minor: 0 });
    const none = await liveShift({ transport: transport({ '/queries/shift': { ok: false, error: { kind: 'api', status: 404, code: 'SHIFT_NOT_FOUND', details: {} } } }).t }).shift();
    expect(none).toEqual({ ok: false, error: { kind: 'api', status: 404, code: 'SHIFT_NOT_FOUND', details: {} } });
  });

  it('[DB-10] CountShift and HandoverCount send the notes (the hub computes the amount); CloseShift skips the count', async () => {
    const { t, command } = transport({});
    const s = liveShift({ transport: t });
    await s.countShift({ shift_id: 'SH1', counted_minor: 5_450_000, notes: NOTES });
    await s.handoverCount({ shift_id: 'SH1', counted_minor: 5_450_000, notes: NOTES, to_staff_id: 'S-ALI' });
    await s.skipCount({ shift_id: 'SH1', note: 'left early' });
    expect(command.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ['CountShift', { shift_id: 'SH1', notes: NOTES }],
      ['HandoverCount', { shift_id: 'SH1', notes: NOTES, to_staff_id: 'S-ALI' }],
      ['CloseShift', { shift_id: 'SH1', skip_count: true, note: 'left early' }],
    ]);
  });

  it('05 v1.0.46 DB-44 (G-13 closed): the difference reason and note go to ExplainDifference; saved once the hub took it', async () => {
    const { t, command } = transport({}, { ExplainDifference: { ok: true, data: { shift_id: 'SH1', alert_id: 'A1', reason_code: 'change', has_note: true } } });
    expect(await liveShift({ transport: t }).explainDifference({ shift_id: 'SH1', reason: 'change', note: 'gave 1000 for 500' })).toEqual({ ok: true, data: { saved: true } });
    expect(command.mock.calls.map((c) => [c[0], c[1]])).toEqual([['ExplainDifference', { shift_id: 'SH1', reason_code: 'change', note: 'gave 1000 for 500' }]]);
  });

  it('the roster comes from the shell; none given = nobody', async () => {
    const { t } = transport({});
    expect(await liveShift({ transport: t }).roster()).toEqual({ ok: true, data: [] });
    const roster = async () => ok([{ staff_id: 'S-ALI', display_name: 'Ali' }]);
    expect(await liveShift({ transport: t, roster }).roster()).toEqual({ ok: true, data: [{ staff_id: 'S-ALI', display_name: 'Ali' }] });
  });
});

describe('[05 v1.0.43 DU-23; 05 v1.0.41 DB-4, DB-15] To verify and money flags on the hub', () => {
  it('[DB-4] toVerify reads a page of to-verify by state; the rows as given', async () => {
    const { t, page } = transport({ '/queries/to-verify': { data: { payments: [VER] }, next_cursor: null } });
    const m = liveManager({ transport: t, modes });
    expect(await m.toVerify('unverified')).toEqual({ ok: true, data: [VER] });
    expect(await m.toVerify('all')).toEqual({ ok: true, data: [VER] });
    expect(page.mock.calls).toEqual([['/queries/to-verify?limit=50&state=unverified'], ['/queries/to-verify?limit=50&state=all']]);
  });

  it('[DB-4; 05 v1.0.47 QA-6 / QA-25, F27] VerifyPayment as given (Not received = not_received + reason_code + note); `changed` back; a refusal passes through', async () => {
    const { t, command } = transport({}, { VerifyPayment: ok({ payment_id: 'P-1', outcome: 'not_received', changed: true }) });
    const m = liveManager({ transport: t, modes });
    expect(await m.verifyPayment({ payment_id: 'P-1', outcome: 'not_received', reason_code: 'not_in_account', note: 'no SMS' })).toEqual({ ok: true, data: { changed: true } });
    expect(command.mock.calls.map((c) => [c[0], c[1]])).toEqual([['VerifyPayment', { payment_id: 'P-1', outcome: 'not_received', reason_code: 'not_in_account', note: 'no SMS' }]]);
    const refused = { ok: false as const, error: { kind: 'api' as const, status: 409, code: 'PAYMENT_NOT_VERIFIABLE', details: { reason: 'own_payment' } } };
    const n = liveManager({ transport: transport({}, { VerifyPayment: refused }).t, modes });
    expect(await n.verifyPayment({ payment_id: 'P-1', outcome: 'verified' })).toEqual(refused);
  });

  it('[DB-15] money flags as given (nullable staff fields kept)', async () => {
    const flags: MoneyFlagRow[] = [{ flag: 'large_tender', at: 1, bill_id: null, identifier: null, staff_id: null, staff_name: null, amount_minor: null, detail: 'tender_multiple' }];
    const { t, query } = transport({ '/queries/money-flags': flags });
    expect(await liveManager({ transport: t, modes }).moneyFlags()).toEqual({ ok: true, data: flags });
    expect(query.mock.calls).toEqual([['/queries/money-flags']]);
  });
});

describe('[05 v1.0.43 DU-24; 05 v1.0.41 DB-5, DB-28; GAPS G-5] the day-close check from real reads only', () => {
  const reads = (over: Record<string, unknown> = {}) => ({
    '/queries/x-report': X({ unverified: { count: 4, amount_minor: 900_000, entries: [] } }),
    '/queries/card-settlement': CARD,
    '/queries/open-bills': {
      bills: [openRow({ order_id: 'O-66', identifier: '#66', order_type: 'takeaway', due_minor: 70_000, open_minutes: 6 }), openRow({ seating_id: 'SE-3', identifier: 'T3', due_minor: 510_400, open_minutes: 34 })],
      as_of_seq: 1,
    },
    ...over,
  });

  it('X pending sign-offs, PRA waiting and DB-4 unverified; DB-5 machines; §6.2 bills unconfirmed; no shift or void row made up; 3 reads', async () => {
    const { t, query, page } = transport(reads());
    const r = await liveManager({ transport: t, modes }).dayCheck();
    expect(r).toEqual({
      ok: true,
      data: {
        voids: { count: 0, rows: [] },
        shifts: [],
        diffs: [{ shift_id: 'pending-0', staff_name: 'Ali', amount_minor: -55_000, reason: null }],
        unbilled: [
          { order_ids: ['O-66'], identifier: '#66', due_minor: 70_000, open_minutes: 6, confirmed: false },
          { order_ids: [], identifier: 'T3', due_minor: 510_400, open_minutes: 34, confirmed: false },
        ],
        card: CARD,
        verify: { count: 4, amount_minor: 900_000 },
        fiscal_pending: 3,
        fiscal_not_needed: false, // ⚠️ 05 v1.0.47 QA-13 (F42)
      },
    });
    expect(query.mock.calls.map((c) => c[0]).sort()).toEqual(['/queries/card-settlement', '/queries/open-bills', '/queries/x-report']);
    expect(page).not.toHaveBeenCalled();
  });

  // ⚠️ 05 v1.0.76 QA17-13 (MINOR, lead ruling): the checklist lists EVERY unverified wallet — today's (Token 9 JazzCash
  // Rs 860) too, never only the earlier days'
  it('[05 v1.0.76 QA17-13] today\'s wallet payments to verify are listed (verify_today), the earlier day\'s as verify_from', async () => {
    const entries = [
      { payment_id: 'P1', mode_name: 'JazzCash', amount_minor: 86_000, taken_by_staff_id: 'S-ALI', state: 'unverified' as const },
      { payment_id: 'P0', mode_name: 'Easypaisa', amount_minor: 50_000, taken_by_staff_id: 'S-ALI', state: 'unverified' as const, from_business_date: '2026-12-08', from_z_no: 1 },
    ];
    const { t } = transport(reads({ '/queries/x-report': X({ unverified: { count: 2, amount_minor: 136_000, entries } }) }));
    const r = await liveManager({ transport: t, modes }).dayCheck();
    expect(r.ok && r.data.verify_today).toEqual([{ mode_name: 'JazzCash', name: 'Ali', amount_minor: 86_000 }]);
    expect(r.ok && r.data.verify_from).toEqual([{ business_date: '2026-12-08', z_no: 1, mode_name: 'Easypaisa', name: 'Ali', amount_minor: 50_000 }]);
  });

  it('[05 v1.0.47 QA-3, F39] the X’s open shifts (not counted, not skipped) block with their names — Ali and Sana open, no extra read', async () => {
    const shifts = [
      { staff_id: 'S-ALI', float_minor: 500_000, expected_minor: null, counted_minor: null, variance_minor: null, skipped: false, signoff_state: null },
      { staff_id: 'S-SANA', float_minor: 500_000, expected_minor: null, counted_minor: null, variance_minor: null, skipped: false, signoff_state: null },
      { staff_id: 'S-ZAIN', float_minor: 500_000, expected_minor: 1, counted_minor: 1, variance_minor: 0, skipped: false, signoff_state: null },
      { staff_id: 'S-NADIA', float_minor: 500_000, expected_minor: 1, counted_minor: null, variance_minor: null, skipped: true, signoff_state: null },
    ];
    const x = X({ shifts, pending_signoffs: [], unverified: { count: 0, amount_minor: 0, entries: [] } });
    const named = { ...x, staff_names: { ...x.staff_names, 'S-SANA': 'Sana', 'S-ZAIN': 'Zain', 'S-NADIA': 'Nadia' } };
    const { t, query } = transport(reads({ '/queries/x-report': named }));
    const r = await liveManager({ transport: t, modes }).dayCheck();
    expect(r.ok && r.data.shifts).toEqual([
      { shift_id: null, staff_name: 'Ali', opened_at: null, is_drawer: false },
      { shift_id: null, staff_name: 'Sana', opened_at: null, is_drawer: false },
    ]);
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('[05 v1.0.47 QA-3, F39] the X’s open_shifts (the hub’s list) block with names, ids and drawers', async () => {
    const x = X({ unverified: { count: 0, amount_minor: 0, entries: [] } });
    const withOpen: XReportView = {
      ...x,
      open_shifts: [
        { shift_id: 'SH-ALI', staff_name: 'Ali', opened_at: 100, is_drawer: true, drawer_device_id: 'D-C2', drawer_name: 'Counter 2' },
        { shift_id: 'SH-SANA', staff_name: null, opened_at: 200, is_drawer: false, drawer_device_id: null, drawer_name: null },
      ],
    };
    const r = await liveManager({ transport: transport(reads({ '/queries/x-report': withOpen })).t, modes }).dayCheck();
    expect(r.ok && r.data.shifts).toEqual([
      { shift_id: 'SH-ALI', staff_name: 'Ali', opened_at: 100, is_drawer: true, drawer_name: 'Counter 2' },
      { shift_id: 'SH-SANA', staff_name: '—', opened_at: 200, is_drawer: false, drawer_name: null },
    ]);
  });

  it('[05 v1.0.62 QA9-11, R9-11] Day 2: the wallet money carried from Day 1 (the X brought_forward) is in the wallet row, each named', async () => {
    const x = X({ brought_forward: [{ mode_name: 'Easypaisa', staff_id: 'S-ALI', amount_minor: 108_000 }, { mode_name: 'JazzCash', staff_id: 'S-ALI', amount_minor: 50_000 }] } as Partial<ReportDocInput>);
    const r = await liveManager({ transport: transport(reads({ '/queries/x-report': x })).t, modes }).dayCheck();
    expect(r.ok && r.data.carried).toEqual([
      { mode_name: 'Easypaisa', name: 'Ali', amount_minor: 108_000 },
      { mode_name: 'JazzCash', name: 'Ali', amount_minor: 50_000 },
    ]);
    const { checkRows } = await import('../manager/day-check');
    expect(r.ok && checkRows(r.data).find((row) => row.id === 'verify')).toMatchObject({ state: 'warn', n: 2 });
  });



  // ⚠️ 05 v1.0.54 QA5-9 (R5-9): "Void requests ✓ None waiting" while the T12 void waited — the X's `waiting` list
  it('[05 v1.0.54 QA5-9 R5-9] the X\'s waiting T12 void is a red row before Close is tried; "N to fix" counts every red row', async () => {
    const x = X({ unverified: { count: 0, amount_minor: 0, entries: [] } });
    const withWaiting: XReportView = {
      ...x,
      waiting: [
        { alert_id: 'AL-V1', kind: 'void_approval', identifier: 'T12', item: 'Chicken Karahi', requester_name: 'Sana', table_code: 'T12' },
        { alert_id: 'AL-D1', kind: 'discount', identifier: 'Family 2', item: null, requester_name: 'Ali', table_code: null },
      ],
    };
    const r = await liveManager({ transport: transport(reads({ '/queries/x-report': withWaiting })).t, modes }).dayCheck();
    // ⚠️ 05 v1.0.57 P6 (R6-8): EVERY waiting request is listed — the void by its item, Family 2's discount by its kind
    expect(r.ok && r.data.voids).toEqual({
      count: 2,
      rows: [
        { identifier: 'T12', item: 'Chicken Karahi', requester_name: 'Sana' },
        { identifier: 'Family 2', item: 'Discount', requester_name: 'Ali' },
      ],
    });
    const { checkRows, toFix } = await import('../manager/day-check');
    const rows = checkRows(r.ok ? r.data : (undefined as never));
    expect(rows.find((x) => x.id === 'voids')!.state).toBe('bad');
    expect(toFix(r.ok ? r.data : (undefined as never))).toBe(rows.filter((x) => x.state === 'bad').length);
  });

  it('[05 v1.0.47 QA-13, F42] every invoice not_required (none sent / waiting / refused): fiscal_not_needed', async () => {
    const fiscal = { pending: 0, acked: 0, rejected: 0, not_required: 12 };
    const { t } = transport(reads({ '/queries/x-report': X({ fiscal, unverified: { count: 0, amount_minor: 0, entries: [] } }) }));
    const m = liveManager({ transport: t, modes });
    const r = await m.dayCheck();
    expect(r.ok && [r.data.fiscal_pending, r.data.fiscal_not_needed]).toEqual([0, true]);
    const today = await liveManager({ transport: transport({ '/queries/x-report': X({ fiscal }), '/queries/open-bills': { bills: [], as_of_seq: 1 } }).t, modes }).today();
    expect(today.ok && today.data.fiscal).toEqual(fiscal);
  });

  // ⚠️ 12 v1.6 (QA 2026-12-21, R3-19 (3)): Today so far shows the X's Riders, as the Reports screen and the paper (05 DZ-4)
  it('[R3-19 (3)] Today so far carries each rider by name, his non-zero money lines in the paper\'s order, trips', async () => {
    const delivery = {
      riders: [{ rider_staff_id: 'S-ALI', floats_out_minor: 50_000, floats_returned_minor: 50_000, cod_collected_minor: 125_000, short_loss_minor: 0, short_owed_minor: 12_000, owed_repaid_minor: 0, owed_written_off_minor: 12_000, extra_minor: 0, trips: 2, delivered: 3, came_back: 1, avg_delivered_minutes: 31 }],
      open: { paid_out: { count: 0, amount_minor: 0 }, refunds_owed: { count: 0, amount_minor: 0 }, money_held: { count: 0, amount_minor: 0 }, floats: [], receivables: [] },
    } as unknown as NonNullable<ReportDocInput['delivery']>;
    const today = await liveManager({ transport: transport({ '/queries/x-report': X({ delivery }), '/queries/open-bills': { bills: [], as_of_seq: 1 } }).t, modes }).today();
    expect(today.ok && today.data.riders).toEqual([
      {
        name: 'Ali',
        lines: [
          { key: 'billing.report.rider.floats_out', minor: 50_000 },
          { key: 'billing.report.rider.floats_back', minor: 50_000 },
          { key: 'billing.report.rider.cod', minor: 125_000 },
          { key: 'billing.report.rider.short_owed', minor: 12_000 },
          { key: 'billing.report.rider.written_off', minor: 12_000 },
        ],
        trips: 2,
        delivered: 3,
        came_back: 1,
      },
    ]);
    const none = await liveManager({ transport: transport({ '/queries/x-report': X({}), '/queries/open-bills': { bills: [], as_of_seq: 1 } }).t, modes }).today();
    expect(none.ok && none.data.riders).toBeUndefined();
  });

  // ⚠️ 12 v1.6 (QA, owner D-16 2026-12-21; D-4 / 05 DZ-7): Today so far names the day's delivery charges on their own line
  // ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the X's returns, the approvers by name
  it('[05 v1.0.103 D-19] Today so far carries the X\'s returns with the approvers named; none → absent', async () => {
    const returns = { count: 2, value_minor: 130_000, approvers: [{ approver_staff_id: 'S-ALI', count: 1, value_minor: 65_000 }, { approver_staff_id: 'S-GONE', count: 1, value_minor: 65_000 }] };
    const today = await liveManager({ transport: transport({ '/queries/x-report': X({ returns }), '/queries/open-bills': { bills: [], as_of_seq: 1 } }).t, modes }).today();
    expect(today.ok && today.data.returns).toEqual({ count: 2, value_minor: 130_000, approvers: ['Ali', 'S-GONE'] });
    const none = await liveManager({ transport: transport({ '/queries/x-report': X({}), '/queries/open-bills': { bills: [], as_of_seq: 1 } }).t, modes }).today();
    expect(none.ok && none.data.returns).toBeUndefined();
  });

  it('[D-16] Today so far carries the X\'s delivery charges; none → absent', async () => {
    const base = report();
    const today = await liveManager({ transport: transport({ '/queries/x-report': X({ sales: { ...base.sales, delivery_charge_minor: 55_000 } }), '/queries/open-bills': { bills: [], as_of_seq: 1 } }).t, modes }).today();
    expect(today.ok && today.data.delivery_charge_minor).toBe(55_000);
    const none = await liveManager({ transport: transport({ '/queries/x-report': X({}), '/queries/open-bills': { bills: [], as_of_seq: 1 } }).t, modes }).today();
    expect(none.ok && none.data.delivery_charge_minor).toBeUndefined();
  });

  // ⚠️ 12 v1.6 (QA R3-13, owner D-16): next to "Sales after returns" the charges are net — the sale invoices' less the
  // counted credit notes' (a reopen's credit note, a refunded whole bill); net 0 → absent
  it('[R3-13] Today so far delivery charges = the X\'s sales charges − its credits\' charges; net 0 → absent', async () => {
    const base = report();
    const read = (sales: number, credits?: number) =>
      liveManager({ transport: transport({ '/queries/x-report': X({ sales: { ...base.sales, delivery_charge_minor: sales }, credits: { ...base.credits, ...(credits === undefined ? {} : { delivery_charge_minor: credits }) } }), '/queries/open-bills': { bills: [], as_of_seq: 1 } }).t, modes }).today();
    // QA's day: sale charges 1,100 (D4 twice), credits 400 (D4's reopen 250, D5's refund 150) → 700
    const qa = await read(110_000, 40_000);
    expect(qa.ok && qa.data.delivery_charge_minor).toBe(70_000);
    const older = await read(55_000); // an X without the credits field (an older hub): the sales figure
    expect(older.ok && older.data.delivery_charge_minor).toBe(55_000);
    const zero = await read(15_000, 15_000);
    expect(zero.ok && zero.data.delivery_charge_minor).toBeUndefined();
  });

  // ⚠️ 05 v1.0.76 QA17-14 (MINOR, lead ruling): an undone free item nets out in Today so far (the Raita comped Rs 120,
  // then Charge it again: "Free items Rs 120" stayed; DR-0001 printed Comps 120 · Comp removals 1 · 120)
  it('[05 v1.0.76 QA17-14] Today so far: Free items = the comps less the comps undone (120 − 120 = 0; 300 − 120 = 180)', async () => {
    const read = async (value_minor: number) =>
      liveManager({ transport: transport({ '/queries/x-report': X({ comps: { value_minor, voided_minor: 0, removals: { count: 1, value_minor: 12_000 } } }), '/queries/open-bills': { bills: [], as_of_seq: 1 } }).t, modes }).today();
    const a = await read(12_000);
    expect(a.ok && a.data.free.value_minor).toBe(0);
    const b = await read(30_000);
    expect(b.ok && b.data.free.value_minor).toBe(18_000);
  });

  it('[05 v1.0.62 QA9-20 (R9-20)] Today so far: each shift with its times from the X (two shifts of one person apart)', async () => {
    const shifts = [
      { staff_id: 'S-ALI', float_minor: 0, expected_minor: 1, counted_minor: 1, variance_minor: 0, skipped: false, signoff_state: null, opened_at: 1_000, closed_at: 2_000 },
      { staff_id: 'S-ALI', float_minor: 0, expected_minor: null, counted_minor: null, variance_minor: null, skipped: false, signoff_state: null, opened_at: 3_000, closed_at: null },
    ];
    const today = await liveManager({ transport: transport({ '/queries/x-report': X({ shifts }), '/queries/open-bills': { bills: [], as_of_seq: 1 } }).t, modes }).today();
    expect(today.ok && today.data.shifts.map((s) => [s.opened_at, s.closed_at, s.open])).toEqual([[1_000, 2_000, false], [3_000, null, true]]);
  });

  it('[05 v1.0.62 QA9-3 (R9-3)] the Money trail\'s sign-off row: the signed difference as its amount, "Extra Rs 62 · Don’t know · the note" as its reason', () => {
    const row = trailRow({ event_id: 'E9', recorded_at: 1, action: 'shift_variance_signed_off', subject_type: 'shift', subject_id: 'SH1', reason: null, amount_minor: null, detail_json: '{}', actor_staff_id: 'S-SANA', actor_name: 'Sana', approver_staff_id: 'S-IMRAN', approver_name: 'Imran', difference: { variance_minor: 6_200, reason_code: 'unknown', note_text: 'Recounted' } } as never);
    expect(row && [row.kind, row.amount_minor, row.reason]).toEqual(['diff', 6_200, 'Extra Rs 62 · Don’t know · Recounted']);
  });

  it('[12r v0.12 DP-12, QA R-35] the trail names who carries it and whether that answer stands; the cash given back for a door payment and the rider\'s charge are rows too', () => {
    const e = { event_id: 'E1', recorded_at: 2, subject_type: 'order', subject_id: 'O1', reason: null, bill_identifier: 'DELIVERY D80', actor_staff_id: 'S-HAMZA', actor_name: 'Hamza', approver_staff_id: null, approver_name: null, detail_json: '{}' };
    const nr = trailRow({ ...e, action: 'payment_not_received', subject_type: 'bill', amount_minor: 157_500, carried_by: { charge: 'rider', name: 'Owais' }, stands: false } as never);
    expect(nr && [nr.kind, nr.carried, nr.stands]).toEqual(['not_received', 'Not received: Owais', false]);
    const old = trailRow({ ...e, action: 'payment_not_received', subject_type: 'bill', amount_minor: 157_500 } as never);
    expect(old && ['carried' in old, 'stands' in old]).toEqual([false, false]);
    const row = (action: string, more: object) => {
      const r = trailRow({ ...e, action, ...more } as never);
      return r && [r.kind, r.amount_minor, r.reason, r.on, r.item];
    };
    expect(row('door_payment_returned', { amount_minor: 736_000, detail_json: '{"to":"customer"}' })).toEqual(['door_back', 736_000, 'The customer', undefined, undefined]);
    expect(row('door_payment_returned', { amount_minor: 50_000, advance_staff_name: 'Owais', detail_json: '{"to":"rider"}' })).toEqual(['door_back', 50_000, 'Owais', undefined, undefined]);
    expect(row('door_payment_charged_to_rider', { amount_minor: 174_000, advance_staff_name: 'Owais', detail_json: '{"receivable_id":"R1"}' })).toEqual(['rider_charge', 174_000, 'Owais', true, 'R1']);
    expect(row('door_payment_charge_lifted', { amount_minor: 174_000, owed_back_minor: 50_000, advance_staff_name: 'Owais', detail_json: '{"receivable_id":"R1"}' })).toEqual(['rider_charge', 174_000, 'Owais · Rs 500 owed back to him', false, 'R1']);
  });

  it('[05 v1.0.68 QA11-4 (R11-4)] an after-close Not received row reads "After close · <reason> · <note>", marked by its manager only', () => {
    const e = { event_id: 'E10', recorded_at: 2, action: 'payment_not_received', subject_type: 'bill', subject_id: 'B1', reason: 'not_in_account', amount_minor: 41_200, detail_json: '{"payment_id":"P1"}', actor_staff_id: 'S-IMRAN', actor_name: 'Imran', approver_staff_id: null, approver_name: null, note_text: 'No SMS yet' };
    const late = trailRow({ ...e, after_close: true } as never);
    expect(late && [late.kind, late.reason, late.approved]).toEqual(['not_received', 'After close · Not in the account · No SMS yet', null]);
    const open = trailRow({ ...e, after_close: false } as never);
    expect(open?.reason).toBe('Not in the account · No SMS yet');
  });

  it('an X without the DB-4 block: the count from to-verify (unverified)', async () => {
    const { t, page } = transport(reads({ '/queries/x-report': X(), '/queries/to-verify': { data: { payments: [VER, { ...VER, payment_id: 'P-2', amount_minor: 400 }] }, next_cursor: null } }));
    const r = await liveManager({ transport: t, modes }).dayCheck();
    expect(r.ok && r.data.verify).toEqual({ count: 2, amount_minor: 600_000 });
    expect(page.mock.calls).toEqual([['/queries/to-verify?limit=50&state=unverified']]);
  });

  it('card-settlement unreadable: the X block stands in; open bills unreadable: no unbilled rows; the X failing fails the check', async () => {
    const fail = { ok: false, error: { kind: 'network' } };
    const xCard = [{ ...CARD[0]!, typed_total_minor: 4_820_000, difference_minor: 0 }];
    const a = await liveManager({ transport: transport(reads({ '/queries/x-report': X({ card_methods: xCard, unverified: { count: 0, amount_minor: 0, entries: [] } }), '/queries/card-settlement': fail, '/queries/open-bills': fail })).t, modes }).dayCheck();
    expect(a.ok && [a.data.card, a.data.unbilled]).toEqual([xCard, []]);
    const b = await liveManager({ transport: transport(reads({ '/queries/x-report': fail })).t, modes }).dayCheck();
    expect(b).toEqual(fail);
  });

  it('[05 v1.0.50 S1; DB-28] RecordCardSettlement per card method with its note; the 400 { field: note } passes through', async () => {
    const refused = { ok: false as const, error: { kind: 'api' as const, status: 400, code: 'VALIDATION_FAILED', details: { field: 'note' } } };
    const { t, command } = transport({}, { RecordCardSettlement: refused });
    const m = liveManager({ transport: t, modes });
    expect(await m.recordCardSettlement({ mode_id: 'card', typed_total_minor: 4_760_000 })).toEqual(refused);
    await m.recordCardSettlement({ mode_id: 'card', typed_total_minor: 4_760_000, note: 'tip on card' });
    expect(command.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ['RecordCardSettlement', { mode_id: 'card', typed_total_minor: 4_760_000 }],
      ['RecordCardSettlement', { mode_id: 'card', typed_total_minor: 4_760_000, note: 'tip on card' }],
    ]);
  });
});

describe('[05 v1.0.43 DU-23; GAPS G-4] Money trail from the 04 audit log', () => {
  const PKT = 5 * 3_600_000;
  const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT
  const entry = (over: Partial<AuditEntryView>): AuditEntryView => ({
    seq: 1,
    event_id: 'E1',
    recorded_at: NOW - 60_000,
    action: 'discount_applied',
    actor_staff_id: 'S-SANA',
    approver_staff_id: 'S-IMRAN',
    method: 'pin',
    device_id: 'D-KIOSK',
    subject_type: 'bill',
    subject_id: 'B-T7',
    order_id: null,
    table_code: 'T7',
    table_id: 'TB-7',
    reason: 'regular',
    outcome: null,
    amount_minor: 57_100,
    detail_json: '{}',
    actor_name: 'Sana',
    approver_name: 'Imran',
    table_name: 'T7',
    ...over,
  });
  function source(pages: AuditPage[], allowed = true) {
    const log = vi.fn<(q: AuditQuery, cursor: string | null, limit?: number) => Promise<HubResult<AuditPage>>>(async () => ok(pages.shift() ?? { entries: [], next_cursor: null }));
    const trail: TrailSource = { log, allowed: () => allowed, now: () => NOW, utcOffsetMs: () => PKT };
    return { log, trail };
  }

  it('today’s hub day, the money actions only, every page; kinds, bill, amount, reason key, asked / approved; devices "—" (null)', async () => {
    const { log, trail } = source([
      {
        entries: [
          entry({}),
          entry({ event_id: 'E2', recorded_at: NOW - 30_000, action: 'payment_removed', approver_staff_id: 'S-SANA', approver_name: 'Sana', reason: 'wrong_mode', amount_minor: 273_000 }),
          entry({ event_id: 'E3', action: 'petty_cash', subject_type: 'shift', subject_id: 'SH1', table_code: null, table_name: null, reason: null, approver_staff_id: null, approver_name: null, detail_json: '{"kind":"out"}' }),
        ],
        next_cursor: 'C2',
      },
      {
        entries: [
          entry({ event_id: 'E4', recorded_at: NOW - 90_000, action: 'petty_cash', subject_type: 'shift', subject_id: 'SH1', table_code: null, table_name: null, reason: null, amount_minor: 100_000, detail_json: '{"kind":"advance"}' }),
          entry({ event_id: 'E5', recorded_at: NOW - 120_000, action: 'bill_reopened', reason: 'customer_left', approver_staff_id: null, approver_name: null }),
        ],
        next_cursor: null,
      },
    ]);
    const r = await liveManager({ transport: transport({}).t, modes, trail }).moneyTrail();
    const from = Date.UTC(2026, 10, 28) - PKT;
    expect(log.mock.calls.map((c) => [c[0].from, c[0].to, c[0].staff_id, c[1]])).toEqual([
      [from, NOW + 86_400_000, null, null],
      [from, NOW + 86_400_000, null, 'C2'],
    ]);
    expect(log.mock.calls[0]![0].actions).toContain('discount_applied');
    expect(r).toEqual({
      ok: true,
      data: [
        { id: 'E2', at: NOW - 30_000, kind: 'payment', bill_id: 'B-T7', bill: 'T7', amount_minor: 273_000, reason: 'reopen.r.wrong_mode', asked: { name: 'Sana', device: null }, approved: null },
        { id: 'E1', at: NOW - 60_000, kind: 'discount', bill_id: 'B-T7', bill: 'T7', amount_minor: 57_100, reason: 'disc.r.regular', asked: { name: 'Sana', device: null }, approved: { name: 'Imran', device: null } },
        // ⚠️ 05 v1.0.80 QA19-18: "Every money change today" — petty cash out (and in) are rows
        { id: 'E3', at: NOW - 60_000, kind: 'petty_out', bill_id: null, bill: null, amount_minor: 57_100, reason: '', asked: { name: 'Sana', device: null }, approved: null },
        { id: 'E4', at: NOW - 90_000, kind: 'advance', bill_id: null, bill: null, amount_minor: 100_000, reason: '', asked: { name: 'Sana', device: null }, approved: { name: 'Imran', device: null } },
        { id: 'E5', at: NOW - 120_000, kind: 'reopen', bill_id: 'B-T7', bill: 'T7', amount_minor: 57_100, reason: 'customer_left', asked: { name: 'Sana', device: null }, approved: null },
      ],
    });
  });

  it('[05 v1.0.62 QA9-11, R9-11; 05 v1.0.81 QA21-6] "today" is the business day: the trail reads from its opening (Day 2 never lists Day 1)', async () => {
    const { trail, log } = source([{ entries: [], next_cursor: null }]);
    const opened = NOW - 3_600_000;
    await liveManager({ transport: transport({ '/queries/business-day': { day: { business_date: '2026-11-28', opened_at: opened, closed_at: null, prev_closed_at: null, z_no: null } } }).t, modes, trail }).moneyTrail();
    expect(log.mock.calls.map((c) => c[0].from)).toEqual([opened]);
  });

  // ⚠️ 05 v1.0.81 QA21-6 (MAJOR): cross-midnight — Day 1 opened 23:31 (27 Nov), closed 00:14 (28 Nov). Right after the
  // close (no day open, the X refused) the trail is still the whole Day 1, never the calendar day from 00:00; the next
  // morning before Start day too.
  it('[05 v1.0.81 QA21-6] right after a close past midnight: the closed day from its opening (23:31), never the calendar day; no X read', async () => {
    const opened = Date.UTC(2026, 10, 27, 18, 31); // 27 Nov 23:31 PKT
    const closed = Date.UTC(2026, 10, 27, 19, 14); // 28 Nov 00:14 PKT
    for (const now of [closed + 60_000, Date.UTC(2026, 10, 28, 4, 0)]) {
      const { trail, log } = source([{ entries: [], next_cursor: null }]);
      const tr = transport({ '/queries/x-report': { ok: false, error: { kind: 'api', status: 409, code: 'BUSINESS_DAY_NOT_OPEN', details: {} } }, '/queries/business-day': { day: { business_date: '2026-11-27', opened_at: opened, closed_at: closed, prev_closed_at: null, z_no: 1 } } });
      const r = await liveManager({ transport: tr.t, modes, trail: { ...trail, now: () => now } }).moneyTrail();
      expect(r.ok).toBe(true);
      expect(log.mock.calls.map((c) => [c[0].from, c[0].to])).toEqual([[opened, now + 86_400_000]]);
      expect(tr.query.mock.calls.map((c) => c[0])).not.toContain('/queries/x-report');
    }
  });

  it('[05 v1.0.81 QA21-6] no business day ever: an empty trail, no audit read (never a made-up calendar day)', async () => {
    const { trail, log } = source([{ entries: [entry({})], next_cursor: null }]);
    const r = await liveManager({ transport: transport({ '/queries/business-day': { day: null } }).t, modes, trail }).moneyTrail();
    expect(r).toEqual({ ok: true, data: [] });
    expect(log).not.toHaveBeenCalled();
  });

  // ⚠️ 05 v1.0.84 QA22-14: the trail's day (the subtitle names it) — 1 business-day read
  it('[05 v1.0.84 QA22-14] trailDay: the open day, the closed day, and the DR number when two days share a date', async () => {
    const { trail } = source([]);
    const dayOf = async (day: unknown) => liveManager({ transport: transport({ '/queries/business-day': { day } }).t, modes, trail }).trailDay!();
    expect(await dayOf({ business_date: '2026-12-11', opened_at: 1, closed_at: null, prev_closed_at: null, z_no: null })).toEqual({ ok: true, data: { business_date: '2026-12-11', closed: false } });
    expect(await dayOf({ business_date: '2026-12-11', opened_at: 1, closed_at: 2, prev_closed_at: null, z_no: 2, prev_business_date: '2026-12-10', prev_z_no: 1 })).toEqual({ ok: true, data: { business_date: '2026-12-11', closed: true } });
    expect(await dayOf({ business_date: '2026-12-12', opened_at: 1, closed_at: 2, prev_closed_at: null, z_no: 3, prev_business_date: '2026-12-12', prev_z_no: 2 })).toEqual({ ok: true, data: { business_date: '2026-12-12', closed: true, z_no: 3 } });
    expect(await dayOf(null)).toEqual({ ok: true, data: null });
  });

  it('[05 v1.0.50 QD-13, R3-21] an advance row names its recipient (detail advance_staff_id → the audit staff list, one read)', async () => {
    const { trail } = source([{ entries: [entry({ event_id: 'E4', action: 'petty_cash', subject_type: 'shift', subject_id: 'SH1', table_code: null, table_name: null, reason: null, amount_minor: 200_000, detail_json: '{"kind":"advance","advance_staff_id":"S-ARS"}' })], next_cursor: null }]);
    const staff = vi.fn(async () => ok([{ staff_id: 'S-ARS', display_name: 'Arsalan', in_directory: true }]));
    const r = await liveManager({ transport: transport({}).t, modes, trail: { ...trail, staff } }).moneyTrail();
    expect(r.ok && r.data.map((x) => [x.kind, x.to])).toEqual([['advance', 'Arsalan']]);
    expect(staff).toHaveBeenCalledTimes(1);
  });

  // ⚠️ 05 v1.0.80 QA19-18 (MINOR): the Money trail says "Every money change today" but Rs 350 out and Rs 1,000 in were missing
  it('[05 v1.0.80 QA19-18] petty cash out and in are trail rows (their amounts, who); the drop and the advance as before', async () => {
    const rows = [
      entry({ event_id: 'PO', action: 'petty_cash', subject_type: 'shift', subject_id: 'SH1', table_code: null, table_name: null, reason: null, approver_staff_id: null, approver_name: null, amount_minor: 35_000, detail_json: JSON.stringify({ kind: 'out' }) }),
      entry({ event_id: 'PI', action: 'petty_cash', subject_type: 'shift', subject_id: 'SH1', table_code: null, table_name: null, reason: null, approver_staff_id: null, approver_name: null, amount_minor: 100_000, detail_json: JSON.stringify({ kind: 'in' }) }),
      entry({ event_id: 'D1', action: 'petty_cash', amount_minor: 500_000, detail_json: JSON.stringify({ kind: 'drop' }) }),
    ];
    const { trail } = source([{ entries: rows, next_cursor: null }]);
    const r = await liveManager({ transport: transport({}).t, modes, trail }).moneyTrail();
    expect(r.ok && r.data.map((x) => [x.id, x.kind, x.amount_minor, x.bill])).toEqual([['PO', 'petty_out', 35_000, null], ['PI', 'petty_in', 100_000, null], ['D1', 'drop', 500_000, 'T7']]);
  });

  // ⚠️ 05 v1.0.54 QA5-16 (R5-16, R5-36): QA's Money trail had neither cash drop (Rs 16,791, Rs 20,000) nor the T14 return
  it('[05 v1.0.54 QA5-16 R5-16 R5-36] a cash drop is its own trail row ("drop", its amount); a return is a row', async () => {
    const rows = [
      entry({ event_id: 'D1', action: 'petty_cash', amount_minor: 1_679_100, detail_json: JSON.stringify({ kind: 'drop' }) }),
      entry({ event_id: 'R1', action: 'bill_items_returned', reason: 'cold', amount_minor: 54_800 }),
      entry({ event_id: 'O1', action: 'petty_cash', amount_minor: 50_000, detail_json: JSON.stringify({ kind: 'out' }) }),
    ];
    const { trail } = source([{ entries: rows, next_cursor: null }]);
    const r = await liveManager({ transport: transport({}).t, modes, trail }).moneyTrail();
    expect(r.ok && r.data.map((x) => [x.id, x.kind, x.amount_minor])).toEqual(expect.arrayContaining([['D1', 'drop', 1_679_100], ['R1', 'return', 54_800]]));
    // ⚠️ 05 v1.0.80 QA19-18: petty cash out is a trail row too (was "the drawer's own line", left out)
    expect(r.ok && r.data.find((x) => x.id === 'O1')?.kind).toBe('petty_out');
  });

  it('05 v1.0.46 DU-43 (R2-1): the hub’s reason codes are i18n label keys (desk key, else the shared billing / audit label), never the raw code', async () => {
    const { trail } = source([
      {
        entries: [
          entry({ event_id: 'A', reason: 'regular_customer' }),
          entry({ event_id: 'B', action: 'item_voided', reason: 'customer_changed_mind', table_code: 'T2', table_name: null }),
          entry({ event_id: 'C', action: 'bill_reopened', reason: 'customer_returned_item' }),
          entry({ event_id: 'D', action: 'payment_removed', reason: 'wrong_amount' }),
          entry({ event_id: 'E', action: 'service_charge_removed', reason: 'staff_meal' }),
          entry({ event_id: 'F', action: 'bill_items_returned', reason: 'cold' }),
          entry({ event_id: 'G', action: 'discount_applied', reason: 'festival' }),
        ],
        next_cursor: null,
      },
    ]);
    const r = await liveManager({ transport: transport({}).t, modes, trail }).moneyTrail();
    const by = Object.fromEntries((r.ok ? r.data : []).map((x) => [x.id, [x.reason, x.bill]]));
    expect(by).toEqual({
      A: ['disc.r.regular', 'T7'],
      B: ['audit.reason.customer_changed_mind', 'T2'],
      C: ['billing.report.credit_reason.customer_returned_item', 'T7'],
      D: ['billing.pay_remove.reason.wrong_amount', 'T7'],
      E: ['billing.sc.reason.staff_meal', 'T7'],
      F: ['ret.r.cold', 'T7'],
      G: ['festival', 'T7'], // an owner's own code with no label key: the code (the settings label is the owner's text)
    });
  });

  it('[05 v1.0.47 QA-6, F33] a payment marked Not received is a trail row: kind not_received, its reason label, amount, bill', async () => {
    const { log, trail } = source([
      { entries: [entry({ event_id: 'NR', action: 'payment_not_received', reason: 'not_in_account', amount_minor: 168_000, approver_staff_id: null, approver_name: null, actor_name: 'Imran', bill_identifier: 'Token 8', table_code: null, table_name: null })], next_cursor: null },
    ]);
    const r = await liveManager({ transport: transport({}).t, modes, trail }).moneyTrail();
    expect(log.mock.calls[0]![0].actions).toContain('payment_not_received');
    expect(r).toEqual({
      ok: true,
      data: [{ id: 'NR', at: NOW - 60_000, kind: 'not_received', bill_id: 'B-T7', bill: 'Token 8', amount_minor: 168_000, reason: 'desk.nr.reason.not_in_account', asked: { name: 'Imran', device: null }, approved: null }],
    });
  });

  it('[05 v1.0.47 QA-11 / QA-12, F16 F17] one trail row per hub row (no client copy); the Bill from bill_identifier (else the table), the Device from device_name', async () => {
    const { trail } = source([
      {
        entries: [
          entry({ event_id: 'SC', action: 'service_charge_removed', reason: 'customer_request', amount_minor: 50_500, approver_staff_id: null, approver_name: null, table_code: 'T4', table_name: null, bill_identifier: 'T4 · QAS000011', device_name: 'Counter 1' }),
          entry({ event_id: 'D', reason: 'regular_customer', table_code: 'T7', table_name: 'T7', bill_identifier: null, device_name: 'Counter 2' }),
          entry({ event_id: 'OLD', reason: 'regular_customer', table_code: 'T9', table_name: null }), // an older hub: no new fields
        ],
        next_cursor: null,
      },
    ]);
    const r = await liveManager({ transport: transport({}).t, modes, trail }).moneyTrail();
    expect((r.ok ? r.data : []).map((x) => [x.id, x.bill, x.asked.device])).toEqual([
      ['SC', 'T4 · QAS000011', 'Counter 1'],
      ['D', 'T7', 'Counter 2'],
      ['OLD', 'T9', null],
    ]);
  });

  // ⚠️ 05 v1.0.48 QB-10 (R2-13): the add is its own "Service charge on" row (was: hidden) — one tap = one row, each way
  it('[05 v1.0.47 QA-11, F16; 05 v1.0.48 QB-10] one tap = one trail row: the service charge ADDED (on: true) is its own "on" row, never a "Service charge off" row', async () => {
    const { trail } = source([
      {
        entries: [
          entry({ event_id: 'ON', action: 'service_charge', reason: null, amount_minor: 50_500, detail_json: '{"on":true,"rate_bp":500}' }),
          entry({ event_id: 'OFF', action: 'service_charge', reason: null, amount_minor: 50_500, detail_json: '{"on":false,"rate_bp":500}' }),
        ],
        next_cursor: null,
      },
    ]);
    const r = await liveManager({ transport: transport({}).t, modes, trail }).moneyTrail();
    expect(r.ok && r.data.map((x) => [x.id, x.kind, x.on])).toEqual([
      ['ON', 'service', true],
      ['OFF', 'service', false],
    ]);
  });

  it('without view-audit-log (or no source): the trail’s empty state, nothing read, never a made-up row', async () => {
    const { log, trail } = source([{ entries: [entry({})], next_cursor: null }], false);
    expect(await liveManager({ transport: transport({}).t, modes, trail }).moneyTrail()).toEqual({ ok: true, data: [] });
    expect(log).not.toHaveBeenCalled();
    expect(await liveManager({ transport: transport({}).t, modes }).moneyTrail()).toEqual({ ok: true, data: [] });
  });

  it('a failed audit read is a failed trail (the screen’s retry), not an empty one', async () => {
    const trail: TrailSource = { log: async () => ({ ok: false, error: { kind: 'network' } }), allowed: () => true, now: () => NOW, utcOffsetMs: () => PKT };
    expect(await liveManager({ transport: transport({}).t, modes, trail }).moneyTrail()).toEqual({ ok: false, error: { kind: 'network' } });
  });
});

describe('[05 v1.0.43 DU-21, DU-22] Today so far and Closed days on the hub', () => {
  it('Closed days: Z rows by kind of mode, the latest of a date; "Closed by" "—" (the Z names no closer)', async () => {
    const z = (date: string, z_no: number): ZReportView => ({ business_date: date, z_no, report: report({ kind: 'z', z_no }), staff_names: {}, print: { job_id: 'J', state: 'failed', printer_name: null } });
    const { t } = transport({ '/queries/z-reports': { data: { reports: [z('2026-11-27', 3), z('2026-11-27', 2)] }, next_cursor: 'N' } });
    const r = await liveManager({ transport: t, modes }).closedDays(null);
    expect(r).toEqual({
      ok: true,
      data: {
        rows: [
          { business_date: '2026-11-27', z_no: 3, net_minor: 10_000, cash_minor: 8_000, card_minor: 2_000, diff_minor: -55_000, closed_by: null, print: 'failed', latest: true },
          { business_date: '2026-11-27', z_no: 2, net_minor: 10_000, cash_minor: 8_000, card_minor: 2_000, diff_minor: -55_000, closed_by: null, print: 'failed', latest: false },
        ],
        next_cursor: 'N',
      },
    });
  });

  it('[05 v1.0.50 QD-13, R3-25] Closed days: "Closed by Imran" when the Z row names its closer (QA: "Closed by —")', async () => {
    const z: ZReportView & { closed_by_name: string | null } = { business_date: '2026-11-30', z_no: 1, report: report({ kind: 'z', z_no: 1 }), staff_names: {}, print: null, closed_by_name: 'Imran' };
    const r = await liveManager({ transport: transport({ '/queries/z-reports': { data: { reports: [z] }, next_cursor: null } }).t, modes }).closedDays(null);
    expect(r.ok && r.data.rows[0]!.closed_by).toBe('Imran');
  });

  it('[05 v1.0.47 QA-1, F8] the cash line is in − out (the X’s in is already net of change): Token 7 1,462 paid with 2,000 given → cash +1,462 (never +924); Σ lines = the total', async () => {
    const before = X({ net_after_credits_minor: 1_000_000, payments_by_mode: [{ mode_name: 'Cash', in_minor: 800_000, out_minor: 0, change_minor: 100_000 }, { mode_name: 'Card', in_minor: 200_000, out_minor: 0, change_minor: 0 }] });
    const after = X({ net_after_credits_minor: 1_146_200, payments_by_mode: [{ mode_name: 'Cash', in_minor: 946_200, out_minor: 0, change_minor: 153_800 }, { mode_name: 'Card', in_minor: 200_000, out_minor: 0, change_minor: 0 }] });
    const read = async (x: XReportView) => {
      const r = await liveManager({ transport: transport({ '/queries/x-report': x, '/queries/open-bills': { bills: [], as_of_seq: 1 } }).t, modes }).today();
      if (!r.ok) throw new Error('read');
      return r.data;
    };
    const a = await read(before);
    const b = await read(after);
    const cash = (v: typeof a) => v.by_mode.find((m) => m.kind === 'cash')!.net_minor;
    expect(cash(b) - cash(a)).toBe(146_200);
    expect(b.by_mode.find((m) => m.kind === 'cash')!.change_minor).toBe(153_800); // shown as "change given", not subtracted
    expect(b.by_mode.reduce((s, m) => s + m.net_minor, 0)).toBe(b.net_minor);
  });

  it('Today so far: the X with §6.2’s open bills (DG-12)', async () => {
    const { t } = transport({ '/queries/x-report': X(), '/queries/open-bills': { bills: [openRow({ identifier: 'T3', due_minor: 510_400, opened_at: 7, flagged: true })], as_of_seq: 1 } });
    const r = await liveManager({ transport: t, modes }).today();
    expect(r.ok && [r.data.net_minor, r.data.card_minor, r.data.open, r.data.shifts]).toEqual([
      10_000,
      2_000,
      { due_minor: 510_400, rows: [{ identifier: 'T3', opened_at: 7, flagged: true }] },
      [{ name: 'Ali', opened_at: null, closed_at: null, open: false, variance_minor: -55_000 }],
    ]);
  });
});

describe('[05 v1.0.48 QB-7, QB-11; 05 v1.0.50 S5] Today so far reads the hub’s own figures', () => {
  // ⚠️ 05 v1.0.50 S5 supersedes QB-6 / R2-6 here: a Not received bill stays paid (the hub's count and average keep it);
  // the X's own not_received line is the day report's "Wallet not received"
  it('[05 v1.0.50 S5, R2-6] #8 (Rs 1,680) then #7 (Rs 1,323) Not received: Bills paid and the average stay as the hub gives them; Wallet not received 1 → 2 from the X on every read (nothing kept from an older read)', async () => {
    const reads: Record<string, unknown> = { '/queries/x-report': X({ bills: { count: 20, average_minor: 249_205 } }), '/queries/open-bills': { bills: [], as_of_seq: 1 } };
    const mgr = liveManager({ transport: transport(reads).t, modes });
    const today = async () => {
      const r = await mgr.today();
      if (!r.ok) throw new Error('read');
      return [r.data.bills, r.data.average_minor, r.data.not_received];
    };
    expect(await today()).toEqual([20, 249_200, { count: 0, value_minor: 0 }]);
    reads['/queries/x-report'] = X({ bills: { count: 20, average_minor: 249_205 }, not_received: { count: 1, amount_minor: 168_000 } });
    expect(await today()).toEqual([20, 249_200, { count: 1, value_minor: 168_000 }]);
    reads['/queries/x-report'] = X({ bills: { count: 20, average_minor: 249_205 }, not_received: { count: 2, amount_minor: 300_300 } });
    expect(await today()).toEqual([20, 249_200, { count: 2, value_minor: 300_300 }]);
  });

  it('[12r §11.1, DP-12; QA R-34] the door payments and who carries what was not received, as the X says; absent stays absent', async () => {
    const read = async (over: object) => {
      const r = await liveManager({ transport: transport({ '/queries/x-report': X(over), '/queries/open-bills': { bills: [], as_of_seq: 1 } }).t, modes }).today();
      if (!r.ok) throw new Error('read');
      return [r.data.door, r.data.not_received.by_charge];
    };
    expect(await read({})).toEqual([undefined, undefined]);
    expect(
      await read({
        not_received: { count: 1, amount_minor: 167_500, by_charge: [{ charge: 'restaurant', count: 1, amount_minor: 167_500 }] },
        delivery: { riders: [], open: {}, door: { returned: { count: 1, amount_minor: 184_000 }, proved_later: [{ mode_name: 'JazzCash', amount_minor: 167_500 }] } },
      }),
    ).toEqual([{ returned: { count: 1, value_minor: 184_000 }, proved_later: [{ mode_name: 'JazzCash', value_minor: 167_500 }] }, [{ charge: 'restaurant', count: 1, value_minor: 167_500 }]]);
  });

  it('[QB-11, R2-17] the average bill is whole rupees: Rs 1,739.71 → Rs 1,740', async () => {
    const { t } = transport({ '/queries/x-report': X({ bills: { count: 7, average_minor: 173_971 } }), '/queries/open-bills': { bills: [], as_of_seq: 1 } });
    const r = await liveManager({ transport: t, modes }).today();
    expect(r.ok && r.data.average_minor).toBe(174_000);
  });

  it('[QB-7, R2-8] an approved Rs 2,000 advance for Imran shows under advances (petty cash out stays its own line, Rs 0)', async () => {
    const { t } = transport({ '/queries/x-report': X({ petty_cash: [{ category_name: 'Other', kind: 'advance', amount_minor: 200_000 }] }), '/queries/open-bills': { bills: [], as_of_seq: 1 } });
    const r = await liveManager({ transport: t, modes }).today();
    expect(r.ok && [r.data.petty, r.data.advances]).toEqual([
      { value_minor: 0 }, // 08e QA P9-30: no count
      { value_minor: 200_000 },
    ]);
  });
});

describe('[05 v1.0.48 QB-10, R2-13 R2-20] Money trail: one row per service-charge add AND remove, the requesting device, the stray card charge', () => {
  const PKT = 5 * 3_600_000;
  const NOW = Date.UTC(2026, 10, 30, 9, 4);
  const entry = (over: Partial<AuditEntryView>): AuditEntryView => ({
    seq: 1,
    event_id: 'E1',
    recorded_at: NOW - 60_000,
    action: 'service_charge',
    actor_staff_id: 'S-SANA',
    approver_staff_id: null,
    method: null,
    device_id: 'D-C1',
    subject_type: 'bill',
    subject_id: 'B-T12',
    order_id: null,
    table_code: 'T12',
    table_id: 'TB-12',
    reason: null,
    outcome: null,
    amount_minor: 50_500,
    detail_json: '{}',
    actor_name: 'Sana',
    approver_name: null,
    table_name: 'T12',
    bill_identifier: 'T12',
    device_name: 'Counter 1',
    ...over,
  });
  const read = async (entries: AuditEntryView[]) => {
    const trail: TrailSource = { log: async () => ok({ entries, next_cursor: null }), allowed: () => true, now: () => NOW, utcOffsetMs: () => PKT };
    const r = await liveManager({ transport: transport({}).t, modes, trail }).moneyTrail();
    if (!r.ok) throw new Error('read');
    return r.data;
  };

  it('[QB-10, R2-13] T12: two adds and one remove = three rows, each its own "on" / "off" (no add hidden)', async () => {
    const rows = await read([
      entry({ event_id: 'ON1', recorded_at: NOW - 300_000, detail_json: '{"on":true,"rate_bp":500}' }),
      entry({ event_id: 'OFF1', recorded_at: NOW - 200_000, detail_json: '{"on":false,"rate_bp":500}' }),
      entry({ event_id: 'ON2', recorded_at: NOW - 100_000, detail_json: '{"on":true,"rate_bp":500}' }),
    ]);
    expect(rows.map((x) => [x.id, x.kind, x.on, x.bill, x.asked.device])).toEqual([
      ['ON2', 'service', true, 'T12', 'Counter 1'],
      ['OFF1', 'service', false, 'T12', 'Counter 1'],
      ['ON1', 'service', true, 'T12', 'Counter 1'],
    ]);
  });

  it('[QB-10, R2-20] an approved removal is an "off" row with the reason the cashier picked (its label); a manual re-add is "on"; the rule charge at bill open is no row', async () => {
    const rows = await read([
      entry({ event_id: 'RM', action: 'service_charge_removed', reason: 'service_complaint', approver_staff_id: 'S-IMRAN', approver_name: 'Imran' }),
      entry({ event_id: 'MAN', action: 'service_charge_applied', recorded_at: NOW - 30_000, detail_json: '{"charge":"service","rate_bp":500,"source":"manual"}' }),
      entry({ event_id: 'RULE', action: 'service_charge_applied', recorded_at: NOW - 90_000, detail_json: '{"charge":"service","rate_bp":500,"source":"rule"}' }),
    ]);
    expect(rows.map((x) => [x.id, x.on, x.reason])).toEqual([
      ['MAN', true, ''],
      ['RM', false, 'billing.sc.reason.service_complaint'],
    ]);
  });

  it('[QB-10, R2-13] the Device is the row’s device_name — the REQUESTING device of an approved act (Family 2 discount asked on Counter 1, approved on Imran phone → Counter 1)', async () => {
    const rows = await read([entry({ event_id: 'D', action: 'discount_applied', reason: 'regular', approver_staff_id: 'S-IMRAN', approver_name: 'Imran', bill_identifier: 'Family 2', device_name: 'Counter 1', amount_minor: 57_100 })]);
    expect(rows.map((x) => [x.bill, x.asked, x.approved])).toEqual([['Family 2', { name: 'Sana', device: 'Counter 1' }, { name: 'Imran', device: null }]]);
  });

  // ⚠️ 05 v1.0.50 S1 (replaces QB-1's stray_card trail row and QC-3's card_release row): neither action exists any more
  it('[05 v1.0.50 S1] the Money trail asks for no stray_card_charge and no card_machine_released (card machines removed)', async () => {
    const log = vi.fn<(q: AuditQuery, cursor: string | null, limit?: number) => Promise<HubResult<AuditPage>>>(async () => ok({ entries: [], next_cursor: null }));
    const trail: TrailSource = { log, allowed: () => true, now: () => NOW, utcOffsetMs: () => PKT };
    await liveManager({ transport: transport({}).t, modes, trail }).moneyTrail();
    expect(log.mock.calls[0]![0].actions).not.toContain('stray_card_charge');
    expect(log.mock.calls[0]![0].actions).not.toContain('card_machine_released');
  });
});

// ⚠️ 05 v1.0.50 S1: QC-3's "Card machines: each active machine with the bill it holds" (cardMachines / Release) is removed.
describe('[05 v1.0.50 S1] Manager tools has no card-machine reads', () => {
  it('[05 v1.0.50 S1] liveManager offers no cardMachines and no releaseCardMachine', () => {
    const m = liveManager({ transport: transport({}).t, modes }) as unknown as Record<string, unknown>;
    expect(m['cardMachines']).toBeUndefined();
    expect(m['releaseCardMachine']).toBeUndefined();
  });
});

// ⚠️ 05 v1.0.50 QD-4 (R3-9, F10): QA's figures — card 13,973, wallets 9,518 (Rs 2,400 of it still to verify)
describe('[05 v1.0.50 QD-4, R3-9 F10] Today so far: "Card" = card methods only; wallets their own line, unverified marked', () => {
  it('[05 v1.0.50 QD-4, R3-9] card 13,973 (never 23,491 with the wallets); Easypaisa 9,518 its own line with "Rs 2,400 to verify (1)"', async () => {
    const x = X({
      payments_by_mode: [
        { mode_name: 'Cash', in_minor: 800_000, out_minor: 0, change_minor: 0 },
        { mode_name: 'Card', in_minor: 1_397_300, out_minor: 0, change_minor: 0 },
        { mode_name: 'Easypaisa', in_minor: 951_800, out_minor: 0, change_minor: 0 },
      ],
      unverified: { count: 1, amount_minor: 240_000, entries: [{ payment_id: 'P9', mode_name: 'Easypaisa', amount_minor: 240_000, taken_by_staff_id: 'S-ALI', state: 'unverified' }] },
    });
    const withWallet = () => [...modes(), { name: 'Easypaisa', kind: 'static_qr' }];
    const r = await liveManager({ transport: transport({ '/queries/x-report': x, '/queries/open-bills': { bills: [], as_of_seq: 1 } }).t, modes: withWallet }).today();
    if (!r.ok) throw new Error('read');
    expect(r.data.card_minor).toBe(1_397_300);
    expect(r.data.by_mode.map((m) => [m.mode_name, m.kind, m.net_minor, m.to_verify ?? null])).toEqual([
      ['Cash', 'cash', 800_000, null],
      ['Card', 'card', 1_397_300, null],
      ['Easypaisa', 'wallet', 951_800, { count: 1, amount_minor: 240_000 }],
    ]);
  });
});

// ⚠️ 05 v1.0.74 QA16-8 (MAJOR): Today so far read "Voids · 0 / Rs 0" while the DR and the Money trail had T2's Rs 160
describe('[05 v1.0.74 QA16-8] Today so far counts a held round removed at pay under Voids', () => {
  it('voids 1 · Rs 300 + held removed 1 · Rs 160 → Voids 2 · Rs 460; none removed → the voids alone', async () => {
    const read = async (over: Partial<ReportDocInput>) => {
      const r = await liveManager({ transport: transport({ '/queries/x-report': X(over), '/queries/open-bills': { bills: [], as_of_seq: 1 } }).t, modes }).today();
      if (!r.ok) throw new Error('read');
      return r.data.voids;
    };
    const voids = [{ disposition: 'wastage', count: 1, value_minor: 30_000 }];
    expect(await read({ voids, held_removed: { count: 1, value_minor: 16_000 } })).toEqual({ count: 2, value_minor: 46_000 });
    expect(await read({ voids: [], held_removed: { count: 1, value_minor: 16_000 } })).toEqual({ count: 1, value_minor: 16_000 });
    expect(await read({ voids })).toEqual({ count: 1, value_minor: 30_000 });
  });
});

describe('[05 v1.0.68 QA11 NIT] a request card never says its reason twice', () => {
  it('"Return · Token 7 · give back Rs 300 · Cold" titles the card "Return · Token 7 · give back Rs 300" (the Reason row says Cold)', async () => {
    const { withoutReason } = await import('./devices-live');
    expect(withoutReason('Return · Token 7 · give back Rs 300 · Cold', 'Cold')).toBe('Return · Token 7 · give back Rs 300');
    expect(withoutReason('Return · Token 7 · give back Rs 300', 'Cold')).toBe('Return · Token 7 · give back Rs 300');
    expect(withoutReason('Remove service charge', null)).toBe('Remove service charge');
  });
});

// ⚠️ 05 v1.0.83 QA21-F2a (QA21 follow-up 2a): between a close and the next Start day the X is refused; Today so far,
// the Manager tools figures and the day close read the LAST CLOSED business day from its day report, read-only
describe('[05 v1.0.83 QA21-F2a] between days: the last closed business day, never empty', () => {
  const NOT_OPEN = { ok: false, error: { kind: 'api', status: 409, code: 'BUSINESS_DAY_NOT_OPEN', details: {} } };
  const closedDay = { day: { business_date: '2026-12-10', opened_at: 1, closed_at: 2, prev_closed_at: null, z_no: 4 } };
  const zOf = (z_no: number, net: number): ZReportView => ({ business_date: '2026-12-10', z_no, report: report({ kind: 'z', z_no, business_date: '2026-12-10', net_after_credits_minor: net }), staff_names: {}, print: null });

  it('the closed day\'s figures from its day report, marked closed (date + DR number), no open bills', async () => {
    const tr = transport({ '/queries/x-report': NOT_OPEN, '/queries/open-bills': { bills: [], as_of_seq: 1 }, '/queries/business-day': closedDay, '/queries/z-reports': { data: { reports: [zOf(4, 77_000)] }, next_cursor: null } });
    const r = await liveManager({ transport: tr.t, modes }).today();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.closed).toEqual({ business_date: '2026-12-10', z_no: 4 });
    expect(r.data.business_date).toBe('2026-12-10');
    expect(r.data.bills).toBe(2);
    expect(r.data.open).toEqual({ due_minor: 0, rows: [] });
  });

  it('two days on one date: the report of the day this business day closed (its DR number)', async () => {
    const tr = transport({ '/queries/x-report': NOT_OPEN, '/queries/open-bills': { bills: [], as_of_seq: 1 }, '/queries/business-day': closedDay, '/queries/z-reports': { data: { reports: [zOf(3, 1), zOf(4, 2)] }, next_cursor: null } });
    const r = await liveManager({ transport: tr.t, modes }).today();
    expect(r.ok && r.data.closed?.z_no).toBe(4);
  });

  it('no business day ever: the refusal stays (the screens show their "Start day" state)', async () => {
    const tr = transport({ '/queries/x-report': NOT_OPEN, '/queries/open-bills': { bills: [], as_of_seq: 1 }, '/queries/business-day': { day: null } });
    const r = await liveManager({ transport: tr.t, modes }).today();
    expect(r.ok).toBe(false);
  });

  it('an open day: the X as before, no closed mark and no business-day read', async () => {
    const tr = transport({ '/queries/x-report': { report: report(), staff_names: {} }, '/queries/open-bills': { bills: [], as_of_seq: 1 } });
    const r = await liveManager({ transport: tr.t, modes }).today();
    expect(r.ok && r.data.closed).toBeUndefined();
    expect(tr.query.mock.calls.map((c) => c[0])).not.toContain('/queries/business-day');
  });
});
