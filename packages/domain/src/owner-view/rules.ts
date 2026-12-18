import type {
  MergedOwnerDays,
  OwnerDay,
  OwnerNotLive,
  OwnerRuleRow,
  OwnerRules,
  OwnerSeverity,
  OwnerSyncFacts,
} from './types.js';

// 07 v0.9.2 §3.6 "Needs your eye": 8 rules (Y-5), constants until 07c (OQ-3). Every comparison with `now` is here, in
// compose, with hub-clock `now` (C-9, N-4). Money thresholds are whole currency units × `minor_per_unit`.

const MIN = 60_000;

/** E1: a counted shift's difference ≥ Rs 500; high at ≥ Rs 2 000. */
export const E1_DIFF_UNITS = 500;
export const E1_HIGH_UNITS = 2_000;
/** E2: high when the oldest payment to verify is more than 2 h old. */
export const E2_HIGH_AGE_MS = 120 * MIN;
/** E4: discounts ≥ 1.5 × the whole-day usual and ≥ Rs 1 000. */
export const E4_RATIO = 1.5;
export const E4_MIN_UNITS = 1_000;
/** E15′: cloud now − last_push_at > 3 min, or last_hub_time − open_as_of > 5 min. */
export const E15_PUSH_GAP_MS = 3 * MIN;
export const E15_AS_OF_GAP_MS = 5 * MIN;
/** Compose returns at most 50 rows; Home shows 12 and "N more" expands in place (v0.9.5, Q07-43). */
export const RULES_ROWS_MAX = 50;

type Live = NonNullable<OwnerDay['live']>;

export interface OpenBillAge {
  kind: 'bill' | 'no_bill';
  ref: string;
  label: string;
  opened_at: number;
  due_minor: number;
  minutes: number;
  too_long: boolean;
}

/** E7 / 05's flag: `floor((now − opened_at) / 60 000) > flag_minutes`, computed with `now` (C-9). */
export function openBillAges(live: Live | null, now: number): OpenBillAge[] {
  if (live === null) return [];
  return live.open_bills.map((b) => {
    const minutes = Math.max(0, Math.floor((now - b.opened_at) / MIN)); // 05 open-bills.ts: the same formula
    return { ...b, minutes, too_long: minutes > live.flag_minutes };
  });
}

/** E15′ state, or null when live. Only for a branch with an open session that the view shows; v0.9.4 Q07-47: a branch
 *  whose hub needs a Reset is not live on any view (nothing it pushes is stored until the Reset). */
export function notLiveState(sync: OwnerSyncFacts | null | undefined, sessionIds: readonly string[]): OwnerNotLive {
  if (sync?.needs_reset === true) return 'needs_reset';
  // v0.9.6 Q-2 (owner 12-13): the current generation silent > 3 min and a lower-generation hub pushed after its last
  // push (a replaced or wrongly reset box; it gets reset_required and then stops pushing, §7.2). Branch-level like
  // needs_reset; the current generation's next push clears it.
  if (
    sync &&
    sync.stale_hub_seen_at !== null &&
    (sync.last_push_at === null || (sync.stale_hub_seen_at > sync.last_push_at && sync.cloud_now - sync.last_push_at > E15_PUSH_GAP_MS))
  )
    return 'hub_replaced';
  if (!sync || sync.open_business_day_id === null || !sessionIds.includes(sync.open_business_day_id)) return null;
  const pushLate = sync.last_push_at === null || sync.cloud_now - sync.last_push_at > E15_PUSH_GAP_MS;
  const asOfLate = sync.last_hub_time !== null && sync.open_as_of !== null && sync.last_hub_time - sync.open_as_of > E15_AS_OF_GAP_MS;
  if (!pushLate && !asOfLate) return null;
  const hubSeen = sync.hub_last_seen_at !== null && sync.cloud_now - sync.hub_last_seen_at <= E15_PUSH_GAP_MS;
  return hubSeen ? 'data_delayed' : 'hub_offline';
}

/** 07 v0.9.12 O-2 (Foundation v1.21 F-2, D53; owner 2026-12-18: was 24 h): the owner backup alert's age. */
export const BACKUP_ALERT_AGE_MS = 30 * 60 * MIN;

/** The heartbeat's `meta.last_backup_at`: hub-clock ms of the newest good backup per destination, null when none. */
export interface OwnerLastBackupAt {
  local: number | null;
  usb: number | null;
}

/** 07 v0.9.12 O-2: the branch card's backup alert. Either destination older than 30 h, or one that reported null, fires
 *  it; the next heartbeat with both fresh clears it. `last` null = the hub never sent it (an old hub): no alert. `now`
 *  is hub-clock time (N-4), as every other comparison with now. */
export function backupAlert(last: OwnerLastBackupAt | null, now: number): boolean {
  if (last === null) return false;
  return [last.local, last.usb].some((at) => at === null || now - at > BACKUP_ALERT_AGE_MS);
}

export interface OwnerRuleInput {
  now: number;
  minor_per_unit: number;
  cash: MergedOwnerDays['cash'];
  leaks: MergedOwnerDays['leaks'];
  evidence: MergedOwnerDays['evidence'];
  /** Already null for an earlier-hub session (live-only rules then never fire). */
  live: Live | null;
  /** E4: the baseline's whole-day discount values (one per date); fewer than 2 → no usual, E4 never fires. */
  discount_baseline: readonly number[];
  not_live: OwnerNotLive;
}

