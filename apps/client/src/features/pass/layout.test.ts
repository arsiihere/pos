import { describe, expect, it } from 'vitest';
import { arrangeSlots, type Slot, type SlotBox } from '../kds/fixed-grid';
import { CARD_RESERVE, cardSpan, dishColumns, estimateHeight, fitsGap, heightStep, layoutHeight, overDrawn, passColumns, placeCards, PASS_LAYOUT, spreadable, type CardSize } from './layout';

// ⚠️ 03b v1.0.46 KR3-16: the ONE Pass layout — columns, spans, dish columns, placement, gaps, Tidy, the finger rule.

const sizes = (list: Array<[string, number, number?]>): Map<string, CardSize> => new Map(list.map(([k, h, span = 1]) => [k, { h, span }]));
const slots = (...keys: Array<string | [string, 'gap']>): Slot[] => keys.map((k) => (typeof k === 'string' ? { key: k, gap: false } : { key: k[0], gap: true }));

describe('KR3-16 (1) columns', () => {
  it('columns of at least 280 px with 12 px gaps, at most 4', () => {
    expect(passColumns(1333 - 24)).toBe(4); // the design's tablet: 4 of ~316 px
    expect(passColumns(1280 - 24)).toBe(4);
    expect(passColumns(1222)).toBe(4); // 1280 less the page's padding and its scroll bar: ~302 px each
    expect(passColumns(1151)).toBe(3);
    expect(passColumns(980 - 24)).toBe(3);
    expect(passColumns(800 - 24)).toBe(2);
    expect(passColumns(500)).toBe(1);
    expect(passColumns(4000)).toBe(PASS_LAYOUT.maxCols);
    expect(passColumns(0)).toBe(PASS_LAYOUT.maxCols); // not measured yet: the widest
  });
});

describe('KR3-16 (3) a long order grows sideways', () => {
  it('up to 8 rows one column; then one column per 6 rows, at most 3 and at most the columns', () => {
    expect(cardSpan(1, 4)).toBe(1);
    expect(cardSpan(8, 4)).toBe(1);
    expect(cardSpan(9, 4)).toBe(2);
    expect(cardSpan(12, 4)).toBe(2);
    expect(cardSpan(13, 4)).toBe(3);
    expect(cardSpan(15, 4)).toBe(3); // T6
    expect(cardSpan(40, 4)).toBe(3);
    expect(cardSpan(15, 2)).toBe(2);
    expect(cardSpan(15, 1)).toBe(1);
  });

  it('T6: the six stations of the design in three dish columns, two stations each, never split', () => {
    // Karahi 3, Handi 2, BBQ 3, Counter 2, Tandoor 3, Drinks 2 (design `Final`)
    expect(dishColumns([3, 2, 3, 2, 3, 2], 3)).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ]);
  });

  it('the runs are contiguous and as even as they can be; fewer groups than columns → one group each', () => {
    expect(dishColumns([6, 1, 1, 1, 1, 1, 1], 2)).toEqual([[0, 1], [2, 3, 4, 5, 6]]); // 8 | 7.5 beats 6.5 | 9
    expect(dishColumns([4, 4], 3)).toEqual([[0], [1]]);
    expect(dishColumns([9], 3)).toEqual([[0]]);
    expect(dishColumns([], 2)).toEqual([[]]);
    // every group exactly once, in order
    const cols = dishColumns([2, 5, 1, 3, 2, 2, 4], 3);
    expect(cols.flat()).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});

