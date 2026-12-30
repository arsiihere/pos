import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { PhoneToVerify } from '../devices/PhoneToVerify';
import type { ToVerifyRow } from '../data/types';
import { createManagerFixture, type ManagerFixture } from '../testing/manager-fake';
import { ToVerify } from './ToVerify';

// 12r v0.10 §3.7 DP-12, DP-12b (12r-plan 4.6; frame DoorVerify): a payment made at the door on To verify, desk and phone.

const NOW = Date.UTC(2026, 11, 30, 12, 0);
let m: Mounted;
let data: ManagerFixture;
let row: ToVerifyRow;
let sent: unknown[];
let replies: Array<{ code: string; details: Record<string, unknown> }>;
beforeEach(() => {
  m = mount();
  data = createManagerFixture();
  sent = [];
  replies = [];
  row = {
    payment_id: 'PAY1',
    bill_id: 'B1',
    identifier: 'D13',
    mode_id: 'ep',
    mode_name: 'Easypaisa',
    wallet: null,
    amount_minor: 210_000,
    reference: '7781',
    taken_by_name: 'Sana',
    recorded_at: NOW - 60_000,
    state: 'unverified',
    by_name: null,
    at: null,
    shift_closed: false,
    door: { door_payment_id: 'DP1', order_id: 'O13', rider_staff_id: 'S_O', rider_name: 'Owais', seen_minor: 210_000, has_photo: false, charge: null, rider_owes_minor: 231_000, given_back_minor: 0, customer_name: 'Omar' },
  };
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const other = { door_payment_id: 'DP2', order_id: 'O13', trip_id: 'T0', token_label: 'D13', business_date: '2026-12-30', recorded_at: NOW, rider: { staff_id: 'S_B', name: 'Bilal' }, mode_id: 'ep', shown_minor: 215_000, seen_minor: null, state: 'unmatched', reason: 'paid', owed_to: null, owed_minor: 0, source: 'rider', order_state: 'settled', reference: '9900', customer_name: null, has_photo: false, returned: null } as const;
const verifyPayment = async (p: { outcome: string; charge?: string }) => {
  sent.push(p);
  const e = replies.shift();
  if (e !== undefined) return { ok: false as const, error: { kind: 'api' as const, status: 409, ...e } };
  row = { ...row, state: p.outcome as 'verified', door: { ...row.door!, charge: (p.charge as 'rider') ?? null } };
  return { ok: true as const, data: { payment_id: 'PAY1', outcome: 'verified' as const, changed: true } };
};
const doorPayments = async () => ({ ok: true as const, data: { data: { payments: [other, { ...other, door_payment_id: 'DP3', order_id: 'O99' }] }, next_cursor: null } });
const show = async (phone: boolean) => {
  if (phone) m.render(<PhoneToVerify api={{ toVerify: async () => ({ ok: true, data: { data: { payments: [row] }, next_cursor: null } }), verifyPayment: verifyPayment as never, doorPayments: doorPayments as never }} online utcOffsetMs={0} onInbox={() => undefined} toast={() => undefined} />);
  else {
    data.toVerify = (async () => ({ ok: true as const, data: [row] })) as ManagerFixture['toVerify'];
    data.verifyPayment = verifyPayment as never;
    m.render(<ToVerify data={Object.assign(data, { doorPayments }) as never} online now={() => NOW} utcOffsetMs={0} onNavigate={() => undefined} toast={() => undefined} />);
  }
  await flush(8);
};
const q = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const click = async (sel: string) => {
  m.click(q(sel));
  await flush(8);
};
const type = (sel: string, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(q(sel)!, value);
    q(sel)!.dispatchEvent(new Event('input', { bubbles: true }));
  });
const openIt = async () => {
  m.click(m.button('Not received'));
  await flush();
};
const canSave = () => q('[data-door-save]')!.getAttribute('aria-disabled') !== 'true';

describe.each([['desk', false], ['phone', true]] as const)('[12r DP-12] To verify, a door payment (%s)', (_n, phone) => {
  it('Not received: who carries it, each with its amount, nothing chosen; the rider owes the cash price', async () => {
    await show(phone);
    expect(m.text()).toContain('Rider: Owais');
    await openIt();
    expect(q('[data-door-verify]')!.textContent).toContain('D13: Easypaisa Rs 2,100');
    expect(q('[data-door-charge="rider"]')!.textContent).toContain('Rs 2,310');
    expect(q('[data-door-charge="cashier"]')!.textContent).toContain('Sana');
    expect(q('[data-door-charge="restaurant"]')!.textContent).toContain('Rs 2,100');
    expect(canSave()).toBe(false);
    await click('[data-door-charge="rider"]');
    await click('[data-door-save]');
    expect(sent).toEqual([{ payment_id: 'PAY1', outcome: 'not_received', reason_code: 'not_in_account', charge: 'rider' }]);
    expect(q('[data-door-verify]')).toBeNull();
  });

  it('[QA R-36] "too much" already went back in cash: the window says so, and what the rider owes is said in its two parts', async () => {
    await show(phone);
    await openIt();
    expect(q('[data-door-given-back]')).toBeNull();
    m.unmount();
    m = mount();
    row = { ...row, door: { ...row.door!, rider_owes_minor: 331_500, given_back_minor: 157_500 } };
    await show(phone);
    await openIt();
    expect(q('[data-door-given-back]')!.textContent).toBe('Rs 1,575 was already given back to Omar');
    expect(q('[data-door-charge="rider"]')!.textContent).toBe('Owaiscash price Rs 1,740 + Rs 1,575 given backRs 3,315');
    // 12-Q70: the cashier and the restaurant carry all that is gone, in its two parts
    expect(q('[data-door-charge="cashier"]')!.textContent).toContain('Rs 2,100 not received + Rs 1,575 given backRs 3,675');
    expect(q('[data-door-charge="restaurant"]')!.textContent).toBe('The restaurantBooked as a loss. Rs 2,100 not received + Rs 1,575 given backRs 3,675');
  });

  it("another number: this order's other payment fills it in; money of another trip asks about cash first", async () => {
    replies = [{ code: 'PAYMENT_NOT_VERIFIABLE', details: { reason: 'rider_said_cash' } }];
    await show(phone);
    await openIt();
    await click('[data-door-say="other"]');
    expect([...m.container.querySelectorAll('[data-door-other]')].map((x) => x.getAttribute('data-door-other'))).toEqual(['DP2']);
    await click('[data-door-other="DP2"]');
    await click('[data-door-save]');
    expect(q('[data-door-cash]')!.textContent).toContain('Did Owais take cash for D13?');
    expect(canSave()).toBe(false);
    await click('[data-door-cash-no]');
    const found = { reference: '9900', seen_minor: 215_000, door_payment_id: 'DP2' };
    expect(sent).toEqual([
      { payment_id: 'PAY1', outcome: 'verified', found },
      { payment_id: 'PAY1', outcome: 'verified', found: { ...found, rider_took_cash: false } },
    ]);
  });

  it('[QA R-79] the picture comes while the window stands open: read again every 15 s, "See picture" is there, the choice stays', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    row = { ...row, door: { ...row.door!, photo_due: true } };
    await show(phone);
    await openIt();
    await click('[data-door-charge="rider"]');
    expect(q('[data-door-picture-due]')).not.toBeNull();
    row = { ...row, door: { ...row.door!, has_photo: true, photo_due: false } };
    await act(async () => void vi.advanceTimersByTime(15_000));
    await flush(8);
    expect(q('[data-door-picture-due]')).toBeNull();
    expect(q('[data-door-act="picture"]')).not.toBeNull();
    expect(canSave()).toBe(true);
    vi.useRealTimers();
  });

  it('[QA R-76] more than the order costs is said; more than double is asked once, and nothing is sent before the answer', async () => {
    await show(phone);
    await openIt();
    await click('[data-door-say="other"]');
    type('[data-door-ref]', 'QA2341');
    type('[data-door-seen]', '2100');
    expect(q('[data-door-more]')).toBeNull();
    type('[data-door-seen]', '21000');
    expect(q('[data-door-more]')!.textContent).toContain('Rs 18,900');
    await click('[data-door-save]');
    expect(q('[data-door-much]')!.textContent).toContain('Rs 21,000 for an order of Rs 2,100. Is that right?');
    expect([sent, canSave()]).toEqual([[], false]);
    await click('[data-door-much-fix]');
    expect(q('[data-door-much]')).toBeNull();
    await click('[data-door-save]');
    await click('[data-door-much-yes]');
    expect(sent).toEqual([{ payment_id: 'PAY1', outcome: 'verified', found: { reference: 'QA2341', seen_minor: 2_100_000 } }]);
  });

  it('a refusal stays in the dialog, in words', async () => {
    replies = [{ code: 'PAYMENT_NOT_VERIFIABLE', details: { reason: 'number_used', identifier: 'D3 2026-12-21' } }, { code: 'PAYMENT_NOT_VERIFIABLE', details: { reason: 'door_payment_low' } }];
    await show(phone);
    await openIt();
    await click('[data-door-say="other"]');
    type('[data-door-ref]', '55');
    type('[data-door-seen]', '2000');
    await click('[data-door-save]');
    expect(q('[data-door-verify] [role="alert"]')!.textContent).toBe('This number already counts for D3 · 21 Dec.');
    await click('[data-door-save]');
    expect(q('[data-door-verify] [role="alert"]')!.textContent).toContain('less than was booked');
  });
});

describe('[12r DP-12b] an answer is corrected', () => {
  it('the row says who carries it; Correct offers the other choices, the same answer again cannot be saved', async () => {
    row = { ...row, state: 'not_received', door: { ...row.door!, charge: 'rider' } };
    await show(false);
    expect(q('.dk-ver-state')!.textContent).toContain('Owais');
    await click('[data-door-correct]');
    expect(q('[data-door-charge="rider"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(canSave()).toBe(false);
    await click('[data-door-charge="restaurant"]');
    await click('[data-door-save]');
    await click('[data-door-correct]');
    await click('[data-door-say="verified"]');
    await click('[data-door-save]');
    expect(sent).toEqual([
      { payment_id: 'PAY1', outcome: 'not_received', reason_code: 'not_in_account', charge: 'restaurant' },
      { payment_id: 'PAY1', outcome: 'verified' },
    ]);
  });
});
