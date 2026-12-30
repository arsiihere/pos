import { UNRELIABLE_BELOW_BP } from '../inventory/sale-cost.js';
import { combineItemStatus, mergeOwnerDays, unionNames } from './merge.js';
import { evaluateRules, notLiveState, openBillAges } from './rules.js';
import {
  OWNER_HOURS_MAX,
  OWNER_LEAK_KINDS,
  type MergedOwnerDays,
  type OwnerBranchCard,
  type OwnerBranchesView,
  type OwnerComposeOptions,
  type OwnerItemStatus,
  type OwnerDateBaseline,
  type OwnerDayAnyVersion,
  type OwnerHomeView,
  type OwnerLeakKindView,
  type OwnerLeaksView,
  type OwnerNames,
  type OwnerSalesBills,
  type OwnerSalesView,
  type OwnerUsualAt,
  type OwnerView,
  type OwnerViewHead,
  type OwnerVoidEvidence,
  type OwnerVoidLeak,
} from './types.js';

// 07 v0.9.2 §3.6: compose. Pure: the hub and the cloud call it with the same docs, names, `now` and `earlier_hub` and get
// the same JSON (R5, T20). `now` is hub-clock time on both sides (N-4).

const MIN = 60_000;
/** G-8: the Yesterday card shows while the open session is < 60 min old or has < 10 bills. */
export const YESTERDAY_MAX_AGE_MS = 60 * MIN;
export const YESTERDAY_MAX_BILLS = 10;
/** OQ-4: the previous ≤ 4 same-weekday dates; fewer than 2 → "Not enough history yet". */
export const BASELINE_DATES_MAX = 4;
export const BASELINE_DATES_MIN = 2;

const roundHalfUp = (x: number): number => Math.floor(x + 0.5);

/** N-4: the cloud's hub-clock `now` = last_hub_time + (cloud now − last_push_at). */
export function cloudComposeNow(last_hub_time: number, last_push_at: number, cloud_now: number): number {
  return last_hub_time + (cloud_now - last_push_at);
}

// ---- Baseline -------------------------------------------------------------------------------------------------------

interface DateBaseline {
  baseline: OwnerDateBaseline;
  /** One merge per baseline date (ascending), only when n ≥ 2. */
  days: MergedOwnerDays[];
}

/** §3.6 OQ-4 / A7: the previous ≤ 4 dates before `date` with `weekday` whose sessions are all closed. */
export function baselineFor(date: string, weekday: number, pool: readonly OwnerDayAnyVersion[]): DateBaseline {
  const byDate = new Map<string, OwnerDayAnyVersion[]>();
  for (const d of pool) {
    if (d.meta.weekday !== weekday || d.meta.business_date >= date) continue;
    const list = byDate.get(d.meta.business_date) ?? [];
    list.push(d);
    byDate.set(d.meta.business_date, list);
  }
  const dates = [...byDate.keys()]
    .filter((k) => byDate.get(k)!.every((d) => d.meta.closed))
    .sort()
    .slice(-BASELINE_DATES_MAX);
  const baseline = { business_date: date, weekday, dates, n: dates.length };
  return { baseline, days: dates.length >= BASELINE_DATES_MIN ? dates.map((k) => mergeOwnerDays(byDate.get(k)!)) : [] };
}

/** Mean over the baseline days of `f`; null below 2 days or when any day lacks the figure. */
function meanOf(days: readonly MergedOwnerDays[], f: (m: MergedOwnerDays) => number | null): number | null {
  if (days.length < BASELINE_DATES_MIN) return null;
  let sum = 0;
  for (const d of days) {
    const v = f(d);
    if (v === null) return null;
    sum += v;
  }
  return roundHalfUp(sum / days.length);
}

const leakTotal = (m: MergedOwnerDays): number | null => (m.leaks === null ? null : OWNER_LEAK_KINDS.reduce((a, k) => a + m.leaks![k].value_minor, 0));

