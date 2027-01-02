import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { mount, type Mounted } from '../../../test/dom';
import { arrangeSlots, fixedCardHeight, gridRows, GRID_STORAGE_PREFIX, innerHeight, KDS_GRID, pendingGrids, PASS_GRID, resetGridStore, slotsPending, tidyGrids, useFixedGrid, useStableSlots, type StableSlots } from './fixed-grid';

/** ⚠️ 03b v1.0.42 KQ24-9: the old idle compaction waited 8 s; the tests wait far longer to show nothing moves */
const LONG_MS = 60_000;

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
  it('~~a short window keeps the floor (the grid scrolls instead)~~ ⚠️ 03b v1.0.44 KQ26-8b: a short window takes fewer rows of whole cards; below one floor the card keeps the floor', () => {
    expect(fixedCardHeight(300, PASS_GRID.landscape)).toBe(300);
    expect(fixedCardHeight(200, PASS_GRID.landscape)).toBe(PASS_GRID.landscape.floor);
    expect(fixedCardHeight(Number.NaN, PASS_GRID.landscape)).toBe(PASS_GRID.landscape.floor);
  });
  it('[03b v1.0.44 KQ26-8b] QA25-8: rows never cut a card below its floor — the KDS at 1568 × 711 (470 px) takes one row, at 1920 × 1080 (828 px) and on the 1280 wall tablet (546 px) its rows as before', () => {
    expect(gridRows(470, KDS_GRID.wide)).toBe(1);
    expect(fixedCardHeight(470, KDS_GRID.wide)).toBe(470);
    expect(gridRows(828, KDS_GRID.wide)).toBe(3);
    expect(fixedCardHeight(828, KDS_GRID.wide)).toBeGreaterThanOrEqual(KDS_GRID.wide.floor);
    expect(gridRows(546, KDS_GRID.compact)).toBe(2);
    // the Pass at 1568 × 711 under the always-reserved band (KQ26-2): 491 px, still two whole rows
    expect(gridRows(491, PASS_GRID.landscape)).toBe(2);
    expect(fixedCardHeight(491, PASS_GRID.landscape)).toBeGreaterThanOrEqual(PASS_GRID.landscape.floor);
    // whatever the area, the rows' cards and gaps fit it (no row cut by the window) once one card fits
    for (const spec of [PASS_GRID.landscape, PASS_GRID.portrait, KDS_GRID.wide, KDS_GRID.compact]) {
      for (let area = spec.floor; area < 1400; area += 7) {
        const rows = gridRows(area, spec);
        expect(rows * fixedCardHeight(area, spec) + (rows - 1) * spec.gap, `${area}`).toBeLessThanOrEqual(area);
        expect(fixedCardHeight(area, spec)).toBeGreaterThanOrEqual(spec.floor);
      }
    }
  });
});

