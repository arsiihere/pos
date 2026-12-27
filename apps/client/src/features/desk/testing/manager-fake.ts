import type { CloseBusinessDayResult, CountShiftResult, HandoverCountResult, RecordCardSettlementResult } from '../../billing/contracts';
import type { CardSettlementRow, DeskShift, HubResult, MoneyFlagRow, ToVerifyRow } from '../data/types';
import type { ClosedDayRow, DayCheck, ManagerData, ManagerRequest, ShiftData, ShiftNotes, TodayView, TrailRow } from '../data/manager-types';

// TEST ONLY (imported by *.test.ts(x) alone; no app file imports desk/testing/): an in-memory My shift and Manager
// tools (05 v1.0.43 DU-20 – DU-24) on desk-build's contracts (05 v1.0.41), answering the way the hub does (DB-4,
// DB-5 / DB-28, DB-10, DB-15, DB-20), with the frames' data (`docs/design/handoff/05-desk/gen/frames_mgr.py`,
// `frames_flows.py`, `frames_more.py`: a desi grill at lunch, 2:04 PM, 28 Nov, Sana on the Counter 1 drawer, Imran
// the manager). The app reads the hub through data/manager-live.ts.

const ok = <T>(data: T): HubResult<T> => ({ ok: true, data });
const fail = <T>(status: number, code: string, details: Record<string, unknown> = {}): HubResult<T> => ({ ok: false, error: { kind: 'api', status, code, details } });
/** 28 Nov 2026, h:m PKT (UTC+5) */
const pkt = (h: number, m: number) => Date.UTC(2026, 10, 28, h - 5, m);

export type ManagerScenario = 'normal' | 'ready' | 'error';

export interface ManagerFixtureOptions {
  scenario?: ManagerScenario;
}

// ------------------------------------------------------------------ My shift (frames ShiftClose … ShiftHandover)

/** the frame's count: 4 × 5,000 · 23 × 1,000 · 11 × 500 · 47 × 100 · 18 × 50 · 12 × 20 · 9 × 10 + Rs 70 coins = Rs 54,500 */
export const FRAME_NOTES: ShiftNotes = { n5000: 4, n1000: 23, n500: 11, n100: 47, n50: 18, n20: 12, n10: 9, coins_minor: 7_000 };
/** what the hub expects — Rs 550 more than the frame's count (ShiftCloseResult "Short Rs 550") */
const EXPECTED_MINOR = 5_505_000;
/** 05 §3.11 variance_threshold_minor (frame "needed above Rs 500") */
export const FIXTURE_THRESHOLD_MINOR = 50_000;

export interface ShiftFixture extends ShiftData {
  calls: Array<{ kind: string; payload: unknown }>;
}

