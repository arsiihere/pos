import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { mount, type Mounted } from '../../../test/dom';
import { arrangeSlots, PASS_TAP_HOLD_MS, useTapHold } from './tap-hold';

// ⚠️ 03b v1.0.33 KQ18-6 (QA18-6, lead 10 Dec): after "Handed to customer" on Token 1 the grid reflowed and the next taps
// meant for Token 3 / Token 4 landed on other cards. For 1 s after a tap the cards keep their places: a card that left
// leaves its gap, a new one goes last; then the grid closes up.

describe('[03b v1.0.33 KQ18-6] Pass grid tap hold', () => {
  it('arrangeSlots: no hold → the keys as they are; in a hold → the places at the tap, a gone card a gap, a new one last', () => {
    expect(arrangeSlots(['T3', 'T4'], null)).toEqual([{ key: 'T3', gap: false }, { key: 'T4', gap: false }]);
    expect(arrangeSlots(['T3', 'T4', 'T9'], ['T1', 'T3', 'T4'])).toEqual([
      { key: 'T1', gap: true },
      { key: 'T3', gap: false },
      { key: 'T4', gap: false },
      { key: 'T9', gap: false },
    ]);
  });

  let m: Mounted;
  afterEach(() => {
    m?.unmount();
    vi.useRealTimers();
  });

  function Grid({ keys }: { keys: string[] }) {
    const h = useTapHold();
    return (
      <div className="pcards" ref={h.grid} onPointerDownCapture={h.onPointerDownCapture}>
        {h.arrange(keys).map((s) => (s.gap ? <div key={`gap:${s.key}`} data-gap="" data-k={s.key} /> : <button key={s.key} type="button" data-k={s.key}>{s.key}</button>))}
      </div>
    );
  }

  it('a card handed over within 1 s of a tap keeps its place as a gap; the others stay put; after 1 s the grid closes up', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    m = mount();
    m.render(<Grid keys={['T1', 'T3', 'T4']} />);
    const order = () => [...m.container.querySelectorAll('[data-k]')].map((e) => `${e.getAttribute('data-k')}${e.hasAttribute('data-gap') ? '(gap)' : ''}`);
    act(() => {
      m.container.querySelector('[data-k="T1"]')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    });
    m.render(<Grid keys={['T3', 'T4']} />);
    expect(order()).toEqual(['T1(gap)', 'T3', 'T4']);
    act(() => {
      vi.advanceTimersByTime(PASS_TAP_HOLD_MS);
    });
    expect(order()).toEqual(['T3', 'T4']);
  });
});

describe('[03b v1.0.34 KQ19-9] a card that leaves with no tap keeps its gap 1 s', () => {
  let m: Mounted;
  afterEach(() => {
    m?.unmount();
    vi.useRealTimers();
  });
  function Grid({ keys }: { keys: string[] }) {
    const h = useTapHold();
    return <div className="pcards" ref={h.grid}>{h.arrange(keys).map((s) => (s.gap ? <div key={`gap:${s.key}`} data-gap="" data-k={s.key} /> : <button key={s.key} type="button" data-k={s.key}>{s.key}</button>))}</div>;
  }
  it('served on a tablet (no tap on the Pass): its gap stays, a new card goes last; after 1 s the grid closes up once', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    m = mount();
    m.render(<Grid keys={['T1', 'T3', 'T4']} />);
    const order = () => [...m.container.querySelectorAll('[data-k]')].map((e) => `${e.getAttribute('data-k')}${e.hasAttribute('data-gap') ? '(gap)' : ''}`);
    m.render(<Grid keys={['T3', 'T4']} />);
    expect(order()).toEqual(['T1(gap)', 'T3', 'T4']);
    m.render(<Grid keys={['T0', 'T3', 'T4']} />);
    expect(order()).toEqual(['T1(gap)', 'T3', 'T4', 'T0']);
    act(() => {
      vi.advanceTimersByTime(PASS_TAP_HOLD_MS);
    });
    expect(order()).toEqual(['T0', 'T3', 'T4']);
    act(() => {
      vi.advanceTimersByTime(5 * PASS_TAP_HOLD_MS);
    });
    expect(order()).toEqual(['T0', 'T3', 'T4']);
  });
});

