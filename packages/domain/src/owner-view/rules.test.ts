import { describe, expect, it } from 'vitest';
import { cloudComposeNow, composeOwnerView } from './compose.js';
import { mergeOwnerDays } from './merge.js';
import { HOUR, MIN, at, dayDoc } from './owner-day.fixture.js';
import { BACKUP_ALERT_AGE_MS, backupAlert, evaluateRules, notLiveState, RULES_ROWS_MAX, type OwnerRuleInput } from './rules.js';
import type { OwnerComposeOptions, OwnerDay, OwnerNames, OwnerRuleRow, OwnerSyncFacts } from './types.js';

// 07 v0.9.2 §3.6 rules; T7 (each fires at its threshold and not below; target; E6 via after_print_count; E7 / E15′ clock).

const RS = 100; // minor_per_unit (exponent 2)
const FRI = '2026-12-11';
const NAMES: OwnerNames = { staff: {}, items: {}, stock_items: {}, categories: {}, tables: {}, discount_reasons: {} };
const OPTS: OwnerComposeOptions = { earlier_hub: [], minor_per_unit: RS };

const open = (): OwnerDay => dayDoc({ date: FRI, id: 'TODAY', closed: false });
const rulesOf = (d: OwnerDay, now = at(FRI, 15), opts: OwnerComposeOptions = OPTS, pool: OwnerDay[] = []) =>
  composeOwnerView(mergeOwnerDays([d]), pool, NAMES, now, opts).home.rules;
const ids = (rows: OwnerRuleRow[]) => rows.map((r) => r.id);

function withShift(d: OwnerDay, variance_minor: number | null, counted = true, not_received_minor = 0, shift_id = 'SH1') {
  d.sums.cash.shifts.push({ shift_id, staff_id: 'ST_A', opened_at: at(FRI, 9), closed_at: at(FRI, 17), expected_minor: 100_000, counted_minor: counted ? 100_000 + (variance_minor ?? 0) : null, variance_minor, state: null, reason_code: null, not_received_minor });
  return d;
}

describe('[07 T7] E1 — counted shift difference', () => {
  it('[07 T7] fires at Rs 500 (medium) with its target; not at Rs 499.99; high at Rs 2 000', () => {
    const r = rulesOf(withShift(dayDoc({ date: FRI }), -500 * RS));
    expect(r.rows).toEqual([{ id: 'E1', severity: 'medium', value_minor: 50_000, target: { tab: 'leakage', kind: 'cash', ref: 'shift:SH1' }, shift_id: 'SH1', staff_id: 'ST_A', variance_minor: -50_000 }]);
    expect(rulesOf(withShift(dayDoc({ date: FRI }), -(500 * RS - 1))).rows).toEqual([]);
    expect(rulesOf(withShift(dayDoc({ date: FRI }), 1_999 * RS)).rows[0]!.severity).toBe('medium');
    expect(rulesOf(withShift(dayDoc({ date: FRI }), 2_000 * RS)).rows[0]!.severity).toBe('high');
  });

  it('[07 T7] an over is a difference too; a shift not counted does not fire', () => {
    expect(ids(rulesOf(withShift(dayDoc({ date: FRI }), 600 * RS)).rows)).toEqual(['E1']);
    expect(rulesOf(withShift(dayDoc({ date: FRI }), null, false)).rows).toEqual([]);
  });
});

describe('[07 T7] E2 — payments to verify (live)', () => {
  it('[07 T7] fires at count 1 (medium), high when oldest_at is more than 2 h ago; not at count 0', () => {
    const d = open();
    d.live!.to_verify = { count: 1, value_minor: 900, oldest_at: at(FRI, 13) };
    expect(rulesOf(d, at(FRI, 15)).rows).toEqual([{ id: 'E2', severity: 'medium', value_minor: 900, target: { tab: 'leakage', kind: 'to_verify', ref: null }, count: 1, oldest_at: at(FRI, 13) }]);
    expect(rulesOf(d, at(FRI, 15) + 1).rows[0]!.severity).toBe('high');
    d.live!.to_verify = { count: 0, value_minor: 0, oldest_at: null };
    expect(rulesOf(d).rows).toEqual([]);
  });
});

