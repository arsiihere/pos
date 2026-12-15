import { act } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../test/dom';
import { resetGridStore, tidyGrids, useStableSlots } from '../kds/fixed-grid';
import { HANDOVER_GUARD_MS } from '../kds/actions/tap-rule';
import { PassGrid } from './PassGrid';
import { cardSpan, fitsGap, PASS_LAYOUT } from './layout';

// ⚠️ 03b v1.0.46 KR3-16 (layout (c)): PassGrid is the one place that lays out Pass cards (PassScreen draws every card
// through it). Checked here with the real slot store and pass/layout.ts: 4 columns at 1333 px, a card as tall as its
// dishes, a wide card spanning columns, a gap kept, a new card's place, Tidy packing, nothing moving under a finger.

const WIDTH = 1309; // 1333 − the page's 2 × 12 px padding
let now = 1_000_000;
const heights = new Map<string, number>();
const origWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
const origScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => WIDTH });
  // a card's natural height: its data-h (what the browser would measure)
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return heights.get(this.dataset['card'] ?? '') ?? 0;
    },
  });
});
afterAll(() => {
  if (origWidth !== undefined) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origWidth);
  if (origScroll !== undefined) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', origScroll);
});

let m: Mounted;
afterEach(() => {
  m?.unmount();
  resetGridStore();
  heights.clear();
});

/** the screen's own way: spans from the rows, `fits` for a gap, every card through PassGrid */
function Screen({ cards, cols }: { cards: Array<{ key: string; rows: number }>; cols: number }) {
  const slots = useStableSlots('pass/T');
  const sizes = new Map(cards.map((c) => [c.key, { span: cardSpan(c.rows, cols), est: 100 }]));
  const arranged = slots.arrange(
    cards.map((c) => c.key),
    undefined,
    'all',
    (key, gapKey) => {
      const z = sizes.get(key)!;
      return fitsGap(slots.boxes().get(gapKey), z.span, heights.get(key) ?? z.est);
    },
  );
  return (
    <PassGrid
      className="pcards pcards--c"
      slots={arranged}
      sizes={sizes}
      store={slots}
      now={() => now}
      card={(key) => (
        <article className="pc" data-card={key}>
          {key}
        </article>
      )}
    />
  );
}
const box = (key: string) => {
  const el = m.container.querySelector<HTMLElement>(`[data-slot-key="${key}"]`)!;
  return { col: Number(el.dataset['col']), span: Number(el.dataset['span']), top: parseFloat(el.style.insetBlockStart), h: parseFloat(el.style.maxBlockSize) };
};
const gaps = () => [...m.container.querySelectorAll<HTMLElement>('[data-gap]')].map((g) => ({ col: Number(g.dataset['col']), top: parseFloat(g.style.insetBlockStart) }));

