import { pickable, type BoardDelivery } from './board-model';

// 12 v1.4 §8 Board; GAPS-board G-B17 (client-only): the picked bags are client state over one Q1 read. G-B18
// (client-only): the load check before Send — every picked number read out, "2 areas on one trip", a late ready bag
// still here ("Add D17"), and the change float of #2 `DispatchTrip.float_minor` (R-4: the hub checks the cap and the
// drawer shift; the refusals stay the guard). No address, phone or rider money (§3.11).

/** The float's ± step (the frames' "Change money 1,000" in steps of Rs 500). */
export const FLOAT_STEP_MINOR = 50_000;

const byPromise = (a: BoardDelivery, b: BoardDelivery) => a.promised_at - b.promised_at || (a.order_id < b.order_id ? -1 : 1);

export function toggle(sel: ReadonlySet<string>, all: readonly BoardDelivery[], order_id: string): Set<string> {
  const next = new Set(sel);
  if (next.has(order_id)) next.delete(order_id);
  else if (all.some((x) => x.order_id === order_id && pickable(x))) next.add(order_id);
  return next;
}

/** An area's Pick: every pickable bag of it, or none when they are all picked already. */
export function toggleArea(sel: ReadonlySet<string>, bags: readonly BoardDelivery[]): Set<string> {
  const ids = bags.filter(pickable).map((x) => x.order_id);
  const next = new Set(sel);
  const all = ids.length > 0 && ids.every((id) => next.has(id));
  for (const id of ids) {
    if (all) next.delete(id);
    else next.add(id);
  }
  return next;
}

/** After a refetch: keep only the ids still listed and pickable. */
export function prune(sel: ReadonlySet<string>, all: readonly BoardDelivery[]): Set<string> {
  const ok = new Set(all.filter(pickable).map((x) => x.order_id));
  return new Set([...sel].filter((id) => ok.has(id)));
}

export function picked(sel: ReadonlySet<string>, all: readonly BoardDelivery[]): { bags: BoardDelivery[]; to_collect_minor: number } {
  const bags = all.filter((x) => sel.has(x.order_id)).sort(byPromise);
  return { bags, to_collect_minor: bags.reduce((n, x) => n + x.cash_due_minor, 0) };
}

export interface LoadCheck {
  bags: BoardDelivery[];
  /** the trip's areas in bag order, each once */
  areas: string[];
  /** late, pickable bags left behind */
  lateLeft: BoardDelivery[];
  to_collect_minor: number;
  float_minor: number;
  brings_back_minor: number;
}

export function loadCheck(sel: ReadonlySet<string>, all: readonly BoardDelivery[], float_minor: number): LoadCheck {
  const p = picked(sel, all);
  const areas = [...new Set(p.bags.map((x) => x.area_name))];
  // ⚠️ 12 v1.6 (D-24): a delivery the kitchen dropped is never pushed as "late and still here" (it needs a look first)
  const lateLeft = all.filter((x) => !sel.has(x.order_id) && x.late && pickable(x) && x.kitchen_dropped === undefined).sort(byPromise);
  return { bags: p.bags, areas, lateLeft, to_collect_minor: p.to_collect_minor, float_minor, brings_back_minor: p.to_collect_minor + float_minor };
}

/** ⚠️ 12 v1.6 DR-3 (QA R3-03): the float hint on Send — Σ `change_minor` of the picked keys rounded up to Rs 500 (client
 *  only; the float stays the cashier's number, R-4). */
export function changeHint(sel: ReadonlySet<string>, all: readonly BoardDelivery[]): number {
  return Math.ceil(changeNeed(sel, all) / FLOAT_STEP_MINOR) * FLOAT_STEP_MINOR;
}

/** ⚠️ 12 v1.6 (QA R3-19 (4)): the customers' exact change need — the words say it ("Customers need Rs 8,480 change");
 *  only the stepper moves in Rs 500 steps. */
export function changeNeed(sel: ReadonlySet<string>, all: readonly BoardDelivery[]): number {
  return all.filter((x) => sel.has(x.order_id)).reduce((n, x) => n + Math.max(0, x.change_minor ?? 0), 0);
}

/** ⚠️ 12 v1.6 DR-3 (QA R3-03): the load check's change money starts at the hint, capped at `float_max_minor`. */
export function startFloat(hint_minor: number, max_minor: number | null): number {
  return max_minor === null ? hint_minor : Math.min(hint_minor, Math.floor(max_minor / FLOAT_STEP_MINOR) * FLOAT_STEP_MINOR);
}
