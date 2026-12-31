import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { en } from '../../i18n/en';
import { ur } from '../../i18n/ur';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { createLiveBus } from '../staff/shell/live';
import { createPermissions } from '../staff/shell/permissions';
import { createToastBus } from '../staff/shell/toast';
import { DeskScreen } from './DeskScreen';
import { createFlowsFixture, type FlowsFixtureDesk } from './testing/flows-fake';

// ⚠️ 05 v1.0.105 PC-1 – PC-3 (02q QA P1-4, MAJOR, money): a bill with a dish not weighed took the cash (AddPayment), the
// close was refused, and the desk said "Not paid — nothing was taken · Can't close yet: {reasons}" and offered the whole
// sum as change. The desk reads the bill's blocks before the money, says the money is in when it is, and closes the
// bill with no second payment.

const NOW = Date.UTC(2026, 11, 29, 7, 30);
const PKT = 5 * 3_600_000;
const T7 = 'bill-seat-T7';
const EMPTY = {};
let m: Mounted;
let clock = NOW;
let live: (() => void) | null = null;
beforeEach(() => {
  m = mount();
  clock = NOW;
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const pay$ = () => $('.dk-pay')?.textContent ?? '';
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await flush(8);
};
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(8);
  clock += 700; // past the 600 ms key lock
};
const show = async (data: FlowsFixtureDesk) => {
  // the buyer form (05 v1.0.114 BD-1) reads the shell
  const shell = {
    api: {},
    live: createLiveBus(),
    toasts: createToastBus(),
    permissions: createPermissions({} as never),
    config: { config: () => null, snapshot: () => EMPTY, subscribe: () => () => undefined },
    clock: { nowMs: () => clock, utcOffsetMs: PKT },
    online: true,
  } as unknown as Shell;
  m.render(
    <ShellContext.Provider value={shell}>
      <DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" subscribeLive={(cb) => ((live = cb), () => undefined)} />
    </ShellContext.Provider>,
  );
  await flush(8);
};
const desk = async () => {
  const data = createFlowsFixture({ scenario: 'normal', now: NOW, flows: 'none' });
  await show(data);
  return data;
};
const count = (d: FlowsFixtureDesk, type: string) => d.sent().filter((x) => x.type === type).length;
/** the desk reads a blocked bill again every 2 s */
const wait = async (ms: number) => {
  await act(async () => void (await new Promise((r) => setTimeout(r, ms))));
  await flush(8);
};
/** the block comes between AddPayment and CloseSplit; the cash is `note` (0 = Exact, 1 = the first note above it) */
const blockedAfterTheMoney = async (d: FlowsFixtureDesk, reason: 'void_pending' | 'weight_pending' | 'tax_unresolved', note = 0) => {
  const real = d.addPayment.bind(d);
  d.addPayment = async (p) => {
    const r = await real(p);
    if (p.direction === 'in') d.setBlock(T7, reason);
    return r;
  };
  await open('T7');
  await press('/');
  m.click($$('.tk-notes button')[note]);
  await flush(4);
  m.click($('.dk-paid'));
  await flush(16);
};

describe('[05 v1.0.105 PC-1] before the money', () => {
  it.each([
    ['weight_pending', 'needs a weight: Chicken Karahi · Full'],
    ['void_pending', 'waiting for void approval: Chicken Karahi · Full'],
    ['tax_unresolved', 'Tax is not set for Chicken Karahi · Full'],
  ] as const)('%s: no method, no mixed payment, and the pay column says why', async (reason, words) => {
    const d = await desk();
    d.setBlock(T7, reason);
    await open('T7');
    expect(pay$()).toContain(words);
    expect(pay$()).not.toMatch(/[{}]/);
    await press('/');
    await press('Enter');
    m.click($$('.dk-pay button').find((b) => b.textContent?.includes('Part cash')));
    await flush(6);
    expect($('.tk-notes')).toBeNull();
    expect(count(d, 'AddPayment')).toBe(0);
  });

  it('the block comes while the cash panel is open: Paid sends nothing; it clears by itself and then pays as before', async () => {
    const d = await desk();
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]);
    clock += 4_000; // past this desk's own change
    d.setBlock(T7, 'weight_pending');
    act(() => live?.());
    await wait(150); // one re-read per burst (CR-3)
    await flush(12);
    m.click($('.dk-paid'));
    await flush(12);
    expect(count(d, 'AddPayment')).toBe(0);
    expect(pay$()).toContain('needs a weight: Chicken Karahi · Full');
    d.setBlock(T7, null);
    for (let i = 0; i < 16 && pay$().includes('a weight'); i++) await wait(500); // no frame: a blocked bill is read again by itself
    expect(pay$()).not.toContain('a weight');
    m.click($('.dk-paid'));
    await flush(16);
    expect(count(d, 'AddPayment')).toBe(1);
    expect(d.internals().bills.get('seat-T7')!.closed).toBe(true);
  }, 15_000);
});

