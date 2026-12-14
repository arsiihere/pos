import { describe, expect, it } from 'vitest';
import { reply } from '../../../../test/dom';
import type { BillingTransport } from '../../billing/api';
import { createStaffApi } from '../../staff/api';
import { liveDesk } from './live';

// ⚠️ 00 v1.19 (IQ26-1, QA17-2 on CI): the desk's open-bills read over the real staff api. A frame's read leaves
// before the pay-later token's check bill is printed; the desk mounts after the print and reads again. The mount's
// read must get the hub's answer after the print (asked_at set, here equal to opened_at under a frozen hub clock),
// never the earlier read's projected row ("Pay later · being made" for 15 s, no later frame to fix it).

const OPENED = 1_761_000_894_000;
const base = { seating_id: null, identifier: '#189', order_type: 'takeaway', state: 'open', total_default_minor: 30_000, paid_minor: 0, due_minor: 30_000, open_total_minor: 30_000, open_paid_minor: 0, opened_at: OPENED, open_minutes: 0, flagged: false, partly_paid: false, has_open_request: false, phone_last4: null, block_reasons: [] };
// before the print: the order's projected row (no bill yet, not asked)
const projected = { ...base, bill_id: null, order_id: 'O189', check_printed_at: null, asked_at: null };
// after the print: the key bill, asked at the frozen clock (= opened_at)
const asked = { ...base, bill_id: 'B189', order_id: 'O189', check_printed_at: null, asked_at: OPENED };
const body = (bills: unknown[]) => ({ data: { bills, as_of_seq: 1 } });

function hub() {
  const pending: { url: string; answer: (r: Response) => void }[] = [];
  const staff = createStaffApi({
    device: { token: 'DEV', id: 'D1', type: 'cashier_kiosk' },
    meta: { tenantId: 'T', branchId: 'B', branchName: 'G', hubNowMs: 0, utcOffsetMs: 0 },
    fetch: (url, init) => {
      if (url === '/auth/pin')
        return Promise.resolve(reply(200, { data: { session_token: 'TOK', session_id: 'S', staff_id: 'SANA', display_name: 'Sana', role_ids: [], idle_ttl_ms: 1 } }));
      return new Promise<Response>((resolve, reject) => {
        pending.push({ url, answer: resolve });
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    },
    onSignedOut: () => undefined,
  });
  return { staff, pending };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('[00 v1.19 IQ26-1] the desk never shows an open-bills answer that left before it asked', () => {
  it('a frame read before the print, the desk mount after it: the row reads asked (asked_at = opened_at)', async () => {
    const h = hub();
    await h.staff.signIn('SANA', '1234', false);
    const desk = liveDesk({ transport: h.staff as unknown as BillingTransport, now: () => OPENED });
    // SubmitOrder's frame: a read leaves before the check bill is printed
    const frameRead = desk.openBills();
    await settle();
    // PrintCheckBill commits; the cashier lands on the desk and it reads
    const mountRead = desk.openBills();
    await settle();
    h.pending[0]!.answer(reply(200, body([projected])));
    const early = await frameRead;
    expect(early.ok && early.data.bills[0]!.asked_at).toBeNull();
    await settle();
    expect(h.pending).toHaveLength(2);
    h.pending[1]!.answer(reply(200, body([asked])));
    const shown = await mountRead;
    expect(shown.ok && shown.data.bills[0]).toMatchObject({ bill_id: 'B189', asked_at: OPENED, opened_at: OPENED });
  });
});