/** Usual per clock-hour index (mean over the baseline days); null below 2 days. */
function usualHours(days: readonly MergedOwnerDays[]): number[] | null {
  if (days.length < BASELINE_DATES_MIN || days.some((d) => d.money?.hours == null)) return null;
  const len = Math.max(0, ...days.map((d) => d.money!.hours!.length));
  return Array.from({ length: len }, (_, i) => roundHalfUp(days.reduce((a, d) => a + (d.money!.hours![i]?.sales_minor ?? 0), 0) / days.length));
}

/** §3.2 A3: local midnight of `date` as an instant. */
const day0 = (date: string, utc_offset_ms: number): number => Date.parse(`${date}T00:00:00Z`) - utc_offset_ms;

/** Local minutes since the business date's midnight (≥ 0; past midnight keeps counting: 24 h, 25 h, …). */
function localMinutes(now: number, date: string, utc_offset_ms: number): number {
  return Math.max(0, Math.floor((now - day0(date, utc_offset_ms)) / MIN));
}

/** §3.6 A3: Σ hours[0..H−1] + hours[H] × m / 60 of one day (h_over counts once H is past the last bucket). */
function salesByClock(hours: readonly OwnerSalesBills[], h_over: OwnerSalesBills, minutes: number): number {
  const H = Math.floor(minutes / 60);
  const m = minutes % 60;
  let s = 0;
  for (let i = 0; i < Math.min(H, hours.length); i++) s += hours[i]!.sales_minor;
  if (H < hours.length) s += (hours[H]!.sales_minor * m) / 60;
  if (H >= OWNER_HOURS_MAX) s += h_over.sales_minor;
  return s;
}

// ---- Views ----------------------------------------------------------------------------------------------------------

/** Q07-44: the data's time. The live open session's open_as_of (hub: its build time; cloud: open_as_of), else the
 *  latest close of the sessions shown; never `now`. */
function asOfOf(m: MergedOwnerDays, earlier: ReadonlySet<string>, opts: OwnerComposeOptions): number | null {
  if (liveOf(m, earlier) !== null) return opts.open_as_of ?? null;
  const closes = m.sessions.filter((s) => s.closed && s.closed_at !== null).map((s) => s.closed_at!);
  return closes.length > 0 ? Math.max(...closes) : null;
}

function head(m: MergedOwnerDays, names: OwnerNames, now: number, earlier: ReadonlySet<string>, opts: OwnerComposeOptions): OwnerViewHead {
  const ids = m.sessions.map((s) => s.business_day_id).filter((id) => earlier.has(id));
  const notLive = notLiveState(opts.sync, m.sessions.map((s) => s.business_day_id));
  return {
    branch_id: m.branch_id,
    dates: m.dates,
    sessions: m.sessions,
    now,
    as_of: asOfOf(m, earlier, opts),
    not_live_since: notLive !== null ? (opts.sync?.last_push_at ?? null) : null,
    not_live: notLive,
    utc_offset_ms: m.utc_offset_ms,
    earlier_hub: ids,
    not_closed_earlier_hub: m.sessions.filter((s) => earlier.has(s.business_day_id) && !s.closed).map((s) => s.business_day_id),
    names: unionNames([m.names, names]),
  };
}

/** `live` only from an open session that is not from an earlier hub (§3.6). */
function liveOf(m: MergedOwnerDays, earlier: ReadonlySet<string>): MergedOwnerDays['live'] {
  return m.open_business_day_id !== null && !earlier.has(m.open_business_day_id) ? m.live : null;
}

const weekdayOfDate = (m: MergedOwnerDays, date: string): number => m.sessions.find((s) => s.business_date === date)?.weekday ?? m.weekday;

