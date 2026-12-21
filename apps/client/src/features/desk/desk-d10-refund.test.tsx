import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen } from './DeskScreen';
import { paidByAmounts, ReturnGivePanel, type RefundPick } from './flows/Paid';
import { refundReady, refundRefBox } from './model';
import { FIXTURE_MODES } from './testing/desk-fake';
import { createFlowsFixture } from './testing/flows-fake';

// ⚠️ 05 v1.0.103 row D-10 (owner D-10, 2026-12-21; replaces owner ruling R-1 and 05 v1.0.50 S8's cash only; QA R3-08):
// the give-back shows how the bill was paid ("Paid by Card · Rs 1,040"), the cashier picks the refund mode (none picked
// by default), a card refund asks for the card machine's code like a card payment; RecordReturnRefund carries the mode.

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
const type = async (input: HTMLInputElement, value: string) => {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush(2);
};

const card = FIXTURE_MODES.find((x) => x.mode_id === 'card')!;
const cash = FIXTURE_MODES.find((x) => x.mode_id === 'cash')!;
const wallet = FIXTURE_MODES.find((x) => x.mode_id === 'easypaisa')!;
const pay = (mode_id: string, amount_minor: number, direction: 'in' | 'out' = 'in') => ({ payment_id: `p-${mode_id}-${amount_minor}`, mode_id, mode_name: mode_id, direction, amount_minor });
const billOf = (payments: unknown[]) => ({ splits: [{ payments }], lines: [{ order_item_id: 'L1', name: 'Karahi', units: 1, returned_units: 1 }], returns: [] }) as unknown as Parameters<typeof ReturnGivePanel>[0]['bill'];
const ret = { return_id: 'r1', credit_invoice_ref: 'C000001', credit_minor: 104_000, refunds: [], refunded: false, at: NOW, lines: [{ order_item_id: 'L1', units: 1 }] } as unknown as Parameters<typeof ReturnGivePanel>[0]['ret'];

describe('[05 v1.0.103 D-10 (1)] the give-back says how the bill was paid', () => {
  it('"Paid by Card · Rs 1,040"; a mixed bill lists each mode once with its money; a refund out is not counted; nothing in → null', () => {
    expect(paidByAmounts(billOf([pay('card', 104_000)]), FIXTURE_MODES)).toBe('Paid by Card · Rs 1,040');
    expect(paidByAmounts(billOf([pay('cash', 50_000), pay('card', 20_000), pay('cash', 10_000), pay('cash', 5_000, 'out')]), FIXTURE_MODES)).toBe('Paid by Cash · Rs 600 + Card · Rs 200');
    expect(paidByAmounts(billOf([]), FIXTURE_MODES)).toBeNull();
  });
});

describe('[05 v1.0.103 D-10 (2), (4)] the refund mode is picked (no default); a card asks the machine code', () => {
  it('model: the reference box by mode — card code, wallet reference, cash none; ready only with a mode and a good code', () => {
    expect([refundRefBox(cash), refundRefBox(card), refundRefBox(wallet)]).toEqual([null, 'card', 'ref']);
    expect(refundReady(null, '')).toBe(false);
    expect(refundReady(cash, '')).toBe(true);
    expect(refundReady(card, '')).toBe(false);
    expect(refundReady(card, 'AB1')).toBe(false);
    expect(refundReady(card, 'ab12cd')).toBe(true);
    expect(refundReady(wallet, ' ')).toBe(false);
    expect(refundReady(wallet, 'TID 778899')).toBe(true);
  });

  it('panel: every active mode as a chip, none pressed; Gave back disabled until picked; Card shows the machine-code box and stays disabled until the code is right', async () => {
    const gave: number[] = [];
    let pick: RefundPick = { modes: FIXTURE_MODES, mode_id: null, reference: '', onPick: () => undefined, onReference: () => undefined };
    const draw = () => m.render(<ReturnGivePanel bill={billOf([pay('card', 104_000)])} ret={ret} clock={() => '2:04 PM'} busy={false} err={null} onGive={() => gave.push(1)} refund={pick} />);
    draw();
    await flush(2);
    expect($('[data-paid-by]')!.textContent).toBe('Paid by Card · Rs 1,040');
    expect($$('[data-refund-mode]').map((b) => b.getAttribute('data-refund-mode'))).toEqual(FIXTURE_MODES.map((x) => x.mode_id));
    expect($$('[data-refund-mode][aria-pressed="true"]')).toHaveLength(0);
    expect($('[data-refund-pick]')!.textContent).toBe('Pick how the money goes back');
    expect($('[data-refund]')).toBeNull();
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    act(() => $('.dk-paid')!.click());
    expect(gave).toEqual([]);

    pick = { ...pick, mode_id: 'card' };
    draw();
    await flush(2);
    expect($('[data-refund-mode="card"]')!.getAttribute('aria-pressed')).toBe('true');
    expect($('[data-refund="card"] b')!.textContent).toBe('Card Rs 1,040');
    expect($('input[data-refund-ref="card"]')).not.toBeNull();
    expect($('[data-refund="card"] label span')!.textContent).toBe('Approval code from the slip');
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    pick = { ...pick, reference: 'AB1' };
    draw();
    await flush(2);
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    pick = { ...pick, reference: 'AB12CD' };
    draw();
    await flush(2);
    expect($('.dk-paid')!.hasAttribute('aria-disabled')).toBe(false);
    act(() => $('.dk-paid')!.click());
    expect(gave).toEqual([1]);

    pick = { ...pick, mode_id: 'cash', reference: '' };
    draw();
    await flush(2);
    expect($('[data-refund="cash"] b')!.textContent).toBe('Cash Rs 1,040');
    expect($('input[data-refund-ref]')).toBeNull();
  });
});