/** ⚠️ 05 v1.0.54 R5-39: `expected` (the drawer's cash) and `notReceived` (wallet money marked Not received) for QA's replay */
export function createShiftFixture(o: { none?: boolean; expected?: number; notReceived?: number; pettyIn?: number; toSafe?: number; rider?: NonNullable<DeskShift['rider']>; deliveryCharge?: number; returns?: NonNullable<DeskShift['returns']> } = {}): ShiftFixture {
  const EXPECTED = o.expected ?? EXPECTED_MINOR;
  const calls: ShiftFixture['calls'] = [];
  let closed = false;
  const view = (): DeskShift => ({
    shift_id: 'SH-SANA',
    staff_name: 'Sana',
    state: closed ? 'closed' : 'open',
    is_drawer: true,
    opened_at: pkt(12, 45),
    float_minor: 500_000,
    takings: [
      // B23: the cash row is blind until the count; ⚠️ 05 v1.0.71 QA13-11: after it, Rs 51,450 in (tendered − change, Rs 3,000
      // change already netted), Rs 1,000 given back → net 50,450 = 55,050 expected − 5,000 opening + 400 petty out
      closed
        ? { mode_id: 'cash', mode_name: 'Cash', mode_kind: 'cash', payment_class: 'cash', in_minor: 5_145_000, out_minor: 100_000, change_minor: 300_000, payments_count: 96, by: [] }
        : { mode_id: 'cash', mode_name: 'Cash', mode_kind: 'cash', payment_class: 'cash', in_minor: null, out_minor: null, change_minor: null, payments_count: 96, by: [] },
      { mode_id: 'card', mode_name: 'Card', mode_kind: 'card', payment_class: 'digital', in_minor: 4_820_000, out_minor: 0, change_minor: 0, payments_count: 36, by: [] },
    ],
    petty: [
      { entry_id: 'P-1', kind: 'out', amount_minor: 40_000, category_name: 'Supplies', paid_to: null, advance_staff_name: null, settled: false },
      // ⚠️ 05 v1.0.76 QA17-4: petty cash in (a test's option)
      ...(o.pettyIn === undefined ? [] : [{ entry_id: 'P-2', kind: 'in' as const, amount_minor: o.pettyIn, category_name: 'Supplies', paid_to: null, advance_staff_name: null, settled: false }]),
    ],
    open_advances_minor: 100_000,
    handovers: [],
    counted_minor: null,
    expected_minor: null,
    variance_minor: null,
    cash_to_safe: o.toSafe === undefined ? { count: 0, amount_minor: 0, entries: [] } : { count: 1, amount_minor: o.toSafe, entries: [] }, // DB-9; ⚠️ 05 v1.0.76 QA17-4
    drawer_name: 'Counter 1', // ⚠️ 05 v1.0.48 QB-11 (R2-28): the shift view names the drawer's device
    drawer_held_by: null, // DB-20
    limits: { petty_cash_limit_minor: 500_000, advance_daily_cap_minor: 500_000, drawer_drop_limit_minor: 10_000_000 }, // DB-20
    drop_prompt: false, // DB-9
    unverified: { count: 3, amount_minor: 842_000 }, // DB-4
    not_received_minor: o.notReceived ?? 0, // ⚠️ 05 v1.0.50 S5
    bills_count: 132, // U-4
    ...(o.rider === undefined ? {} : { rider: o.rider }), // ⚠️ 12 v1.6 (QA) R3-13 (1); 05 v1.0.102 DZ-5
    ...(o.deliveryCharge === undefined ? {} : { delivery_charge_minor: o.deliveryCharge }), // ⚠️ 12 v1.6 owner D-16
    ...(o.returns === undefined ? {} : { returns: o.returns }), // ⚠️ 05 v1.0.103 D-19
  });
  const counted = (p: { counted_minor: number }): CountShiftResult => ({
    shift_id: 'SH-SANA',
    closed: true,
    // ⚠️ 05 v1.0.54 R5-39: the hub's expected is cash only; the wallet not received comes back as its own figure
    expected_minor: EXPECTED,
    variance_minor: p.counted_minor - EXPECTED,
    not_received_minor: o.notReceived ?? 0,
    sign_off: Math.abs(p.counted_minor - EXPECTED) > FIXTURE_THRESHOLD_MINOR ? { alert_id: 'AL-VAR-1' } : null,
    closed_requests: [],
  });
  return {
    calls,
    shift: async () => (o.none === true ? fail(404, 'SHIFT_NOT_FOUND') : ok(view())),
    async countPreview(p) {
      const c = counted(p);
      return ok({ expected_minor: c.expected_minor, variance_minor: c.variance_minor, not_received_minor: o.notReceived ?? 0, sign_off: c.sign_off !== null });
    },
    async countShift(p) {
      calls.push({ kind: 'CountShift', payload: p });
      closed = true;
      return ok(counted(p));
    },
    async handoverCount(p) {
      calls.push({ kind: 'HandoverCount', payload: p });
      closed = true;
      const r: HandoverCountResult = { ...counted(p), counted_minor: p.counted_minor, to_shift_id: 'SH-NEXT' };
      return ok(r);
    },
    async skipCount(p) {
      calls.push({ kind: 'CloseShift', payload: { ...p, skip_count: true } });
      closed = true;
      return ok({ closed: { shift_id: p.shift_id }, closed_requests: [], open_advances: [] });
    },
    async explainDifference(p) {
      calls.push({ kind: 'ExplainDifference', payload: p }); // G-13 (a hub field, if the spec question gives one)
      return ok({ saved: true });
    },
    roster: async () =>
      ok([
        { staff_id: 'S-SANA', display_name: 'Sana' },
        { staff_id: 'S-ALI', display_name: 'Ali' },
        { staff_id: 'S-NADIA', display_name: 'Nadia' },
        { staff_id: 'S-KAMRAN', display_name: 'Kamran' },
      ]),
  };
}