function composeHome(m: MergedOwnerDays, pool: readonly OwnerDayAnyVersion[], names: OwnerNames, now: number, opts: OwnerComposeOptions, earlier: ReadonlySet<string>): OwnerHomeView {
  const date = m.dates[m.dates.length - 1]!;
  const live = liveOf(m, earlier);
  const open = live !== null;
  const { baseline, days: baselineDays } = baselineFor(date, weekdayOfDate(m, date), pool);
  // Q07-26: one session of a date with two is never compared with a whole usual date
  const days = opts.session_only !== undefined && opts.session_only.date_sessions > 1 ? [] : baselineDays;
  const minutes = localMinutes(now, date, m.utc_offset_ms);

  const at: OwnerUsualAt = open ? { kind: 'clock', label_minute: (Math.floor(minutes / 30) * 30) % 1440 } : { kind: 'whole_day' };
  const usual = open
    ? days.length >= 2 && days.every((d) => d.money?.hours != null)
      ? roundHalfUp(days.reduce((a, d) => a + salesByClock(d.money!.hours!, d.money!.h_over, minutes), 0) / days.length)
      : null
    : meanOf(days, (d) => d.money?.sales_minor ?? null);

  const not_live = notLiveState(opts.sync, m.sessions.map((s) => s.business_day_id));
  const rules = evaluateRules({
    now,
    minor_per_unit: opts.minor_per_unit,
    cash: m.cash,
    leaks: m.leaks,
    evidence: m.evidence,
    live,
    discount_baseline: discountBaseline(days),
    not_live,
  });
  const bills = openBillAges(live, now);

  return {
    ...head(m, names, now, earlier, opts),
    scope: opts.session_only === undefined ? 'date' : 'session',
    open,
    money: m.money,
    leak_total_minor: leakTotal(m),
    baseline: { weekday: baseline.weekday, dates: baseline.dates, n: baseline.n },
    sales_usual: { at, usual_minor: usual },
    leak_usual_minor: meanOf(days, leakTotal),
    so_far: m.money?.hours != null ? { hours: m.money.hours, usual_hours: usualHours(days), now_hour: open ? Math.floor(minutes / 60) : null } : null,
    rules,
    open_now:
      live === null
        ? null
        : { due_minor: bills.reduce((a, b) => a + b.due_minor, 0), bills: bills.length, too_long: bills.filter((b) => b.too_long).length, fiscal: live.fiscal },
    open_bills: bills,
    yesterday: yesterdayOf(m, date, live, pool, now, opts),
  };
}

function discountBaseline(days: readonly MergedOwnerDays[]): number[] {
  return days.length >= 2 && days.every((d) => d.leaks !== null) ? days.map((d) => d.leaks!.discount.value_minor) : [];
}

/** G-8 / Q07-50: the previous business date (merged, its own weekday's usual), while the open session is new or quiet. */
function yesterdayOf(
  m: MergedOwnerDays,
  date: string,
  live: MergedOwnerDays['live'],
  pool: readonly OwnerDayAnyVersion[],
  now: number,
  opts: OwnerComposeOptions,
): OwnerHomeView['yesterday'] {
  const docs = (opts.previous_date ?? []).filter((d) => d.meta.business_date < date); // never a session of the date shown
  if (docs.length === 0 || live === null) return null;
  const openSession = m.sessions.find((s) => s.business_day_id === m.open_business_day_id)!;
  const young = now - openSession.opened_at < YESTERDAY_MAX_AGE_MS;
  const quiet = (m.money?.bills ?? 0) < YESTERDAY_MAX_BILLS;
  if (!young && !quiet) return null;
  const prevDate = docs.reduce((a, d) => (d.meta.business_date > a ? d.meta.business_date : a), docs[0]!.meta.business_date);
  const y = mergeOwnerDays(docs.filter((d) => d.meta.business_date === prevDate));
  const weekday = weekdayOfDate(y, prevDate);
  const { baseline, days } = baselineFor(prevDate, weekday, pool);
  const rules = evaluateRules({ now, minor_per_unit: opts.minor_per_unit, cash: y.cash, leaks: y.leaks, evidence: y.evidence, live: null, discount_baseline: discountBaseline(days), not_live: null });
  return {
    business_date: prevDate,
    weekday,
    sessions: y.sessions.map((s) => ({ business_day_id: s.business_day_id, z_no: s.z_no })),
    sales_minor: y.money?.sales_minor ?? null,
    bills: y.money?.bills ?? null,
    usual_minor: meanOf(days, (d) => d.money?.sales_minor ?? null),
    baseline: { weekday: baseline.weekday, dates: baseline.dates, n: baseline.n },
    leak_minor: leakTotal(y),
    rules_n: rules.total,
  };
}