describe('[07 T7] E3 — not received', () => {
  it('[07 T7] fires above 0 (high), pointing at the shift with the largest amount; not at 0', () => {
    const d = dayDoc({ date: FRI });
    withShift(d, 0, true, 100, 'SH1');
    withShift(d, 0, true, 300, 'SH2');
    d.sums.leaks.not_received.value_minor = 400;
    expect(rulesOf(d).rows).toEqual([{ id: 'E3', severity: 'high', value_minor: 400, target: { tab: 'leakage', kind: 'not_received', ref: 'shift:SH2' } }]);
    const z = dayDoc({ date: FRI });
    z.sums.leaks.not_received.value_minor = 0;
    expect(rulesOf(z).rows).toEqual([]);
  });

  it('[07 T7] not received after close only (no shift amount) → ref null', () => {
    const d = dayDoc({ date: FRI });
    d.sums.leaks.not_received.value_minor = 1;
    expect(rulesOf(d).rows[0]!.target).toEqual({ tab: 'leakage', kind: 'not_received', ref: null });
  });
});

describe('[07 T7] E4 — discounts vs the whole-day usual', () => {
  const pool = (values: number[]) =>
    ['2026-11-20', '2026-11-27', '2026-12-04'].slice(-values.length).map((date, i) => {
      const d = dayDoc({ date });
      d.sums.leaks.discount.value_minor = values[i]!;
      return d;
    });
  const today = (v: number) => {
    const d = dayDoc({ date: FRI });
    d.sums.leaks.discount.value_minor = v;
    return d;
  };

  it('[07 T7] fires at 1.5 × usual and Rs 1 000 (medium, target discount); not just below either', () => {
    const p = pool([100_000, 100_000]); // usual Rs 1 000
    expect(rulesOf(today(150_000), at(FRI, 23), OPTS, p).rows).toEqual([{ id: 'E4', severity: 'medium', value_minor: 150_000, target: { tab: 'leakage', kind: 'discount', ref: null }, usual_minor: 100_000 }]);
    expect(rulesOf(today(149_999), at(FRI, 23), OPTS, p).rows).toEqual([]);
    const small = pool([60_000, 60_000]); // 1.5 × = Rs 900, but Rs 1 000 is the floor
    expect(rulesOf(today(99_999), at(FRI, 23), OPTS, small).rows).toEqual([]);
    expect(ids(rulesOf(today(100_000), at(FRI, 23), OPTS, small).rows)).toEqual(['E4']);
  });

  it('[07 T7] the ratio is exact on the mean (no rounding drift)', () => {
    const p = pool([100_001, 100_000]); // mean 100 000.5 → 1.5 × = 150 000.75
    expect(rulesOf(today(150_000), at(FRI, 23), OPTS, p).rows).toEqual([]);
    expect(ids(rulesOf(today(150_001), at(FRI, 23), OPTS, p).rows)).toEqual(['E4']);
  });

  it('[07 T7] with fewer than 2 baseline dates E4 never fires', () => {
    expect(rulesOf(today(10_000_000), at(FRI, 23), OPTS, pool([1])).rows).toEqual([]);
  });
});

describe('[07 T7] E6 — reopen, or a void after the check printed (A2)', () => {
  it('[07 T7] any reopen fires (medium) and points at its newest evidence row', () => {
    const d = dayDoc({ date: FRI });
    d.sums.leaks.reopen = { ...d.sums.leaks.reopen, value_minor: 3_000, count: 1 };
    d.sums.evidence.reopen = [{ at: at(FRI, 14), ref: 'bill:B9', label: 'Table T4', value_minor: 3_000, requester_id: null, approver_id: null, reason_code: null }];
    expect(rulesOf(d).rows).toEqual([{ id: 'E6', kind: 'reopen', severity: 'medium', value_minor: 3_000, count: 1, target: { tab: 'leakage', kind: 'reopen', ref: 'bill:B9' } }]);
  });

  it('[07 T7] an after-print void fires and points at that row; a void not after print does not', () => {
    const d = dayDoc({ date: FRI });
    d.sums.leaks.void = { ...d.sums.leaks.void, value_minor: 2_000, count: 2, after_print_count: 1, after_print_minor: 1_200 };
    d.sums.evidence.void = [
      { at: at(FRI, 15), ref: 'line:L2', label: 'Tea × 1', value_minor: 800, requester_id: null, approver_id: null, reason_code: null, after_print: false },
      { at: at(FRI, 14), ref: 'line:L1', label: 'Tea × 1', value_minor: 1_200, requester_id: null, approver_id: null, reason_code: null, after_print: true },
    ];
    expect(rulesOf(d).rows).toEqual([{ id: 'E6', kind: 'void', severity: 'medium', value_minor: 1_200, count: 1, target: { tab: 'leakage', kind: 'void', ref: 'line:L1' } }]);
    d.sums.leaks.void.after_print_count = 0;
    d.sums.leaks.void.after_print_minor = 0;
    expect(rulesOf(d).rows).toEqual([]);
  });

  it('[07 T7] the 51st-newest void is after print: fires from after_print_count; ref null ("Older than the newest 50 rows")', () => {
    const d = dayDoc({ date: FRI });
    d.sums.leaks.void = { ...d.sums.leaks.void, value_minor: 51 * 100, count: 51, after_print_count: 1, after_print_minor: 100 };
    d.sums.evidence.void = Array.from({ length: 50 }, (_, i) => ({ at: at(FRI, 14) + i, ref: `line:L${i}`, label: 'Tea × 1', value_minor: 100, requester_id: null, approver_id: null, reason_code: null, after_print: false }));
    expect(rulesOf(d).rows).toEqual([{ id: 'E6', kind: 'void', severity: 'medium', value_minor: 100, count: 1, target: { tab: 'leakage', kind: 'void', ref: null } }]);
  });
});

