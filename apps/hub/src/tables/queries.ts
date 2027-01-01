import { DomainError, type DeviceType, type LateFacts, type TableState } from '@pos/domain';
import { tableQrOf, type BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentDirectory } from '../auth/guards.js';
import type { StaffDirectory } from '../auth/staff-directory.js';
import { tileGuests, type TileGuest } from '../guest/tiles.js';
import { defineQuery, queryRegistry } from '../queries/registry.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { registerCatchUp, type CatchUpPart } from '../ws/catch-up.js';
import { floorOf, scopeCoversFloor } from './handover.js';
import { HELD_AFTER_SQL } from '../orders/exports.js';
import { tileMarksOf } from './tile-marks.js';
import { NOT_LATE } from '../orders/round-late.js';
import { counterReady, NO_TIMES, parseOrderFacts, passReady, tileTimes } from './tile-times.js';
import type { EngineState } from '@pos/engine';
import type { Clock } from '../lib/clock.js';
import { orderingOf } from './ordering.js';

// 02a v1.1.3 §6.17 table-map, §6.18 handover-candidates, catch-up part `tables` (the §6.17 builder for the
// socket's (staff, device)). Both queries are polled: countsAsActivity false (00 M59).

export const TABLE_MAP_DEVICE_TYPES: DeviceType[] = ['tablet', 'phone', 'cashier_kiosk'];

interface Person {
  staff_id: string;
  name: string | null;
}

export interface MapTile {
  table_id: string;
  name: string;
  seats: number | null;
  archived: boolean;
  state: TableState;
  seating_id: string | null;
  party_size: number | null;
  primary_table_id: string | null;
  joined_table_names: string[];
  holder: Person | null;
  assignee: Person | null;
  lock: (Person & { mine: boolean }) | null;
  /** ⚠️ 02a v1.1.25 DN-78 (QA17-7; additive, R29): a FREE table's "ordering" presence (a waiter on its order screen before the first send); null otherwise */
  ordering: (Person & { mine: boolean }) | null;
  opened_at: number | null;
  bill_requested_at: number | null;
  live_order_count: number;
  /** ⚠️ 02a v1.1.9 (05 row T-4): the open seating's bill was reopened; false on a free tile and with no registered reader */
  reopened: boolean;
  /** Unix ms of the open seating's check bill print; null on a free tile and with no registered reader */
  check_printed_at: number | null;
  /** ⚠️ 05 v1.0.68 QA11-9 (R11-9, additive): true = the printed check bill shows an old amount ("Old amount — print again"); absent otherwise */
  check_old?: true;
  /** ⚠️ 02a v1.1.20 DN-58 (QA14-14; additive, R29): paid and its bill returned in full — the tablet says "Refunded"; absent otherwise */
  refunded?: true;
  /** ⚠️ 02a v1.1.13 TQ1-3 (D1-2): units of the seating's unserved kitchen lines; 0 on a free tile */
  unserved_count: number;
  /** ⚠️ 02a v1.1.13 TQ1-3: paid (NEEDS_CLEANING) with food not yet served / handed over — "Paid · food coming" */
  food_pending: boolean;
  /** ⚠️ 02a v1.1.14 §6.17 DN-3: the earliest promise of the live, not held, not fully served orders (memory); null when none */
  next_promise_ms: number | null;
  /** ⚠️ 02a v1.1.14 DN-3 / 03b v1.0.24: lines in an open Ready at the Pass, not served (03b's tile-mark reader); 0 when none */
  ready_lines: number;
  /** ⚠️ 03b v1.0.26 KQ2-5: the live units (units − removed − voided) of those lines (03b's reader); 0 when none */
  ready_units: number;
  /** ⚠️ 02a v1.1.29 DN-86 (QA21-4; additive, R29): live units the Pass handed over, not served ("With you", 03b's reader); 0 when none */
  handed_units: number;
  /** ⚠️ 02a v1.1.29 DN-86 (QA21-4; additive, R29): live, not held rounds (any bill) with food still to cook (memory); 0 when none */
  cooking_rounds: number;
  /** ⚠️ 02a v1.1.20 DN-57 (QA14-13; additive, R29): live units of the seating's "Ready at once" counter lines done and
   *  unserved (drinks: never at the Pass, 03b KQ13-1) — the tile's "Drinks ready", never "Food ready"; 0 when none */
  counter_ready_units: number;
  /** ⚠️ 02a v1.1.31 DN-94 (QA23-1 MAJOR; additive, R29): the ids of the lines behind `handed_units` (03b's reader) and
   *  `counter_ready_units` (memory) — the sheet's "With you" / "Served all" / "Ready at the Pass" sort lines by them; [] on a free tile */
  handed_item_ids: string[];
  counter_item_ids: string[];
  /** ⚠️ 02a v1.1.14 DN-3: whole minutes the most-late in-flight line is past its promise (03a EQ1-1; memory); null when not late
   *  ⚠️ Changed by 03b v1.0.55 KR4-2: the latest dish by its own time, `lateFromDishes` of the two fields below at the read */
  late_min: number | null;
  /** ⚠️ 03b v1.0.55 KR4-2 (additive, R29): the seating's dishes on the fire (fired, not done, no held round), and the first
   *  promise of a round that still has a dish to fire — the client counts the minutes live with `@pos/domain` lateFromDishes */
  late_dishes: LateFacts['late_dishes'];
  late_queue_ms: number | null;
  /** ⚠️ 02a v1.1.17 DN-35 (QA2 D2-1; additive, R29): the smallest round promise among the seating's rounds with a line in flight; null when none */
  late_promise_ms: number | null;
  /** ⚠️ 02a v1.1.14 DN-3: live orders still held (02b S6b `orders.held = 1`, not billed); statement 3 */
  /** ⚠️ 02a v1.1.17 DN-32: every live not-held food order served and a held round waits ("Eating · Held") */
  held_only: boolean;
  /** ⚠️ 02a v1.1.17 DN-32: held rounds marked "naan after karahi" (02b v1.0.45 DN-B38) */
  naan_held_orders: number;
  held_orders: number;
  /** 02q §8.2 (additive): the last round a guest's phone sent, on the open bill; absent = none */
  guest?: TileGuest;
}