/** Per date of the range: its own baseline (the same rule, each date's weekday). */
function dateBaselines(m: MergedOwnerDays, pool: readonly OwnerDayAnyVersion[]): DateBaseline[] {
  return m.dates.map((date) => baselineFor(date, weekdayOfDate(m, date), pool));
}

/** Σ over the dates of each date's whole-day mean; null when any date has no usual. */
function rangeUsual(per: readonly DateBaseline[], f: (d: MergedOwnerDays) => number | null): number | null {
  let s = 0;
  for (const p of per) {
    const v = meanOf(p.days, f);
    if (v === null) return null;
    s += v;
  }
  return s;
}

function composeSales(m: MergedOwnerDays, pool: readonly OwnerDayAnyVersion[], names: OwnerNames, now: number, earlier: ReadonlySet<string>, opts: OwnerComposeOptions): OwnerSalesView {
  const per = dateBaselines(m, pool);
  const one = m.dates.length === 1 ? per[0]! : null;
  const categories = new Map<string | null, { category_id: string | null; units: number; sales_minor: number; cost_minor: number; uncosted_units: number; status: OwnerItemStatus }>();
  for (const it of m.items ?? []) {
    const had = categories.get(it.category_id);
    const c = had ?? { category_id: it.category_id, units: 0, sales_minor: 0, cost_minor: 0, uncosted_units: 0, status: it.status };
    if (had !== undefined) c.status = combineItemStatus(c.status, it.status); // v0.9.6 Q07-1: costed only when every item is
    c.units += it.units;
    c.sales_minor += it.sales_minor;
    c.cost_minor += it.cost_minor;
    c.uncosted_units += it.uncosted_units;
    categories.set(it.category_id, c);
  }
  return {
    ...head(m, names, now, earlier, opts),
    money: m.money,
    by_hour:
      one !== null && m.money?.hours != null
        ? { hours: m.money.hours, h_over: m.money.h_over, usual_hours: usualHours(one.days), baseline: { weekday: one.baseline.weekday, dates: one.baseline.dates, n: one.baseline.n } }
        : null,
    by_date: (m.money?.by_date ?? []).map((row, i) => ({ ...row, usual_minor: meanOf(per[i]!.days, (d) => d.money?.sales_minor ?? null), baseline: per[i]!.baseline })),
    items: m.items,
    items_coverage: m.items_meta === null ? null : { coverage_bp: m.items_meta.coverage_bp, unreliable: m.items_meta.coverage_bp < UNRELIABLE_BELOW_BP },
    items_open_units: m.items_meta?.open_units ?? null,
    qr: m.qr,
    categories: m.items === null ? null : [...categories.values()],
  };
}

function composeLeaks(m: MergedOwnerDays, pool: readonly OwnerDayAnyVersion[], names: OwnerNames, now: number, earlier: ReadonlySet<string>, opts: OwnerComposeOptions): OwnerLeaksView {
  const per = dateBaselines(m, pool);
  const live = liveOf(m, earlier);
  const kinds: OwnerLeakKindView[] | null =
    m.leaks === null
      ? null
      : OWNER_LEAK_KINDS.map((kind) => {
          const l = m.leaks![kind] as OwnerVoidLeak;
          return {
            kind,
            ...l,
            usual_minor: rangeUsual(per, (d) => d.leaks?.[kind].value_minor ?? null),
            evidence: (m.evidence?.[kind] ?? []) as OwnerVoidEvidence[],
          };
        });
  return {
    ...head(m, names, now, earlier, opts),
    total_minor: leakTotal(m),
    total_usual_minor: rangeUsual(per, leakTotal),
    baselines: per.map((p) => p.baseline),
    kinds,
    cash: m.cash,
    to_verify: live?.to_verify ?? null,
    waste: m.waste,
  };
}