describe('KR3-16 (4) placement', () => {
  it('cards go to the column whose bottom is highest up, the first on a tie; a top is the lowest bottom of its columns', () => {
    const { placed, height } = placeCards(slots('a', 'b', 'c', 'd', 'e'), sizes([['a', 300], ['b', 100], ['c', 200], ['d', 150], ['e', 50]]), new Map(), 4, 12);
    expect(placed.map((p) => [p.key, p.col, p.top])).toEqual([
      ['a', 0, 0],
      ['b', 1, 0],
      ['c', 2, 0],
      ['d', 3, 0],
      ['e', 1, 112], // b's column ends highest (100 + 12)
    ]);
    expect(height).toBe(300);
  });

  it("a wide card's place: T6 spans 3 columns at the inline start, the next cards fill the 4th column and go under it", () => {
    const { placed } = placeCards(slots('T6', 'T3', 'K5', 'K8', 'K9', 'K7'), sizes([['T6', 350, 3], ['T3', 290], ['K5', 250], ['K8', 220], ['K9', 210], ['K7', 270]]), new Map(), 4, 12);
    const at = Object.fromEntries(placed.map((p) => [p.key, [p.col, p.span, p.top]]));
    expect(at['T6']).toEqual([0, 3, 0]);
    expect(at['T3']).toEqual([3, 1, 0]);
    expect(at['K5']).toEqual([3, 1, 302]); // T3's column ends first (290 + 12 < 350 + 12)
    expect(at['K8']).toEqual([0, 1, 362]);
    expect(at['K9']).toEqual([1, 1, 362]);
    expect(at['K7']).toEqual([2, 1, 362]);
  });

  it('a wide card never sticks out: with fewer columns its kept column moves in', () => {
    const kept = new Map<string, SlotBox>([['w', { col: 2, span: 2, h: 300, min: 0 }]]);
    const { placed } = placeCards(slots('w'), sizes([['w', 300, 2]]), kept, 3, 12);
    expect(placed[0]).toMatchObject({ col: 1, span: 2 });
  });

  it("slot stability: a card that grows moves only the cards under it, in its own columns; nobody changes column", () => {
    const first = placeCards(slots('a', 'b', 'c', 'd', 'e'), sizes([['a', 300], ['b', 100], ['c', 200], ['d', 150], ['e', 50]]), new Map(), 4, 12);
    // b gets its Ready to serve (66 px): e under it moves down by 66, every other card stays where it was
    const next = placeCards(slots('a', 'b', 'c', 'd', 'e'), sizes([['a', 300], ['b', 166], ['c', 200], ['d', 150], ['e', 50]]), first.boxes, 4, 12);
    const was = new Map(first.placed.map((p) => [p.key, p]));
    for (const p of next.placed) {
      expect(p.col, p.key).toBe(was.get(p.key)!.col);
      expect(p.top, p.key).toBe(p.key === 'e' ? was.get('e')!.top + 66 : was.get(p.key)!.top);
    }
  });

  it('a card that leaves keeps its box as a gap; nothing moves until Tidy', () => {
    const first = placeCards(slots('a', 'b', 'c', 'd', 'e'), sizes([['a', 300], ['b', 100], ['c', 200], ['d', 150], ['e', 50]]), new Map(), 4, 12);
    // b handed over: its slot is a gap (arrangeSlots), its box keeps b's column and height
    const s = arrangeSlots(['a', 'c', 'd', 'e'], ['a', 'b', 'c', 'd', 'e']);
    expect(s[1]).toEqual({ key: 'b', gap: true });
    const next = placeCards(s, sizes([['a', 300], ['c', 200], ['d', 150], ['e', 50]]), first.boxes, 4, 12);
    expect(next.placed.find((p) => p.key === 'b')).toMatchObject({ gap: true, col: 1, top: 0, h: 100 });
    expect(next.placed.find((p) => p.key === 'e')).toMatchObject({ col: 1, top: 112 });
  });

  it("a new card's place: the first gap of its span that is as tall; its box keeps the gap's height, so nothing under it moves", () => {
    const first = placeCards(slots('a', 'b', 'c', 'd', 'e'), sizes([['a', 300], ['b', 100], ['c', 200], ['d', 150], ['e', 50]]), new Map(), 4, 12);
    const boxes = first.boxes;
    // b left (a 100 px gap in column 1); a 90 px card fits it, a 140 px card does not
    const fits = (h: number) => (_key: string, gapKey: string) => fitsGap(boxes.get(gapKey), 1, h);
    const small = arrangeSlots(['a', 'c', 'd', 'e', 'n'], ['a', 'b', 'c', 'd', 'e'], undefined, fits(90));
    expect(small[1]).toEqual({ key: 'n', gap: false, took: 'b' });
    const placedSmall = placeCards(small, sizes([['a', 300], ['c', 200], ['d', 150], ['e', 50], ['n', 90]]), boxes, 4, 12);
    expect(placedSmall.placed.find((p) => p.key === 'n')).toMatchObject({ col: 1, top: 0, h: 100 });
    expect(placedSmall.placed.find((p) => p.key === 'e')).toMatchObject({ col: 1, top: 112 }); // unchanged
    // the box keeps the gap's height as its least height on the next draws
    expect(placedSmall.boxes.get('n')).toEqual({ col: 1, span: 1, h: 100, min: 100 });
    const big = arrangeSlots(['a', 'c', 'd', 'e', 'n'], ['a', 'b', 'c', 'd', 'e'], undefined, fits(140));
    expect(big.map((x) => x.key)).toEqual(['a', 'b', 'c', 'd', 'e', 'n']); // after the last slot
    const placedBig = placeCards(big, sizes([['a', 300], ['c', 200], ['d', 150], ['e', 50], ['n', 140]]), boxes, 4, 12);
    expect(placedBig.placed.find((p) => p.key === 'n')).toMatchObject({ col: 3, top: 162 }); // under d: column 3 ends highest up (150 + 12)
    expect(placedBig.placed.find((p) => p.key === 'b')).toMatchObject({ gap: true, col: 1, top: 0 });
  });

  it('a wide card never takes a one-column gap (span differs)', () => {
    expect(fitsGap({ col: 0, span: 1, h: 900, min: 0 }, 2, 300)).toBe(false);
    expect(fitsGap({ col: 0, span: 2, h: 300, min: 0 }, 2, 300)).toBe(true);
    expect(fitsGap(undefined, 1, 10)).toBe(false);
  });

  it('Tidy packs: the true order laid out afresh (no kept boxes), the gaps gone', () => {
    const first = placeCards(slots('a', 'b', 'c', 'd', 'e'), sizes([['a', 300], ['b', 100], ['c', 200], ['d', 150], ['e', 50]]), new Map(), 4, 12);
    const tidied = arrangeSlots(['a', 'c', 'd', 'e'], null);
    const packed = placeCards(tidied, sizes([['a', 300], ['c', 200], ['d', 150], ['e', 50]]), new Map(), 4, 12);
    expect(packed.placed.map((p) => [p.key, p.col, p.top])).toEqual([
      ['a', 0, 0],
      ['c', 1, 0],
      ['d', 2, 0],
      ['e', 3, 0],
    ]);
    expect(packed.placed.some((p) => p.gap)).toBe(false);
    expect(first.placed.find((p) => p.key === 'e')!.col).toBe(1); // was under b before the Tidy
  });
});

