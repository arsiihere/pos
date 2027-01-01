// ⚠️ 03a v1.2.18 LN-1 / LN-2 / LN-3 / LN-6, 02a v1.1.17 DN-35, 02b v1.0.45 DN-B41 (QA2 D2-1; lane lead H-3, H-5): late
// only when NOW passes the round's promise P. The floor tile (`late_promise_ms` / `late_min`), the table sheet
// (seating-orders `in_flight` + `promise_ms` → `waiterLate`) and the "Running late" card (`minutes_late` at the raise)
// read one rule; at the raise instant all three show the same minutes. Before P nothing is late, even when the
// engine's projection is already past P (QA2 5:29: "Late 3 min · Food was due 5:38 PM").
// ⚠️ Changed by 03b v1.0.55 KR4-2, KR4-5: the one rule is now each dish by its own time (`@pos/domain` dish-late.ts); tile,
// sheet, the Pass's `orderLate` and the card say that number. The promise counts only while a dish waits to be fired.
import { performance } from 'node:perf_hooks';
import { lateFromDishes, orderLate } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startTickLoop, TICK_MS, unregisterTick } from '../../src/alerts/tick';
import { currentDirectory } from '../../src/auth/guards';
import { registerEngineBootSteps } from '../../src/engine-host/boot-steps';
import { signedInView, type ViewRow } from '../../src/alerts/ws-frames';
import { ENGINE_ALERT_KINDS, readLineFacts, SLIP_WARNING, slipDetails } from '../../src/engine-host/kinds';
import { resetHostFlags } from '../../src/engine-host/host-flags';
import { resetSlipReaders } from '../../src/engine-host/slip-readers';
import { lateDish } from '../../src/orders/round-late';
import { seatingOrdersBody } from '../../src/orders/queries/seating-orders';
import { registerRestaurantBootSteps } from '../../src/sync/boot-steps';
import { tableMapBody, type MapTile } from '../../src/tables/queries';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { FX, append, appendOrder, fireLines, openDay, openSeating, pairKds } from '../kds/fixtures';

registerEngineBootSteps(() => performance.now());
registerRestaurantBootSteps();

const MIN = 60_000;

