import { UNDO_DONE_MS } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import type { PointLine, PointOrder, PointStation } from '../contracts';
import { groupLines } from './parts';
import { cardLate, dishLate, deliveryPaidMark, dishName, passStarts, refundedRow, rowView, type RowCtx } from './marks';

// ⚠️ 03b v1.0.45 KR3-1, KR3-2, KR3-5: the one rule module of the Pass's dish rows and late states.

function line(id: string, stage: PointLine['stage'], over: Partial<PointLine> = {}): PointLine {
  return {
    order_item_id: id,
    order_id: 'O1',
    station_id: 'ST-K',
    point_id: 'PT',
    identifier: { kind: 'table', label: 'T6' },
    order_type: 'dine_in',
    item_name: id,
    units: 1,
    line_kind: 'item',
    for_parent: null,
    deal_name: null,
    options: [],
    kitchen_note: null,
    order_note: null,
    return_of: null,
    cook_ms: 10 * 60_000,
    prep_ms: 0,
    from_stock: false,
    placed_by_name: null,
    stage,
    handed_over: false,
    fired_at: 1_000_000,
    ...over,
  };
}
const order = (lines: PointLine[], over: Partial<PointOrder> = {}): PointOrder => ({ order_id: 'O1', identifier: { kind: 'table', label: 'T6' }, placed_at: 0, lines, ready: null, ...over });
const screen: Pick<PointStation, 'screenless' | 'dark'> = { screenless: false, dark: false };
const ctx = (over: Partial<RowCtx> = {}): RowCtx => ({ station: screen, cardReady: false, canRun: true, tags: [], ownDoneAt: null, nowMs: 1_000_000, ...over });
const MIN = 60_000;

describe('[03b v1.0.45 KR3-1] rowView: the state icon, its tone, the one thing at the end', () => {
  it('ring = waiting, amber flame = cooking, muted tick = done; every tick green when the card is ready', () => {
    expect(rowView(line('A', 'added'), ctx())).toMatchObject({ icon: 'ring', tone: 'mute', muted: false });
    expect(rowView(line('A', 'cooking'), ctx())).toMatchObject({ icon: 'flame', tone: 'amber', muted: false });
    expect(rowView(line('A', 'done'), ctx())).toMatchObject({ icon: 'tick', tone: 'mute', muted: true });
    expect(rowView(line('A', 'done'), ctx({ cardReady: true }))).toMatchObject({ icon: 'tick', tone: 'ok' });
    expect(rowView(line('A', 'added', { handed_over: true }), ctx())).toMatchObject({ icon: 'tick', muted: true });
  });

  // ⚠️ owner ruling 14 Dec 2026 (STAB-3 kept): the Pass can Start and Done any dish of any station
  it('[owner 14 Dec] every station: a waiting line Start + Done (`start`), a cooking line Done — its own working screen, no screen, offline', () => {
    for (const station of [{ screenless: false, dark: false }, { screenless: true, dark: false }, { screenless: false, dark: true }, null]) {
      expect(rowView(line('A', 'cooking'), ctx({ station })).end).toEqual({ kind: 'done' });
      expect(rowView(line('A', 'added'), ctx({ station })).end).toEqual({ kind: 'start' });
    }
    // the strip / red heading's rule (KR3-6) is still "no screen or offline"
    expect(passStarts({ screenless: false, dark: false })).toBe(false);
    expect(passStarts({ screenless: true, dark: false })).toBe(true);
    expect(passStarts(null)).toBe(false);
    // no pills for a person who does not run the Pass
    expect(rowView(line('A', 'cooking'), ctx({ canRun: false })).end).toEqual({ kind: 'none' });
  });

  it('Undo m:ss in the same place for 30 s after this tablet\'s own Done; then nothing', () => {
    const now = 1_000_000;
    expect(rowView(line('A', 'done'), ctx({ ownDoneAt: now - 6_000, nowMs: now })).end).toEqual({ kind: 'undo', left_ms: UNDO_DONE_MS - 6_000 });
    expect(rowView(line('A', 'done'), ctx({ ownDoneAt: now - UNDO_DONE_MS - 1, nowMs: now })).end).toEqual({ kind: 'none' });
    expect(rowView(line('A', 'done'), ctx({ ownDoneAt: null })).end).toEqual({ kind: 'none' });
  });
});