const SEVERITY_ORDER: Record<OwnerSeverity, number> = { high: 0, medium: 1 };
const ID_ORDER = ['E1', 'E2', 'E3', 'E4', 'E6', 'E7', 'E10', 'E15'];

export function evaluateRules(i: OwnerRuleInput): OwnerRules {
  const unit = i.minor_per_unit;
  const rows: OwnerRuleRow[] = [];

  // E1
  for (const s of i.cash?.shifts ?? []) {
    if (s.counted_minor === null || s.variance_minor === null) continue;
    const diff = Math.abs(s.variance_minor);
    if (diff < E1_DIFF_UNITS * unit) continue;
    rows.push({
      id: 'E1',
      severity: diff >= E1_HIGH_UNITS * unit ? 'high' : 'medium',
      value_minor: diff,
      target: { tab: 'leakage', kind: 'cash', ref: `shift:${s.shift_id}` },
      shift_id: s.shift_id,
      staff_id: s.staff_id,
      variance_minor: s.variance_minor,
    });
  }

  // E2 (live only)
  if (i.live !== null && i.live.to_verify.count > 0) {
    const tv = i.live.to_verify;
    rows.push({
      id: 'E2',
      severity: tv.oldest_at !== null && i.now - tv.oldest_at > E2_HIGH_AGE_MS ? 'high' : 'medium',
      value_minor: tv.value_minor,
      target: { tab: 'leakage', kind: 'to_verify', ref: null },
      count: tv.count,
      oldest_at: tv.oldest_at,
    });
  }

  // E3
  const nr = i.leaks?.not_received.value_minor ?? 0;
  if (nr > 0) {
    let largest: { shift_id: string; not_received_minor: number } | null = null;
    for (const s of i.cash?.shifts ?? []) if (s.not_received_minor > 0 && (largest === null || s.not_received_minor > largest.not_received_minor)) largest = s;
    rows.push({ id: 'E3', severity: 'high', value_minor: nr, target: { tab: 'leakage', kind: 'not_received', ref: largest ? `shift:${largest.shift_id}` : null } });
  }

  // E4
  if (i.leaks !== null && i.discount_baseline.length >= 2) {
    const value = i.leaks.discount.value_minor;
    const n = i.discount_baseline.length;
    const sum = i.discount_baseline.reduce((a, v) => a + v, 0);
    // value ≥ 1.5 × (sum / n), in integers: 2·value·n ≥ 3·sum.
    if (value >= E4_MIN_UNITS * unit && 2 * value * n >= E4_RATIO * 2 * sum) {
      rows.push({ id: 'E4', severity: 'medium', value_minor: value, target: { tab: 'leakage', kind: 'discount', ref: null }, usual_minor: Math.floor(sum / n + 0.5) });
    }
  }

  // E6
  if (i.leaks !== null) {
    const reopen = i.leaks.reopen;
    if (reopen.count > 0) {
      rows.push({ id: 'E6', kind: 'reopen', severity: 'medium', value_minor: reopen.value_minor, count: reopen.count, target: { tab: 'leakage', kind: 'reopen', ref: i.evidence?.reopen[0]?.ref ?? null } });
    }
    const v = i.leaks.void;
    if ((v.after_print_count ?? 0) > 0) {
      const row = i.evidence?.void.find((e) => e.after_print === true);
      rows.push({ id: 'E6', kind: 'void', severity: 'medium', value_minor: v.after_print_minor ?? 0, count: v.after_print_count!, target: { tab: 'leakage', kind: 'void', ref: row?.ref ?? null } });
    }
  }

  // E7 (live only)
  for (const b of openBillAges(i.live, i.now)) {
    if (!b.too_long) continue;
    rows.push({ id: 'E7', severity: 'medium', value_minor: b.due_minor, target: { tab: 'home', kind: 'open_bills', ref: b.ref }, label: b.label, opened_at: b.opened_at, minutes: b.minutes });
  }

  // E10 (live only)
  if (i.live !== null && i.live.fiscal !== null && i.live.fiscal.rejected > 0) {
    rows.push({ id: 'E10', severity: 'high', value_minor: 0, target: { tab: 'home', kind: null, ref: null }, rejected: i.live.fiscal.rejected, pending: i.live.fiscal.pending });
  }

  // E15′ (cloud)
  if (i.not_live !== null) rows.push({ id: 'E15', severity: 'high', value_minor: 0, target: { tab: 'home', kind: null, ref: null }, state: i.not_live });

  rows.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      b.value_minor - a.value_minor ||
      ID_ORDER.indexOf(a.id) - ID_ORDER.indexOf(b.id) ||
      ((a.target.ref ?? '') < (b.target.ref ?? '') ? -1 : (a.target.ref ?? '') > (b.target.ref ?? '') ? 1 : 0),
  );
  return { rows: rows.slice(0, RULES_ROWS_MAX), total: rows.length, more: Math.max(0, rows.length - RULES_ROWS_MAX) };
}
