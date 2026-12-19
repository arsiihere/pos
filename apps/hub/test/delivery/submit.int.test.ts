// ⚠️ 12 v1.4 §3.3 Intake, §3.4 CR / CH-1, §6.1 #1 (02b v1.0.69 row Q-1 (c) – (e), (l)); §10 tests 1, 2 (not 2b), 4, 4b,
// 5, 6, 7; §11 task 7b. Real SubmitOrder calls over HTTP on a hub whose snapshot carries the `delivery` key; the billing
// gate (`deps.deliveryBillingReady`) is turned on per test. Raita = Rs 100.00 (FX.optionItem), untaxed.
import type { BranchConfig, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { fakeAdapter } from '../billing/fiscal/fake-adapter';
import { ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';

const DELIVERY: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 25_000,
  float_max_minor: 200_000,
  areas: [
    { area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 },
    { area_id: 'A2', name: 'DHA', travel_ms: 1_800_000, min_order_minor: null, is_active: true, sort: 1 },
    { area_id: 'A3', name: 'Old Area', travel_ms: 600_000, min_order_minor: null, is_active: false, sort: 2 },
  ],
  // CR-5: { area A, 150 }, { any, max 1 500, 100 }, { any, min 1 500, 0 }
  charge_rules: [
    { rule_id: 'R1', area_id: 'A1', min_amount_minor: null, max_amount_minor: null, charge_minor: 15_000 },
    { rule_id: 'R2', area_id: null, min_amount_minor: null, max_amount_minor: 150_000, charge_minor: 10_000 },
    { rule_id: 'R3', area_id: null, min_amount_minor: 150_000, max_amount_minor: null, charge_minor: 0 },
  ],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' },
};

let h: CustomersHub;
let ready = true;

function menu(o: { delivery?: SnapshotDelivery | undefined; adapter?: string } = {}): BranchConfig {
  const m = fixtureMenu();
  const base = { ...m, ...(o.delivery === undefined ? {} : { delivery: o.delivery }) };
  if (o.adapter === undefined) return base;
  const hb = hubBilling(m);
  return {
    ...base,
    billing: { ...hb.settings, jurisdiction: { ...hb.jurisdiction, adapter_key: o.adapter }, tax_profiles: hb.tax_profiles.map((p) => ({ tax_class_id: p.tax_profile_id, taxes: p.taxes.map((x) => ({ ...x, rates: [...x.rates] })) })) },
  } as BranchConfig;
}

async function start(o: { delivery?: SnapshotDelivery | undefined; adapter?: string } = { delivery: DELIVERY }): Promise<void> {
  h = await startCustomers();
  ready = true;
  h.hub.deps.deliveryBillingReady = () => ready;
  openDay(h.hub, { menu: menu(o) });
}

beforeEach(() => {
  registerFiscalAdapter(noneAdapter);
  registerFiscalAdapter(fakeAdapter({ key: 'NOCREDIT', ordering: 'strict_per_pos_id', credentialNames: ['token'], credit: false }));
});
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await h?.hub.close();
});

const db = () => h.hub.deps.db;
const mgr = () => h.listed('S_C_MGR');
const wait = () => h.who('S_C_WAIT');
let seq = 0;

function deliveryOrder(o: { raitas?: number; delivery?: Record<string, unknown>; order_id?: string } = {}) {
  seq += 1;
  return {
    order_id: o.order_id ?? ulid(),
    order_type: 'delivery',
    delivery: { phone: '03001234567', pay_plan: 'cod', area_id: 'A2', address_text: 'House 5, Street 2', ...(o.delivery ?? {}) },
    lines: [{ order_item_id: `DL${seq}`, item_id: FX.optionItem, quantity: o.raitas ?? 1 }],
  };
}
const submit = (who: Who, payload: Record<string, unknown>) => h.call(who, 'SubmitOrder', payload);
const lineOf = (order_item_id: string) => db().prepare('SELECT order_item_id, station_id, line_total_minor, item_id, is_food FROM order_lines WHERE order_item_id = ?').get(order_item_id);
const texts = (subject_id: string) => db().prepare('SELECT field, text FROM delivery_texts WHERE subject_id = ? ORDER BY field').all(subject_id);

