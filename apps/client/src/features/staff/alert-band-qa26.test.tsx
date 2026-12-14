// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (vitest serves a
// `.css?raw` import empty), as manager-qa19.test.tsx does
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
/* eslint-enable no-restricted-imports */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { topRoomPx } from '../alerts/Banner';
import { createManagerFixture, FIXTURE_REQUESTS } from '../desk/testing/manager-fake';
import { ManagerHome } from '../desk/manager/ManagerHome';
import { alertBandShown, phoneCardInFlow } from './StaffApp';
import { AlertBandSlotContext } from '../alerts/band-slot';
import { MgrRoot } from '../desk/manager/parts';

// ⚠️ 01d v1.3.41 QA26-3 (docs/reviews/00-qa26.md): nothing that arrives at the top of a phone screen pushes the page —
// the phone's alert band is always there while the card sits in the page flow, a column's top room is one fixed height
// whatever shows, and Manager tools' Requests block keeps its place empty or not. The e2e 05-manager-qa26 measures the
// page in a real browser (390 and 1568); these pin the rules.

describe('[01d v1.3.41 QA26-3] the alert band', () => {
  it('is kept wherever the card sits in the page flow, card or not; never on the Switch user names or signed out', () => {
    // Imran's phone on To verify (a phone by size, and a phone device in a wide window on a Manager tools page)
    expect(alertBandShown(phoneCardInFlow(true, 'phone', '/to-verify'), true, false)).toBe(true);
    expect(alertBandShown(phoneCardInFlow(false, 'phone', '/to-verify'), true, false)).toBe(true);
    expect(alertBandShown(phoneCardInFlow(false, 'phone', '/manager'), true, false)).toBe(true);
    // a phone device in a wide window on the floor keeps the floating card (its column keeps the fixed top room)
    expect(alertBandShown(phoneCardInFlow(false, 'phone', '/tables'), true, false)).toBe(false);
    expect(alertBandShown(phoneCardInFlow(false, 'tablet', '/to-verify'), true, false)).toBe(false);
    expect(alertBandShown(true, false, false)).toBe(false);
    expect(alertBandShown(true, true, true)).toBe(false);
  });
});

describe('[01d v1.3.41 QA26-3] a column\'s top room', () => {
  const column = (card: string, more: string): Element => {
    const el = document.createElement('div');
    el.style.setProperty('--abn-fixed-h', card);
    el.style.setProperty('--abn-more-h', more);
    document.body.append(el);
    return el;
  };
  afterEach(() => document.body.replaceChildren());

  it('is the fixed cards, their gaps and the "more" bar — the same whatever the stack shows now', () => {
    const c = column('136px', '48px');
    expect(topRoomPx(c, 1)).toBe(12 + 136 + 10 + 48 + 8);
    expect(topRoomPx(c, 2)).toBe(12 + 2 * 136 + 2 * 10 + 48 + 8);
    // Urdu's taller card (the kit's own value) makes a taller room, read from the column, never from a card on screen
    expect(topRoomPx(column('168px', '48px'), 1)).toBe(12 + 168 + 10 + 48 + 8);
  });
});

describe('[01d v1.3.41 QA26-3] Manager tools: the Requests block', () => {
  let m: Mounted;
  beforeEach(() => (m = mount()));
  afterEach(() => m.unmount());
  const ALL = { today: true, trail: true, shifts: true, days: true, verify: true, audit: true, devices: false, test: false, close: true };
  async function home(requests: typeof FIXTURE_REQUESTS) {
    m.render(<ManagerHome data={createManagerFixture()} online now={() => Date.UTC(2026, 10, 28, 9, 4)} utcOffsetMs={5 * 3_600_000} requests={requests} can={ALL} dayOpen="open" onNavigate={vi.fn()} />);
    await flush(8);
  }

  it('is there with no request ("No requests waiting"), before Close the day, so a request that comes moves nothing below it', async () => {
    await home([]);
    const block = m.container.querySelector('[data-mgr-requests]');
    expect(block, 'the block is there with nothing waiting').not.toBeNull();
    expect(block!.textContent).toContain('No requests waiting');
    expect(block!.classList.contains('dk-mgr-reqs'), 'its fixed height (kit .dk-mgr-reqs)').toBe(true);
    await home(FIXTURE_REQUESTS);
    const again = m.container.querySelector('[data-mgr-requests]')!;
    expect(again.querySelectorAll('.dk-mgr-reqs__rows [data-req]').length, 'the rows scroll inside it').toBe(FIXTURE_REQUESTS.length);
    expect(again.textContent).not.toContain('No requests waiting');
  });
});

// ⚠️ 01d v1.3.41 QA26-3 (integration, 56100224: kiosk QA19-2 "the CLOSE box … covered by ph-band__empty"): on a page
// that scrolls as one region the band is the first block of that region — part of the page layout, never a strip above
// it. The e2e 05-manager-qa26 "[01d QA26-3 integration]" walks every Manager tools page; these pin the wiring.
describe('[01d v1.3.41 QA26-3 integration] the band in the page\'s scrolling region', () => {
  it('a Manager tools page root holds the band\'s slot first while the shell shows the band; none without it', () => {
    const slots: Array<HTMLDivElement | null> = [];
    const set = (el: HTMLDivElement | null) => slots.push(el);
    const m1 = mount();
    m1.render(
      <AlertBandSlotContext.Provider value={set}>
        <MgrRoot online={false} asOf={null} utcOffsetMs={0}>
          <main className="dk-page" />
        </MgrRoot>
      </AlertBandSlotContext.Provider>,
    );
    const root = m1.container.querySelector('.dk-root.dk-mgr')!;
    expect(root.firstElementChild?.classList.contains('ph-band-slot'), 'the slot is the first block (above the offline banner too)').toBe(true);
    expect(slots.at(-1)).toBe(root.firstElementChild);
    m1.unmount();
    expect(slots.at(-1), 'the slot is handed back when the page goes').toBe(null);
    const m2 = mount();
    m2.render(
      <MgrRoot online asOf={null} utcOffsetMs={0}>
        <main className="dk-page" />
      </MgrRoot>,
    );
    expect(m2.container.querySelector('.ph-band-slot'), 'no band (a counter, a tablet): no slot').toBe(null);
    m2.unmount();
  });

  it('the kit: the page root is the one scrolling region while it holds the band; the page under it at its own height', () => {
    const css = readFileSync(resolve(__dirname, '../../../../../packages/ui-kit/components/staff-02-additions.css'), 'utf8');
    expect(css).toContain('.dk-root.dk-mgr:has(> .ph-band-slot) { overflow-y: auto;');
    expect(css).toContain('.dk-root.dk-mgr:has(> .ph-band-slot) > .dk-page { overflow: visible; flex: 1 0 auto; }');
    // never a strip pinned over the content: the band itself is neither sticky nor fixed
    expect(css).not.toMatch(/\.ph-band[^{]*\{[^}]*position: (sticky|fixed)/);
  });
});
