import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import type { AddPaymentPayload } from './data/types';
import { DeskScreen } from './DeskScreen';
import { createFlowsFixture, type FlowsFixtureDesk } from './testing/flows-fake';

// ⚠️ 05 v1.0.103 row D-14 (owner D-14, 2026-12-21, follows D-10; QA R3-08): a reopened bill that now costs less gives the
// difference back by ANY active mode the cashier picks — D-10's pieces on the ReopenGiveBack panel: how the bill was
// paid, a chip per mode with nothing picked (Gave back / Enter do nothing), a card's machine code; AddPayment out carries
// the picked mode, its refund due and the code.

const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT
const PKT = 5 * 3_600_000;

let m: Mounted;
let clock = NOW;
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
const txt = (sel: string) => $(sel)?.textContent ?? '';
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await flush(6);
};
const type = async (input: HTMLInputElement, value: string) => {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush(2);
};

/** The flows fixture's T7 (Rs 6,624 paid in cash) reopened and a Paye taken off: Rs 4,942 now, Rs 1,682 to give back. */
async function reopenedT7(): Promise<{ fx: FlowsFixtureDesk; outs: AddPaymentPayload[] }> {
  const fx = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'reopened' });
  const outs: AddPaymentPayload[] = [];
  const add = fx.addPayment.bind(fx);
  fx.addPayment = async (p) => {
    if (p.direction === 'out') outs.push(p);
    return add(p);
  };
  m.render(<DeskScreen data={fx} flows={fx} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" subscribeLive={() => () => undefined} />);
  await flush(8);
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7'));
  await flush(6);
  clock += 700; // past the 600 ms key lock
  return { fx, outs };
}
const pick = async (mode_id: string) => {
  m.click($(`[data-refund-mode="${mode_id}"]`));
  await flush(4);
};

describe('[05 v1.0.103 D-14] the reopened bill gives the difference back by the mode the cashier picks', () => {
  it('shows how the bill was paid and a chip per active mode, none pressed; Gave back and Enter do nothing until a mode is picked', async () => {
    const { outs } = await reopenedT7();
    expect(txt('.dk-pay .tk-banner')).toBe('New total Rs 4,942 · already paid Rs 6,624');
    expect(txt('.dk-pay .tk-change--short')).toBe('Give backRs 1,682');
    expect(txt('.dk-pay [data-paid-by]')).toBe('Paid by Cash · Rs 6,624');
    expect($$('.dk-pay [data-refund-mode]').map((b) => [b.dataset['refundMode'], b.getAttribute('aria-pressed')])).toEqual([
      ['cash', 'false'],
      ['card', 'false'],
      ['easypaisa', 'false'],
      ['jazzcash', 'false'],
      ['bank_raast', 'false'],
    ]);
    expect($('.dk-pay [data-refund-pick]')).not.toBeNull();
    expect($('.dk-pay .dk-give')).toBeNull(); // no notes before Cash is picked
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    m.click($('.dk-paid'));
    await flush(8);
    await press('Enter');
    expect(outs).toEqual([]);
  });

  it('BY CARD (the bill was paid in cash): the machine code is asked; a bad code gives nothing back; a good one sends the card out with its refund due and the code', async () => {
    const { outs } = await reopenedT7();
    await pick('card');
    expect($('[data-refund-mode="card"]')!.getAttribute('aria-pressed')).toBe('true');
    expect($('.dk-pay .dk-give')).toBeNull(); // no notes for a card
    const code = $('[data-refund-ref="card"]') as HTMLInputElement;
    expect(code).not.toBeNull();
    await type(code, 'AB1');
    expect(code.getAttribute('aria-invalid')).toBe('true');
    m.click($('.dk-paid'));
    await flush(8);
    expect(outs).toEqual([]);
    await type(code, 'ab12cd');
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBeNull();
    m.click($('.dk-paid'));
    await flush(12);
    expect(outs).toEqual([expect.objectContaining({ mode_id: 'card', direction: 'out', amount_minor: 168_200, expected_due_minor: 168_200, reference: 'ab12cd' })]);
    expect($$('.dk-row .dk-id').map((x) => x.textContent)).not.toContain('T7');
  });

  it('IN CASH: the notes to give, no code box; Enter gives it back (mode cash, no reference)', async () => {
    const { outs } = await reopenedT7();
    await pick('cash');
    expect(txt('.dk-pay .dk-give')).toBe('Give: 1 × 1,0001 × 5001 × 1001 × 501 × 201 × 101 × 2');
    expect($('[data-refund-ref]')).toBeNull();
    await press('Enter');
    await flush(8);
    expect(outs).toHaveLength(1);
    expect(outs[0]).toMatchObject({ mode_id: 'cash', direction: 'out', amount_minor: 168_200, expected_due_minor: 168_200 });
    expect(outs[0]).not.toHaveProperty('reference');
  });

  it('a wallet asks its transaction id: blank gives nothing back; typed, it goes with the wallet', async () => {
    const { outs } = await reopenedT7();
    await pick('easypaisa');
    const ref = $('[data-refund-ref="ref"]') as HTMLInputElement;
    expect(ref).not.toBeNull();
    m.click($('.dk-paid'));
    await flush(8);
    expect(outs).toEqual([]);
    await type(ref, 'TX-778899');
    m.click($('.dk-paid'));
    await flush(12);
    expect(outs).toEqual([expect.objectContaining({ mode_id: 'easypaisa', amount_minor: 168_200, reference: 'TX-778899' })]);
  });
});
