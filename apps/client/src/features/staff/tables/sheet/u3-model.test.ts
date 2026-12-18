import { describe, expect, it } from 'vitest';
import type { SeatingLine, SeatingOrder } from '../../orders/contracts';
import type { SheetAction, SheetModel } from './actions';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import type { MapTile } from '../contracts';
import { tileFace, withYouText } from '../map/FloorTile';
import { legendKey } from '../map/filters';
import { preTicked, promiseBox, readyServe, serveGroups, serveSlot, serveWhere, slotsOf, type BoxTile } from './u3-model';

/** the pre-v1.1.31 names (an older hub: every done dish, DN-81 / DN-90) */
const readyNames = (orders: SeatingOrder[]): string => serveGroups(orders, null).with_you.names;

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
const tile = (o: Partial<MapTile> = {}): BoxTile => ({ state: 'ORDERED', bill_requested_at: null, check_printed_at: null, ...o });

// ⚠️ 02a v1.1.29 DN-86 (QA21-4 MAJOR): the box's kind is the tile's face (tileFace, the one function), with the tile's
// own numbers; the rounds add only the held / naan detail
describe('[02a #114; v1.1.29 DN-86] the promise box = the tile\'s face: Late → Food ready → With you → Bill asked → Food at', () => {
  it('Food at = the tile\'s next_promise_ms; a plain held round says "Held"; a naan round "Karahi lands"', () => {
    const food = round('O2', [line('karahi')], { promise_ms: NOW + 12 * MIN });
    const held = round('O4', [line('naan', { stage: 'added', fired: false })], { held: true, promise_ms: NOW + 40 * MIN });
    const naan = round('O5', [line('naan', { stage: 'added', fired: false })], { held: true, held_after: 'karahi', promise_ms: null });
    expect(promiseBox([food], tile({ next_promise_ms: NOW + 12 * MIN }), NOW)).toEqual({ kind: 'together', at_ms: NOW + 12 * MIN, minutes: 12, karahi: false, held: false });
    expect(promiseBox([food, held], tile({ next_promise_ms: NOW + 12 * MIN, held_orders: 1 }), NOW)).toEqual({ kind: 'together', at_ms: NOW + 12 * MIN, minutes: 12, karahi: false, held: true });
    expect(promiseBox([food, naan], tile({ next_promise_ms: NOW + 12 * MIN, held_orders: 1 }), NOW)).toEqual({ kind: 'together', at_ms: NOW + 12 * MIN, minutes: 12, karahi: true, held: false });
    expect(promiseBox([food], tile(), NOW)).toBeNull();
  });

  it('Late wins over everything, minutes live from late_promise_ms (waiterLate)', () => {
    const r = [round('O1', [line('mutton')], { promise_ms: NOW - 6 * MIN })];
    expect(promiseBox(r, tile({ late_promise_ms: NOW - 6 * MIN, ready_units: 2, handed_units: 1, bill_requested_at: NOW - 2 * MIN }), NOW)).toEqual({ kind: 'late', due_ms: NOW - 6 * MIN, minutes: 6 });
    expect(promiseBox(r, tile({ late_promise_ms: NOW }), NOW)?.kind).not.toBe('late');
    expect(promiseBox(r, tile({ late_promise_ms: NOW }), NOW + 1)).toEqual({ kind: 'late', due_ms: NOW, minutes: 1 });
  });

  it('Food ready = the tile\'s Pass Ready dishes; a done dish the Pass has not marked Ready is not "ready" on the sheet either', () => {
    const r = [round('O1', [line('karahi', { stage: 'done' }), line('naan', { stage: 'added' })], { promise_ms: NOW + 5 * MIN })];
    expect(promiseBox(r, tile({ ready_units: 2 }), NOW)).toEqual({ kind: 'ready', dishes: 2 });
    expect(promiseBox(r, tile({ ready_units: 1, cooking_rounds: 1 }), NOW)).toEqual({ kind: 'ready', dishes: 1, cooking: 1 });
    // DN-70's sheet-only "1 of 2" is gone: no Pass Ready → the tile's Cooking · Food at; the Serve slot still offers the dish
    expect(promiseBox(r, tile({ next_promise_ms: NOW + 5 * MIN, cooking_rounds: 1 }), NOW)).toMatchObject({ kind: 'together', at_ms: NOW + 5 * MIN });
    expect(readyServe(r).lines).toEqual([{ order_id: 'O1', order_item_ids: ['karahi'] }]);
  });

  it('[02a v1.1.20 DN-57] the counter\'s ready items alone → "Ready at the counter" (the tile\'s Counter ready)', () => {
    expect(promiseBox([], tile({ counter_ready_units: 1 }), NOW)).toEqual({ kind: 'ready', dishes: 1, drinks: true });
    expect(promiseBox([], tile({ counter_ready_units: 1, ready_units: 1 }), NOW)).toEqual({ kind: 'ready', dishes: 1 });
  });

  // ⚠️ QA19-35: "2 dishes ready, take now" did not say which — the box names the ready dishes
  it('[QA19-35] the ready dishes by name ("1 × lassi, 2 × tikka"), the ones the waiter takes now', () => {
    const r = round('O1', [line('lassi', { stage: 'done' }), line('tikka', { stage: 'done', live_units: 2, units: 2, quantity: 2 }), line('karahi', { stage: 'cooking' })], { promise_ms: NOW + 4 * MIN });
    expect(readyNames([r])).toBe('1 × lassi, 2 × tikka');
    expect(readyNames([round('O2', [line('karahi', { stage: 'cooking' })])])).toBe('');
  });

  // ⚠️ 02a v1.1.29 DN-90 (QA21-26): two lines of one dish (two rounds, or sent one by one) read "2 × Soft drink"
  it('[02a v1.1.29 DN-90, QA21-26] the same dish on two lines is one name with the units added: "2 × Soft drink"', () => {
    const a = round('O1', [line('sd1', { name: 'Soft drink', stage: 'done' }), line('t1', { name: 'Tikka', stage: 'done' })]);
    const b = round('O2', [line('sd2', { name: 'Soft drink', stage: 'done' }), line('sd3', { name: 'Soft drink', stage: 'cooking' })]);
    expect(readyNames([a, b])).toBe('2 × Soft drink, 1 × Tikka');
  });

  it('Bill asked (n min, printed when a check bill came after the ask); the 5 s hold is "asking" (DN-33)', () => {
    const served = [round('O1', [line('tikka', { stage: 'served', served_at: NOW - MIN })])];
    expect(promiseBox(served, tile({ bill_requested_at: NOW - 6 * MIN }), NOW)).toEqual({ kind: 'bill', asked_at: NOW - 6 * MIN, minutes: 6, printed: false });
    expect(promiseBox(served, tile({ bill_requested_at: NOW - 6 * MIN, check_printed_at: NOW - MIN }), NOW)).toMatchObject({ kind: 'bill', printed: true });
    expect(promiseBox(served, tile(), NOW, NOW)).toEqual({ kind: 'asking' });
    expect(promiseBox(served, tile({ bill_requested_at: NOW - 2 * MIN }), NOW, NOW)).toMatchObject({ kind: 'bill', minutes: 2 });
    expect(promiseBox(served, tile(), NOW)).toBeNull();
    // Ready wins over the ask (as the tile)
    expect(promiseBox(served, tile({ bill_requested_at: NOW - MIN, ready_units: 3 }), NOW)).toEqual({ kind: 'ready', dishes: 3 });
  });

  it('[02a v1.1.18 DN-51] a paid table: Late / Ready lead (the tile\'s face), else "Paid · N coming" with the food time', () => {
    const paid = { state: 'NEEDS_CLEANING' as const, food_pending: true, unserved_count: 1 };
    expect(promiseBox([], tile({ ...paid, late_promise_ms: NOW - 7 * MIN }), NOW)).toEqual({ kind: 'late', due_ms: NOW - 7 * MIN, minutes: 7 });
    expect(promiseBox([], tile({ ...paid, ready_units: 1 }), NOW)).toEqual({ kind: 'ready', dishes: 1 });
    expect(promiseBox([], tile({ ...paid, next_promise_ms: NOW + 3 * MIN }), NOW)).toMatchObject({ kind: 'together', at_ms: NOW + 3 * MIN });
  });
});

