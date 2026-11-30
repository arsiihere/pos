import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import { createFixtureDesk, type FixtureOptions } from './testing/desk-fake';
import { createFlowsFixture, type FlowsScenario } from './testing/flows-fake';

// 05 v1.0.50 QD-1 – QD-13 (desk part): the hostile Chrome QA round 3 findings on the cash desk
// (docs/reviews/05-desk-qa3.md), each test QA's steps on the desk's test fakes. Every regression's test failed first.

const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT
const PKT = 5 * 3_600_000;
const MIN = 60_000;

let m: Mounted;
let clock = NOW;
beforeEach(() => {
  m = mount();
  clock = NOW;
  try {
    localStorage.clear();
  } catch {
    /* no storage */
  }
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await flush(6);
};
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(8);
  clock += 700; // past the 600 ms key lock
};
type Fake = ReturnType<typeof createFixtureDesk>;
const sentOf = (data: Fake, type: string) => data.sent().filter((x) => x.type === type).map((x) => x.payload as Record<string, unknown>);

/** Counter 2 (Ali's drawer, device dev-c2) with the hub's frames wired */
async function counter2(fx: FixtureOptions = {}, over: Partial<DeskScreenProps> = {}) {
  const data = createFixtureDesk({ now: NOW, deviceName: 'Counter 2', deviceId: 'dev-c2', ...fx });
  const live = { fire: () => undefined as void };
  m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 2" deviceId="dev-c2" subscribeLive={(cb) => ((live.fire = cb), () => undefined)} {...over} />);
  await flush(8);
  const frame = async () => {
    act(() => live.fire());
    await flush(12);
  };
  return { data, frame };
}
const RELEASED = "Released by Imran at 2:05 PM. Don't charge this card.";

describe('[05 v1.0.50 QD-1, R3-1] a released card lock never becomes a second charge', () => {
  it('C2 puts T7 on its machine → Imran releases it → the card lane closes live with the release line; T7 paid in cash elsewhere; C2 types ZZ9999 + Paid → nothing recorded', async () => {
    const { data, frame } = await counter2();
    await open('T7');
    await press('*');
    expect(sentOf(data, 'StartCardPayment')).toHaveLength(1);
    expect($('.dk-lane--on')).not.toBeNull();
    // the manager's one tap on his phone (another device), then the bill frame
    data.releaseCard('bill-seat-T7', 'Imran', NOW + MIN);
    await frame();
    expect($('.dk-pay')!.textContent).toContain(RELEASED);
    expect($('.dk-lane--on')).toBeNull();
    // Counter 1 takes T7 in cash
    data.internals().find({ seating_id: 'seat-T7' })!.closed = true;
    await frame();
    for (const k of 'ZZ9999') await press(k);
    await press('Enter');
    m.click($('.dk-paid'));
    await flush(10);
    expect(sentOf(data, 'RecordStrayCardCharge')).toEqual([]);
    expect(sentOf(data, 'AddPayment')).toEqual([]);
    expect($('.dk-pay')!.textContent).toContain(RELEASED);
  });

  it('no frame reached C2: its code + Paid → 409 CARD_LOCK_LOST → the release line, Paid blocked, no stray charge recorded', async () => {
    const { data } = await counter2();
    await open('T7');
    await press('*');
    data.releaseCard('bill-seat-T7', 'Imran', NOW + MIN);
    data.internals().find({ seating_id: 'seat-T7' })!.closed = true;
    for (const k of 'ZZ9999') await press(k);
    await press('Enter');
    await flush(10);
    expect(sentOf(data, 'AddPayment')).toHaveLength(1);
    expect(sentOf(data, 'RecordStrayCardCharge')).toEqual([]);
    expect($('.dk-pay')!.textContent).toContain(RELEASED);
    expect($('[data-stray]')).toBeNull();
    m.click($('.dk-paid'));
    await flush(10);
    expect(sentOf(data, 'AddPayment')).toHaveLength(1);
  });

  it('a closed bill’s Paid never records a stray charge by itself — only "Yes, the card was charged" does', async () => {
    const data = createFixtureDesk({ now: NOW });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    await press('*');
    for (const k of 'QA1234') await press(k);
    data.internals().find({ seating_id: 'seat-T7' })!.closed = true;
    data.setCardOnMachine('bill-seat-T7', null);
    await press('Enter');
    await flush(12);
    expect(sentOf(data, 'RecordStrayCardCharge')).toEqual([]);
    expect(m.text()).toContain('Ali paid this at 2:04 PM on Counter 2');
    // the explicit question; No records nothing
    expect($('[data-stray]')).not.toBeNull();
    m.click(m.button('No, not charged', $('[data-stray]')!));
    await flush(6);
    expect(sentOf(data, 'RecordStrayCardCharge')).toEqual([]);
  });
});