export interface TableMapBody {
  as_of_seq: number;
  floors: Array<{ floor_id: string; name: string | null; archived: boolean; zones: Array<{ zone_id: string | null; name: string | null; tables: MapTile[] }> }>;
}

interface SeatedRow {
  table_id: string;
  seating_id: string;
  primary_table_id: string;
  state: TableState;
  holder_staff_id: string;
  party_size: number | null;
  opened_at: number;
  bill_requested_at: number | null;
}

// 1: the open seatings with their tables, joined order (primary first)
const OPEN_SEATINGS = `SELECT st.table_id AS table_id, s.seating_id AS seating_id, s.primary_table_id AS primary_table_id,
       s.state AS state, s.holder_staff_id AS holder_staff_id, s.party_size AS party_size, s.opened_at AS opened_at,
       s.bill_requested_at AS bill_requested_at
  FROM seatings s
  JOIN seating_tables st ON st.seating_id = s.seating_id
 WHERE s.state <> 'CLOSED'
 ORDER BY s.seating_id, st.joined_at, st.table_id`;
// 2: the locks (one per open seating)
const LOCKS = `SELECT seating_id, staff_id, device_id FROM table_locks`;
// 3: live (not cancelled) order counts of the open seatings; ⚠️ 02a v1.1.13 TQ1-3 (D1-2): + the units of their
// unserved kitchen lines (bill-clean.ts UNSERVED_LINES' filter), same statement
// ⚠️ 02a v1.1.14 §6.17 (DN-3): + `held` (live orders with orders.held = 1 not billed: a round Paid fired keeps the flag,
// read as not held once billed, 02b S6b) and the live order ids (for the engine-memory numbers), same statement
// ⚠️ 02a v1.1.17 DN-32 (QA2 D2-7 / D2-8): + `naan_held` (held rounds whose OrderHeld says after: 'karahi', 02b v1.0.45
// DN-B38) and `unheld_unserved` (unserved food units of the not-held orders), same statement
// ⚠️ 02a v1.1.32 DN-98 (QA24-4): + `food_ids`, the ids of the not-held orders' live, unserved food lines (the sheet's
// `unservedFood` filter), same statement — the Food ready walk (`passReady`) reads them
const LIVE_ORDER_COUNTS = `SELECT so.seating_id AS seating_id, COUNT(*) AS n,
       COALESCE(SUM(CASE WHEN o.held = 1 AND o.billed_at IS NULL THEN 1 ELSE 0 END), 0) AS held,
       COALESCE(SUM(CASE WHEN o.held = 1 AND o.billed_at IS NULL AND ${HELD_AFTER_SQL} = 'karahi' THEN 1 ELSE 0 END), 0) AS naan_held,
       COALESCE(SUM(CASE WHEN o.held = 1 AND o.billed_at IS NULL THEN 0 ELSE (SELECT SUM(l.units - l.removed_units - l.voided_units) FROM order_lines l
                      WHERE l.order_id = so.order_id AND l.served_at IS NULL AND l.served_from_zone_id IS NULL
                        AND l.is_food = 1 AND l.line_kind <> 'deal' AND l.units - l.removed_units - l.voided_units > 0) END), 0) AS unheld_unserved,
       COALESCE(SUM(CASE WHEN o.held = 1 AND o.billed_at IS NULL THEN 0 ELSE EXISTS (SELECT 1 FROM order_lines l WHERE l.order_id = so.order_id
                      AND l.is_food = 1 AND l.line_kind <> 'deal' AND l.units - l.removed_units - l.voided_units > 0) END), 0) AS unheld_food,
       GROUP_CONCAT(so.order_id) AS order_ids,
       GROUP_CONCAT(so.order_id || '|' || COALESCE(o.ready_at_ms, '') || '|' || (CASE WHEN o.held = 1 AND o.billed_at IS NULL THEN 1 ELSE 0 END)
                    || '|' || (CASE WHEN o.billed_at IS NOT NULL THEN 1 ELSE 0 END)
                    || '|' || (CASE WHEN EXISTS (SELECT 1 FROM order_lines l WHERE l.order_id = so.order_id AND l.served_at IS NULL AND l.served_from_zone_id IS NULL
                                                   AND l.is_food = 1 AND l.line_kind <> 'deal' AND l.units - l.removed_units - l.voided_units > 0) THEN 1 ELSE 0 END)) AS order_facts,
       COALESCE(SUM((SELECT SUM(l.units - l.removed_units - l.voided_units) FROM order_lines l
                      WHERE l.order_id = so.order_id AND l.served_at IS NULL AND l.served_from_zone_id IS NULL
                        AND l.is_food = 1 AND l.line_kind <> 'deal' AND l.units - l.removed_units - l.voided_units > 0)), 0) AS unserved,
       GROUP_CONCAT(CASE WHEN o.held = 1 AND o.billed_at IS NULL THEN NULL ELSE (SELECT GROUP_CONCAT(l.order_item_id) FROM order_lines l
                      WHERE l.order_id = so.order_id AND l.served_at IS NULL AND l.served_from_zone_id IS NULL
                        AND l.is_food = 1 AND l.line_kind <> 'deal' AND l.units - l.removed_units - l.voided_units > 0) END) AS food_ids
  FROM seating_orders so
  JOIN seatings s ON s.seating_id = so.seating_id
  LEFT JOIN orders o ON o.order_id = so.order_id
 WHERE so.cancelled = 0 AND s.state <> 'CLOSED'
 GROUP BY so.seating_id`;
