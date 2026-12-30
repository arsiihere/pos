import { timeText } from '../../../../alerts/labels';
import type { BranchConfig } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubResult } from '../../../../../api/hub-admin';
import { flush, mount } from '../../../../../../test/dom';
import { ShellContext, type Shell } from '../../../shell/hooks';
import { createLiveBus } from '../../../shell/live';
import type { Enqueue, EnqueueMeta, EnqueueResult, QueueableCommand } from '../../../tables/contracts';
import type { DraftStore, EtaDraft, EtaPreviewBody, SubmitOrderPayload, SubmitResult } from '../../contracts';
import { createMemoryDraftStore } from '../../drafts/memory-drafts';
import { DraftStoreContext, OrderScreen } from '../../order-screen/OrderScreen';

// ⚠️ 12 v1.4 §8 "Delivery — New order" (task 11): the delivery arm of the generic order screen — the panel in place of
// the takeaway contact, Send only with phone + area + address and the hub live, the delivery part in the payload.

vi.mock('../../../tables/lock/useTableLock', () => ({ useTableLock: () => ({ banner: null, canSend: true, release: async () => {} }) }));
vi.mock('../../../tables/lock/LockBanner', () => ({ LockBanner: () => null }));
vi.mock('../../../tables/offline/OfflineBar', () => ({ OfflineBar: () => null }));
const nav = vi.hoisted(() => ({ to: [] as string[] }));
vi.mock('../../../../../app/router', async (orig) => ({ ...(await orig<object>()), navigate: (p: string) => nav.to.push(p) }));

const HOUR = 3_600_000;
const T = Date.UTC(2025, 9, 20, 15); // 8:00 PM hub time (utc offset 5 h)

function cfg(): BranchConfig {
  const base = aBranchConfig();
  const plain = (id: string, name: string, o: Record<string, unknown> = {}) => ({ ...base.items.find((i) => i.item_id === 'I2')!, item_id: id, name, category_id: 'C2', ...o });
  return {
    ...base,
    categories: [...base.categories, { category_id: 'C2', name: 'Sides', sort_order: 2, availability_windows: [] }],
    items: [...base.items, plain('I4', 'Raita', { price_minor: 8_000 }), plain('I5', 'Naan', { price_minor: 4_000 })],
    delivery: {
      enabled: true,
      default_charge_minor: 10_000,
      float_max_minor: 200_000,
      areas: [{ area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 }],
      charge_rules: [],
      charge_item: { item_id: 'IT_D', name: 'Delivery charge', tax_class_id: 'TC', category_id: 'delivery_charge' },
    },
  };
}

type Answer = EnqueueResult<SubmitResult | undefined>;

function harness(o: { config?: BranchConfig; answer?: (p: SubmitOrderPayload) => Promise<Answer>; preview?: (d: EtaDraft) => HubResult<EtaPreviewBody>; drafts?: DraftStore; phone?: boolean; online?: boolean; readsOk?: boolean; enqueue?: (live: ReturnType<typeof createLiveBus>) => Enqueue } = {}) {
  const live = createLiveBus();
  const config = o.config ?? cfg();
  const sent: Array<{ type: QueueableCommand; payload: SubmitOrderPayload; meta: EnqueueMeta }> = [];
  const previews: EtaDraft[] = [];
  const queries: string[] = [];
  const toasts: Array<{ text: string; sub?: string; tone?: string }> = [];
  // ⚠️ 12 v1.6 (QA) R3-10: a delivery Send goes to the hub directly (never the queue); the same answers, as the hub's:
  // 'sent' → 2xx, 'queued' → no answer (network), 'refused' → its 4xx
  const submits: Array<{ payload: SubmitOrderPayload; commandId: string }> = [];
  const submitOrder = async (payload: SubmitOrderPayload, opts: { commandId: string }): Promise<HubResult<SubmitResult>> => {
    submits.push({ payload, commandId: opts.commandId });
    sent.push({ type: 'SubmitOrder', payload, meta: { label: 'direct' } as EnqueueMeta });
    const a = await (o.answer ?? (async () => ({ status: 'queued', entry_id: 'Q1' }) as Answer))(payload);
    if (a.status === 'sent') return { ok: true, data: a.result as SubmitResult };
    if (a.status === 'refused') return { ok: false, error: a.error };
    return { ok: false, error: { kind: 'network' } };
  };
  const drafts = o.drafts ?? createMemoryDraftStore();
  const enqueue = Object.assign(
    async (type: QueueableCommand, payload: unknown, meta: EnqueueMeta) => {
      sent.push({ type, payload: payload as SubmitOrderPayload, meta });
      return (o.answer ?? (async () => ({ status: 'queued', entry_id: 'Q1' }) as Answer))(payload as SubmitOrderPayload);
    },
    { pendingFor: () => 0, pendingCount: () => 0, subscribe: () => () => {} },
  );
  const shell = {
    device: { token: 'tok', id: 'DV1', type: 'cashier_kiosk' },
    live,
    config: { config: () => null, snapshot: () => config, refresh: async () => {}, subscribe: () => () => {}, dispose: () => {} },
    orders: {
      etaPreview: async (d: EtaDraft) => {
        previews.push(d);
        return o.preview?.(d) ?? { ok: false, error: { kind: 'network' } };
      },
      seatingOrders: async () => ({ ok: true, data: { orders: [], total_minor: 0 } }),
      submitOrder,
    },
    tables: { tableMap: async () => ({ ok: true, data: { as_of_seq: 1, floors: [] } }) },
    toasts: { show: (x: { text: string; sub?: string; tone?: string }) => toasts.push(x) },
    api: { query: async (path: string) => (queries.push(path), path.startsWith('/queries/customer-by-phone') ? { ok: true, data: { customer: null } } : { ok: false, error: { kind: 'network' } }), command: async () => ({ ok: false, error: { kind: 'network' } }) },
    permissions: { allowed: () => false, requiresApproval: () => false, resolution: () => ({ grant: 'not_granted' }), scope: () => null },
    enqueue: o.enqueue?.(live) ?? enqueue,
    clock: { nowMs: () => T, utcOffsetMs: 5 * HOUR },
    me: { staff_id: 'ST1', name: 'Sana' },
    online: o.online ?? true,
    ...(o.readsOk === undefined ? {} : { readsOk: o.readsOk }),
    phone: o.phone === true,
    portrait: false,
  } as unknown as Shell;
  const render = (id = 'D1') => {
    const m = mount();
    m.render(
      <ShellContext.Provider value={shell}>
        <DraftStoreContext.Provider value={drafts}>
          <OrderScreen order_type="delivery" id={id} />
        </DraftStoreContext.Provider>
      </ShellContext.Provider>,
    );
    return m;
  };
  return { live, sent, submits, previews, toasts, drafts, render, shell, queries };
}