describe('[03b v1.0.45 KR3-2] icons instead of words', () => {
  it('printed / prints later / no ticket = no mark; not printed = the orange printer-with-slash', () => {
    for (const key of ['printed', 'prints_later', 'no_ticket'] as const) expect(rowView(line('A', 'done'), ctx({ tags: [{ key, label: key }] })).end).toEqual({ kind: 'none' });
    expect(rowView(line('A', 'done'), ctx({ tags: [{ key: 'not_printed', label: 'Not printed' }] })).end).toEqual({ kind: 'not_printed', title: 'Not printed' });
  });

  it('not printed stays beside the pill (Start / Done / Undo never hide it)', () => {
    const tags = [{ key: 'not_printed' as const, label: 'Not printed' }];
    expect(rowView(line('A', 'cooking'), ctx({ tags })).end).toEqual({ kind: 'done', warn: 'Not printed' });
    expect(rowView(line('A', 'done'), ctx({ tags, ownDoneAt: 1_000_000 - 1_000 })).end).toEqual({ kind: 'undo', left_ms: UNDO_DONE_MS - 1_000, warn: 'Not printed' });
  });

  it('next round = ⏲ (no time on the Pass); with the pills (any station): ⏲ + Start / Done (the early start)', () => {
    expect(rowView(line('A', 'added', { fired_at: null }), ctx({ canRun: false })).end).toEqual({ kind: 'next_round', at: null });
    expect(rowView(line('A', 'added', { fired_at: null }), ctx()).end).toEqual({ kind: 'start', next: { at: null } });
  });

  it('refunded = the red ⊘ with the name struck through', () => {
    expect(refundedRow()).toEqual({ icon: 'refunded', tone: 'danger', muted: true, struck: true, end: { kind: 'none' }, late: null, say: null });
  });

  it('⚠️ v1.0.55 KR4-2: a priority line says Priority, never minutes (a forecast is not minutes late); beside the pills too', () => {
    expect(rowView(line('A', 'added', { priority: { minutes_late: 4 } } as Partial<PointLine>), ctx({ canRun: false })).end).toEqual({ kind: 'priority' });
    expect(rowView(line('A', 'added', { priority: { minutes_late: 4 } } as Partial<PointLine>), ctx()).end).toEqual({ kind: 'start', prio: true });
    expect(rowView(line('A', 'cooking', { priority: { minutes_late: 0 } } as Partial<PointLine>), ctx()).end).toEqual({ kind: 'done', prio: true });
  });
});

