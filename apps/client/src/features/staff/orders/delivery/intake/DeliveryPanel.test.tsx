import type { CustomerCard } from '@pos/domain';
import type { SnapshotDelivery } from '@pos/events';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { mount } from '../../../../../../test/dom';
import { setLanguage } from '../../../../../i18n';
import type { CartDelivery } from '../shared/intake-model';
import { DeliveryPanel, type CardState, type DeliveryPanelProps } from './DeliveryPanel';

// 12 v1.4 §8 "Delivery — New order" (frames OrderNew, OrderRegular, OrderNewCustomer, OrderPayFirst, OrderPermitWait,
// OrderMasked): phone → card; saved-address picker or New + Save for next time; COD pre-selected; a blacklisted number
// pays first unless a manager allowed cash once; the charge preview and the area minimum.

const CFG: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 25_000,
  float_max_minor: 200_000,
  areas: [
    { area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: 100_000, is_active: true, sort: 0 },
    { area_id: 'A2', name: 'DHA', travel_ms: 1_800_000, min_order_minor: null, is_active: true, sort: 1 },
    { area_id: 'A9', name: 'Old', travel_ms: 1, min_order_minor: null, is_active: false, sort: 2 },
  ],
  charge_rules: [{ rule_id: 'R1', area_id: 'A1', min_amount_minor: null, max_amount_minor: null, charge_minor: 12_000 }],
  charge_item: { item_id: 'IT_D', name: 'Delivery charge', tax_class_id: 'TC', category_id: 'delivery_charge' },
};

const card = (o: Partial<CustomerCard> = {}): CustomerCard => ({
  customer_id: 'C1',
  contact_visible: true,
  name: 'Daniel',
  phones: [{ phone: '03001234567', is_primary: true, typed_by_you: false }],
  addresses: [{ address_id: 'AD1', label: 'home', area_id: 'A1', area_name: 'Lake City', address_text: 'House 9, Lane 2', landmark: null, last_used_at: 0 }],
  blacklist: { blacklisted: false, open_entries: 0, last_at: null, entries: [] },
  tags: [],
  archived: false,
  ...o,
});

function setup(value: CartDelivery, cardState: CardState, extra: Partial<DeliveryPanelProps> = {}) {
  const m = mount();
  const changes: CartDelivery[] = [];
  const render = (v: CartDelivery) =>
    act(() => m.render(<DeliveryPanel value={v} cfg={CFG} card={cardState} items_minor={60_000} utcOffsetMs={0} dateText={() => '3 Dec'} disabled={false} onChange={(n) => changes.push(n)} {...extra} />));
  render(value);
  const q = <T extends Element>(s: string) => m.container.querySelector<T>(s);
  return { m, changes, q, render };
}