// ------------------------------------------------------------------ Manager tools

const OPEN: Array<[string, number, number, boolean]> = [
  ['T3', 11, 30, true], ['T12', 12, 2, true], ['#66', 12, 40, false], ['T4+T5', 13, 50, false], ['50', 13, 53, false], ['T7', 13, 55, false],
  ['LEA 4471', 13, 56, false], ['T9', 13, 57, false], ['T11', 13, 58, false], ['T2', 14, 1, false], ['61', 14, 4, false], ['Family 2', 14, 0, false], ['T14', 14, 3, false],
];

export const FIXTURE_TODAY: TodayView = {
  business_date: '2026-11-28',
  issued_at: pkt(14, 4),
  net_minor: 28_465_000,
  bills: 132,
  average_minor: 215_600,
  open: { due_minor: 4_195_000, rows: OPEN.map(([identifier, h, m, flagged]) => ({ identifier, opened_at: pkt(h, m), flagged })) },
  by_mode: [
    { mode_name: 'Cash', kind: 'cash', net_minor: 23_645_000, change_minor: 4_138_000, count: null },
    { mode_name: 'Card', kind: 'card', net_minor: 4_820_000, change_minor: 0, count: 41 },
  ],
  card_minor: 4_820_000,
  discounts: { count: 7, value_minor: 394_000 },
  free: { count: 3, value_minor: 129_000 },
  voids: { count: 5, value_minor: 231_000 },
  reopens: { count: 1, value_minor: 168_200 },
  not_received: { count: 0, value_minor: 0 }, // ⚠️ 05 v1.0.50 S5
  petty: { count: 3, value_minor: 115_000 },
  advances: { value_minor: 0 },
  shifts: [
    { name: 'Ali', opened_at: pkt(7, 2), closed_at: pkt(12, 45), open: false, variance_minor: -55_000 },
    { name: 'Sana', opened_at: pkt(12, 45), closed_at: null, open: true, variance_minor: null },
  ],
  fiscal: { acked: 129, pending: 3, rejected: 0, not_required: 0 },
};

const day = (d: number): string => `2026-11-${String(d).padStart(2, '0')}`;
const CLOSED: ClosedDayRow[] = [
  [27, 213, 412_880, 352_300, 60_580, -120, 'Imran', 'printed'],
  [26, 212, 398_410, 341_990, 56_420, 0, 'Imran', 'printed'],
  [25, 211, 371_220, 318_900, 52_320, 300, 'Kamran', 'printed'],
  [24, 210, 452_990, 389_100, 63_890, -550, 'Imran', 'failed'],
  [23, 209, 433_050, 370_210, 62_840, 0, 'Imran', 'printed'],
  [22, 208, 389_700, 333_400, 56_300, 0, 'Kamran', 'printed'],
].map(([d, z, n, ca, cd, df, by, p]) => ({
  business_date: day(d as number),
  z_no: z as number,
  net_minor: (n as number) * 100,
  cash_minor: (ca as number) * 100,
  card_minor: (cd as number) * 100,
  diff_minor: (df as number) * 100,
  closed_by: by as string,
  print: p as ClosedDayRow['print'],
  latest: true,
}));