describe('[03b v1.0.45 KR3-5] cardLate: the one late rule', () => {
  const base = { promiseMs: null, readyWindowMs: MIN } as const;

  // ⚠️ v1.0.55 KR4-2 / KR4-3: the card's number is its latest dish's, each by its own time (+ 25 %, at least 2 min)
  it('b · a dish late by its own time → order late with that dish\'s name and minutes; on time → none', () => {
    const o = order([line('Karahi', 'cooking', { started_at: 0, cook_ms: 20 * MIN }), line('B', 'done')]);
    expect(cardLate([o], { ...base, nowMs: 25 * MIN - 1, state: 'cooking' })).toBeNull();
    expect(cardLate([o], { ...base, nowMs: 28 * MIN, state: 'cooking' })).toEqual({ kind: 'order', minutes: 8, name: 'Karahi' });
    const two = order([line('Karahi', 'cooking', { started_at: 0, cook_ms: 20 * MIN }), line('Tikka', 'cooking', { started_at: 0, cook_ms: 14 * MIN })]);
    expect(cardLate([two], { ...base, nowMs: 28 * MIN, state: 'cooking' })).toEqual({ kind: 'order', minutes: 14, name: 'Tikka' });
  });

  it('⚠️ v1.0.55 KR4-1: also late while its other dishes stand ready (HOLD); held it was never late', () => {
    const o = order([line('Karahi', 'cooking', { started_at: 0, cook_ms: 20 * MIN }), line('Seekh', 'done')]);
    expect(cardLate([o], { ...base, nowMs: 28 * MIN, state: 'hold' })).toEqual({ kind: 'order', minutes: 8, name: 'Karahi' });
  });

  it('b · a promise passed counts only while a dish waits to be fired; a later pickup is not late before it', () => {
    const cooking = order([line('A', 'cooking', { started_at: 0, cook_ms: 30 * MIN })]);
    expect(cardLate([cooking], { ...base, promiseMs: 5 * MIN, nowMs: 6 * MIN, state: 'cooking' })).toBeNull();
    const unfired = order([line('A', 'added', { fired_at: null })]);
    expect(cardLate([unfired], { ...base, nowMs: 99 * MIN, state: 'cooking' })).toBeNull();
    expect(cardLate([unfired], { ...base, promiseMs: 5 * MIN, nowMs: 6 * MIN, state: 'cooking' })).toEqual({ kind: 'order', minutes: 1, name: null });
    expect(cardLate([{ ...unfired, pickup_at_ms: 60 * MIN }], { ...base, promiseMs: 5 * MIN, nowMs: 6 * MIN, state: 'cooking' })).toBeNull();
  });

  it('c · dine-in marked ready and not handed over past the ready window → waiting; before it → none', () => {
    const o = order([line('A', 'done')], { ready: { at: 2 * MIN, by: 'U1', lines: ['A'] } });
    expect(cardLate([o], { ...base, nowMs: 2 * MIN + MIN - 1, state: 'sent' })).toBeNull();
    expect(cardLate([o], { ...base, nowMs: 11 * MIN, state: 'sent' })).toEqual({ kind: 'waiting', minutes: 9 });
    // ready but not marked: no c yet
    expect(cardLate([o], { ...base, nowMs: 11 * MIN, state: 'ready' })).toBeNull();
  });

  it('c · takeaway: the hub\'s bag-ready pair (bag_ready_since + window), every open order of the bag past it', () => {
    const tk = (id: string, since: number) => order([line(`${id}-L`, 'done', { order_id: id, order_type: 'takeaway' })], { order_id: id, identifier: { kind: 'token', token: 5, date: null }, bag_ready_since: since, bag_ready_window_ms: 5 * MIN });
    expect(cardLate([tk('A', 0)], { ...base, nowMs: 4 * MIN, state: 'ready' })).toBeNull();
    expect(cardLate([tk('A', 0)], { ...base, nowMs: 9 * MIN, state: 'ready' })).toEqual({ kind: 'waiting', minutes: 9 });
    expect(cardLate([tk('A', 0), tk('B', 3 * MIN)], { ...base, nowMs: 9 * MIN, state: 'ready' })).toEqual({ kind: 'waiting', minutes: 6 });
    expect(cardLate([tk('A', 0), tk('B', 8 * MIN)], { ...base, nowMs: 9 * MIN, state: 'ready' })).toBeNull();
  });

  it('no state / everything handed over → never late', () => {
    const o = order([line('A', 'cooking', { started_at: 0 })]);
    expect(cardLate([o], { ...base, nowMs: 99 * MIN, state: 'none' })).toBeNull();
    expect(cardLate([order([line('A', 'done', { handed_over: true })])], { ...base, nowMs: 99 * MIN, state: 'sent' })).toBeNull();
  });
});

describe('[03b v1.0.45 KR3-15] dishName: the menu\'s " — " reads " · " on the Pass row', () => {
  it('"Chicken Karahi — Half" → "Chicken Karahi · Half"; other names unchanged; no name → empty', () => {
    expect(dishName('Chicken Karahi — Half')).toBe('Chicken Karahi · Half');
    expect(dishName('Mutton Karahi —  Full')).toBe('Mutton Karahi · Full');
    expect(dishName('Seekh Kabab')).toBe('Seekh Kabab');
    expect(dishName('Half-and-half')).toBe('Half-and-half');
    expect(dishName(null)).toBe('');
  });
});