describe('[05 v1.0.103 D-10 (2) – (5)] the desk gives the return back by the mode picked', () => {
  const openReturned = async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'returned' });
    const sent: unknown[] = [];
    const real = data.recordReturnRefund.bind(data);
    data.recordReturnRefund = async (p) => (sent.push(p), real(p));
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    act(() => m.button('Paid · my shift', $('.dk-seg')!).click());
    await flush(8);
    act(() => $$('.dk-list .dk-row')[0]!.click());
    await flush(10);
    clock += 700; // past the 600 ms key lock
    return { data, sent };
  };

  it('nothing picked: Enter and Gave back send nothing; Card → the code box; a bad code sends nothing; the right code → { return_id, mode_id: card, reference }', async () => {
    const { sent } = await openReturned();
    expect($('[data-paid-by]')!.textContent).toBe('Paid by Cash · Rs 6,624');
    expect($$('[data-refund-mode][aria-pressed="true"]')).toHaveLength(0);
    await press('Enter');
    act(() => $('.dk-paid')!.click());
    await flush(6);
    expect(sent).toEqual([]);
    act(() => $('[data-refund-mode="card"]')!.click());
    await flush(4);
    const code = $('input[data-refund-ref="card"]') as HTMLInputElement;
    await type(code, 'AB1');
    act(() => $('.dk-paid')!.click());
    await flush(6);
    expect(sent).toEqual([]);
    await type(code, 'ab12cd');
    act(() => $('.dk-paid')!.click());
    await flush(12);
    expect(sent).toEqual([{ return_id: 'ret-1', mode_id: 'card', reference: 'ab12cd' }]);
  });

  it('Cash picked → Enter gives it back: { return_id, mode_id: cash } (no reference)', async () => {
    const { sent } = await openReturned();
    act(() => $('[data-refund-mode="cash"]')!.click());
    await flush(4);
    expect($$('.dk-pay [data-refund]').map((x) => x.querySelector('b')!.textContent)).toEqual(['Cash Rs 1,682']);
    await press('Enter');
    await flush(12);
    expect(sent).toEqual([{ return_id: 'ret-1', mode_id: 'cash' }]);
  });

  it('a wallet picked asks its reference: { return_id, mode_id: easypaisa, reference }', async () => {
    const { sent } = await openReturned();
    act(() => $('[data-refund-mode="easypaisa"]')!.click());
    await flush(4);
    act(() => $('.dk-paid')!.click());
    await flush(6);
    expect(sent).toEqual([]);
    await type($('input[data-refund-ref="ref"]') as HTMLInputElement, 'TID778899');
    act(() => $('.dk-paid')!.click());
    await flush(12);
    expect(sent).toEqual([{ return_id: 'ret-1', mode_id: 'easypaisa', reference: 'TID778899' }]);
  });
});
