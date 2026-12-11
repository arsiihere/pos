import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { mount, type Mounted } from '../../../test/dom';
import { arrangeSlots, fixedCardHeight, innerHeight, KDS_GRID, PASS_GRID, slotsPending, TIDY_IDLE_MS, useStableSlots, type StableSlots } from './fixed-grid';

// ⚠️ 03b v1.0.40 KQ23-15 (QA21-15 failed a third time in QA23: 4 of 13 timed taps missed, 2 on another order). The lead's
// rule: one fixed card height per screen; a card that leaves keeps its slot until 8 s with no tap and no change, or Tidy.

describe('[03b v1.0.40 KQ23-15] fixedCardHeight', () => {
  it('6 Pass cards fit at 1280 × 800: the Pass card area measured there (632 px inside .pscroll) gives two rows of 310 px', () => {
    const h = fixedCardHeight(632, PASS_GRID.landscape);
    expect(h).toBe(310);
    expect(2 * h + PASS_GRID.landscape.gap).toBeLessThanOrEqual(632);
  });
  it('the KDS at 1920: three rows (9 cards); the 1280 wall tablet: two rows', () => {
    const h = fixedCardHeight(812, KDS_GRID.wide);
    expect(3 * h + 2 * KDS_GRID.wide.gap).toBeLessThanOrEqual(812);
    expect(fixedCardHeight(600, KDS_GRID.compact)).toBe(292);
  });
  it('a short window keeps the floor (the grid scrolls instead)', () => {
    expect(fixedCardHeight(300, PASS_GRID.landscape)).toBe(PASS_GRID.landscape.floor);
    expect(fixedCardHeight(Number.NaN, PASS_GRID.landscape)).toBe(PASS_GRID.landscape.floor);
  });
});

describe('[03b v1.0.40 KQ23-15] arrangeSlots / slotsPending', () => {
  it('a gone card is a gap in its place, a new one goes last, a moved one keeps its slot', () => {
    expect(arrangeSlots(['T3', 'T4'], null)).toEqual([{ key: 'T3', gap: false }, { key: 'T4', gap: false }]);
    const slots = arrangeSlots(['T4', 'T3', 'T9'], ['T1', 'T3', 'T4']);
    expect(slots).toEqual([
      { key: 'T1', gap: true },
      { key: 'T3', gap: false },
      { key: 'T4', gap: false },
      { key: 'T9', gap: false },
    ]);
    // one gap + T3 / T4 out of their true order
    expect(slotsPending(slots, ['T4', 'T3', 'T9'])).toBe(2);
    expect(slotsPending(arrangeSlots(['A', 'B'], ['A', 'B']), ['A', 'B'])).toBe(0);
  });
  it('a part merged into another shown card gives that card its place, once', () => {
    expect(arrangeSlots(['p1'], ['p1', 'p2'], (k) => (k === 'p2' ? 'p1' : undefined))).toEqual([
      { key: 'p1', gap: false },
      { key: 'p2', gap: true },
    ]);
  });
});

describe('[03b v1.0.40 KQ23-15] useStableSlots', () => {
  let m: Mounted;
  let api: StableSlots;
  afterEach(() => {
    m?.unmount();
    vi.useRealTimers();
  });
  function Grid({ keys, scope, strip }: { keys: string[]; scope?: string; strip?: boolean }) {
    const h = useStableSlots();
    api = h;
    const s = h.settled('strip', strip ?? false);
    return (
      <div>
        {s && <div data-strip="" />}
        {h.arrange(keys, undefined, scope).map((x) => (x.gap ? <div key={`gap:${x.key}`} data-gap="" data-k={x.key} /> : <button key={x.key} type="button" data-k={x.key}>{x.key}</button>))}
      </div>
    );
  }
  const order = () => [...m.container.querySelectorAll('[data-k]')].map((e) => `${e.getAttribute('data-k')}${e.hasAttribute('data-gap') ? '(gap)' : ''}`);
  const tap = () =>
    act(() => {
      document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    });
  const wait = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  it('QA23 row 11: a card served on a tablet leaves its slot; nothing moves for 8 s; then the grid compacts', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    m = mount();
    m.render(<Grid keys={['T7', 'T1', 'T2', 'T3']} />);
    m.render(<Grid keys={['T7', 'T2', 'T3']} />);
    expect(order()).toEqual(['T7', 'T1(gap)', 'T2', 'T3']);
    wait(TIDY_IDLE_MS - 1);
    expect(order()).toEqual(['T7', 'T1(gap)', 'T2', 'T3']);
    wait(1);
    expect(order()).toEqual(['T7', 'T2', 'T3']);
  });

  it('every tap anywhere pushes the compaction 8 s on; a new card goes after the last slot', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    m = mount();
    m.render(<Grid keys={['A', 'B', 'C']} />);
    m.render(<Grid keys={['B', 'C']} />);
    for (let i = 0; i < 5; i += 1) {
      wait(TIDY_IDLE_MS - 100);
      tap();
    }
    m.render(<Grid keys={['B', 'C', 'D']} />);
    expect(order()).toEqual(['A(gap)', 'B', 'C', 'D']);
    expect(api.pending()).toBe(1);
    wait(TIDY_IDLE_MS);
    expect(order()).toEqual(['B', 'C', 'D']);
    expect(api.pending()).toBe(0);
  });

  it('Tidy lays out at once; a filter change lays out at once (no gap)', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    m = mount();
    m.render(<Grid keys={['A', 'B', 'C']} scope="all" />);
    m.render(<Grid keys={['B', 'C']} scope="all" />);
    expect(order()).toEqual(['A(gap)', 'B', 'C']);
    act(() => api.tidy());
    expect(order()).toEqual(['B', 'C']);
    m.render(<Grid keys={['A', 'B', 'C']} scope="all" />);
    m.render(<Grid keys={['C']} scope="takeaway" />);
    expect(order()).toEqual(['C']);
  });

  it('a settled value (the station strip) waits for the tidy; the first value shows at once', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    m = mount();
    m.render(<Grid keys={['A']} strip />);
    expect(m.container.querySelector('[data-strip]')).not.toBeNull();
    m.render(<Grid keys={['A']} strip={false} />);
    expect(m.container.querySelector('[data-strip]')).not.toBeNull();
    expect(api.pending()).toBe(1);
    wait(TIDY_IDLE_MS);
    m.render(<Grid keys={['A']} strip={false} />);
    expect(m.container.querySelector('[data-strip]')).toBeNull();
  });
  it('[03b v1.0.40 KQ23-15] the area ignores an inline padding (the alert stack\'s room under the Pass cards): the cards keep their height', () => {
    const css = document.createElement('style');
    css.textContent = '.fgx { padding: 2px 0 6px; }';
    document.head.append(css);
    const el = document.createElement('div');
    el.className = 'fgx';
    Object.defineProperty(el, 'offsetHeight', { value: 551 });
    document.body.append(el);
    const before = innerHeight(el);
    expect(before).toBe(543);
    el.style.paddingBottom = '140px';
    expect(innerHeight(el)).toBe(before);
    expect(el.style.paddingBottom).toBe('140px');
    el.remove();
    css.remove();
  });
});
