import type { CustomerCard } from '@pos/domain';
import type { SnapshotDelivery } from '@pos/events';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { mount } from '../../../../../../test/dom';
import { setLanguage } from '../../../../../i18n';
import type { CartDelivery } from '../shared/intake-model';
import { DeliveryPanel, type CardState, type DeliveryPanelProps } from './DeliveryPanel';

// ⚠️ 12 v1.5 §8 (task 11b; frames Main, OrderRegular, OrderAlreadyOpen, OrderRush, OrderEnglish): order count, the
// open-delivery banner (DR-11), tender + change (DR-3), area search by nickname (DR-4), printable texts (DR-10),
// "Longer than usual" (DR-14), the read-back line. Was: 12 v1.4 §8 "Delivery — New order" (frames OrderNew, OrderRegular, OrderNewCustomer, OrderPayFirst, OrderPermitWait,
// OrderMasked): phone → card; saved-address picker or New + Save for next time; COD pre-selected; a blacklisted number
// pays first unless a manager allowed cash once; the charge preview and the area minimum.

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

describe('[12 v1.5 §8] the delivery panel, v1.5 parts', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    setLanguage('en');
  });
  const ready: CartDelivery = { pay_plan: 'cod', phone: '03001234567', area_id: 'A1', address: { kind: 'saved', address_id: 'AD1' } };

  it('DR-11: the order count, and an open delivery with its rider and door time; Add only while it waits', () => {
    const adds: string[] = [];
    const c = card({ orders_count: 14, open_deliveries: [
      { order_id: 'O12', token_label: 'D12', state: 'out', rider_name: 'Owais', dispatched_at: 3_900_000, promised_at: 5_700_000 },
      { order_id: 'O14', token_label: 'D14', state: 'waiting', promised_at: 6_000_000 },
    ] } as Partial<CustomerCard>);
    const { m, q } = setup(ready, { kind: 'card', card: c }, { onAddTo: (id: string) => adds.push(id), timeText: (ms: number) => String(ms) });
    expect(q('[data-orders-count]')?.textContent).toContain('14');
    const open = [...m.container.querySelectorAll('[data-open-delivery]')];
    // ⚠️ 12 v1.6 (QA R3-14 (1)): the banners sit in their own scrolling box
    expect(open.every((o) => o.parentElement?.matches('[data-open-list].dl-open-list'))).toBe(true);
    expect(open).toHaveLength(2);
    expect(open[0]!.textContent).toContain('D12');
    expect(open[0]!.textContent).toContain('Owais');
    expect(open[0]!.textContent).toContain('5700000');
    expect(open[0]!.querySelector('[data-add-to]')).toBeNull();
    click(open[1]!.querySelector('[data-add-to]'));
    expect(adds).toEqual(['O14']);
  });

  it('DR-3: They\'ll give — Exact or a note; the change to bring; below the amount due is refused; not on Pay first', () => {
    const { q, changes, render, m } = setup(ready, { kind: 'card', card: card() });
    // items 60,000 + the A1 charge 12,000 = 72,000 due
    click(q('[data-tender-exact]'));
    expect(changes.at(-1)?.pays_with_minor).toBe(72_000);
    const presets = [...m.container.querySelectorAll('[data-tender-preset]')].map((b) => b.textContent);
    expect(presets.length).toBeGreaterThan(0);
    render({ ...ready, pays_with_minor: 100_000 });
    expect(q('[data-change]')?.textContent).toContain('280');
    render({ ...ready, pays_with_minor: 50_000 });
    expect(q('[data-tender-problem]')?.getAttribute('data-tender-problem')).toBe('below_due');
    render({ ...ready, pay_plan: 'prepaid' });
    expect(q('[data-tender]')).toBeNull();
  });

  it('DR-4: the area is found by a nickname', () => {
    const { q, m } = setup({ pay_plan: 'cod', phone: '03001234567', address: { kind: 'new', text: '', save: true } }, { kind: 'new' });
    type(q('input[name="delivery_area_search"]'), 'clock');
    const opts = [...m.container.querySelectorAll('select[name="delivery_area"] option:not([disabled])')].map((o) => o.textContent);
    expect(opts).toEqual(['Lake City']);
  });

  it('DR-10: an Urdu address says to write it in English letters', () => {
    const { q } = setup({ ...ready, address: { kind: 'new', text: 'گلبرگ', save: true } }, { kind: 'new' });
    expect(q('[data-not-printable="address"]')).not.toBeNull();
  });

  it('QA 2026-12-20 bug 5 (DR-10, DR-9): an Urdu rider note says so at the note field', () => {
    const { q } = setup({ ...ready, address: { kind: 'new', text: 'House 4', save: true }, note: 'گھنٹی بجائیں' }, { kind: 'new' });
    const alert = q('[data-not-printable="note"]');
    expect(alert?.textContent).toBe("Write this in English letters. Paper can't print Urdu yet.");
    expect(alert?.closest('label')?.querySelector('input[name="delivery_note"]')).toBeInstanceOf(HTMLInputElement);
  });

  it('DR-14 + read-back: the line to read out; Longer than usual over the kitchen setting', () => {
    const slow = { kitchen_ms: 46 * 60_000, ride_ms: 15 * 60_000, door_ms: 9_000_000 };
    const { q, render } = setup({ ...ready, customer_name: 'Sara' }, { kind: 'card', card: card({ name: 'Sara' }) }, { promise: slow, rush: false, timeText: (ms: number) => `T${ms}` });
    const rb = q('[data-read-back]')!.textContent!;
    expect(rb).toContain('Sara');
    expect(rb).toContain('Lake City, House 9, Lane 2');
    expect(rb).toContain('T9000000');
    expect(q('[data-longer]')).not.toBeNull();
    render({ ...ready });
    // a short kitchen part and no rush: no warning
    const fast = setup(ready, { kind: 'card', card: card() }, { promise: { kitchen_ms: 10 * 60_000, ride_ms: 1, door_ms: 1 }, rush: false, timeText: String });
    expect(fast.q('[data-longer]')).toBeNull();
  });
});

// ⚠️ 12 v1.6 (QA, owner D-28, R3-15): an open delivery carried from an earlier business day says "Carried" on its tag
describe('[12 v1.6 D-28 R3-15] a carried open delivery', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });
  it('"D3 2026-12-21" reads "D3 · Carried · 21 Dec" in the banner and on Add; today\'s "D14" as it is', () => {
    const c = card({ open_deliveries: [
      { order_id: 'O3', token_label: 'D3 2026-12-21', state: 'waiting', promised_at: 5_700_000 },
      { order_id: 'O14', token_label: 'D14', state: 'waiting', promised_at: 6_000_000 },
    ] } as Partial<CustomerCard>);
    const ready: CartDelivery = { pay_plan: 'cod', phone: '03001234567', area_id: 'A1', address: { kind: 'saved', address_id: 'AD1' } };
    const { q } = setup(ready, { kind: 'card', card: c }, { onAddTo: () => {}, timeText: (ms: number) => String(ms) });
    expect(q('[data-open-delivery="O3"] b')!.textContent).toBe('D3 · Carried · 21 Dec');
    expect(q('[data-open-delivery="O3"] [data-add-to]')!.textContent).toContain('D3 · Carried · 21 Dec');
    expect(q('[data-open-delivery="O14"] b')!.textContent).toBe('D14');
    expect(q('[data-open-list]')!.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});
