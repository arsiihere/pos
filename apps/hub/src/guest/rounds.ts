import { GUEST_ACTOR_ID, guestLineStatus, type GuestLineFacts, type GuestLineStatus } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import type { BranchConfig, OrderLinesMovedPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { LineView } from '../orders/contracts.js';
import { orderLines } from '../orders/exports.js';
import { linesReady, roundPromise } from '../orders/round-promise.js';
import { stationPrintModes } from '../print/api.js';
import type { VisitRow } from './visits.js';
import { orderTrailSql } from '../orders/order-trail.js';

// 02q §3.6, §6.2: what the party has ordered, by the staff or by a phone, and how far it is. 5 statements.

export interface GuestRoundView {
  order_id: string;
  source: 'qr' | 'staff';
  /** the member who pressed Send; null = the staff */
  member_id: string | null;
  placed_at: number;
  /** R5-3: the round's promise, also when it is over; null = none, or everything is done */
  promise_ms: number | null;
  /** PR-6: how its live dishes ended: a person's tap, the counter or the system's guess, or not yet. Not on the phone. */
  ends: ReadonlyArray<'tap' | 'other' | 'waiting'>;
  lines: Array<{ /** the dish or the deal */ item_id: string | null; name: string; quantity: number; wanted_g: number | null; status: GuestLineStatus; /** made again for one that went back, which is not shown any more (QA P6-14) */ again?: true }>;
}

/** V-8: a seating may have had other parties; an order on another party's bill only is theirs. A round of a phone that the staff cancelled stays, as removed (R11-8). */
const ROUNDS = `
SELECT o.order_id, o.placed_by, o.guest_member_id, o.placed_at, o.held, o.ready_at_ms, o.cancelled_at IS NOT NULL AS cancelled FROM seating_orders so JOIN orders o ON o.order_id = so.order_id
 WHERE so.seating_id = @seating_id AND o.moved_to_order_id IS NULL AND (o.cancelled_at IS NULL OR o.guest_member_id IS NOT NULL)
   AND (NOT EXISTS (SELECT 1 FROM bill_orders x JOIN qr_bills q ON q.bill_id = x.bill_id WHERE x.order_id = o.order_id)
        OR EXISTS (SELECT 1 FROM bill_orders x JOIN qr_bills q ON q.bill_id = x.bill_id WHERE x.order_id = o.order_id AND q.seating_id = @seating_id AND q.party_no = @party_no))
   AND (o.cancelled_at IS NULL OR o.guest_member_id IN (SELECT m.member_id FROM qr_members m JOIN qr_visits v ON v.visit_id = m.visit_id WHERE v.seating_id = @seating_id AND v.party_no = @party_no))
 ORDER BY o.placed_at, o.order_id`;

/** Who took each step: neither the engine nor `order_lines` keeps it (§3.6). By the index `events_stream`. */
const STEPS = `
SELECT event_type, stream_id AS order_id, payload FROM events
 WHERE stream_type = 'order' AND stream_id IN (${orderTrailSql('?')})
   AND event_type IN ('ItemStarted', 'ItemDone', 'ItemDoneUndone', 'ReadyToServe', 'ReadyToServeUndone', 'OrderLinesMoved')
 ORDER BY seq`;

type Steps = Pick<GuestLineFacts, 'started' | 'done' | 'at_pass'>;
const NONE: Steps = { started: null, done: null, at_pass: false };

function stepsOf(db: Database.Database, order_ids: string): Map<string, Steps> {
  const steps = new Map<string, Steps>();
  /** a Ready taken back takes back all lines of that round at that Pass */
  const atPass = new Map<string, string[]>();
  const set = (id: string, more: Partial<Steps>) => steps.set(id, { ...(steps.get(id) ?? NONE), ...more });
  for (const e of db.prepare(STEPS).all(order_ids) as Array<{ event_type: string; order_id: string; payload: string }>) {
    const p = JSON.parse(e.payload) as { order_item_id: string; source: 'tap' | 'inferred'; order_item_ids: string[]; point_id: string };
    if (e.event_type === 'OrderLinesMoved') {
      // 21 §4: a dish that stood ready goes on standing ready, now as one of its new round
      const m = p as unknown as OrderLinesMovedPayload;
      const ids = new Set(m.lines.map((l) => l.order_item_id));
      for (const [key, at] of [...atPass]) {
        if (!key.startsWith(`${m.from_order_id} `)) continue;
        const point = key.slice(m.from_order_id.length + 1);
        atPass.set(key, at.filter((id) => !ids.has(id)));
        for (const l of m.lines) {
          if (!at.includes(l.order_item_id)) continue;
          const to = `${m.order_id} ${l.point_id ?? point}`;
          atPass.set(to, [...(atPass.get(to) ?? []), l.order_item_id]);
        }
      }
      continue;
    }
    const pass = `${e.order_id} ${p.point_id}`;
    if (e.event_type === 'ItemStarted') set(p.order_item_id, { started: p.source });
    else if (e.event_type === 'ItemDone') set(p.order_item_id, { done: p.source });
    else if (e.event_type === 'ItemDoneUndone') set(p.order_item_id, { done: null, at_pass: false }); // back on the fire
    else if (e.event_type === 'ReadyToServe') {
      atPass.set(pass, [...(atPass.get(pass) ?? []), ...p.order_item_ids]);
      for (const id of p.order_item_ids) set(id, { at_pass: true });
    } else {
      for (const id of atPass.get(pass) ?? []) set(id, { at_pass: false });
      atPass.delete(pass);
    }
  }
  return steps;
}

/** How far a deal is: as far as its slowest part. What comes from the counter does not hold it back. */
const FAR: GuestLineStatus[] = ['held', 'queued', 'in_kitchen', 'cooking', 'ready', 'served', 'counter', 'removed'];
const slowest = (all: GuestLineStatus[]): GuestLineStatus => FAR[Math.min(...all.map((s) => FAR.indexOf(s)))]!;

const latest = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.max(a, b));

