import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { REVEAL_PAD, revealInSheet, useRevealInSheet } from './reveal';

// ⚠️ 02a v1.1.33 DN-101 (QA25T-9, QA25T-25): ONE function reveals a part that opens inside a sheet body — the line
// actions, a waiting box — inside its own scrolling body (above the foot), and moves nothing else.

function rect(top: number, height: number): DOMRect {
  return { top, bottom: top + height, height, left: 0, right: 400, width: 400, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
}

/** a body 300 px tall (top 100) holding 1000 px; the part at `partTop` (viewport), `partH` tall */
function setup(partTop: number, partH: number, o: { scrolls?: boolean } = {}) {
  const sheet = document.createElement('section');
  sheet.className = 'tv';
  const body = document.createElement('div');
  body.style.overflowY = o.scrolls === false ? 'hidden' : 'auto';
  const part = document.createElement('div');
  body.appendChild(part);
  sheet.appendChild(body);
  document.body.appendChild(sheet);
  Object.defineProperty(body, 'clientHeight', { value: 300 });
  Object.defineProperty(body, 'scrollHeight', { value: 1000 });
  body.getBoundingClientRect = () => rect(100, 300);
  part.getBoundingClientRect = () => rect(partTop - body.scrollTop, partH);
  return { sheet, body, part };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('[02a v1.1.33 DN-101, QA25T-9, QA25T-25] revealInSheet', () => {
  it('a part under the body\'s bottom (under the action bar) scrolls up into view, whole', () => {
    const { body, part } = setup(500, 120);
    revealInSheet(part);
    // its bottom at the body's bottom less the pad: 500 + 120 - (100 + 300 - 8)
    expect(body.scrollTop).toBe(500 + 120 - (400 - REVEAL_PAD));
  });

  it('a part taller than the body shows its top', () => {
    const { body, part } = setup(500, 600);
    revealInSheet(part);
    expect(body.scrollTop).toBe(500 - (100 + REVEAL_PAD));
  });

  it('a part above the body\'s top scrolls down into view; a part in view does not move', () => {
    const a = setup(40, 50);
    a.body.scrollTop = 200;
    a.part.getBoundingClientRect = () => rect(40, 50);
    revealInSheet(a.part);
    expect(a.body.scrollTop).toBe(200 - (100 + REVEAL_PAD - 40));
    document.body.innerHTML = '';
    const b = setup(200, 50);
    revealInSheet(b.part);
    expect(b.body.scrollTop).toBe(0);
  });

  it('only the nearest scrolling box moves: a box that does not scroll, the sheet and the page stay', () => {
    const { body, part } = setup(500, 120, { scrolls: false });
    revealInSheet(part);
    expect(body.scrollTop).toBe(0);
    expect(document.documentElement.scrollTop).toBe(0);
  });
});

describe('[02a v1.1.33 DN-101] useRevealInSheet', () => {
  let m: Mounted;
  afterEach(() => m?.unmount());

  it('reveals each time its key turns on or changes; with onMount: false not the key it was drawn with', async () => {
    const seen: string[] = [];
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => {
      f(0);
      return 1;
    });
    let set: (k: string | null) => void = () => {};
    function Part({ onMount }: { onMount: boolean }) {
      const [k, setK] = useState<string | null>('A1');
      set = setK;
      const ref = useRevealInSheet<HTMLDivElement>(k, { onMount });
      return (
        <div
          ref={(box) => {
            if (box === null) return;
            box.style.overflowY = 'auto';
            Object.defineProperty(box, 'clientHeight', { value: 300, configurable: true });
            Object.defineProperty(box, 'scrollHeight', { value: 1000, configurable: true });
            box.getBoundingClientRect = () => rect(0, 300);
          }}
        >
          <div
            ref={(el) => {
              ref.current = el;
              if (el !== null) el.getBoundingClientRect = () => (seen.push(String(k)), rect(0, 10));
            }}
          />
        </div>
      );
    }
    m = mount();
    m.render(<Part onMount={false} />);
    await flush();
    expect(seen).toEqual([]);
    set('A2');
    await flush();
    expect(seen).toEqual(['A2']);
    set(null);
    await flush();
    expect(seen).toEqual(['A2']);
    m.unmount();
    seen.length = 0;
    m = mount();
    m.render(<Part onMount />);
    await flush();
    expect(seen).toEqual(['A1']);
    vi.unstubAllGlobals();
  });
});
