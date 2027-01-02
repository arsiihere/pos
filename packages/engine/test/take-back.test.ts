// 24 v0.3 T-3, T-9, §4: where a dish stands after ItemsTakenBack, case by case (the property: take-back-property.test.ts).
import { ItemsTakenBackPayload, type PosEvent } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { applyEvent, buildEngineState, fromCheckpoint, getAlertIntents, getTickIntents, isOrderInEngine, ORDER_EXIT_AFTER_SERVED_MS, stockEffects, toCheckpoint, type EngineState } from '../src/index';
import { at, doneEv, fireEv, fold, kitchen, M, orderEv, startEv, submit } from './priority-kit';

const ITEMS = [{ id: 'A', cook: 10 * M, carry: 30_000 }, { id: 'B', cook: 10 * M, carry: 30_000 }];
const served = (ids: string[], min: number) => orderEv('ItemServed', 'O1', { order_item_ids: ids, source: 'tap' }, at(min));
type Line = ItemsTakenBackPayload['lines'][number];
const row = (order_item_id: string, done: number | null, more: Partial<Line> = {}): Line => ({
  order_item_id, was: 'served', to: done === null ? 'cooking' : 'done', done_at: done === null ? null : at(done), handover_id: null, given_at: at(14), given_by: 'ALI', given_to: 'BILAL', point_id: 'PT1', carry_ms: 30_000, ...more,
});
const back = (lines: Line[], min: number, reentry: ItemsTakenBackPayload['reentry'] = null): PosEvent =>
  orderEv('ItemsTakenBack', 'O1', ItemsTakenBackPayload.parse({ order_id: 'O1', lines, food_served_left: false, ok_alert_id: null, ok_by_staff_id: null, reentry }), at(min));

/** A and B on the fire at 12:00 */
function cooking(auto = false): { s: EngineState; log: PosEvent[] } {
  const log: PosEvent[] = [];
  let s = kitchen([{ station_id: 'S1', capacity: 4, completion_mode: auto ? 'auto_done' : 'two_tap' }], {}, log);
  s = submit(s, 'O1', ITEMS, at(0), {}, log).state;
  return { s: fold(s, [fireEv('S1', ['A', 'B'], at(0)), startEv('O1', 'A', at(1)), startEv('O1', 'B', at(1))], log), log };
}
/** the rows as the command copies them from the order's own events */
const again = (log: PosEvent[], ids: string[]): ItemsTakenBackPayload['reentry'] => {
  const placed = log.find((e) => e.event_type === 'OrderPlaced')!.payload as { lines: Array<{ order_item_id: string }> };
  const item = (id: string) => log.find((e) => e.event_type === 'ItemAdded' && e.payload['order_item_id'] === id)!.payload;
  return {
    order_header: { order_type: 'dine_in', table_key: 't:O1', table_id: 'T12', follow_up: false, pickup_at_ms: null, placed_by: null },
    lines: ids.map((id) => ({ line: placed.lines.find((l) => l.order_item_id === id), item: item(id) })) as never,
  };
};
const LATER = 14 + ORDER_EXIT_AFTER_SERVED_MS / M + 5;

