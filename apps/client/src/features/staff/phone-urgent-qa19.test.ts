import { describe, expect, it } from 'vitest';
import { phoneBannerRows, phoneCardInFlow } from './StaffApp';

// ⚠️ 01d v1.3.31 (QA19-20): a Rs 914 refund request arrived while Imran was on "To verify": only the badges changed. On a
// phone an urgent request shows its card on every screen, the Manager tools pages too; the request lists themselves
// (Requests, Approve, Inbox) show it in their list; non-urgent cards stay off the R5-13 screens.

const refund = { alert_id: 'R1', family: 'urgent' };
const ready = { alert_id: 'F1', family: 'action' };

describe('[01d v1.3.31 QA19-20] an urgent request on every phone screen', () => {
  it('Manager tools pages: the urgent request only', () => {
    for (const path of ['/to-verify', '/day-close', '/trail', '/days', '/reports', '/manager', '/shift', '/bills', '/audit']) {
      expect(phoneBannerRows([refund, ready], path, true)).toEqual([refund]);
    }
  });
  it('the request lists show it in the list: no card; other screens and non-phones as before', () => {
    for (const path of ['/requests', '/approve', '/inbox']) expect(phoneBannerRows([refund, ready], path, true)).toEqual([]);
    expect(phoneBannerRows([refund, ready], '/tables', true)).toEqual([refund, ready]);
    expect(phoneBannerRows([refund, ready], '/to-verify', false)).toEqual([refund, ready]);
  });
});

// ⚠️ 01d v1.3.32 (QA21-23): Zain asks for a free item while Imran is on Manager tools: only the badges changed. The
// free item (02b `comp`) is family `action` but a request with answers: it gets the card like the other requests.
describe('[01d v1.3.32 QA21-23] a free-item request gets the card on Manager tools', () => {
  const comp = { alert_id: 'C1', family: 'action', answers: ['approve', 'reject'] as const };
  it('shown on every Manager tools page; still not on the request lists', () => {
    for (const path of ['/to-verify', '/day-close', '/trail', '/manager', '/audit']) {
      expect(phoneBannerRows([comp, ready], path, true)).toEqual([comp]);
    }
    for (const path of ['/requests', '/approve', '/inbox']) expect(phoneBannerRows([comp, ready], path, true)).toEqual([]);
  });
});

// ⚠️ 01d v1.3.32 (QA21-32): Imran's phone in a wide window: the floating card covered the Requests row on Manager tools
// and Export CSV on the Activity log. On those pages a phone's card sits in the page flow, whatever the window's size.
describe('[01d v1.3.32 QA21-32] the card never covers a Manager tools page on a phone', () => {
  it('a phone device in a wide window: in the flow on Manager tools and the Activity log; floating on the tables', () => {
    for (const path of ['/manager', '/audit', '/to-verify', '/trail']) expect(phoneCardInFlow(false, 'phone', path), path).toBe(true);
    expect(phoneCardInFlow(false, 'phone', '/tables')).toBe(false);
  });
  it('a phone-size window: always in the flow; a tablet or counter in a wide window: floating', () => {
    expect(phoneCardInFlow(true, 'tablet', '/tables')).toBe(true);
    expect(phoneCardInFlow(false, 'tablet', '/manager')).toBe(false);
    expect(phoneCardInFlow(false, 'counter', '/audit')).toBe(false);
  });
});