const VER: ToVerifyRow[] = [
  ['P-1', 'T7', 'easypaisa', 'Easypaisa', 'TID 7041 3392 18', 599_600, 'Sana', 14, 6, 'unverified'],
  ['P-2', '#55', 'jazzcash', 'JazzCash', '0094 1173 22', 127_000, 'Sana', 13, 58, 'unverified'],
  ['P-3', 'T12', 'bank_raast', 'Raast', 'RAAST 88214 5521', 115_400, 'Sana', 13, 41, 'unverified'],
  ['P-4', 'T3', 'bank_raast', 'Bank / Raast', 'MBL 30019284', 338_000, 'Ali', 13, 20, 'verified'],
  ['P-5', '#41', 'easypaisa', 'Easypaisa', 'TID 6901 2283 04', 86_000, 'Ali', 12, 52, 'verified'],
  ['P-6', 'LEA 220', 'jazzcash', 'JazzCash', '0093 8812 07', 154_000, 'Ali', 12, 10, 'flagged'],
].map(([id, bill, wallet, name, ref, amt, who, h, m, state]) => ({
  payment_id: id as string,
  bill_id: `B-${bill as string}`,
  identifier: bill as string,
  mode_id: `qr_${wallet as string}`,
  mode_name: name as string,
  wallet: wallet as ToVerifyRow['wallet'],
  amount_minor: amt as number,
  reference: ref as string,
  taken_by_name: who as string,
  recorded_at: pkt(h as number, m as number),
  state: state as ToVerifyRow['state'],
  by_name: state === 'unverified' ? null : 'Imran',
  at: state === 'unverified' ? null : pkt(13, 30),
}));

const TRAIL: TrailRow[] = [
  ['T-1', 14, 9, 'reopen', 'B-T7', 'T7 · AC1-S000419', 168_200, 'reopen.r.returned', 'Sana', 'Kiosk 1', 'Imran', 'Imran’s phone'],
  ['T-2', 14, 7, 'discount', 'B-T7', 'T7', 57_100, 'disc.r.regular', 'Sana', 'Kiosk 1', 'Imran', 'Imran’s phone'],
  ['T-3', 14, 2, 'drawer', null, '—', null, 'drawer.r.change', 'Sana', 'Kiosk 1', null, null],
  ['T-4', 13, 48, 'void', 'B-T2', 'T2', 90_000, 'reopen.r.wrong_item', 'Zain', 'Tablet 3', 'Imran', 'Imran’s phone'],
  ['T-5', 13, 31, 'free', 'B-F2', 'Family 2', 43_000, 'disc.r.complaint', 'Hamza', 'Tablet 2', 'Kamran', 'Kamran’s phone'],
  ['T-6', 13, 12, 'discount', 'B-T12', 'T12', 2_400, 'disc.r.round', 'Ali', 'Kiosk 1', null, null],
  ['T-7', 12, 45, 'diff', null, 'Ali’s shift', 55_000, 'shift.r.change', 'Ali', 'Kiosk 1', 'Imran', 'Imran’s phone'],
  ['T-8', 12, 20, 'payment', 'B-T5', 'T5', 273_000, 'reopen.r.wrong_mode', 'Ali', 'Kiosk 1', 'Ali', 'Kiosk 1'],
  ['T-9', 11, 58, 'service', 'B-T14', 'T14 · +5%', 38_000, 'trail.f.service', 'Sana', 'Kiosk 1', null, null],
].map(([id, h, m, kind, bill_id, bill, amt, reason, who, dev, okn, okd]) => ({
  id: id as string,
  at: pkt(h as number, m as number),
  kind: kind as TrailRow['kind'],
  bill_id: bill_id as string | null,
  bill: bill as string,
  amount_minor: amt as number | null,
  reason: reason as string,
  asked: { name: who as string, device: dev as string },
  approved: okn === null ? null : { name: okn as string, device: okd as string },
}));

