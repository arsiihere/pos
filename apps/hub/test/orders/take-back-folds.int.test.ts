import type { EngineState } from '@pos/engine';
import { isOrderInEngine } from '@pos/engine';
import type { ItemAddedPayload, OrderPlacedPayload } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { registerKdsProjections } from '../../src/kds/index';
import { registerOrdersProjection } from '../../src/orders/index';
import { ticketsProjection } from '../../src/print/tickets-projection';
import { createProjectionRegistry } from '../../src/projections/registry';
import { registerTablesProjection } from '../../src/tables/index';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { append, appendOrder, fireLines, FX, openDay, openSeating, serveLines, voidLine } from '../kds/fixtures';

// 24 v0.3 §3, §7: ItemsTakenBack in the folds of orders, Pass, tables and tickets, over the real tables. The property: give
// out (Pass or waiter) and take back in any order, soon or hours later. A take-back changes the marks of who holds the dish
// and nothing else in the whole database, and a hub rebuilt from its events has the same rows.
let hub: TestHub;
afterEach(async () => {
  await hub.close();
});
const MINUTE = 60_000;
const rows = (sql: string, ...args: unknown[]) => hub.deps.db.prepare(sql).all(...args) as Array<Record<string, unknown>>;
const one = (sql: string, ...args: unknown[]) => rows(sql, ...args)[0];
const engine = () => hub.deps.state.get() as EngineState;
const on = (order_id: string, event_type: string, payload: object) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload: payload as Record<string, unknown> });
const line = (id: string) => one('SELECT served_at, served_source, served_by, taken_back_at, taken_back_by FROM order_lines WHERE order_item_id = ?', id);

/** every table, as text: what a take-back may touch is named, everything else must be the same byte by byte */
function database(): Map<string, string> {
  const names = rows(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).map((r) => r['name'] as string);
  return new Map(names.map((n) => [n, JSON.stringify(rows(`SELECT * FROM "${n}"`).map((r) => JSON.stringify(r)).sort())]));
}
const MARKS = ['order_lines', 'pass_ready_lines', 'handover_lines', 'handovers', 'seating_orders', 'seatings', 'ticket_lines'];
const LOG = ['audit_entries', 'events', 'projection_checkpoints', 'audit_log', 'engine_snapshots'];