describe('[24 v0.3 §4] ItemsTakenBack in the engine', () => {
  it('[T-3] done before it was given out: ready again, standing since its Done; the rest stays out; nothing to plan, no alert', () => {
    const { s, log } = cooking();
    const out = fold(s, [doneEv('O1', 'A', at(11)), doneEv('O1', 'B', at(12)), served(['A', 'B'], 14)], log);
    expect(out.orders['O1']!.last_served_at).toBe(at(14));
    const b = fold(out, [back([row('A', 11, { point_id: 'PT2', carry_ms: 90_000 })], 20)], log);
    expect(b.lines['A']).toEqual({ ...out.lines['A'], stage: 'done', point_id: 'PT2', carry_ms: 90_000 });
    expect(b.lines['B']).toEqual(out.lines['B']);
    expect(b.orders['O1']).toMatchObject({ last_served_at: null, last_line_fold_at: at(20) });
    expect(b.stations).toEqual(out.stations);
    for (const min of [20, 60, 120]) expect([getTickIntents(b, at(min)), getAlertIntents(b, at(min)).slips, getAlertIntents(b, at(min)).prioritized, isOrderInEngine(b, 'O1', at(min))]).toEqual([[], [], [], true]);
    // out again: the order's half hour starts again
    expect(fold(b, [served(['A'], 50)], log).orders['O1']!.last_served_at).toBe(at(50));
  });

  it.each([false, true])('[T-3] given out while still cooking: cooking with its old Start, and only a tapped Done ends it (auto_done: %s)', (auto) => {
    const { s, log } = cooking(auto);
    const b = fold(fold(s, [served(['A'], 5)], log), [back([row('A', null)], 7)], log);
    expect(b.lines['A']).toMatchObject({ stage: 'cooking', started_at: at(1), done_at: null, done_undone: true });
    expect(getTickIntents(b, at(30)).filter((d) => d.event_type === 'ItemDone' && d.payload.order_item_id === 'A')).toEqual([]);
    expect(fold(b, [doneEv('O1', 'A', at(31))], log).lines['A']).toMatchObject({ stage: 'done', done_at: at(31) });
  });

  it('[T-3] given out before anybody pressed Start: it started when it was fired; its next Start and serving draw no stock', () => {
    const log: PosEvent[] = [];
    let s = kitchen([{ station_id: 'S1', capacity: 4 }], {}, log);
    s = fold(submit(s, 'O1', ITEMS, at(0), {}, log).state, [fireEv('S1', ['A', 'B'], at(0)), served(['A'], 5)], log);
    const b = fold(s, [back([row('A', null)], 7)], log);
    expect(b.lines['A']).toMatchObject({ stage: 'cooking', started_at: at(0), done_undone: true });
    for (const e of [startEv('O1', 'A', at(8)), doneEv('O1', 'A', at(8)), served(['A'], 8)]) expect(stockEffects(b, e as never)).toEqual([]);
  });

  it('[T-2] handed over at the Pass, never marked served: it is ready all along', () => {
    const { s, log } = cooking();
    const d = fold(s, [doneEv('O1', 'A', at(11))], log);
    expect(fold(d, [back([row('A', 11, { was: 'handed' })], 13)], log).lines['A']).toEqual({ ...d.lines['A'], point_id: 'PT1' });
  });

  it('[T-9] hours later: the order comes in with the rows taken back and no others; a hub that ran on, one restarted from a checkpoint and a rebuild are the same', () => {
    const { s, log } = cooking();
    const out = fold(s, [doneEv('O1', 'A', at(11)), doneEv('O1', 'B', at(12)), served(['A', 'B'], 14)], log);
    const t = LATER;
    expect([isOrderInEngine(out, 'O1', at(t)), out.orders['O1'] !== undefined]).toEqual([false, true]);
    const event = back([row('A', 11)], t, again(log, ['A']));
    const ran = fold(out, [event], log);
    expect(Object.keys(ran.lines)).toEqual(['A']);
    expect(ran.lines['A']).toMatchObject({ stage: 'done', done_at: at(11), cook_ms: 10 * M, units: 1, serve_mode: 'immediate', booked: null, reserved_seq: null, return_of: null });
    expect(ran.orders['O1']).toMatchObject({ line_ids: ['A'], awaiting: 0, last_served_at: null, groups: { 'O1:0': { line_ids: ['A'], promise_ms: null } } });
    expect(ran.stations).toEqual(out.stations);
    expect(applyEvent(fromCheckpoint(toCheckpoint(out, 1)), event)).toEqual(ran);
    expect(buildEngineState(log)).toEqual(ran);
    expect([getTickIntents(ran, at(t + 60)), getAlertIntents(ran, at(t + 60)).slips]).toEqual([[], []]);
    // the order is in: the row that stayed away comes alone, in a group of its own
    const both = fold(ran, [back([row('B', 12)], t + 3, again(log, ['B']))], log);
    expect(both.orders['O1']).toMatchObject({ line_ids: ['A', 'B'], next_group_index: 2, groups: { 'O1:1': { line_ids: ['B'] } } });
    expect(both.lines['A']).toEqual(ran.lines['A']);
  });

  it('[§4] the order passes its half hour between the command and the commit: the rows it holds stay', () => {
    const { s, log } = cooking();
    const out = fold(s, [doneEv('O1', 'A', at(11)), doneEv('O1', 'B', at(12)), served(['A', 'B'], 14)], log);
    expect(Object.keys(fold(out, [back([row('A', 11)], LATER)], log).lines)).toEqual(['A', 'B']);
  });

  it('[T-3] nothing is cooked for it: no engine line, no order brought in, no clock moved', () => {
    const { s, log } = cooking();
    const cola = back([row('COLA', null, { to: 'done' })], 5);
    expect(fold(s, [cola], log)).toEqual(s);
  });

  it('[T-9] a station that is another kind today or is gone does not stop the dish', () => {
    const { s, log } = cooking();
    const out = fold(s, [doneEv('O1', 'A', at(11)), served(['A', 'B'], 14)], log);
    const event = back([row('A', 11)], LATER, again(log, ['A']));
    for (const stations of [{}, { S1: { ...out.stations['S1']!, type: 'batch' as const } }] as Array<EngineState['stations']>) expect(applyEvent({ ...out, stations }, event).lines['A']).toMatchObject({ stage: 'done', cook_ms: 10 * M });
  });
});
