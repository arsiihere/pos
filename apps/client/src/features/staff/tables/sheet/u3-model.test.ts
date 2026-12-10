import { describe, expect, it } from 'vitest';
import type { SeatingLine, SeatingOrder } from '../../orders/contracts';
import type { SheetAction, SheetModel } from './actions';
import { readyNames, promiseBox, readyServe, slotsOf } from './u3-model';

// 02a v1.1.15 §8 DN-22 (#113 – #115): the U3 sheet's promise box, ready lines and four fixed slots.

const NOW = 1_000 * 60 * 60 * 21; // 9:00 PM-ish on the hub clock
const MIN = 60_000;

function line(id: string, o: Partial<SeatingLine> = {}): SeatingLine {
  return {
    order_item_id: id,
    order_id: 'O',
    parent_order_item_id: null,
    line_kind: 'item',
    item_id: `I_${id}`,
    deal_id: null,
    name: id,
    sale_unit: 'piece',
    quantity: 1,
    units: 1,
    live_units: 1,
    comped_units: 0,
    removed_units: 0,
    voided_units: 0,
    returned_units: 0,
    refundable_minor: 100,
    comp_minor: 0,
    comp_voided_minor: 0,
    removed_minor: 0,
    refund_minor: 0,
    line_total_minor: 100,
    billed_minor: 100,
    return_of: null,
    part_of: null,
    served_from_zone_id: null,
    zone_served: false,
    added_at: NOW - 30 * MIN,
    served_at: null,
    served_source: null,
    is_food: true,
    kitchen_note: null,
    stage: 'cooking',
    fired: true,
    ...o,
  } as SeatingLine;
}
function round(order_id: string, lines: SeatingLine[], o: Partial<SeatingOrder> = {}): SeatingOrder {
  return {
    order_id,
    placed_by: { staff_id: 'S_BILAL', name: 'Bilal' },
    placed_at: NOW - 20 * MIN,
    follow_up: false,
    cancelled: false,
    billed: false,
    billed_at: null,
    held: false,
    has_phone: false,
    order_note: null,
    promise_ms: NOW + 12 * MIN,
    lines: lines.map((l) => ({ ...l, order_id })),
    ...o,
  } as SeatingOrder;
}
const tile = (o: { bill_requested_at?: number | null; check_printed_at?: number | null; ready_units?: number; counter_ready_units?: number } = {}) => ({
  bill_requested_at: o.bill_requested_at ?? null,
  check_printed_at: o.check_printed_at ?? null,
  ...(o.ready_units === undefined ? {} : { ready_units: o.ready_units }),
  ...(o.counter_ready_units === undefined ? {} : { counter_ready_units: o.counter_ready_units }),
});

