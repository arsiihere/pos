import { initialEngineState, type Diagnostic } from '@pos/engine';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { replayEngine } from '../../../src/engine-host/replay';
import { bindChangeRules } from '../../../src/orders/change/settings';
import { ulid } from '../../customers/fixtures';
import { FX, setZoneStock } from '../fixtures';
import { engineOf, finish, fresh, ok, serve, start, startChange, stopChange, TYPES, type ChangeHub } from './rig';

// 21 plan A2 task 4: random evenings through the real preview and command. What the sheet shows is what both bills say, no
// piece appears or is lost, the kitchen holds each dish under the order the bill has it on, and a hub that starts again from
// its events is the same hub, with nothing the engine had to skip.
let h: ChangeHub;
afterEach(() => stopChange(h));
const TABLES = ['orders', 'order_lines', 'zone_stock', 'seatings', 'seating_orders', 'seating_tables', 'bills', 'bill_splits', 'bill_split_lines', 'delivery_orders', 'delivery_keys'];
function mulberry(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seen = { done: 0, refused: new Map<string, number>() };

describe('[21 §8] random evenings', () => {
  afterAll(() => {
    expect(seen.done).toBeGreaterThan(60);
  });
  it.each(Array.from({ length: 10 }, (_, i) => i + 1))('seed %i', { timeout: 60_000 }, async (seed) => {
    const rnd = mulberry(seed * 7919);
    const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;
    h = await startChange({ rounding: seed % 2 === 0 ? 100 : 1 });
    bindChangeRules({ served_moves: () => seed % 3 === 0, started_price: () => (seed % 2 === 0 ? 'old' : 'new') });
    setZoneStock(h.hub, FX.zone, FX.zoneItem, 500);
    const db = h.hub.deps.db;
    const live = () => db.prepare(`SELECT l.order_item_id, l.order_id, l.parent_order_item_id AS parent, l.part_of, l.station_id, l.line_kind, l.units - l.removed_units - l.voided_units AS n FROM order_lines l
      JOIN orders o ON o.order_id = l.order_id WHERE o.cancelled_at IS NULL AND l.units - l.removed_units - l.voided_units > 0 AND l.name <> 'Delivery charge' ORDER BY l.added_at, l.rowid`).all() as Array<{ order_item_id: string; order_id: string; parent: string | null; part_of: string | null; station_id: string | null; line_kind: string; n: number }>;
    const pieces = () => live().reduce((a, l) => a + l.n, 0);
    const orders = () => db.prepare('SELECT order_id, order_type FROM orders WHERE cancelled_at IS NULL ORDER BY placed_at, order_id').all() as Array<{ order_id: string; order_type: string }>;
    const freeTables = () => ['T1', 'T2', 'T3', 'T4', 'T5'].filter((t) => db.prepare('SELECT 1 FROM seating_tables WHERE table_id = ?').get(t) === undefined);
    let cars = 0;

    for (let step = 0; step < 40; step += 1) {
      h.hub.clock.advance(20_000);
      const dice = rnd();
      const open = orders();
      if (dice < 0.3 || open.length === 0) {
        const type = pick(TYPES);
        const table = pick(freeTables());
        if (type === 'dine_in' && table === undefined) continue;
        const lines: object[] = [{ order_item_id: ulid(), item_id: pick([FX.naan, FX.piece]), quantity: 1 + Math.floor(rnd() * 3) }];
        if (rnd() < 0.3) lines.push({ order_item_id: ulid(), item_id: FX.piece, quantity: 1, options: [{ option_id: FX.option, quantity: 1, order_item_id: ulid() }] });
        if (rnd() < 0.3) lines.push({ order_item_id: ulid(), deal_id: FX.deal, quantity: 1, deal_choices: [{ deal_part_id: 'DP_MAIN', item_id: FX.piece, order_item_id: ulid() }, { deal_part_id: 'DP_BREAD', item_id: FX.naan, order_item_id: ulid() }] });
        if (rnd() < 0.4) lines.push({ order_item_id: ulid(), item_id: FX.zoneItem, quantity: 3, ...(type === 'dine_in' && table === 'T1' ? { from_zone: true } : {}) });
        const more = type === 'takeaway' && rnd() < 0.4 ? { pickup_at_ms: h.hub.clock.branchNow() + 3_600_000 } : {};
        await h.order(type, lines, { table_id: table, plate: `CAR ${(cars += 1)}`, more });
      } else if (dice < 0.55) {
        const l = pick(live());
        const stage = engineOf(h).lines[l.order_item_id]?.stage;
        if (stage === 'added') start(h, l.order_id, [l.order_item_id]);
        else if (stage === 'cooking') finish(h, l.order_id, [l.order_item_id]);
        else if (stage === 'done') await serve(h, l.order_id, [l.order_item_id]);
      } else {
        const from = pick(open);
        const roots = live().filter((l) => l.order_id === from.order_id && l.parent === null);
        const chosen = rnd() < 0.4 ? 'all' : roots.filter(() => rnd() < 0.5).map((l) => (l.line_kind === 'item' && l.n > 1 && rnd() < 0.5 ? { order_item_id: l.order_item_id, units: 1 } : { order_item_id: l.order_item_id }));
        if (chosen.length === 0) continue;
        const other = pick(open);
        const seat = db.prepare('SELECT seating_id FROM seating_orders WHERE order_id = ?').pluck().get(other.order_id) as string | undefined;
        const table = seat === undefined ? undefined : (db.prepare('SELECT primary_table_id FROM seatings WHERE seating_id = ?').pluck().get(seat) as string);
        const type = pick(TYPES);
        const there = { dine_in: { table: { table_id: table, seating_id: seat } }, takeaway: { takeaway: { order_id: other.order_id } }, parking: fresh('parking', { car_number: `CAR ${1 + Math.floor(rnd() * (cars + 1))}` }), delivery: { delivery: { order_id: other.order_id } } };
        const to = rnd() < 0.4 ? there[other.order_type as 'takeaway'] : fresh(type, type === 'dine_in' ? { table_id: pick(freeTables()) ?? 'T1' } : {});
        const body = { from: { order_ids: [from.order_id] }, lines: chosen, to, guest_has_not: live().map((l) => l.order_item_id), ...(rnd() < 0.5 ? { free_table: true } : {}) };
        const why = `seed ${seed} step ${step}: ${from.order_type} → ${JSON.stringify(to)}`;
        const p = await h.preview(body);
        expect(p.status, why).toBeLessThan(500);
        if (p.status !== 200 || p.data.blockers.length > 0) {
          const code = p.error === undefined ? p.data.blockers[0]!.blocker : `${p.error.code} ${String(p.error.details['reason'] ?? '')}`;
          seen.refused.set(code, (seen.refused.get(code) ?? 0) + 1);
          continue;
        }
        const before = pieces();
        const r = ok(await h.call(h.desk, 'ChangeOrder', { ...body, seen: p.data.seen }));
        seen.done += 1;
        expect(pieces(), why).toBe(before);
        expect(h.total(r.result!['order_id'] as string), why).toBe(p.data.target.new_total);
        const stays = orders().some((o) => o.order_id === from.order_id);
        if (stays) expect(h.total(from.order_id), why).toBe(p.data.source.new_total);
        for (const e of Object.values(engineOf(h).lines)) {
          const own = db.prepare('SELECT order_id FROM order_lines WHERE order_item_id = ?').pluck().get(e.order_item_id);
          expect(own, why).toBe(e.order_id);
        }
      }
    }

    const dump = () => Object.fromEntries(TABLES.map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()]));
    const was = dump();
    db.prepare("DELETE FROM projection_checkpoints WHERE projection IN ('orders', 'tables', 'billing', 'delivery')").run();
    h.hub.deps.projections.catchUp(db, 'branch-1');
    expect(dump()).toEqual(was);
    const skipped: Diagnostic[] = [];
    const again = replayEngine(db, 'branch-1', 0, initialEngineState(), (d) => skipped.push(d));
    expect(skipped).toEqual([]);
    expect(again.state.lines).toEqual(engineOf(h).lines);
  });
});