describe('[03b v1.0.40 KQ23-15] arrangeSlots / slotsPending', () => {
  it('[03b v1.0.55 KR4-7 · QA KR-4] 2 roti are done one after the other: the card keeps its own place, whatever gap the first piece stood in for a moment', () => {
    // a gap at the top left, then the cooking card r1 + r2 and two other cards
    const before = ['gone', 'r1', 'x', 'y'];
    // r2 is done first: for a moment a card of its own, in the gap
    const between = arrangeSlots(['r1', 'x', 'y', 'r2'], before, (id) => id).map((s) => s.key);
    expect(between).toEqual(['r2', 'r1', 'x', 'y']);
    // then r1 is done: one card again, headed by r1
    const one = (id: string) => (id === 'r1' || id === 'r2' ? 'r1' : id);
    expect(arrangeSlots(['r1', 'x', 'y'], between, one)).toEqual([{ key: 'r2', gap: true }, { key: 'r1', gap: false }, { key: 'x', gap: false }, { key: 'y', gap: false }]);
    // a piece that joins a cooking card (Start on the later part) leaves that card where it is as well
    expect(arrangeSlots(['a', 'z'], ['a2', 'z', 'a'], (id) => (id === 'a2' ? 'a' : id)).map((s) => (s.gap ? '-' : s.key))).toEqual(['-', 'z', 'a']);
  });
  it('a gone card is a gap in its place, a moved one keeps its slot', () => {
    expect(arrangeSlots(['T3', 'T4'], null)).toEqual([{ key: 'T3', gap: false }, { key: 'T4', gap: false }]);
    const slots = arrangeSlots(['T4', 'T3'], ['T1', 'T3', 'T4']);
    expect(slots).toEqual([
      { key: 'T1', gap: true },
      { key: 'T3', gap: false },
      { key: 'T4', gap: false },
    ]);
    // ~~one gap + T3 / T4 out of their true order: 2~~ ⚠️ 03b v1.0.44 KQ26-8: the cards Tidy would move — T4 (slot 3 → 1);
    // T3 is already in its place (slot 2) and the gap moves nothing
    expect(slotsPending(slots, ['T4', 'T3'])).toBe(1);
    expect(slotsPending(arrangeSlots(['A', 'B'], ['A', 'B']), ['A', 'B'])).toBe(0);
  });
  it('[03b v1.0.44 KQ26-8] QA26-8: "Tidy · n" counts only the cards Tidy would move — a gap after the last card is 0', () => {
    // Day 2 (09:02): one card in slot 1, the rest of the map empty slots after it
    expect(slotsPending(arrangeSlots(['D2-T1'], ['D1-14', 'D1-T4', 'D1-13']), ['D2-T1'])).toBe(0);
    // the KDS: the only gap after the last card
    expect(slotsPending(arrangeSlots(['A', 'B'], ['A', 'B', 'C']), ['A', 'B'])).toBe(0);
    // a gap before a card: that card (and every one after it) moves
    expect(slotsPending(arrangeSlots(['B', 'C'], ['A', 'B', 'C']), ['B', 'C'])).toBe(2);
    // the count is what Tidy does: after it nothing is left
    const keys = ['C', 'A'];
    const slots = arrangeSlots(keys, ['A', 'X', 'C']);
    const moving = slots.filter((x, i) => !x.gap && keys.indexOf(x.key) !== i).length;
    expect(slotsPending(slots, keys)).toBe(moving);
    expect(slotsPending(arrangeSlots(keys, null), keys)).toBe(0);
  });
  it('[03b v1.0.42 KQ24-9] a new card takes the FIRST empty slot; with no gap it goes after the last', () => {
    expect(arrangeSlots(['T3', 'T4', 'T9'], ['T1', 'T3', 'T2', 'T4'])).toEqual([
      { key: 'T9', gap: false },
      { key: 'T3', gap: false },
      { key: 'T2', gap: true },
      { key: 'T4', gap: false },
    ]);
    expect(arrangeSlots(['T3', 'T4', 'T9', 'T10'], ['T1', 'T3', 'T2', 'T4'])).toEqual([
      { key: 'T9', gap: false },
      { key: 'T3', gap: false },
      { key: 'T10', gap: false },
      { key: 'T4', gap: false },
    ]);
    expect(arrangeSlots(['A', 'B', 'C'], ['A', 'B'])).toEqual([
      { key: 'A', gap: false },
      { key: 'B', gap: false },
      { key: 'C', gap: false },
    ]);
  });
  it('a part merged into another shown card gives that card its place, once', () => {
    expect(arrangeSlots(['p1'], ['p1', 'p2'], (k) => (k === 'p2' ? 'p1' : undefined))).toEqual([
      { key: 'p1', gap: false },
      { key: 'p2', gap: true },
    ]);
  });
});

