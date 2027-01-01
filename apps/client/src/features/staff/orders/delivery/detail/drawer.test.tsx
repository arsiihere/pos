import { timeText } from '../../../../alerts/labels';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../../test/dom';
import { ShellContext, type Shell } from '../../../shell/hooks';
import { createLiveBus } from '../../../shell/live';
import { createPermissions } from '../../../shell/permissions';
import { createToastBus } from '../../../shell/toast';
import type { OrderViewBody, SeatingLine } from '../../contracts';
import { aLine, at } from '../../takeaway/test-fixtures';
import { setLanguage, t } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { DeliveryDrawer, deliveryErrorKey, printable, rupeesToMinor } from './DeliveryDrawer';
import { LOOKUP_MS } from '../intake/use-intake';
import type { BoardDelivery } from './model';

// 12 v1.4 §8, §11 task 11 (frames DeliveryReady, DeliveryOut, CameBackWhy, CameBack, ChangeAddress, DeliveryCharge):
// one delivery opened from the board — its facts, its greyed actions with why, and #3 / #4 / #5 / #6 as the hub takes them.

const NOW = at(13, 30);

const row = (o: Partial<BoardDelivery> = {}): BoardDelivery => ({
  order_id: 'O16',
  bill_key: 'delivery:2026-12-20:16',
  token_label: 'D16',
  state: 'waiting',
  area_name: 'Garden Block',
  pay_plan: 'cod',
  paid: false,
  cash_due_minor: 174_000,
  promised_at: at(13, 45),
  late: false,
  ready: { points_ready: 1, points: 1 },
  ...o,
});

const line = (id: string, name: string, o: Partial<SeatingLine> = {}): SeatingLine => ({ ...aLine('O16', id, name, o), stage: 'done', fired: true, ...o });

const view = (lines: SeatingLine[]): OrderViewBody =>
  ({
    order_id: 'O16',
    placed_by: { staff_id: 'bina', name: 'Bina' },
    placed_at: at(13, 5),
    follow_up: false,
    cancelled: false,
    billed: false,
    has_phone: true,
    promise_ms: at(13, 45),
    lines,
    order_type: 'takeaway',
    seating_id: null,
  }) as OrderViewBody;

const DELIVERY = {
  enabled: true,
  rider_app_enabled: true, // 12r v0.12 SW-3: off, main's own copy of this file runs (R-OFF)
  default_charge_minor: 25_000,
  float_max_minor: 200_000,
  areas: [
    { area_id: 'A1', name: 'Garden Block', travel_ms: 900_000, min_order_minor: null, is_active: true, sort: 0 },
    { area_id: 'A2', name: 'Lake View', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 1 },
  ],
  charge_rules: [{ rule_id: 'R1', area_id: 'A2', min_amount_minor: null, max_amount_minor: null, charge_minor: 15_000 }],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC', category_id: 'delivery_charge' },
};

function setup(o: { row: BoardDelivery; grants: string[]; command?: (type: string, payload: unknown) => unknown; queries?: Record<string, unknown>; views?: Record<string, OrderViewBody> }) {
  const live = createLiveBus();
  const lines = [line('L1', 'Grilled Chicken', { line_total_minor: 95_000 }), line('L2', 'Delivery charge', { item_id: 'IT_DELIVERY', line_total_minor: 10_000, stage: null })];
  const query = vi.fn(async (path: string) => {
    if (path === '/queries/delivery-board') return { ok: true, data: { deliveries: [o.row], riders: [] } };
    for (const [prefix, answer] of Object.entries(o.queries ?? {})) if (prefix.startsWith('/queries/bill?') && path.startsWith(prefix)) return answer;
    if (path.startsWith('/queries/bill?')) return { ok: true, data: { bill_id: null, state: 'projected', splits: [], totals_default: { total_minor: 105_000 } } };
    for (const [prefix, answer] of Object.entries(o.queries ?? {})) if (path.startsWith(prefix)) return answer;
    return { ok: false, error: { kind: 'network' } };
  });
  const command = vi.fn(async (type: string, payload: unknown) => (o.command?.(type, payload) as never) ?? { ok: true, data: { changed: true } });
  const orderView = vi.fn(async (id: string) => ({ ok: true, data: { kind: 'order', order: o.views?.[id] ?? view(lines) } }));
  const shell = {
    device: { token: 'D', id: 'dev-1', type: 'cashier_kiosk' },
    api: { query, page: vi.fn(), command },
    orders: { orderView },
    config: { snapshot: () => ({ delivery: DELIVERY, items: [] }) },
    live,
    permissions: createPermissions(Object.fromEntries(o.grants.map((g) => [g, { grant: 'allowed', scope: 'branch' }])) as never),
    toasts: createToastBus(),
    clock: { nowMs: () => NOW, utcOffsetMs: 0 },
    me: { staff_id: 'sana', name: 'Sana' },
    online: true,
    phone: false,
    portrait: false,
  } as unknown as Shell;
  return { shell, command, query };
}

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  document.body.innerHTML = '';
});

async function show(s: ReturnType<typeof setup>) {
  m = mount();
  m.render(
    <ShellContext.Provider value={s.shell}>
      <DeliveryDrawer order_id="O16" onClose={() => {}} onAddItems={() => {}} />
    </ShellContext.Provider>,
  );
  await flush();
  return m;
}

/** the customer read (13 Q1) runs once the phone has rested LOOKUP_MS */
const looked = async () => {
  await new Promise((r) => setTimeout(r, LOOKUP_MS + 20));
  await flush();
};
const q = (sel: string) => document.body.querySelector(sel) as HTMLElement | null;
const click = async (sel: string) => {
  q(sel)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await flush();
};
const type = async (sel: string, value: string) => {
  const el = q(sel) as HTMLInputElement | HTMLSelectElement;
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  await flush();
};