// QA M-6: a void asked while Cash is chosen. No frame of a request reaches the cash desk (the hub sends none of 01d's
// events to it), so the open bill did not hear of it and Paid took the money
describe('[05 v1.0.110 PC-8] the block comes with no word to this counter', () => {
  it.each(['void_pending', 'weight_pending', 'tax_unresolved'] as const)('%s: Paid reads the bill first and sends nothing', async (reason) => {
    const d = await desk();
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    d.setBlock(T7, reason);
    m.click($('.dk-paid'));
    await flush(16);
    expect(count(d, 'AddPayment')).toBe(0);
    expect(pay$()).toContain('Chicken Karahi · Full');
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    d.setBlock(T7, null);
    await wait(2_300);
    m.click($('.dk-paid'));
    await flush(16);
    expect(count(d, 'AddPayment')).toBe(1);
  }, 15_000);

  it('nobody presses Paid: the open pay panel says it within a few seconds', async () => {
    const d = await desk();
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    d.setBlock(T7, 'void_pending');
    for (let i = 0; i < 5 && !pay$().includes('waiting for void approval'); i++) {
      clock += 1_000;
      await wait(1_050);
    }
    expect(pay$()).toContain('waiting for void approval: Chicken Karahi · Full');
    expect(count(d, 'AddPayment')).toBe(0);
  }, 15_000);
});