describe('[03b v1.0.40 KQ23-15, v1.0.42 KQ24-9] useStableSlots', () => {
  let m: Mounted;
  let api: StableSlots;
  afterEach(() => {
    m?.unmount();
    vi.useRealTimers();
  });
  function Grid({ keys, scope, strip, id = 'pass/PT' }: { keys: string[]; scope?: string; strip?: boolean; id?: string }) {
    const h = useStableSlots(id);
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

  it('[03b v1.0.42 KQ24-9] QA24-9: a card that leaves keeps its slot; with no tap for a minute nothing moves; only Tidy compacts', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    m = mount();
    m.render(<Grid keys={['T7', 'T1', 'T2', 'T3']} />);
    m.render(<Grid keys={['T7', 'T2', 'T3']} />);
    expect(order()).toEqual(['T7', 'T1(gap)', 'T2', 'T3']);
    wait(LONG_MS);
    m.render(<Grid keys={['T7', 'T2', 'T3']} />);
    expect(order()).toEqual(['T7', 'T1(gap)', 'T2', 'T3']);
    // ⚠️ 03b v1.0.44 KQ26-8: ~~1 (the gap)~~ 2 — Tidy moves T2 and T3 up
    expect(api.pending()).toBe(2);
    act(() => api.tidy());
    expect(order()).toEqual(['T7', 'T2', 'T3']);
    expect(api.pending()).toBe(0);
  });

  it('[03b v1.0.42 KQ24-9] taps and time never compact; a new card fills the first empty slot', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    m = mount();
    m.render(<Grid keys={['A', 'B', 'C']} />);
    m.render(<Grid keys={['B', 'C']} />);
    for (let i = 0; i < 5; i += 1) {
      wait(LONG_MS);
      tap();
    }
    expect(order()).toEqual(['A(gap)', 'B', 'C']);
    m.render(<Grid keys={['B', 'C', 'D']} />);
    expect(order()).toEqual(['D', 'B', 'C']);
    // D is out of its true place (it came last): Tidy still has work — ⚠️ 03b v1.0.44 KQ26-8: ~~1~~ 3, every card moves
    expect(api.pending()).toBe(3);
    wait(LONG_MS);
    expect(order()).toEqual(['D', 'B', 'C']);
    act(() => api.tidy());
    expect(order()).toEqual(['B', 'C', 'D']);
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
    // ⚠️ 03b v1.0.42 KQ24-9: it waits for Tidy, not for time
    wait(LONG_MS);
    m.render(<Grid keys={['A']} strip={false} />);
    expect(m.container.querySelector('[data-strip]')).not.toBeNull();
    act(() => api.tidy());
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

describe('[03b v1.0.43 KQ25-1] the slot map outlives its screen (QA25-1 MAJOR)', () => {
  let m: Mounted | null = null;
  afterEach(() => {
    m?.unmount();
    m = null;
  });
  let api: StableSlots;
  function Grid({ keys, id = 'pass/PT', scope }: { keys: string[]; id?: string; scope?: string }) {
    api = useStableSlots(id);
    return (
      <div>
        {api.arrange(keys, undefined, scope).map((x) => (x.gap ? <div key={`gap:${x.key}`} data-gap="" data-k={x.key} /> : <button key={x.key} type="button" data-k={x.key}>{x.key}</button>))}
      </div>
    );
  }
  const order = () => [...m!.container.querySelectorAll('[data-k]')].map((e) => `${e.getAttribute('data-k')}${e.hasAttribute('data-gap') ? '(gap)' : ''}`);

  it('QA25-1: inbox → Answer → back (the screen unmounted and mounted again): every card and gap where it was, Tidy still waiting', () => {
    m = mount();
    m.render(<Grid keys={['T1', 'T2', 'T3', 'T4']} scope="dine_in" />);
    m.render(<Grid keys={['T1', 'T3', 'T4', 'T5']} scope="dine_in" />);
    expect(order()).toEqual(['T1', 'T5', 'T3', 'T4']);
    m.render(<Grid keys={['T1', 'T3', 'T4']} scope="dine_in" />);
    const before = order();
    expect(before).toEqual(['T1', 'T5(gap)', 'T3', 'T4']);
    // the inbox: the Pass unmounts
    m.unmount();
    m = mount();
    m.render(<div>inbox</div>);
    m.unmount();
    // Answer → back on the Pass: a new screen, the same map
    m = mount();
    m.render(<Grid keys={['T1', 'T3', 'T4']} scope="dine_in" />);
    expect(order()).toEqual(before);
    // ⚠️ 03b v1.0.44 KQ26-8: ~~1~~ 2 — Tidy would move T3 and T4 up
    expect(api.pending()).toBe(2);
  });

  it('QA25-1: a reload (the memory gone): this device\'s map is read back from its storage', () => {
    m = mount();
    m.render(<Grid keys={['A', 'B', 'C']} />);
    m.render(<Grid keys={['A', 'C']} />);
    expect(order()).toEqual(['A', 'B(gap)', 'C']);
    m.unmount();
    m = null;
    const kept = localStorage.getItem(`${GRID_STORAGE_PREFIX}pass/PT`);
    expect(kept).not.toBeNull();
    resetGridStore(); // the page reloaded: no memory, and (as the reset clears it) the storage put back as the device kept it
    localStorage.setItem(`${GRID_STORAGE_PREFIX}pass/PT`, kept!);
    m = mount();
    m.render(<Grid keys={['A', 'C', 'D']} />);
    // D (new since) takes the first empty slot; A and C did not move
    expect(order()).toEqual(['A', 'D', 'C']);
  });

  it('each grid has its own map; the Pass dock\'s Tidy lays out the point\'s grid and its takeover sections, not another point\'s', () => {
    m = mount();
    const two = (a: string[], b: string[], c: string[]) =>
      m!.render(
        <>
          <Grid keys={a} id="pass/PT" />
          <Grid keys={b} id="pass/PT/takeover/TANDOOR" />
          <Grid keys={c} id="pass/PT2" />
        </>,
      );
    two(['A', 'B'], ['x', 'y'], ['P', 'Q']);
    two(['B'], ['y'], ['Q']);
    expect(order()).toEqual(['A(gap)', 'B', 'x(gap)', 'y', 'P(gap)', 'Q']);
    expect(pendingGrids('pass/PT')).toBe(2);
    act(() => tidyGrids('pass/PT'));
    two(['B'], ['y'], ['Q']);
    expect(order()).toEqual(['B', 'y', 'P(gap)', 'Q']);
    expect(pendingGrids('pass/PT')).toBe(0);
    expect(pendingGrids('pass/PT2')).toBe(1);
  });
});

describe('[03b v1.0.42 KQ24-10] useFixedGrid: the card height per screen width and orientation', () => {
  let m: Mounted;
  const observers: Array<() => void> = [];
  const RealRO = globalThis.ResizeObserver;
  const width0 = window.innerWidth;
  afterEach(() => {
    m?.unmount();
    globalThis.ResizeObserver = RealRO;
    observers.length = 0;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width0 });
  });
  function setup(): { grid: () => HTMLElement; area: HTMLElement; resize: (w: number, h: number) => void } {
    globalThis.ResizeObserver = class {
      constructor(private readonly cb: () => void) {}
      observe() {
        observers.push(this.cb);
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    const area = document.createElement('div');
    let h = 632;
    Object.defineProperty(area, 'offsetHeight', { configurable: true, get: () => h });
    document.body.append(area);
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    function G() {
      const ref = useFixedGrid(PASS_GRID.landscape, () => area);
      return <div data-g="" ref={ref} />;
    }
    m = mount();
    m.render(<G />);
    return {
      grid: () => m.container.querySelector<HTMLElement>('[data-g]')!,
      area,
      resize: (w, nh) => {
        h = nh;
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
        act(() => observers.forEach((f) => f()));
      },
    };
  }
  it('QA24-10: the window grows 46 px (a browser bar closed): --card-h stays; a width change recomputes it', () => {
    const s = setup();
    expect(s.grid().dataset['cardH']).toBe('310');
    s.resize(1280, 678);
    expect(s.grid().dataset['cardH']).toBe('310');
    expect(s.grid().style.getPropertyValue('--card-h')).toBe('310px');
    // an on-screen keyboard: the height falls, the card keeps its height (the grid scrolls)
    s.resize(1280, 400);
    expect(s.grid().dataset['cardH']).toBe('310');
    s.resize(1366, 678);
    expect(s.grid().dataset['cardH']).toBe(String(fixedCardHeight(678, PASS_GRID.landscape)));
    s.area.remove();
  });
});
