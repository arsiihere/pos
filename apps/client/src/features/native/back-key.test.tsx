import { act, useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../../../test/dom';
import { Dialog } from '../alerts/ui';
import { handleBack, screenBackStep, type ScreenBackInput } from './back-key';

// ⚠️ 05b v1.0.2 TB-1 (QA25T-2 MAJOR): Android Back never leaves the POS — keyboard (blur) → the top layer (as
// Escape) → the screen's own Back → nothing. Real staff dialogs close through the same Escape the keyboard sends.

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});
const render = (node: ReactNode) => {
  m = mount();
  m.render(node);
};
const has = (text: string) => (document.body.textContent ?? '').includes(text);

function TwoDialogs({ onOuter, onInner }: { onOuter: () => void; onInner: () => void }) {
  const [outer, setOuter] = useState(true);
  const [inner, setInner] = useState(true);
  return (
    <div className="pu staff">
      {outer && (
        <Dialog sheet={false} labelledBy="o" onClose={() => (setOuter(false), onOuter())}>
          <h2 id="o">Outer</h2>
          <input aria-label="search" />
          {inner && (
            <Dialog sheet labelledBy="i" onClose={() => (setInner(false), onInner())}>
              <h2 id="i">Inner</h2>
            </Dialog>
          )}
        </Dialog>
      )}
    </div>
  );
}

describe('[05b v1.0.2 TB-1, QA25T-2] handleBack', () => {
  it('a focused field is blurred, then the top layer closes; the next Back closes the next layer; then the screen', () => {
    const outer = vi.fn();
    const inner = vi.fn();
    render(<TwoDialogs onOuter={outer} onInner={inner} />);
    const field = document.querySelector<HTMLInputElement>('input[aria-label="search"]')!;
    field.focus();
    const back = vi.fn(() => true);
    act(() => void expect(handleBack(document, back)).toBe('layer'));
    expect(document.activeElement).not.toBe(field);
    expect(has('Inner')).toBe(false);
    expect(has('Outer')).toBe(true);
    act(() => void expect(handleBack(document, back)).toBe('layer'));
    expect(has('Outer')).toBe(false);
    expect(back).not.toHaveBeenCalled();
    expect(handleBack(document, back)).toBe('screen');
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('a popup marked data-back-layer closes on the same Escape (the person menu)', () => {
    const onClose = vi.fn();
    render(
      <div data-back-layer="" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        menu
      </div>,
    );
    expect(handleBack(document, () => true)).toBe('layer');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a blocking layer (the idle lock) → nothing: no layer closes, no screen change', () => {
    const outer = vi.fn();
    render(
      <>
        <TwoDialogs onOuter={outer} onInner={outer} />
        <div data-back-block="">locked</div>
      </>,
    );
    const back = vi.fn(() => true);
    expect(handleBack(document, back)).toBe('blocked');
    expect(outer).not.toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();
  });

  it('no layer and no screen Back → nothing (never leaves)', () => {
    render(<button type="button">x</button>);
    expect(handleBack(document, () => false)).toBe('none');
  });

  it('Escape from the keyboard and Back do the same to a route sheet\'s keydown handler', () => {
    const onClose = vi.fn();
    render(
      <section role="dialog" aria-modal="true" data-route-sheet="" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <button type="button">in</button>
      </section>,
    );
    m!.key(m!.button('in'), 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
    handleBack(document, () => false);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('[05b v1.0.2 TB-1, QA25T-2] screenBackStep — the same target as the screen\'s own Back', () => {
  const base: ScreenBackInput = { ctx: null, kioskBack: false, route: '/tables', home: '/tables', tabRoots: ['/tables', '/takeaway'] };
  it('the order screen\'s "‹ Floor" (back_to) — the leave guard asks before an unsent cart leaves', () => {
    expect(screenBackStep({ ...base, route: '/order/dine_in/T4?free=1&guests=2', ctx: { label: 'Table T4', token: null, name: null, sub: null, back_to: { route: '/tables?floor=F1', label: 'Floor' } } })).toEqual({ kind: 'go', route: '/tables?floor=F1' });
  });
  it('the takeaway token view\'s Back', () => {
    expect(screenBackStep({ ...base, route: '/takeaway', ctx: { label: 'Token', token: '3', name: null, sub: null, back: true } })).toEqual({ kind: 'tk_back' });
  });
  it('the kiosk Back chip\'s return', () => {
    expect(screenBackStep({ ...base, route: '/inbox', kioskBack: true })).toEqual({ kind: 'kiosk' });
  });
  it('a secondary screen (Open orders under the floor, Held, Inbox, Me) → home; home and tab roots → nothing', () => {
    for (const route of ['/orders?type=dine_in', '/held', '/inbox', '/me', '/requests']) expect(screenBackStep({ ...base, route })).toEqual({ kind: 'go', route: '/tables' });
    expect(screenBackStep(base)).toEqual({ kind: 'none' });
    expect(screenBackStep({ ...base, route: '/tables?floor=F2' })).toEqual({ kind: 'none' });
    expect(screenBackStep({ ...base, route: '/takeaway' })).toEqual({ kind: 'none' });
  });
  it('a Manager tools sub-page → Manager tools (its slot\'s link)', () => {
    expect(screenBackStep({ ...base, route: '/day-close', ctx: { label: 'Manager tools', token: null, name: null, sub: null, home: '/manager' } })).toEqual({ kind: 'go', route: '/manager' });
  });
});