async function counter1(fx: FixtureOptions = {}, over: Partial<DeskScreenProps> = {}) {
  const data = createFixtureDesk({ now: NOW, ...fx });
  const live = { fire: () => undefined as void };
  m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" subscribeLive={(cb) => ((live.fire = cb), () => undefined)} {...over} />);
  await flush(8);
  return {
    data,
    frame: async () => {
      act(() => live.fire());
      await flush(12);
    },
  };
}

describe('[05 v1.0.50 QD-5, R3-5 R3-22 R3-30] a bill paid or changed elsewhere updates the open pay panel live', () => {
  it('C2 shows T7 cash with Exact (customer gave the amount); Ali pays T7 by card on Counter 2 → the panel closes "Ali paid this at 2:05 PM on Counter 2"; no Give change, Paid sends nothing', async () => {
    const { data, frame } = await counter1();
    await open('T7');
    await press('/');
    m.click(m.button('Exact', $('.tk-notes')!));
    await flush(4);
    data.payElsewhere('bill-seat-T7', { by_staff_name: 'Ali', device_name: 'Counter 2', at: NOW + MIN });
    await frame();
    expect($('[data-paid-elsewhere]')!.textContent).toContain('Ali paid this at 2:05 PM on Counter 2');
    expect($('.tk-tendered')).toBeNull();
    expect(m.text()).not.toContain('Give change');
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    m.click($('.dk-paid'));
    await press('Enter');
    expect(sentOf(data, 'AddPayment')).toEqual([]);
    // a method key does not bring a pay panel back for a paid bill
    await press('/');
    expect($('.tk-tendered')).toBeNull();
  });

  it('the phone adds Paye while C1 shows T7 in cash → "The bill changed: Rs 6,624 → Rs 8,306"; To pay follows, the typed amount stays', async () => {
    const { data, frame } = await counter1();
    await open('T7');
    await press('/');
    for (const k of '10000') await press(k);
    data.internals().find({ seating_id: 'seat-T7' })!.lines.push([1, 'Paye', 1450]);
    await frame();
    expect($('[data-bill-changed]')!.textContent).toBe('The bill changed: Rs 6,624 → Rs 8,306');
    expect($('.dk-due .money')!.textContent).toBe('Rs 8,306');
    expect($('.tk-tendered')!.textContent).toContain('Rs 10,000');
  });

  it('Esc on the done screen stops the next bill opening by itself', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await counter1();
      await open('T7');
      await press('*');
      for (const k of 'QA1234') await press(k);
      await press('Enter');
      await flush(10);
      expect($('[data-next]')).not.toBeNull();
      await press('Escape');
      act(() => void vi.advanceTimersByTime(4000));
      await flush(6);
      expect($('[data-next]')).not.toBeNull();
      expect($('.dk-bh h1')!.textContent).toBe('Table 7');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('[05 v1.0.50 QD-6, R3-6] a card machine busy with another bill is refused; the default never switches silently', () => {
  const MACHINES = [
    { machine_id: 'm-c1', name: 'Counter 1 machine' },
    { machine_id: 'm-c2', name: 'Counter 2 machine' },
  ];
  const keptMachine = () => localStorage.getItem('pos.desk.card_machine');

  it('T7 is on the Counter 2 machine (Ali, Counter 2) → C1 T9 Card: the picker shows "Busy · T7 · Counter 2" and cannot pick it', async () => {
    const { data, frame } = await counter1({ cardMachines: MACHINES });
    data.setCardOnMachine('bill-seat-T7', { device_id: 'dev-c2', device_name: 'Counter 2', by_staff_name: 'Ali', since: NOW - MIN, card_machine_id: 'm-c2' });
    await frame();
    await open('T9');
    await press('*');
    const c2 = $('[data-machine-id="m-c2"]')!;
    expect(c2.textContent).toContain('Busy · T7 · Counter 2');
    expect(c2.getAttribute('aria-disabled')).toBe('true');
    m.click(c2);
    await flush(6);
    expect(sentOf(data, 'StartCardPayment')).toEqual([]);
    expect($('[data-machine-id="m-c2"]')!.getAttribute('aria-pressed')).toBe('false');
    m.click($('[data-machine-id="m-c1"]'));
    await flush(6);
    expect(sentOf(data, 'StartCardPayment')).toEqual([{ bill_ref: { bill_id: 'bill-seat-T9' }, split_no: 1, card_machine_id: 'm-c1' }]);
    expect(keptMachine()).toBe('m-c1');
  });

  it('the desk did not know yet: C1 (remembers Counter 1 machine) picks Counter 2 machine for T9 → 409 CARD_MACHINE_BUSY → the busy line; nothing is paid on it; the remembered machine stays Counter 1', async () => {
    localStorage.setItem('pos.desk.card_machine', 'm-c1');
    const { data } = await counter1({ cardMachines: MACHINES });
    await open('T9');
    // T7 goes on Counter 2's machine after C1 read its rows
    data.setCardOnMachine('bill-seat-T7', { device_id: 'dev-c2', device_name: 'Counter 2', by_staff_name: 'Ali', since: NOW - MIN, card_machine_id: 'm-c2' });
    await press('*');
    m.click($('[data-machine-id="m-c2"]'));
    await flush(8);
    expect($('.dk-pay')!.textContent).toContain('That machine is busy with T7 on Counter 2');
    expect(keptMachine()).toBe('m-c1');
    expect($('[data-machine-id="m-c2"]')!.getAttribute('aria-pressed')).toBe('false');
    for (const k of 'AB1234') await press(k);
    await press('Enter');
    await flush(8);
    expect(sentOf(data, 'AddPayment').some((x) => x['card_machine_id'] === 'm-c2')).toBe(false);
    expect(keptMachine()).toBe('m-c1');
  });
});

async function flowsDesk(flows: FlowsScenario = 'none', over: Partial<DeskScreenProps> = {}) {
  const data = createFlowsFixture({ scenario: 'normal', now: clock, flows });
  const live = { fire: () => undefined as void };
  m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" subscribeLive={(cb) => ((live.fire = cb), () => undefined)} {...over} />);
  await flush(8);
  const frame = async () => {
    act(() => live.fire());
    await flush(12);
  };
  return { data, frame };
}
/** Part cash, part card: `amount` in cash first (the cash panel, the customer gives it exactly) */
async function cashPart(amount: string) {
  m.click(m.button('Part cash, part card'));
  await flush(4);
  for (const k of amount) await press(k);
  await press('Enter');
  for (const k of amount) await press(k);
  await press('Enter');
  await flush(10);
}

describe('[05 v1.0.50 QD-2, R3-2] Undo of your own cash within 2 minutes', () => {
  it('Family 2 part pay: 5,000 cash first → "Undo · 1:59 left" → Undo → the payment is removed (no "Check the fields")', async () => {
    const { data } = await flowsDesk();
    const removed: unknown[] = [];
    const real = data.removePayment.bind(data);
    data.removePayment = async (p) => (removed.push(p), real(p));
    await open('T7');
    await cashPart('5000');
    const bill = () => data.internals().find({ seating_id: 'seat-T7' })!;
    expect(bill().payments.map((x) => x.amount_minor)).toEqual([500_000]);
    const undo = m.button('Undo ·', $('[data-payment]')!);
    expect(undo.textContent).toContain('left');
    m.click(undo);
    await flush(10);
    expect(m.text()).not.toContain('Check the fields');
    expect(bill().payments).toEqual([]);
    expect(removed).toEqual([{ payment_id: expect.any(String), reason_code: 'other', note: 'Undo' }]);
  });
});

describe('[05 v1.0.50 QD-3, R3-3] Split on merged tables T4 + T5', () => {
  async function merged() {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, projected: ['T4+T5'] });
    data.internals().find({ seating_id: 'seat-T4T5' })!.payments = [];
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T4+T5');
    return data;
  }
  const people = () => $$('.dk-pay .dk-person').length;

  for (const n of [3, 2])
    it(`T4 + T5 (no bill row yet) → Split → Equal ${n} → "Split into ${n}" → the bill splits`, async () => {
      await merged();
      await press('S');
      m.click(m.button(String(n), $('.tk-sheet .dk-chips')!));
      await flush(4);
      m.click($('[data-split-go]'));
      await flush(10);
      expect($('.tk-sheet')).toBeNull();
      expect(people()).toBe(n);
    });

  it('Enter in the split sheet splits (the button’s Enter)', async () => {
    await merged();
    await press('S');
    m.click(m.button('3', $('.tk-sheet .dk-chips')!));
    await flush(4);
    await press('Enter');
    await flush(10);
    expect($('.tk-sheet')).toBeNull();
    expect(people()).toBe(3);
  });
});

/** Paid · my shift → the first paid bill */
async function openPaidRow(i = 0) {
  m.click(m.button('Paid · my shift', $('.dk-seg')!));
  await flush(8);
  m.click($$('.dk-list .dk-row')[i]);
  await flush(10);
  clock += 700; // past the 600 ms key lock
}

describe('[05 v1.0.50 QD-7, R3-7] the credit note prints after every return refund', () => {
  it('record the give-back of an approved return → PrintBillDocument credit_note with the credit’s invoice id → printed (never the AC1-C… ref → 404)', async () => {
    const { data } = await flowsDesk('returned');
    const answers: Array<{ ok: boolean }> = [];
    const real = data.printBillDocument.bind(data);
    data.printBillDocument = async (p) => {
      const r = await real(p);
      answers.push({ ok: r.ok });
      return r;
    };
    await openPaidRow();
    await press('Enter');
    await flush(12);
    const prints = data.sent().filter((x) => x.type === 'PrintBillDocument').map((x) => x.payload as { doc: string; ref_id: string });
    expect(prints).toHaveLength(1);
    expect(prints[0]!.doc).toBe('credit_note');
    expect(prints[0]!.ref_id).toMatch(/^inv-credit-/);
    expect(answers).toEqual([{ ok: true }]);
  });
});

describe('[05 v1.0.50 QD-11, R3-12 F43] one amount for a paid bill: its row, head and footer after a return / reopen / part pay', () => {
  const rowAmount = (id: string) => $(`[data-paid-row="${id}"] .dk-row__r .money`)!.textContent;
  const head = () => $('.dk-done__hero')!.textContent;
  const footer = () => $('.dk-tot__r--big .money')!.textContent;

  it('T13: return given back → reopen → Rs 0 → Paid → Paid today shows the bill once at its amount (never the return subtracted twice); row = head = footer', async () => {
    const { data } = await flowsDesk('returned_reopened');
    await open('T7');
    await press('/');
    expect($('.dk-due .money')!.textContent).toBe('Rs 0');
    m.click(m.button('Exact', $('.tk-notes')!));
    await flush(4);
    m.click($('.dk-paid'));
    await flush(12);
    const v = await data.billsToday({ state: 'paid', shift: 'mine' });
    if (!v.ok) throw new Error('bills');
    const t7 = v.data.data.find((x) => x.identifier === 'T7')!;
    const want = `Rs ${(t7.paid_minor / 100).toLocaleString('en-US')}`;
    expect(t7.returned_minor).toBeGreaterThan(0);
    await openPaidRow([...v.data.data].findIndex((x) => x.identifier === 'T7'));
    expect(rowAmount(t7.bill_id)).toBe(want);
    expect(head()).toContain(want);
    expect(footer()).toBe(want);
  });

  it('Family 2 mixed (5,000 cash, the rest by card): the row, the head and the footer’s total are one amount (never the bill at the cash rate)', async () => {
    const { data } = await flowsDesk('none');
    await open('T7');
    await cashPart('5000');
    for (const k of 'QA1234') await press(k);
    await press('Enter');
    await flush(12);
    const v = await data.billsToday({ state: 'paid', shift: 'mine' });
    if (!v.ok) throw new Error('bills');
    const i = v.data.data.findIndex((x) => x.identifier === 'T7');
    const want = `Rs ${(v.data.data[i]!.paid_minor / 100).toLocaleString('en-US')}`;
    await openPaidRow(i);
    expect(rowAmount(v.data.data[i]!.bill_id)).toBe(want);
    expect(head()).toContain(want);
    expect(footer()).toBe(want);
  });
});

describe('[05 v1.0.50 QD-12, R2-15] the part-pay footer adds up: each method’s own tax line, totals that sum', () => {
  /** the footer rows as [label, signed minor] (Rs 1,234.56 → 123456; "−" or a minus row → negative) */
  const rows = () =>
    $$('.dk-tot .dk-tot__r').map((r) => {
      const money = r.querySelector('.money, small[dir="ltr"]');
      const raw = (money?.textContent ?? '').replace(/[^\d.+−-]/g, '');
      const neg = raw.startsWith('−') || raw.startsWith('-');
      const n = Math.round(Number(raw.replace(/[^\d.]/g, '') || '0') * 100);
      const label = (r.firstChild?.textContent ?? r.textContent ?? '').trim();
      return [r.textContent ?? '', label, neg ? -n : n] as const;
    });

  it('T4 + T5: Rs 1,462 paid by card, the rest picked in cash → "Sales tax · card 5%" for the card part and "Sales tax · cash 16%" for the rest; items + taxes + rounding = Total = paid + the cash due; rounding under a rupee', async () => {
    const { data } = await counter1();
    // the hub's dues of a part-paid bill (DB-2 (4)): the base still owed (3,150 − 1,462 / 1.05) at each mode's rate
    const real = data.bill.bind(data);
    const due = { cash: 203_900, card: 184_600 };
    data.bill = async (ref) => {
      const r = await real(ref);
      if (!r.ok || r.data.identifier !== 'T4+T5') return r;
      return { ...r, data: { ...r.data, totals_by_mode: r.data.totals_by_mode.map((x) => ({ ...x, total_minor: x.mode_id === 'cash' ? due.cash : due.card })) } };
    };
    await open('T4+T5');
    await press('/');
    const r = rows();
    const texts = r.map((x) => x[0]);
    expect(texts.some((x) => x.startsWith('Sales tax · card 5%'))).toBe(true);
    expect(texts.some((x) => x.startsWith('Sales tax · cash 16%'))).toBe(true);
    const total = r.find((x) => x[0].startsWith('Total'))!;
    expect(total[2]).toBe(146_200 + due.cash);
    const parts = r.filter((x) => /^(Items|Service|Discount|Sales tax|Rounding)/.test(x[0])).reduce((a, x) => a + x[2], 0);
    expect(Math.abs(parts - total[2])).toBeLessThanOrEqual(1);
    expect(Math.abs(r.find((x) => x[0].startsWith('Rounding'))?.[2] ?? 0)).toBeLessThan(100);
    expect($('[data-left]')!.textContent).toBe('Left: Rs 2,039 cash or Rs 1,846 card');
  });
});

describe('[05 v1.0.50 QD-12, R2-34] Paid asks for held / unsent lines also when only the hub knows', () => {
  it('2× Raita held on T7 from the phone after the desk read the bill → Paid → the hub refuses (unsent_items) → the desk asks "Send now / Pack them"; Send now pays with the choice', async () => {
    const { data } = await counter1();
    await open('T7');
    // the waiter holds 2× Raita on the phone: the desk's bill view has no block yet
    data.setUnsent('bill-seat-T7', [{ order_item_id: 'bill-seat-T7-l3', name: 'Raita', units: 2 }]);
    await press('/');
    m.click(m.button('Exact', $('.tk-notes')!));
    await flush(4);
    await press('Enter');
    await flush(16);
    expect($('[data-unsent-dlg]')!.textContent).toContain('2 × Raita');
    m.click(m.button('Send now', $('[data-unsent-dlg]')!));
    await flush(12);
    // the closing command carries the choice (the hub refuses a closing AddPayment or the CloseSplit without one)
    const closing = data.sent().filter((x) => x.type === 'AddPayment' || x.type === 'CloseSplit').at(-1)!.payload as Record<string, unknown>;
    expect(closing['unsent']).toBe('send_now');
    expect($('.dk-done__hero')).not.toBeNull();
  });
});

describe('[05 v1.0.50 R3-Q4, MUST RUN 6] Cash to safe is always reachable from the dock', () => {
  it('the drawer is under the drop limit (no banner): the dock’s "Cash to safe" opens the cash drop sheet; the drop asks a manager', async () => {
    const { data } = await flowsDesk();
    expect(m.text()).not.toContain('Drawer is above the limit');
    const btn = m.button('Cash to safe', $('.dk-dock')!);
    m.click(btn);
    await flush(6);
    expect($('.tk-sheet')!.textContent).toContain('Cash drop to the safe');
    expect($('.tk-sheet')!.textContent).toContain('A manager confirms on their phone');
    void data;
  });
});

describe('[05 v1.0.50 QD-12 R2-20, QD-13 R3-27] the first service-charge removal carries the picked reason; the toast’s Remove starts it', () => {
  const svcSent = (data: Fake) => sentOf(data, 'SetServiceCharge');
  /** Family 2 (QA): service charge on, the check bill printed */
  async function scOnPrinted() {
    const r = await counter1();
    await open('T7');
    m.click(m.button('Add service charge', $('.dk-tot')!));
    await flush(8);
    m.click(m.button('Check bill', $('.dk-acts')!));
    await flush(8);
    return r;
  }
  const pickAndRemove = async () => {
    expect($('[data-svc-reason]')).not.toBeNull();
    m.click(m.button('Customer asked', $('[data-svc-reason]')!));
    await flush(4);
    m.click(m.button('Remove', $('[data-svc-reason] .tk-dlg__acts')!));
    await flush(8);
  };

  it('the totals row’s Remove → the reason sheet → "Customer asked" → the FIRST SetServiceCharge off carries customer_request', async () => {
    const { data } = await scOnPrinted();
    m.click(m.button('Remove', $('.dk-tot .dk-svc')!));
    await flush(6);
    await pickAndRemove();
    const offs = svcSent(data).filter((x) => x['on'] === false);
    expect(offs).toEqual([{ bill_ref: { bill_id: 'bill-seat-T7' }, on: false, reason_code: 'customer_request' }]);
  });

  it('the "Service charge added" toast’s Remove starts the removal (the reason sheet), it does not just close', async () => {
    const { data } = await counter1();
    await open('T7');
    m.click(m.button('Add service charge', $('.dk-tot')!));
    await flush(8);
    const toast = $('.dk-x-toast')!;
    m.click(m.button('Remove', toast));
    await flush(6);
    await pickAndRemove();
    const offs = svcSent(data).filter((x) => x['on'] === false);
    expect(offs).toEqual([{ bill_ref: { bill_id: 'bill-seat-T7' }, on: false, reason_code: 'customer_request' }]);
  });
});

describe('[05 v1.0.50 QD-12 R2-20] the check bill printed on another device (the tablet) after the desk read the bill', () => {
  it('T3: service charge on; the tablet prints the check bill (no frame reached the desk); Remove → the reason sheet, never a reasonless removal', async () => {
    const { data } = await counter1();
    await open('T3');
    m.click(m.button('Add service charge', $('.dk-tot')!));
    await flush(8);
    // the waiter's tablet asks for the bill: the hub prints the check bill (RequestBill auto-print)
    data.internals().find({ seating_id: 'seat-T3' })!.asked_at = NOW + MIN;
    m.click(m.button('Remove', $('.dk-tot .dk-svc')!));
    await flush(8);
    expect(sentOf(data, 'SetServiceCharge').filter((x) => x['on'] === false)).toEqual([]);
    expect($('[data-svc-reason]')).not.toBeNull();
    m.click(m.button('Customer asked', $('[data-svc-reason]')!));
    await flush(4);
    m.click(m.button('Remove', $('[data-svc-reason] .tk-dlg__acts')!));
    await flush(8);
    expect(sentOf(data, 'SetServiceCharge').filter((x) => x['on'] === false)).toEqual([{ bill_ref: { bill_id: 'bill-seat-T3' }, on: false, reason_code: 'customer_request' }]);
  });
});

describe('[05 v1.0.50 QD-13, R3-17] "token 7" finds Token 7', () => {
  it('typing "token 50" in the search finds Token 50 (as "50" does); "table 7" finds T7', async () => {
    await counter1();
    const box = $('input[data-q]') as HTMLInputElement;
    const typeIn = async (text: string) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      act(() => {
        set.call(box, text);
        box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await flush(4);
    };
    await typeIn('token 50');
    expect($$('.dk-list .dk-row .dk-id').map((x) => x.textContent)).toEqual(['50']);
    await typeIn('Token 50');
    expect($$('.dk-list .dk-row .dk-id').map((x) => x.textContent)).toEqual(['50']);
    await typeIn('table 7');
    expect($$('.dk-list .dk-row .dk-id').map((x) => x.textContent)).toEqual(['T7']);
  });
});

describe('[05 v1.0.50 QD-13, R3-19] a paid wallet bill shows its reference and its to-verify state', () => {
  it('Token 8 paid by Easypaisa TX10007 → Paid · my shift → open it: "Easypaisa Rs … · TX10007 Not checked yet"', async () => {
    const { data } = await flowsDesk();
    await open('T7');
    await press('-');
    for (const k of 'TX10007') await press(k);
    await press('Enter');
    await flush(12);
    const paid = data.internals().find({ seating_id: 'seat-T7' })!;
    expect(paid.closed).toBe(true);
    const pay = paid.payments.find((x) => x.mode_id === 'easypaisa')!;
    data.toVerify = async () => ({ ok: true, data: { data: [{ payment_id: pay.payment_id, bill_id: paid.bill_id, identifier: 'T7', mode_id: 'easypaisa', mode_name: 'Easypaisa', wallet: 'easypaisa', amount_minor: pay.amount_minor, reference: 'TX10007', taken_by_name: 'Sana', recorded_at: NOW, state: 'unverified', by_name: null, at: null }], next_cursor: null } });
    await openPaidRow([...(await data.billsToday({ state: 'paid', shift: 'mine' }).then((r) => (r.ok ? r.data.data : [])))].findIndex((x) => x.bill_id === paid.bill_id));
    await flush(6);
    const line = $(`[data-paid-pay="${pay.payment_id}"]`)!.textContent!;
    expect(line).toContain('TX10007');
    expect(line).toContain('Not checked yet');
  });
});