describe('[02a #114] the promise box: one number, Late → Ready → Bill asked → Food together at', () => {
  it('Food together at = the latest promise of the rounds with unserved food; drinks served, a fully served round and a held round never count', () => {
    const drinks = round('O1', [line('drink', { is_food: false, served_at: NOW - 10 * MIN, stage: 'served' })], { promise_ms: NOW + 30 * MIN });
    const food = round('O2', [line('karahi'), line('daal', { stage: 'cooking' })], { promise_ms: NOW + 12 * MIN });
    const early = round('O3', [line('tikka')], { promise_ms: NOW + 5 * MIN });
    const held = round('O4', [line('naan', { stage: 'added', fired: false })], { held: true, promise_ms: NOW + 40 * MIN });
    expect(promiseBox([drinks, food, early], tile(), NOW)).toEqual({ kind: 'together', at_ms: NOW + 12 * MIN, minutes: 12, karahi: false, held: false });
    // ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7 / D2-8): a plain held round waits — "Held", never "Karahi lands"; its own (later) time not used
    expect(promiseBox([food, held], tile(), NOW)).toEqual({ kind: 'together', at_ms: NOW + 12 * MIN, minutes: 12, karahi: false, held: true });
  });

  it('[02b v1.0.45 DN-B38] only a naan round (held_after = karahi) makes the box "Karahi lands / Naan waits"', () => {
    const food = round('O2', [line('karahi')], { promise_ms: NOW + 12 * MIN });
    const naan = round('O4', [line('naan', { stage: 'added', fired: false })], { held: true, held_after: 'karahi', promise_ms: null });
    expect(promiseBox([food, naan], tile(), NOW)).toEqual({ kind: 'together', at_ms: NOW + 12 * MIN, minutes: 12, karahi: true, held: false });
  });

  // ⚠️ 02a v1.1.22 DN-70 (QA16-2 MAJOR, owner ruling 9 Dec): T1 Karahi done + Naan waiting — the Karahi is servable on
  // its own, the box reads "1 of 2 ready" (`of`), never the whole table ready
  it('[02a v1.1.22 DN-70] QA16-2: Karahi done + Naan waiting → ready 1 of 2 (the Karahi servable); both done → no `of`', () => {
    const t1 = round('O1', [line('karahi', { stage: 'done' }), line('naan', { stage: 'added' })], { promise_ms: NOW + 5 * MIN });
    expect(promiseBox([t1], tile(), NOW)).toEqual({ kind: 'ready', dishes: 1, of: 2 });
    // the hub's tile: no Pass Ready while the Naan cooks (03b KQ1-1), ready_units 0 — the Karahi stays servable (QA19-4 kept it)
    expect(promiseBox([t1], tile({ ready_units: 0, counter_ready_units: 0 }), NOW)).toEqual({ kind: 'ready', dishes: 1, of: 2 });
    expect(readyServe([t1]).lines).toEqual([{ order_id: 'O1', order_item_ids: ['karahi'] }]);
    const both = round('O1', [line('karahi', { stage: 'done' }), line('naan', { stage: 'done' })], { promise_ms: NOW + 5 * MIN });
    expect(promiseBox([both], tile(), NOW)).toEqual({ kind: 'ready', dishes: 2 });
  });

  // ⚠️ QA19-4 (MAJOR, regression of QA13-1 / QA14-13): the Pass handed T2's two dishes to Bilal (the Ready closed, the
  // tile's ready_units 0, "Cooking · Food 5:19"): the sheet read "2 dishes ready, take now". One state: the box counts
  // only food really waiting (the tile's Pass Ready dishes, + the counter's), never food already handed to someone
  it('[QA19-4] after a Pass hand-over the box follows the tile: no ready food → Food together at, never "take now"', () => {
    const t2 = round('O1', [line('karahi', { stage: 'done' }), line('tikka', { stage: 'done' })], { promise_ms: NOW + 4 * MIN });
    expect(promiseBox([t2], tile({ ready_units: 2, counter_ready_units: 0 }), NOW)).toEqual({ kind: 'ready', dishes: 2 });
    expect(promiseBox([t2], tile({ ready_units: 0, counter_ready_units: 0 }), NOW)).toEqual({ kind: 'together', at_ms: NOW + 4 * MIN, minutes: 4, karahi: false, held: false });
    // one of the two handed over, the other still at the Pass: 1 of 2
    expect(promiseBox([t2], tile({ ready_units: 1, counter_ready_units: 0 }), NOW)).toEqual({ kind: 'ready', dishes: 1, of: 2 });
  });

  // ⚠️ QA19-35: "2 dishes ready, take now" did not say which — the box names the ready dishes
  it('[QA19-35] the ready dishes by name ("1 × lassi, 2 × tikka"), the ones the waiter takes now', () => {
    const r = round('O1', [line('lassi', { stage: 'done' }), line('tikka', { stage: 'done', live_units: 2, units: 2, quantity: 2 }), line('karahi', { stage: 'cooking' })], { promise_ms: NOW + 4 * MIN });
    expect(readyNames([r])).toBe('1 × lassi, 2 × tikka');
    expect(readyNames([round('O2', [line('karahi', { stage: 'cooking' })])])).toBe('');
  });

  it('Late wins over everything: a fired food line not at the pass past its promise; minutes since the earliest late promise', () => {
    const late = round('O1', [line('mutton', { stage: 'cooking' }), line('salad', { stage: 'done' })], { promise_ms: NOW - 6 * MIN });
    expect(promiseBox([late], tile({ bill_requested_at: NOW - 2 * MIN }), NOW)).toEqual({ kind: 'late', due_ms: NOW - 6 * MIN, minutes: 6 });
    // at the pass only (done) past the promise: Ready, not Late
    const atPass = round('O1', [line('salad', { stage: 'done' })], { promise_ms: NOW - 6 * MIN });
    expect(promiseBox([atPass], tile(), NOW)).toEqual({ kind: 'ready', dishes: 1 });
    // ⚠️ 02a v1.1.20 DN-57 (QA14-13): one state with the tile — only counter drinks ready → "Drinks ready at the counter"
    expect(promiseBox([atPass], tile({ ready_units: 0, counter_ready_units: 1 }), NOW)).toEqual({ kind: 'ready', dishes: 1, drinks: true });
    expect(promiseBox([atPass], tile({ ready_units: 1, counter_ready_units: 1 }), NOW)).toEqual({ kind: 'ready', dishes: 1 });
    // an unfired line is not late (the kitchen has not got it)
    const unfired = round('O1', [line('kheer', { stage: 'added', fired: false })], { promise_ms: NOW - 6 * MIN });
    expect(promiseBox([unfired], tile(), NOW)?.kind).not.toBe('late');
  });

  it('[03a v1.2.18 LN-1 / LN-6, 02b v1.0.45 DN-B41] Late = waiterLate over the hub\'s in_flight: not at P, 1 min at P+1 ms; in_flight false never late', () => {
    const r = (o: Partial<SeatingOrder>) => round('O1', [line('mutton', { stage: 'cooking' })], { promise_ms: NOW, ...o });
    expect(promiseBox([r({ in_flight: true })], tile(), NOW)?.kind).toBe('together');
    expect(promiseBox([r({ in_flight: true })], tile(), NOW + 1)).toEqual({ kind: 'late', due_ms: NOW, minutes: 1 });
    expect(promiseBox([r({ in_flight: true })], tile(), NOW + 5 * MIN + 1_000)).toEqual({ kind: 'late', due_ms: NOW, minutes: 6 });
    // the hub says no food in flight (a line cooking past P that the engine does not count) → not late
    expect(promiseBox([r({ in_flight: false })], tile(), NOW + 10 * MIN)?.kind).not.toBe('late');
  });

  it('[02b v1.0.45 DN-B39] Food together at is @pos/domain foodTogetherAt: a billed round does not count, as on the tile', () => {
    const food = round('O2', [line('karahi')], { promise_ms: NOW + 12 * MIN });
    const billed = round('O3', [line('tikka')], { promise_ms: NOW + 30 * MIN, billed: true });
    expect(promiseBox([food, billed], tile(), NOW)).toMatchObject({ kind: 'together', at_ms: NOW + 12 * MIN });
  });

  it('Ready: Σ live units of food at the pass; then Bill asked (n min, printed when a check bill came after the ask)', () => {
    const r = round('O1', [line('tikka', { stage: 'done' }), line('naan', { stage: 'done', units: 2, live_units: 2 }), line('lassi', { is_food: false, stage: 'done' })]);
    expect(promiseBox([r], tile({ bill_requested_at: NOW - MIN }), NOW)).toEqual({ kind: 'ready', dishes: 3 });
    const served = round('O1', [line('tikka', { stage: 'served', served_at: NOW - MIN })]);
    expect(promiseBox([served], tile({ bill_requested_at: NOW - 6 * MIN }), NOW)).toEqual({ kind: 'bill', asked_at: NOW - 6 * MIN, minutes: 6, printed: false });
    expect(promiseBox([served], tile({ bill_requested_at: NOW - 6 * MIN, check_printed_at: NOW - MIN }), NOW)).toMatchObject({ kind: 'bill', printed: true });
    // ⚠️ 02a v1.1.17 DN-33 (QA2 D2-15): the ask this tablet holds (DN-19c) is "Asking…", never "Bill asked"
    expect(promiseBox([served], tile(), NOW, NOW)).toEqual({ kind: 'asking' });
    expect(promiseBox([served], tile(), NOW)).toBeNull();
  });

  it('[02a v1.1.17 DN-33] the 5 s hold is its own kind "asking"; "Bill asked" only once bill_requested_at is set', () => {
    const served = round('O1', [line('tikka', { stage: 'served', served_at: NOW - MIN })]);
    expect(promiseBox([served], tile(), NOW, NOW)).toEqual({ kind: 'asking' });
    expect(promiseBox([served], tile({ bill_requested_at: NOW - 2 * MIN }), NOW, NOW)).toMatchObject({ kind: 'bill', minutes: 2 });
  });

  // ⚠️ 02a v1.1.18 DN-51 changed this: a paid bill's food not yet served DOES count for Late / Ready (see DN-51 below);
  // its served food, and a cancelled round, never count; Food together at stays on the current bill
  it('a paid earlier bill\'s served rounds and cancelled rounds never count (02b QA7-7, 02a v1.1.18 DN-51)', () => {
    const paid = round('O1', [line('tikka', { stage: 'served', served_at: NOW - 20 * MIN })], { billed: true, billed_at: NOW - 30 * MIN, promise_ms: NOW - 25 * MIN });
    const cancelled = round('O2', [line('kebab', { stage: 'cooking' })], { cancelled: true, promise_ms: NOW - 6 * MIN });
    const now = round('O3', [line('karahi')], { promise_ms: NOW + 8 * MIN });
    expect(promiseBox([paid, cancelled, now], tile(), NOW)).toMatchObject({ kind: 'together', minutes: 8 });
  });
});

