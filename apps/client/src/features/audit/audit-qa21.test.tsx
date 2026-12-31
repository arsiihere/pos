import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { ShellContext } from '../staff/shell/hooks';
import type { AuditApi, BusinessDayWindow } from './api';
import { AuditLog } from './AuditLog';
import { exportFileName } from './export';
import { DAY, FakeIO, fakeApi, OFFSET, shellFor } from './test-fixtures';

// ⚠️ 05 v1.0.81 QA21-19 (MINOR; lead rule "business day, never calendar day"): the Activity log opens on the BUSINESS
// day — the open one, else the last closed one. Cross-midnight fixture: Day 1 opened Thu 10 Dec 23:30 PKT, closed
// Fri 11 Dec 00:15; the log opened at 00:05 (day open), right after the close (00:20) and the next morning (09:00).

const OPENED = Date.UTC(2026, 11, 10, 18, 30); // 10 Dec 23:30 PKT
const CLOSED = Date.UTC(2026, 11, 10, 19, 15); // 11 Dec 00:15 PKT

let m: Mounted | null = null;
beforeEach(() => {
  FakeIO.all = [];
  vi.stubGlobal('IntersectionObserver', FakeIO);
});
afterEach(() => {
  m?.unmount();
  m = null;
  setLanguage('en');
  vi.unstubAllGlobals();
});

function open(day: BusinessDayWindow | null, now: number) {
  const fake = fakeApi({ first: { entries: [], next_cursor: null } });
  const api: AuditApi = { ...fake.api, businessDay: vi.fn(async () => ({ ok: true as const, data: { day } })) };
  m = mount();
  m.render(
    <ShellContext.Provider value={shellFor(undefined, now, api)}>
      <AuditLog />
    </ShellContext.Provider>,
  );
  return fake.calls;
}

describe('[05 v1.0.81 QA21-19] the Activity log opens on the business day', () => {
  it('00:05, the day still open: from its opening (23:30, before midnight), on past now; "Business day · Thu 10 Dec"; one read, never the calendar day first', async () => {
    const now = Date.UTC(2026, 11, 10, 19, 5);
    const calls = open({ business_date: '2026-12-10', opened_at: OPENED, closed_at: null }, now);
    await flush(6);
    expect(calls.map((c) => [c.q.from, c.q.to])).toEqual([[OPENED, now + DAY]]);
    expect(m!.container.querySelector('.au__bar .flt b')?.textContent).toBe('Business day · Thu 10 Dec');
  });

  it('right after the 00:15 close and the next morning: the closed day, opening to close, whole', async () => {
    for (const now of [Date.UTC(2026, 11, 10, 19, 20), Date.UTC(2026, 11, 11, 4, 0)]) {
      const calls = open({ business_date: '2026-12-10', opened_at: OPENED, closed_at: CLOSED }, now);
      await flush(6);
      expect(calls.map((c) => [c.q.from, c.q.to])).toEqual([[OPENED, CLOSED + 1]]);
      expect(m!.container.querySelector('.au__bar .flt b')?.textContent).toBe('Business day · Thu 10 Dec');
      m!.unmount();
      m = null;
    }
  });

  it('no business day yet: the calendar day (nothing else is known)', async () => {
    const now = Date.UTC(2026, 11, 10, 19, 5);
    const calls = open(null, now);
    await flush(6);
    const midnight = Date.UTC(2026, 11, 11) - OFFSET;
    expect(calls.map((c) => [c.q.from, c.q.to])).toEqual([[midnight, midnight + DAY]]);
  });

  it('the CSV of a business day is named by its date', () => {
    expect(exportFileName('Gulberg', { from: OPENED, to: CLOSED + 1, business: { business_date: '2026-12-10', open: false } }, OFFSET)).toBe('audit-gulberg-business-day-2026-12-10.csv');
  });
});