// +1 (the query only; the catch-up part takes the socket's as_of_seq)
const LAST_SEQ = `SELECT COALESCE(MAX(seq), 0) AS seq FROM events WHERE branch_id = ?`;

/**
 * §6.17 builder: 3 statements (⚠️ 02a v1.1.9, 05 row T-4: + 1 per registered tile-marks reader). `mine` = the lock is the asking staff's on the asking device. Configured tables by
 * floor (sort order), zone (sort order, then the no-zone group), table (sort order); a seated table the config no
 * longer lists (archived, AD-2) goes to a last "Archived tables" group (SG-4): floor_id '', name null, zone null,
 * name = table_id, seats null, archived true — until it is cleaned. A FREE archived table is not shown (§3.14).
 */
export function tableMapBody(
  db: Database.Database,
  who: { staffId: string | null; deviceId: string | null },
  o: {
    asOfSeq: number;
    directory: StaffDirectory;
    floorId?: string;
    config?: BranchConfig | null;
    /** ⚠️ 02a v1.1.14 DN-3: the engine state and the hub clock for `next_promise_ms` / `late_min` (memory); absent → null */
    engine?: { state: Readonly<EngineState>; now: number };
  },
): TableMapBody {
  const seatedRows = db.prepare(OPEN_SEATINGS).all() as SeatedRow[];
  const locks = db.prepare(LOCKS).all() as Array<{ seating_id: string; staff_id: string; device_id: string }>;
  const counts = db.prepare(LIVE_ORDER_COUNTS).all() as Array<{ seating_id: string; n: number; unserved: number; held: number; naan_held: number; unheld_unserved: number; unheld_food: number; order_ids: string | null; order_facts: string | null; food_ids: string | null }>;
  const directory = o.directory;
  const config = o.config === undefined ? branchConfig() : o.config;

  const names = new Map<string, string>();
  for (const floor of config?.floors ?? []) for (const t of floor.tables) names.set(t.table_id, t.name);
  const person = (staff_id: string | null): Person | null =>
    staff_id === null ? null : { staff_id, name: directory.get(staff_id)?.display_name ?? null };

  const bySeating = new Map<string, SeatedRow[]>();
  const seatedByTable = new Map<string, SeatedRow>();
  for (const row of seatedRows) {
    const list = bySeating.get(row.seating_id) ?? [];
    list.push(row);
    bySeating.set(row.seating_id, list);
    seatedByTable.set(row.table_id, row);
  }
  // ⚠️ 02a v1.1.9 (05 row T-4): one ask for every open seating of the answer (0 statements with no reader; 1 per reader)
  const marks = tileMarksOf(db, [...bySeating.keys()]);
  // 02q §8.2: 1 statement, only where phones may order
  const guests = tableQrOf(config).enabled ? tileGuests(db) : new Map<string, TileGuest>();
  const lockBySeating = new Map(locks.map((l) => [l.seating_id, l]));
  const ordering = orderingOf(db); // ⚠️ 02a v1.1.25 DN-78 (QA17-7): the free tables' "ordering" presences (memory)
  const countBySeating = new Map(counts.map((c) => [c.seating_id, c.n]));
  const unservedBySeating = new Map(counts.map((c) => [c.seating_id, c.unserved]));
  // ⚠️ 02a v1.1.30 DN-93 (QA22-5): a refunded unit is not coming (05's reader's `refunded_unserved`)
  const coming = (seating_id: string): number => Math.max(0, (unservedBySeating.get(seating_id) ?? 0) - (marks.get(seating_id)?.refunded_unserved ?? 0));
  const heldBySeating = new Map(counts.map((c) => [c.seating_id, c.held]));
  const countRow = new Map(counts.map((c) => [c.seating_id, c]));
  // DN-3: the engine numbers once per seating (a merged seating's tiles share them)
  const engine = o.engine;
  const times = new Map(
    // ⚠️ 02a v1.1.17 DN-34 / DN-35 (QA2 D2-1): each round's stored promise, held / billed and unserved food (statement 3, `order_facts`)
    engine === undefined ? [] : counts.map((c) => [c.seating_id, tileTimes(engine.state, parseOrderFacts(c.order_facts), engine.now)]),
  );
  // ⚠️ 02a v1.1.19 DN-52 (QA13-1); ⚠️ Changed by v1.1.35 DN-105: done lines waiting at no Pass point, never handed (memory)
  const counterBySeating = new Map(engine === undefined ? [] : counts.map((c) => [c.seating_id, counterReady(engine.state, parseOrderFacts(c.order_facts), new Set(marks.get(c.seating_id)?.handed_item_ids ?? []))]));
  // ⚠️ 02a v1.1.32 DN-98 (QA24-4): Food ready = the kitchen food done at the Pass, Ready tapped or not, never a handed line (memory)
  const passBySeating = new Map(
    engine === undefined
      ? []
      : counts.map((c) => [c.seating_id, passReady(engine.state, parseOrderFacts(c.order_facts), new Set(c.food_ids === null ? [] : c.food_ids.split(',')), new Set(marks.get(c.seating_id)?.handed_item_ids ?? []))]),
  );

  const tile = (table_id: string, name: string, seats: number | null, archived: boolean): MapTile => {
    const seated = seatedByTable.get(table_id);
    if (seated === undefined) {
      const presence = ordering.get(table_id); // ⚠️ 02a v1.1.25 DN-78 (memory, 0 statements)
      return {
        table_id,
        name,
        seats,
        archived,
        state: 'FREE',
        seating_id: null,
        party_size: null,
        primary_table_id: null,
        joined_table_names: [],
        holder: null,
        assignee: person(directory.assignedOrderTaker(table_id) ?? null),
        lock: null,
        ordering: presence === undefined ? null : { ...person(presence.staff_id)!, mine: who.staffId !== null && presence.staff_id === who.staffId && presence.device_id === who.deviceId },
        opened_at: null,
        bill_requested_at: null,
        live_order_count: 0,
        reopened: false,
        check_printed_at: null,
        unserved_count: 0,
        food_pending: false,
        next_promise_ms: null,
        ready_lines: 0,
        ready_units: 0,
        handed_units: 0,
        cooking_rounds: 0,
        counter_ready_units: 0,
        handed_item_ids: [],
        counter_item_ids: [],
        late_min: null,
        late_promise_ms: null, // ⚠️ 02a v1.1.17 DN-35 (QA2 D2-1)
        ...NOT_LATE, // ⚠️ 03b v1.0.55 KR4-2
        held_orders: 0,
        held_only: false,
        naan_held_orders: 0,
      };
    }
    const lock = lockBySeating.get(seated.seating_id);
    return {
      ordering: null, // ⚠️ 02a v1.1.25 DN-78: only a free table
      table_id,
      name,
      seats,
      archived,
      state: seated.state,
      seating_id: seated.seating_id,
      party_size: seated.party_size,
      primary_table_id: seated.primary_table_id,
      joined_table_names: (bySeating.get(seated.seating_id) ?? []).map((r) => names.get(r.table_id) ?? r.table_id),
      holder: person(seated.holder_staff_id),
      // §3.6: the seating's assignee = its primary table's
      assignee: person(directory.assignedOrderTaker(seated.primary_table_id) ?? null),
      lock:
        lock === undefined
          ? null
          : { ...person(lock.staff_id)!, mine: who.staffId !== null && lock.staff_id === who.staffId && lock.device_id === who.deviceId },
      opened_at: seated.opened_at,
      bill_requested_at: seated.bill_requested_at,
      live_order_count: countBySeating.get(seated.seating_id) ?? 0,
      reopened: marks.get(seated.seating_id)?.reopened ?? false,
      check_printed_at: marks.get(seated.seating_id)?.check_printed_at ?? null,
      ...(marks.get(seated.seating_id)?.check_old === true ? { check_old: true as const } : {}), // ⚠️ 05 v1.0.68 QA11-9
      // ⚠️ 02a v1.1.20 DN-58 (QA14-14): the paid bill was returned in full — "Refunded", never "Paid"
      ...(seated.state === 'NEEDS_CLEANING' && marks.get(seated.seating_id)?.refunded === true ? { refunded: true as const } : {}),
      unserved_count: coming(seated.seating_id),
      food_pending: seated.state === 'NEEDS_CLEANING' && coming(seated.seating_id) > 0,
      ...(times.get(seated.seating_id) ?? NO_TIMES),
      // ⚠️ 02a v1.1.19 DN-52 (QA13-1): + the Ready-at-once lines done at the counter (never on the Pass)
      // ⚠️ 02a v1.1.20 DN-57 (QA14-13 MAJOR): "Food ready" is the kitchen's food at the Pass only (03b's reader); the
      // counter's Ready-at-once lines are their own number, `counter_ready_units` ("Drinks ready") — was 02a v1.1.19 DN-52's sum
      // ⚠️ 02a v1.1.32 DN-98 (QA24-4): was 03b's open Pass Ready marks; now every dish done at the Pass (`passReady`)
      ready_lines: passBySeating.get(seated.seating_id)?.lines ?? 0,
      ready_units: passBySeating.get(seated.seating_id)?.units ?? 0, // ⚠️ 03b v1.0.26 KQ2-5: units
      handed_units: marks.get(seated.seating_id)?.handed_units ?? 0, // ⚠️ 02a v1.1.29 DN-86 (QA21-4)
      counter_ready_units: counterBySeating.get(seated.seating_id)?.units ?? 0,
      handed_item_ids: marks.get(seated.seating_id)?.handed_item_ids ?? [], // ⚠️ 02a v1.1.31 DN-94 (QA23-1)
      counter_item_ids: counterBySeating.get(seated.seating_id)?.ids ?? [],
      held_orders: heldBySeating.get(seated.seating_id) ?? 0,
      // ⚠️ 02a v1.1.17 DN-32 (QA2 D2-8): every live not-held food order served while a held round waits → "Eating · Held"
      held_only:
        (seated.state === 'ORDERED' || seated.state === 'FOOD_ON_TABLE') &&
        (countRow.get(seated.seating_id)?.held ?? 0) > 0 &&
        (countRow.get(seated.seating_id)?.unheld_unserved ?? 0) === 0 &&
        (countRow.get(seated.seating_id)?.unheld_food ?? 0) > 0, // review H-10: something was served
      naan_held_orders: countRow.get(seated.seating_id)?.naan_held ?? 0,
      ...(guests.has(seated.seating_id) ? { guest: guests.get(seated.seating_id)! } : {}),
    };
  };

  const bySort = <T extends { sort_order: number }>(a: T, b: T, ka: string, kb: string) => a.sort_order - b.sort_order || (ka < kb ? -1 : ka > kb ? 1 : 0);
  const floors: TableMapBody['floors'] = [];
  const configured = [...(config?.floors ?? [])].sort((a, b) => bySort(a, b, a.floor_id, b.floor_id));
  for (const floor of configured) {
    if (o.floorId !== undefined && floor.floor_id !== o.floorId) continue;
    const tables = [...floor.tables].sort((a, b) => bySort(a, b, a.table_id, b.table_id));
    // a floor without `zones` (a config older than snapshot V4, or a test's partial config) has only the no-zone group
    const zones = ((floor.zones as BranchConfig['floors'][number]['zones'] | undefined) ?? [])
      .filter((z) => !z.is_archived)
      .sort((a, b) => bySort(a, b, a.zone_id, b.zone_id))
      .map((z) => ({ zone_id: z.zone_id as string | null, name: z.name as string | null }));
    const known = new Set(zones.map((z) => z.zone_id));
    // a table whose zone is unknown or archived (zone_id null in V4 then) goes to the no-zone group
    const groups = [...zones, { zone_id: null, name: null }].map((g) => ({
      zone_id: g.zone_id,
      name: g.name,
      tables: tables
        .filter((t) => (g.zone_id === null ? t.zone_id === null || !known.has(t.zone_id) : t.zone_id === g.zone_id))
        .map((t) => tile(t.table_id, t.name, t.seats, false)),
    }));
    floors.push({ floor_id: floor.floor_id, name: floor.name, archived: false, zones: groups.filter((g) => g.tables.length > 0) });
  }
  const archived = [...seatedByTable.keys()].filter((id) => !names.has(id)).sort();
  if (archived.length > 0) {
    floors.push({ floor_id: '', name: null, archived: true, zones: [{ zone_id: null, name: null, tables: archived.map((id) => tile(id, id, null, true)) }] });
  }
  return { as_of_seq: o.asOfSeq, floors };
}

