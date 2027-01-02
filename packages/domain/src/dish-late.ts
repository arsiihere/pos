import { lateMinutes } from './late.js';
import { LATE_RULE_DEFAULTS, RULE_OFF, type LateRuleValues } from './rules.js';

// 03b v1.0.55 KR4-2, KR4-3, KR4-4 (owner 2027-01-01): THE place that says whether a dish is late and by how many
// minutes. The kitchen screen, the Pass, the waiter and the hub's alerts call these; nobody counts a dish's minutes on
// their own. A dish is late by its OWN time in the menu, counted from its Start (from its fire while nobody pressed
// Start), never by the order's plan.
// ⚠️ 23 v0.2 E-10, E-11: the limits are the dish's own (`rule`, six worked-out values); no number stands here.

const MINUTE_MS = 60_000;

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
  /** ⚠️ 23 E-11: its six late times, worked out by the hub; absent = the usual ones */
  rule?: LateRuleValues | undefined;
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

/** The instants the dish turns orange and raises the alert (null = the alert is off); null when it has no due time. */
export function dishLateAt(d: LateDish): { orange: number; alert: number | null } | null {
  const due = dishDue(d);
  if (due === null) return null;
  const rule = d.rule ?? LATE_RULE_DEFAULTS;
  const past = (pct: number, min: number) => due + Math.max((d.cook_ms * (pct - 100)) / 100, min * MINUTE_MS);
  const orange = past(rule.orange_pct, rule.orange_min);
  return { orange, alert: rule.alert_pct === RULE_OFF ? null : Math.max(orange, past(rule.alert_pct, rule.alert_min)) };
}

/** 23 E-10: the instant a fired dish with its Start not pressed turns orange for that alone; null = switched off. */
export function pressStartAt(fired_at: number, rule: LateRuleValues = LATE_RULE_DEFAULTS): number | null {
  return rule.press_start_min === RULE_OFF ? null : fired_at + rule.press_start_min * MINUTE_MS;
}

/** 03b KR4-10: a ready dish not taken: the minutes it stands, and whether they are orange (never when switched off). */
export function standsNow(done_at: number, now_ms: number, rule: LateRuleValues = LATE_RULE_DEFAULTS): { minutes: number; orange: boolean } {
  const minutes = Math.max(0, Math.floor((now_ms - done_at) / MINUTE_MS));
  return { minutes, orange: rule.stands_min !== RULE_OFF && minutes >= rule.stands_min };
}

export function dishLate(d: LateDish, now_ms: number): DishLateNow | null {
  const lim = dishLateAt(d);
  if (lim === null) return null;
  const late = now_ms >= lim.orange;
  const minutes = late ? lateMinutes(now_ms, dishDue(d)!) : null;
  const alert = lim.alert !== null && now_ms >= lim.alert;
  if (d.stage === 'added' && d.cooked && d.start !== false) {
    const press = pressStartAt(d.fired_at!, d.rule);
    return late || (press !== null && now_ms >= press) ? { why: 'press_start', minutes, alert } : null;
  }
  return late ? { why: d.cooked ? 'cooking' : 'not_served', minutes, alert } : null;
}

/**
 * The order's one number: its latest dish's minutes (`index` = that dish). With no dish late, a promise that passed
 * counts only while a dish still waits to be fired (`index` null): a dish on the fire speaks for itself.
 */
export function orderLate(a: { dishes: readonly LateDish[]; promise_ms: number | null; now_ms: number }): { minutes: number; index: number | null } | null {
  let out: { minutes: number; index: number | null } | null = null;
  a.dishes.forEach((d, index) => {
    const minutes = dishLate(d, a.now_ms)?.minutes ?? null;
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
