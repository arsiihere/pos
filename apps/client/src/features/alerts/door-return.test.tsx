import type { DoorReturnNow } from '@pos/events';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOW, requestRow } from '../../../test/alert-rows';
import { flush, mount, type Mounted } from '../../../test/dom';
import { phoneRequestOf } from '../desk/data/devices-live';
import { PhoneApprovals } from '../desk/devices/PhoneApprovals';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import type { AnswerInput, AnswerSender } from './answer';
import { AnswerSheet } from './AnswerSheet';
import type { RequestView } from './RequestsToAnswer';

// 12r v0.10 §3.7a "The manager sees what he approves" (12r-plan 4.6; frame DoorReturnCard), on the sheet and on the phone's card.

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});
const NOW_: DoorReturnNow = {
  door_payment_id: 'P7',
  mode_id: 'jazz',
  reference: '0398 1120 54',
  seen_minor: 158_000,
  shown_minor: 158_000,
  shown_mode_id: 'jazz',
  photo_at: null,
  trip_rider_name: 'Owais',
  rider_said: null,
  last_trip: true,
  paid_by: [],
  customer_name: 'Omar',
  rider_name: 'Bilal',
  order_cash_minor: 174_000,
  ask_whose: true,
  to: null,
  cash_minor: 0,
  customer_minor: 158_000,
  rider_minor: 174_000,
};
const row = (door_return: DoorReturnNow | undefined): RequestView =>
  ({
    ...requestRow({
      alert_id: 'R1',
      kind: 'door_payment_return',
      lock: { kind_label_key: 'alert.door_payment_return.lock', table_code: null, point_code: null, requester_name: 'Sana' },
      card: { kind_label_key: 'alert.door_payment_return.card', table_code: null, point_code: null, requester_name: 'Sana', device_name: 'Counter 1', details: { identifier: 'D7 2026-12-28 · Owais' } },
      needs_pin: null,
    }),
    ...(door_return === undefined ? {} : { door_return }),
    state: 'open',
    close_reason: null,
    decision: null,
    by_name: null,
  }) as RequestView;

function harness(r: RequestView, phone: boolean, requests: RequestView[] = []) {
  const sent: AnswerInput[] = [];
  const sender: AnswerSender = { canSend: () => true, answer: async (input) => (sent.push(input), { ok: true, result: { alert_id: 'R1', decision: input.decision, answered_at: NOW } }) };
  const link = { isUp: () => true, subscribe: () => () => {} };
  const shell = {
    api: { requests: async () => ({ ok: true, data: { requests } }), doorPhoto: async () => null },
    config: { snapshot: () => ({ billing: { payment_modes: [{ mode_id: 'jazz', name: 'JazzCash' }] } }) },
  } as unknown as Shell;
  m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      {phone ? (
        <PhoneApprovals requests={[phoneRequestOf(r)]} sender={sender} link={link} meName="Imran" utcOffsetMs={0} inboxCount={0} onBack={vi.fn()} onInbox={vi.fn()} />
      ) : (
        <AnswerSheet row={r} canAnswer me={{ staffId: 'S-IMRAN', name: 'Imran' }} sender={sender} link={link} nowMs={NOW} utcOffsetMs={0} sheet={false} onClose={vi.fn()} onToast={vi.fn()} />
      )}
    </ShellContext.Provider>,
  );
  return { sent };
}
const q = (sel: string) => m!.container.querySelector<HTMLButtonElement>(sel);
const off = () => q('[data-door-approve]')!.disabled || q('[data-door-approve]')!.getAttribute('aria-disabled') === 'true';