const FLAGS: MoneyFlagRow[] = [
  { flag: 'after_print', at: pkt(14, 9), bill_id: 'B-T7', identifier: 'T7', staff_id: 'S-SANA', staff_name: 'Sana', amount_minor: 168_200, detail: 'reopen' },
  { flag: 'after_print', at: pkt(13, 48), bill_id: 'B-T2', identifier: 'T2', staff_id: 'S-ZAIN', staff_name: 'Zain', amount_minor: 90_000, detail: 'void' },
  { flag: 'payment_removed', at: pkt(12, 20), bill_id: 'B-T5', identifier: 'T5', staff_id: 'S-ALI', staff_name: 'Ali', amount_minor: 273_000, detail: 'card' },
];

/** the frames' 01d requests (ManagerHome): a discount on T7 and Ali's cash difference */
export const FIXTURE_REQUESTS: ManagerRequest[] = [
  { alert_id: 'AL-1', title: { k: 'appr.discount', table: '7' }, reason: 'disc.r.regular', pct: { p: '10%', total_minor: 662_400 }, who: 'Sana', at: pkt(14, 7), amount_minor: 57_100 },
  { alert_id: 'AL-2', title: { k: 'appr.variance', name: 'Ali' }, reason: null, pct: null, who: null, at: pkt(12, 45), amount_minor: -55_000 },
];

export interface ManagerFixture extends ManagerData {
  calls: Array<{ kind: string; payload: unknown }>;
  setScenario(s: ManagerScenario): void;
}

