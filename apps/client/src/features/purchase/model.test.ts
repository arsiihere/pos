import { OrderNeedsResponse } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { boxText, cameLines, cardsOf, EMPTY_ORDER, homeless, itemStates, lookAgain, minorOf, ofToday, readBox, totalOf, wrongPlates, type OrderDraft } from './model';
import { needs, openLine, TODAY } from './test-fixtures';

// 15 v0.3 O-4 – O-9, O-12 (tests T-1, T-5 on the tablet)
const draft = (over: Partial<OrderDraft> = {}): OrderDraft => ({ ...EMPTY_ORDER, ...over });
const states = (d = needs(), o = draft()) => Object.fromEntries(itemStates(OrderNeedsResponse.parse(d), o).map((s) => [s.item.stock_item_id, s]));
let n = 0;
const id = () => `ID${(n += 1)}`;

describe('the sum on the tablet', () => {
  it('40 kg + 4 − 20 = 24 kg; limits 5 / 20 with 4 there = 16 kg; what is not known is asked; enough; by hand', () => {
    const s = states();
    expect([s['CH']!.proposed, s['CH']!.at, s['CH']!.sum.safety]).toEqual([24_000, 'order', 4_000n]);
    expect([s['GM']!.proposed, s['GM']!.at]).toEqual([16_000, 'order']);
    expect([s['TI']!.at, s['TI']!.qty]).toEqual(['look', null]);
    expect([s['OIL']!.at, s['OIL']!.qty]).toEqual(['look', null]);
    expect([s['RI']!.at, s['RI']!.qty]).toEqual(['enough', 0]);
    expect(s['FO']!.at).toBe('by_hand');
  });
  it('plates changed: the sum follows; 0 written = nothing needed', () => {
    expect(states(needs(), draft({ plates: { D1: '85' } }))['CH']!.proposed).toBe(35_000);
    expect(states(needs(), draft({ plates: { D1: '0', D2: '0' } }))['CH']!).toMatchObject({ proposed: 0, at: 'enough' });
  });
  it('[QA P8A-02] a number of plates that is none is never 0: the dish is named and what it uses is not "enough"', () => {
    for (const text of ['۲۵', '2.5', '']) {
      const o = draft({ plates: { D2: text } });
      expect(wrongPlates(needs(), o).map((d) => d.name), text).toEqual(['Chicken biryani']);
      expect(states(needs(), o), text).toMatchObject({ CH: { at: 'order', unread: true }, RI: { at: 'order', unread: true }, GM: { unread: false, proposed: 16_000 } });
    }
    expect(wrongPlates(needs(), draft({ plates: { D1: '0', D2: '1,000' } }))).toEqual([]);
    // O-4: with no sale to copy an empty box is no mistake; its goods are needed in an amount nobody knows
    const gap = needs();
    gap.dishes[1] = { ...gap.dishes[1]!, plates: null };
    gap.items[4] = { ...gap.items[4]!, there: null, why_not: 'never' };
    for (const o of [draft(), draft({ plates: { D2: '' } })]) {
      expect(wrongPlates(gap, o)).toEqual([]);
      expect(states(gap, o)).toMatchObject({ CH: { need_about: true, unread: false }, RI: { at: 'look', need_about: true } });
    }
    expect(wrongPlates(gap, draft({ plates: { D2: 'x' } }))).toHaveLength(1);
  });
  it('[QA P8A-01] a dish with a gap uses it: never counted is asked, not "enough"; what is there then counts', () => {
    const d = needs();
    d.items[4] = { ...d.items[4]!, there: null, why_not: 'never', need_about: true };
    d.dishes[1] = { ...d.dishes[1]!, usage: [d.dishes[1]!.usage[0]!] };
    expect(states(d)['RI']!).toMatchObject({ at: 'look', proposed: null, qty: null });
    expect(states(d, draft({ there: { RI: '2' } }))['RI']!).toMatchObject({ at: 'look', proposed: 0 });
    d.items[4] = { ...d.items[4]!, need_about: false };
    expect(states(d)['RI']!).toMatchObject({ at: 'enough', proposed: 0 });
  });
  it('what a person wrote as there now goes into the sum, and the row stays where it is', () => {
    expect(states(needs(), draft({ there: { TI: '8', OIL: '18' } }))).toMatchObject({ TI: { at: 'look', proposed: 22, qty: 30 }, OIL: { at: 'look', proposed: 0 } });
    expect(states(needs(), draft({ there: { TI: '0' } }))['TI']!.proposed).toBe(30);
  });
  it('on the way: due by the last day; late, waiting and unanswered goods are not counted', () => {
    const at = (l: ReturnType<typeof openLine>, o = draft()) => states(needs({ open_lines: [l] }), o)['CH']!;
    expect(at(openLine(39, 'NS', TODAY, { qty: 10_000 })).proposed).toBe(14_000);
    expect(at(openLine(39, 'NS', '2026-12-30')).proposed).toBe(24_000);
    expect(at(openLine(37, 'NS', '2026-12-27')).proposed).toBe(24_000);
    expect(at(openLine(42, 'NS', '2026-12-29', { waits: true }))).toMatchObject({ proposed: 24_000, waits: [{ order_no: 42 }] });
    const came = openLine(39, 'NS', TODAY, { came: { event_id: 'G1', qty: 12_000, at: 1, supplier_id: null } });
    expect(at(came).proposed).toBe(24_000);
    expect(cameLines(needs({ open_lines: [came] }), draft())).toHaveLength(1);
    const no = draft({ not_it: ['O39-1|G1'] });
    expect(at(came, no).proposed).toBe(0);
    expect(cameLines(needs({ open_lines: [came] }), no)).toEqual([]);
  });
  it('less than nothing left counts as 0 and says so', () => {
    const d = needs();
    d.items[0] = { ...d.items[0]!, there: { ...d.items[0]!.there!, qty: -3_000 } };
    expect(states(d)['CH']!).toMatchObject({ there: 0, below_zero: true, proposed: 44_000 });
    expect(states(d, draft({ there: { CH: '1' } }))['CH']!).toMatchObject({ there: 1_000, below_zero: false });
  });
});

