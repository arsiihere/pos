import { aBranchConfig } from '@pos/events/testing';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { mount } from '../../../../../../test/dom';
import { setLanguage } from '../../../../../i18n';
import { EMPTY_CART } from '../../order-screen/cart';
import { SendDialog } from '../../send/SendDialog';

// 12 v1.4 §8 "Send → D12" (frame OrderSent "Sent: number, name, door time"): the delivery's sent card shows the hub's
// D-label, the customer's name and the door time; an address that was not saved (5 already) says so (§8 row).

const result = (address_saved: boolean) => ({
  order_id: 'O1',
  token: 40,
  groups: [],
  lines: [],
  ready_at_ms: null,
  delivery: { token_label: 'D40', charge_minor: 10_000, promised_at: Date.UTC(2026, 11, 20, 14, 7), address_saved },
});

describe('[12 v1.4 §8] the delivery sent card', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });
  it('D40 sent · Sara · at the door by 2:07 PM; New delivery and Done', () => {
    setLanguage('en');
    const m = mount();
    const cart = { ...EMPTY_CART, delivery: { pay_plan: 'cod' as const, customer_name: 'Sara', address: { kind: 'new' as const, text: 'x', save: false } } };
    act(() =>
      m.render(<SendDialog view={{ kind: 'sent', result: result(true), cart, updated: null, zone_empty: [] }} config={aBranchConfig()} order_type="delivery" utcOffsetMs={0} title={null} sheet={false} onDone={() => {}} onNew={() => {}} />),
    );
    const text = document.body.textContent ?? '';
    expect(text).toContain('D40 sent');
    expect(text).toContain('Sara · At the door by 2:07 PM');
    expect([...document.body.querySelectorAll('button')].map((b) => b.textContent)).toEqual(expect.arrayContaining(['New delivery']));
    expect(text).not.toContain('Address not saved');
    m.unmount();
  });
  it('an address asked to be saved but not saved says "Address not saved — 5 already, ask a manager"', () => {
    const m = mount();
    const cart = { ...EMPTY_CART, delivery: { pay_plan: 'cod' as const, address: { kind: 'new' as const, text: 'x', save: true } } };
    act(() =>
      m.render(<SendDialog view={{ kind: 'sent', result: result(false), cart, updated: null, zone_empty: [] }} config={aBranchConfig()} order_type="delivery" utcOffsetMs={0} title={null} sheet={false} onDone={() => {}} onNew={() => {}} />),
    );
    expect(document.body.textContent).toContain('Address not saved — 5 already, ask a manager');
    m.unmount();
  });
});