describe('[12 test 1] the gate', () => {
  it('gate off → DELIVERY_DISABLED with the setting on; setting off → DELIVERY_DISABLED; both on → placed D1, D2; takeaway tokens keep their own count', async () => {
    await start();
    ready = false;
    expect((await submit(wait(), deliveryOrder())).error).toMatchObject({ code: 'DELIVERY_DISABLED', details: {} });
    ready = true;
    ok(await submit(wait(), { order_id: ulid(), order_type: 'takeaway', lines: [{ order_item_id: 'TK1', item_id: FX.naan, quantity: 1 }] }));
    const d1 = ok(await submit(wait(), deliveryOrder()));
    const d2 = ok(await submit(wait(), deliveryOrder()));
    expect([d1.result!['token'], (d1.result!['delivery'] as { token_label: string }).token_label, (d2.result!['delivery'] as { token_label: string }).token_label]).toEqual([1, 'D1', 'D2']);
    const t2 = ok(await submit(wait(), { order_id: ulid(), order_type: 'takeaway', lines: [{ order_item_id: 'TK2', item_id: FX.naan, quantity: 1 }] }));
    expect(t2.result!['token']).toBe(2);
    const id = (d1.events.find((e) => e.event_type === 'OrderPlaced')!.payload as { order_id: string }).order_id;
    expect(db().prepare('SELECT order_type, table_key, bill_key, token FROM orders WHERE order_id = ?').get(id)).toEqual({ order_type: 'delivery', table_key: `delivery:${id}`, bill_key: `delivery:${id}`, token: 1 });
    expect(db().prepare('SELECT state, pay_plan, area_id, area_name FROM delivery_keys WHERE root_order_id = ?').get(id)).toEqual({ state: 'waiting', pay_plan: 'cod', area_id: 'A2', area_name: 'DHA' });
  });

  it('the branch setting off, or no delivery key at all → DELIVERY_DISABLED', async () => {
    await start({ delivery: { ...DELIVERY, enabled: false } });
    expect((await submit(wait(), deliveryOrder())).error!.code).toBe('DELIVERY_DISABLED');
    await h.hub.close();
    await start({ delivery: undefined });
    expect((await submit(wait(), deliveryOrder())).error!.code).toBe('DELIVERY_DISABLED');
  });
});

describe('[12 test 2] CR-5 and the charge line (CH-1)', () => {
  it('A Rs 2,000 → 150; B Rs 1,200 → 100; B Rs 1,500 → 0 (a 0 line too); the line: the charge item, no station, not food', async () => {
    await start();
    const charged = async (area_id: string, raitas: number) => {
      const r = ok(await submit(wait(), deliveryOrder({ raitas, delivery: { area_id } })));
      const details = r.events.find((e) => e.event_type === 'DeliveryDetailsSet')!.payload as { charge_line_id: string; charge_minor: number };
      expect((r.result!['delivery'] as { charge_minor: number }).charge_minor).toBe(details.charge_minor);
      return { details, line: lineOf(details.charge_line_id) };
    };
    const a = await charged('A1', 20);
    expect(a.details.charge_minor).toBe(15_000);
    expect(a.line).toEqual({ order_item_id: a.details.charge_line_id, station_id: null, line_total_minor: 15_000, item_id: 'IT_DELIVERY', is_food: 0 });
    expect((await charged('A2', 12)).details.charge_minor).toBe(10_000);
    const free = await charged('A2', 15);
    expect(free.details.charge_minor).toBe(0);
    expect(free.line).toMatchObject({ line_total_minor: 0, station_id: null });
    // never on a kitchen ticket
    expect(db().prepare("SELECT COUNT(*) FROM print_jobs WHERE payload LIKE '%Delivery charge%'").pluck().get()).toBe(0);
  });
});

