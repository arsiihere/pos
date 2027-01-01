// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (vitest serves a
// `.css?raw` import empty), as css-qa3.test.ts does
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../../../../test/dom';
import { createToastBus, TOAST_ACTION_MS, TOAST_MS, ToastView } from './toast';

// ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-16): a toast never sits over an action button and never moves under a tap — a toast with
// an action stays while a pointer is down on it (or over it) and for at least 8 s; on the dine floor it sits at the top.

let m: Mounted;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  m?.unmount();
  vi.useRealTimers();
});

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const shown = () => m.container.querySelector<HTMLElement>('.toast');

describe('[02b v1.0.45 DN-B48] toast timing', () => {
  it('[02b v1.0.45 DN-B48] a plain toast goes after 4 s; a toast with an action stays at least 8 s', () => {
    const bus = createToastBus();
    m = mount();
    m.render(<ToastView bus={bus} />);
    act(() => bus.show({ text: 'Saved' }));
    advance(TOAST_MS + 10);
    expect(shown()).toBeNull();
    expect(TOAST_ACTION_MS).toBe(8_000);
    act(() => bus.show({ text: 'Waiting: 2 new', action: { label: 'Open inbox', run: () => undefined } }));
    advance(7_900);
    expect(shown()?.textContent).toContain('Open inbox');
    advance(200);
    expect(shown()).toBeNull();
  });

  it('[02b v1.0.45 DN-B48] while a pointer is down on it, it stays and is not replaced; the tap lands on its own action', () => {
    const bus = createToastBus();
    const run = vi.fn();
    m = mount();
    m.render(<ToastView bus={bus} />);
    act(() => bus.show({ text: 'Waiting: 2 new', action: { label: 'Open inbox', run } }));
    const btn = m.button('Open inbox');
    act(() => {
      btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    });
    advance(20_000);
    act(() => bus.show({ text: 'Another thing' }));
    expect(shown()?.textContent).toContain('Waiting: 2 new');
    act(() => {
      btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    });
    m.click(btn);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('[02b v1.0.45 DN-B48] hovered, an action toast stays; after the pointer leaves it goes in its own time', () => {
    const bus = createToastBus();
    m = mount();
    m.render(<ToastView bus={bus} />);
    act(() => bus.show({ text: 'Waiting: 2 new', action: { label: 'Open inbox', run: () => undefined } }));
    const toast = shown()!;
    act(() => {
      toast.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    });
    advance(30_000);
    expect(shown()).not.toBeNull();
    act(() => {
      toast.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
    });
    advance(TOAST_ACTION_MS + 10);
    expect(shown()).toBeNull();
  });
});

describe('[12r QA R-73] a toast that stays', () => {
  it('stays until it is tapped away; another toast shows over it and then it is back; two of them come one after the other', () => {
    const bus = createToastBus();
    m = mount();
    m.render(<ToastView bus={bus} />);
    act(() => bus.show({ text: 'D230 cannot go', tone: 'warn', stay: true }));
    act(() => bus.show({ text: 'D231 cannot go', tone: 'warn', stay: true }));
    advance(600_000);
    expect(shown()?.textContent).toContain('D230 cannot go');
    act(() => bus.show({ text: 'Saved' }));
    expect(shown()?.textContent).toContain('Saved');
    advance(TOAST_MS + 10);
    expect(shown()?.textContent).toContain('D230 cannot go');
    m.click(shown()!.querySelector('[data-toast-close]'));
    expect(shown()?.textContent).toContain('D231 cannot go');
    act(() => shown()!.click());
    expect(shown()).toBeNull();
  });

  it('it names its bags; one that has left is not named any more, and with the last one it goes by itself', () => {
    const bus = createToastBus();
    m = mount();
    m.render(<ToastView bus={bus} />);
    act(() => bus.show({ text: 'Not sent', stay: true, about: { orders: [{ id: 'A', token: 'D247' }, { id: 'B', token: 'D251' }], until: 'gone' } }));
    act(() => bus.show({ text: 'D246 cannot go', stay: true, about: { orders: [{ id: 'C', token: 'D246' }], until: 'sent' } }));
    expect(shown()?.querySelector('small')?.textContent).toBe('D247 D251');
    expect(bus.waitsFor()).toEqual(['A', 'B']);
    act(() => bus.left(['A'], 'gone'));
    expect(shown()?.querySelector('small')?.textContent).toBe('D251');
    act(() => bus.left(['B', 'C'], 'gone'));
    expect(shown()?.textContent).toContain('D246 cannot go'); // it says who has the bag: that it has left is no reason to go
    act(() => bus.left(['C'], 'sent'));
    expect(shown()).toBeNull();
  });

  it('a toast that was there goes when one that stays comes', () => {
    const bus = createToastBus();
    m = mount();
    m.render(<ToastView bus={bus} />);
    act(() => bus.show({ text: 'Kashif goes with D230' }));
    act(() => bus.show({ text: 'D230 cannot go', tone: 'warn', stay: true }));
    expect(shown()?.textContent).toContain('D230 cannot go');
  });
});

describe('[02b v1.0.45 DN-B48] the dine floor toast sits at the top', () => {
  it('[02b v1.0.45 DN-B48] .dn-floor moves the toast to the top, clear of the Seat button and the dock', () => {
    const DIR = join(__dirname, '../../../../../../packages/ui-kit/components');
    const css = readFileSync(join(DIR, 'pulse-dine.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/\.pu:has\(\.dn-floor\) \.toast \{[^}]*top: [^;]+;[^}]*bottom: auto/);
  });
});
