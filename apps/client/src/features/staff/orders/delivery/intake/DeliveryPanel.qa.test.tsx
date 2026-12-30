// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (as pass/css-qa26.test.ts)
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import type { CustomerCard } from '@pos/domain';
import type { SnapshotDelivery } from '@pos/events';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { mount } from '../../../../../../test/dom';
import { setLanguage } from '../../../../../i18n';
import type { CartDelivery } from '../shared/intake-model';
import { DeliveryPanel, type CardState, type DeliveryPanelProps } from './DeliveryPanel';

// (setup copied from DeliveryPanel.v15.test.tsx) ⚠️ 12 v1.5 §8 (task 11b; frames Main, OrderRegular, OrderAlreadyOpen, OrderRush, OrderEnglish): order count, the
// open-delivery banner (DR-11), tender + change (DR-3), area search by nickname (DR-4), printable texts (DR-10),
// "Longer than usual" (DR-14), the read-back line. Was: 12 v1.4 §8 "Delivery — New order" (frames OrderNew, OrderRegular, OrderNewCustomer, OrderPayFirst, OrderPermitWait,
// OrderMasked): phone → card; saved-address picker or New + Save for next time; COD pre-selected; a blacklisted number
// pays first unless a manager allowed cash once; the charge preview and the area minimum.

const INTAKE_CSS = readFileSync(join(__dirname, '../../../../../../../../packages/ui-kit/components/staff-12-delivery-intake.css'), 'utf8');