// ⚠️ 05 v1.0.83 QA21-F2b (QA21 follow-up 2b): the Date presets read "This business day" / "Previous business day" once
// the hub names a business day — Day 2 opened 11 Dec 11:00 PKT on the same calendar week; the previous one is Day 1
// (10 Dec 23:30 → 11 Dec 00:15), before and after midnight, never the calendar "Yesterday".
describe('[05 v1.0.83 QA21-F2b] the Activity log presets are business days', () => {
  const DAY2 = Date.UTC(2026, 11, 11, 6, 0); // 11 Dec 11:00 PKT
  const NOW = Date.UTC(2026, 11, 11, 9, 0);
  const flt = () => m!.container.querySelector<HTMLButtonElement>('.au__bar .flt')!;
  const pop = () => m!.container.querySelector<HTMLElement>('.pop')!;

  it('[04 §8 a11y] the panel opened before the hub has named the day keeps the focus when it does: Escape still closes it', async () => {
    open({ business_date: '2026-12-11', opened_at: DAY2, closed_at: null, prev_closed_at: CLOSED, prev_opened_at: OPENED, prev_business_date: '2026-12-10' }, NOW);
    m!.click(flt());
    expect(pop().contains(document.activeElement)).toBe(true);
    await flush(6);
    expect(m!.button('This business day', pop())).toBeTruthy();
    expect(pop().contains(document.activeElement)).toBe(true);
  });

  it('This business day (pressed) · Previous business day · Last 7 days · This month; Previous → Day 1 whole, the filter marked set', async () => {
    const calls = open({ business_date: '2026-12-11', opened_at: DAY2, closed_at: null, prev_closed_at: CLOSED, prev_opened_at: OPENED, prev_business_date: '2026-12-10' }, NOW);
    await flush(6);
    m!.click(flt());
    expect([...pop().querySelectorAll('.chip')].map((c) => [c.textContent, c.getAttribute('aria-pressed')])).toEqual([
      ['This business day', 'true'],
      ['Previous business day', 'false'],
      ['Last 7 days', 'false'],
      ['This month', 'false'],
    ]);
    m!.click(m!.button('Previous business day', pop()));
    expect(m!.button('Previous business day', pop()).getAttribute('aria-pressed')).toBe('true');
    m!.click(m!.button('Show 2 days', pop())); // 23:30 → 00:15 touches two calendar days
    await flush(4);
    expect(calls.at(-1)!.q).toMatchObject({ from: OPENED, to: CLOSED + 1 });
    expect(flt().textContent).toBe('DateBusiness day · Thu 10 Dec');
    expect(flt().classList.contains('is-set')).toBe(true);
    // back to This business day: the default again
    m!.click(flt());
    m!.click(m!.button('This business day', pop()));
    m!.click(m!.button('Show 1 day', pop()));
    await flush(4);
    expect(calls.at(-1)!.q).toMatchObject({ from: DAY2, to: NOW + DAY });
    expect(flt().classList.contains('is-set')).toBe(false);
  });

  it('an older hub (no previous day named): This business day only, then the calendar presets', async () => {
    open({ business_date: '2026-12-11', opened_at: DAY2, closed_at: null }, NOW);
    await flush(6);
    m!.click(flt());
    expect([...pop().querySelectorAll('.chip')].map((c) => c.textContent)).toEqual(['This business day', 'Last 7 days', 'This month']);
  });

  it('Urdu: یہ کاروباری دن · پچھلا کاروباری دن', async () => {
    setLanguage('ur');
    open({ business_date: '2026-12-11', opened_at: DAY2, closed_at: null, prev_closed_at: CLOSED, prev_opened_at: OPENED, prev_business_date: '2026-12-10' }, NOW);
    await flush(6);
    m!.click(flt());
    expect([...pop().querySelectorAll('.chip')].map((c) => c.textContent).slice(0, 2)).toEqual(['یہ کاروباری دن', 'پچھلا کاروباری دن']);
  });
});
