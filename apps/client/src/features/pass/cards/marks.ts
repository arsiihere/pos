import { DISH_LATE, dishLate as lateNow, orderLate, UNDO_DONE_MS, type DishLateNow, type LateDish } from '@pos/domain';
import type { LineTag } from '../../kds/slots';
import type { PointLine, PointOrder, PointStation } from '../contracts';
import { orderTypeOf } from '../order-filter';
import { notCollectedMin } from './readiness';

// ⚠️ 03b v1.0.45 KR3-1, KR3-2, KR3-5 (Pass redesign round 3, part 1): the ONE place that decides what a Pass dish row
// shows (its state icon, its tone, the one thing at its end) and the card's late state. Every Pass card row, head, foot
// and motion reads these; nothing else on the Pass decides a dish, print or late state.

/** The state icon at a row's start. */
export type RowIcon = 'ring' | 'flame' | 'tick' | 'refunded';

/**
 * The one thing at a row's end (KR3-1 (3)): the action pills, the Undo, an icon (+ number), or nothing. ⚠️ owner ruling
 * 14 Dec 2026 (STAB-3 kept): `start` = a waiting line's Start AND Done (every station), `done` = a cooking line's Done.
 */
export type RowEnd =
  | { kind: 'start'; next?: { at: number | null; due?: boolean }; warn?: string; prio?: true }
  | { kind: 'done'; warn?: string; prio?: true; /** ⚠️ 03b v1.0.48 KQ28-6: a counter line's Done reads "Ready" */ ready?: true }
  | { kind: 'undo'; left_ms: number; warn?: string }
  | { kind: 'not_printed'; title: string }
  | { kind: 'next_round'; at: number | null; due?: boolean }
  /** ⚠️ 03b v1.0.55 KR4-10: done, not handed over — the minutes it stands, orange from `STANDS_ORANGE_MIN` */
  | { kind: 'stands'; minutes: number; orange: boolean }
  | { kind: 'priority' }
  | { kind: 'none' };

export interface RowView {
  icon: RowIcon;
  /** the icon's colour: muted ink, amber (cooking), green (the whole card ready), red (refunded) */
  tone: 'mute' | 'amber' | 'ok' | 'danger';
  /** the name is muted (done, handed over, refunded) */
  muted: boolean;
  /** the name is struck through (refunded) */
  struck: boolean;
  /** ⚠️ 03b v1.0.46 KR3-18: the row's dish late state (`dishLate`): a soft orange row when cooking long or due now */
  late: DishLate;
  /** ⚠️ 03b v1.0.55 KR4-2 … KR4-4: what the late dish says under its name ("8 min late", "Press Start", "not served yet") */
  say: DishLateNow | null;
  end: RowEnd;
}

export interface RowCtx {
  /** the line's station: null when the point does not list it */
  station: Pick<PointStation, 'screenless' | 'dark' | 'ready_at_once'> | null;
  /** every tick of the card turns green together when the whole card is ready (bagState ready / sent) */
  cardReady: boolean;
  /** this person may run the Pass (no actions without it) */
  canRun: boolean;
  /** 03c's tags for the line (lineTags) */
  tags: readonly LineTag[];
  /** hub ms of this tablet's latest own Done among the row's parts (for its Undo), or null */
  ownDoneAt: number | null;
  nowMs: number;
  /** ⚠️ 03b v1.0.46 KR3-18: the branch's `dish_late_pct` (default 125); absent = the default */
  latePct?: number;
  /** ⚠️ KR4-2: the parts of a merged row (the row says its latest part); absent = the line alone */
  parts?: readonly PointLine[];
  /** ⚠️ KR4-4: the line's station has no Start to press (one tap) */
  oneTap?: boolean;
  /** ⚠️ KR3-18: a line not fired: its fire time from the station plan (`station_plan.lines[].fire_ms`), or null / absent */
  dueAt?: number | null;
}