const tile = (m: ReturnType<typeof mount>, name: string) => m.container.querySelector<HTMLElement>(`.mi[aria-label="${name}"]`)!;
// ⚠️ 12 v1.6 §8 (QA, owner 2026-12-20): delivery = the takeaway screen — its sections are the chip row (no category rail)
const pick = (m: ReturnType<typeof mount>, category: string) => m.click([...m.container.querySelectorAll<HTMLElement>('.pills .pill')].find((b) => (b.textContent ?? '').includes(category))!);
const tick = async (ms = 400) => {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await flush();
};
const typeIn = (el: Element | null, value: string) =>
  act(() => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el!.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
const sendBtn = (m: ReturnType<typeof mount>) => m.buttons().find((b) => (b.textContent ?? '').includes('Send to kitchen')) as HTMLButtonElement | undefined;

/** a Naan, a new number, Lake City and an address: Send is on */
async function fillIn(m: ReturnType<typeof mount>) {
  pick(m, 'Sides');
  m.click(tile(m, 'Naan'));
  typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
  await tick();
  m.click(m.container.querySelector<HTMLElement>('input[name="delivery_address"]')!);
  typeIn(m.container.querySelector('select[name="delivery_area"]'), 'A1');
  typeIn(m.container.querySelector('input[name="delivery_address_text"]'), 'House 9, Lane 2');
  await tick();
}

describe('[12 v1.4 §8] the delivery order screen', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }));
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
    nav.to = [];
  });

  it('the panel; Send waits for phone → area → address; then SubmitOrder carries the delivery part', async () => {
    const h = harness({ answer: async () => ({ status: 'sent', result: { order_id: 'O1', token: 40, groups: [], lines: [], ready_at_ms: null, delivery: { token_label: 'D40', charge_minor: 10_000, promised_at: T + HOUR, address_saved: true } } }) as Answer });
    const m = h.render();
    await flush();
    expect(m.container.querySelector('[data-delivery-panel]')).not.toBeNull();
    expect(m.container.querySelector('input[name="customer_name"]')).toBeNull(); // not the takeaway row
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    await tick();
    expect(sendBtn(m)?.disabled).toBe(true);
    typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
    await tick();
    expect(h.queries).toContain('/queries/customer-by-phone?phone=03001234567');
    expect(m.text()).toContain('New number');
    m.click(m.container.querySelector<HTMLElement>('input[name="delivery_address"]')!);
    typeIn(m.container.querySelector('select[name="delivery_area"]'), 'A1');
    expect(sendBtn(m)?.disabled).toBe(true);
    typeIn(m.container.querySelector('input[name="delivery_address_text"]'), 'House 9, Lane 2');
    expect(m.text()).toContain('DeliveryRs 100');
    expect(sendBtn(m)?.disabled).toBe(false);
    m.click(sendBtn(m)!);
    await flush();
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]!.payload).toMatchObject({ order_type: 'delivery', delivery: { phone: '03001234567', pay_plan: 'cod', area_id: 'A1', address_text: 'House 9, Lane 2', save_address: true } });
    expect('takeaway' in h.sent[0]!.payload).toBe(false);
    expect(m.text()).toContain('D40 sent');
    m.unmount();
  });

  it('offline: "a delivery can’t be sent now" and Send stays off (no offline delivery)', async () => {
    const h = harness({ online: false });
    const m = h.render();
    await flush();
    expect(m.container.querySelector('[data-delivery-offline]')).not.toBeNull();
    m.unmount();
  });

  it('[12 v1.6 (QA) R3-10] the socket up but the hub not answering reads ("Reconnecting…") → the same "can’t be sent now", Send off', async () => {
    const h = harness({ readsOk: false });
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    expect(m.container.querySelector('[data-delivery-offline]')).not.toBeNull();
    expect(sendBtn(m)?.disabled).toBe(true);
    m.unmount();
  });

  it('[12 v1.6 (QA) R3-10, owner: no offline delivery] no answer at Send → never queued: "Not sent", the cart stays; Send again resends the same ids', async () => {
    const h = harness();
    const m = h.render();
    await flush();
    await fillIn(m);
    m.click(sendBtn(m)!);
    await tick(25_000);
    expect(h.submits.length).toBeGreaterThanOrEqual(1);
    expect(new Set(h.submits.map((x) => x.commandId)).size).toBe(1);
    expect(h.toasts.map((x) => x.text)).toContain('Not sent — the hub did not answer. A delivery is never sent later: send it again when the hub is back.');
    expect(m.text()).not.toContain('It will send when the hub is back');
    expect(m.text()).toContain('Naan');
    const first = h.submits[0]!;
    m.click(sendBtn(m)!);
    await tick(25_000);
    expect(h.submits.at(-1)!.commandId).toBe(first.commandId);
    expect(h.submits.at(-1)!.payload.order_id).toBe(first.payload.order_id);
    m.unmount();
  });

  // ⚠️ 12 v1.5 §8 (order screen row: "F4 hold; held drafts keep the delivery block") replaces v1.4's no-Hold
  it('[12 v1.5 §8] Hold on a delivery keeps its delivery block in the held draft', async () => {
    const h = harness();
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
    await tick();
    const hold = m.buttons().find((b) => (b.textContent ?? '').trim().startsWith('Hold'));
    expect(hold).toBeDefined();
    m.click(hold!);
    await flush();
    const held = (await h.drafts.list('DV1', 'ST1')).filter((d) => d.held);
    expect(held).toHaveLength(1);
    expect((held[0]!.cart as { delivery?: unknown }).delivery).toMatchObject({ phone: '03001234567', pay_plan: 'cod' });
    m.unmount();
  });

  it('[12 v1.5 DR-10, DR-3, §8] an Urdu address or a tender below the bill keeps Send off; the cart shows Items, Delivery and the total', async () => {
    const h = harness();
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
    await tick();
    m.click(m.container.querySelector<HTMLElement>('input[name="delivery_address"]')!);
    typeIn(m.container.querySelector('select[name="delivery_area"]'), 'A1');
    typeIn(m.container.querySelector('input[name="delivery_address_text"]'), 'گلبرگ');
    expect(m.container.querySelector('[data-not-printable="address"]')).not.toBeNull();
    expect(sendBtn(m)?.disabled).toBe(true);
    typeIn(m.container.querySelector('input[name="delivery_address_text"]'), 'House 9, Lane 2');
    expect(sendBtn(m)?.disabled).toBe(false);
    // Naan 40 + delivery 100 = Rs 140 due
    const cartTotal = m.container.querySelector('[data-delivery-total]');
    expect(cartTotal?.textContent).toContain('Rs 140');
    expect(m.container.querySelector('[data-delivery-line]')?.textContent).toContain('Rs 100');
    m.click(m.container.querySelector<HTMLElement>('[data-tender-exact]')!);
    expect(m.container.querySelector('[data-read-back]')?.textContent).toContain('Lake City, House 9, Lane 2');
    expect(sendBtn(m)?.disabled).toBe(false);
    m.unmount();
  });

  // ⚠️ 02q QA P1-18 (money): the cashier read out Rs 600, the board then said Rs 696
  it('[12 DR-3] prices without tax: the total, the change and the read-back are the cash due with tax', async () => {
    const base = cfg();
    const taxed = { ...base, currency_code: 'PKR', tax_enabled: true, tax_classes: [{ tax_class_id: 'TC', name: 'GST', rate_bp: 1_600, is_archived: false }], items: base.items.map((i) => ({ ...i, tax_class_id: 'TC' })) };
    const h = harness({ config: taxed });
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
    await tick();
    m.click(m.container.querySelector<HTMLElement>('input[name="delivery_address"]')!);
    typeIn(m.container.querySelector('select[name="delivery_area"]'), 'A1');
    typeIn(m.container.querySelector('input[name="delivery_address_text"]'), 'House 9, Lane 2');
    // (Naan 40 + delivery 100) + 16% = 162.40, cash rounded to the rupee
    expect(m.container.querySelector('[data-delivery-total]')?.textContent).toContain('Rs 162');
    expect(m.container.querySelector('[data-delivery-tax]')?.textContent).toBe('TaxRs 22');
    expect(m.container.querySelector('[data-read-back]')?.textContent).toContain('Rs 162');
    m.click([...m.container.querySelectorAll<HTMLElement>('[data-tender-preset]')].find((b) => b.textContent?.includes('Rs 500'))!);
    expect(m.container.querySelector('[data-change] b')?.textContent).toBe('Rs 338');
    m.unmount();
  });

  // ⚠️ 12 v1.6 (QA) bug 11 (BLOCKER): a pay-first delivery's Send & pay sent the order but the Take payment panel stayed on
  // "Sending to the kitchen…" behind the "D40 sent" dialog (its order id was set on the takeaway path only), and the
  // dialog's Done left the screen with no money taken. Sent → the panel reads the delivery's bill at once, no dialog over it.
  it('[12 v1.6 (QA) bug 11] Pay first → Send & pay: the panel opens on the sent order (no "Sending…", no Sent dialog over it)', async () => {
    const h = harness({ answer: async (p) => ({ status: 'sent', result: { order_id: p.order_id, token: 40, groups: [], lines: [], ready_at_ms: null, delivery: { token_label: 'D40', charge_minor: 10_000, promised_at: T + HOUR, address_saved: true } } }) as Answer });
    (h.shell as unknown as { permissions: { allowed: (x: string) => boolean } }).permissions.allowed = (x) => x === 'take-payment';
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
    await tick();
    m.click(m.container.querySelector<HTMLElement>('input[name="delivery_address"]')!);
    typeIn(m.container.querySelector('select[name="delivery_area"]'), 'A1');
    typeIn(m.container.querySelector('input[name="delivery_address_text"]'), 'House 9, Lane 2');
    m.click(m.buttons().find((b) => (b.textContent ?? '').trim() === 'Pay first')!);
    await flush();
    const sendPay = m.buttons().find((b) => (b.textContent ?? '').includes('Send & pay')) as HTMLButtonElement | undefined;
    expect(sendPay?.disabled).toBe(false);
    m.click(sendPay!);
    await flush();
    await tick();
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]!.payload).toMatchObject({ order_type: 'delivery', delivery: { pay_plan: 'prepaid' } });
    const order_id = h.sent[0]!.payload.order_id;
    expect(m.text()).not.toContain('Sending to the kitchen');
    expect(h.queries).toContain(`/queries/bill?order_id=${order_id}`);
    expect(m.container.querySelector('[role="dialog"][aria-label="Take payment"]')).not.toBeNull();
    expect(m.text(), 'no Sent dialog whose Done leaves the screen').not.toContain('D40 sent');
    m.unmount();
  });

  it('[12 v1.6 (QA) R3-07 (4)] the pay-first panel says when the food is READY (the hub\'s stored ready time), not the door time', async () => {
    const READY = T + 30 * 60_000;
    const h = harness({ answer: async (p) => ({ status: 'sent', result: { order_id: p.order_id, token: 40, groups: [], lines: [], ready_at_ms: READY, delivery: { token_label: 'D40', charge_minor: 10_000, promised_at: T + HOUR, address_saved: true } } }) as Answer });
    (h.shell as unknown as { permissions: { allowed: (x: string) => boolean } }).permissions.allowed = (x) => x === 'take-payment';
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
    await tick();
    m.click(m.container.querySelector<HTMLElement>('input[name="delivery_address"]')!);
    typeIn(m.container.querySelector('select[name="delivery_area"]'), 'A1');
    typeIn(m.container.querySelector('input[name="delivery_address_text"]'), 'House 9, Lane 2');
    m.click(m.buttons().find((b) => (b.textContent ?? '').trim() === 'Pay first')!);
    await flush();
    m.click(m.buttons().find((b) => (b.textContent ?? '').includes('Send & pay'))!);
    await flush();
    await tick();
    const panel = m.container.querySelector('[role="dialog"][aria-label="Take payment"]');
    const off = (h.shell as unknown as { clock: { utcOffsetMs: number } }).clock.utcOffsetMs;
    expect(panel?.textContent).toContain(timeText(READY, off));
    expect(panel?.textContent).not.toContain(timeText(T + HOUR, off));
    m.unmount();
  });
});