const click = (el: Element | null) => act(() => (el as HTMLElement).click());
const type = (el: HTMLInputElement | null, value: string) =>
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(el!, value);
    el!.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('[12 v1.4 §8] the delivery panel', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('[12 v1.6 (QA) R3-12 (4), R3-07 (6)] a saved address\'s area goes with it: a new number or "New address" leaves no area (no old charge line)', () => {
    const saved: CartDelivery = { pay_plan: 'cod', phone: '03001234567', address: { kind: 'saved', address_id: 'AD1' }, area_id: 'A1' } as CartDelivery;
    const s = setup(saved, { kind: 'card', card: card() });
    type(s.q<HTMLInputElement>('input[name="delivery_phone"]'), '03009999999');
    expect(s.changes.at(-1)).toMatchObject({ phone: '03009999999' });
    expect(s.changes.at(-1)?.area_id).toBeUndefined();
    expect(s.changes.at(-1)?.address).toBeUndefined();
    s.render(saved);
    click([...s.m.container.querySelectorAll<HTMLInputElement>('input[name="delivery_address"]')].find((r) => !r.checked) ?? null);
    expect(s.changes.at(-1)?.address).toMatchObject({ kind: 'new' });
    expect(s.changes.at(-1)?.area_id).toBeUndefined();
    s.m.unmount();
  });

  it('a fresh delivery: "Ask who is calling", COD pressed, nothing to charge yet, phone missing', () => {
    setLanguage('en');
    const { q, m } = setup({ pay_plan: 'cod' }, { kind: 'none' });
    expect(m.container.textContent).toContain('Ask who is calling');
    expect(q('[data-pay-plan] button[aria-pressed="true"]')?.textContent).toBe('Cash at the door');
    expect(q('[data-delivery-charge]')).toBeNull();
    expect(q('[data-delivery-missing]')?.getAttribute('data-delivery-missing')).toBe('phone');
    m.unmount();
  });

  it('typing a new number drops the old caller’s address and permit', () => {
    const { q, changes, m } = setup({ pay_plan: 'cod', phone: '0300', address: { kind: 'saved', address_id: 'AD1' }, permit: { alert_id: 'AL', state: 'approved', waiting_for: [] } }, { kind: 'none' });
    type(q<HTMLInputElement>('input[name="delivery_phone"]'), '03001234567');
    expect(changes.at(-1)).toEqual({ pay_plan: 'cod', phone: '03001234567' });
    m.unmount();
  });

  it('a regular: the name from the card, a saved address picks its area; the charge and the area minimum show', () => {
    const { q, changes, render, m } = setup({ pay_plan: 'cod', phone: '03001234567' }, { kind: 'card', card: card() });
    expect(q('[data-customer-name]')?.textContent).toContain('Daniel');
    click(q('input[name="delivery_address"]'));
    expect(changes.at(-1)).toEqual({ pay_plan: 'cod', phone: '03001234567', address: { kind: 'saved', address_id: 'AD1' }, area_id: 'A1' });
    render(changes.at(-1)!);
    expect(q('[data-delivery-charge]')?.textContent).toBe('DeliveryRs 120');
    expect(q('[data-min-order]')?.textContent).toContain('Lake City: minimum order Rs 1,000 — Rs 400 more');
    expect(q('[data-delivery-missing]')).toBeNull();
    m.unmount();
  });

  it('a saved address whose area is no longer on the list asks for the area', () => {
    const { q, changes, render, m } = setup({ pay_plan: 'cod', phone: '03001234567' }, { kind: 'card', card: card({ addresses: [{ address_id: 'AD9', label: 'home', area_id: 'A9', area_name: 'Old', address_text: 'x', landmark: null, last_used_at: 0 }] }) });
    click(q('input[name="delivery_address"]'));
    expect(changes.at(-1)?.area_id).toBeUndefined();
    render(changes.at(-1)!);
    const opts = [...m.container.querySelectorAll('select[name="delivery_area"] option')].map((o) => o.textContent);
    expect(opts).toEqual(['Choose the area', 'Lake City', 'DHA']); // inactive areas are not offered
    m.unmount();
  });

  it('a new number: name field, New address with area, address, landmark and Save for next time (on)', () => {
    const { q, changes, render, m } = setup({ pay_plan: 'cod', phone: '03001234567' }, { kind: 'new' });
    expect(q('[data-new-number]')).not.toBeNull();
    expect(q('input[name="delivery_name"]')).not.toBeNull();
    click(q('input[name="delivery_address"]'));
    expect(changes.at(-1)?.address).toEqual({ kind: 'new', text: '', save: true });
    render(changes.at(-1)!);
    expect(q('input[name="delivery_address_text"]')).not.toBeNull();
    expect(q<HTMLInputElement>('input[name="delivery_save"]')?.checked).toBe(true);
    expect(q('[data-delivery-missing]')?.getAttribute('data-delivery-missing')).toBe('area');
    m.unmount();
  });

  it('masked for the role: the saved address can be picked, its text stays as the hub sent it, with the hint', () => {
    const { m } = setup({ pay_plan: 'cod', phone: '03001234567' }, { kind: 'card', card: card({ contact_visible: false, name: 'D•••', addresses: [{ address_id: 'AD1', label: 'home', area_id: 'A1', area_name: 'Lake City', address_text: '•••••', landmark: null, last_used_at: 0 }] }) });
    expect(m.container.textContent).toContain('•••••');
    expect(m.container.textContent).toContain('You can pick it. The address stays hidden.');
    m.unmount();
  });

  it('blacklisted: Pay first with the reasons and dates, cash is off, Ask a manager; pending → waiting for whom + Take back; approved → cash on', () => {
    let asked = 0;
    const bl = card({ blacklist: { blacklisted: true, open_entries: 2, last_at: 1, entries: [{ reason: 'refused', at: 1 }, { reason: 'not_found', at: 2 }] } });
    const s = setup({ pay_plan: 'cod', phone: '03001234567' }, { kind: 'card', card: bl }, { onAskCash: () => asked++, onTakeBack: () => undefined });
    expect(s.q('[data-pay-first]')?.textContent).toContain('Refused at the door 3 Dec · Not found 3 Dec');
    const [cod, pre] = [...s.m.container.querySelectorAll<HTMLButtonElement>('[data-pay-plan] button')];
    expect(cod!.disabled).toBe(true);
    expect(pre!.getAttribute('aria-pressed')).toBe('true');
    click([...s.m.container.querySelectorAll('[data-pay-first] button')].find((b) => b.textContent === 'Ask a manager to allow cash')!);
    expect(asked).toBe(1);
    s.render({ pay_plan: 'cod', phone: '03001234567', permit: { alert_id: 'AL', state: 'pending', waiting_for: ['Imran'] } });
    expect(s.q('[data-permit="pending"]')?.textContent).toContain('Waiting · waiting for Imran');
    expect(s.q('[data-permit="pending"]')?.textContent).toContain('Take back');
    s.render({ pay_plan: 'cod', phone: '03001234567', permit: { alert_id: 'AL', state: 'approved', waiting_for: [] } });
    expect(s.m.container.querySelector<HTMLButtonElement>('[data-pay-plan] button')!.disabled).toBe(false);
    expect(s.q('[data-permit="approved"]')).not.toBeNull();
    s.m.unmount();
  });

  it('Urdu', () => {
    setLanguage('ur');
    try {
      const { m } = setup({ pay_plan: 'cod' }, { kind: 'none' });
      expect(m.container.textContent).toContain('دروازے پر نقد');
      m.unmount();
    } finally {
      setLanguage('en');
    }
  });
});
