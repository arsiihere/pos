import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { anchorBox, ASK_MAX_W, CardLayer } from './card-layer';

// ⚠️ 03b v1.0.42 KQ24-2 (QA24-2 MAJOR): "Due 12:14 AM · Start now?" opened inside the card, clipped at its right edge
// behind a sideways scrollbar, in every column. Every popover / confirm of a Pass or KDS card goes to the page's overlay
// layer (a portal into `.pu`), fully on the screen.
const VW = 1280;
const VH = 800;
const box = (left: number, top: number, w = 44, h = 44) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h });

describe('[03b v1.0.42 KQ24-2] anchorBox: the early-Done ask over its Done box, wholly on the screen', () => {
  // the Done box of a line in the left / right column, top / bottom row of the Pass at 1280 × 800
  const cases = {
    'left column, top row': box(330, 140),
    'right column, top row': box(1220, 140),
    'left column, bottom row': box(330, 760),
    'right column, bottom row': box(1230, 790),
    'off the left edge (narrow card)': box(20, 300),
  };
  for (const [where, r] of Object.entries(cases)) {
    it(`${where}: inside the screen, over the box, its end on Done's end (LTR)`, () => {
      const b = anchorBox(r, { width: VW, height: VH }, 'ltr', 200);
      expect(b.left).toBeGreaterThanOrEqual(0);
      expect(b.top).toBeGreaterThanOrEqual(0);
      expect(b.left + b.width).toBeLessThanOrEqual(VW);
      expect(b.top + b.height).toBeLessThanOrEqual(VH);
      expect(b.width).toBeLessThanOrEqual(ASK_MAX_W);
      expect(b.height).toBe(r.height);
      // it covers the Done box (the second tap lands on the same pixels) whenever the box itself is on the screen
      if (r.right <= VW && r.bottom <= VH) {
        expect(b.left).toBeLessThanOrEqual(r.left);
        expect(b.left + b.width).toBeGreaterThanOrEqual(r.right);
        expect(b.top).toBe(r.top);
      }
    });
  }
  it('RTL: it starts at Done\'s start and grows to the right, inside the screen', () => {
    const b = anchorBox(box(1200, 100), { width: VW, height: VH }, 'rtl', 200);
    expect(b.left + b.width).toBeLessThanOrEqual(VW);
    expect(b.left).toBeLessThanOrEqual(1200);
    const c = anchorBox(box(40, 100), { width: VW, height: VH }, 'rtl', 200);
    expect(c.left).toBe(40);
  });
});

describe('[03b v1.0.42 KQ24-2] CardLayer', () => {
  let m: Mounted;
  afterEach(() => m?.unmount());
  it('portals into the page root (.pu), never inside the card', async () => {
    m = mount();
    // the page root is there before any card opens a popover (as on the staff page)
    const page = (open: boolean) => (
      <div className="pu staff">
        <article className="pc">
          {open && (
            <CardLayer>
              <div data-x="">ask</div>
            </CardLayer>
          )}
        </article>
      </div>
    );
    m.render(page(false));
    m.render(page(true));
    await flush();
    const x = m.container.querySelector('[data-x]')!;
    expect(x.closest('article.pc')).toBeNull();
    expect(x.parentElement?.classList.contains('pu')).toBe(true);
  });
});