describe('[12 v1.5 DR-12, 02b §6.18b] Repeat an old order on the delivery order screen', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }));
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
    nav.to = [];
  });

  it('a view-customer-contact holder taps Past orders under the phone; Repeat puts the on-menu lines into the cart', async () => {
    const h = harness();
    const s = h.shell as unknown as { permissions: { allowed(k: string): boolean }; api: { query(path: string): Promise<unknown> } };
    s.permissions.allowed = (k: string) => k === 'view-customer-contact';
    s.api.query = async (path: string) => {
      h.queries.push(path);
      if (path.startsWith('/queries/customer-by-phone')) return { ok: true, data: { customer: null } };
      if (path.startsWith('/queries/customer-orders'))
        return { ok: true, data: { name: 'Ahmed', orders_count: 2, last: [{ order_id: 'OLD1', placed_at: T - 24 * HOUR, order_type: 'delivery', lines: [{ item_id: 'I5', quantity: 4, options: [], on_menu: true }, { item_id: 'I_GONE', quantity: 1, options: [], on_menu: false }] }] } };
      return { ok: false, error: { kind: 'network' } };
    };
    const m = h.render();
    await flush();
    expect(m.container.querySelector('[data-past-orders-open]')).toBeNull(); // no phone yet
    typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
    await tick();
    expect(h.queries.some((q) => q.startsWith('/queries/customer-orders'))).toBe(false); // never read unasked (logged read)
    m.click(m.container.querySelector<HTMLElement>('[data-past-orders-open]')!);
    await tick();
    expect(h.queries).toContain('/queries/customer-orders?phone=03001234567');
    expect(m.container.querySelector('[data-off-menu]')).not.toBeNull();
    expect(m.container.querySelectorAll('.cart li[data-key]')).toHaveLength(0);
    m.click(m.container.querySelector<HTMLElement>('[data-past-order="OLD1"] [data-repeat]')!);
    await tick();
    const lines = [...m.container.querySelectorAll('.cart li[data-key]')];
    expect(lines).toHaveLength(1); // the off-menu line stays out
    expect(lines[0]!.textContent).toContain('Naan');
    expect(lines[0]!.textContent).toContain('4');
    m.unmount();
  });
});