describe('who brings it [O-8]', () => {
  const split = (keep = false) => draft({ lines: { CH: [{ supplier_id: 'KT', text: '12', keep: false }, { supplier_id: 'BF', text: '12', keep }] } });
  it('all to the first; a split; whole packs once, or "Keep 12 kg"', () => {
    expect(states()['CH']!.lines).toMatchObject([{ supplier_id: 'KT', qty: 24_000, packs: null, rate_minor: 170_000 }]);
    expect(states(needs(), split())['CH']!.lines).toMatchObject([{ qty: 12_000 }, { qty: 15_000, packs: 15_000 }]);
    expect(states(needs(), split(true))['CH']!).toMatchObject({ qty: 24_000, lines: [{ qty: 12_000 }, { qty: 12_000, packs: 15_000 }] });
  });
  it('one card per supplier, its sum, its day; an archived supplier gets nothing by itself', () => {
    const cards = cardsOf(needs(), itemStates(needs(), split(true)), id);
    expect(cards.map((c) => [c.supplier_id, c.due_date, totalOf(c.lines)])).toEqual([['KT', '2026-12-29', { minor: 2_040_000, without_rate: 1 }], ['BF', '2026-12-29', { minor: 2_160_000, without_rate: 0 }]]);
    const d = needs({ suppliers: needs().suppliers.map((s) => ({ ...s, active: s.supplier_id === 'BF' })) });
    expect(states(d)['CH']!.lines[0]).toMatchObject({ supplier_id: 'BF', qty: 25_000 });
  });
  it('an item nobody brings is named, not lost; more than 20 lines make a second order', () => {
    const d = needs({ items: Array.from({ length: 21 }, (_, i) => ({ ...needs().items[1]!, stock_item_id: `X${i}` })) });
    expect(cardsOf(d, itemStates(d, draft()), id).map((c) => c.lines.length)).toEqual([20, 1]);
    const none = needs({ items: [{ ...needs().items[1]!, suppliers: [] }] });
    expect([homeless(itemStates(none, draft())).length, cardsOf(none, itemStates(none, draft()), id).length]).toEqual([1, 0]);
  });
  it('a typed rate holds; not a number is wrong', () => {
    expect(states(needs(), draft({ rates: { 'CH|KT': '1,650.50' } }))['CH']!.lines[0]).toMatchObject({ rate_minor: 165_050, rate_date: null });
    expect(states(needs(), draft({ rates: { 'CH|KT': 'x' } }))['CH']!.wrong).toBe(true);
    expect(states(needs(), draft({ rates: { 'CH|KT': '' } }))['CH']!).toMatchObject({ wrong: false, lines: [{ rate_minor: null }] });
  });
});