describe('[03a v1.2.18 LN-6] tile = sheet = alert: late only when now > P', () => {
  let hub: TestHub;
  let stop: () => void = () => undefined;
  const log = { error: vi.fn<(obj: Record<string, unknown>, msg?: string) => void>() };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    hub = await createTestHub({ provisioned: true });
    await seedDirectory(hub); // the card's recipient (the order's placed_by, S_WAIT) is a known staff member
    for (const name of ['table_locks', 'pass_closures', 'ready_retarget', 'served_estimate', 'kds_presence', 'bag_ready_deadline', 'fiscal_outbox_stuck']) unregisterTick(name);
    openDay(hub);
    pairKds(hub, { stationId: FX.station }); // a screen: never counter-only (EQ1-7), the fired line stays in flight
    hub.deps.db.prepare('UPDATE alert_flags SET dirty = 0').run();
    stop = startTickLoop(hub.deps, log);
  });

  afterEach(async () => {
    stop();
    vi.restoreAllMocks();
    vi.useRealTimers();
    resetHostFlags();
    resetSlipReaders();
    await hub.close();
  });

  const engine = (): EngineState => hub.deps.state.get() as EngineState;
  const pass = async (at: number): Promise<void> => {
    hub.clock.set(at);
    await vi.advanceTimersByTimeAsync(TICK_MS);
  };
  const tile = (state: EngineState = engine()): MapTile => {
    const body = tableMapBody(hub.deps.db, { staffId: 'S_WAIT', deviceId: null }, { asOfSeq: 0, directory: currentDirectory(hub.app), engine: { state, now: hub.clock.branchNow() } });
    for (const f of body.floors) for (const z of f.zones) for (const t of z.tables) if (t.table_id === FX.table) return t;
    throw new Error('no tile');
  };
  /** the sheet's late dish and minutes, from seating-orders' per-order facts and the one @pos/domain rule */
  const sheetLate = () => {
    const now_ms = hub.clock.branchNow();
    const [order] = seatingOrdersBody(hub.deps.db, engine(), currentDirectory(hub.app), 'SEAT1', now_ms, { warn: () => undefined }).orders;
    return lateFromDishes({ ...order!, now_ms });
  };
  const sheet = (): number | null => sheetLate()?.minutes ?? null;
  /** the Pass's number: `orderLate` over the same dishes */
  const passLate = (order_id: string): number | null => {
    const s = engine();
    return orderLate({ dishes: s.orders[order_id]!.line_ids.map((id) => lateDish(s.lines[id]!)), promise_ms: readyAt(order_id), now_ms: hub.clock.branchNow() })?.minutes ?? null;
  };
  const same = (order_id: string, minutes: number | null): void => expect([tile().late_min, sheet(), passLate(order_id)]).toEqual([minutes, minutes, minutes]);
  const cards = (): Array<{ state: string; raised_at: number; minutes_late: number; item?: string; station_name?: string; late_since_ms?: number; late_more?: number }> =>
    (hub.deps.db.prepare('SELECT state, raised_at, details_json FROM alerts WHERE kind = ? ORDER BY raised_seq').all(ENGINE_ALERT_KINDS.slip) as Array<{ state: string; raised_at: number; details_json: string }>).map(
      (r) => ({ state: r.state, raised_at: r.raised_at, ...(JSON.parse(r.details_json) as { minutes_late: number }) }),
    );
  const readyAt = (order_id: string): number => (hub.deps.db.prepare('SELECT ready_at_ms FROM orders WHERE order_id = ?').get(order_id) as { ready_at_ms: number }).ready_at_ms;

  it('a dish that waits to be fired: late from P + 1 ms; once fired only by its own time; tile = sheet = Pass at every instant, and the dish is named', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'A1', item_id: FX.naan }] });
    const P = readyAt(order_id);
    expect(engine().orders[order_id]!.promise_ms).toBe(P); // one promise: the stored round promise is the engine's
    hub.clock.set(P);
    same(order_id, null);
    hub.clock.set(P + 1);
    same(order_id, 1);
    expect(sheetLate()).toEqual({ minutes: 1, name: null });
    hub.clock.set(P + 4 * MIN);
    same(order_id, 4);
    fireLines(hub, FX.station, ['A1']);
    const l = engine().lines.A1!;
    const due = l.fired_at! + l.prep_ms + l.cook_ms;
    for (let at = P + 4 * MIN; at <= due + 15 * MIN; at += 37_000) {
      hub.clock.set(at);
      same(order_id, passLate(order_id));
    }
    hub.clock.set(due + 2 * MIN - 1);
    same(order_id, null);
    hub.clock.set(due + 2 * MIN);
    same(order_id, 2);
    expect(sheetLate()).toEqual({ minutes: 2, name: 'Naan' });
    expect(tile().late_dishes.map((d) => d.name)).toEqual(['Naan']); // the tile names it too, from memory
  });

  // ⚠️ 02a v1.1.18 DN-51 (QA12-4): paid while the karahi cooks
  it('[02a v1.1.18 DN-51] paid with the dish on the fire past its time: the tile stays late (food_pending), tile = sheet = Pass', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'A1', item_id: FX.naan }] });
    fireLines(hub, FX.station, ['A1']);
    append(hub, [{ stream_type: 'table', stream_id: FX.table, event_type: 'BillClosed', payload: { seating_id: 'SEAT1' } }]);
    expect(tile()).toMatchObject({ state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 1, late_min: null });
    const [d] = tile().late_dishes;
    hub.clock.set(d!.due_ms + 12 * MIN);
    expect(tile()).toMatchObject({ state: 'NEEDS_CLEANING', late_min: 12 });
    same(order_id, 12);
  });

  it('a drink beside a karahi is late by its own time, before the round\'s promise; the round\'s number is its latest dish', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'K1', item_id: FX.piece }, { order_item_id: 'L1', item_id: FX.naan }] });
    fireLines(hub, FX.station, ['K1', 'L1']);
    const by = new Map(tile().late_dishes.map((d) => [d.order_item_id, d]));
    hub.clock.set(by.get('L1')!.orange_ms);
    expect(hub.clock.branchNow()).toBeLessThan(by.get('K1')!.orange_ms);
    same(order_id, 2);
    expect(sheetLate()!.name).toBe('Naan');
  });

  it('[03b v1.0.55 KR4-5] "Running late" names the latest dish, its station and the same minutes as the tile, live from late_since_ms; + the other late dishes', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'K1', item_id: FX.piece }, { order_item_id: 'N1', item_id: FX.naan }] });
    hub.clock.set(readyAt(order_id) - 12 * MIN);
    fireLines(hub, FX.station, ['K1', 'N1']);
    await pass(hub.clock.branchNow() + TICK_MS);
    // the promise passed, the naan is late by its own time, the karahi not yet: the card is about the naan
    const due = engine().next_alert_due_at!;
    await pass(due);
    const naan = tile().late_dishes.find((d) => d.order_item_id === 'N1')!;
    const [card] = cards();
    expect(card).toMatchObject({ state: 'open', item: 'Naan', station_name: 'Karahi', late_since_ms: naan.due_ms, minutes_late: tile().late_min });
    expect(card).not.toHaveProperty('late_more');
    same(order_id, card!.minutes_late);
    // both late: the latest one is named, the other counted
    hub.clock.set(tile().late_dishes.find((d) => d.order_item_id === 'K1')!.orange_ms);
    const slip = { order_ids: [order_id], estimate: hub.clock.branchNow(), promise: readyAt(order_id) };
    const facts = readLineFacts(hub.deps.db, engine(), [order_id]);
    expect(slipDetails(engine(), slip, facts)).toMatchObject({ item: 'Naan', late_since_ms: naan.due_ms, late_more: 1, minutes_late: tile().late_min });
  });

  it('[03b v1.0.55 KR4-5 · QA KR-12] a dish started after its alert: the open notice counts from the new time, as the tile; a closed one keeps its raise', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'N1', item_id: FX.naan }] });
    hub.clock.set(readyAt(order_id) - 12 * MIN);
    fireLines(hub, FX.station, ['N1']);
    await pass(hub.clock.branchNow() + TICK_MS);
    await pass(engine().next_alert_due_at!);
    const row = () => hub.deps.db.prepare('SELECT * FROM alerts WHERE kind = ?').get(ENGINE_ALERT_KINDS.slip) as ViewRow;
    const view = (state: 'open' | 'closed' = 'open') => signedInView({ ...row(), state }, SLIP_WARNING, 0, { escalation: false, set: 'answerer', for_staff_id: null }).card.details!;
    const raised = cards()[0]!;
    expect(view()).toMatchObject({ item: 'Naan', late_since_ms: raised.late_since_ms, minutes_late: raised.minutes_late });
    // Start now: a new due time, still ahead — no minutes on the notice and none on the tile
    const now = hub.clock.branchNow();
    append(hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'ItemStarted', payload: { order_item_id: 'N1', started_at: now, source: 'tap' } }]);
    const due = tile().late_dishes[0]!.due_ms;
    expect(due).toBeGreaterThan(now);
    expect(view()).toMatchObject({ item: 'Naan', late_since_ms: due, minutes_late: 0 });
    expect(tile().late_min).toBeNull();
    hub.clock.set(due + 7 * MIN);
    same(order_id, 7);
    expect(view()).toMatchObject({ item: 'Naan', late_since_ms: due, minutes_late: 7 });
    expect(view('closed')).toMatchObject({ late_since_ms: raised.late_since_ms });
  });
});