// ⚠️ 02a v1.1.29 DN-86 (QA21-4 MAJOR): the report's four tables — the tile and the sheet read ONE state (tileFace)
describe('[QA21-4] tile and sheet: one state from one function', () => {
  const both = (o: Partial<MapTile>, orders: SeatingOrder[] = []) => {
    const full = { ...TILE, ...o } as MapTile;
    const f = tileFace(full, NOW);
    return { tile: [f.kind, f.vars === undefined ? t(f.word) : fill(t(f.word), f.vars), f.number?.value ?? null, f.paid === true], box: promiseBox(orders, full, NOW)?.kind ?? null };
  };

  it('T2 / T4: everything cooked and handed over → "With you · serve now" on both (was "Cooking · Food 12:02")', () => {
    const r = [round('O1', [line('karahi', { stage: 'done' }), line('tikka', { stage: 'done' })], { promise_ms: NOW + 2 * MIN })];
    expect(both({ handed_units: 2, cooking_rounds: 0, next_promise_ms: null }, r)).toEqual({ tile: ['with_you', 'With you', 'serve now', false], box: 'with_you' });
    expect(promiseBox(r, { ...TILE, handed_units: 2, cooking_rounds: 0 } as MapTile, NOW)).toEqual({ kind: 'with_you', dishes: 2, cooking: 0 });
  });

  it('T1: round 1 handed over, round 2 still cooking → "With you · 1 round cooking" on both (was tile Cooking, sheet "3 of 4 ready")', () => {
    const r = [round('O1', [line('a', { stage: 'done', units: 3, live_units: 3 })], { promise_ms: NOW - MIN }), round('O2', [line('b')], { promise_ms: NOW + 10 * MIN })];
    expect(both({ handed_units: 3, cooking_rounds: 1, next_promise_ms: NOW + 10 * MIN }, r)).toEqual({ tile: ['with_you', 'With you', '1 round cooking', false], box: 'with_you' });
    expect(promiseBox(r, { ...TILE, handed_units: 3, cooking_rounds: 1 } as MapTile, NOW)).toEqual({ kind: 'with_you', dishes: 3, cooking: 1 });
    expect(withYouText(2)).toBe('2 rounds cooking');
  });

  it('T5 + T6: 3 at the Pass, 3 handed over → both "Food ready · 3" (never "3 of 6 ready · the rest is still cooking")', () => {
    const r = [round('O1', [line('a', { stage: 'done', units: 3, live_units: 3 })]), round('O2', [line('naan', { stage: 'done', units: 3, live_units: 3 })])];
    expect(both({ ready_units: 3, handed_units: 3, cooking_rounds: 0 }, r)).toEqual({ tile: ['ready', 'Food ready', 'Ready · 3', false], box: 'ready' });
    expect(promiseBox(r, { ...TILE, ready_units: 3, handed_units: 3 } as MapTile, NOW)).toEqual({ kind: 'ready', dishes: 3 });
  });

  it('T7: paid, 2 ready at the Pass → tile and sheet both "Food ready" with the Paid chip (was sheet chip "Paid · 2 coming")', () => {
    expect(both({ state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 2, ready_units: 2 })).toEqual({ tile: ['ready', 'Food ready', 'Ready · 2', true], box: 'ready' });
    // nothing at the Pass, nothing handed: both "Paid · 2 coming"
    expect(both({ state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 2 })).toEqual({ tile: ['food', 'Paid · 2 coming', null, false], box: null });
  });

  it('the legend counts With you under Ready', () => {
    expect(legendKey({ ...TILE, handed_units: 1 } as MapTile)).toBe('READY');
  });
});