describe('KR3-16 (5) nothing moves under a finger', () => {
  const ctx = { tapped: 'b', touching: false, lastTouchMs: 1_000, nowMs: 1_300, guardMs: 800 };
  // ⚠️ KR3-23: the tapped card's own change would push the cards under it, so its LAYOUT height waits too; it is drawn
  // at its new height at once, on top (overDrawn)
  it('the tapped card waits in the layout like any other, and is drawn over at its new height at once', () => {
    expect(heightStep('b', ctx)).toEqual({ now: false, waitUntil: 1_800 });
    expect(overDrawn('b', 200, 266, new Set(['b']))).toBe(266);
    expect(overDrawn('a', 200, 266, new Set(['b'])), 'a card not tapped is clipped to its old height').toBeNull();
    expect(overDrawn('b', 266, 266, new Set(['b'])), 'applied: nothing over').toBeNull();
  });
  it('another card waits while a finger is down, and until 0.8 s after it lifts', () => {
    expect(heightStep('a', { ...ctx, touching: true })).toEqual({ now: false, waitUntil: null });
    expect(heightStep('a', ctx)).toEqual({ now: false, waitUntil: 1_800 });
    expect(heightStep('a', { ...ctx, nowMs: 1_800 })).toEqual({ now: true });
    expect(heightStep('a', { ...ctx, lastTouchMs: null })).toEqual({ now: true });
  });
});