describe('[12 tests 4, 4b] addresses', () => {
  it('a typed address with Save writes 13 customer_texts and the next order picks it; its text is copied to delivery_texts; a later 13 edit leaves the order copy', async () => {
    await start();
    const first = ok(await submit(wait(), deliveryOrder({ delivery: { address_text: 'House 5, Street 2', landmark: 'Near the mosque', note: 'Ring twice', save_address: true } })));
    const firstId = (first.events.find((e) => e.event_type === 'OrderPlaced')!.payload as { order_id: string }).order_id;
    expect((first.result!['delivery'] as { address_saved: boolean }).address_saved).toBe(true);
    const saved = first.events.find((e) => e.event_type === 'CustomerAddressSaved')!.payload as { address_id: string; customer_id: string };
    expect(db().prepare('SELECT field, text FROM customer_texts WHERE subject_id = ? ORDER BY field').all(saved.address_id)).toEqual([
      { field: 'address_text', text: 'House 5, Street 2' },
      { field: 'landmark', text: 'Near the mosque' },
    ]);
    expect(texts(firstId)).toEqual([
      { field: 'address_text', text: 'House 5, Street 2' },
      { field: 'landmark', text: 'Near the mosque' },
      { field: 'note', text: 'Ring twice' },
    ]);
    // DeliveryDetailsSet carries no free text and no phone (H4-m16)
    const details = first.events.find((e) => e.event_type === 'DeliveryDetailsSet')!.payload;
    expect(JSON.stringify(details)).not.toMatch(/House|mosque|Ring|0300/);
    expect(details).toMatchObject({ address_id: saved.address_id, has_landmark: true, has_note: true });

    const second = ok(await submit(wait(), deliveryOrder({ delivery: { address_text: undefined, address_id: saved.address_id } })));
    const secondId = (second.events.find((e) => e.event_type === 'OrderPlaced')!.payload as { order_id: string }).order_id;
    expect(texts(secondId)).toEqual([
      { field: 'address_text', text: 'House 5, Street 2' },
      { field: 'landmark', text: 'Near the mosque' },
    ]);
    ok(await h.call(mgr(), 'SaveCustomerAddress', { customer_id: saved.customer_id, address_id: saved.address_id, address_text: 'New house 9' }));
    expect(texts(secondId)[0]).toEqual({ field: 'address_text', text: 'House 5, Street 2' });
  });

  it('[4b, 13-Q7] a masked caller with 5 saved addresses and Save ticked: placed, address_saved false, nothing evicted', async () => {
    await start();
    const first = ok(await submit(wait(), deliveryOrder()));
    const customer_id = (first.events.find((e) => e.event_type === 'OrderCustomerLinked')!.payload as { customer_id: string }).customer_id;
    for (let i = 0; i < 5; i += 1) ok(await h.call(mgr(), 'AddCustomerAddress', { customer_id, address_id: ulid(), address_text: `House ${i}` }));
    const r = ok(await submit(wait(), deliveryOrder({ delivery: { address_text: 'House 6', save_address: true } })));
    expect((r.result!['delivery'] as { address_saved: boolean }).address_saved).toBe(false);
    expect(r.events.map((e) => e.event_type)).not.toContain('CustomerAddressRemoved');
    expect(db().prepare('SELECT COUNT(*) FROM customer_addresses WHERE customer_id = ?').pluck().get(customer_id)).toBe(5);
  });
});