// ⚠️ 12 v1.6 §8 (QA, owner 2026-12-20: "the delivery screen uses dine-in, not takeaway — that's wrong"; bugs 3, 8, 9,
// 14, 23, 24): delivery is the takeaway order screen with the delivery block fitted in.
describe('[12 v1.6 §8 QA] delivery = the takeaway order screen', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }));
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
    nav.to = [];
  });
  const key = (k: string) => act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })));
  const known = {
    customer_id: 'C1',
    contact_visible: true,
    name: 'QA Two',
    phones: [{ phone: '03001234567', is_primary: true, typed_by_you: false }],
    addresses: [{ address_id: 'AD1', label: 'home', area_id: 'A1', area_name: 'Lake City', address_text: 'House 9, Lane 2', landmark: null, last_used_at: 0 }],
    blacklist: { blacklisted: false, open_entries: 0, last_at: null, entries: [] },
    tags: [],
    archived: false,
  };
  const knownCaller = (h: ReturnType<typeof harness>) => {
    (h.shell as unknown as { api: { query(path: string): Promise<unknown> } }).api.query = async (path: string) => {
      h.queries.push(path);
      return path.startsWith('/queries/customer-by-phone') ? { ok: true, data: { customer: known } } : { ok: false, error: { kind: 'network' } };
    };
  };

  it('[12 v1.6 (QA) R3-07 (3); R-2 cod_blacklisted] a blacklisted caller must pay first: no "Send · pay later", F9 sends nothing', async () => {
    const h = harness();
    (h.shell as unknown as { permissions: { allowed: (x: string) => boolean } }).permissions.allowed = (x) => x === 'take-payment';
    (h.shell as unknown as { api: { query(path: string): Promise<unknown> } }).api.query = async (path: string) => {
      h.queries.push(path);
      return path.startsWith('/queries/customer-by-phone') ? { ok: true, data: { customer: { ...known, blacklist: { blacklisted: true, open_entries: 1, last_at: 1, entries: [] } } } } : { ok: false, error: { kind: 'network' } };
    };
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
    await tick();
    const later = [...m.container.querySelectorAll<HTMLButtonElement>('button')].filter((b) => (b.textContent ?? '').includes('Send · pay later'));
    expect(later.filter((b) => !b.disabled)).toEqual([]);
    key('F9');
    await flush();
    expect(h.sent).toHaveLength(0);
    m.unmount();
  });

  // ⚠️ 12 v1.6 (QA 2026-12-21, R3-07 (2)): the key hints say what the keys do — cash at the door: F9 Send (F8 Send & pay
  // is pay-first only, §8 canPay); a blacklisted caller's pay-first: F8 Send & pay only (F9 does nothing, R3-07 (3))
  it('[R3-07 (2)] the key hints: cash at the door "F9 Send" and no F8; a blacklisted pay-first "F8 Send & pay" and no F9', async () => {
    const h = harness();
    (h.shell as unknown as { permissions: { allowed: (x: string) => boolean } }).permissions.allowed = (x) => x === 'take-payment';
    let blacklisted = false;
    (h.shell as unknown as { api: { query(path: string): Promise<unknown> } }).api.query = async (path: string) => {
      h.queries.push(path);
      return path.startsWith('/queries/customer-by-phone') ? { ok: true, data: { customer: { ...known, blacklist: { blacklisted, open_entries: blacklisted ? 1 : 0, last_at: 1, entries: [] } } } } : { ok: false, error: { kind: 'network' } };
    };
    for (const bl of [false, true]) {
      blacklisted = bl;
      const m = h.render();
      await flush();
      pick(m, 'Sides');
      m.click(tile(m, 'Naan'));
      typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
      await tick();
      const hint = m.container.querySelector('.tk-hint')!.textContent ?? '';
      if (bl) {
        expect(hint).toContain('F8 Send & pay');
        expect(hint).not.toContain('F9');
      } else {
        expect(hint).toContain('F9 Send');
        expect(hint).not.toContain('F8');
      }
      m.unmount();
    }
  });

  // ⚠️ 12 v1.6 (QA 2026-12-21, R3-07 reopened MAJOR): a blacklisted caller's forced pay-first is SENT as pay first — the
  // hub refuses a blacklisted COD without a manager permit (409 DELIVERY_PREPAID_ONLY), so Send & pay sent cod and failed
  it('[R3-07 reopen] a blacklisted caller: F8 Send & pay submits pay_plan prepaid (no cod, no tender)', async () => {
    const h = harness();
    (h.shell as unknown as { permissions: { allowed: (x: string) => boolean } }).permissions.allowed = (x) => x === 'take-payment';
    (h.shell as unknown as { api: { query(path: string): Promise<unknown> } }).api.query = async (path: string) => {
      h.queries.push(path);
      return path.startsWith('/queries/customer-by-phone') ? { ok: true, data: { customer: { ...known, blacklist: { blacklisted: true, open_entries: 1, last_at: 1, entries: [] } } } } : { ok: false, error: { kind: 'network' } };
    };
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
    await tick();
    key('F8');
    await flush();
    await tick();
    expect(h.sent.length).toBeGreaterThan(0);
    for (const x of h.sent) {
      expect(x.payload).toMatchObject({ order_type: 'delivery', delivery: { pay_plan: 'prepaid', address_id: 'AD1' } });
      expect(x.payload.delivery).not.toHaveProperty('pays_with_minor');
    }
    m.unmount();
  });

  // ⚠️ 12 v1.6 (QA R3-07, owner D-23 2026-12-21 20:03, part D): a blacklisted caller's pay-first panel has no "Pay
  // later"; closing it asks "Cancel this order?" — No stays on the panel, Yes cancels the sent unpaid order through the
  // unpaid cancel (D-5: nothing cooked → RemoveItems of every line, the kitchen ticket goes at once) and the cart comes
  // back as a draft with fresh line ids (the cancelled order's ids are used)
  const mustPayFirst = async (command: (type: string, payload: unknown) => Promise<unknown>) => {
    const h = harness({ answer: async (p) => ({ status: 'sent', result: { order_id: p.order_id, token: 8, groups: [], lines: [], ready_at_ms: null, delivery: { token_label: 'D8', charge_minor: 10_000, promised_at: T + HOUR, address_saved: true } } }) as Answer });
    (h.shell as unknown as { permissions: { allowed: (x: string) => boolean } }).permissions.allowed = (x) => x === 'take-payment' || x === 'take-order';
    const api = h.shell as unknown as { api: { query(path: string): Promise<unknown>; command(type: string, payload: unknown, o?: unknown): Promise<unknown> } };
    api.api.query = async (path: string) => {
      h.queries.push(path);
      return path.startsWith('/queries/customer-by-phone') ? { ok: true, data: { customer: { ...known, blacklist: { blacklisted: true, open_entries: 1, last_at: 1, entries: [] } } } } : { ok: false, error: { kind: 'network' } };
    };
    const commands: Array<{ type: string; payload: unknown }> = [];
    api.api.command = async (type, payload) => (commands.push({ type, payload }), command(type, payload));
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
    await tick();
    key('F8');
    await flush();
    await tick();
    const panel = () => m.container.querySelector('[role="dialog"][aria-label="Take payment"]');
    const close = () => m.click(panel()!.querySelector<HTMLElement>('.tk-x')!);
    const btn = (text: string) => m.buttons().find((b) => (b.textContent ?? '').trim() === text);
    return { h, m, panel, close, btn, commands };
  };

  it('[R3-07 D-23 (D)] a blacklisted caller\'s pay-first panel: no "Pay later"; X asks "Cancel this order?", No keeps the panel', async () => {
    const { h, m, panel, close, btn, commands } = await mustPayFirst(async () => ({ ok: true, data: { removed: [], cancelled: true, comp_requests_closed: [] } }));
    expect(h.sent).toHaveLength(1);
    expect(panel()).not.toBeNull();
    expect(panel()!.textContent).not.toContain('Pay later');
    close();
    await flush();
    expect(m.text()).toContain('Cancel this order?');
    m.click(btn('No, keep paying')!);
    await flush();
    expect(panel(), 'No stays on the panel').not.toBeNull();
    expect(m.text()).not.toContain('Cancel this order?');
    expect(commands).toEqual([]);
    m.unmount();
  });

  it('[R3-07 D-23 (D)] Yes, cancel: RemoveItems of every line of the sent order (the unpaid cancel), the panel goes, the cart is back as a draft with new ids', async () => {
    const { h, m, panel, close, btn, commands } = await mustPayFirst(async () => ({ ok: true, data: { removed: [], cancelled: true, comp_requests_closed: [] } }));
    const sentPayload = h.sent[0]!.payload;
    close();
    await flush();
    m.click(btn('Yes, cancel order')!);
    await flush();
    await tick();
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatchObject({ type: 'RemoveItems', payload: { order_id: sentPayload.order_id, lines: sentPayload.lines.map((l) => ({ order_item_id: l.order_item_id })) } });
    expect(panel()).toBeNull();
    expect(h.toasts.at(-1)).toMatchObject({ text: 'Order D8 cancelled — it is back in the cart' });
    // the cart has the Naan again; sending it again uses fresh line ids
    expect(m.container.querySelector('.tk-cart, .cart')?.textContent ?? m.text()).toContain('Naan');
    key('F8');
    await flush();
    await tick();
    expect(h.sent).toHaveLength(2);
    expect(h.sent[1]!.payload.order_id).not.toBe(sentPayload.order_id);
    expect(h.sent[1]!.payload.lines[0]!.order_item_id).not.toBe(sentPayload.lines[0]!.order_item_id);
    expect(h.sent[1]!.payload.lines[0]!.item_id).toBe('I5');
    m.unmount();
  });

  it('[R3-07 D-23 (D)] a refused cancel says why and stays on the panel (no silent failure)', async () => {
    const { m, panel, close, btn, commands } = await mustPayFirst(async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'ITEM_WRONG_STAGE', details: { order_item_id: 'x', stage: 'cooking' } } }));
    close();
    await flush();
    m.click(btn('Yes, cancel order')!);
    await flush();
    expect(commands).toHaveLength(1);
    expect(panel(), 'the order is still on the panel').not.toBeNull();
    expect(panel()!.querySelector('[role="alert"]')?.textContent ?? '').toContain('Could not cancel');
    m.unmount();
  });

  // ⚠️ 12 v1.6 (QA R3-07, owner D-23 2026-12-21, part A): money first, then the kitchen — the blacklisted caller's Send &
  // pay sends the order HELD (`hold: true`: the hub keeps it from the kitchen until paid) and "D8 sent" shows only once
  // the payment closed the bill, never at submit
  it('[R3-07 D-23 (A)] a blacklisted caller\'s Send & pay submits hold: true; no "D8 sent" before the payment', async () => {
    const { h, m, panel } = await mustPayFirst(async () => ({ ok: false, error: { kind: 'network' } }));
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]!.payload).toMatchObject({ order_type: 'delivery', hold: true, delivery: { pay_plan: 'prepaid' } });
    expect(panel()).not.toBeNull();
    expect(h.toasts.map((x) => x.text)).not.toContain('D8 sent');
    m.unmount();
  });

  it('[R3-07 D-23 (A)] a chosen pay-first (not blacklisted) is not held', async () => {
    const h = harness({ answer: async (p) => ({ status: 'sent', result: { order_id: p.order_id, token: 9, groups: [], lines: [], ready_at_ms: null, delivery: { token_label: 'D9', charge_minor: 10_000, promised_at: T + HOUR, address_saved: true } } }) as Answer });
    (h.shell as unknown as { permissions: { allowed: (x: string) => boolean } }).permissions.allowed = (x) => x === 'take-payment';
    knownCaller(h);
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
    await tick();
    m.click(m.buttons().find((b) => (b.textContent ?? '').trim() === 'Pay first')!);
    await flush();
    key('F8');
    await flush();
    await tick();
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]!.payload).toMatchObject({ delivery: { pay_plan: 'prepaid' } });
    expect(h.sent[0]!.payload).not.toHaveProperty('hold');
    m.unmount();
  });

  // ⚠️ 12 v1.6 (QA, owner 2026-12-21 09:31, R3-22 (2) no silent failures): a Send key the screen will not act on says
  // why on screen — the buttons are off, the keys are not (R3-22: Send did nothing, no toast, no order, the cart kept)
  it('[R3-22 (2)] a Send key that cannot send says why: F9 for a must-pay-first caller, F8 at cash at the door, F9 before the order is complete', async () => {
    const h = harness();
    (h.shell as unknown as { permissions: { allowed: (x: string) => boolean } }).permissions.allowed = (x) => x === 'take-payment';
    let blacklisted = true;
    (h.shell as unknown as { api: { query(path: string): Promise<unknown> } }).api.query = async (path: string) => {
      h.queries.push(path);
      if (!path.startsWith('/queries/customer-by-phone')) return { ok: false, error: { kind: 'network' } };
      if (path.includes('03009999999')) return { ok: true, data: { customer: null } };
      return { ok: true, data: { customer: { ...known, blacklist: { blacklisted, open_entries: blacklisted ? 1 : 0, last_at: 1, entries: [] } } } };
    };
    const at = async (phone: string) => {
      const m = h.render();
      await flush();
      pick(m, 'Sides');
      m.click(tile(m, 'Naan'));
      typeIn(m.container.querySelector('input[name="delivery_phone"]'), phone);
      await tick();
      return m;
    };
    // a blacklisted caller pays first: F9 (pay later) says so
    let m = await at('03001234567');
    key('F9');
    await flush();
    expect(h.sent).toHaveLength(0);
    expect(h.toasts.at(-1)).toMatchObject({ text: 'This customer is blacklisted. Take the money first, or ask a manager.', tone: 'warn' });
    m.unmount();
    // cash at the door: F8 (Send & pay is pay-first only) says to use F9
    blacklisted = false;
    m = await at('03001234567');
    const before = h.toasts.length;
    key('F8');
    await flush();
    expect(h.sent).toHaveLength(0);
    expect(h.toasts.length).toBe(before + 1);
    expect(h.toasts.at(-1)).toMatchObject({ text: 'Send & pay is for pay-first orders — press F9 to send', tone: 'warn' });
    m.unmount();
    // a new number with no address yet: F9 says the order is not complete
    m = await at('03009999999');
    key('F9');
    await flush();
    expect(h.sent).toHaveLength(0);
    expect(h.toasts.at(-1)).toMatchObject({ text: 'Not sent — the order is not complete. Fix what it shows, then send.', tone: 'warn' });
    m.unmount();
  });

  it('the takeaway shell: chip row (no category rail), the keyboard search with its keys, the takeaway panes', async () => {
    const h = harness();
    const m = h.render();
    await flush();
    expect(m.container.querySelector('.osc.osc--tk.osc--dl')).not.toBeNull();
    expect(m.container.querySelector('.cats')).toBeNull();
    expect(m.container.querySelector('.pills')).not.toBeNull();
    expect(m.container.querySelector('.tk-kbd')).not.toBeNull();
    expect(m.container.querySelector('.tk-hint')?.textContent).toContain('F3');
    m.unmount();
  });

  it('bug 7 + 14 + 9: a known caller’s saved address is picked; F9 sends; the sent dialog names the caller (no stray dot)', async () => {
    const h = harness({ answer: async () => ({ status: 'sent', result: { order_id: 'O1', token: 41, groups: [], lines: [], ready_at_ms: null, delivery: { token_label: 'D41', charge_minor: 10_000, promised_at: T + HOUR, address_saved: false } } }) as Answer });
    knownCaller(h);
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
    await tick();
    expect(m.container.querySelector<HTMLInputElement>('input[name="delivery_address"]')?.checked).toBe(true);
    expect(sendBtn(m)?.disabled).toBe(false);
    key('F9');
    await flush();
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]!.payload).toMatchObject({ delivery: { address_id: 'AD1', area_id: 'A1' } });
    expect(m.text()).toContain('QA Two');
    m.unmount();
  });

  it('bug 9: F4 holds a delivery draft', async () => {
    const h = harness();
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    typeIn(m.container.querySelector('input[name="delivery_phone"]'), '03001234567');
    await tick();
    key('F4');
    await flush();
    expect((await h.drafts.list('DV1', 'ST1')).filter((d) => d.held)).toHaveLength(1);
    m.unmount();
  });
});