const CFG: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 25_000,
  float_max_minor: 200_000,
  areas: [
    { area_id: 'A1', name: 'Lake City', aliases: ['Clock Tower'], travel_ms: 1_200_000, min_order_minor: 100_000, is_active: true, sort: 0 },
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

// ⚠️ 12 v1.6 §8 (QA, owner 2026-12-20): bugs 6, 7, 10, 19, 23 of the owner's manual QA on the delivery panel.
describe('[12 v1.6 §8 QA] the delivery panel', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    setLanguage('en');
  });
  const ready: CartDelivery = { pay_plan: 'cod', phone: '03001234567', area_id: 'A1', address: { kind: 'saved', address_id: 'AD1' } };

  it('bug 7: a known caller with saved addresses gets the last used one picked (its area too) and its landmark shown', () => {
    const c = card({ addresses: [
      { address_id: 'AD1', label: 'home', area_id: 'A1', area_name: 'Lake City', address_text: 'House 9, Lane 2', landmark: 'Mosque', last_used_at: 10 },
      { address_id: 'AD2', label: 'office', area_id: 'A2', area_name: 'DHA', address_text: 'Plaza 3', landmark: null, last_used_at: 50 },
    ] });
    const { q, changes } = setup({ pay_plan: 'cod', phone: '03001234567' }, { kind: 'card', card: c });
    expect(changes.at(-1)).toMatchObject({ address: { kind: 'saved', address_id: 'AD2' }, area_id: 'A2' });
    expect(q('[data-saved-landmark]')?.textContent).toContain('Mosque');
  });

  it('bug 6: the read-back names every line with its quantity, the charge and the change to bring', () => {
    const { q } = setup({ ...ready, pays_with_minor: 100_000 }, { kind: 'card', card: card() }, { lines: [{ qty: 2, name: 'Naan' }, { qty: 1, name: 'Chicken tikka' }] });
    const rb = q('[data-read-back]')?.textContent ?? '';
    expect(rb).toContain('2× Naan, 1× Chicken tikka');
    expect(q('[data-read-back-charge]')?.textContent).toContain('Rs 120');
    expect(q('[data-read-back-change]')?.textContent).toContain('Rs 280');
  });

  // ⚠️ 12 v1.6 (QA R3-11 (3)): in Urdu the amounts and the time ran together ("ڈیلیوری Rs 150. Rs 870 نقد 4:06 AM تک") — each
  // is its own left-to-right island (Unicode LRI … PDI), so the sentence reads in order
  it('[R3-11 (3)] every amount and the door time are isolated left-to-right in the read-back', () => {
    const { q } = setup({ ...ready, pays_with_minor: 100_000 }, { kind: 'card', card: card() }, { lines: [{ qty: 1, name: 'Naan' }] });
    expect(q('[data-read-back-charge]')?.textContent).toContain('\u2066Rs 120\u2069');
    expect(q('[data-read-back-change]')?.textContent).toContain('\u2066Rs 280\u2069');
    expect(q('[data-read-back-total]')?.textContent).toMatch(/^\u2066Rs [0-9,]+\u2069$/);
  });

  // QA line B, M-5: "Rs" ended one row and its number began the next
  it('[12 v1.8 RB-1] every amount and the time of the read-back is one piece that never breaks over two rows', () => {
    const { q } = setup({ ...ready, pays_with_minor: 100_000 }, { kind: 'card', card: card() }, { lines: [{ qty: 1, name: 'Naan' }] });
    const islands = q('[data-read-back]')!.textContent!.match(/\u2066[^\u2069]*\u2069/g)!;
    expect(islands.length).toBeGreaterThanOrEqual(3);
    expect([...document.querySelectorAll('[data-read-back] .tk-readback__one')].map((x) => x.textContent)).toEqual(islands);
    expect(INTAKE_CSS).toMatch(/\.tk-readback__one\s*\{[^}]*white-space:\s*nowrap/);
  });

  it('bug 10: the area finder shows its matches as buttons (a tap picks one) and says when nothing is found', () => {
    const { q, m, changes } = setup({ pay_plan: 'cod', phone: '03001234567', address: { kind: 'new', text: '', save: true } }, { kind: 'card', card: card({ addresses: [] }) });
    type(q<HTMLInputElement>('input[name="delivery_area_search"]'), 'clock');
    const found = [...m.container.querySelectorAll<HTMLButtonElement>('[data-area-found] [data-area-pick]')];
    expect(found.map((b) => b.dataset['areaPick'])).toEqual(['A1']);
    click(found[0]!);
    expect(changes.at(-1)).toMatchObject({ area_id: 'A1' });
    type(q<HTMLInputElement>('input[name="delivery_area_search"]'), 'xyz');
    expect(q('[data-area-none]')?.textContent).toContain('No area found');
  });

  it('bug 19: a paused area says until when, can’t be picked, and a chosen paused area is flagged', () => {
    const paused = new Map([['A2', 3_600_000]]);
    const { q, m } = setup({ pay_plan: 'cod', phone: '03001234567', address: { kind: 'new', text: '', save: true } }, { kind: 'card', card: card({ addresses: [] }) }, { paused, timeText: () => '1:00 AM' });
    const opt = q<HTMLOptionElement>('select[name="delivery_area"] option[value="A2"]');
    expect(opt?.disabled).toBe(true);
    expect(opt?.textContent).toContain('paused until');
    type(q<HTMLInputElement>('input[name="delivery_area_search"]'), 'dha');
    expect([...m.container.querySelectorAll<HTMLButtonElement>('[data-area-pick="A2"]')][0]!.disabled).toBe(true);
    const chosen = setup({ pay_plan: 'cod', phone: '03001234567', area_id: 'A2', address: { kind: 'new', text: 'Plaza', save: true } }, { kind: 'card', card: card({ addresses: [] }) }, { paused });
    expect(chosen.q('[data-chosen-paused]')).not.toBeNull();
  });

  it('bug 23: at the card’s 3 open deliveries the cashier is told the board has them all', () => {
    const open = [1, 2, 3].map((n) => ({ order_id: `O${n}`, token_label: `D${n}`, state: 'waiting', promised_at: 0 }));
    const { q } = setup(ready, { kind: 'card', card: card({ open_deliveries: open } as Partial<CustomerCard>) }, { timeText: () => '' });
    expect(q('[data-open-more]')).not.toBeNull();
    const two = setup(ready, { kind: 'card', card: card({ open_deliveries: open.slice(0, 2) } as Partial<CustomerCard>) }, { timeText: () => '' });
    expect(two.q('[data-open-more]')).toBeNull();
  });
});