describe('[07 T7] E7 — open too long, computed in compose (C-9)', () => {
  const withBill = (flag = 45) => {
    const d = open();
    d.live!.flag_minutes = flag;
    d.live!.open_bills = [{ kind: 'bill', ref: 'bill:B1', label: 'Table T4', opened_at: at(FRI, 14), due_minor: 4_000 }];
    return d;
  };

  it('[07 T7] fires at flag + 1 whole minute with no new events; not at flag minutes (05: open_minutes > flag)', () => {
    const d = withBill();
    expect(rulesOf(d, at(FRI, 14, 45) + 59_999).rows).toEqual([]);
    expect(rulesOf(d, at(FRI, 14, 46)).rows).toEqual([{ id: 'E7', severity: 'medium', value_minor: 4_000, target: { tab: 'home', kind: 'open_bills', ref: 'bill:B1' }, label: 'Table T4', opened_at: at(FRI, 14), minutes: 46 }]);
  });

  it('[07 T7] matches the X flagged list: floor((now − opened_at)/60 000) > flag_minutes per row', () => {
    const d = withBill(30);
    d.live!.open_bills.push({ kind: 'no_bill', ref: 'seating:S2', label: 'Table T5', opened_at: at(FRI, 14, 25), due_minor: 0 });
    const now = at(FRI, 14, 51);
    const xFlagged = d.live!.open_bills.filter((b) => Math.max(0, Math.floor((now - b.opened_at) / 60_000)) > 30).map((b) => b.ref);
    const e7 = rulesOf(d, now).rows.filter((r) => r.id === 'E7').map((r) => r.target.ref);
    expect(e7).toEqual(xFlagged);
    expect(e7).toEqual(['bill:B1']);
  });

  it('[07 T7] a hub 10 min behind → E7 fires at the same elapsed minute on hub and cloud (N-4)', () => {
    const d = withBill();
    const hubNow = at(FRI, 14, 46); // hub clock
    const cloudNow = hubNow + 10 * MIN; // the cloud is 10 min ahead of this hub
    const lastPushCloud = cloudNow - 40_000;
    const lastHubTime = hubNow - 40_000;
    const now = cloudComposeNow(lastHubTime, lastPushCloud, cloudNow);
    expect(rulesOf(d, now).rows).toEqual(rulesOf(d, hubNow).rows);
    expect(ids(rulesOf(d, cloudComposeNow(lastHubTime, lastPushCloud, cloudNow - 1)).rows)).toEqual([]);
  });
});

describe('[07 T7] E10 — fiscal refused (live)', () => {
  it('[07 T7] fires at rejected 1 (high, Home, no ref); pending alone does not fire', () => {
    const d = open();
    d.live!.fiscal = { pending: 3, acked: 10, rejected: 1 };
    expect(rulesOf(d).rows).toEqual([{ id: 'E10', severity: 'high', value_minor: 0, target: { tab: 'home', kind: null, ref: null }, rejected: 1, pending: 3 }]);
    d.live!.fiscal = { pending: 3, acked: 10, rejected: 0 };
    expect(rulesOf(d).rows).toEqual([]);
    d.live!.fiscal = null; // QA1 MINOR: no fiscal adapter
    expect(rulesOf(d).rows).toEqual([]);
  });
});