// ⚠️ 02a v1.1.29 DN-87 (QA21-14 MINOR): T1 promised 11:57, then a second round (12:07): the box keeps the earliest promise
// still owed — the tile's next_promise_ms (the hub's nextFoodAt) — and says "Next food at"
describe('[QA21-14] the earliest promise still owed', () => {
  it('the box reads the tile\'s next_promise_ms ("Next food at"), the same time as the tile, never the newer round\'s', () => {
    const r = [round('O1', [line('a')], { promise_ms: NOW + 2 * MIN }), round('O2', [line('b')], { promise_ms: NOW + 12 * MIN })];
    expect(promiseBox(r, tile({ next_promise_ms: NOW + 2 * MIN, cooking_rounds: 2 }), NOW)).toMatchObject({ kind: 'together', at_ms: NOW + 2 * MIN, minutes: 2 });
    expect(t('dn.prom.together_k')).toBe('Next food at');
  });
});

const TILE: MapTile = {
  table_id: 'T1',
  name: 'T1',
  seats: 4,
  archived: false,
  state: 'ORDERED',
  seating_id: 'S1',
  party_size: 4,
  primary_table_id: 'T1',
  joined_table_names: ['T1'],
  holder: { staff_id: 'S_BILAL', name: 'Bilal' },
  assignee: null,
  lock: null,
  opened_at: NOW - 30 * MIN,
  bill_requested_at: null,
  live_order_count: 1,
  next_promise_ms: null,
  ready_lines: 0,
  late_min: null,
  held_orders: 0,
};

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