// ⚠️ 03b v1.0.48 KQ28-1 / KQ28-6 (owner rulings 11 and 12, QA27 #28): a "Ready at once" station's line is on the Pass, never
// a Start: started at its fire (03a v1.2.24 LN-10) it shows a ring and ONE pill, Ready (a Done marked ready), late like
// a dish; done: Undo m:ss then a tick; a held round's counter line shows only its ⏲. Drawn from rowView alone (shown = done).
describe('[03b v1.0.48 KQ28-1, KQ28-6] a ready-at-once row', () => {
  const counter: RowCtx['station'] = { screenless: true, dark: false, ready_at_once: true };
  it('started at its fire (cooking): a ring, never the flame, and one Ready pill', () => {
    const v = rowView(line('K1', 'cooking', { started_at: 1_000_000 - 10_000, cook_ms: MIN }), ctx({ station: counter }));
    expect([v.icon, v.end]).toEqual(['ring', { kind: 'done', ready: true }]);
  });
  it('⚠️ v1.0.55 KR4-3: a 1 minute drink is orange at 3 minutes and says "not served yet", never cooking', () => {
    const v = (at: number) => rowView(line('K1', 'cooking', { started_at: 1_000_000 - at, cook_ms: MIN }), ctx({ station: counter }));
    expect(v(3 * MIN - 1).say).toBeNull();
    expect(v(3 * MIN).say).toEqual({ why: 'not_served', minutes: 2, alert: false });
    expect(v(3 * MIN).end).toEqual({ kind: 'done', ready: true });
  });
  it('done by this tablet: Undo m:ss, then a tick with nothing at its end', () => {
    expect(rowView(line('K1', 'done'), ctx({ station: counter, ownDoneAt: 999_000 })).end.kind).toBe('undo');
    const v = rowView(line('K1', 'done'), ctx({ station: counter, ownDoneAt: null }));
    expect([v.icon, v.end.kind]).toEqual(['tick', 'none']);
  });
  it('not fired (a held round): the ⏲ next-round mark, never Start', () => {
    const v = rowView(line('K1', 'added', { fired_at: null }), ctx({ station: counter, dueAt: 1_000_000 + 8 * MIN }));
    expect(v.end).toEqual({ kind: 'next_round', at: 1_000_000 + 8 * MIN });
    expect(rowView(line('K1', 'added', { fired_at: null }), ctx({ station: counter, dueAt: 1_000_000 - MIN })).end).toMatchObject({ kind: 'next_round', due: true });
  });
  it('fired, its inferred Start not seen yet: never a Start (a ring and nothing)', () => {
    const v = rowView(line('K1', 'added'), ctx({ station: counter }));
    expect([v.icon, v.end.kind]).toEqual(['ring', 'none']);
  });
  it('a kitchen station keeps its pills and its flame', () => {
    expect(rowView(line('K1', 'added'), ctx()).end.kind).toBe('start');
    const v = rowView(line('K1', 'cooking', { started_at: 1_000_000 - 10_000, cook_ms: MIN }), ctx());
    expect([v.icon, v.end]).toEqual(['flame', { kind: 'done' }]);
  });
});

describe('[12 v1.4 P-2, 03b v1.0.49 P-2] a delivery bag shows PAID or NOT PAID', () => {
  const o = (identifier: PointOrder['identifier'], paid?: true): PointOrder => ({ order_id: 'O1', identifier, placed_at: 0, lines: [], ready: null, ...(paid === undefined ? {} : { paid }) });
  it('a delivery: PAID when billed, else NOT PAID; any other card: null (its own " · Paid")', () => {
    expect(deliveryPaidMark(o({ kind: 'delivery', token: 12, date: null }, true))).toBe('paid');
    expect(deliveryPaidMark(o({ kind: 'delivery', token: 12, date: null }))).toBe('not_paid');
    expect(deliveryPaidMark(o({ kind: 'token', token: 12, date: null }))).toBeNull();
    expect(deliveryPaidMark(o({ kind: 'table', label: 'T4' }, true))).toBeNull();
  });
});

describe('[12 v1.5 DR-8, 03b v1.0.50 DR-8] a delivery bag: PAID, NOT PAID or CASH AT DOOR', () => {
  const o = (x: { paid?: true; cod?: true }): PointOrder => ({ order_id: 'O1', identifier: { kind: 'delivery', token: 12, date: null }, placed_at: 0, lines: [], ready: null, ...x });
  it('a COD delivery not paid: CASH AT DOOR; paid wins; a prepaid one not paid: NOT PAID', () => {
    expect(deliveryPaidMark(o({ cod: true }))).toBe('cash_at_door');
    expect(deliveryPaidMark(o({ cod: true, paid: true }))).toBe('paid');
    expect(deliveryPaidMark(o({}))).toBe('not_paid');
  });
});