const facts = new Map<string, { order_id: string; done_at: number | null }>();
function place(order_id: string, o: { seating_id?: string; lines: Array<{ order_item_id: string; item_id: string; quantity?: number }> }): void {
  appendOrder(hub, { order_id, ...(o.seating_id === undefined ? { order_type: 'takeaway' } : { order_type: 'dine_in', seating_id: o.seating_id }), lines: o.lines } as never);
  for (const l of o.lines) facts.set(l.order_item_id, { order_id, done_at: null });
}
const start = (id: string) => append(hub, [on(facts.get(id)!.order_id, 'ItemStarted', { order_item_id: id, started_at: hub.clock.branchNow() + 1_000, source: 'tap' })]);
function done(id: string): void {
  const done_at = hub.clock.branchNow() + 1_000;
  append(hub, [on(facts.get(id)!.order_id, 'ItemDone', { order_item_id: id, done_at, source: 'tap' })]);
  facts.get(id)!.done_at = done_at;
}
let n = 0;
function hand(ids: string[]): void {
  const { order_id } = facts.get(ids[0]!)!;
  append(hub, [on(order_id, 'Handover', { handover_id: `H${++n}`, order_id, point_id: 'P1', receiver_staff_id: 'S_WAIT', order_item_ids: ids, alert_id: `A${n}`, ready_alert_closed: null })], { actor: 'S_COOK' });
}
const isFood = (id: string) => one('SELECT is_food FROM order_lines WHERE order_item_id = ?', id)!['is_food'] === 1;
function serve(ids: string[]): void {
  const { order_id } = facts.get(ids[0]!)!;
  serveLines(hub, order_id, ids);
  if (ids.some(isFood)) append(hub, [on(order_id, 'OrderFoodServed', { order_id })]);
}
function takeBack(ids: string[]): void {
  const { order_id } = facts.get(ids[0]!)!;
  const now = hub.clock.branchNow();
  // the order may be in the kitchen's memory without this row: it came in again with others
  const inside = isOrderInEngine(engine(), order_id, now + 1_000);
  const missing = ids.filter((id) => !inside || engine().lines[id] === undefined);
  const lines = ids.map((id) => {
    const h = one('SELECT l.handover_id, h.handed_at FROM handover_lines l JOIN handovers h USING (handover_id) WHERE l.order_item_id = ?', id);
    const given_at = (line(id)!['served_at'] ?? h!['handed_at']) as number;
    const done_at = !missing.includes(id) ? engine().lines[id]!.done_at : (facts.get(id)!.done_at ?? given_at);
    return { order_item_id: id, was: line(id)!['served_at'] === null ? 'handed' : 'served', to: done_at === null ? 'cooking' : 'done', done_at, handover_id: h?.['handover_id'] ?? null, given_at, given_by: 'S_COOK', given_to: 'S_WAIT', point_id: 'P1', carry_ms: 0 };
  });
  const payloads = (type: string) => rows('SELECT payload FROM events WHERE stream_id = ? AND event_type = ? ORDER BY seq', order_id, type).map((r) => JSON.parse(r['payload'] as string) as unknown);
  const placed = payloads('OrderPlaced')[0] as OrderPlacedPayload;
  const added = payloads('ItemAdded') as ItemAddedPayload[];
  const header = { order_type: placed.order_type, table_key: placed.table_key, table_id: placed.table_id, follow_up: placed.follow_up, pickup_at_ms: placed.pickup_at_ms, placed_by: 'S_WAIT' };
  const reentry = missing.length === 0 ? null : { order_header: header, lines: missing.map((id) => ({ line: placed.lines!.find((l) => l.order_item_id === id)!, item: added.find((a) => a.order_item_id === id)! })) };
  const food_served_left = one(`SELECT COUNT(*) AS n FROM order_lines WHERE order_id = ? AND is_food = 1 AND served_at IS NOT NULL AND order_item_id NOT IN (SELECT value FROM json_each(?))`, order_id, JSON.stringify(ids))!['n'] !== 0;
  const before = database();
  const money = () => rows('SELECT order_item_id, units, removed_units, voided_units, line_total_minor, refundable_minor, comp_minor, unit_price_minor, returned_units, served_refunded FROM order_lines');
  const was = money();
  append(hub, [on(order_id, 'ItemsTakenBack', { order_id, lines, food_served_left, ok_alert_id: null, ok_by_staff_id: null, reentry })], { actor: 'S_MGR' });
  const changed = [...database()].filter(([name, text]) => text !== before.get(name)).map(([name]) => name);
  expect(changed.filter((name) => !MARKS.includes(name) && !LOG.includes(name)), 'only who holds the dish changes').toEqual([]);
  expect(money()).toEqual(was);
  // a card counts the dishes still on their way, no others
  expect(rows(`SELECT handover_id FROM handovers h WHERE open_lines <> (SELECT COUNT(*) FROM handover_lines l WHERE l.handover_id = h.handover_id AND l.settled_at IS NULL)`)).toEqual([]);
  for (const l of lines) if (l.to === 'cooking') facts.get(l.order_item_id)!.done_at = null;
}

const DUMPED = ['orders', 'order_lines', 'pass_orders', 'pass_ready_lines', 'handovers', 'handover_lines', 'seatings', 'seating_orders', 'tickets', 'ticket_lines'];
const dump = () => Object.fromEntries(DUMPED.map((t) => [t, rows(`SELECT * FROM ${t}`).map((r) => JSON.stringify(r)).sort()]));
function rebuilt() {
  hub.deps.db.prepare(`DELETE FROM projection_checkpoints WHERE projection IN ('orders', 'pass', 'tables', 'kitchen_tickets')`).run();
  const registry = createProjectionRegistry();
  registerOrdersProjection(registry);
  registerTablesProjection(registry);
  registerKdsProjections(registry);
  registry.register(ticketsProjection(registry));
  const { replayed } = registry.catchUp(hub.deps.db, hub.deps.config.provisioned!.branch_id);
  expect(['orders', 'pass', 'tables', 'kitchen_tickets'].map((p) => (replayed[p] ?? 0) > 0)).toEqual([true, true, true, true]);
  return dump();
}
async function begin(): Promise<void> {
  facts.clear();
  hub = await createTestHub({ provisioned: true });
  openDay(hub);
  openSeating(hub, { table_id: FX.table, seating_id: 'SE1' });
}
const state = () => one(`SELECT state FROM seatings WHERE seating_id = 'SE1'`)!['state'];
const L = (order_item_id: string, item_id: string = FX.naan, quantity = 1) => ({ order_item_id, item_id, quantity });