it('the boxes: kg, litres, pieces', () => {
  expect([readBox('12.5', 'g'), readBox('1,000', 'piece'), readBox('2.5', 'piece'), readBox('', 'g'), readBox('9999999', 'g')]).toEqual([12_500, 1_000, null, null, null]);
  expect([boxText(24_000, 'g'), boxText(1_250, 'ml'), boxText(30, 'piece'), boxText(100_000, 'g')]).toEqual(['24', '1.25', '30', '100']);
  expect([minorOf('1,700'), minorOf('0'), minorOf('-1')]).toEqual([170_000, null, null]);
});
it('a sum of yesterday is dropped, an order without an answer is not', () => {
  const old = draft({ today: '2026-12-27', plates: { D1: '9' } });
  expect(ofToday(old, TODAY)).toBe(EMPTY_ORDER);
  const locked = { order_id: 'P', supplier_id: 'KT', due_date: TODAY, after: null, lines: [], sent: null, locked: { by: 'copy' as const, confirm: false } };
  const kept = { ...old, cards: [locked, { ...locked, order_id: 'Q', locked: null }], as_of_seq: 7, sent_here: ['O'] };
  // QA P8A-32: that order alone, with what it was sent with
  const now = ofToday(kept, TODAY);
  expect(now).toEqual({ ...EMPTY_ORDER, today: TODAY, cards: [locked], as_of_seq: 7, sent_here: ['O'] });
  expect(ofToday(now, TODAY)).toBe(now);
});

it('[QA P8B-43; O-6] what was written under "Look and write" is put away when the item moved or was counted after it', () => {
  const d = draft({ today: TODAY, there: { TI: '3', OIL: '18' }, there_seq: { TI: 100, OIL: 100 }, lines: { TI: [{ supplier_id: 'NS', text: '30', keep: false }], CH: [{ supplier_id: 'KT', text: '5', keep: false }] } });
  expect(lookAgain(d, needs())).toBe(d);
  const moved = (id: string, changed_seq: number) => needs({ as_of_seq: 140, items: needs().items.map((i) => (i.stock_item_id === id ? { ...i, changed_seq } : i)) });
  // a move from before it was written was seen by the person
  expect(lookAgain(d, moved('TI', 100))).toBe(d);
  const now = lookAgain(d, moved('TI', 131));
  expect([now.there, now.there_seq, Object.keys(now.lines)]).toEqual([{ OIL: '18' }, { OIL: 100 }, ['CH']]);
  expect(states(moved('TI', 131), now)['TI']!).toMatchObject({ at: 'look', there: null, qty: null });
  expect(lookAgain(now, moved('TI', 131))).toBe(now);
  // counted after it: the count stands, not what was written before
  const counted = needs({ items: needs().items.map((i) => (i.stock_item_id === 'TI' ? { ...i, changed_seq: 131, why_not: null, there: { qty: 25, came: 0, wasted: 0, used: null, prepared: 0, about: false } } : i)) });
  expect(states(counted, d)['TI']!.there).toBe(3);
  expect(states(counted, lookAgain(d, counted))['TI']!).toMatchObject({ at: 'enough', there: 25 });
});
