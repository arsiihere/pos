import { afterEach, describe, expect, it, vi } from 'vitest';
import { MIN, row } from '../../../test/alert-rows';
import { mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { Inbox, todayHeader } from './Inbox';

// ⚠️ 05 v1.0.83 QA21-F2b (QA21 follow-up 2b): the tablet inbox's "Today" header follows the business day — Day 1
// opened Thu 10 Dec 23:30 PKT; at 00:20 on 11 Dec its rows are still "Business day · Thu 10 Dec", never "Today".

const PKT = 5 * 3_600_000;
const AFTER_MIDNIGHT = Date.UTC(2026, 11, 10, 19, 20); // 11 Dec 00:20 PKT
const EVENING = Date.UTC(2026, 11, 10, 15, 0); // 10 Dec 20:00 PKT
let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  setLanguage('en');
});

describe('[05 v1.0.83 QA21-F2b] the inbox day header is the business day', () => {
  it('the business day is the calendar day: "Today"; not known: "Today"', () => {
    expect(todayHeader('2026-12-10', EVENING, PKT)).toBe('Today');
    expect(todayHeader(null, AFTER_MIDNIGHT, PKT)).toBe('Today');
  });

  it('after midnight (and between days): "Business day · Thu 10 Dec"', () => {
    m = mount();
    m.render(<Inbox rows={[row({ alert_id: 'A1', state: 'closed', raised_at: AFTER_MIDNIGHT - 40 * MIN })]} loading={false} offlineAt={null} nowMs={AFTER_MIDNIGHT} utcOffsetMs={PKT} businessDate="2026-12-10" onOpen={vi.fn()} />);
    expect(m.container.querySelector('[data-business-date]')!.textContent).toBe('Business day · Thu 10 Dec');
  });

  it('Urdu', () => {
    setLanguage('ur');
    expect(todayHeader('2026-12-10', AFTER_MIDNIGHT, PKT)).toContain('کاروباری دن');
  });
});