export function createManagerFixture(o: ManagerFixtureOptions = {}): ManagerFixture {
  let scenario: ManagerScenario = o.scenario ?? 'normal';
  const calls: ManagerFixture['calls'] = [];
  let ver = VER.map((r) => ({ ...r }));
  let check: DayCheck;
  let closed = false;
  const seed = () => {
    ver = VER.map((r) => ({ ...r }));
    const ready = scenario === 'ready';
    check = {
      voids: { count: 0, rows: [] },
      shifts: ready ? [] : [{ shift_id: 'SH-SANA', staff_name: 'Sana', opened_at: pkt(12, 45), is_drawer: true }],
      diffs: ready ? [] : [{ shift_id: 'SH-ALI', staff_name: 'Ali', amount_minor: -55_000, reason: 'change' }],
      unbilled: ready
        ? []
        : [
            { order_ids: ['O-T3'], identifier: 'T3', due_minor: 510_400, open_minutes: 34, confirmed: true },
            { order_ids: ['O-T12'], identifier: 'T12', due_minor: 189_000, open_minutes: 22, confirmed: true },
            { order_ids: ['O-66'], identifier: '#66', due_minor: 70_000, open_minutes: 6, confirmed: true },
          ],
      card: [{ mode_id: 'card', name: 'Card', pos_total_minor: 4_820_000, typed_total_minor: ready ? 4_820_000 : null, difference_minor: ready ? 0 : null, flagged: false }],
      verify: { count: 0, amount_minor: 0 },
      fiscal_pending: 3,
    };
    closed = false;
  };
  seed();
  const unverified = () => ver.filter((r) => r.state !== 'verified');
  const failing = () => scenario === 'error';
  return {
    calls,
    setScenario(s) {
      scenario = s;
      seed();
    },
    today: async () => (failing() ? fail(500, 'INTERNAL') : ok(FIXTURE_TODAY)),
    async printToday() {
      calls.push({ kind: 'PrintReport', payload: { doc: 'x_report' } });
      return ok({ printed: true, printer_name: 'Office printer', job_id: 'J-X' });
    },
    closedDays: async () => (failing() ? fail(500, 'INTERNAL') : ok({ rows: CLOSED, next_cursor: null })),
    async printDay(business_date) {
      calls.push({ kind: 'PrintReport', payload: { doc: 'z_report', ref_id: business_date } });
      return ok({ printed: true, printer_name: 'Office printer', job_id: 'J-Z' });
    },
    // DB-4: fresh rows on each read, as the hub's answer is
    toVerify: async (state) => (failing() ? fail(500, 'INTERNAL') : ok((state === 'all' ? ver : unverified()).map((r) => ({ ...r })))),
    async verifyPayment(p) {
      calls.push({ kind: 'VerifyPayment', payload: p });
      const row = ver.find((r) => r.payment_id === p.payment_id);
      if (row === undefined) return fail(409, 'PAYMENT_NOT_VERIFIABLE', { reason: 'removed' });
      // ⚠️ 05 v1.0.50 S5: the hub marks a payment not received (it leaves the waiting list; the payment stays)
      const target = p.outcome === 'not_received' ? 'not_received' : 'verified';
      const changed = row.state !== target;
      row.state = target;
      row.by_name = 'Imran';
      row.at = pkt(14, 4);
      return ok({ changed });
    },
    moneyTrail: async () => (failing() ? fail(500, 'INTERNAL') : ok(TRAIL)), // G-4
    moneyFlags: async () => ok(FLAGS), // DB-15
    inventoryCount: async () => ok(check.inventory),
    async dayCheck() {
      if (failing()) return fail(500, 'INTERNAL');
      const u = unverified();
      return ok({ ...check, verify: { count: u.length, amount_minor: u.reduce((a, r) => a + r.amount_minor, 0) } }); // G-5
    },
    async recordCardSettlement(p) {
      calls.push({ kind: 'RecordCardSettlement', payload: p }); // ⚠️ 05 v1.0.50 S1 / DB-28: per card method
      const m = check.card.find((c) => c.mode_id === p.mode_id);
      if (m === undefined) return fail(422, 'CONFIG_REFERENCE_INVALID', { field: 'mode_id' });
      const net = p.typed_total_minor - (p.typed_refunds_minor ?? 0); // ⚠️ 12 v1.6 R3-28: sales − refunds
      const difference_minor = net - m.pos_total_minor;
      // DB-28: a non-zero difference needs its reason
      if (difference_minor !== 0 && (p.note ?? '').trim() === '') return fail(400, 'VALIDATION_FAILED', { field: 'note' });
      const row: CardSettlementRow = { ...m, typed_total_minor: net, difference_minor, flagged: difference_minor !== 0 };
      check = { ...check, card: check.card.map((c) => (c.mode_id === p.mode_id ? row : c)) };
      const r: RecordCardSettlementResult = { business_date: '2026-11-28', mode_id: m.mode_id, pos_total_minor: m.pos_total_minor, typed_total_minor: net, difference_minor, flagged: row.flagged };
      return ok(r);
    },
    async carryOver(p) {
      calls.push({ kind: 'CarryOverOrders', payload: p });
      check = { ...check, unbilled: check.unbilled.filter((u) => !u.order_ids.some((id) => p.order_ids.includes(id))) };
      return ok({ order_ids: p.order_ids });
    },
    async closeDay() {
      calls.push({ kind: 'CloseBusinessDay', payload: {} });
      if (check.shifts.length > 0)
        return fail(409, 'DAY_CLOSE_BLOCKED', { reason: 'shift_open', count: check.shifts.length, shifts: check.shifts.map((s) => ({ ...s, opened_at: s.opened_at })) });
      closed = true;
      const r: CloseBusinessDayResult = { business_date: '2026-11-28', opened_at: pkt(6, 0), closed_at: pkt(14, 4), changed: true };
      return ok(r);
    },
    zOf: async () => ok(closed ? { z_no: 214 } : null),
    // 05 v1.0.97 B-2: after the close the backup is done (local and USB at the close's minute)
    backupStatus: async () => ok(closed ? { state: 'done' as const, reason: null, local_at: pkt(14, 4), usb_at: pkt(14, 4) } : { state: 'failed' as const, reason: 'never', local_at: null, usb_at: null }),
  };
}

