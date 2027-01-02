import { UNDO_DONE_MS, type LineDetail } from '@pos/domain';
import { KdsStationBody, StationPlanBody, type WsServerMessage } from '@pos/events';
import type { KdsNowLine, KdsSnapshot, KdsStore } from './contracts';
import { refundedAfterDay } from './refunded-day';

// 03b v1.0.8 §3.3, §6.14, §6.16, §6.17 (K1): the KDS store of the station this screen's session belongs to.
// - `catch_up` (sent on every (re)connect) replaces everything: Now rows from `kds_station.now`, details from both
//   catch-up parts, the Next plan from `station_plan`, and the arrival times are emptied.
// - Frames after it update it in arrival order: `kds_lines` fills details, `station_plan` replaces Next, line events
//   move rows (FireDispatched appends at the end, nothing reorders, Done is kept inside UNDO_DONE_MS, §3.3).
// - Q-49 (#76): a line event whose order_item_id the store does not hold (not a Now row, not in Next) is ignored —
//   except a paid FireDispatched for this station (03b v1.0.23 KQ1-3: a paid held round was never planned):
//   no row, no change, no listener call. A station-scoped frame for another station is ignored the same way.
// - Q-55: a line that arrives live gets `arrived_at` = the hub clock (`now()`) at frame receipt.

export type KdsStage = KdsNowLine['stage'];
export type KdsMark = KdsNowLine['mark'];

/** One Now row in append order; `detail` null = a placeholder until `kds_lines` brings it (§3.3). */
export interface KdsRow {
  order_item_id: string;
  order_id: string | null;
  stage: KdsStage;
  fired_at: number | null;
  started_at: number | null;
  mark: KdsMark;
  done_undone: boolean;
  /** hub-clock ms when this screen saw the Done (the client keeps the row for UNDO_DONE_MS) */
  done_at: number | null;
  detail: LineDetail | null;
  /**
   * 03b v1.0.11 §3.3 (STAB-5): set only on a view row that groups a split line's parts (`station/parts.ts`): the
   * store rows it stands for, in append order. Absent = the row is one line. The store never sets it.
   */
  parts?: readonly KdsRow[];
  /**
   * ⚠️ 03b v1.0.55 KR4-13: set only on a view row: units cooking and units of the same dish still waiting for their place
   * (not fired); the row's units are both, its `parts` (and so its Done) only the cooking ones.
   */
  split?: { cooking: number; waiting: number };
  /**
   * ⚠️ 03b v1.0.13 §3.3 (STAB-6): the line's batch load (EngineLine.load_id: from the catch-up, the plan line or the
   * FireDispatched); null / absent off a batch station. Keys the row per round.
   */
  load_id?: string | null;
  /**
   * ⚠️ 03b v1.0.14 §3.3 (STAB-7, m-6): the priority chip; `minutes_late` only from the engine view (catch-up or the
   * plan line that fired), null after a LinePrioritized frame alone ("Priority"). Start ends it. Absent / null = none.
   */
  priority?: RowPriority | null;
  /**
   * ⚠️ 03b v1.0.18 §3.3 (owner 2026-11-28, QA BUG-25): the engine-planned ready time (the line's group T) from the
   * catch-up's Now row or the plan line that fired; ⚠️ v1.0.55 KR4-2: the timer no longer reads it. Absent / null = an older hub.
   */
  planned_ready_ms?: number | null;
}

export type RowPriority = { minutes_late: number | null };

/** What K2–K5 render: the contract snapshot plus the ordered rows (placeholders included), Next and the notices. */
export interface KdsView extends KdsSnapshot {
  rows: readonly KdsRow[];
  /** the last `station_plan` of this station (Next = `frozen`, Later = the rest); null before one arrived */
  plan: StationPlanBody | null;
  /** §3.10 `station_notice { kind: 'archived' }` since the last catch-up */
  archived: { open_lines: number } | null;
  /**
   * ⚠️ 03b v1.0.14 §3.3 (m-6): planned lines a LinePrioritized frame named since the last `station_plan` (the chip
   * reads "Priority" until the next frame carries the engine's minutes). Absent = none.
   */
  flagged?: ReadonlySet<string>;
  /**
   * ⚠️ 03b v1.0.29 KQ14-1 (QA14-14 MAJOR): lines this station held that a return closed (ItemServed { reason:
   * 'refunded' }) — "Refunded · don't cook", until the cook taps OK. Absent = none.
   */
  refunded?: readonly RefundedNote[];
}