const WAITING: ReadonlySet<GuestLineStatus> = new Set<GuestLineStatus>(['queued', 'in_kitchen', 'cooking']);

export function roundsOf(c: { db: Database.Database; config: BranchConfig; state: EngineState; now: number }, visit: Pick<VisitRow, 'seating_id' | 'party_no'>): GuestRoundView[] {
  if (visit.seating_id === null) return [];
  const { db } = c;
  const orders = db.prepare(ROUNDS).all({ seating_id: visit.seating_id, party_no: visit.party_no }) as Array<{ order_id: string; placed_by: string; guest_member_id: string | null; placed_at: number; held: 0 | 1; ready_at_ms: number | null; cancelled: 0 | 1 }>;
  if (orders.length === 0) return [];
  const ids = JSON.stringify(orders.map((o) => o.order_id));
  const byOrder = orderLines(db, orders.map((o) => o.order_id));
  const steps = stepsOf(db, ids);
  const stationOf = new Map((db.prepare('SELECT order_item_id, station_id FROM order_lines WHERE station_id IS NOT NULL AND order_id IN (SELECT value FROM json_each(?))').all(ids) as Array<{ order_item_id: string; station_id: string }>).map((r) => [r.order_item_id, r.station_id]));
  const modes = stationPrintModes(db, [...new Set(stationOf.values())]);
  const counters = new Set(c.config.stations.filter((s) => s.is_counter === true).map((s) => s.station_id));
  return orders.map((o) => {
    const all = byOrder.get(o.order_id) ?? [];
    const statusOf = (l: LineView): GuestLineStatus => {
      const parts = l.line_kind === 'deal' ? all.filter((p) => p.parent_order_item_id === l.order_item_id && p.line_kind === 'deal_part' && p.live_units > 0) : [];
      if (o.cancelled === 0 && l.live_units > 0 && parts.length > 0) return slowest(parts.map(statusOf));
      const station = stationOf.get(l.order_item_id);
      return guestLineStatus({
        live_units: o.cancelled === 1 ? 0 : l.live_units,
        held: o.held === 1,
        is_counter: station !== undefined && counters.has(station),
        printer_only: station !== undefined && modes.get(station) === 'printer',
        served: l.served_source,
        ...(steps.get(l.order_item_id) ?? NONE),
      });
    };
    // the parts of a split line are one line again, where they are equally far
    let waits = false;
    // QA P6-14: a dish made again takes the place of the one that went back, and has the new plate's time
    const back = new Set(o.cancelled === 1 ? [] : all.filter((l) => l.return_of !== null && l.live_units > 0).map((l) => l.return_of));
    const again: string[] = [];
    const ends = new Set<'tap' | 'other' | 'waiting'>();
    if (o.cancelled === 0) for (const l of all) if (l.line_kind !== 'deal' && l.live_units > 0) ends.add(l.served_source === 'tap' ? 'tap' : l.served_source !== null || statusOf(l) === 'counter' ? 'other' : 'waiting');
    const lines = new Map<string, GuestRoundView['lines'][number]>();
    for (const l of all) {
      if (l.line_kind === 'deal_part' || back.has(l.order_item_id)) continue;
      if (l.return_of !== null && l.live_units === 0) continue; // it is not made again after all: the first one stands
      const gone = o.cancelled === 1 ? l.units : l.removed_units + l.voided_units;
      const add = (quantity: number, status: GuestLineStatus) => {
        if (quantity <= 0) return;
        const key = `${l.part_of ?? l.order_item_id} ${status}`;
        const line = lines.get(key) ?? { item_id: l.item_id ?? l.deal_id, name: l.name, quantity: 0, wanted_g: l.wanted_g ?? null, status, ...(l.return_of === null ? {} : { again: true as const }) };
        line.quantity += quantity;
        lines.set(key, line);
        if (!WAITING.has(status) || l.served_source !== null) return;
        if (l.return_of === null) waits = true;
        else again.push(l.order_item_id);
      };
      if (o.cancelled === 0) add(l.live_units, statusOf(l));
      add(gone, 'removed');
    }
    return {
      order_id: o.order_id,
      source: o.placed_by === GUEST_ACTOR_ID ? 'qr' : 'staff',
      member_id: o.guest_member_id,
      placed_at: o.placed_at,
      promise_ms: latest(waits ? roundPromise(c.state, { order_id: o.order_id, held: o.held === 1, ready_at_ms: o.ready_at_ms }, c.now) : null, linesReady(c.state, again)),
      ends: [...ends],
      lines: [...lines.values()],
    };
  });
}