/**
 * A station the Pass cooks for: no screen, or its screen is offline (KR3-6: the strip, the red heading). ⚠️ owner ruling
 * 14 Dec 2026: the pills no longer depend on it — the Pass can Start and Done any dish of any station (STAB-3).
 */
export function passStarts(station: RowCtx['station']): boolean {
  return station !== null && (station.screenless === true || station.dark);
}

// ------------------------------------------------------------------------------------------------ the dish late state

/** ⚠️ 03b v1.0.55 KR4-3: the default of `dish_late_pct` (a dish turns orange at 1.25 × its own time) */
export const DISH_LATE_PCT_DEFAULT: number = DISH_LATE.orange_pct;
/** ⚠️ KR4-10: a ready dish not sent is orange from this many minutes */
export const STANDS_ORANGE_MIN = 5;

type LateLine = Pick<PointLine, 'stage' | 'handed_over' | 'started_at' | 'fired_at' | 'cook_ms' | 'prep_ms'> & Partial<Pick<PointLine, 'from_stock' | 'weight_pending'>>;

/** ⚠️ KR4-2: the line as `@pos/domain` counts it (the one place of a dish's minutes). */
export function lateDishOf(line: LateLine, counter = false, oneTap = false): LateDish {
  return { stage: line.handed_over ? 'served' : line.stage, fired_at: line.fired_at ?? null, started_at: line.started_at ?? null, prep_ms: line.prep_ms, cook_ms: line.cook_ms, cooked: !counter, start: !oneTap && line.from_stock !== true, weigh: line.weight_pending === true };
}

/**
 * ⚠️ KR3-18, KR4-2: a row's late state — `dish` (late by its own time, or its Start not pressed: `now`), `due_now` (a line
 * not fired whose fire time has come: orange ⏲ + one-tap Start), `next` (not fired, its fire time ahead), or null.
 */
export type DishLate = { kind: 'dish'; now: DishLateNow } | { kind: 'due_now'; at: number } | { kind: 'next'; at: number } | null;

/** ⚠️ KR3-18: THE late state of a row — read by the row (`rowView`) and the motion / buzz, nothing else. */
export function dishLate(
  line: LateLine,
  ctx: { nowMs: number; latePct?: number | undefined; dueAt?: number | null | undefined; counter?: boolean; /** KR4-4: its station has no Start (one tap) */ oneTap?: boolean | undefined },
): DishLate {
  if (line.handed_over) return null;
  const now = lateNow(lateDishOf(line, ctx.counter, ctx.oneTap), ctx.nowMs, ctx.latePct);
  if (now !== null) return { kind: 'dish', now };
  if (line.stage === 'added' && line.fired_at === null && ctx.dueAt != null) {
    return ctx.nowMs >= ctx.dueAt ? { kind: 'due_now', at: ctx.dueAt } : { kind: 'next', at: ctx.dueAt };
  }
  return null;
}

/** ⚠️ KR3-1: the dish row, from the line and its context. */
export function rowView(line: PointLine, ctx: RowCtx): RowView {
  const done = line.handed_over || line.stage === 'done';
  // ⚠️ 03b v1.0.48 KQ28-6 (owner ruling 17): a counter line has nothing to cook — a ring until Ready, never the flame
  const cooks = line.stage === 'cooking' && ctx.station?.ready_at_once !== true;
  const icon: RowIcon = done ? 'tick' : cooks ? 'flame' : 'ring';
  const tone = done ? (ctx.cardReady ? 'ok' : 'mute') : cooks ? 'amber' : 'mute';
  const late = (ctx.parts ?? [line])
    .map((p) => dishLate(p, { nowMs: ctx.nowMs, latePct: ctx.latePct, dueAt: ctx.dueAt, counter: ctx.station?.ready_at_once === true, oneTap: ctx.oneTap }))
    .reduce((a, b) => (b?.kind === 'dish' && (a?.kind !== 'dish' || (b.now.minutes ?? -1) > (a.now.minutes ?? -1)) ? b : (a ?? b)), null as DishLate);
  return { icon, tone, muted: done, struck: false, late, say: late?.kind === 'dish' ? late.now : null, end: rowEnd(line, ctx, late) };
}

