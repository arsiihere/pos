import { lateMinutes } from './late.js';

// 03b v1.0.55 KR4-2, KR4-3, KR4-4 (owner 2027-01-01): THE place that says whether a dish is late and by how many
// minutes. The kitchen screen, the Pass, the waiter and the hub's alerts call these; nobody counts a dish's minutes on
// their own. A dish is late by its OWN time in the menu, counted from its Start (from its fire while nobody pressed
// Start), never by the order's plan.

const MINUTE_MS = 60_000;

export const DISH_LATE = Object.freeze({
  /** orange from this percent of its time (the branch's `dish_late_pct`), never sooner than `orange_min_ms` past it */
  orange_pct: 125,
  orange_min_ms: 2 * MINUTE_MS,
  /** the alert, never before the orange */
  alert_pct: 150,
  alert_min_ms: 3 * MINUTE_MS,
  /** Start not pressed this long after the fire */
  press_start_ms: 2 * MINUTE_MS,
});

export interface LateDish {
  stage: 'added' | 'cooking' | 'done' | 'served';
  fired_at: number | null;
  started_at: number | null;
  prep_ms: number;
  cook_ms: number;
  /** false = nothing to cook (a "Ready at once" station): "not served yet", never "cooking" */
  cooked: boolean;
  /** false = the screens give it no Start button (one-tap station, ready-made): never "Press Start" */
  start?: boolean;
  /** it waits for its weight ("Weigh first"): nothing runs yet, no due time */
  weigh?: boolean;
}

export interface DishLateNow {
  why: 'cooking' | 'not_served' | 'press_start';
  /** minutes past its own time; null = Start is missing but its time is not over */
  minutes: number | null;
  alert: boolean;
}

/** When the dish is due by its own time; null while it waits to be fired, when done, or with no time of its own. */
export function dishDue(d: LateDish): number | null {
  if (!(d.cook_ms > 0) || d.weigh === true) return null;
  if (d.stage === 'cooking' && d.started_at !== null) return d.started_at + d.cook_ms;
  if (d.stage === 'added' && d.fired_at !== null) return d.fired_at + d.prep_ms + d.cook_ms;
  return null;
}

/** The instants the dish turns orange and raises the alert; null when it has no due time. */
export function dishLateAt(d: LateDish, orange_pct: number = DISH_LATE.orange_pct): { orange: number; alert: number } | null {
  const due = dishDue(d);
  if (due === null) return null;
  const past = (pct: number, min: number) => due + Math.max((d.cook_ms * (pct - 100)) / 100, min);
  const orange = past(orange_pct, DISH_LATE.orange_min_ms);
  return { orange, alert: Math.max(orange, past(DISH_LATE.alert_pct, DISH_LATE.alert_min_ms)) };
}

export function dishLate(d: LateDish, now_ms: number, orange_pct?: number): DishLateNow | null {
  const lim = dishLateAt(d, orange_pct);
  if (lim === null) return null;
  const late = now_ms >= lim.orange;
  const minutes = late ? lateMinutes(now_ms, dishDue(d)!) : null;
  if (d.stage === 'added' && d.cooked && d.start !== false) return late || now_ms >= d.fired_at! + DISH_LATE.press_start_ms ? { why: 'press_start', minutes, alert: now_ms >= lim.alert } : null;
  return late ? { why: d.cooked ? 'cooking' : 'not_served', minutes, alert: now_ms >= lim.alert } : null;
}

/**
 * The order's one number: its latest dish's minutes (`index` = that dish). With no dish late, a promise that passed
 * counts only while a dish still waits to be fired (`index` null): a dish on the fire speaks for itself.
 */
export function orderLate(a: { dishes: readonly LateDish[]; promise_ms: number | null; now_ms: number; orange_pct?: number }): { minutes: number; index: number | null } | null {
  let out: { minutes: number; index: number | null } | null = null;
  a.dishes.forEach((d, index) => {
    const minutes = dishLate(d, a.now_ms, a.orange_pct)?.minutes ?? null;
    if (minutes !== null && (out === null || minutes > out.minutes)) out = { minutes, index };
  });
  if (out !== null || a.promise_ms === null || a.now_ms <= a.promise_ms) return out;
  return a.dishes.some((d) => d.stage === 'added' && d.fired_at === null) ? { minutes: lateMinutes(a.now_ms, a.promise_ms), index: null } : null;
}

/** KR4-2: a dish on the fire as the hub sends it to the waiter, who counts it live. `name` null = this hub does not hold it. */
export interface LateDishAt {
  order_item_id: string;
  name: string | null;
  due_ms: number;
  orange_ms: number;
}

/** What the hub sends of an order or a table: its dishes on the fire, and its promise while a dish still waits to be fired. */
export interface LateFacts {
  late_dishes: readonly LateDishAt[];
  late_queue_ms: number | null;
}

/** `orderLate`'s answer from the facts the hub sent: the latest dish by name, or the passed promise of a waiting dish. */
export function lateFromDishes(a: LateFacts & { now_ms: number }): { minutes: number; name: string | null } | null {
  let out: { minutes: number; name: string | null } | null = null;
  for (const d of a.late_dishes) {
    if (a.now_ms < d.orange_ms) continue;
    const minutes = lateMinutes(a.now_ms, d.due_ms);
    if (out === null || minutes > out.minutes) out = { minutes, name: d.name };
  }
  if (out !== null || a.late_queue_ms === null || a.now_ms <= a.late_queue_ms) return out;
  return { minutes: lateMinutes(a.now_ms, a.late_queue_ms), name: null };
}
