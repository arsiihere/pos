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