describe('[07 T7] E15′ — not live (cloud, hub clock C-10)', () => {
  const C = at(FRI, 15);
  const sync = (o: Partial<OwnerSyncFacts> = {}): OwnerSyncFacts => ({
    cloud_now: C,
    last_push_at: C - 30_000,
    last_hub_time: C - 30_000,
    open_business_day_id: 'TODAY',
    open_as_of: C - 30_000,
    hub_last_seen_at: C - 30_000,
    needs_reset: false, stale_hub_seen_at: null,
    ...o,
  });
  const e15 = (s: OwnerSyncFacts) => rulesOf(open(), C, { ...OPTS, sync: s }).rows.filter((r) => r.id === 'E15');

  it('[07 T7] a healthy hub with no events for 10 min does not fire (open_as_of = now on each heartbeat, C-1)', () => {
    expect(e15(sync())).toEqual([]);
  });

  it('[07 T7] push gap: fires above 3 min, not at 3 min', () => {
    expect(e15(sync({ last_push_at: C - 3 * MIN, hub_last_seen_at: C - 3 * MIN }))).toEqual([]);
    expect(e15(sync({ last_push_at: C - 3 * MIN - 1, hub_last_seen_at: C - 3 * MIN - 1 }))).toEqual([
      { id: 'E15', severity: 'high', value_minor: 0, target: { tab: 'home', kind: null, ref: null }, state: 'hub_offline' },
    ]);
  });

  it('[07 T7] as-of gap on the hub clock: fires above 5 min, not at 5 min; "Data delayed" while the hub is seen', () => {
    expect(e15(sync({ open_as_of: C - 30_000 - 5 * MIN }))).toEqual([]);
    expect(e15(sync({ open_as_of: C - 30_000 - 5 * MIN - 1 }))[0]).toMatchObject({ state: 'data_delayed' });
  });

  it('[07 T7] a hub clock 5 min behind does not fire (both as-of figures are hub clock)', () => {
    const skew = -5 * MIN;
    expect(e15(sync({ last_hub_time: C - 30_000 + skew, open_as_of: C - 30_000 + skew }))).toEqual([]);
  });

  it('[07 T7] no open session, or a view of another session → none', () => {
    expect(e15(sync({ open_business_day_id: null, last_push_at: C - HOUR }))).toEqual([]);
    expect(notLiveState(sync({ last_push_at: C - HOUR }), ['OTHER'])).toBeNull();
  });

  it('[Q07-47, v0.9.4 §3.6] needs_reset → E15′ "needs_reset", even while pushes are fresh and for a view without the open session', () => {
    expect(e15(sync({ needs_reset: true, stale_hub_seen_at: null }))).toEqual([
      { id: 'E15', severity: 'high', value_minor: 0, target: { tab: 'home', kind: null, ref: null }, state: 'needs_reset' },
    ]);
    expect(notLiveState(sync({ needs_reset: true, stale_hub_seen_at: null }), ['OTHER'])).toBe('needs_reset');
    expect(notLiveState(sync({ needs_reset: true, stale_hub_seen_at: null, open_business_day_id: null, last_push_at: C - HOUR }), [])).toBe('needs_reset');
  });

  it('[v0.9.6 §20 Q-2, owner 12-13] the current generation silent > 3 min and a lower generation pushed after its last push → "hub_replaced", on any view', () => {
    const quiet = { last_push_at: C - 3 * MIN - 1, stale_hub_seen_at: C - 3 * MIN };
    expect(e15(sync(quiet))[0]).toMatchObject({ state: 'hub_replaced' });
    expect(notLiveState(sync(quiet), ['OTHER'])).toBe('hub_replaced');
    expect(notLiveState(sync({ ...quiet, open_business_day_id: null }), [])).toBe('hub_replaced');
    // no 3-min window on the lower hub's push: the refused hub stops pushing (§7.2), its one push still counts
    expect(notLiveState(sync({ last_push_at: C - HOUR, stale_hub_seen_at: C - HOUR + 1 }), ['TODAY'])).toBe('hub_replaced');
    // the current generation pushed within 3 min → not this (the lower hub gets reset_required, nothing more)
    expect(notLiveState(sync({ stale_hub_seen_at: C - 1_000 }), ['TODAY'])).toBeNull();
    // the lower push came before the current one's last push (cleared by that push) → the usual E15′ states
    expect(notLiveState(sync({ last_push_at: C - 3 * MIN - 1, stale_hub_seen_at: C - 3 * MIN - 2 }), ['TODAY'])).toBe('data_delayed');
    expect(notLiveState(sync({ ...quiet, stale_hub_seen_at: null }), ['TODAY'])).toBe('data_delayed');
    // needs_reset wins
    expect(notLiveState(sync({ ...quiet, needs_reset: true }), ['TODAY'])).toBe('needs_reset');
  });

  it('[07 T7] the hub (no sync facts) never fires E15′; Home carries not_live outside the cap', () => {
    expect(composeOwnerView(mergeOwnerDays([open()]), [], NAMES, C, OPTS).home.not_live).toBeNull();
    expect(composeOwnerView(mergeOwnerDays([open()]), [], NAMES, C, { ...OPTS, sync: sync({ last_push_at: C - HOUR, hub_last_seen_at: null }) }).home.not_live).toBe('hub_offline');
  });
});