/**
 * §3.6, R5: `composeOwnerView(mergeOwnerDays(docs), baselineDocs, names, now, opts)`. `baselineDocs` is the pool the read
 * fetched (earlier dates); compose picks each date's ≤ 4 same-weekday closed dates from it. `now` is hub-clock time.
 */
export function composeOwnerView(
  merged: MergedOwnerDays,
  baselineDocs: readonly OwnerDayAnyVersion[],
  names: OwnerNames,
  now: number,
  opts: OwnerComposeOptions,
): OwnerView {
  const earlier = new Set(opts.earlier_hub);
  return {
    home: composeHome(merged, baselineDocs, names, now, opts, earlier),
    sales: composeSales(merged, baselineDocs, names, now, earlier, opts),
    leaks: composeLeaks(merged, baselineDocs, names, now, earlier, opts),
  };
}

// ---- All branches (§6.3, D22) --------------------------------------------------------------------------------------

/** One branch's card from its composed Home; `home` null when the branch has no session on the date. */
/** `synced` (v0.9.6 Q07-19): the cloud has had a push from the branch's hub (false → "Not synced yet"). v0.9.8 Q07-19: a
 *  branch with no day for what was asked has no date (business_date and baseline.weekday null), never an invented one. */
export function branchCard(branch_id: string, business_date: string | null, home: OwnerHomeView | null, weekday: number | null, synced = true): OwnerBranchCard {
  if (home === null) {
    return {
      branch_id,
      business_date,
      business_day_id: null,
      open: false,
      utc_offset_ms: null,
      as_of: null,
      not_live_since: null,
      sales_minor: null,
      sales_usual: { at: { kind: 'whole_day' }, usual_minor: null },
      baseline: { weekday, dates: [], n: 0 },
      leak_total_minor: null,
      rules_n: 0,
      not_live: null,
      earlier_hub: false,
      not_closed_earlier_hub: false,
      synced,
      last_push_at: null,
      backup_alert: false,
    };
  }
  if (business_date === null) throw new Error('branchCard: a card with a session has a date');
  return {
    branch_id,
    business_date,
    business_day_id: home.sessions[0]!.business_day_id,
    open: home.open,
    utc_offset_ms: home.utc_offset_ms,
    as_of: home.as_of,
    not_live_since: home.not_live_since,
    sales_minor: home.money?.sales_minor ?? null,
    sales_usual: home.sales_usual,
    baseline: home.baseline,
    leak_total_minor: home.leak_total_minor,
    rules_n: home.rules.total,
    not_live: home.not_live,
    earlier_hub: home.earlier_hub.length > 0,
    not_closed_earlier_hub: home.not_closed_earlier_hub.length > 0,
    synced,
    last_push_at: null,
    backup_alert: false,
  };
}

/** D22 combined total; no ranking (cards keep the caller's order). */
export function composeBranches(business_date: string | null, cards: readonly OwnerBranchCard[]): OwnerBranchesView {
  const withSession = cards.filter((c) => c.business_day_id !== null);
  const usualKnown = withSession.length > 0 && withSession.every((c) => c.sales_usual.usual_minor !== null);
  return {
    business_date,
    cards: [...cards],
    total: {
      sales_minor: cards.reduce((a, c) => a + (c.sales_minor ?? 0), 0),
      sales_usual_minor: usualKnown ? withSession.reduce((a, c) => a + c.sales_usual.usual_minor!, 0) : null,
      leak_total_minor: cards.reduce((a, c) => a + (c.leak_total_minor ?? 0), 0),
      rules_n: cards.reduce((a, c) => a + c.rules_n, 0),
    },
  };
}