// ⚠️ 03b v1.0.35 KQ21-15 (QA21-15): Ready / Done moved under the finger when another card grew (a note line) or left.
// For the hold every card keeps its height at the hold's start (the tapped one may grow); a KDS part that merged into
// another shown card gives that card its place, never a gap.
describe('[03b v1.0.35 KQ21-15] the tap hold also holds card heights', () => {
  let m: Mounted;
  const desc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  afterEach(() => {
    m?.unmount();
    vi.useRealTimers();
    if (desc !== undefined) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', desc);
  });
  function Grid({ cards }: { cards: Array<[string, number]> }) {
    const h = useTapHold();
    const height = new Map(cards);
    return (
      <div className="pcards" ref={h.grid} onPointerDownCapture={h.onPointerDownCapture}>
        {h.arrange(cards.map(([k]) => k)).map((s) => (s.gap ? <div key={`gap:${s.key}`} data-gap="" data-k={s.key} /> : <article key={s.key} data-k={s.key} data-h={height.get(s.key)}><button type="button">{s.key}</button></article>))}
      </div>
    );
  }
  // ⚠️ Changed by 03b v1.0.38 KQ22-15: every card, the tapped one too, keeps its height as a floor and may grow only up to
  // its row's height at the hold's start (here one row, 220 px): T1's Ready band no longer pushes the row under it
  it('a card that grows in the hold grows only up to its row; the tapped card too; after the hold no limit', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return Number(this.getAttribute('data-h') ?? 0); } });
    m = mount();
    m.render(<Grid cards={[['T1', 200], ['T3', 180], ['T4', 220]]} />);
    const style = (k: string) => {
      const s = m.container.querySelector<HTMLElement>(`[data-k="${k}"]`)!.style;
      return [s.minHeight, s.maxHeight, s.overflow];
    };
    act(() => {
      m.container.querySelector('[data-k="T1"] button')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    });
    // T3 gains a note line, T1 (tapped) gains its Ready band
    m.render(<Grid cards={[['T1', 260], ['T3', 205], ['T4', 220]]} />);
    expect(style('T3')).toEqual(['180px', '220px', 'hidden']);
    expect(style('T1')).toEqual(['200px', '220px', 'hidden']);
    expect(style('T4')).toEqual(['220px', '220px', 'hidden']);
    act(() => {
      vi.advanceTimersByTime(PASS_TAP_HOLD_MS);
    });
    expect(style('T3')).toEqual(['', '', '']);
    expect(style('T1')).toEqual(['', '', '']);
  });

  it('arrangeSlots with an alias: a held part now shown in another card takes that card to its place, once', () => {
    const alias = (k: string) => (k === 'N-p2' ? 'N' : undefined);
    expect(arrangeSlots(['N', 'B'], ['A', 'N-p2', 'B'], alias)).toEqual([
      { key: 'A', gap: true },
      { key: 'N', gap: false },
      { key: 'B', gap: false },
    ]);
    expect(arrangeSlots(['N'], ['N', 'N-p2'], alias)).toEqual([
      { key: 'N', gap: false },
      { key: 'N-p2', gap: true },
    ]);
  });
});