describe('[02a #115] Served all n: the ready, weighed, unserved food lines only', () => {
  it('one entry per round; an unweighed line, a served line, a drink, a held round and a queued line are left out', () => {
    const a = round('O1', [line('tikka', { stage: 'done' }), line('fish', { stage: 'done', sale_unit: 'g', quantity: null, line_total_minor: null }), line('cola', { is_food: false, stage: 'done' })]);
    const b = round('O2', [line('naan', { stage: 'done', units: 2, live_units: 2 }), line('raita', { stage: 'served', served_at: NOW })]);
    const held = round('O3', [line('naan2', { stage: 'done' })], { held: true });
    const c = round('O4', [line('kebab', { stage: 'done' })]);
    expect(readyServe([a, b, held, c], new Set(['kebab']))).toEqual({
      lines: [
        { order_id: 'O1', order_item_ids: ['tikka'] },
        { order_id: 'O2', order_item_ids: ['naan'] },
      ],
      dishes: 3,
    });
    expect(readyServe([round('O1', [line('karahi')])])).toEqual({ lines: [], dishes: 0 });
  });
});

describe('[02a #113] the four slots: Add · Serve · Bill · More, always drawn', () => {
  const act = (id: SheetAction['id'], o: Partial<SheetAction> = {}): SheetAction => ({ id, off: null, needsHub: false, ...o });
  const model = (o: Partial<SheetModel> = {}): SheetModel => ({
    title: { kind: 'mine' },
    primary: act('add_items'),
    acts: [act('bill'), act('call'), act('hand'), act('more')],
    more: [act('move'), act('join'), act('split')],
    note: null,
    offline: false,
    lockedBy: null,
    ownElsewhere: false,
    ...o,
  });

  it('mine with food ready: all live; More holds call, hand and the party moves, unchanged in order', () => {
    const { slots, more } = slotsOf({ model: model(), ready: 3, canServe: true, askedAt: null, now: NOW });
    expect(slots.map((s) => [s.id, s.off, s.sub.kind])).toEqual([
      ['add', false, 'add'],
      ['serve', false, 'serve'],
      ['bill', false, 'bill'],
      ['more', false, 'more'],
    ]);
    expect(slots[1].sub).toEqual({ kind: 'serve', n: 3 });
    expect(more.map((a) => a.id)).toEqual(['call', 'hand', 'move', 'join', 'split']);
  });

  it('#119 locked by another: Add greyed "Ali is ordering"; Serve and Bill stay; nothing ready → Serve greyed "nothing ready"', () => {
    const { slots } = slotsOf({ model: model({ primary: act('add_items', { busy: true }), lockedBy: { name: 'Ali' } }), ready: 0, canServe: true, askedAt: null, now: NOW });
    expect(slots.map((s) => [s.id, s.off])).toEqual([
      ['add', true],
      ['serve', true],
      ['bill', false],
      ['more', false],
    ]);
    expect(slots[0].sub).toEqual({ kind: 'add_locked', name: 'Ali' });
    expect(slots[1].sub).toEqual({ kind: 'serve_none' });
  });

  it('[02a v1.1.17 DN-33] the Bill slot reads "Asking…" while this tablet holds the ask; "asked · n min" once the hub has it', () => {
    expect(slotsOf({ model: model(), ready: 0, canServe: true, askedAt: null, asking: true, now: NOW }).slots[2].sub).toEqual({ kind: 'bill_asking' });
    expect(slotsOf({ model: model(), ready: 0, canServe: true, askedAt: NOW - MIN, asking: false, now: NOW }).slots[2].sub).toEqual({ kind: 'bill_asked', minutes: 1 });
  });

  it('#109 an asked seating: Bill reads "asked · n min" (a tap sends nothing more); no take-order → Bill and Add greyed, never removed', () => {
    expect(slotsOf({ model: model(), ready: 0, canServe: true, askedAt: NOW - 6 * MIN, now: NOW }).slots[2].sub).toEqual({ kind: 'bill_asked', minutes: 6 });
    const waiter = slotsOf({ model: model({ primary: null, acts: [], more: [] }), ready: 2, canServe: true, askedAt: null, now: NOW });
    expect(waiter.slots.map((s) => [s.id, s.off])).toEqual([
      ['add', true],
      ['serve', false],
      ['bill', true],
      ['more', true],
    ]);
  });
});