/** ⚠️ 03b v1.0.29 KQ14-1: one refunded line, named as its row was */
export interface RefundedNote {
  order_item_id: string;
  identifier: LineDetail['identifier'] | null;
  item_name: string | null;
  units: number | null;
  /** ⚠️ 03b v1.0.40 KQ23-5 (QA23-5): the line was Done when it was refunded — "don't serve · set aside", not "don't cook" */
  done: boolean;
  /** ⚠️ 03b v1.0.45 KR3-2: the line's station (the Pass card keeps the struck row under its heading); absent on the KDS */
  station_id?: string;
  /** ⚠️ 03b v1.0.45 KR3-2: the line's order (its card); absent on the KDS */
  order_id?: string;
}

export interface KdsStoreImpl extends KdsStore {
  snapshot(): KdsView;
  /** ⚠️ 03b v1.0.29 KQ14-1: OK on the "Refunded · don't cook" notice */
  dismissRefunded(): void;
  /** drops Done rows whose undo window has passed (display tick; no hub read) */
  prune(): void;
}

type Meta = Omit<KdsStationBody, 'now' | 'details'>;

const EMPTY: KdsView = { station: null, details: new Map(), arrived_at: new Map(), rows: [], plan: null, archived: null, flagged: new Set() };

type PlanLine = StationPlanBody['lines'][number];
const rowPriority = (p: { minutes_late: number } | null | undefined): RowPriority | null => (p === undefined || p === null ? null : { minutes_late: p.minutes_late });

/**
 * ⚠️ 03b v1.0.14 §3.3 (re-review m-5; D17): Next rows already shown keep their places; a line that becomes visible (a
 * priority line too, even with an earlier fire) is appended at the bottom, in plan order. Hidden (Later) lines follow.
 */
function ordered(lines: readonly PlanLine[], shown: readonly string[]): { lines: PlanLine[]; shown: string[] } {
  const frozen = lines.filter((l) => l.frozen);
  const ids = new Set(frozen.map((l) => l.order_item_id));
  const kept = shown.filter((id) => ids.has(id));
  const added = frozen.map((l) => l.order_item_id).filter((id) => !kept.includes(id));
  const order = [...kept, ...added];
  const at = new Map(order.map((id, i) => [id, i]));
  return { lines: [...frozen.sort((a, b) => at.get(a.order_item_id)! - at.get(b.order_item_id)!), ...lines.filter((l) => !l.frozen)], shown: order };
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);