describe('[24 v0.3 §3] the folds of ItemsTakenBack', () => {
  it('[T-4] handed over, not served yet: no hand-over and no old Ready holds it, the card has one dish less, it can be handed over again', async () => {
    await begin();
    place('O1', { lines: [L('A'), L('B')] });
    for (const id of ['A', 'B']) {
      start(id);
      done(id);
    }
    append(hub, [on('O1', 'ReadyToServe', { order_id: 'O1', point_id: 'P1', order_item_ids: ['A', 'B'], table_id: null, alert_id: null })]);
    hand(['A', 'B']);
    takeBack(['A']);
    expect([rows('SELECT order_item_id FROM handover_lines'), rows('SELECT order_item_id FROM pass_ready_lines'), rows('SELECT open_lines FROM handovers')]).toEqual([[{ order_item_id: 'B' }], [{ order_item_id: 'B' }], [{ open_lines: 1 }]]);
    hand(['A']);
    expect(rows('SELECT order_item_id, handover_id FROM handover_lines ORDER BY 1').map((r) => r['handover_id'])).toEqual([`H${n}`, `H${n - 1}`]);
    expect(rebuilt()).toEqual(dump());
  });

  it('[T-4] one dish of the hand-over is served, the other still on its way: taking the served one back leaves the card at one', async () => {
    await begin();
    place('O1', { lines: [L('A'), L('B')] });
    for (const id of ['A', 'B']) {
      start(id);
      done(id);
    }
    hand(['A', 'B']);
    serve(['A']);
    expect(rows('SELECT open_lines FROM handovers')).toEqual([{ open_lines: 1 }]);
    takeBack(['A']);
    expect([rows('SELECT order_item_id FROM handover_lines'), rows('SELECT open_lines FROM handovers')]).toEqual([[{ order_item_id: 'B' }], [{ open_lines: 1 }]]);
    expect(rebuilt()).toEqual(dump());
  });

  it('[T-5, T-6a] served at the table: not served, the table waits for food again, the bill request stays; who took it back stays after the next serving', async () => {
    await begin();
    place('O1', { seating_id: 'SE1', lines: [L('A'), L('B')] });
    for (const id of ['A', 'B']) {
      start(id);
      done(id);
    }
    hand(['A', 'B']);
    serve(['A', 'B']);
    expect(state()).toBe('FOOD_ON_TABLE');
    takeBack(['A']);
    expect([state(), one('SELECT open_lines FROM handovers')]).toEqual(['FOOD_ON_TABLE', { open_lines: 0 }]);
    const at = (one('SELECT MAX(recorded_at) AS at FROM events')!['at'] as number);
    expect(line('A')).toEqual({ served_at: null, served_source: null, served_by: null, taken_back_at: at, taken_back_by: 'S_MGR' });
    takeBack(['B']);
    expect(state()).toBe('ORDERED');
    serve(['A']);
    expect([state(), line('A')]).toEqual(['FOOD_ON_TABLE', expect.objectContaining({ served_source: 'tap', taken_back_at: at, taken_back_by: 'S_MGR' })]);
    expect(rebuilt()).toEqual(dump());
  });

  it('[T-3] the paper of a dish back to cooking is open again, of a ready one it stays done', async () => {
    await begin();
    place('O1', { lines: [L('A'), L('B')] });
    fireLines(hub, FX.station, ['A', 'B']);
    for (const id of ['A', 'B']) start(id);
    done('B');
    serve(['A', 'B']);
    takeBack(['A', 'B']);
    expect(rows('SELECT order_item_id, done_at IS NULL AS open FROM ticket_lines ORDER BY 1')).toEqual([{ order_item_id: 'A', open: 1 }, { order_item_id: 'B', open: 0 }]);
    expect(rebuilt()).toEqual(dump());
  });
});

