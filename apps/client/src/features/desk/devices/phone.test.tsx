import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useSyncExternalStore } from 'react';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import type { RequestView } from '../../alerts/RequestsToAnswer';
import { phoneRequestOf, phoneRequests } from '../data/devices-live';
import { createPhoneFake, createVerifyFake, FAKE_PHONE_REQUESTS, type PhoneFake } from '../testing/devices-fake';
import { PhoneApprovals } from './PhoneApprovals';
import { cardOrder, PhoneToVerify } from './PhoneToVerify';

// 05 v1.0.43 DU-25, DU-27, DU-29 (lane U4; CHANGES D-16, DG-14; frames PhoneApprove, PhoneApprovePin, PhoneVariance,
// PhoneToVerify, PhoneApproveUrdu): the approver's own phone on the test-only fake (frames' data, 2:04 PM PKT,
// testing/devices-fake.ts); the answers go through the real 01d AnswerRequest sender (PIN in the pad, cleared after every
// reply); the 01d request row → phone card mapping is the live adapter's (data/devices-live.ts).

const PKT = 5 * 3_600_000;

let m: Mounted;
beforeEach(() => {
  m = mount();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const txt = (sel: string) => $$(sel).map((e) => e.textContent);

function Phone({ fx, onBack, onInbox }: { fx: PhoneFake; onBack: () => void; onInbox: () => void }) {
  const rows = useSyncExternalStore(fx.subscribe, fx.requests);
  return <PhoneApprovals requests={rows} sender={fx.sender} link={fx.link} meName="Imran" utcOffsetMs={PKT} inboxCount={fx.inboxCount()} onBack={onBack} onInbox={onInbox} />;
}
async function phone(over: { requests?: typeof FAKE_PHONE_REQUESTS } = {}) {
  const fx = createPhoneFake(over);
  const onBack = vi.fn();
  const onInbox = vi.fn();
  m.render(<Phone fx={fx} onBack={onBack} onInbox={onInbox} />);
  await flush(4);
  return { fx, onBack, onInbox };
}
const keys = async (...ks: string[]) => {
  for (const k of ks) {
    m.click($$('.tk-keypad button').find((b) => b.textContent === k));
    await flush(1);
  }
};
const approvePin = async () => {
  m.click(m.button('Approve'));
  await flush(2);
  await keys('1', '2', '3', '4');
  m.click($('.dk-u4-pinok'));
  await flush(8);
};

describe('[05 v1.0.43 DU-25] PhoneApprove: the request card on the approver’s phone', () => {
  it('top bar: Back, "Requests · 2 waiting", the tray with the inbox count', async () => {
    const { onBack, onInbox } = await phone();
    expect($('.dk-root--phone')).not.toBeNull();
    expect($('.ph-top2 b')!.textContent).toBe('Requests');
    expect($('.ph-top2 small')!.textContent).toBe('2 waiting');
    expect($('.ph-top2 .tk-count')!.textContent).toBe('3');
    m.click($('.ph-top2 .dk-u4-back'));
    m.click(m.button('Inbox'));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onInbox).toHaveBeenCalledTimes(1);
  });

  it('the full card: Discount · time, "Discount on Table 7", − Rs 571, bill before → after, reason · %, who asked from which device, their discounts today', async () => {
    await phone();
    const card = $$('.ph-b > .ph-card')[0]!;
    expect(card.querySelector('.tk-chip')!.textContent).toBe('Discount');
    expect(card.querySelector('.row .muted')!.textContent).toBe('2:07 PM');
    expect(card.querySelector('h2')!.textContent).toBe('Discount on Table 7');
    expect(card.querySelector('.ph-amt')!.textContent).toBe('− Rs 571');
    expect(card.querySelector('.ph-amt')!.getAttribute('dir')).toBe('ltr');
    expect([...card.querySelectorAll('.dk-kv')].map((e) => e.textContent)).toEqual([
      'Bill Rs 6,624 → Rs 5,961',
      'ReasonRegular customer · 10% of the subtotal', // ⚠️ 05 v1.0.61 QA8-24: the percent names its base
      'Sana asks · Counter 1 kiosk · 2:07 PM',
      'Sana’s discounts today: Rs 24',
    ]);
    expect(txt('.ph-b > .ph-card:first-child .ph-acts button')).toEqual(['Say no', 'Approve']);
    expect(card.querySelector('.ph-acts .tk-btn--ok')).not.toBeNull();
  });

  // ⚠️ 05 v1.0.61 QA8-24 (lead 2026-12-04; QA8 NIT: 4.7% of Rs 10,600, the card named Rs 12,911): the base, once read
  it('[05 v1.0.61 QA8-24] with the base from the note: "4.7% of the Rs 10,600 subtotal"', async () => {
    const [first, ...rest] = FAKE_PHONE_REQUESTS;
    await phone({ requests: [{ ...first!, percent_bp: 470, percent_base_minor: 1_060_000 }, ...rest] });
    const card = $$('.ph-b > .ph-card')[0]!;
    expect([...card.querySelectorAll('.dk-kv')].map((e) => e.textContent)).toContain('ReasonRegular customer · 4.7% of the Rs 10,600 subtotal');
  });

  it('the next request as a one-line card: Cash difference · Rs 550, "Ali closed her shift Rs 550 short"', async () => {
    await phone();
    const mini = $('.dk-u4-mini')!;
    expect(mini.querySelector('.tk-chip--danger')!.textContent).toBe('Cash difference');
    expect(mini.querySelector('b')!.textContent).toBe('Cash difference · Rs 550');
    expect(mini.querySelector('small')!.textContent).toBe('Ali closed the shift Rs 550 short'); // ⚠️ 05 v1.0.59 QA7-19 (R7-19)
  });

  it('no request: the empty card, "0 waiting"', async () => {
    await phone({ requests: [] });
    expect($('.ph-top2 small')!.textContent).toBe('0 waiting');
    expect($('.dk-u4-empty')!.textContent).toContain('No requests waiting.');
  });
});

describe('[05 v1.0.43 DU-25] PhoneApprovePin: approve with the approver’s own PIN (01d AnswerRequest, PIN in the pad)', () => {
  // ⚠️ Changed by 05a v1.0.14 (HA-11, QA28 #10): no dots before a digit is typed (was 4 empty ones), one per digit typed
  it('Approve opens the PIN: "Your PIN to approve", no dots yet, the 3 × 4 keypad (empty key, 0, ⌫); nothing sent yet', async () => {
    const { fx } = await phone();
    m.click(m.button('Approve'));
    await flush(2);
    expect($('.ph-card b.dk-u4-center')!.textContent).toBe('Your PIN to approve');
    expect($$('.ph-pin span').length).toBe(0);
    expect(txt('.tk-keypad button')).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']);
    expect($('.ph-acts')).toBeNull();
    expect($('.dk-u4-mini')).toBeNull();
    await keys('1', '2');
    expect($$('.ph-pin span.on').length).toBe(2);
    expect($$('.ph-pin span').length).toBe(2);
    expect(($('.dk-u4-pinok') as HTMLButtonElement).disabled).toBe(true);
    expect(fx.answers()).toEqual([]);
  });

  it('4 digits: the empty key answers; the hub says yes → the next request is the full card (PhoneVariance)', async () => {
    const { fx } = await phone();
    await approvePin();
    expect(fx.answers()).toEqual([{ alert_id: 'alert-discount-t7', decision: 'approve', pin: true }]);
    expect($('.ph-top2 small')!.textContent).toBe('1 waiting');
    expect($('.ph-b > .ph-card h2')!.textContent).toBe('Cash difference · Ali');
  });

  it('a wrong PIN: the hub’s line, the dots cleared, still on the PIN', async () => {
    const { fx } = await phone();
    m.click(m.button('Approve'));
    await flush(2);
    await keys('9', '9', '9', '9');
    m.click($('.dk-u4-pinok'));
    await flush(8);
    expect(fx.answers()).toEqual([]);
    expect($('.dk-u4-err')).not.toBeNull();
    expect($$('.ph-pin span.on').length).toBe(0);
    expect($('.tk-keypad')).not.toBeNull();
  });

  it('locked out: the keys are off', async () => {
    await phone();
    m.click(m.button('Approve'));
    await flush(2);
    await keys('0', '0', '0', '0');
    m.click($('.dk-u4-pinok'));
    await flush(8);
    expect($$('.tk-keypad button').filter((b) => b.textContent !== '').every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
  });

  it('Say no asks the PIN too (a money kind), with the reject line', async () => {
    const { fx } = await phone();
    m.click(m.button('Say no'));
    await flush(2);
    expect($('.ph-card b.dk-u4-center')!.textContent).toBe('Imran, enter your PIN to reject');
    await keys('1', '2', '3', '4');
    m.click($('.dk-u4-pinok'));
    await flush(8);
    expect(fx.answers()).toEqual([{ alert_id: 'alert-discount-t7', decision: 'reject', pin: true }]);
  });

  it('keyboard digits and Enter work on the pad', async () => {
    const { fx } = await phone();
    m.click(m.button('Approve'));
    await flush(2);
    for (const k of ['1', '2', '3', '4', 'Enter']) {
      m.key($('.tk-keypad'), k);
      await flush(1);
    }
    await flush(8);
    expect(fx.answers()).toHaveLength(1);
  });
});

describe('[05 v1.0.43 DU-25] PhoneVariance: sign off a cash difference', () => {
  it('the cash difference card: chip, "Cash difference · Ali", − Rs 550, counted / should be, reason, the note; Dispute / Sign off', async () => {
    await phone();
    m.click($('.dk-u4-mini'));
    await flush(2);
    const card = $('.ph-b > .ph-card')!;
    expect(card.querySelector('.tk-chip--danger')!.textContent).toBe('Cash difference');
    expect(card.querySelector('h2')!.textContent).toBe('Cash difference · Ali');
    expect(card.querySelector('.ph-amt')!.textContent).toBe('Short Rs 550'); // ⚠️ 05 v1.0.59 QA7-19 (R7-19): Short / Extra, never a bare minus
    expect(card.querySelector('.ph-amt')!.classList.contains('dk-u4-danger')).toBe(true);
    expect([...card.querySelectorAll('.dk-kv')].map((e) => e.textContent)).toEqual([
      'CountedRs 51,230',
      'Should beRs 51,780',
      'ReasonWrong change given',
      '“Gave 1000 instead of 500 at T6, I think”',
    ]);
    expect(txt('.ph-b > .ph-card .ph-acts button')).toEqual(['Dispute', 'Sign off']);
    expect($('.dk-u4-mini b')!.textContent).toBe('Discount on Table 7');
  });

  it('Sign off answers approve with the PIN', async () => {
    const { fx } = await phone();
    m.click($('.dk-u4-mini'));
    await flush(2);
    m.click(m.button('Sign off'));
    await flush(2);
    await keys('1', '2', '3', '4');
    m.click($('.dk-u4-pinok'));
    await flush(8);
    expect(fx.answers()).toEqual([{ alert_id: 'alert-variance-ali', decision: 'approve', pin: true }]);
  });
});

describe('[05 v1.0.43 DU-27] states: offline, Urdu', () => {
  it('offline: Approve / Say no off, the offline line, nothing sent (B03)', async () => {
    const { fx } = await phone();
    act(() => fx.setUp(false));
    await flush(2);
    expect($$('.ph-acts button').every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect($('.dk-u4-err')!.textContent).toContain('No connection to the hub');
    m.click(m.button('Approve'));
    await flush(2);
    expect($('.tk-keypad')).toBeNull();
    expect(fx.answers()).toEqual([]);
  });

  it('PhoneApproveUrdu: the card in Urdu, money left-to-right', async () => {
    setLanguage('ur');
    await phone();
    expect($('.ph-top2 b')!.textContent).toBe('درخواستیں');
    const card = $$('.ph-b > .ph-card')[0]!;
    expect(card.querySelector('h2')!.textContent).toBe('میز\u00a07 پر رعایت') // ⚠️ 05 v1.0.55 QA5-29 (R5-29): a no-break space;
    expect(card.querySelector('.tk-chip')!.textContent).toBe('رعایت');
    expect(txt('.ph-b > .ph-card:first-child .ph-acts button')).toEqual(['انکار', 'منظور کریں']);
    expect(card.querySelector('.ph-amt')!.getAttribute('dir')).toBe('ltr');
    expect(card.textContent).toContain('کی آج کی رعایتیں');
  });
});

describe('[05 v1.0.43 DU-25; 05 v1.0.41 DB-7; 01d v1.3.13 DN-4] the 01d request row as the phone card (live adapter)', () => {
  const view = (over: Partial<RequestView> = {}): RequestView =>
    ({
      alert_id: 'A1',
      kind: 'discount',
      family: 'request',
      set: 'answerer',
      raised_at: Date.UTC(2026, 10, 28, 9, 7),
      lock: { table_code: 'T7', point_code: null, requester_name: 'Sana', device_name: 'Counter 1', kind_label_key: 'alerts.kind.discount' },
      card: { table_code: 'T7', point_code: null, requester_name: 'Sana', device_name: 'Counter 1', kind_label_key: 'alerts.kind.discount', details: { amount: 57_100, reason: 'regular', identifier: 'T7' } },
      answers: ['approve', 'reject'],
      needs_pin: 'always',
      can_answer: true,
      seen_by_me: false,
      from_business_day: null,
      state: 'open',
      close_reason: null,
      decision: null,
      by_name: null,
      ...over,
    }) as unknown as RequestView;

  it('the row’s amount, requester, device, PIN; a row without DB-7 total / % gives null; today’s discounts (G-4) null', () => {
    const r = phoneRequestOf(view());
    expect(r).toMatchObject({ alert_id: 'A1', kind: 'discount', amount_minor: 57_100, requester_name: 'Sana', requester_device: 'Counter 1', needs_pin: true, yes: 'approve', no: 'reject', bill: { label: 'T7' } });
    expect(r.total_minor).toBeNull();
    expect(r.percent_bp).toBeNull();
    expect(r.requester_today_minor).toBeNull();
  });

  it('[05 v1.0.47 QA-7 / QA-28, F31] the advance card names its recipient: "Advance · Ali · Rs 1,000", never "Petty cash · Other"', async () => {
    const petty = { table_code: null, point_code: null, requester_name: 'Sana', device_name: 'Counter 1' };
    const r = phoneRequestOf(
      view({
        kind: 'petty_cash',
        lock: { ...petty, kind_label_key: 'alert.petty_cash.lock' },
        card: { ...petty, kind_label_key: 'alert.petty_cash.card', details: { amount: 100_000, reason: 'advance', identifier: 'Ali' } },
      } as Partial<RequestView>),
    );
    expect([r.title, r.reason, r.amount_minor]).toEqual(['Advance · Ali · Rs 1,000 · Out of the drawer', 'Advance', 100_000]);
    const fx = createPhoneFake({ requests: [r] });
    m.render(<PhoneApprovals requests={fx.requests()} sender={fx.sender} link={fx.link} meName="Imran" utcOffsetMs={PKT} inboxCount={0} onBack={() => undefined} onInbox={() => undefined} />);
    await flush(2);
    expect($('.ph-card h2')!.textContent).toBe('Advance · Ali · Rs 1,000 · Out of the drawer'); // ⚠️ 05 v1.0.59 QA7-11
    expect(m.text()).not.toMatch(/Petty cash · Other/);
  });

  it('[05 v1.0.48 QB-7, R2-8; 01d v1.3.16 DN-9] the reminder / escalation step of Sana’s advance for Imran reads the same card: "Advance · Imran · Rs 2,000" (never plain "Petty cash")', async () => {
    const petty = { table_code: null, point_code: null, requester_name: 'Sana', device_name: 'Counter 1' };
    const card = { ...petty, kind_label_key: 'alert.petty_cash.card', details: { amount: 200_000, reason: 'advance', identifier: 'Imran' } };
    const first = phoneRequestOf(view({ kind: 'petty_cash', step: 0, escalation: false, lock: { ...petty, kind_label_key: 'alert.petty_cash.lock' }, card } as Partial<RequestView>));
    // DN-9: the step the reminder raises carries the request's own details and display unchanged
    const reminder = phoneRequestOf(view({ kind: 'petty_cash', step: 1, escalation: true, lock: { ...petty, kind_label_key: 'alert.petty_cash.lock' }, card } as Partial<RequestView>));
    expect([reminder.title, reminder.reason, reminder.amount_minor]).toEqual(['Advance · Imran · Rs 2,000 · Out of the drawer', 'Advance', 200_000]);
    expect(reminder.title).toBe(first.title);
    const fx = createPhoneFake({ requests: [reminder] });
    m.render(<PhoneApprovals requests={fx.requests()} sender={fx.sender} link={fx.link} meName="Nadia" utcOffsetMs={PKT} inboxCount={0} onBack={() => undefined} onInbox={() => undefined} />);
    await flush(2);
    expect($('.ph-card h2')!.textContent).toBe('Advance · Imran · Rs 2,000 · Out of the drawer'); // ⚠️ 05 v1.0.59 QA7-11
    expect($('.ph-card .ph-amt')!.textContent).toBe('Rs 2,000');
  });

  it('[05 v1.0.56 L3 R5-45] a payment removal\'s card shows the cashier\'s reason AND note ("Wrong payment type", “customer paid by card instead”)', async () => {
    const rp = { table_code: 'T4', point_code: null, requester_name: 'Ali', device_name: 'Counter 2' };
    const row = phoneRequestOf(
      view({
        kind: 'remove_payment',
        lock: { ...rp, kind_label_key: 'alert.remove_payment.lock' },
        card: { ...rp, kind_label_key: 'alert.remove_payment.card', details: { amount: 100_000, reason: 'wrong_mode', identifier: 'T4 + T5' } },
      } as Partial<RequestView>),
    );
    expect(row.reason).toBe('Wrong payment type'); // never the raw code wrong_mode
    const fx = createPhoneFake({ requests: [{ ...row, note: 'customer paid by card instead' }] });
    m.render(<PhoneApprovals requests={fx.requests()} sender={fx.sender} link={fx.link} meName="Imran" utcOffsetMs={PKT} inboxCount={0} onBack={() => undefined} onInbox={() => undefined} />);
    await flush(2);
    expect(m.text()).toContain('Wrong payment type');
    expect($('.ph-card [data-note]')!.textContent).toBe('“customer paid by card instead”');
  });

  it('[05 v1.0.48 QB-11, R2-30] the phone card names T12 once: the chip is the kind ("Remove service charge"), the heading the request ("Remove service charge · T12")', async () => {
    const sc = { table_code: 'T12', point_code: null, requester_name: 'Sana', device_name: 'Counter 1' };
    const r = phoneRequestOf(
      view({
        kind: 'remove_service_charge',
        lock: { ...sc, kind_label_key: 'alert.remove_service_charge.lock' },
        card: { ...sc, kind_label_key: 'alert.remove_service_charge.card', details: { amount: 50_500, reason: 'customer_request', identifier: 'T12' } },
      } as Partial<RequestView>),
    );
    const fx = createPhoneFake({ requests: [r, { ...r, alert_id: 'A2' }] });
    m.render(<PhoneApprovals requests={fx.requests()} sender={fx.sender} link={fx.link} meName="Imran" utcOffsetMs={PKT} inboxCount={0} onBack={() => undefined} onInbox={() => undefined} />);
    await flush(2);
    const card = $('.ph-card')!;
    expect(card.querySelector('.tk-chip')!.textContent).toBe('Remove service charge');
    expect(card.querySelector('h2')!.textContent).toBe('Remove service charge · T12');
    expect(card.textContent!.match(/T12/g)).toHaveLength(1);
    const mini = $('.dk-u4-mini')!;
    expect(mini.textContent!.match(/T12/g)).toHaveLength(1);
  });

  it('[05 v1.0.47 QA-14 / QA-28, F44] the return card names the item coming back ("1 × Soft drink")', async () => {
    const ret = { table_code: '13', point_code: null, requester_name: 'Sana', device_name: 'Counter 1' };
    const r = phoneRequestOf(
      view({
        kind: 'return_items',
        lock: { ...ret, kind_label_key: 'alert.return_items.lock' },
        card: { ...ret, kind_label_key: 'alert.return_items.card', details: { amount: 17_400, reason: 'cold', identifier: 'T13', item: '1 × Soft drink' } },
      } as Partial<RequestView>),
    );
    expect(r.item).toBe('1 × Soft drink');
    const fx = createPhoneFake({ requests: [r] });
    m.render(<PhoneApprovals requests={fx.requests()} sender={fx.sender} link={fx.link} meName="Imran" utcOffsetMs={PKT} inboxCount={0} onBack={() => undefined} onInbox={() => undefined} />);
    await flush(2);
    expect($('.ph-card [data-item]')!.textContent).toBe('1 × Soft drink');
  });

  it('only open requests this person can answer, oldest first', () => {
    const rows = phoneRequests([
      view({ alert_id: 'B', raised_at: 2 }),
      view({ alert_id: 'A', raised_at: 1 }),
      view({ alert_id: 'C', state: 'closed' }),
      view({ alert_id: 'D', can_answer: false }),
    ]);
    expect(rows.map((r) => r.alert_id)).toEqual(['A', 'B']);
  });

  it('a card without the DB-7 total draws no "Bill → " line', async () => {
    const fx = createPhoneFake({ requests: [phoneRequestOf(view())] });
    m.render(<PhoneApprovals requests={fx.requests()} sender={fx.sender} link={fx.link} meName="Imran" utcOffsetMs={PKT} inboxCount={0} onBack={() => undefined} onInbox={() => undefined} />);
    await flush(2);
    expect(m.text()).not.toContain('→');
    expect($('.ph-top2 .tk-count')).toBeNull();
  });

  it('05 v1.0.46 DU-44 (DB-7, DB-43): before → after (= total − amount) and the %; the requester’s discounts today', async () => {
    const r0 = phoneRequestOf(view({ card: { ...view().card!, details: { amount: 28_600, total: 662_400, percent_bp: 432, reason: 'regular', identifier: 'T7', requester_discounts_today_minor: 57_100, requester_discounts_today_count: 2 } } }));
    expect(r0.total_minor).toBe(662_400);
    // ⚠️ 05 v1.0.59 QA7-11 (R7-11): never a client sum — "after" is the hub's real total (the request note's `discount`)
    expect(r0.after_minor).toBeNull();
    const r = { ...r0, after_minor: 633_800 };
    expect(r.percent_bp).toBe(432);
    expect(r.requester_today_minor).toBe(57_100);
    const fx = createPhoneFake({ requests: [r] });
    m.render(<PhoneApprovals requests={fx.requests()} sender={fx.sender} link={fx.link} meName="Imran" utcOffsetMs={PKT} inboxCount={0} onBack={() => undefined} onInbox={() => undefined} />);
    await flush(2);
    const card = $('.ph-b > .ph-card')!;
    expect(card.textContent).toContain('Bill Rs 6,624 → Rs 6,338');
    expect([...card.querySelectorAll('.dk-kv')].find((e) => e.textContent?.startsWith('Reason'))!.textContent).toMatch(/ · 4\.32% of the subtotal$/); // ⚠️ 05 v1.0.61 QA8-24
    expect(card.textContent).toContain('’s discounts today: Rs 571');
    expect(card.querySelector('[data-disc-of]')).toBeNull();
  });

  it('05 v1.0.46 DU-44 (DB-44): shift_variance — counted and should be from the row', async () => {
    const r = phoneRequestOf(
      view({
        alert_id: 'V1',
        kind: 'shift_variance',
        lock: { table_code: null, point_code: null, requester_name: 'Ali', device_name: null, kind_label_key: 'alert.shift_variance.lock' },
        card: { table_code: null, point_code: null, requester_name: 'Ali', device_name: null, kind_label_key: 'alert.shift_variance.card', details: { amount: -55_000, counted_minor: 1_245_000, expected_minor: 1_300_000 } },
      }),
    );
    expect(r).toMatchObject({ kind: 'shift_variance', amount_minor: -55_000, counted_minor: 1_245_000, expected_minor: 1_300_000, reason: null, note: null });
    const fx = createPhoneFake({ requests: [r] });
    m.render(<PhoneApprovals requests={fx.requests()} sender={fx.sender} link={fx.link} meName="Imran" utcOffsetMs={PKT} inboxCount={0} onBack={() => undefined} onInbox={() => undefined} />);
    await flush(2);
    const card = $('.ph-b > .ph-card')!;
    expect(card.querySelector('.ph-amt')!.textContent).toBe('Short Rs 550'); // ⚠️ 05 v1.0.59 QA7-19 (R7-19): Short / Extra, never a bare minus
    expect(card.textContent).toContain('CountedRs 12,450');
    expect(card.textContent).toContain('Rs 13,000');
  });
});

describe('[05 v1.0.43 DU-25] PhoneToVerify: the manager ticks wallet payments on the phone', () => {
  async function verify(online = true) {
    const data = createVerifyFake();
    m.render(<PhoneToVerify api={data} online={online} utcOffsetMs={PKT} onInbox={() => undefined} toast={() => undefined} />);
    await flush(6);
    return data;
  }

  it('"To verify · 3 to verify · Rs 8,420"; a card each: wallet chip + time, bill + amount, reference, Not received / Matched', async () => {
    await verify();
    expect($('.ph-top2 b')!.textContent).toBe('To verify');
    expect($('.ph-top2 small')!.textContent).toBe('3 to verify · Rs 8,420');
    expect($('.ph-top2 .dk-u4-back')).toBeNull();
    const cards = $$('.ph-b > .ph-card');
    expect(cards).toHaveLength(3);
    expect(cards[0]!.querySelector('.tk-chip')!.textContent).toBe('Easypaisa');
    expect(cards[0]!.querySelector('.row .muted')!.textContent).toBe('2:06 PM');
    expect(cards[0]!.querySelector('.dk-u4-bill')!.textContent).toBe('T7');
    expect(cards[0]!.querySelector('.ph-amt')!.textContent).toBe('Rs 5,996');
    expect(cards[0]!.querySelector('.dk-u4-ref')!.textContent).toBe('TID 7041 3392 18');
    expect([...cards[0]!.querySelectorAll('.ph-acts button')].map((b) => b.textContent)).toEqual(['Not received', 'Matched']);
  });

  // ⚠️ 05 v1.0.86 QA23-12 (was: the card leaves): the card stays in its place with "Matched" until the screen is left,
  // so the next card's buttons never move under the finger; the waiting count drops
  it('Matched sends VerifyPayment { verified }; the card stays in its place, marked Matched', async () => {
    const data = await verify();
    m.click($$('.ph-b > .ph-card')[0]!.querySelector('.tk-btn--ok'));
    await flush(8);
    expect(data.calls).toEqual([{ kind: 'VerifyPayment', payload: { payment_id: 'P-1', outcome: 'verified' } }]);
    const cards = $$('.ph-b > .ph-card');
    expect(cards).toHaveLength(3);
    expect(cards[0]!.querySelector('.dk-ver-done')!.textContent).toBe('Matched');
    expect([...cards[0]!.querySelectorAll('.ph-acts button')].every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    m.click(cards[0]!.querySelector('.tk-btn--ok'));
    await flush(4);
    expect(data.calls).toHaveLength(1); // an answered card's hidden button sends nothing
    expect($('.ph-top2 small')!.textContent).toBe('2 to verify · Rs 2,424');
  });

  it('[05 v1.0.86 QA23-12] cards of the same time keep their order after an answer (the one order: newest, then payment id)', () => {
    const at = 1_000;
    const rows = ['P-9', 'P-2', 'P-5'].map((payment_id) => ({ payment_id, recorded_at: at }) as Parameters<typeof cardOrder>[0]);
    const order = [...rows].sort(cardOrder).map((r) => r.payment_id);
    expect(order).toEqual(['P-2', 'P-5', 'P-9']);
    // an answered card appended after the waiting ones sorts back into its own place
    const waiting = rows.filter((r) => r.payment_id !== 'P-2');
    expect([...waiting, rows[1]!].sort(cardOrder).map((r) => r.payment_id)).toEqual(order);
  });

  it('[05 v1.0.47 QA-25, F48] Not received asks first (reason chips + note), then sends { not_received, reason_code }; To verify reads the hub again', async () => {
    const data = await verify();
    m.click(m.button('Not received'));
    await flush(2);
    expect(data.calls).toEqual([]);
    const dlg = $('[data-not-received]')!;
    expect(dlg.querySelector('h2')!.textContent).toBe('Not received — Rs 5,996 by Easypaisa?');
    m.click(m.button('Wrong amount', dlg));
    m.click(m.button('Not received', dlg));
    await flush(8);
    expect(data.calls).toEqual([{ kind: 'VerifyPayment', payload: { payment_id: 'P-1', outcome: 'not_received', reason_code: 'wrong_amount' } }]);
    expect($('[data-not-received]')).toBeNull();
    // the same hub figure as the manager screen after the action: the count drops; ⚠️ 05 v1.0.86 QA23-12: the card
    // stays in its place, marked Not received
    expect($$('.ph-b > .ph-card')).toHaveLength(3);
    expect($$('.ph-b > .ph-card')[0]!.querySelector('.dk-ver-done')!.textContent).toBe('Not received');
    expect($('.ph-top2 small')!.textContent).toBe('2 to verify · Rs 2,424');
  });

  it('offline: the buttons off, nothing sent', async () => {
    const data = await verify(false);
    expect($$('.ph-acts button').every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    m.click($('.ph-acts .tk-btn--ok'));
    await flush(4);
    expect(data.calls).toEqual([]);
  });

  it('Urdu', async () => {
    setLanguage('ur');
    await verify();
    expect($('.ph-top2 b')!.textContent).toBe('تصدیق باقی');
    expect(txt('.ph-b > .ph-card:first-child .ph-acts button')).toEqual(['نہیں ملا', 'مل گیا']);
  });
});

describe('[12 v1.6 S-7, D-1 b; 01d v1.3.44; frame ApprovePin] rider_short on the phone: owes it / a loss / reject', () => {
  const short = (): RequestView =>
    ({
      alert_id: 'AL-SHORT',
      kind: 'rider_short',
      family: 'request',
      set: 'answerer',
      raised_at: Date.UTC(2026, 11, 20, 9, 7),
      lock: { table_code: null, point_code: null, requester_name: 'Sana', device_name: 'Counter 1', kind_label_key: 'alert.rider_short.lock' },
      card: { table_code: null, point_code: null, requester_name: 'Sana', device_name: 'Counter 1', kind_label_key: 'alert.rider_short.card', details: { identifier: 'Bilal', amount: 20_000, counted_minor: 480_000, expected_minor: 500_000, reason: 'change_given' } },
      answers: ['approve', 'reject'],
      needs_pin: 'always',
      can_answer: true,
      seen_by_me: false,
      from_business_day: null,
      state: 'open',
      close_reason: null,
      decision: null,
      by_name: null,
    }) as unknown as RequestView;
  const open = async () => {
    const fx = createPhoneFake({ requests: [phoneRequestOf(short())] });
    m.render(<PhoneApprovals requests={fx.requests()} sender={fx.sender} link={fx.link} meName="Imran" utcOffsetMs={PKT} inboxCount={0} onBack={() => undefined} onInbox={() => undefined} />);
    await flush(2);
    return fx;
  };
  const pin = async () => {
    await flush(2);
    await keys('1', '2', '3', '4');
    m.click($('.dk-u4-pinok'));
    await flush(8);
  };

  it('three answers: Say no, Approve as a loss, Bilal owes it (no plain Approve)', async () => {
    await open();
    expect(txt('.ph-b > .ph-card:first-child .ph-acts button')).toEqual(['Say no', 'Approve as a loss', 'Bilal owes it']);
  });

  it('"Bilal owes it" + PIN sends approve with book_as_owed true', async () => {
    const fx = await open();
    m.click($('[data-short-owed]'));
    await pin();
    expect(fx.answers()).toEqual([{ alert_id: 'AL-SHORT', decision: 'approve', pin: true, decision_values: { book_as_owed: true } }]);
  });

  it('"Approve as a loss" + PIN sends book_as_owed false', async () => {
    const fx = await open();
    m.click($('[data-short-loss]'));
    await pin();
    expect(fx.answers()).toEqual([{ alert_id: 'AL-SHORT', decision: 'approve', pin: true, decision_values: { book_as_owed: false } }]);
  });

  it('Say no + PIN sends reject with no values', async () => {
    const fx = await open();
    m.click(m.button('Say no'));
    await pin();
    expect(fx.answers()).toEqual([{ alert_id: 'AL-SHORT', decision: 'reject', pin: true }]);
    expect(fx.answers()[0]).not.toHaveProperty('decision_values');
  });
});
