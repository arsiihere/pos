import { describe, expect, it } from 'vitest';
import { phoneBannerRows } from './StaffApp';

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