describe('[24 v0.3 §7] give out and take back in any order, soon or hours later', () => {
  it('nothing but the marks moves, a rebuilt hub is the same, every dish is out once at the end', async () => {
    let backs = 0, late = 0;
    for (let seed = 1; seed <= 6; seed += 1) {
      if (seed > 1) await hub.close();
      await begin();
      let a = seed * 7_919;
      const rnd = () => ((a = (Math.imul(a, 1_103_515_245) + 12_345) >>> 0) >>> 8) / 16_777_216;
      const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
      for (let o = 1; o <= 4; o += 1) place(`O${o}`, { ...(o % 2 === 0 ? { seating_id: 'SE1' } : {}), lines: [L(`O${o}a`, FX.piece), L(`O${o}b`, FX.naan, 2), L(`O${o}c`, FX.ready)] });
      const given = () => [...facts.keys()].filter((id) => line(id)!['served_at'] !== null || one('SELECT 1 AS x FROM handover_lines WHERE order_item_id = ?', id) !== undefined);
      const free = () => [...facts.keys()].filter((id) => !given().includes(id) && isOrderInEngine(engine(), facts.get(id)!.order_id, hub.clock.branchNow() + 1_000) && engine().lines[id] !== undefined);
      const stage = (id: string) => engine().lines[id]?.stage;
      for (let step = 0; step < 45; step += 1) {
        hub.clock.advance(Math.floor(rnd() * 3 * MINUTE) + (rnd() < 0.08 ? 45 * MINUTE : 0));
        const r = rnd(), open = free(), out = given();
        const same = (id: string, ids: string[]) => (rnd() < 0.5 ? [id] : ids.filter((x) => facts.get(x)!.order_id === facts.get(id)!.order_id));
        if (r < 0.15 && open.some((id) => stage(id) === 'added')) start(pick(open.filter((id) => stage(id) === 'added')));
        else if (r < 0.3 && open.some((id) => stage(id) === 'cooking')) done(pick(open.filter((id) => stage(id) === 'cooking')));
        else if (r < 0.42 && open.some((id) => stage(id) === 'done')) hand(same(pick(open.filter((id) => stage(id) === 'done')), open.filter((id) => stage(id) === 'done')));
        else if (r < 0.66 && (open.length > 0 || out.some((id) => line(id)!['served_at'] === null))) {
          const can = [...open, ...out.filter((id) => line(id)!['served_at'] === null && isOrderInEngine(engine(), facts.get(id)!.order_id, hub.clock.branchNow() + 1_000))];
          if (can.length > 0) serve(same(pick(can), can));
        } else if (r < 0.95 && out.length > 0) {
          const first = pick(out), { order_id } = facts.get(first)!;
          if (!isOrderInEngine(engine(), order_id, hub.clock.branchNow() + 1_000)) late += 1;
          takeBack(same(first, out));
          backs += 1;
        } else if (step === 20) voidLine(hub, 'O1', 'O1b', 1);
      }
      for (const id of free()) serve([id]);
      for (const id of [...facts.keys()]) if (line(id)!['served_at'] === null) serve([id]);
      expect([...facts.keys()].filter((id) => line(id)!['served_at'] === null), `seed ${seed}`).toEqual([]);
      expect(rows('SELECT open_lines FROM handovers WHERE open_lines <> 0'), `seed ${seed}`).toEqual([]);
      const now = dump();
      expect(rebuilt(), `seed ${seed}`).toEqual(now);
    }
    expect([backs > 50, late > 3], `${backs} take-backs, ${late} after the kitchen forgot the order`).toEqual([true, true]);
  }, 60_000);
});