// ⚠️ 02a v1.1.18 DN-51 (QA12-4): the paid sheet's Late (and Ready) read every live round of the seating — the paid bill's
// included, also after "Start a new bill" — as the hub's late_promise_ms; Bill asked / Food together stay on the current bill
describe('[02a v1.1.18 DN-51] Late and Ready over every live round of the seating', () => {
  const paidLate = round('O1', [line('karahi', { stage: 'cooking' })], { billed: true, billed_at: NOW - 2 * MIN, promise_ms: NOW - 7 * MIN });
  const paidReady = round('O1', [line('karahi', { stage: 'done' })], { billed: true, billed_at: NOW - 2 * MIN, promise_ms: NOW - 7 * MIN });
  const chai = round('O2', [line('chai', { is_food: false, stage: 'added', fired: false })], { promise_ms: NOW + 10 * MIN });

  it('paid, the karahi still cooking past its promise → Late 7, the same minutes as waiterLate on the tile', () => {
    expect(promiseBox([paidLate], tile(), NOW)).toEqual({ kind: 'late', due_ms: NOW - 7 * MIN, minutes: 7 });
  });
  it('after "Start a new bill" (chai on an open bill) the paid bill\'s late karahi still reads Late; at the Pass it is Ready and Serve sends it', () => {
    expect(promiseBox([paidLate, chai], tile(), NOW)).toEqual({ kind: 'late', due_ms: NOW - 7 * MIN, minutes: 7 });
    expect(promiseBox([paidReady, chai], tile(), NOW)).toEqual({ kind: 'ready', dishes: 1 });
    expect(readyServe([paidReady, chai]).lines).toEqual([{ order_id: 'O1', order_item_ids: ['karahi'] }]);
  });
  it('a cancelled round never counts', () => {
    expect(promiseBox([{ ...paidLate, cancelled: true }, chai], tile(), NOW)?.kind).not.toBe('late');
  });
});