describe.each([['the sheet', false], ['the phone', true]] as const)('[12r §3.7a] the return card on %s', (_name, phone) => {
  it('number, amount, order, what he tapped; whose cash it was is asked with both amounts, nothing chosen; then Approve carries the answer', async () => {
    const h = harness(row(NOW_), phone);
    await flush();
    for (const x of ['0398 1120 54', 'Rs 1,580', 'D7 · 28 Dec, Omar', 'Owais tapped', 'JazzCash', 'Find this number in the JazzCash account before you approve.', 'Whose was the Rs 1,740 cash?', 'Bilal gets Rs 1,740 back', 'Omar gets Rs 1,580 back']) expect(m!.text()).toContain(x);
    expect([...m!.container.querySelectorAll('[data-cash-whose]')].map((x) => x.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
    expect(off()).toBe(true);
    expect(q('[data-door-approve]')!.textContent).toBe('First say whose cash it was');
    act(() => q('[data-cash-whose="rider"]')!.click());
    expect(off()).toBe(false);
    act(() => q('[data-door-approve]')!.click());
    await flush();
    expect(h.sent).toEqual([{ alert_id: 'R1', decision: 'approve', method: 'session', decision_values: { cash_whose: 'rider' } }]);
  });

  it('no question: who gets how much, and no decision_values', async () => {
    const h = harness(row({ ...NOW_, ask_whose: false, to: 'rider', rider_name: 'Owais', cash_minor: 174_000 }), phone);
    await flush();
    expect(q('[data-door-gets]')!.textContent).toBe('Owais gets Rs 1,740 back');
    act(() => q('[data-door-approve]')!.click());
    await flush();
    expect(h.sent).toEqual([{ alert_id: 'R1', decision: 'approve', method: 'session' }]);
  });

  // QA R-37 (D136): he said cash and now gets cash back: that is what the manager must ask about
  it.each([
    ['he tapped Cash himself', { shown_mode_id: null, rider_said: 'cash', last_trip: true }, 'Cash', false],
    ['he said it was paid', { shown_mode_id: null, rider_said: 'already_paid', last_trip: true }, 'already paid', false],
    ['the last rider took cash, not he', { shown_mode_id: null, rider_said: 'cash', last_trip: false }, 'nothing: no payment on his phone', true],
    ['he tapped JazzCash, the last rider took cash', { shown_mode_id: 'jazz', rider_said: 'cash', last_trip: false }, 'JazzCash', true],
    ['nobody said anything', { shown_mode_id: null, rider_said: null, last_trip: true }, 'nothing: no payment on his phone', false],
  ] as Array<[string, Partial<DoorReturnNow>, string, boolean]>)('what he tapped, without a question: %s', async (_case, facts, says, last) => {
    harness(row({ ...NOW_, ask_whose: false, to: 'rider', rider_name: 'Owais', cash_minor: 174_000, ...facts }), phone);
    await flush();
    const kv = Object.fromEntries([...m!.container.querySelectorAll('.dl-ret__kv .dl-kv')].map((x) => [x.querySelector('span')!.textContent, x.querySelector('b')!.textContent]));
    expect(kv['Owais tapped']!.toLowerCase()).toContain(says.toLowerCase());
    expect(kv['The last rider said']).toBe(last ? 'cash' : undefined);
  });

  // QA R-51 (D143): tapped, checked and settled as JazzCash; then an Easypaisa payment nobody recorded
  it('the order is paid already: by what, its number and its amount; without one there is no such line', async () => {
    harness(row({ ...NOW_, mode_id: 'ep', shown_minor: null, ask_whose: false, to: 'customer', cash_minor: 315_000, paid_by: [{ mode_id: 'jazz', reference: 'QA14301', amount_minor: 315_000 }] }), phone);
    await flush();
    expect([...m!.container.querySelectorAll('[data-door-paid-by]')].map((x) => x.textContent)).toEqual(['Already paidJazzCash QA14301, Rs 3,150']);
    expect(m!.text()).toContain('Owais tappedJazzCash');
    m!.unmount();
    harness(row(NOW_), phone);
    await flush();
    expect(q('[data-door-paid-by]')).toBeNull();
  });

  // QA R-40 (D142): 3150 was typed behind the 3150 that was there
  it('more was seen than the order costs: it says how much more; the same or less says nothing', async () => {
    harness(row({ ...NOW_, seen_minor: 315_031_500, shown_minor: 315_000 }), phone);
    await flush();
    expect(q('[data-door-more]')!.textContent).toBe('Rs 3,147,165 more than the order');
    m!.unmount();
    // nobody's phone showed a price: the order's own
    harness(row({ ...NOW_, seen_minor: 315_031_500, shown_minor: null, price_minor: 315_000 }), phone);
    await flush();
    expect(q('[data-door-more]')!.textContent).toBe('Rs 3,147,165 more than the order');
    m!.unmount();
    harness(row({ ...NOW_, seen_minor: 157_000 }), phone);
    await flush();
    expect(q('[data-door-more]')).toBeNull();
  });

  it('a row without the facts reads them; until then nothing can be approved', async () => {
    harness(row(undefined), phone, [row(NOW_)]);
    expect(off()).toBe(true);
    await flush();
    expect(m!.text()).toContain('Whose was the Rs 1,740 cash?');
  });
});