// ⚠️ 02a v1.1.31 DN-94 (QA23-1 MAJOR, QA23-9): "With you" and "Served all" are the units the Pass handed over (and the
// counter's), never every done line; the heading counts exactly what the box lists; what is shown is what is sent
describe('[02a v1.1.31 DN-94, QA23-1] With you / Served all from the hand-over state', () => {
  // T2: round 1 Paye, Halwa Puri, Beef Nihari handed over at 00:07; round 2 Mutton Karahi Half done, still at the Pass
  const t2 = [
    round('R1', [line('paye', { name: 'Paye', stage: 'done' }), line('puri', { name: 'Halwa Puri', stage: 'done' }), line('nihari', { name: 'Beef Nihari', stage: 'done' })]),
    round('R2', [line('karahi', { name: 'Mutton Karahi — Half', stage: 'done' })]),
  ];
  const t2tile = { ...TILE, handed_units: 3, handed_item_ids: ['paye', 'puri', 'nihari'], counter_item_ids: [] } as MapTile;

  it('T2: "With you · 3 dishes" lists the 3 handed dishes; the karahi reads "Ready at the Pass"; Served all 3 sends round 1 only', () => {
    const g = serveGroups(t2, t2tile);
    expect(g.with_you).toMatchObject({ names: '1 × Paye, 1 × Halwa Puri, 1 × Beef Nihari', dishes: 3, ids: ['paye', 'puri', 'nihari'] });
    expect(g.at_pass).toMatchObject({ names: '1 × Mutton Karahi — Half', dishes: 1, ids: ['karahi'] });
    // ⚠️ DN-96: its own per-dish "Served (I took it)" serves exactly the karahi
    expect(g.at_pass.entries).toEqual([{ name: 'Mutton Karahi — Half', units: 1, lines: [{ order_id: 'R2', order_item_ids: ['karahi'] }] }]);
    expect(g.serve).toEqual({ lines: [{ order_id: 'R1', order_item_ids: ['paye', 'puri', 'nihari'] }], dishes: 3 });
    expect(promiseBox(t2, t2tile, NOW)).toEqual({ kind: 'with_you', dishes: 3, cooking: 0 });
  });

  it('T3: round 1 handed, Chicken Tikka (round 2) still at the Pass → never under "with you", never in Served all', () => {
    const t3 = [round('R1', [line('a', { name: 'Seekh', stage: 'done', units: 3, live_units: 3 })]), round('R2', [line('tikka', { name: 'Chicken Tikka', stage: 'done' })])];
    const g = serveGroups(t3, { handed_item_ids: ['a'], counter_item_ids: [] });
    expect(g.serve.lines.flatMap((l) => l.order_item_ids)).toEqual(['a']);
    expect(g.at_pass.names).toBe('1 × Chicken Tikka');
    expect(g.serve.dishes).toBe(3);
  });

  it('nothing handed over: Served all sends nothing (food Ready at the Pass is the Pass\'s to hand over); the counter\'s items still go', () => {
    const r = [round('R1', [line('karahi', { stage: 'done' }), line('chai', { name: 'Chai', stage: 'done' })])];
    const g = serveGroups(r, { handed_item_ids: [], counter_item_ids: ['chai'] });
    expect(g.serve).toEqual({ lines: [{ order_id: 'R1', order_item_ids: ['chai'] }], dishes: 1 });
    expect(g.at_pass.ids).toEqual(['karahi']);
  });

  it('[QA23-9] T1: "1 dish" never lists 3 — the heading is the handed dish, the counter\'s two are their own row; Served all 3 = 1 + 2', () => {
    const r = [round('R1', [line('puri', { name: 'Halwa Puri', stage: 'done' }), line('chai', { name: 'Chai', stage: 'done' }), line('sd', { name: 'Soft drink', stage: 'done' })])];
    const tl = { ...TILE, handed_units: 1, counter_ready_units: 2, handed_item_ids: ['puri'], counter_item_ids: ['chai', 'sd'] } as MapTile;
    const g = serveGroups(r, tl);
    const box = promiseBox(r, tl, NOW);
    expect(box).toEqual({ kind: 'with_you', dishes: 1, cooking: 0 });
    expect(g.with_you.names).toBe('1 × Halwa Puri');
    expect(g.counter.names).toBe('1 × Chai, 1 × Soft drink');
    expect(g.serve.dishes).toBe(g.with_you.dishes + g.counter.dishes);
  });

  it('shown = sent: for any mix, Served all n\'s n = Σ units of the lines its MarkServed names; the heading = Σ units of the names it lists', () => {
    const mixes: Array<[SeatingOrder[], MapTile]> = [
      [t2, t2tile],
      [[round('R1', [line('x', { stage: 'done', units: 2, live_units: 2 }), line('y', { stage: 'done' }), line('z', { stage: 'cooking' })])], { ...TILE, handed_units: 2, handed_item_ids: ['x'], counter_item_ids: ['y'] } as MapTile],
      [[round('R1', [line('x', { stage: 'done', units: 2, live_units: 2 })]), round('R2', [line('y', { stage: 'done' })])], { ...TILE, ready_units: 1, handed_units: 2, handed_item_ids: ['x'], counter_item_ids: [] } as MapTile],
    ];
    for (const [orders, tl] of mixes) {
      const g = serveGroups(orders, tl);
      const units = new Map(orders.flatMap((o) => o.lines).map((l) => [l.order_item_id, l.live_units]));
      const sent = g.serve.lines.flatMap((l) => l.order_item_ids).reduce((n, id) => n + (units.get(id) ?? 0), 0);
      expect(sent).toBe(g.serve.dishes);
      const box = promiseBox(orders, tl, NOW)!;
      const listed = box.kind === 'with_you' ? g.with_you : box.kind === 'ready' ? (box.drinks === true ? g.counter : g.at_pass) : null;
      const sumOfNames = (listed?.names ?? '').split(', ').filter((x) => x !== '').reduce((n, x) => n + Number(x.split(' × ')[0]), 0);
      expect(box.kind === 'with_you' || box.kind === 'ready' ? box.dishes : 0).toBe(sumOfNames);
    }
  });

  it('a queued MarkServed line and a served line are in no group; an older hub (no id lists) offers every done line as before', () => {
    const g = serveGroups(t2, t2tile, new Set(['paye']));
    expect(g.with_you.ids).toEqual(['puri', 'nihari']);
    const old = serveGroups(t2, null);
    expect(old.legacy).toBe(true);
    expect(old.serve.dishes).toBe(4);
  });

  it('[DN-94 (b)] serveWhere — one line\'s place: with you / the counter / at the Pass / not ready', () => {
    const tl = { handed_item_ids: ['h'], counter_item_ids: ['c'] };
    expect(serveWhere(line('h', { stage: 'done' }), tl)).toBe('with_you');
    expect(serveWhere(line('c', { stage: 'done' }), tl)).toBe('counter');
    expect(serveWhere(line('p', { stage: 'done' }), tl)).toBe('at_pass');
    expect(serveWhere(line('k', { stage: 'cooking' }), tl)).toBeNull();
    expect(serveWhere(line('s', { stage: 'served', served_at: NOW }), tl)).toBeNull();
    expect(serveWhere(line('p', { stage: 'done' }), null)).toBe('with_you');
  });

});