describe('[12 test 5] refusals', () => {
  it('an inactive or unknown area → 422; address both / neither → 400; another customer’s address_id → 404', async () => {
    await start();
    expect((await submit(wait(), deliveryOrder({ delivery: { area_id: 'A3' } }))).error).toMatchObject({ code: 'DELIVERY_AREA_INVALID', details: { area_id: 'A3' } });
    expect((await submit(wait(), deliveryOrder({ delivery: { area_id: 'NOPE' } }))).error!.code).toBe('DELIVERY_AREA_INVALID');
    expect((await submit(wait(), deliveryOrder({ delivery: { address_id: 'X1' } }))).status).toBe(400);
    expect((await submit(wait(), deliveryOrder({ delivery: { address_text: undefined } }))).status).toBe(400);
    const other = ok(await submit(wait(), deliveryOrder({ delivery: { phone: '03119999999', save_address: true } })));
    const address_id = (other.events.find((e) => e.event_type === 'CustomerAddressSaved')!.payload as { address_id: string }).address_id;
    const mine = await submit(wait(), deliveryOrder({ delivery: { address_text: undefined, address_id } }));
    expect(mine.error).toMatchObject({ code: 'CUSTOMER_ADDRESS_NOT_FOUND', details: { address_id } });
    // nothing of a refused submit is kept
    expect(db().prepare("SELECT COUNT(*) FROM orders WHERE order_type = 'delivery'").pluck().get()).toBe(1);
  });

  it('delivery fields on another type, hold or bill_order_id on a delivery → 400', async () => {
    await start();
    expect((await submit(wait(), { ...deliveryOrder(), order_type: 'takeaway' })).status).toBe(400);
    expect((await submit(wait(), { ...deliveryOrder(), hold: true })).status).toBe(400);
    expect((await submit(wait(), { ...deliveryOrder(), bill_order_id: 'O1' })).status).toBe(400);
  });
});

describe('[12 test 6] blacklist and pay plan', () => {
  it('blacklisted + COD → PREPAID_ONLY; prepaid → placed', async () => {
    await start();
    const first = ok(await submit(wait(), deliveryOrder({ delivery: { phone: '03215555555' } })));
    const customer_id = (first.events.find((e) => e.event_type === 'OrderCustomerLinked')!.payload as { customer_id: string }).customer_id;
    ok(await h.call(mgr(), 'BlacklistCustomer', { customer_id, entry_id: ulid(), reason: 'refused' }));
    const cod = await submit(wait(), deliveryOrder({ delivery: { phone: '03215555555' } }));
    expect(cod.error).toMatchObject({ code: 'DELIVERY_PREPAID_ONLY', details: { open_entries: 1 } });
    ok(await submit(wait(), deliveryOrder({ delivery: { phone: '03215555555', pay_plan: 'prepaid' } })));
    // a permit that does not exist
    expect((await submit(wait(), deliveryOrder({ delivery: { phone: '03215555555', cod_override_alert_id: 'AL_NOPE' } }))).error).toMatchObject({ code: 'DELIVERY_PERMIT_INVALID', details: { alert_id: 'AL_NOPE', reason: 'not_found' } });
  });

  it('prepaid at a branch whose adapter cannot credit → PREPAID_UNAVAILABLE; COD there is placed', async () => {
    await start({ delivery: DELIVERY, adapter: 'NOCREDIT' });
    expect((await submit(wait(), deliveryOrder({ delivery: { pay_plan: 'prepaid' } }))).error).toMatchObject({ code: 'DELIVERY_PREPAID_UNAVAILABLE', details: {} });
    ok(await submit(wait(), deliveryOrder()));
  });
});

describe('[12 test 7] promise and deliver-at', () => {
  it('promised_at = the plan promise + travel; deliver at → pickup = deliver − travel; too early → PICKUP_TIME_INVALID', async () => {
    await start();
    const r = ok(await submit(wait(), deliveryOrder()));
    const promise = Math.max(...(r.result!['groups'] as Array<{ promise_ms: number }>).map((g) => g.promise_ms));
    expect((r.result!['delivery'] as { promised_at: number }).promised_at).toBe(promise + 1_800_000);
    const now = h.hub.clock.branchNow();
    const later = ok(await submit(wait(), deliveryOrder({ delivery: { deliver_at_ms: now + 3 * 3_600_000 } })));
    const id = (later.events.find((e) => e.event_type === 'OrderPlaced')!.payload as { order_id: string; pickup_at_ms: number | null }).order_id;
    expect(db().prepare('SELECT pickup_at_ms FROM orders WHERE order_id = ?').pluck().get(id)).toBe(now + 3 * 3_600_000 - 1_800_000);
    const early = await submit(wait(), deliveryOrder({ delivery: { deliver_at_ms: now + 1_800_000 + 60_000 } }));
    expect(early.error).toMatchObject({ code: 'PICKUP_TIME_INVALID', details: { reason: 'too_early' } });
  });
});