// ------------------------------------------------------------------------------------------- §6.18

// 1: the table's open seating (holder, primary table)
const SEATING_OF_TABLE = `SELECT s.holder_staff_id AS holder_staff_id, s.primary_table_id AS primary_table_id
  FROM seating_tables st
  JOIN seatings s ON s.seating_id = st.seating_id
 WHERE st.table_id = ?`;
// 2: the branch's live staff sessions (index staff_sessions_active) and the open seatings held per staff
const WORKING_AND_HELD = `SELECT 'live' AS k, staff_id AS staff_id, 0 AS n
  FROM staff_sessions
 WHERE branch_id = ? AND ended_at IS NULL AND kind = 'staff'
UNION ALL
SELECT 'held' AS k, holder_staff_id AS staff_id, COUNT(*) AS n
  FROM seatings
 WHERE state <> 'CLOSED'
 GROUP BY holder_staff_id`;

export interface HandoverCandidate {
  staff_id: string;
  name: string;
  is_assignee: boolean;
  working: boolean;
  tables_held: number;
}

/**
 * §6.18: 2 statements. People with an `allowed` take-order grant whose scope covers the table's floor (the §6.7
 * receiver rule), holder and caller excluded; working (a live staff session) first, then by name. A table neither
 * in the config nor seated → 404 TABLE_NOT_FOUND.
 */