// ⚠️ 02a v1.1.31 DN-96 (QA23-1 with QA16-2: bulk vs deliberate): bulk = handed over (+ counter); a dish at the Pass has
// its own deliberate button; Mark served pre-ticks only bulk; every button sends what it shows
describe('[02a v1.1.31 DN-96] bulk vs deliberate', () => {
  it('QA16-2: Karahi done, Naan cooking, nothing handed → Served all sends nothing; the Karahi\'s own button sends the Karahi', () => {
    const r = [round('R1', [line('karahi', { name: 'Chicken Karahi — Half', stage: 'done' }), line('naan', { name: 'Naan', stage: 'cooking' })])];
    const g = serveGroups(r, { handed_item_ids: [], counter_item_ids: [] });
    expect(g.serve).toEqual({ lines: [], dishes: 0 });
    expect(g.at_pass.entries).toEqual([{ name: 'Chicken Karahi — Half', units: 1, lines: [{ order_id: 'R1', order_item_ids: ['karahi'] }] }]);
  });

  it('shown = sent for every per-dish button: an entry\'s units = Σ live units of the lines it sends (two lines of one dish, two rounds)', () => {
    const r = [
      round('R1', [line('a', { name: 'Naan', stage: 'done', units: 2, live_units: 2 }), line('b', { name: 'Tikka', stage: 'done' })]),
      round('R2', [line('c', { name: 'Naan', stage: 'done' })]),
    ];
    const g = serveGroups(r, { handed_item_ids: [], counter_item_ids: [] });
    const units = new Map(r.flatMap((o) => o.lines).map((l) => [l.order_item_id, l.live_units]));
    for (const e of g.at_pass.entries) expect(e.lines.flatMap((l) => l.order_item_ids).reduce((n, id) => n + (units.get(id) ?? 0), 0)).toBe(e.units);
    expect(g.at_pass.entries.map((e) => [e.name, e.units])).toEqual([['Naan', 3], ['Tikka', 1]]);
    expect(g.at_pass.entries.reduce((n, e) => n + e.units, 0)).toBe(g.at_pass.dishes);
  });

  it('(3) Mark served pre-ticks handed-over and counter dishes only; a dish done at the Pass is unticked; an older hub ticks every done dish', () => {
    const tl = { handed_item_ids: ['h'], counter_item_ids: ['c'] };
    expect(preTicked(line('h', { stage: 'done' }), tl)).toBe(true);
    expect(preTicked(line('c', { stage: 'done' }), tl)).toBe(true);
    expect(preTicked(line('p', { stage: 'done' }), tl)).toBe(false);
    expect(preTicked(line('k', { stage: 'cooking' }), tl)).toBe(false);
    expect(preTicked(line('p', { stage: 'done' }), null)).toBe(true);
  });
});

