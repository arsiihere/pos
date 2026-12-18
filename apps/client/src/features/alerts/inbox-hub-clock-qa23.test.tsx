import { afterEach, describe, expect, it, vi } from 'vitest';
import { MIN, row } from '../../../test/alert-rows';
import { mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { Inbox, todayHeader } from './Inbox';
import { timeText } from './labels';
import { createAlertStore } from './store';
import { fakeTimers, recordingSink } from './test-fakes';

// ⚠️ 05 v1.0.86 QA23-4 (ruling QA9-5 "one clock"): the inbox shows hub time and the current business day. Imran's
// phone runs 22 min behind the hub: a cash drop approved at 00:05 hub time read "11:43 PM" — the live close was stamped
// with the device clock. The stamp the store keeps and the time the row shows are one value, the hub clock's.

const PKT = 5 * 3_600_000;
const HUB = Date.UTC(2026, 11, 11, 19, 5); // 12 Dec 00:05 PKT on the hub
const DEVICE = HUB - 22 * MIN; // the phone's own clock
let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  vi.useRealTimers();
  setLanguage('en');
});

function store() {
  const timers = fakeTimers();
  return createAlertStore({ sink: recordingSink(timers), timers, alwaysOn: false, now: () => HUB });
}

describe('[05 v1.0.86 QA23-4] the inbox on hub time', () => {
  it('a live close is stamped on the hub clock, and the row shows that same stamp (never the device clock)', () => {
    vi.useFakeTimers({ now: DEVICE, toFake: ['Date'] });
    const s = store();
    s.onInbox([row({ alert_id: 'D1', kind: 'cash_drop', raised_at: HUB - 3 * MIN })]);
    s.onClosed({ type: 'alert_closed', alert_id: 'D1', reason: 'answered', decision: 'approve', by_name: 'Imran' } as never);
    const stored = s.snapshot().rows.find((r) => r.alert_id === 'D1')!;
    expect(stored.closed_at).toBe(HUB);
    m = mount();
    m.render(<Inbox rows={s.snapshot().rows} loading={false} offlineAt={null} nowMs={HUB} utcOffsetMs={PKT} businessDate="2026-12-11" onOpen={vi.fn()} />);
    const text = m.container.querySelector('[data-alert="D1"]')?.textContent ?? m.container.textContent ?? '';
    expect(text).toContain(timeText(stored.closed_at!, PKT));
    expect(text).not.toContain(timeText(DEVICE, PKT));
  });

  it('a business day re-read: rows of an earlier day the hub no longer lists leave; an open one and the new day\'s stay', () => {
    const s = store();
    const day2 = HUB - 30 * MIN;
    s.onInbox([
      row({ alert_id: 'OLD', state: 'closed', raised_at: day2 - 120 * MIN }),
      row({ alert_id: 'OLD_OPEN', state: 'open', raised_at: day2 - 90 * MIN }),
      row({ alert_id: 'NEW', state: 'closed', raised_at: day2 + 5 * MIN }),
    ]);
    s.keepDay(day2, ['NEW']);
    expect(s.snapshot().rows.map((r) => r.alert_id).sort()).toEqual(['NEW', 'OLD_OPEN']);
    // a row the hub still lists stays, whatever its time
    s.onInbox([row({ alert_id: 'LISTED', state: 'closed', raised_at: day2 - 200 * MIN })]);
    s.keepDay(day2, ['NEW', 'LISTED']);
    expect(s.snapshot().rows.map((r) => r.alert_id)).toContain('LISTED');
  });

  it('a closed business day is labelled, even on its own date; an open one on its date stays "Today"', () => {
    expect(todayHeader('2026-12-12', HUB, PKT)).toBe('Today');
    expect(todayHeader('2026-12-12', HUB, PKT, true)).toBe('Business day · Sat 12 Dec · closed');
    expect(todayHeader('2026-12-11', HUB, PKT, true)).toBe('Business day · Fri 11 Dec · closed');
    setLanguage('ur');
    expect(todayHeader('2026-12-12', HUB, PKT, true)).toContain('بند');
  });
});