describe('[12 §8] one delivery opened', () => {
  it('[DeliveryReady] D16, area, Ready, door time, Collect, no rider; the food lines and the charge line apart', async () => {
    const v = await show(setup({ row: row(), grants: ['take-order'] }));
    expect(q('.tk-tv__tok')!.textContent).toBe('D16');
    expect(q('.tk-tv__who b')!.textContent).toBe('Garden Block');
    expect(q('[data-fact="state"]')!.textContent).toBe('Ready');
    expect(q('[data-fact="door"]')!.textContent).toContain('1:45');
    expect(q('[data-fact="money"]')!.textContent).toContain('Collect');
    expect(q('[data-fact="money"]')!.textContent).toContain('1,740');
    expect(q('[data-fact="rider"]')!.textContent).toContain('—');
    expect([...v.container.ownerDocument.querySelectorAll('.tk-il[data-line] b')].map((b) => b.textContent)).toEqual(['Grilled Chicken', 'Delivery charge']);
    // the charge is a manager's (remove-service-charge): offered, greyed with why
    expect(q('[data-dd="charge"]')!.getAttribute('aria-disabled')).toBe('true');
    expect(q('[data-dd="charge"] [data-why]')!.textContent).toBe('Manager only');
    expect(q('[data-dd="delivered"]')).toBeNull();
  });

  // ⚠️ 12r QA R-14 (12r v0.12 RC-2): the minute of the tap
  it('[R-14] Delivered and Came back say when', async () => {
    await show(setup({ row: row({ state: 'delivered', trip_id: 'T1', delivered_at: NOW - 7 * 60_000 }), grants: ['take-order'] }));
    expect(q('[data-fact="state"]')!.textContent).toBe(`Delivered ${timeText(NOW - 7 * 60_000, 0)}`);
    m!.unmount();
    await show(setup({ row: row({ state: 'came_back', came_back_reason: 'refused', trip_id: 'T1', came_back_at: NOW - 9 * 60_000 }), grants: ['take-order'] }));
    expect(q('[data-fact="state"]')!.textContent).toBe(`Came back ${timeText(NOW - 9 * 60_000, 0)}`);
  });

  it('[DeliveryOut] on the road: Add / address / cancel say why; Delivered sends #3 with the trip', async () => {
    const s = setup({ row: row({ state: 'out', trip_id: 'T1', rider: { staff_id: 'R', name: 'Owais' } }), grants: ['take-order', 'dispatch-delivery'] });
    await show(s);
    expect(q('[data-fact="state"]')!.textContent).toBe('On the road');
    expect(q('[data-fact="rider"]')!.textContent).toContain('Owais');
    for (const k of ['add', 'address', 'cancel']) expect(q(`[data-dd="${k}"] [data-why]`)!.textContent).toBe('Not while it’s out');
    await click('[data-dd="delivered"]');
    expect(s.command).toHaveBeenCalledWith('MarkDeliveryDelivered', { order_id: 'O16', trip_id: 'T1' });
  });

  it('[CameBackWhy] a reason first; Other needs a note; ⚠️ 12 v1.5 DR-16: the non-holder gets the ask tick, unticked; #4 with a fresh id', async () => {
    const s = setup({ row: row({ state: 'out', trip_id: 'T1' }), grants: ['take-order', 'dispatch-delivery'] });
    await show(s);
    await click('[data-dd="came_back"]');
    expect(q('[data-dd-blacklist]')).toBeNull();
    expect((q('[data-dd-ask-blacklist]') as HTMLInputElement).checked).toBe(false);
    expect(q('[data-dd-go]')!.getAttribute('aria-disabled')).toBe('true');
    await click('[data-reason="other"]');
    expect(q('[data-dd-go]')!.getAttribute('aria-disabled')).toBe('true');
    await type('[data-dd-note]', 'Gate locked');
    await click('[data-dd-go]');
    const [type0, payload] = s.command.mock.calls[0]!;
    expect(type0).toBe('MarkDeliveryCameBack');
    expect(payload).toMatchObject({ order_id: 'O16', trip_id: 'T1', reason: 'other', note: 'Gate locked' });
    expect((payload as { came_back_id: string }).came_back_id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(payload).not.toHaveProperty('blacklist');
    expect(payload).not.toHaveProperty('ask_blacklist');
  });

  it('QA 2026-12-20 round 2 bug 34 (⚠️ 12 v1.5 DR-16, 12-Q41): a cashier without blacklist-customer asks a manager — #4 ask_blacklist', async () => {
    const s = setup({ row: row({ state: 'out', trip_id: 'T1' }), grants: ['take-order', 'dispatch-delivery'], command: () => ({ ok: true, data: { changed: true, state: 'came_back', blacklist_request: { alert_id: 'AL1', changed: true } } }) });
    await show(s);
    const toast = vi.spyOn(s.shell.toasts, 'show');
    await click('[data-dd="came_back"]');
    expect(q('[data-dd-ask-blacklist]')!.closest('label')!.textContent).toBe('Ask a manager to blacklist this number');
    await click('[data-reason="wrong_address"]');
    await click('[data-dd-ask-blacklist]');
    await click('[data-dd-go]');
    expect(s.command.mock.calls[0]![1]).toMatchObject({ reason: 'wrong_address', ask_blacklist: true });
    expect(s.command.mock.calls[0]![1]).not.toHaveProperty('blacklist');
    expect(toast).toHaveBeenCalledWith({ text: 'D16 came back — a manager was asked to blacklist the number. Waiting for a manager', tone: 'ok' });
  });

  it('[12r QA R-59] the blacklist request says who it waits for', async () => {
    const s = setup({
      row: row({ state: 'out', trip_id: 'T1' }),
      grants: ['take-order', 'dispatch-delivery'],
      command: () => ({ ok: true, data: { changed: true, state: 'came_back', blacklist_request: { alert_id: 'AL1', changed: true } } }),
      queries: { '/queries/my-requests': { ok: true, data: { requests: [{ alert_id: 'AL0', waiting_for: ['Sana'] }, { alert_id: 'AL1', waiting_for: ['Arif', 'Imran'] }] } } },
    });
    await show(s);
    const toast = vi.spyOn(s.shell.toasts, 'show');
    await click('[data-dd="came_back"]');
    await click('[data-reason="wrong_address"]');
    await click('[data-dd-ask-blacklist]');
    await click('[data-dd-go]');
    expect(toast).toHaveBeenCalledWith({ text: 'D16 came back — a manager was asked to blacklist the number. Waiting for Arif, Imran', tone: 'ok' });
  });

  it('[CameBackWhy] a holder of blacklist-customer can blacklist with the reason', async () => {
    const s = setup({ row: row({ state: 'out', trip_id: 'T1' }), grants: ['take-order', 'dispatch-delivery', 'blacklist-customer'] });
    await show(s);
    await click('[data-dd="came_back"]');
    await click('[data-reason="wrong_address"]');
    expect(q('[data-dd-ask-blacklist]')).toBeNull();
    await click('[data-dd-blacklist]');
    await click('[data-dd-go]');
    expect(s.command.mock.calls[0]![1]).toMatchObject({ reason: 'wrong_address', blacklist: true });
  });

  it('[ChangeAddress] the new area shows its charge and door time first; an Urdu address is refused; #5 typed address', async () => {
    const s = setup({ row: row(), grants: ['take-order'] });
    await show(s);
    await click('[data-dd="address"]');
    expect(q('[data-dd-preview]')!.textContent).toContain(t('dd.addr.charge_kept')); // the same area never re-prices (12 CH-5, QA R-55)
    await type('[data-dd-area]', 'A2');
    // preview: the rules' 150 for Lake View; door = promise − old ride (15 min) + new ride (20 min)
    expect(q('[data-dd-preview]')!.textContent).toContain('150');
    expect(q('[data-dd-preview]')!.textContent).toContain('1:50');
    await type('[data-dd-text]', 'گلبرگ');
    expect(q('[data-dd-english]')).not.toBeNull();
    expect(q('[data-dd-go]')!.getAttribute('aria-disabled')).toBe('true');
    await type('[data-dd-text]', 'Tower 2, Flat 504');
    await type('[data-dd-landmark]', 'Lift on the left');
    await click('[data-dd-go]');
    expect(s.command).toHaveBeenCalledWith('SetDeliveryAddress', { order_id: 'O16', area_id: 'A2', address_text: 'Tower 2, Flat 504', landmark: 'Lift on the left' });
  });

  it('[DeliveryCharge] presets from the rules; why is needed; #6 with a note id; a lock refusal is told', async () => {
    const s = setup({
      row: row(),
      grants: ['take-order', 'remove-service-charge'],
      command: () => ({ ok: false, error: { kind: 'api', status: 409, code: 'DELIVERY_CHARGE_LOCKED', details: {} } }),
    });
    const toast = vi.spyOn(s.shell.toasts, 'show');
    await show(s);
    await click('[data-dd="charge"]');
    expect([...document.body.querySelectorAll('[data-preset]')].map((b) => b.getAttribute('data-preset'))).toEqual(['0', '15000', '25000']);
    await click('[data-preset="0"]');
    expect(q('[data-dd-go]')!.getAttribute('aria-disabled')).toBe('true');
    await type('[data-dd-reason]', 'Regular customer');
    await click('[data-dd-go]');
    expect(s.command.mock.calls[0]![0]).toBe('SetDeliveryCharge');
    expect(s.command.mock.calls[0]![1]).toMatchObject({ order_id: 'O16', amount_minor: 0, reason: 'Regular customer' });
    expect(toast).toHaveBeenCalledWith({ text: 'The delivery charge can no longer be changed.', tone: 'warn' });
  });

  it('[QA R-55] a bill that waits for the bag says so, not "while the rider is out"', () => {
    const frozen = (state: string) => deliveryErrorKey({ kind: 'api', status: 409, code: 'DELIVERY_BILL_FROZEN', details: { state } } as never);
    expect([frozen('came_back'), frozen('out')]).toEqual(['errors.bag_not_checked', 'errors.DELIVERY_BILL_FROZEN']);
    // QA R-53: a correction while a request for it waits says so
    const changed = (details: Record<string, unknown>) => deliveryErrorKey({ kind: 'api', status: 409, code: 'DELIVERY_STATE_CHANGED', details } as never);
    expect([changed({ state: 'came_back', reason: 'request_open' }), changed({ state: 'out' })]).toEqual(['errors.DELIVERY_STATE_CHANGED.request_open', 'errors.DELIVERY_STATE_CHANGED']);
  });
});

const v15 = (o: Partial<BoardDelivery> = {}): BoardDelivery =>
  row({ customer_name: 'Rania', phone: '03000004692', address_text: 'House 52, Street 8', landmark: 'Next to the park', placed_by_name: 'Bina', placed_at: at(13, 5), ...o });

describe('[12 v1.5 §8, DR-1 – DR-3, DR-6, DR-7] one delivery opened: the v1.5 parts', () => {
  it('[DeliveryReady] the customer, address, landmark, phone and Taken by; Pays with and bring', async () => {
    await show(setup({ row: v15({ pays_with_minor: 200_000, change_minor: 26_000 }), grants: ['take-order'] }));
    expect(q('.tk-tv__who b')!.textContent).toBe('Rania');
    expect(q('.tk-tv__who small')!.textContent).toBe('Taken by Bina at 1:05 PM');
    const c = q('[data-dd-contact]')!.textContent!;
    for (const x of ['Garden Block', 'House 52, Street 8', 'Next to the park', '03000004692']) expect(c).toContain(x);
    expect(q('[data-dd-change]')!.textContent).toBe('Pays with Rs 2,000, bring Rs 260');
  });

  it('without the v1.5 fields (another screen / an older hub) the drawer keeps the area and no contact block', async () => {
    await show(setup({ row: row(), grants: ['take-order'] }));
    expect(q('.tk-tv__who b')!.textContent).toBe('Garden Block');
    expect(q('[data-dd-contact]')).toBeNull();
    expect(q('[data-dd-change]')).toBeNull();
  });

  it('[DeliveryReady] Print slip again sends #13 with a fresh reprint id', async () => {
    const s = setup({ row: v15(), grants: ['take-order'] });
    await show(s);
    await click('[data-dd="reprint"]');
    expect(s.command.mock.calls[0]![0]).toBe('ReprintRiderSlip');
    expect(s.command.mock.calls[0]![1]).toMatchObject({ order_id: 'O16' });
    expect((s.command.mock.calls[0]![1] as { reprint_id: string }).reprint_id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  it('QA 2026-12-20 bug 26: the charge row reads the screen label in the screen language, not the bill name', async () => {
    setLanguage('ur');
    try {
      await show(setup({ row: v15(), grants: ['take-order'] }));
      expect(q('[data-line="charge"] b')!.textContent).toBe('ڈلیوری چارج');
    } finally {
      setLanguage('en');
    }
  });

  it('QA 2026-12-20 bug 16: Print slip again with no slip printer (#13 printed: false) says so, never "sent"', async () => {
    const s = setup({ row: v15(), grants: ['take-order'], command: () => ({ ok: true, data: { changed: true, printed: false } }) });
    await show(s);
    const toast = vi.spyOn(s.shell.toasts, 'show');
    await click('[data-dd="reprint"]');
    expect(toast).toHaveBeenCalledWith({ text: 'No slip printer is set up — the slip was not printed', tone: 'warn' });
  });

  it('QA 2026-12-20 bug 16: a printed reprint still says it was sent', async () => {
    const s = setup({ row: v15(), grants: ['take-order'], command: () => ({ ok: true, data: { changed: true, printed: true } }) });
    await show(s);
    const toast = vi.spyOn(s.shell.toasts, 'show');
    await click('[data-dd="reprint"]');
    expect(toast).toHaveBeenCalledWith({ text: 'Slip for D16 sent to the printer', tone: 'ok' });
  });

  it('[DeliveryNotPaid] Collect at the door instead sends #14 COD', async () => {
    const s = setup({ row: v15({ pay_plan: 'prepaid' }), grants: ['take-order'] });
    await show(s);
    await click('[data-dd="pay_plan"]');
    expect(s.command).toHaveBeenCalledWith('SetDeliveryPayPlan', { order_id: 'O16', pay_plan: 'cod' });
  });

  it('[DeliveryNotPaid] a blacklisted number: the cash-once ask goes to a manager, and #14 goes with the approved permit', async () => {
    const card = { customer_id: 'C1', contact_visible: true, name: 'Rania', phones: [], addresses: [], blacklist: { blacklisted: true, open_entries: 1, last_at: 5, entries: [] }, tags: [], archived: false };
    let approved = false;
    const s = setup({
      row: v15({ pay_plan: 'prepaid' }),
      grants: ['take-order'],
      queries: {
        '/queries/customer-by-phone': { ok: true, data: { customer: card } },
        '/queries/my-requests': { ok: true, data: { requests: [{ alert_id: '01HZZZZZZZZZZZZZZZZZZZZZZZ', kind: 'blacklisted_cod', state: 'approved', close_reason: null, decision: null, answerer_name: null, raised_at: 1, waiting_ms: 0, ask_in_person: false, lock: { table_code: null, point_code: null, requester_name: null, device_name: null, kind_label_key: 'k' } }] } },
      },
      command: (type) => {
        if (type === 'SetDeliveryPayPlan' && !approved) return { ok: false, error: { kind: 'api', status: 409, code: 'DELIVERY_PREPAID_ONLY', details: { open_entries: 1, last_at: 5 } } };
        if (type === 'RequestBlacklistedCod') {
          approved = true;
          return { ok: true, data: { pending: { alert_id: '01HZZZZZZZZZZZZZZZZZZZZZZZ', sent_to: ['Imran'] } } };
        }
        return undefined;
      },
    });
    await show(s);
    await looked();
    await click('[data-dd="pay_plan"]');
    expect(q('[data-dd-permit]')).not.toBeNull();
    await click('[data-dd-permit-ask]');
    // ⚠️ 12 v1.6 #7 (owner 12-Q51): the ask names this delivery, so the manager's card shows its D-number and cash due
    expect(s.command).toHaveBeenCalledWith('RequestBlacklistedCod', { customer_id: 'C1', order_id: 'O16' });
    await flush();
    await click('[data-dd="pay_plan"]');
    expect(s.command).toHaveBeenLastCalledWith('SetDeliveryPayPlan', { order_id: 'O16', pay_plan: 'cod', permit_alert_id: '01HZZZZZZZZZZZZZZZZZZZZZZZ' });
  });

  it('[QA R-55] a dish a manager made free says so and costs Rs 0, one of two costs the other', async () => {
    const add = { ...view([line('L8', 'Naan', { units: 1, live_units: 1, comped_units: 1, line_total_minor: 150_000 }), line('L9', 'Karahi', { units: 2, live_units: 2, comped_units: 1, line_total_minor: 300_000 })]), order_id: 'O17' } as OrderViewBody;
    await show(
      setup({
        row: v15(),
        grants: ['take-order'],
        queries: { '/queries/open-orders': { ok: true, data: { orders: [{ order_id: 'O17', order_type: 'delivery', table_key: 'delivery:2026-12-20:16' }] } } },
        views: { O17: add },
      }),
    );
    const shown = (id: string) => [q(`[data-line="${id}"] [data-line-free]`)?.textContent, q(`[data-line="${id}"] > .num:last-child`)!.textContent];
    expect(shown('L8')).toEqual([fill(t('stage.badge.comped'), { n: '1' }), 'Rs 0']);
    expect(shown('L9')).toEqual([fill(t('stage.badge.comped'), { n: '1' }), 'Rs 1,500']);
    expect(shown('L1')[0]).toBeUndefined();
  });

  it('[DeliveryReady] an addition to this delivery shows its lines too', async () => {
    const add = { ...view([line('L9', 'Garlic Bread', { line_total_minor: 30_000 })]), order_id: 'O17' } as OrderViewBody;
    await show(
      setup({
        row: v15(),
        grants: ['take-order'],
        queries: { '/queries/open-orders': { ok: true, data: { orders: [{ order_id: 'O16', order_type: 'delivery', table_key: 'delivery:2026-12-20:16' }, { order_id: 'O17', order_type: 'delivery', table_key: 'delivery:2026-12-20:16' }, { order_id: 'O99', order_type: 'delivery', table_key: 'delivery:2026-12-20:99' }] } } },
        views: { O17: add },
      }),
    );
    expect([...document.body.querySelectorAll('.tk-il[data-line] b')].map((b) => b.textContent)).toEqual(['Grilled Chicken', 'Garlic Bread', 'Delivery charge']);
  });

  it('[12 v1.6 (QA) R3-17] a PAID delivery still shows its addition: the additions come from the bill too, not only the open orders', async () => {
    const add = { ...view([line('L9', 'Malai boti', { line_total_minor: 89_000 })]), order_id: 'O17' } as OrderViewBody;
    const billLine = (order_item_id: string, order_id: string) => ({ order_item_id, order_id, name: order_item_id, units: 1 });
    await show(
      setup({
        row: v15({ paid: true }),
        grants: ['take-order'],
        queries: {
          '/queries/bill?': { ok: true, data: { bill_id: 'B1', state: 'closed', splits: [], totals_default: { total_minor: 194_000 }, lines: [billLine('L1', 'O16'), billLine('L2', 'O16'), billLine('L9', 'O17')] } },
          '/queries/open-orders': { ok: true, data: { orders: [] } }, // billed orders are not open
        },
        views: { O17: add },
      }),
    );
    expect([...document.body.querySelectorAll('.tk-il[data-line] b')].map((b) => b.textContent)).toEqual(['Grilled Chicken', 'Malai boti', 'Delivery charge']);
  });

  it('[CancelDelivery, test 18, review F-6] Cancel covers the root and every live addition: both orders\' lines in one sheet', async () => {
    const add = { ...view([line('L9', 'Garlic Bread', { line_total_minor: 30_000, stage: null, fired: false })]), order_id: 'O17' } as OrderViewBody;
    await show(
      setup({
        row: v15(),
        grants: ['take-order'],
        queries: { '/queries/open-orders': { ok: true, data: { orders: [{ order_id: 'O16', order_type: 'delivery', table_key: 'delivery:2026-12-20:16' }, { order_id: 'O17', order_type: 'delivery', table_key: 'delivery:2026-12-20:16' }] } } },
        views: { O17: add },
      }),
    );
    await click('[data-dd="cancel"]');
    const rows = [...document.body.querySelectorAll('.tk-remove [data-line]')].map((r) => r.getAttribute('data-line'));
    expect(rows).toContain('L9');
    expect(rows).toContain('L1');
  });

  // ⚠️ 12 v1.6 (QA) bug 12 (CH-2): a cashier took the manager-only charge off through Cancel ("No kitchen — serve when
  // ready" + Remove) — the sheet lists the food only; the hub takes the charge with the last food line
  it('[12 v1.6 (QA) bug 12] the Cancel sheet never lists the delivery charge line', async () => {
    await show(setup({ row: v15(), grants: ['take-order'] }));
    await click('[data-dd="cancel"]');
    const rows = [...document.body.querySelectorAll('.tk-remove [data-line]')].map((r) => r.getAttribute('data-line'));
    expect(rows).toContain('L1');
    expect(rows).not.toContain('L2');
    expect(document.body.querySelector('.tk-remove')!.textContent).not.toContain('Delivery charge');
  });

  it('[CancelDelivery, test 18, D-5] a cooked line offers Void (approval) in the cancel sheet and opens the 04 Void sheet for its own order', async () => {
    const add = { ...view([line('L9', 'Garlic Bread', { line_total_minor: 30_000 })]), order_id: 'O17' } as OrderViewBody;
    const s = setup({
      row: v15(),
      grants: ['take-order'],
      queries: { '/queries/open-orders': { ok: true, data: { orders: [{ order_id: 'O17', order_type: 'delivery', table_key: 'delivery:2026-12-20:16' }] } } },
      views: { O17: add },
    });
    (s.shell as unknown as { permissions: ReturnType<typeof createPermissions> }).permissions = createPermissions({ 'take-order': { grant: 'allowed', scope: 'branch' }, 'void-item': { grant: 'requires_approval', scope: 'branch' } } as never);
    await show(s);
    await click('[data-dd="cancel"]');
    const chips = [...document.body.querySelectorAll('.tk-remove [data-remove-block] .tk-remove__void')];
    expect(chips.length).toBeGreaterThanOrEqual(2); // L1 (root, cooked) and L9 (addition, cooked)
    const l9 = document.body.querySelector('.tk-remove [data-line="L9"] .tk-remove__void') as HTMLElement;
    l9.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();
    expect(document.body.querySelector('.tk-remove')).toBeNull();
    expect(document.body.querySelector('[data-void-sheet], .qline, .vts')).not.toBeNull();
  });

  it('[ChangeAddress] a saved address can be picked (#5 address_id); a paused area and an unprintable address are told in the sheet', async () => {
    const card = {
      customer_id: 'C1',
      contact_visible: true,
      name: 'Rania',
      phones: [],
      addresses: [{ address_id: 'AD2', label: 'office', area_id: 'A2', area_name: 'Lake View', address_text: 'Tower 2, Flat 504', landmark: null, last_used_at: 1 }],
      blacklist: { blacklisted: false, open_entries: 0, last_at: null, entries: [] },
      tags: [],
      archived: false,
    };
    let n = 0;
    const s = setup({
      row: v15(),
      grants: ['take-order'],
      queries: { '/queries/customer-by-phone': { ok: true, data: { customer: card } } },
      command: () => {
        n += 1;
        if (n === 1) return { ok: false, error: { kind: 'api', status: 409, code: 'DELIVERY_AREA_PAUSED', details: {} } };
        if (n === 2) return { ok: false, error: { kind: 'api', status: 400, code: 'VALIDATION_FAILED', details: { issues: [{ path: 'landmark', message: 'not_printable' }] } } };
        return undefined;
      },
    });
    await show(s);
    await looked();
    await click('[data-dd="address"]');
    await click('[data-dd-saved="AD2"]');
    expect((q('[data-dd-area]') as HTMLSelectElement).value).toBe('A2');
    await click('[data-dd-go]');
    expect(s.command.mock.calls[0]![1]).toEqual({ order_id: 'O16', area_id: 'A2', address_id: 'AD2' });
    expect(q('[data-dd-addr-error]')!.textContent).toBe('Deliveries to this area are paused for now.');
    await click('[data-dd-go]');
    expect(q('[data-dd-addr-error]')!.textContent).toBe('Write the address in English letters: the slip printer can’t print Urdu.');
    expect(q('[data-dd-go]')).not.toBeNull(); // the sheet stays open on a refusal
  });
});

describe('[12 §8] helpers', () => {
  it('printable refuses Urdu / Arabic script; rupees to minor', () => {
    expect(printable('House 52, Street 8')).toBe(true);
    expect(printable('گلبرگ')).toBe(false);
    expect(rupeesToMinor('1,500')).toBe(150_000);
    expect(rupeesToMinor('12.5')).toBeNull();
  });
});

// ⚠️ 12 v1.6 D-6 (05 v1.0.99 BL-3): a paid delivery's Cancel raises one ReturnFromInvoice { lines: 'all' } per live sale
// invoice of its key (a split bill has several), together, one approval each; the refund is cash, owed until it leaves.
describe('[12 v1.6 D-6, BL-3] paid cancel: one return per receipt', () => {
  const split = (n: number, invoice_id: string, ref: string, left: boolean) => ({
    split_id: `S${n}`,
    split_no: n,
    state: 'closed',
    balance_minor: 0,
    totals: { as_paid: { total_minor: 50_000 } },
    invoice: { invoice_id, invoice_ref: ref, fiscal_number: null, fiscal_state: null, lines: [{ order_item_id: 'L1', units: 1, returned_units: left ? 0 : 1 }] },
  });
  const paidBill = { ok: true, data: { bill_id: 'B16', state: 'closed', splits: [split(1, 'INV-1', 'R-101', true), split(2, 'INV-2', 'R-102', true), split(3, 'INV-3', 'R-103', false)], totals_default: { total_minor: 0 } } };
  const asked: Array<{ type: string; payload: unknown }> = [];
  const command = (type: string, payload: unknown) => {
    asked.push({ type, payload });
    if (type === 'ReturnFromInvoice') return { ok: true, data: { pending: { alert_id: `AL-${(payload as { invoice_id: string }).invoice_id}` }, return_id: 'RT', credit_minor: 50_000 } };
    return undefined;
  };

  it('a WAITING paid delivery: Cancel lists the live receipts and asks one return each (delivery_cancelled, wastage)', async () => {
    asked.length = 0;
    await show(setup({ row: row({ paid: true, pay_plan: 'prepaid' }), grants: ['take-order', 'take-payment'], queries: { '/queries/bill?': paidBill }, command }));
    await click('[data-dd="cancel"]');
    expect(q('[data-paid-cancel]')).not.toBeNull();
    expect([...document.body.querySelectorAll('[data-pc-receipt]')].map((e) => e.textContent)).toEqual(['R-101', 'R-102']);
    expect(q('[data-paid-cancel]')!.textContent).toContain('cash');
    await click('[data-pc-ask]');
    expect(asked.filter((a) => a.type === 'ReturnFromInvoice').map((a) => a.payload)).toEqual([
      { invoice_id: 'INV-1', lines: 'all', reason_code: 'delivery_cancelled', disposition: 'wastage' },
      { invoice_id: 'INV-2', lines: 'all', reason_code: 'delivery_cancelled', disposition: 'wastage' },
    ]);
    expect(q('[data-pc-asked]')).not.toBeNull();
  });

  it('a CAME_BACK paid delivery: back to stock → delivery_came_back, moved', async () => {
    asked.length = 0;
    await show(setup({ row: row({ paid: true, pay_plan: 'prepaid', state: 'came_back' }), grants: ['take-order', 'take-payment'], queries: { '/queries/bill?': paidBill }, command }));
    await click('[data-dd="cancel"]');
    await click('[data-pc-disp="moved"]');
    await click('[data-pc-ask]');
    expect(asked.filter((a) => a.type === 'ReturnFromInvoice').map((a) => a.payload)).toEqual([
      { invoice_id: 'INV-1', lines: 'all', reason_code: 'delivery_came_back', disposition: 'moved' },
      { invoice_id: 'INV-2', lines: 'all', reason_code: 'delivery_came_back', disposition: 'moved' },
    ]);
  });

  it('without take-payment the sheet says why and asks nothing; a refusal is told in the sheet', async () => {
    asked.length = 0;
    await show(setup({ row: row({ paid: true, pay_plan: 'prepaid' }), grants: ['take-order'], queries: { '/queries/bill?': paidBill }, command }));
    await click('[data-dd="cancel"]');
    expect((q('[data-pc-ask]') as HTMLButtonElement | null)?.disabled ?? true).toBe(true);
    expect(asked).toEqual([]);
    m?.unmount();
    m = null;
    const refuse = (type: string) => (type === 'ReturnFromInvoice' ? { ok: false, error: { kind: 'api', code: 'RETURN_PENDING', details: {} } } : undefined);
    await show(setup({ row: row({ paid: true, pay_plan: 'prepaid' }), grants: ['take-order', 'take-payment'], queries: { '/queries/bill?': paidBill }, command: refuse }));
    await click('[data-dd="cancel"]');
    await click('[data-pc-ask]');
    expect(q('[data-pc-err]')).not.toBeNull();
    expect(q('[data-pc-asked]')).toBeNull();
  });
});

// 12 delivery QA ui (owner QA 2026-12-20, bugs 18, 22; 12 v1.6 §8 drawer): the order note shown, an unpaid delivery
// shows its amount, Escape closes the drawer (not under an open sheet), the picked charge preset is marked and fills
// Amount, the same amount says "No change" before Save
describe('[12 v1.6 §8 drawer; QA bugs 18, 22] notes, amounts, Escape, the charge sheet', () => {
  it('the order note is shown in the drawer', async () => {
    const lines = [line('L1', 'Grilled Chicken', { line_total_minor: 95_000 })];
    await show(setup({ row: v15(), grants: ['take-order'], views: { O16: { ...view(lines), order_note: 'Ring twice, baby asleep' } } }));
    expect(q('[data-dd-order-note]')!.textContent).toBe('Order note: Ring twice, baby asleep');
  });

  it('no order note → no note line', async () => {
    await show(setup({ row: v15(), grants: ['take-order'] }));
    expect(q('[data-dd-order-note]')).toBeNull();
  });

  it('an unpaid pay-first delivery shows Total with its amount and Not paid', async () => {
    await show(setup({ row: v15({ pay_plan: 'prepaid', cash_due_minor: 0 }), grants: ['take-order'] }));
    const money = q('[data-fact="money"]')!.textContent!;
    expect(money).toContain('Total');
    expect(money).toContain('1,050');
    expect(money).toContain('Not paid');
  });

  it('Escape closes the drawer; with a sheet open it leaves the drawer', async () => {
    const closed: string[] = [];
    m = mount();
    const s = setup({ row: row(), grants: ['take-order', 'remove-service-charge'] });
    m.render(
      <ShellContext.Provider value={s.shell}>
        <DeliveryDrawer order_id="O16" onClose={() => closed.push('x')} />
      </ShellContext.Provider>,
    );
    await flush();
    await click('[data-dd="charge"]');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    expect(closed).toEqual([]); // the sheet's own Escape closed the sheet only
    expect(q('.dd-sheet--charge')).toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    expect(closed).toEqual(['x']);
  });

  it('a preset is marked and fills Amount; a typed amount marks its preset; the current amount says No change and Save is off', async () => {
    await show(setup({ row: row(), grants: ['take-order', 'remove-service-charge'] }));
    await click('[data-dd="charge"]');
    await click('[data-preset="15000"]');
    expect(q('[data-preset="15000"]')!.getAttribute('aria-pressed')).toBe('true');
    expect((q('[data-dd-amount]') as HTMLInputElement).value).toBe('150');
    await type('[data-dd-amount]', '250');
    expect(q('[data-preset="25000"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(q('[data-preset="15000"]')!.getAttribute('aria-pressed')).toBe('false');
    await type('[data-dd-reason]', 'Regular customer');
    expect(q('[data-dd-go]')!.getAttribute('aria-disabled')).toBe('false');
    await type('[data-dd-amount]', '100'); // the delivery's charge now (Rs 100)
    expect(q('[data-dd-same]')!.textContent).toBe('No change: the charge is already Rs 100');
    expect(q('[data-dd-go]')!.getAttribute('aria-disabled')).toBe('true');
  });
});

// 12 delivery QA ui (owner QA round 2, bug 35; 12 v1.6 D-4, Q1 came_back_note): the chosen came-back reason is marked,
// and the note typed with it is shown afterwards with the reason
describe('[12 v1.6 D-4; QA bug 35] came back: the chosen reason, the note shown later', () => {
  it('the picked reason is pressed (marked); the others are not', async () => {
    await show(setup({ row: row({ state: 'out', trip_id: 'T1' }), grants: ['take-order', 'dispatch-delivery'] }));
    await click('[data-dd="came_back"]');
    await click('[data-reason="other"]');
    expect(q('[data-reason="other"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(q('[data-reason="refused"]')!.getAttribute('aria-pressed')).toBe('false');
  });

  it('a came-back delivery shows its reason and the typed note', async () => {
    await show(setup({ row: row({ state: 'came_back', came_back_reason: 'other', came_back_note: 'Gate locked, nobody home' }), grants: ['take-order'] }));
    const banner = q('[data-came-back="other"]')!;
    expect(banner.textContent).toContain('Gate locked, nobody home');
    expect(q('[data-came-back-note]')!.textContent).toBe('Gate locked, nobody home');
  });
});

// ⚠️ 12 v1.6 (QA, owner 2026-12-21 21:15, D-24 → R3-26): the board's Needs a look Cancel opens the drawer on its own
// Cancel — the unpaid TkRemove (D-5) or, for a paid key, PaidCancel (D-6); money rules unchanged
describe('[12 v1.6 D-24; QA R3-26] start: cancel', () => {
  async function showAt(s: ReturnType<typeof setup>) {
    m = mount();
    m.render(
      <ShellContext.Provider value={s.shell}>
        <DeliveryDrawer order_id="O16" onClose={() => {}} start="cancel" />
      </ShellContext.Provider>,
    );
    await flush();
    await flush();
  }
  it('an unpaid WAITING delivery opens on the Cancel sheet', async () => {
    await showAt(setup({ row: row({ kitchen_dropped: { no_tap_ms: 14_400_000 } }), grants: ['take-order'] }));
    expect(document.body.querySelector('.tk-remove')).not.toBeNull();
  });
  it('without take-order no sheet opens', async () => {
    await showAt(setup({ row: row({ kitchen_dropped: { no_tap_ms: 14_400_000 } }), grants: ['dispatch-delivery'] }));
    expect(document.body.querySelector('.tk-remove')).toBeNull();
  });
});

// ⚠️ 12 v1.6 (QA, owner D-28, R3-15): a delivery carried from an earlier business day says "Carried" on the drawer's tag
describe('[12 v1.6 D-28 R3-15] a carried delivery opened', () => {
  it('"D16 2026-12-21" reads "D16 · Carried · 21 Dec" in the head and the dialog name; never the raw date', async () => {
    await show(setup({ row: row({ token_label: 'D16 2026-12-21' }), grants: ['take-order'] }));
    expect(q('.tk-tv__tok')!.textContent).toBe('D16 · Carried · 21 Dec');
    expect(q('.tk-tv__tok .tok-carry')?.textContent).toContain('Carried · 21 Dec'); // QA R3-26 minor: small carry line
    expect(q('section.tk-drawer')!.getAttribute('aria-label')).toBe('D16 · Carried · 21 Dec');
    expect(q('section.tk-drawer')!.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});

// ⚠️ 12 v1.6 (QA R3-26 minors; owner D-28): the cancel sheets name the carried delivery as the board does — never the
// raw "D8 2026-12-21" — and the button that only closes the sheet reads "Keep order", never "Cancel" next to the cancel
describe('[12 v1.6 QA R3-26 minors, D-28] the cancel sheets', () => {
  afterEach(() => setLanguage('en'));
  const paidBill = { ok: true, data: { bill_id: 'B8', state: 'closed', splits: [{ split_id: 'S1', split_no: 1, state: 'closed', balance_minor: 0, totals: { as_paid: { total_minor: 50_000 } }, invoice: { invoice_id: 'INV-1', invoice_ref: 'R-101', fiscal_number: null, fiscal_state: null, lines: [{ order_item_id: 'L1', units: 1, returned_units: 0 }] } }], totals_default: { total_minor: 0 } } };
  it('paid: the title "Cancel D8 · Carried · 21 Dec — it is paid"; the dismiss reads "Keep order" and closes', async () => {
    await show(setup({ row: row({ token_label: 'D8 2026-12-21', paid: true, pay_plan: 'prepaid' }), grants: ['take-order', 'take-payment'], queries: { '/queries/bill?': paidBill } }));
    await click('[data-dd="cancel"]');
    const sheet = q('[data-paid-cancel]')!;
    expect(sheet.textContent!.replace(/[\u2066-\u2069]/g, '')).toContain('Cancel D8 · Carried · 21 Dec — it is paid'); // ltr() isolates the D-number
    expect(sheet.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    const acts = [...sheet.querySelectorAll('.tk-dlg__acts button')].map((b) => b.textContent);
    expect(acts[0]).toBe('Keep order');
    expect(acts).not.toContain('Cancel');
    (sheet.querySelector('.tk-dlg__acts button') as HTMLElement).click();
    await flush();
    expect(q('[data-paid-cancel]')).toBeNull();
  });
  it('unpaid: the title names "D8 · Carried · 21 Dec"; the dismiss reads "Keep order" (Urdu "آرڈر رہنے دیں") and closes', async () => {
    await show(setup({ row: row({ token_label: 'D8 2026-12-21' }), grants: ['take-order'] }));
    await click('[data-dd="cancel"]');
    const sheet = q('.tk-remove')!;
    expect(sheet.querySelector('#tr-t')!.textContent).toContain('D8 · Carried · 21 Dec');
    expect((sheet.querySelector('.tk-dlg__acts button') as HTMLElement).textContent).toBe('Keep order');
    (sheet.querySelector('.tk-dlg__acts button') as HTMLElement).click();
    await flush();
    expect(q('.tk-remove')).toBeNull();
    setLanguage('ur');
    await click('[data-dd="cancel"]');
    expect((q('.tk-remove .tk-dlg__acts button') as HTMLElement).textContent).toBe('آرڈر رہنے دیں');
  });
});

// ⚠️ 12r v0.10 §3.6 RC-9 (12r pseudocode 02 "Other places"): a wrong Came back corrected where the board opens the delivery
describe('[12r RC-9] It was delivered after all', () => {
  const back = row({ state: 'came_back', trip_id: 'T1', came_back_reason: 'refused' });

  it.each(['en', 'ur'] as const)('(%s) asked once, then #3 with after_came_back on the same trip', async (lang) => {
    setLanguage(lang);
    const s = setup({ row: back, grants: ['take-order', 'dispatch-delivery'] });
    await show(s);
    await click('[data-dd="after_all"]');
    expect(s.command).not.toHaveBeenCalled();
    await click('.dd-sheet--after_all [data-dd-go]');
    expect(s.command.mock.calls).toEqual([['MarkDeliveryDelivered', { order_id: 'O16', trip_id: 'T1', after_came_back: true }]]);
    expect(document.querySelector('.dd-sheet--after_all')).toBeNull();
    setLanguage('en');
  });

  it('only on a Came back, and only for dispatch-delivery', async () => {
    for (const [r, grants] of [[back, ['take-order']], [row({ state: 'out', trip_id: 'T1' }), ['dispatch-delivery']], [row(), ['dispatch-delivery']]] as const) {
      await show(setup({ row: r, grants: [...grants] }));
      expect(document.querySelector('[data-dd="after_all"]')).toBeNull();
    }
  });
});

// ⚠️ 12r QA R-12 (12 v1.10 D-5; 12r v0.10 RC-8): the dishes of a delivery on the road are "served"; when it comes back they
// can be cancelled at once, not only 30 min later when the order has left the engine
describe('[12r R-12] Cancel on an unpaid Came back', () => {
  const back = (o: Partial<BoardDelivery> = {}) => row({ state: 'came_back', trip_id: 'T1', came_back_reason: 'refused', ...o });
  const served = (id: string, name: string, o: Partial<SeatingLine> = {}) => line(id, name, { stage: 'served', served_at: at(13, 10), ...o });
  const charge = served('L2', 'Delivery charge', { item_id: 'IT_DELIVERY', line_total_minor: 10_000 });
  const cash = (bag: 'waiting' | 'here' | 'missing' | null) => ({ ok: true, data: { riders: [{ staff_id: 'bilal', came_back: [{ order_id: 'O16', trip_id: 'T1', token_label: 'D16', area_name: 'Garden Block', reason: 'refused', bag, cash_due_minor: 174_000 }] }], extras: [] } });
  function counter(o: { row?: BoardDelivery; lines: SeatingLine[]; bag?: 'waiting' | 'here' | 'missing' | null; mayCash?: boolean; queries?: Record<string, unknown> }) {
    const s = setup({ row: o.row ?? back(), grants: ['take-order'], queries: { '/queries/rider-cash': cash(o.bag === undefined ? 'here' : o.bag), ...o.queries }, views: { O16: view(o.lines) } });
    (s.shell as unknown as { permissions: ReturnType<typeof createPermissions> }).permissions = createPermissions({
      'take-order': { grant: 'allowed', scope: 'branch' },
      'void-item': { grant: 'requires_approval', scope: 'branch' },
      ...(o.mayCash === false ? {} : { 'settle-rider-cash': { grant: 'allowed', scope: 'branch' } }),
    } as never);
    const said: string[] = [];
    s.shell.toasts.subscribe(() => said.push(s.shell.toasts.current()?.text ?? ''));
    return { ...s, said };
  }
  const voids = () => [...document.body.querySelectorAll('.tk-remove [data-line]')].filter((r) => r.querySelector('.tk-remove__void') !== null).map((r) => r.getAttribute('data-line'));

  it.each([
    ['just back', 'served'],
    ['back 30 min (out of the engine)', 'out_of_engine'],
  ] as const)('%s: the dish is there with Void approval, never the charge', async (_name, stage) => {
    await show(counter({ lines: [served('L1', 'QA Handi', { stage }), charge] }));
    await click('[data-dd="cancel"]');
    expect(voids()).toEqual(['L1']);
    expect(document.body.querySelector('.tk-remove')!.textContent).not.toContain('Delivery charge');
  });

  it('two dishes, one of them voided: the other one is there', async () => {
    await show(counter({ lines: [served('L1', 'QA Handi', { live_units: 0, voided_units: 1, stage: 'voided' }), served('L3', 'Naan'), charge] }));
    await click('[data-dd="cancel"]');
    expect(voids()).toEqual(['L3']);
  });

  it.each(['en', 'ur'] as const)('(%s) the bag not answered: the words, no window', async (lang) => {
    setLanguage(lang);
    const s = counter({ lines: [served('L1', 'QA Handi'), charge], bag: 'waiting' });
    await show(s);
    await click('[data-dd="cancel"]');
    expect(document.body.querySelector('.tk-remove')).toBeNull();
    expect(s.said).toEqual([t('errors.bag_not_checked')]);
    setLanguage('en');
  });

  it('one who may not read the riders’ cash: the window opens, nothing is asked of the hub', async () => {
    const s = counter({ lines: [served('L1', 'QA Handi'), charge], mayCash: false });
    await show(s);
    await click('[data-dd="cancel"]');
    expect(voids()).toEqual(['L1']);
    expect(s.query.mock.calls.map((c) => c[0])).not.toContain('/queries/rider-cash');
  });

  it('a delivery that is not back keeps its window: a served dish is not offered', async () => {
    await show(counter({ row: row(), lines: [served('L1', 'QA Handi'), line('L3', 'Naan'), charge] }));
    await click('[data-dd="cancel"]');
    expect(voids()).toEqual(['L3']);
  });

  it('a paid Came back: the refund window as before, also with the bag not answered', async () => {
    const s = counter({ row: back({ paid: true }), lines: [served('L1', 'QA Handi'), charge], bag: 'waiting', queries: { '/queries/bill?': { ok: true, data: { bill_id: 'B1', state: 'closed', splits: [], totals_default: { total_minor: 105_000 }, total_paid_minor: 105_000 } } } });
    await show(s);
    await click('[data-dd="cancel"]');
    expect(document.body.querySelector('.tk-remove')).toBeNull();
    expect(s.said).toEqual([]);
    expect(s.query.mock.calls.map((c) => c[0])).not.toContain('/queries/rider-cash');
  });
});
