import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { entry } from '../../audit/test-fixtures';
import { trailRow } from '../data/manager-live';
import type { ClosedDayRow, TrailDay } from '../data/manager-types';
import type { ToVerifyRow } from '../data/types';
import { createManagerFixture, FIXTURE_TODAY, type ManagerFixture } from '../testing/manager-fake';
import { businessRange, prevBusinessRange, rangeText } from '../../audit/days';
import { ClosedDays } from './ClosedDays';
import { DayClose } from './DayClose';
import { MoneyTrail, trailSub } from './MoneyTrail';
import { ToVerify } from './ToVerify';

// ⚠️ 05 v1.0.84 QA22 (lane manager-qa22): the Manager tools after QA22.

let m: Mounted;
let data: ManagerFixture;
beforeEach(() => {
  m = mount();
  data = createManagerFixture();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

// ⚠️ 05 v1.0.84 QA22-13: the Returns and Free item rows of the Money trail named only the table; a Void row names its
// item and units ("T4 · 1 × Malai Boti"), and now so do they.
describe('[05 v1.0.84 QA22-13] Money trail Returns and Free item rows name the item and quantity', () => {
  it('Free item on T1: "T1 · 1 × Halwa Puri"; its undo (Comp removed) the same', () => {
    const free = (action: string) => trailRow(entry({ action, table_code: 'T1', table_name: 'T1', reason: 'guest', amount_minor: 45_000, item_name: 'Halwa Puri', detail_json: JSON.stringify({ order_item_id: 'L1', units: 1 }) }))!;
    expect([free('line_comped').kind, free('line_comped').bill]).toEqual(['free', 'T1 · 1 × Halwa Puri']);
    expect(free('comp_removed').bill).toBe('T1 · 1 × Halwa Puri');
  });

  it('Returns on T7: "T7 · 1 × Paye"; two items "T7 · 1 × Karahi, 2 × Roti"', () => {
    const ret = (items: Array<{ name: string | null; units: number }> | undefined) =>
      trailRow(entry({ action: 'bill_items_returned', subject_type: 'bill', subject_id: 'B7', table_code: 'T7', table_name: 'T7', bill_identifier: 'T7', reason: 'cold', amount_minor: 168_200, return_items: items, detail_json: JSON.stringify({ return_id: 'R1', lines: [] }) }))!;
    expect([ret([{ name: 'Paye', units: 1 }]).kind, ret([{ name: 'Paye', units: 1 }]).bill]).toEqual(['return', 'T7 · 1 × Paye']);
    expect(ret([{ name: 'Karahi', units: 1 }, { name: 'Roti', units: 2 }]).bill).toBe('T7 · 1 × Karahi, 2 × Roti');
    expect(ret(undefined).bill, 'an older hub (no return_items) keeps the table').toBe('T7');
  });
});

// ⚠️ 05 v1.0.84 QA22-14: after the close the Money trail still said "Every money change today" over a closed day's rows.
describe('[05 v1.0.84 QA22-14] the Money trail subtitle names the day it shows', () => {
  it('open day → "· today"; closed → "· 11 Dec, closed"; two days on one date → "· 12 Dec · DR-0003, closed"; Urdu', () => {
    expect(trailSub({ business_date: '2026-12-11', closed: false })).toMatch(/^Every money change · today: /);
    expect(trailSub(null), 'an older shell / no day: today').toMatch(/^Every money change · today: /);
    expect(trailSub({ business_date: '2026-12-11', closed: true })).toMatch(/^Every money change · 11 Dec, closed: /);
    expect(trailSub({ business_date: '2026-12-12', closed: true, z_no: 3 })).toMatch(/^Every money change · 12 Dec · DR-0003, closed: /);
    setLanguage('ur');
    expect(trailSub({ business_date: '2026-12-11', closed: false })).toContain('· آج:');
    expect(trailSub({ business_date: '2026-12-11', closed: true })).toContain('، بند:');
  });

  it('the screen reads its day: a closed 11 Dec shows "11 Dec, closed" (never "today")', async () => {
    data.moneyTrail = async () => ({ ok: true as const, data: [] });
    data.moneyFlags = async () => ({ ok: true as const, data: [] });
    data.trailDay = async () => ({ ok: true as const, data: { business_date: '2026-12-11', closed: true } satisfies TrailDay });
    m.render(<MoneyTrail data={data} online now={() => 0} utcOffsetMs={5 * 3_600_000} onNavigate={vi.fn()} toast={vi.fn()} />);
    await flush(8);
    const sub = m.container.querySelector('.dk-h p')!.textContent ?? '';
    expect(sub).toMatch(/^Every money change · 11 Dec, closed: /);
    expect(sub).not.toContain('today');
  });
});

const PKT = 5 * 3_600_000;
const EXITS = { closeShift: true, ownShift: true, bill: true, requests: true, reports: true };

// ⚠️ 05 v1.0.84 QA22-8: Day 2 and Day 3 both on 12 Dec read "12 Dec" alone on Close the day, the Activity log date
// button and Closed days; each label now adds the DR number when another business day shares the date.
describe('[05 v1.0.84 QA22-8] two business days on one date: every label adds the DR number', () => {
  it('Activity log date button: "Business day · Sat 12 Dec · DR-0003"; Previous business day "· DR-0002"; a date of its own stays plain', () => {
    const day = { business_date: '2026-12-12', opened_at: Date.UTC(2026, 11, 12, 6), closed_at: null, prev_business_date: '2026-12-12', prev_z_no: 2, z_no: null, prev_opened_at: Date.UTC(2026, 11, 12, 3), prev_closed_at: Date.UTC(2026, 11, 12, 5), prev_day_closed_at: Date.UTC(2026, 11, 12, 5) + 3 };
    expect(rangeText(businessRange(day, Date.UTC(2026, 11, 12, 8)), 0, PKT)).toContain('Sat 12 Dec · DR-0003');
    expect(rangeText(prevBusinessRange(day)!, 0, PKT)).toContain('Sat 12 Dec · DR-0002');
    expect(rangeText(businessRange({ ...day, prev_business_date: '2026-12-11' }, Date.UTC(2026, 11, 12, 8)), 0, PKT)).not.toContain('DR-');
  });

  it('Close the day: the open Day 3 on 12 Dec is titled "12 Dec · DR-0003"; between days the last closed "12 Dec · DR-0003"', async () => {
    data.today = async () => ({ ok: true as const, data: { ...FIXTURE_TODAY, business_date: '2026-12-12', prev_day: { business_date: '2026-12-12', z_no: 2 } } });
    m.render(<DayClose data={data} online now={() => Date.UTC(2026, 11, 12, 8)} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} meName="Imran" exits={EXITS} />);
    await flush(8);
    expect(m.container.querySelector('h1')!.textContent).toContain('12 Dec · DR-0003');
    m.unmount();
    m = mount();
    data.today = async () => ({ ok: true as const, data: { ...FIXTURE_TODAY, business_date: '2026-12-12', closed: { business_date: '2026-12-12', z_no: 3, shared: true } } });
    data.dayCheck = async () => ({ ok: false as const, error: { kind: 'api' as const, status: 409, code: 'BUSINESS_DAY_NOT_OPEN', details: {} } });
    m.render(<DayClose data={data} online now={() => Date.UTC(2026, 11, 12, 8)} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} meName="Imran" exits={EXITS} />);
    await flush(8);
    expect(m.container.querySelector('[data-day-closed-view] b')!.textContent).toContain('12 Dec · DR-0003');
  });

  it('Closed days: the two 12 Dec rows read "12 Dec · DR-0003" and "12 Dec · DR-0002"; 11 Dec stays "11 Dec"', async () => {
    const row = (business_date: string, z_no: number, latest: boolean): ClosedDayRow => ({ business_date, z_no, net_minor: 100_000, cash_minor: 100_000, card_minor: 0, diff_minor: 0, closed_by: 'Imran', print: 'printed', latest });
    data.closedDays = async () => ({ ok: true as const, data: { rows: [row('2026-12-12', 3, true), row('2026-12-12', 2, false), row('2026-12-11', 1, true)], next_cursor: null } });
    m.render(<ClosedDays data={data} online now={() => 0} utcOffsetMs={PKT} onNavigate={vi.fn()} toast={vi.fn()} />);
    await flush(8);
    const days = [...m.container.querySelectorAll('tbody tr td:first-child b')].map((b) => b.textContent);
    expect(days).toEqual(['12 Dec · DR-0003', '12 Dec · DR-0002', '11 Dec']);
  });
});