describe('[07 §3.6] order, cap and earlier hub', () => {
  const base: OwnerRuleInput = { now: at(FRI, 15), minor_per_unit: RS, cash: { shifts: [] }, leaks: null, evidence: null, live: null, discount_baseline: [], not_live: null };

  it('[07 §3.6] sorted by severity, then Rs', () => {
    const d = withShift(withShift(withShift(dayDoc({ date: FRI, closed: false, id: 'TODAY' }), 600 * RS, true, 0, 'SMALL'), 900 * RS, true, 0, 'MID'), 2_500 * RS, true, 0, 'BIG');
    d.live!.fiscal!.rejected = 1;
    const r = rulesOf(d).rows;
    expect(r.map((x) => [x.id, x.severity, x.value_minor])).toEqual([
      ['E1', 'high', 250_000],
      ['E10', 'high', 0],
      ['E1', 'medium', 90_000],
      ['E1', 'medium', 60_000],
    ]);
  });

  it('[07 §3.6 v0.9.5, Q07-43] compose returns at most 50 rows; total counts every condition', () => {
    const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ shift_id: `S${i}`, staff_id: 'A', opened_at: i, closed_at: null, expected_minor: 0, counted_minor: 0, variance_minor: (600 + i) * RS, state: null, reason_code: null, not_received_minor: 0 }));
    const r = evaluateRules({ ...base, cash: { shifts: mk(55) } });
    expect(RULES_ROWS_MAX).toBe(50);
    expect(r.rows).toHaveLength(50);
    expect(r.total).toBe(55);
    expect(r.more).toBe(5);
    expect(r.rows[0]!.value_minor).toBe(654 * RS);
    const s = evaluateRules({ ...base, cash: { shifts: mk(15) } });
    expect(s.rows).toHaveLength(15);
    expect(s.total).toBe(15);
    expect(s.more).toBe(0);
  });

  it('[07 §3.6] an earlier-hub session drops the live-only rules (E2, E7, E10) but keeps the doc rules', () => {
    const d = withShift(open(), 600 * RS);
    d.live!.to_verify = { count: 1, value_minor: 1, oldest_at: at(FRI, 9) };
    d.live!.fiscal!.rejected = 1;
    d.live!.open_bills = [{ kind: 'bill', ref: 'bill:B1', label: 'x', opened_at: at(FRI, 9), due_minor: 1 }];
    expect(ids(rulesOf(d).rows).sort()).toEqual(['E1', 'E10', 'E2', 'E7']);
    expect(ids(rulesOf(d, at(FRI, 15), { ...OPTS, earlier_hub: ['TODAY'] }).rows)).toEqual(['E1']);
  });
});

describe('[07 v0.9.12 O-2] owner backup alert (Foundation v1.21 F-2, D53: 30 h)', () => {
  const NOW = 1_766_000_000_000;
  it('is 30 h', () => {
    expect(BACKUP_ALERT_AGE_MS).toBe(30 * HOUR);
  });
  it('fires when either destination is older than 30 h; exactly 30 h is not older', () => {
    expect(backupAlert({ local: NOW - 30 * HOUR, usb: NOW - 30 * HOUR }, NOW)).toBe(false);
    expect(backupAlert({ local: NOW - 30 * HOUR - 1, usb: NOW - HOUR }, NOW)).toBe(true);
    expect(backupAlert({ local: NOW - HOUR, usb: NOW - 30 * HOUR - 1 }, NOW)).toBe(true);
    expect(backupAlert({ local: NOW - HOUR, usb: NOW - 2 * HOUR }, NOW)).toBe(false);
  });
  it('fires when a destination reported null (never had a good backup)', () => {
    expect(backupAlert({ local: null, usb: NOW }, NOW)).toBe(true);
    expect(backupAlert({ local: NOW, usb: null }, NOW)).toBe(true);
  });
  it('no alert when the hub never sent last_backup_at (an old hub)', () => {
    expect(backupAlert(null, NOW)).toBe(false);
  });
});