export function createKdsStore(deps: { stationId: string; now: () => number }): KdsStoreImpl {
  const own = deps.stationId;
  let meta: Meta | null = null;
  let rows: KdsRow[] = [];
  let details = new Map<string, LineDetail>();
  let arrived = new Map<string, number>();
  let plan: StationPlanBody | null = null;
  /**
   * The lines the last `station_plan` frame dropped. The hub sends a commit's `station_plan` (an after-commit hook)
   * before the commit's events, so a line that fires reaches the store first as "gone from the plan" and only then
   * as `FireDispatched` (or ItemStarted / ItemDone in the same commit). They stay held until the next plan frame.
   */
  let leaving = new Map<string, StationPlanBody['lines'][number]>();
  let archived: { open_lines: number } | null = null;
  /** ⚠️ 03b v1.0.14 §3.3: the Next rows in their on-screen order (m-5) and the planned ids flagged by LinePrioritized (m-6) */
  let shown: string[] = [];
  let flagged = new Set<string>();
  let refunded: RefundedNote[] = [];
  let view: KdsView = EMPTY;
  const listeners = new Set<() => void>();

  function changed(): void {
    view =
      meta === null
        ? EMPTY
        : {
            station: {
              ...meta,
              now: rows.flatMap((r) =>
                r.detail === null ? [] : [{ ...r.detail, stage: r.stage, fired_at: r.fired_at, started_at: r.started_at, mark: r.mark, done_undone: r.done_undone }],
              ),
              details: (plan?.lines ?? []).flatMap((l) => {
                const d = details.get(l.order_item_id);
                return l.frozen && d !== undefined ? [d] : [];
              }),
            },
            details: new Map(details),
            arrived_at: new Map(arrived),
            rows: [...rows],
            plan,
            archived,
            flagged: new Set(flagged),
            ...(refunded.length === 0 ? {} : { refunded: [...refunded] }),
          };
    for (const fn of [...listeners]) fn();
  }

  const rowOf = (id: string): KdsRow | undefined => rows.find((r) => r.order_item_id === id);
  const planned = (id: string) => plan?.lines.find((l) => l.order_item_id === id) ?? leaving.get(id);
  const held = (id: string): boolean => rowOf(id) !== undefined || planned(id) !== undefined;

  function replace(id: string, next: Partial<KdsRow>): void {
    rows = rows.map((r) => (r.order_item_id === id ? { ...r, ...next } : r));
  }

  function dropPlanned(ids: ReadonlySet<string>): void {
    for (const id of ids) {
      leaving.delete(id);
      flagged.delete(id);
    }
    if (plan !== null && plan.lines.some((l) => ids.has(l.order_item_id))) plan = { ...plan, lines: plan.lines.filter((l) => !ids.has(l.order_item_id)) };
  }

  function remove(ids: readonly string[]): boolean {
    const gone = new Set(ids.filter(held));
    if (gone.size === 0) return false;
    rows = rows.filter((r) => !gone.has(r.order_item_id));
    dropPlanned(gone);
    for (const id of gone) {
      details.delete(id);
      arrived.delete(id);
    }
    return true;
  }

  /** a planned line enters Now at the end (FireDispatched, or a start / done before its fire) */
  function enter(id: string, at: number, row: Partial<KdsRow>): void {
    const p = planned(id);
    rows = [
      ...rows,
      {
        order_item_id: id,
        order_id: p?.order_id ?? details.get(id)?.order_id ?? null,
        stage: 'added',
        fired_at: at,
        started_at: null,
        mark: p?.mark ?? null,
        done_undone: false,
        done_at: null,
        detail: details.get(id) ?? null,
        load_id: p?.load_id ?? null,
        priority: rowPriority(p?.priority) ?? (flagged.has(id) ? { minutes_late: null } : null),
        planned_ready_ms: p?.planned_ready_ms ?? null,
        ...row,
      },
    ];
    arrived.set(id, at);
    dropPlanned(new Set([id]));
  }

  function catchUp(state: Record<string, unknown>): boolean {
    const part = KdsStationBody.safeParse(state['kds_station']);
    if (!part.success || part.data.station_id !== own) return false;
    const { now, details: next, ...rest } = part.data;
    meta = rest;
    details = new Map();
    for (const d of next) details.set(d.order_item_id, d);
    rows = now.map(({ stage, fired_at, started_at, mark, done_undone, load_id, priority, planned_ready_ms, ...d }) => {
      details.set(d.order_item_id, d);
      return {
        order_item_id: d.order_item_id,
        order_id: d.order_id,
        stage,
        fired_at,
        started_at,
        mark,
        done_undone,
        done_at: null,
        detail: d,
        load_id: load_id ?? null,
        priority: rowPriority(priority),
        planned_ready_ms: planned_ready_ms ?? null,
      };
    });
    const plans = Array.isArray(state['station_plan']) ? (state['station_plan'] as unknown[]) : [];
    plan = null;
    for (const raw of plans) {
      const p = StationPlanBody.safeParse(raw);
      if (p.success && p.data.station_id === own) plan = p.data;
    }
    shown = [];
    flagged = new Set();
    if (plan !== null) {
      const next = ordered(plan.lines, shown);
      plan = { ...plan, lines: next.lines };
      shown = next.shown;
    }
    arrived = new Map();
    leaving = new Map();
    archived = null;
    // ⚠️ 03b v1.0.48 KQ28-5: a catch-up with the day not open ends the refunded notes (a close missed while offline)
    refunded = refundedAfterDay(refunded, { day_open: rest.day_open });
    return true;
  }

  /** one hub event; true when the store changed */
  function onEvent(type: string, p: Record<string, unknown>): boolean {
    if (meta === null) return false;
    const id = str(p['order_item_id']);
    const at = deps.now();
    switch (type) {
      case 'FireDispatched': {
        if (p['station_id'] !== own || !Array.isArray(p['order_item_ids'])) return false;
        // ⚠️ 03b v1.0.23 KQ1-3 (D1-3): a fire by the bill's Paid (`paid: true`) enters every listed line this screen does not
        // show yet, planned or not — a held round was never in a plan — marked PAID; any other fire only a planned line
        const isPaid = p['paid'] === true;
        const ids = (p['order_item_ids'] as unknown[]).flatMap((v) => (typeof v === 'string' && (isPaid || planned(v) !== undefined) && rowOf(v) === undefined ? [v] : []));
        // ⚠️ 03b v1.0.13 §3.3 (STAB-6): the fired load's name (FireDispatched.load_id fixes it, 03a §3.3)
        const load = str(p['load_id']);
        // ⚠️ 03b v1.0.35 KQ21-10 (QA21-10): the pay prompt's Send now (`at_pay`) is sent now, not paid yet
        const paid = isPaid ? { mark: p['at_pay'] === true ? ('pulled' as const) : ('paid' as const) } : {};
        for (const fired of ids) enter(fired, at, { ...(load === null ? {} : { load_id: load }), ...paid });
        return ids.length > 0;
      }
      case 'ItemStarted': {
        if (id === null || !held(id)) return false;
        const started_at = int(p['started_at']) ?? at;
        // ⚠️ 03b v1.0.13 §3.3 (STAB-7): Start ends priority (03a PR-4), so the chip goes
        if (rowOf(id) === undefined) enter(id, at, { stage: 'cooking', started_at, priority: null });
        else replace(id, { stage: 'cooking', started_at, priority: null });
        return true;
      }
      case 'ItemDone': {
        if (id === null || !held(id)) return false;
        // the hub's done_at (hub clock), so the kept Done ends with the hub's UndoDone window
        const done_at = int(p['done_at']) ?? at;
        if (rowOf(id) === undefined) enter(id, at, { stage: 'done', done_at });
        else replace(id, { stage: 'done', done_at });
        return true;
      }
      case 'ItemDoneUndone':
        if (id === null || rowOf(id) === undefined) return false;
        // ⚠️ 03b v1.0.23 KQ1-7 (D1-22): Undo keeps the real start (its Start, else when it reached the screen)
        replace(id, { stage: 'cooking', done_at: null, done_undone: true, started_at: rowOf(id)!.started_at ?? rowOf(id)!.fired_at });
        return true;
      case 'ItemRemoved':
      case 'ItemVoided': {
        if (id === null || !held(id)) return false;
        const units = int(p['units']);
        const live = details.get(id)?.units;
        // a partial removal / void keeps the row; kds_lines re-sends its live units (B3-3)
        if (units !== null && (live === undefined || units < live)) return false;
        return remove([id]);
      }
      case 'ItemServed': {
        if (!Array.isArray(p['order_item_ids'])) return false;
        const ids = (p['order_item_ids'] as unknown[]).flatMap((v) => (typeof v === 'string' ? [v] : []));
        // ⚠️ 03b v1.0.29 KQ14-1 (QA14-14): a refund's close — the held lines are named "Refunded · don't cook" first
        if (p['reason'] === 'refunded') {
          for (const id of ids.filter(held)) {
            const d = details.get(id) ?? rowOf(id)?.detail ?? null;
            refunded.push({ order_item_id: id, identifier: d?.identifier ?? null, item_name: d?.item_name ?? null, units: d?.units ?? null, done: rowOf(id)?.stage === 'done' });
          }
        }
        return remove(ids);
      }
      case 'ItemsTakenBack': {
        // 24 T-3: a dish given out while it was still cooking is on its station's screen again, with its old Start; its
        // details came just before (kds_lines). One that was done is the Pass's alone.
        let hit = false;
        for (const l of (Array.isArray(p['lines']) ? p['lines'] : []) as Array<{ order_item_id?: unknown; to?: unknown }>) {
          const back = str(l.order_item_id);
          const d = back === null || l.to !== 'cooking' || rowOf(back) !== undefined ? undefined : details.get(back);
          if (d === undefined) continue;
          const started_at = d.taken_back?.started_at ?? at;
          enter(d.order_item_id, at, { stage: 'cooking', fired_at: started_at, started_at, done_undone: true });
          hit = true;
        }
        return hit;
      }
      case 'ItemsReleased': {
        // ⚠️ 03b v1.0.51 LF-1 (QA P1-38): "Hurry it" marks the rows on the screen now; a line in Next gets it with the next plan
        if (!Array.isArray(p['expedite'])) return false;
        let hit = false;
        for (const v of p['expedite'] as unknown[]) {
          const row = typeof v === 'string' ? rowOf(v) : undefined;
          if (row === undefined || row.mark === 'return' || row.mark === 'expedite') continue;
          replace(row.order_item_id, { mark: 'expedite' });
          hit = true;
        }
        return hit;
      }
      case 'LinePrioritized': {
        // ⚠️ 03b v1.0.14 §3.3, §6.17 (STAB-7, m-6): the chip at once, "Priority" without minutes (never from delay_ms);
        // the next station_plan carries the engine's minutes. An id this screen does not hold is ignored (Q-49).
        if (!Array.isArray(p['order_item_ids'])) return false;
        let hit = false;
        for (const v of p['order_item_ids'] as unknown[]) {
          if (typeof v !== 'string') continue;
          const row = rowOf(v);
          if (row !== undefined) {
            if (row.priority == null && row.stage === 'added') replace(v, { priority: { minutes_late: null } });
            hit = true;
          } else if (planned(v) !== undefined) {
            flagged.add(v);
            hit = true;
          }
        }
        return hit;
      }
      case 'BusinessDayOpened':
        meta = { ...meta, day_open: true };
        refunded = refundedAfterDay(refunded, { event: type }); // ⚠️ 03b v1.0.48 KQ28-5
        return true;
      case 'BusinessDayClosed':
        meta = { ...meta, day_open: false };
        refunded = refundedAfterDay(refunded, { event: type }); // ⚠️ 03b v1.0.48 KQ28-5
        return true;
      case 'LanesSet': {
        const lanes_on = int(p['lanes_on']);
        const lane_count = int(p['lane_count']);
        if (p['station_id'] !== own || lanes_on === null || lane_count === null) return false;
        meta = { ...meta, lanes: { lanes_on, lane_count } };
        return true;
      }
      case 'StationCapacitySet': {
        // §3.7 mirror: a manager capacity = custom; null = all lanes on; lane reasons wait for the LanesSet that follows
        if (p['station_id'] !== own) return false;
        if (p['capacity_override'] === null) meta = { ...meta, lanes: { lanes_on: meta.lanes.lane_count, lane_count: meta.lanes.lane_count } };
        else if (p['reason'] === 'manager') meta = { ...meta, lanes: { lanes_on: null, lane_count: meta.lanes.lane_count } };
        else return false;
        return true;
      }
      case 'StationScreenSet': {
        const sound_volume = int(p['sound_volume']);
        if (p['station_id'] !== own || sound_volume === null) return false;
        meta = { ...meta, sound_volume };
        return true;
      }
      default:
        return false;
    }
  }

  function apply(frame: WsServerMessage): boolean {
    switch (frame.type) {
      case 'catch_up':
        return catchUp(frame.state);
      case 'event':
        return onEvent(frame.event.event_type, frame.event.payload);
      case 'kds_lines': {
        if (meta === null || frame.station_id !== own) return false;
        for (const d of frame.lines) {
          details.set(d.order_item_id, d);
          if (rowOf(d.order_item_id) !== undefined) replace(d.order_item_id, { detail: d, order_id: d.order_id });
        }
        return frame.lines.length > 0;
      }
      case 'station_plan': {
        if (meta === null || frame.station_id !== own) return false;
        const { station_id, as_of_seq, lines } = frame;
        const body = { station_id, as_of_seq, lines };
        const inNow = new Set(rows.map((r) => r.order_item_id));
        const kept = new Set(body.lines.map((l) => l.order_item_id));
        leaving = new Map((plan?.lines ?? []).filter((l) => !kept.has(l.order_item_id) && !inNow.has(l.order_item_id)).map((l) => [l.order_item_id, l]));
        // ⚠️ 03b v1.0.14 §3.3 (m-6): the plan carries the engine's priority now; m-5: shown rows keep their places
        for (const id of kept) flagged.delete(id);
        const next = ordered(body.lines.filter((l) => !inNow.has(l.order_item_id)), shown);
        shown = next.shown;
        plan = { ...body, lines: next.lines };
        return true;
      }
      case 'station_notice':
        if (meta === null || frame.station_id !== own) return false;
        if (frame.kind === 'output') meta = { ...meta, has_printer: frame.has_printer };
        else archived = { open_lines: frame.open_lines };
        return true;
      default:
        return false;
    }
  }

  return {
    apply(frame) {
      if (apply(frame)) changed();
    },
    hold: (ids) => ids.filter(held),
    snapshot: () => view,
    // ⚠️ 03b v1.0.29 KQ14-1: OK on the "Refunded · don't cook" notice
    dismissRefunded() {
      if (refunded.length === 0) return;
      refunded = [];
      changed();
    },
    prune() {
      const now = deps.now();
      const gone = rows.filter((r) => r.stage === 'done' && r.done_at !== null && now - r.done_at >= UNDO_DONE_MS).map((r) => r.order_item_id);
      if (remove(gone)) changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
