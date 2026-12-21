import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
  it('record the give-back of an approved return (⚠️ S8: cash from this drawer, `{ return_id }` only) → PrintBillDocument credit_note with the credit’s invoice id → printed (never the AC1-C… ref → 404)', async () => {
    const { data } = await flowsDesk('returned');
    const refunds: unknown[] = [];
    const realRefund = data.recordReturnRefund.bind(data);
    data.recordReturnRefund = async (p) => (refunds.push(p), realRefund(p));
    // the flows fake does not log prints in `sent()`: the print's request and answer are read here
    const prints: Array<{ doc: string; ref_id: string }> = [];
    const answers: Array<{ ok: boolean }> = [];
    const real = data.printBillDocument.bind(data);
    data.printBillDocument = async (p) => {
      prints.push(p);
      const r = await real(p);
      answers.push({ ok: r.ok });
      return r;
    };
    await openPaidRow();
    m.click($('[data-refund-mode="cash"]')); // ⚠️ 05 v1.0.103 D-10 (owner D-10, 2026-12-21): the mode is picked first (no default)
    await flush(4);
    await press('Enter');
    await flush(12);
    expect(refunds).toEqual([{ return_id: 'ret-1', mode_id: 'cash' }]); // ⚠️ 05 v1.0.103 D-10: + the mode picked
    expect(prints).toHaveLength(1);
    expect(prints[0]!.doc).toBe('credit_note');
    expect(prints[0]!.ref_id).toMatch(/^inv-credit-/);
    expect(prints[0]).toMatchObject({ once: true }); // ⚠️ 05 v1.0.54 QA5-50 (R5-50): the give-back never makes a DUPLICATE
    expect(answers).toEqual([{ ok: true }]);
  });
});

// ⚠️ 05 v1.0.76 QA17 NIT 33: "Print credit note … again · DUPLICATE" printed with no word on the screen
describe('[05 v1.0.76 QA17 NIT 33] a credit note printed again says so', () => {
  it('the give-back done, Print credit note again → a toast naming the credit note and DUPLICATE', async () => {
    await flowsDesk('returned');
    await openPaidRow();
    m.click($('[data-refund-mode="cash"]')); // ⚠️ 05 v1.0.103 D-10: the mode is picked first (no default)
    await flush(4);
    await press('Enter');
    await flush(12);
    const btn = $('[data-credit-reprint]')!;
    const ref = btn.getAttribute('data-credit-reprint')!;
    m.click(btn);
    await flush(8);
    expect($('.dk-x-toast')!.textContent!.trim()).toBe(`Credit note ${ref} sent to the printer · DUPLICATE`);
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
    // ⚠️ 05 v1.0.54 QA5-3 (R5-3): with cash picked the footer says what is left in cash (the hub's due), after Already paid
    expect(r.at(-1)![0]).toBe('Left: cashRs 2,039');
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
