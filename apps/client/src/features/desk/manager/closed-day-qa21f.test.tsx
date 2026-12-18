import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { createManagerFixture, FIXTURE_REQUESTS, FIXTURE_TODAY, type ManagerFixture } from '../testing/manager-fake';
import { DayClose } from './DayClose';
import { ManagerHome } from './ManagerHome';
import { TodaySoFar } from './TodaySoFar';

// ⚠️ 05 v1.0.83 QA21-F2a (QA21 follow-up 2a): between a close and the next Start day, Today so far, the Manager tools
// figures and the day-close screen show the last closed business day — read-only, "Closed · 10 Dec · DR-0004" — never empty.

const PKT = 5 * 3_600_000;
const NOW = Date.UTC(2026, 11, 10, 19, 30); // 11 Dec 00:30 PKT, Day 10 Dec closed at 00:14
const EXITS = { closeShift: true, ownShift: true, bill: true, requests: true, reports: true };
const ALL = { today: true, trail: true, shifts: true, days: true, verify: true, audit: true, devices: false, test: false, close: true };
let m: Mounted;
let data: ManagerFixture;
beforeEach(() => {
  m = mount();
  data = createManagerFixture();
  data.today = vi.fn(async () => ({ ok: true as const, data: { ...FIXTURE_TODAY, business_date: '2026-12-10', open: { due_minor: 0, rows: [] }, closed: { business_date: '2026-12-10', z_no: 4 } } }));
  data.dayCheck = vi.fn(async () => ({ ok: false as const, error: { kind: 'api' as const, status: 409, code: 'BUSINESS_DAY_NOT_OPEN', details: {} } }));
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);

describe('[05 v1.0.83 QA21-F2a] the last closed business day between days', () => {
  it('Today so far: the closed day\'s figures under "Closed · 10 Dec · DR-0004", no Print X', async () => {
    m.render(<TodaySoFar data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    expect($('[data-day-closed]')!.textContent).toBe('Closed · 10 Dec · DR-0004 · nothing can change');
    expect(m.container.textContent).toContain('Rs 284,650');
    expect([...m.container.querySelectorAll('button')].some((b) => b.textContent?.includes('Print'))).toBe(false);
  });

  it('Manager tools: the figures stay, marked closed', async () => {
    m.render(<ManagerHome data={data} online now={() => NOW} utcOffsetMs={PKT} requests={FIXTURE_REQUESTS} can={ALL} dayOpen="closed" onNavigate={() => undefined} />);
    await flush(8);
    expect($('[data-day-closed]')!.textContent).toBe('Closed · 10 Dec · DR-0004 · nothing can change');
  });

  it('Day close: a read-only panel of the closed day with Closed days and Print again; no checklist, no CLOSE field', async () => {
    const nav = vi.fn();
    m.render(<DayClose data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={nav} toast={() => undefined} meName="Imran" exits={EXITS} />);
    await flush(8);
    expect($('[data-day-closed-view] [data-day-closed]')!.textContent).toBe('Closed · 10 Dec · DR-0004 · nothing can change');
    expect($('.dk-check')).toBeNull();
    expect($('#dk-close-word')).toBeNull();
    m.button('Closed days').click();
    expect(nav).toHaveBeenCalledWith('/days');
  });

  it('Urdu: the closed line reads in Urdu', async () => {
    setLanguage('ur');
    m.render(<TodaySoFar data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    expect($('[data-day-closed]')!.textContent).toContain('بند');
  });
});