// QA, small batch: the slip said the old amount, a void made the bill smaller, and Final bill was green with the old code
describe('[05 v1.0.110 PC-10] the amount due changes under a typed code', () => {
  const type = async (text: string) => {
    for (const k of text) await press(k);
  };
  const kheer = (d: FlowsFixtureDesk) => d.internals().bills.get('seat-T7') !== undefined && d.internals().find({ seating_id: 'seat-T7' })!.lines.push([1, 'Kheer', 500]);
  const heard = async () => {
    clock += 4_000; // past this desk's own change
    act(() => live?.());
    await wait(150);
    await flush(12);
  };
  it.each([
    ['*', 'QA1234', /Rs 5,996 → Rs [\d,]+/],
    ['-', 'TID7041', /Rs 5,996 → Rs [\d,]+/],
  ])('method %s: the code goes, Final bill is dead, the panel says the two amounts; the code typed again pays', async (key, typed, said) => {
    const d = await desk();
    await open('T7');
    await press(key);
    await type(typed);
    expect($('.dk-paid')!.getAttribute('aria-disabled')).not.toBe('true');
    kheer(d);
    await heard();
    expect(pay$()).toMatch(said);
    expect(pay$()).not.toContain(typed);
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    await press('Enter');
    await flush(12);
    expect(count(d, 'AddPayment')).toBe(0);
    await type(typed);
    await press('Enter');
    await flush(16);
    expect(count(d, 'AddPayment')).toBe(1);
  });

  it('a bill read again with the same amount empties nothing', async () => {
    await desk();
    await open('T7');
    await press('*');
    await type('QA1234');
    await heard();
    expect($('.dk-paid')!.getAttribute('aria-disabled')).not.toBe('true');
    expect(pay$()).not.toContain('The bill changed');
  });

  it('no word came: the hub refuses the old amount, and the code goes then', async () => {
    const d = await desk();
    await open('T7');
    await press('*');
    await type('QA1234');
    kheer(d);
    await press('Enter');
    await flush(20);
    expect(d.internals().bills.get('seat-T7')!.payments).toHaveLength(0);
    expect(pay$()).not.toContain('QA1234');
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('Urdu: its own words', async () => {
    const d = await desk();
    setLanguage('ur');
    await show(d);
    await open('T7');
    await press('*');
    await type('QA1234');
    kheer(d);
    await heard();
    expect(pay$()).toContain('بل بدل گیا');
    expect(pay$()).not.toContain('QA1234');
  });
});

describe('[05 v1.0.105 PC-2] after the money', () => {
  it.each([
    ['weight_pending', 'needs a weight: Chicken Karahi · Full'],
    ['void_pending', 'waiting for void approval: Chicken Karahi · Full'],
    ['tax_unresolved', 'Tax is not set for Chicken Karahi · Full'],
  ] as const)('%s: "Rs 6,624 is taken", the reason in words, no amount box, no change', async (reason, words) => {
    const d = await desk();
    await blockedAfterTheMoney(d, reason);
    expect(pay$()).toContain("Rs 6,624 is taken. The bill can't close yet: ");
    expect(pay$()).toContain(words);
    expect(pay$()).not.toContain('nothing was taken');
    expect(pay$()).not.toContain('Nothing left to pay');
    expect(pay$()).not.toMatch(/[{}]/);
    expect($('.tk-tendered')).toBeNull();
    expect($('[data-taken-change]')).toBeNull();
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('Urdu: its own words, no raw placeholder', async () => {
    const d = await desk();
    setLanguage('ur');
    await show(d);
    await blockedAfterTheMoney(d, 'weight_pending');
    expect($('[data-taken]')!.textContent).toMatch(/6,624/);
    expect($('[data-taken]')!.textContent).toMatch(/[\u0600-\u06FF]/);
    expect($('[data-taken]')!.textContent).not.toMatch(/[{}]|is taken/);
  });

  it('"Not paid — nothing was taken" stays for a payment that was not written', async () => {
    const d = await desk();
    d.addPayment = async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'BUSINESS_DAY_NOT_OPEN', details: {} } });
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    m.click($('.dk-paid'));
    await flush(12);
    expect(pay$()).toContain('nothing was taken');
  });
});

describe('[05 v1.0.105 PC-3] finishing it', () => {
  it('the block gone: one button closes it, one AddPayment in all, the change said once', async () => {
    const d = await desk();
    await blockedAfterTheMoney(d, 'weight_pending', 1);
    const first = d.sent().find((x) => x.type === 'AddPayment')!.payload as { tendered_minor: number; amount_minor: number };
    const change = first.tendered_minor - first.amount_minor;
    expect(change).toBeGreaterThan(0);
    const said = `Rs ${(change / 100).toLocaleString('en-US')}`;
    expect($('[data-taken-change]')!.textContent).toContain(said);
    d.setBlock(T7, null);
    await wait(2_300);
    expect($('[data-taken]')).toBeNull();
    expect(pay$()).toContain('Nothing left to pay');
    m.click($('.dk-paid'));
    await flush(16);
    expect(d.internals().bills.get('seat-T7')!.closed).toBe(true);
    expect(count(d, 'AddPayment')).toBe(1);
    expect(d.internals().bills.get('seat-T7')!.payments.map((x) => x.amount_minor)).toEqual([662_400]);
    expect(pay$()).not.toContain(said); // the done screen does not ask for the change again
  }, 15_000);

  it('left, opened again, and at another counter: still nothing to pay, one close, no second AddPayment', async () => {
    const d = await desk();
    await blockedAfterTheMoney(d, 'weight_pending');
    await open('T9');
    await open('T7');
    expect(pay$()).toContain('needs a weight: Chicken Karahi · Full');
    expect($('.tk-notes')).toBeNull();
    d.setBlock(T7, null);
    d.setHold(T7, null);
    m.unmount(); // the other counter: a desk that knows nothing of the payment
    m = mount();
    await show(d);
    await open('T7');
    expect(pay$()).toContain('Nothing left to pay');
    m.click($('.dk-paid'));
    await flush(16);
    expect(d.internals().bills.get('seat-T7')!.closed).toBe(true);
    expect(count(d, 'AddPayment')).toBe(1);
  });
});

// QA line B, M-2 (MAJOR, money): Sana's own payment closed the bill at Imran's counter; her desk told her to cancel the charge
describe('[05 v1.0.108 PC-7] closed at another counter', () => {
  const byImran = async (d: FlowsFixtureDesk) => {
    const real = d.bill.bind(d);
    d.bill = async (r) => {
      const v = await real(r);
      return v.ok && v.data.state === 'closed' ? { ...v, data: { ...v.data, closed_by: { by_staff_name: 'Imran', at: NOW, device_name: 'Counter 2' } } } : v;
    };
    d.internals().bills.get('seat-T7')!.closed = true;
    d.setBlock(T7, null);
    clock += 4_000;
    act(() => live?.());
    for (let i = 0; i < 8 && $('[data-paid-elsewhere]') === null; i++) await wait(500);
  };

  it.each(['en', 'ur'] as const)('with my money on it (%s): it is on the bill, nothing is cancelled or given back', async (lang) => {
    const d = await desk();
    await blockedAfterTheMoney(d, 'void_pending');
    setLanguage(lang);
    await byImran(d);
    const said = $('[data-paid-elsewhere]')!.textContent!;
    expect(said).toContain('Imran');
    expect(said).toContain('6,624');
    expect(said).not.toMatch(/[{}]|cancel|منسوخ/);
    if (lang === 'en') expect(said).toContain('do not give it back');
  });

  it("with another person's money only: a charge made here is to be cancelled, as before", async () => {
    const d = await desk();
    await blockedAfterTheMoney(d, 'void_pending');
    for (const x of d.internals().bills.get('seat-T7')!.payments) x.taken_by_staff_id = 'staff-other';
    await byImran(d);
    expect($('[data-paid-elsewhere]')!.textContent).toContain('cancel that charge now');
  });
});

// ⚠️ 05 §3.5 (7), H17-1, D-14 (02q QA P1-23, MAJOR, money): the void asked before Paid is approved after the money, so
// the bill costs less than what is in. The desk said "How are they paying?", "Already paid −Rs 49" and "−Rs 146 still to
// take on split 1"; nothing told the cashier to give Rs 146 back.
describe('[05 §3.5 (7), D-14] the bill costs less than the money already taken', () => {
  const voided = (d: FlowsFixtureDesk) => void d.internals().bills.get('seat-T7')!.lines.shift();
  /** Rs 6,624 in; the void is approved: the bill costs less now */
  const overpaid = async (d: FlowsFixtureDesk, note = 0) => {
    await blockedAfterTheMoney(d, 'void_pending', note);
    voided(d);
    d.setBlock(T7, null);
    act(() => live?.());
    for (let i = 0; i < 8 && $('.dk-pay [data-refund-mode]') === null; i++) await wait(500);
  };
  const refund = async (d: FlowsFixtureDesk): Promise<number> => {
    const b = await d.bill({ seating_id: 'seat-T7' });
    return b.ok ? 662_400 - b.data.splits[0]!.totals.cash.total_minor : 0;
  };
  const rs = (minor: number) => `Rs ${(minor / 100).toLocaleString('en-US')}`;

  it('says how much goes back; nothing goes before a mode is picked; written once, then the bill closes with no second payment in', async () => {
    const d = await desk();
    await overpaid(d);
    const back = await refund(d);
    expect(back).toBeGreaterThan(0);
    expect(pay$()).toContain(`Give back${rs(back)}`);
    expect(pay$()).not.toContain('still to take');
    expect(pay$()).not.toContain('How are they paying');
    m.click($('.dk-paid'));
    await flush(8);
    expect(count(d, 'AddPayment')).toBe(1);

    m.click($('.dk-pay [data-refund-mode="cash"]'));
    await flush(4);
    m.click($('.dk-paid'));
    await flush(16);
    const b = d.internals().bills.get('seat-T7')!;
    expect(b.payments.map((x) => [x.direction, x.amount_minor])).toEqual([
      ['in', 662_400],
      ['out', back],
    ]);
    expect(pay$()).toContain('Nothing left to pay');
    m.click($('.dk-paid'));
    await flush(16);
    expect(b.closed).toBe(true);
    expect(b.payments).toHaveLength(2);
  }, 15_000);

  // 02q QA P1-32 (MAJOR, money): Remove took the Rs 597 away and left the Rs 548 given back: the desk asked Rs 597 for Rs 49
  // 02q QA P2-4 (MAJOR, money): the give-back itself, typed by mistake, had no button on any screen of the cashier (PC-5, DG-5)
  it('once money was given back the money that came in is locked and the list says why; the give-back itself goes with a manager', async () => {
    const d = await desk();
    await overpaid(d);
    const back = await refund(d);
    m.click($('.dk-pay [data-refund-mode="cash"]'));
    await flush(4);
    m.click($('.dk-paid'));
    await flush(16);
    for (const again of [false, true]) {
      if (again) {
        await open('T9');
        await open('T7');
      }
      expect($$('[data-payment]')).toHaveLength(2);
      expect($$('[data-payment]:not([data-given-back]) button')).toHaveLength(0);
      expect($$('[data-given-back] button').map((x) => x.textContent)).toEqual(['Ask a manager to change it']); // the taker's own too: never one tap
      expect($('[data-given-back]')?.textContent).toContain(`Given back`);
      expect($('[data-given-back]')?.textContent).toContain(rs(back));
      expect(pay$()).toContain("can't be removed");
      expect(pay$()).toContain('Nothing left to pay');
    }
    // the manager says yes: Rs … is due back again, and the payment is free
    const b = d.internals().bills.get('seat-T7')!;
    const out = b.payments.find((x) => x.direction === 'out')!;
    const asked: unknown[] = [];
    d.removePayment = async (x) => {
      asked.push(x);
      b.payments.splice(b.payments.indexOf(out), 1);
      return { ok: true, data: { payment_id: x.payment_id, pending: { alert_id: 'A-1' } } } as never;
    };
    m.click($('[data-given-back] button'));
    await flush(4);
    expect($('[data-rm-sub]')?.textContent).toContain(`Given back · Cash · ${rs(back)}`);
    expect($('[data-rm-sub]')?.textContent).not.toContain('taken by');
    m.click($('[data-rm-reason="wrong_amount"]'));
    await flush(16);
    expect(asked).toEqual([{ payment_id: out.payment_id, reason_code: 'wrong_amount' }]);
    expect(pay$()).toContain(`Give back${rs(back)}`);
    expect($$('[data-given-back]')).toHaveLength(0);
    expect($$('[data-payment] button')).toHaveLength(1);
  }, 15_000);

  it('[02q QA P1-33] paid by card: the new total is the card total, and the list says Give back, never a minus', async () => {
    const d = await desk();
    await blockedAfterTheMoney(d, 'void_pending');
    voided(d);
    d.internals().bills.get('seat-T7')!.payments[0]!.mode_id = 'card';
    d.setBlock(T7, null);
    const total = await d.bill({ seating_id: 'seat-T7' });
    const s = total.ok ? total.data.splits[0]!.totals : null;
    expect(s!.digital.total_minor).not.toBe(s!.cash.total_minor);
    await open('T9');
    act(() => live?.());
    await wait(2_500);
    await open('T7');
    expect(pay$()).toContain(rs(s!.digital.total_minor));
    expect(pay$()).not.toContain(rs(s!.cash.total_minor));
    expect($('.dk-paid')?.textContent).not.toContain('print'); // the paper comes with Close bill
    const row = $$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7')!;
    expect(row.querySelector('[data-row-give-back]')).not.toBeNull();
    expect(row.querySelector('.dk-row__r')?.textContent).toContain(rs(662_400 - s!.digital.total_minor));
    expect(row.textContent).not.toMatch(/[-−]\s?Rs|Rs\s?[-−]/);
  }, 15_000);

  it('the change of the first payment is still said beside it', async () => {
    const d = await desk();
    await overpaid(d, 1); // Rs 7,000 for Rs 6,624
    expect($('[data-taken-change]')?.textContent).toContain('Rs 376');
    expect(pay$()).toContain(`Give back${rs(await refund(d))}`);
  }, 15_000);

  it('left and opened again: it still says so', async () => {
    const d = await desk();
    await overpaid(d);
    await open('T9');
    await open('T7');
    expect(pay$()).toContain(`Give back${rs(await refund(d))}`);
  }, 15_000);

  it('approved between the money and the close: "Give back … first", never a minus amount to take', async () => {
    const d = await desk();
    const real = d.addPayment.bind(d);
    d.addPayment = async (p) => {
      const r = await real(p);
      if (p.direction === 'in') voided(d);
      return r;
    };
    d.closeSplit = async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'BILL_BALANCE_DUE', message: '', details: { split_no: 1, balance_minor: -(await refund(d)) } } }) as never;
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    m.click($('.dk-paid'));
    await flush(16);
    expect(pay$()).toContain(`Rs 6,624 is taken. The bill can't close yet: Give back ${rs(await refund(d))} first`);
    expect($('.dk-pay [data-refund-mode]')).not.toBeNull();
  });

  it('[QA P9-43] refused for the buyer: the limit is said as an amount, never the raw "{threshold}"', async () => {
    const d = await desk();
    d.closeSplit = async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'BUYER_ID_REQUIRED', message: '', details: { threshold_minor: 5_000_000, net_minor: 5_100_000, accepted_types: ['CNIC'] } } }) as never;
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    m.click($('.dk-paid'));
    await flush(16);
    expect(pay$()).toContain("The bill can't close yet: This bill is above Rs 50,000: add the buyer details or skip");
    expect(pay$()).not.toContain('{threshold}');
  });

  it.each(['on this counter', 'elsewhere'])('[QA P9-56] the payment is removed %s: "Rs … taken" and "Give change" go with it', async (where) => {
    const d = await desk();
    const real = d.addPayment.bind(d);
    let id = '';
    d.addPayment = async (p) => {
      const r = await real(p);
      if (r.ok) id = r.data.payment_id;
      return r;
    };
    d.closeSplit = async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'BUYER_ID_REQUIRED', message: '', details: { threshold_minor: 500_000 } } }) as never;
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[1]); // Rs 7,000 for Rs 6,624
    await flush(4);
    m.click($('.dk-paid'));
    await flush(16);
    m.click($$('.dlg button').find((b) => b.getAttribute('aria-label') === en['common.close']));
    await flush(4);
    expect($('[data-taken-change]')?.textContent).toContain('Rs 376');
    if (where === 'elsewhere') {
      await d.removePayment({ payment_id: id, reason_code: 'wrong_amount' });
      clock += 4_000;
      act(() => live?.());
      await wait(150);
    } else {
      m.click($$('button').find((b) => /^(Undo|Remove)/.test(b.textContent ?? '')));
      await flush(12);
    }
    expect($('[data-taken-change]')).toBeNull();
    expect($('[data-taken]')).toBeNull();
    expect(pay$()).toContain('6,624');
  });

  it('QA M-4: every reason why a bill cannot close has its Urdu words, with the same places to fill', () => {
    const places = (x: string) => [...x.matchAll(/\{\w+\}/g)].map(String).sort();
    for (const key of Object.keys(en).filter((x) => x.startsWith('billing.blocks.')) as Array<keyof typeof en>) {
      expect(ur[key], key).toBeDefined();
      expect(places(ur[key]!), key).toEqual(places(en[key]));
    }
    expect(ur['errors.BILL_CLOSE_BLOCKED']).toContain('{reasons}');
  });
});