// ⚠️ 12 v1.6 (QA 2026-12-21, R3-21 MAJOR, 2/2): the board drawer's "Add items" writes a draft whose cart is only
// `{ lines: [], adds_to }` (startOrder); the order screen took that as a blank cart — never restored, then removed on
// the first save — so it opened a blank new delivery with no "Adding to D3"
describe('[12 v1.6 §8, QA R3-21] Add items from the board drawer opens in add mode', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }));
  afterEach(() => vi.useRealTimers());

  it('the adds_to draft is restored: "Adding to D3", and the draft is kept', async () => {
    const drafts = createMemoryDraftStore();
    await drafts.put({ draft_id: 'ADD3', device_id: 'DV1', staff_id: 'ST1', order_type: 'delivery', cart: { lines: [], adds_to: { order_id: 'O3', token: 3 } }, updated_at: T - 1_000, held: false });
    const h = harness({ drafts });
    const m = h.render('ADD3');
    await tick();
    await tick();
    expect(m.container.textContent).toContain('Adding to');
    expect(m.container.textContent).toContain('D3');
    expect((await drafts.list('DV1', 'ST1')).find((d) => d.draft_id === 'ADD3')?.cart).toMatchObject({ adds_to: { order_id: 'O3', token: 3 } });
    m.unmount();
  });
});