export function handoverCandidates(
  db: Database.Database,
  directory: StaffDirectory,
  q: { table_id: string; caller_staff_id: string | null; branch_id: string },
): HandoverCandidate[] {
  const seating = db.prepare(SEATING_OF_TABLE).get(q.table_id) as { holder_staff_id: string; primary_table_id: string } | undefined;
  if (seating === undefined && floorOf(q.table_id) === null) throw new DomainError('TABLE_NOT_FOUND', { table_id: q.table_id });
  const rows = db.prepare(WORKING_AND_HELD).all(q.branch_id) as Array<{ k: 'live' | 'held'; staff_id: string; n: number }>;
  const live = new Set<string>();
  const held = new Map<string, number>();
  for (const row of rows) {
    if (row.k === 'live') live.add(row.staff_id);
    else held.set(row.staff_id, row.n);
  }
  const assignee = directory.assignedOrderTaker(seating?.primary_table_id ?? q.table_id);
  const out: HandoverCandidate[] = [];
  for (const staff of directory.list()) {
    if (staff.staff_id === seating?.holder_staff_id || staff.staff_id === q.caller_staff_id) continue;
    const takeOrder = directory.resolve(staff.staff_id, 'take-order');
    if (takeOrder.grant !== 'allowed' || !scopeCoversFloor(directory, staff.staff_id, takeOrder.scope, q.table_id)) continue;
    out.push({
      staff_id: staff.staff_id,
      name: staff.display_name,
      is_assignee: staff.staff_id === assignee,
      working: live.has(staff.staff_id),
      tables_held: held.get(staff.staff_id) ?? 0,
    });
  }
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return out.sort((a, b) => Number(b.working) - Number(a.working) || cmp(a.name, b.name) || cmp(a.staff_id, b.staff_id));
}