/** ⚠️ KR3-2: a refunded line kept on its card until the dock's notice is dismissed. */
/**
 * ⚠️ 03b v1.0.45 KR3-15 (design `Final`: "Chicken Karahi · Half"): a dish name as every Pass row shows it — the menu's
 * " — " between the dish and its size reads " · ". The one function for the card rows (`LineRow`, the refunded and the
 * counter rows); the menu data and other screens are unchanged.
 */
export function dishName(name: string | null): string {
  return (name ?? '').replace(/\s+—\s+/g, ' · ');
}

export function refundedRow(): RowView {
  return { icon: 'refunded', tone: 'danger', muted: true, struck: true, late: null, say: null, end: { kind: 'none' } };
}

function rowEnd(line: PointLine, ctx: RowCtx, late: DishLate): RowEnd {
  const notFired = line.stage === 'added' && line.fired_at === null;
  // KR3-2: printed / prints later / no ticket = no mark; the warning tag = the orange printer-with-slash — beside a pill
  // too (the cook may not know about the dish: never hidden by the Start / Done / Undo)
  const warn = ctx.tags.find((tag) => tag.key === 'not_printed');
  const w = warn === undefined ? {} : { warn: warn.label };
  // STAB-7 (m-6), ⚠️ v1.0.55 KR4-2: a priority line says so; its forecast minutes are no minutes late and are not shown
  const prio = !line.handed_over && line.stage !== 'done' && line.priority != null;
  const pw = prio ? { ...w, prio: true as const } : w;
  // ⚠️ 03b v1.0.46 KR3-18: a line not fired shows its fire time ("⏲ 8:00"), orange once it is due
  const next = late?.kind === 'next' ? { at: late.at } : late?.kind === 'due_now' ? { at: late.at, due: true } : { at: null };
  // ⚠️ 03b v1.0.48 KQ28-1 / KQ28-6 (QA27 #28, owner ruling 17): a "Ready at once" station's line never shows a Start; it
  // is started at its fire (03a v1.2.24 LN-10) and shows ONE pill, Ready (its Done), then Undo as any Done
  const counter = ctx.station?.ready_at_once === true;
  if (ctx.canRun && !line.handed_over) {
    if (line.stage === 'cooking') return counter ? { kind: 'done', ready: true, ...pw } : { kind: 'done', ...pw };
    // ⚠️ owner ruling 14 Dec 2026 (KR3-1, STAB-3): every station — Start and Done on a waiting line
    if (line.stage === 'added' && !counter) return notFired ? { kind: 'start', next, ...pw } : { kind: 'start', ...pw };
    if (line.stage === 'done' && ctx.ownDoneAt !== null) {
      const left = UNDO_DONE_MS - (ctx.nowMs - ctx.ownDoneAt);
      if (left >= 0) return { kind: 'undo', left_ms: left, ...w };
    }
  }
  if (warn !== undefined) return { kind: 'not_printed', title: warn.label };
  // ⚠️ KR3-18: the fire time from the station plan (the icon alone without one)
  if (notFired) return next.due === true ? { kind: 'next_round', at: next.at, due: true } : { kind: 'next_round', at: next.at };
  if (prio) return { kind: 'priority' };
  if (line.stage === 'done' && !line.handed_over && line.done_at != null) {
    const minutes = Math.floor((ctx.nowMs - line.done_at) / 60_000);
    return { kind: 'stands', minutes: Math.max(0, minutes), orange: minutes >= STANDS_ORANGE_MIN };
  }
  return { kind: 'none' };
}

// ------------------------------------------------------------------------------------------------ the card's late state

/** ⚠️ KR3-5: b = order late (past its ready-by, still cooking), c = ready and not collected past the ready window. */
export type CardLate = { kind: 'order'; minutes: number; /** ⚠️ v1.0.55 KR4-2: the latest dish; null = a promise passed while it still waits to start */ name: string | null } | { kind: 'waiting'; minutes: number } | null;