describe('[03b v1.0.55 KR4-2, KR4-4, KR4-10] what a row says', () => {
  const T = 1_000_000;
  it('a dish cooking past its own time: its minutes late, not its minutes on the fire', () => {
    const v = rowView(line('A', 'cooking', { started_at: T - 28 * MIN, cook_ms: 20 * MIN }), ctx());
    expect([v.say, v.late?.kind]).toEqual([{ why: 'cooking', minutes: 8, alert: false }, 'dish']);
  });
  it('a merged row says its latest part', () => {
    const a = line('A', 'cooking', { started_at: T - 26 * MIN, cook_ms: 20 * MIN });
    const b = line('B', 'cooking', { started_at: T - 31 * MIN, cook_ms: 20 * MIN });
    expect(rowView(a, ctx({ parts: [a, b] })).say).toMatchObject({ minutes: 11, alert: true });
  });
  it('Start not pressed for two minutes: Press Start', () => {
    expect(rowView(line('A', 'added', { fired_at: T - 2 * MIN + 1 }), ctx()).say).toBeNull();
    expect(rowView(line('A', 'added', { fired_at: T - 2 * MIN }), ctx()).say).toEqual({ why: 'press_start', minutes: null, alert: false });
  });
  it('a ready dish not sent: the minutes it stands, orange from five; never on an older hub or once handed over', () => {
    const at = (min: number, over: Partial<PointLine> = {}) => rowView(line('A', 'done', { done_at: T - min * MIN, ...over }), ctx()).end;
    expect(at(0)).toEqual({ kind: 'stands', minutes: 0, orange: false });
    expect(at(4)).toEqual({ kind: 'stands', minutes: 4, orange: false });
    expect(at(5)).toEqual({ kind: 'stands', minutes: 5, orange: true });
    expect(at(9, { handed_over: true })).toEqual({ kind: 'none' });
    expect(rowView(line('A', 'done'), ctx()).end).toEqual({ kind: 'none' });
  });
});

describe('[03b v1.0.55 KR4-13] a part cooking and a part waiting for its place are one row', () => {
  const part = (id: string, stage: PointLine['stage'], over: Partial<PointLine> = {}) => line(id, stage, { part_of: 'D', item_name: 'Naan', ...over });
  const waits = { fired_at: null };
  it('"×5 · 2 cooking, 3 waiting"; its tap works on the cooking part only', () => {
    const rows = groupLines([part('D', 'cooking'), part('D2', 'cooking'), part('D3', 'added', waits), part('D4', 'added', waits), part('D5', 'added', waits)]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.line.units).toBe(5);
    expect(rows[0]!.split).toEqual({ cooking: 2, waiting: 3 });
    expect(rows[0]!.parts.map((p) => p.order_item_id)).toEqual(['D', 'D2']);
  });
  it('a part that fired and needs its Start keeps its own row; all waiting = one plain row; a done part keeps its row', () => {
    expect(groupLines([part('D', 'cooking'), part('D2', 'added', { fired_at: 5 })]).map((r) => [r.line.units, r.split])).toEqual([[1, undefined], [1, undefined]]);
    expect(groupLines([part('D', 'added', waits), part('D2', 'added', waits)]).map((r) => [r.line.units, r.split])).toEqual([[2, undefined]]);
    const mixed = groupLines([part('D', 'done'), part('D2', 'cooking'), part('D3', 'added', waits)]);
    expect(mixed.map((r) => [r.line.stage, r.line.units, r.split])).toEqual([['done', 1, undefined], ['cooking', 2, { cooking: 1, waiting: 1 }]]);
  });
});

it('[03b v1.0.55 KR4-4] no "Press Start" at a one-tap station or on a ready-made dish; a dish waiting for its weight is not late', () => {
  const l = line('A', 'added', { fired_at: 0, prep_ms: 0, cook_ms: 20 * 60_000 });
  const at = 3 * 60_000;
  expect(dishLate(l, { nowMs: at })).toMatchObject({ kind: 'dish', now: { why: 'press_start' } });
  expect(dishLate(l, { nowMs: at, oneTap: true })).toBeNull();
  expect(dishLate({ ...l, from_stock: true }, { nowMs: at })).toBeNull();
  expect(dishLate({ ...l, weight_pending: true }, { nowMs: 90 * 60_000 })).toBeNull();
});