// ------------------------------------------------------------------------------------------- registration

export function registerTableQueries(app: FastifyInstance, branchId: string): void {
  const registry = queryRegistry(app);
  registry.register(
    defineQuery({
      resource: 'table-map',
      sessionKind: 'device',
      session: 'required',
      deviceTypes: TABLE_MAP_DEVICE_TYPES,
      countsAsActivity: false,
      querySchema: z.object({ floor_id: z.string().min(1).optional() }),
      handle(ctx, q) {
        const body = tableMapBody(
          ctx.db,
          { staffId: ctx.session?.staff_id ?? null, deviceId: ctx.device?.device_id ?? null },
          { asOfSeq: 0, floorId: q.floor_id, directory: ctx.directory, config: ctx.branchConfig, engine: { state: ctx.state, now: ctx.now } },
        );
        // +1: last_seq, read after the three map statements (no commit runs between them: one synchronous step)
        const seq = (ctx.db.prepare(LAST_SEQ).get(branchId) as { seq: number }).seq;
        return { data: { ...body, as_of_seq: seq } };
      },
    }),
  );
  registry.register(
    defineQuery({
      resource: 'handover-candidates',
      sessionKind: 'device',
      session: 'required',
      countsAsActivity: false,
      querySchema: z.object({ table_id: z.string().min(1) }),
      handle(ctx, q) {
        return {
          data: { staff: handoverCandidates(ctx.db, ctx.directory, { table_id: q.table_id, caller_staff_id: ctx.session?.staff_id ?? null, branch_id: branchId }) },
        };
      },
    }),
  );
}

/** Catch-up part `tables`: staff sockets of the map's device types; the §6.17 builder at the socket's as_of_seq. */
export function tablesCatchUpPart(app: FastifyInstance, clock?: Clock): CatchUpPart {
  return {
    part: 'tables',
    appliesTo: (socket) => socket.kind === 'staff' && socket.staffId !== null && TABLE_MAP_DEVICE_TYPES.includes(socket.deviceType),
    // ⚠️ 02a v1.1.14 DN-3 (#81): the same builder, so the catch-up carries the same four fields
    build: (db, state, socket) =>
      tableMapBody(
        db,
        { staffId: socket.staffId, deviceId: socket.deviceId },
        { asOfSeq: socket.asOfSeq, directory: currentDirectory(app), ...(clock === undefined || state === null || state === undefined ? {} : { engine: { state: state as EngineState, now: clock.branchNow() } }) },
      ),
  };
}

export function registerTablesCatchUp(app: FastifyInstance, clock?: Clock): () => void {
  return registerCatchUp(tablesCatchUpPart(app, clock));
}