export interface LateCtx {
  nowMs: number;
  /** the bag's state (bags.ts bagState): ready / sent = every open line done */
  state: 'none' | 'cooking' | 'hold' | 'ready' | 'sent';
  /** the counter's promise / pickup for a takeaway bag when known (its latest), else null */
  promiseMs: number | null;
  /** the branch's ready window (engine_settings.ready_window_ms, hub default) — dine-in c */
  readyWindowMs: number;
  /** ⚠️ v1.0.55 KR4-3: the branch's `dish_late_pct`; absent = the default */
  latePct?: number;
  /** ⚠️ KR4-3: the "Ready at once" stations (their dishes are not cooked) */
  counterStations?: ReadonlySet<string>;
}

/** ⚠️ KR3-5: the card's late state — the ONE function the card's edge / ground, its head ⏱, its foot ⏱ and the motion read. */
export function cardLate(orders: readonly PointOrder[], ctx: LateCtx): CardLate {
  const open = orders.filter((o) => o.lines.some((l) => !l.handed_over));
  if (open.length === 0) return null;
  if (ctx.state === 'ready' || ctx.state === 'sent') {
    // c · takeaway / parking: the hub's R8 pair, every open order past it (the shortest wait)
    if (orderTypeOf(open[0]!) !== 'dine_in') {
      let min: number | null = null;
      for (const o of open) {
        const n = notCollectedMin(o, ctx.nowMs);
        if (n === null) return null;
        min = min === null ? n : Math.min(min, n);
      }
      return min === null ? null : { kind: 'waiting', minutes: min };
    }
    // c · dine-in: marked ready (an open Ready holding every open line) and not handed over past the window
    if (ctx.state !== 'sent') return null;
    const at = open.reduce<number | null>((n, o) => (o.ready === null ? n : n === null ? o.ready.at : Math.max(n, o.ready.at)), null);
    if (at === null || ctx.nowMs < at + ctx.readyWindowMs) return null;
    return { kind: 'waiting', minutes: Math.floor((ctx.nowMs - at) / 60_000) };
  }
  if (ctx.state === 'none') return null;
  // b · ⚠️ v1.0.55 KR4-1, KR4-2: as late as its latest dish, also while the others stand ready (HOLD)
  const lines = open.flatMap((o) => o.lines);
  const pickup = open.reduce<number | null>((n, o) => (o.pickup_at_ms == null ? n : Math.max(n ?? o.pickup_at_ms, o.pickup_at_ms)), null);
  const promise_ms = ctx.promiseMs === null && pickup === null ? null : Math.max(ctx.promiseMs ?? 0, pickup ?? 0);
  const late = orderLate({ dishes: lines.map((l) => lateDishOf(l, ctx.counterStations?.has(l.station_id))), promise_ms, now_ms: ctx.nowMs, ...(ctx.latePct === undefined ? {} : { orange_pct: ctx.latePct }) });
  return late === null ? null : { kind: 'order', minutes: late.minutes, name: late.index === null ? null : dishName(lines[late.index]!.item_name) };
}

/**
 * ⚠️ 12 v1.4 row P-2 (owner 10 Dec; 03b v1.0.49 P-2 Pass part): a delivery bag shows **PAID** (every member billed, the
 * order's `paid`) or **NOT PAID**. Display only — it never blocks Ready, hand-over or dispatch. Any other card: null (its
 * own " · Paid"). ⚠️ 12 v1.5 DR-8: a COD delivery not paid yet is **CASH AT DOOR** (the kitchen cooks it, the rider collects).
 */
export function deliveryPaidMark(order: PointOrder): 'paid' | 'not_paid' | 'cash_at_door' | null {
  if (order.identifier.kind !== 'delivery') return null;
  if (order.paid === true) return 'paid';
  return order.cod === true ? 'cash_at_door' : 'not_paid';
}
