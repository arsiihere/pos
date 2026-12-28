import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen } from './DeskScreen';
import { createFlowsFixture, type FlowsFixtureDesk } from './testing/flows-fake';

// ⚠️ 05 v1.0.105 PC-1 – PC-3 (02q QA P1-4, MAJOR, money): a bill with a dish not weighed took the cash (AddPayment), the
// close was refused, and the desk said "Not paid — nothing was taken · Can't close yet: {reasons}" and offered the whole
// sum as change. The desk reads the bill's blocks before the money, says the money is in when it is, and closes the
// bill with no second payment.

const NOW = Date.UTC(2026, 11, 29, 7, 30);
const PKT = 5 * 3_600_000;
const T7 = 'bill-seat-T7';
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
  m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" subscribeLive={(cb) => ((live = cb), () => undefined)} />);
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
    d.setBlock(T7, reason);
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
