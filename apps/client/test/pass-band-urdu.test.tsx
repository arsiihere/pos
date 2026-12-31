import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from './dom';
import { useBannerBand } from '../src/features/pass/banner-strip';

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  vi.unstubAllGlobals();
});

function Page() {
  const band = useRef<HTMLDivElement>(null);
  useBannerBand(band);
  return (
    <div className="pu">
      <main className="pass">
        <div ref={band} className="pbanners" />
      </main>
    </div>
  );
}

describe('[QA P9-50] the Pass band on a phone', () => {
  it('the page above the band grows or shrinks (the tab bar gets its Urdu font): the band is measured again', () => {
    const seen: Element[] = [];
    let changed = () => {};
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: () => void) {
        changed = cb;
      }
      observe(el: Element) {
        seen.push(el);
      }
      disconnect() {}
    });
    m = mount();
    m.render(<Page />);
    const band = m.container.querySelector<HTMLElement>('.pbanners')!;
    const root = m.container.querySelector<HTMLElement>('.pu')!;
    expect(seen).toContain(m.container.querySelector('main.pass'));
    band.getBoundingClientRect = () => ({ left: 0, right: 390, top: 0, bottom: window.innerHeight - 90, width: 390, height: 52, x: 0, y: 0 }) as DOMRect;
    changed();
    expect(root.style.getPropertyValue('--pb-bottom')).toBe('90px');
  });
});