// ⚠️ 02a v1.1.18 DN-48 (QA12-1 (1)(3)): the paid sheet is the U3 sheet — Start a new bill · Serve · Bill "Paid" · Clean
describe('[02a v1.1.18 DN-48] the paid sheet\'s slots', () => {
  const act = (id: SheetAction['id'], o: Partial<SheetAction> = {}): SheetAction => ({ id, off: null, needsHub: true, ...o });
  const paidModel = (o: Partial<SheetModel> = {}): SheetModel => ({
    title: { kind: 'mine' },
    primary: null,
    acts: [act('new_bill'), act('mark_clean', { needsHub: false })],
    more: [],
    note: null,
    offline: false,
    lockedBy: null,
    ownElsewhere: false,
    ...o,
  });

  it('"Paid · 1 coming": Start a new bill · Serve "1 ready" · Bill greyed "Paid" · Clean (mark_clean); no More', () => {
    const { slots, more } = slotsOf({ model: paidModel(), ready: 1, canServe: true, askedAt: null, now: NOW, paid: { kind: 'coming', n: 1 } });
    expect(slots.map((s) => [s.id, s.off, s.sub.kind, s.action?.id ?? null])).toEqual([
      ['add', false, 'new_bill', 'new_bill'],
      ['serve', false, 'serve', null],
      ['bill', true, 'bill_paid', null],
      ['clean', false, 'clean', 'mark_clean'],
    ]);
    expect(slots[3].sub).toEqual({ kind: 'clean', n: 1 });
    expect(more).toEqual([]);
  });
  it('no take-order / no clean grant → Start a new bill and Clean greyed, still drawn', () => {
    const { slots } = slotsOf({ model: paidModel({ acts: [] }), ready: 0, canServe: false, askedAt: null, now: NOW, paid: { kind: 'paid' } });
    expect(slots.map((s) => [s.id, s.off])).toEqual([
      ['add', true],
      ['serve', true],
      ['bill', true],
      ['clean', true],
    ]);
    expect(slots[3].sub).toEqual({ kind: 'clean', n: 0 });
  });
});