// ⚠️ 03b v1.0.38 KQ22-15 (QA21-15 NOT FIXED in QA22, lead 11 Dec): Token 5 handed over, then Token 6's Done tapped a
// moment later hit empty space (the grid closed up 1 s after the hand-over); T2's Ready band pushed the cards under it
// down. The grid settles only once nobody has tapped ANYWHERE for 1.5 s; a card grows in a hold only up to its row.
describe('[03b v1.0.38 KQ22-15] the grid settles only when nobody has tapped for 1.5 s', () => {
  let m: Mounted;
  const descH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  const descT = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop');
  afterEach(() => {
    m?.unmount();
    vi.useRealTimers();
    if (descH !== undefined) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', descH);
    if (descT !== undefined) Object.defineProperty(HTMLElement.prototype, 'offsetTop', descT);
  });
  /** cards: [key, height, top] */
  function Grid({ cards, scope }: { cards: Array<[string, number, number]>; scope?: string }) {
    const h = useTapHold();
    const box = new Map(cards.map(([k, hh, top]) => [k, [hh, top] as const]));
    return (
      <>
        <button type="button" data-k="outside">sheet</button>
        <div className="pcards" ref={h.grid} onPointerDownCapture={h.onPointerDownCapture}>
          {h.arrange(cards.map(([k]) => k), undefined, undefined, scope).map((s) =>
            s.gap ? <div key={`gap:${s.key}`} data-gap="" data-k={s.key} /> : <article key={s.key} data-k={s.key} data-h={box.get(s.key)?.[0]} data-top={box.get(s.key)?.[1]}><button type="button">{s.key}</button></article>,
          )}
        </div>
      </>
    );
  }
  const order = () => [...m.container.querySelectorAll('.pcards [data-k]')].map((e) => `${e.getAttribute('data-k')}${e.hasAttribute('data-gap') ? '(gap)' : ''}`);
  const tap = (sel: string) =>
    act(() => {
      m.container.querySelector(sel)!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    });
  const wait = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  const style = (k: string) => {
    const s = m.container.querySelector<HTMLElement>(`[data-k="${k}"]`)!.style;
    return [s.minHeight, s.maxHeight];
  };
  function boxes() {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return Number(this.getAttribute('data-h') ?? 0); } });
    Object.defineProperty(HTMLElement.prototype, 'offsetTop', { configurable: true, get(this: HTMLElement) { return Number(this.getAttribute('data-top') ?? 0); } });
  }

  it('Token 5 handed over in a sheet: its gap stays 1.5 s; a tap 1.2 s later (Token 6 Done) holds it 1.5 s more', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    m = mount();
    m.render(<Grid cards={[['Token 4', 200, 0], ['Token 5', 200, 0], ['Token 6', 200, 0]]} />);
    // the Hand over sheet's button is not on the grid: the tap still counts
    tap('[data-k="outside"]');
    m.render(<Grid cards={[['Token 4', 200, 0], ['Token 6', 200, 0]]} />);
    expect(order()).toEqual(['Token 4', 'Token 5(gap)', 'Token 6']);
    wait(1_200); // past v1.0.34's 1 s: QA22 tapped here and missed
    expect(order()).toEqual(['Token 4', 'Token 5(gap)', 'Token 6']);
    tap('[data-k="Token 6"] button');
    wait(1_200);
    expect(order(), 'a tap pushes the settle 1.5 s past itself').toEqual(['Token 4', 'Token 5(gap)', 'Token 6']);
    wait(300);
    expect(order()).toEqual(['Token 4', 'Token 6']);
  });

  it('a card that leaves with no tap holds 1.5 s; a tap anywhere in it pushes the settle; nothing moves until 1.5 s idle', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    m = mount();
    m.render(<Grid cards={[['T5', 200, 0], ['Token 5', 200, 0], ['Token 6', 200, 0]]} />);
    m.render(<Grid cards={[['Token 5', 200, 0], ['Token 6', 200, 0]]} />);
    wait(1_400);
    expect(order()).toEqual(['T5(gap)', 'Token 5', 'Token 6']);
    tap('[data-k="outside"]');
    wait(1_400);
    expect(order()).toEqual(['T5(gap)', 'Token 5', 'Token 6']);
    wait(100);
    expect(order()).toEqual(['Token 5', 'Token 6']);
  });

  it('T2 Ready grows: up to its row\'s height nothing moves; past it the card is held until the grid settles', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    boxes();
    m = mount();
    // row 1: T2 (180) and T3 (240); row 2: T4 under them
    m.render(<Grid cards={[['T2', 180, 0], ['T3', 240, 0], ['T4', 200, 254]]} />);
    tap('[data-k="T2"] button');
    m.render(<Grid cards={[['T2', 300, 0], ['T3', 240, 0], ['T4', 200, 254]]} />);
    expect(style('T2'), 'the tapped card grows only to its row: T4 stays where it is').toEqual(['180px', '240px']);
    expect(style('T4')).toEqual(['200px', '200px']);
    wait(1_000);
    tap('[data-k="T4"] button');
    wait(1_000);
    expect(style('T2')).toEqual(['180px', '240px']);
    wait(500);
    expect(style('T2'), 'settled: no limit').toEqual(['', '']);
  });

  it('a filter change lays out at once: no gap for a card a chip hides', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    m = mount();
    m.render(<Grid cards={[['T1', 200, 0], ['Token 2', 200, 0]]} scope="all" />);
    tap('[data-k="outside"]');
    m.render(<Grid cards={[['Token 2', 200, 0]]} scope="takeaway" />);
    expect(order()).toEqual(['Token 2']);
  });
});