describe('[03b v1.0.46 KR3-16] layout (c): the one Pass card layout', () => {
  it('4 columns of ~316 px at 1333; each card as tall as its dishes; the 15-dish order spans 3 columns; nothing clipped', () => {
    heights.set('A', 300).set('B', 200).set('T6', 420).set('C', 150);
    m = mount();
    m.render(<Screen cols={4} cards={[{ key: 'A', rows: 4 }, { key: 'B', rows: 2 }, { key: 'T6', rows: 15 }, { key: 'C', rows: 1 }]} />);
    m.render(<Screen cols={4} cards={[{ key: 'A', rows: 4 }, { key: 'B', rows: 2 }, { key: 'T6', rows: 15 }, { key: 'C', rows: 1 }]} />);
    expect(m.container.querySelector('.pcards--c')!.getAttribute('data-cols')).toBe('4');
    const colW = (WIDTH - 3 * PASS_LAYOUT.gap) / 4;
    expect(Math.round(colW)).toBe(318);
    expect(box('A')).toEqual({ col: 0, span: 1, top: 0, h: 300 });
    expect(box('B')).toEqual({ col: 1, span: 1, top: 0, h: 200 });
    // T6: 3 columns wide, in the first place 3 columns are free from (under B, beside A's foot: its top is A's bottom)
    expect(box('T6').span).toBe(3);
    expect(box('T6').h).toBe(420);
    expect(m.container.querySelector<HTMLElement>('[data-slot-key="T6"]')!.style.inlineSize).toBe(`${3 * colW + 2 * PASS_LAYOUT.gap}px`);
    // the area is as tall as its tallest column: the page scrolls, never a card
    const area = parseFloat(m.container.querySelector<HTMLElement>('.pcards--c')!.style.height);
    expect(area).toBe(Math.max(...['A', 'B', 'T6', 'C'].map((k) => box(k).top + box(k).h)));
  });

  it('a card keeps its place to the hand-over; one that leaves leaves a gap; a new card takes the first gap it fits, else the first free place; Tidy packs', () => {
    heights.set('A', 300).set('B', 200).set('C', 250).set('D', 180).set('E', 400);
    m = mount();
    const draw = (keys: string[]) => {
      m.render(<Screen cols={4} cards={keys.map((key) => ({ key, rows: 3 }))} />);
      m.render(<Screen cols={4} cards={keys.map((key) => ({ key, rows: 3 }))} />);
    };
    draw(['A', 'B', 'C']);
    const c = box('C');
    // B handed over: its gap stays, C does not move
    draw(['A', 'C']);
    expect(gaps()).toEqual([{ col: 1, top: 0 }]);
    expect(box('C')).toEqual(c);
    // D (180 px) fits B's gap (200 px): it takes it, at least as tall, so nothing under it moves
    draw(['A', 'C', 'D']);
    expect(box('D')).toMatchObject({ col: 1, top: 0, h: 200 });
    expect(gaps()).toEqual([]);
    // E (400 px) fits no gap: the first free place (the 4th column, empty)
    draw(['A', 'C', 'D', 'E']);
    expect(box('E')).toMatchObject({ col: 3, top: 0 });
    // A handed over → gap; Tidy packs: the cards close up in their order, no gap left
    draw(['C', 'D', 'E']);
    expect(gaps()).toHaveLength(1);
    act(() => tidyGrids('pass/T'));
    draw(['C', 'D', 'E']);
    expect(gaps()).toEqual([]);
    expect([box('C').col, box('D').col, box('E').col]).toEqual([0, 1, 2]);
    expect([box('C').top, box('D').top, box('E').top]).toEqual([0, 0, 0]);
  });

  it('nothing moves under a finger: another card that grows while a finger is down waits (clipped), and lands 0.8 s after it lifts; the tapped card is drawn over at once (KR3-23), the cards under it wait too', () => {
    heights.set('A', 200).set('B', 200).set('C', 200).set('D', 200).set('E', 200);
    m = mount();
    const cards = ['A', 'B', 'C', 'D', 'E'].map((key) => ({ key, rows: 3 }));
    const draw = () => m.render(<Screen cols={4} cards={cards} />);
    draw();
    draw();
    // E sits under A (column 0)
    expect(box('E')).toMatchObject({ col: 0, top: 200 + PASS_LAYOUT.gap });
    const target = m.container.querySelector('[data-card="B"]')!;
    act(() => {
      target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    });
    // A grows (a dish came) while the finger is on B: A keeps its height, E stays put
    heights.set('A', 260);
    draw();
    expect(box('A').h).toBe(200);
    expect(box('E').top).toBe(200 + PASS_LAYOUT.gap);
    // ⚠️ KR3-23: the tapped card's own change (its Ready to serve, its picker) is DRAWN at once, over what is under it;
    // its layout height waits like the others, so nothing under it moves while the finger may come
    heights.set('B', 320);
    draw();
    const bEl = m.container.querySelector<HTMLElement>('[data-slot-key="B"]')!;
    expect(bEl.style.maxBlockSize).toBe('320px');
    expect(bEl.hasAttribute('data-over')).toBe(true);
    // the same with a card under it: A tapped grows → drawn over, E (under A) stays put
    act(() => {
      m.container.querySelector('[data-card="A"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    });
    draw();
    expect(m.container.querySelector<HTMLElement>('[data-slot-key="A"]')!.style.maxBlockSize).toBe('260px');
    expect(box('E').top, 'E under the tapped A does not move').toBe(200 + PASS_LAYOUT.gap);
    // the finger lifts: A's layout height still waits the guard (E under it stays put), then lands
    act(() => {
      window.dispatchEvent(new PointerEvent('pointerup'));
    });
    draw();
    expect(box('E').top).toBe(200 + PASS_LAYOUT.gap);
    now += HANDOVER_GUARD_MS;
    act(() => {
      window.dispatchEvent(new PointerEvent('pointerup'));
    });
    heights.set('A', 260);
    draw();
    draw();
    expect(box('A').h).toBe(260);
    expect(box('E').top).toBe(260 + PASS_LAYOUT.gap);
  });
});