// ⚠️ 05 v1.0.84 QA22-9: Previous business day ended at the Z's issue, a moment before its own Day report issued and
// Day closed rows were recorded — it now ends at the day's close (BusinessDayClosed).
describe('[05 v1.0.84 QA22-9] Previous business day ends at its close, so its own close rows are in it', () => {
  it('the window runs to prev_day_closed_at (+1, inclusive); an older hub (no prev_day_closed_at) keeps the Z time', () => {
    const d = { business_date: '2026-12-11', prev_business_date: '2026-12-10', prev_opened_at: 1_000, prev_closed_at: 5_000, prev_day_closed_at: 5_004 };
    expect(prevBusinessRange(d)).toMatchObject({ from: 1_000, to: 5_005 });
    expect(prevBusinessRange({ ...d, prev_day_closed_at: undefined })).toMatchObject({ to: 5_001 });
  });
});

// ⚠️ 05 v1.0.84 QA22-10: an earlier day's token read "Token 2 2026-12-11 · from 11 Dec" on To verify (a raw ISO date).
describe('[05 v1.0.84 QA22-10] To verify: no raw ISO date', () => {
  it('"Token 2 · from 11 Dec" (the date said once); without "from" the token reads "Token 2 · 11 Dec"', async () => {
    const row = (o: { from_business_date?: string }): ToVerifyRow => ({ payment_id: 'P-RA', bill_id: 'B-2', identifier: '#2 2026-12-11', mode_id: 'raast', mode_name: 'Raast', wallet: 'bank_raast', amount_minor: 159_900, reference: 'RA220101', taken_by_name: 'Ali', recorded_at: 0, state: 'unverified' as const, by_name: null, at: null, shift_closed: true, ...o });
    data.toVerify = vi.fn(async () => ({ ok: true as const, data: [row({ from_business_date: '2026-12-11' }), { ...row({}), payment_id: 'P-2' }] }));
    m.render(<ToVerify data={data} online now={() => 0} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    const cells = [...m.container.querySelectorAll('.dk-tbl tbody tr')].map((r) => r.querySelectorAll('td')[1]!.textContent);
    expect(cells).toEqual(['Token 2 · from 11 Dec', 'Token 2 · 11 Dec']);
    expect(m.container.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});