describe('KR3-16 estimate before the first draw', () => {
  it('the head, the tallest dish column, the foot', () => {
    expect(estimateHeight([{ headings: 2, rows: 5 }], { foot: true, msgs: 0 })).toBe(72 + 2 * 24 + 5 * 48 + 66 + 8);
    expect(estimateHeight([{ headings: 2, rows: 5 }, { headings: 1, rows: 6 }], { foot: false, msgs: 1 })).toBe(72 + 24 + 6 * 48 + 44 + 8);
  });
});

describe('KR3-23 the room for the foot and the status line is kept under a card (owner 2026-12-15)', () => {
  it('a card in the layout is as tall as it will be once its Ready to serve and its Undo show: they appear without moving anything', () => {
    const cooking = 200; // no foot, no status line yet
    const withFoot = cooking + CARD_RESERVE.foot; // after its last Done: Ready to serve
    const withUndo = withFoot + CARD_RESERVE.strip; // after Ready to serve: Hand over + the Undo line
    expect(layoutHeight(cooking, { foot: false, strip: false })).toBe(withUndo);
    expect(layoutHeight(withFoot, { foot: true, strip: false })).toBe(withUndo);
    expect(layoutHeight(withUndo, { foot: true, strip: true })).toBe(withUndo);
  });
});

describe('03b v1.0.55 KR4-7 Tidy when the cards stand in fewer columns than there is room for', () => {
  const keys = ['a', 'b', 'c', 'd', 'e'];
  const box = (col: number, span = 1): SlotBox => ({ col, span, h: 200, min: 0 });
  const ones = new Map(keys.map((k) => [k, 1]));
  it('all in column 1 of four: the cards that would change column', () => {
    expect(spreadable(keys, new Map(keys.map((k) => [k, box(0)])), ones, 4)).toBe(3); // a stays, e comes back to column 1
  });
  it('upright (one column), one card, or spread already: nothing', () => {
    expect(spreadable(keys, new Map(keys.map((k) => [k, box(0)])), ones, 1)).toBe(0);
    expect(spreadable(['a'], new Map([['a', box(0)]]), ones, 4)).toBe(0);
    expect(spreadable(keys, new Map(keys.map((k, i) => [k, box(i % 4)])), ones, 4)).toBe(0);
  });
  it('a wide card counts all its columns', () => {
    const spans = new Map([['a', 3], ['b', 1]]);
    expect(spreadable(['a', 'b'], new Map([['a', box(0, 3)], ['b', box(3)]]), spans, 4)).toBe(0);
    expect(spreadable(['a', 'b'], new Map([['a', box(0, 1)], ['b', box(0)]]), spans, 4)).toBe(1);
  });
  it('a card that comes with this draw is not counted', () => {
    expect(spreadable(['a', 'b'], new Map([['a', box(0)]]), ones, 4)).toBe(0);
  });
});

describe('[03b v1.0.55 KR4-7] a dish turning late moves no card', () => {
  it('the room of the late words is kept while they are not shown; nothing for a card that cannot turn late', () => {
    const on = { foot: true, strip: true };
    const before = layoutHeight(200, { ...on, late: { head: false, rows: CARD_RESERVE.say } });
    expect(before).toBe(200 + CARD_RESERVE.late + CARD_RESERVE.say);
    expect(layoutHeight(200 + CARD_RESERVE.late + CARD_RESERVE.say, { ...on, late: { head: true, rows: 0 } })).toBe(before);
    expect(layoutHeight(200, on)).toBe(200);
  });
});