// ⚠️ 02a v1.1.33 DN-101 (QA25T-8): T2's sheet read "Food ready at the pass · 1 dish · Take these now" while the Serve slot
// read "nothing ready". The slot counts what the box counts (the same `serveGroups` call).
describe('[02a v1.1.33 DN-101, QA25T-8] the Serve slot counts what the box counts', () => {
  const cases: Array<[string, SeatingOrder[], Parameters<typeof serveGroups>[1]]> = [
    ['at the Pass only (T2: Chicken Tikka done, not handed over)', [round('R1', [line('tikka', { name: 'Chicken Tikka', stage: 'done' })])], { ...TILE, ready_units: 1, handed_item_ids: [], counter_item_ids: [] } as MapTile],
    ['with you', [round('R1', [line('a', { stage: 'done', units: 2, live_units: 2 })])], { ...TILE, handed_units: 2, handed_item_ids: ['a'], counter_item_ids: [] } as MapTile],
    ['counter', [round('R1', [line('chai', { name: 'Chai', stage: 'done' })])], { ...TILE, counter_ready_units: 1, handed_item_ids: [], counter_item_ids: ['chai'] } as MapTile],
    ['with you + at the Pass', [round('R1', [line('a', { stage: 'done' })]), round('R2', [line('k', { name: 'Karahi', stage: 'done', units: 2, live_units: 2 })])], { ...TILE, handed_units: 1, ready_units: 2, handed_item_ids: ['a'], counter_item_ids: [] } as MapTile],
    ['nothing ready', [round('R1', [line('a')])], { ...TILE, handed_item_ids: [], counter_item_ids: [] } as MapTile],
  ];
  for (const [name, orders, tl] of cases) {
    it(name, () => {
      const g = serveGroups(orders, tl);
      const s = serveSlot(g, true);
      if (g.serve.dishes > 0) expect(s).toEqual({ off: false, sub: { kind: 'serve', n: g.serve.dishes } });
      else if (g.at_pass.dishes > 0) expect(s).toEqual({ off: false, sub: { kind: 'serve_pass', n: g.at_pass.dishes } });
      else expect(s).toEqual({ off: true, sub: { kind: 'serve_none' } });
      // the box's number is the slot's number
      const box = promiseBox(orders, tl as BoxTile, NOW);
      if (box !== null && (box.kind === 'ready' || box.kind === 'with_you') && s.sub.kind !== 'serve_none') {
        const shown = box.kind === 'with_you' || box.drinks === true ? g.serve.dishes : g.at_pass.dishes;
        expect(box.dishes).toBe(shown);
      }
      // slotsOf draws the same slot
      const slots = slotsOf({ model: { primary: null, acts: [], more: [], lockedBy: null } as unknown as SheetModel, ready: g.serve.dishes, atPass: g.at_pass.dishes, canServe: true, askedAt: null, now: NOW }).slots;
      expect(slots[1]).toMatchObject({ id: 'serve', ...s });
    });
  }
  it('T2 (QA): "1 at the Pass", never "nothing ready"; without the grant it is off', () => {
    const g = serveGroups(cases[0]![1], cases[0]![2]);
    expect(serveSlot(g, true).sub).toEqual({ kind: 'serve_pass', n: 1 });
    expect(serveSlot(g, false).off).toBe(true);
  });
});
