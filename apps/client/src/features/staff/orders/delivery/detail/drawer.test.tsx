import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../../test/dom';
import { ShellContext, type Shell } from '../../../shell/hooks';
import { createLiveBus } from '../../../shell/live';
import { createPermissions } from '../../../shell/permissions';
import { createToastBus } from '../../../shell/toast';
import type { OrderViewBody, SeatingLine } from '../../contracts';
import { aLine, at } from '../../takeaway/test-fixtures';
import { DeliveryDrawer, printable, rupeesToMinor } from './DeliveryDrawer';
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
  default_charge_minor: 25_000,
  float_max_minor: 200_000,
  areas: [
    { area_id: 'A1', name: 'Garden Block', travel_ms: 900_000, min_order_minor: null, is_active: true, sort: 0 },
    { area_id: 'A2', name: 'Lake View', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 1 },
  ],
  charge_rules: [{ rule_id: 'R1', area_id: 'A2', min_amount_minor: null, max_amount_minor: null, charge_minor: 15_000 }],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC', category_id: 'delivery_charge' },
};

function setup(o: { row: BoardDelivery; grants: string[]; command?: (type: string, payload: unknown) => unknown }) {
  const live = createLiveBus();
  const lines = [line('L1', 'Grilled Chicken', { line_total_minor: 95_000 }), line('L2', 'Delivery charge', { item_id: 'IT_DELIVERY', line_total_minor: 10_000, stage: null })];
  const query = vi.fn(async (path: string) => {
    if (path === '/queries/delivery-board') return { ok: true, data: { deliveries: [o.row], riders: [] } };
    if (path.startsWith('/queries/bill?')) return { ok: true, data: { bill_id: null, state: 'projected', splits: [], totals_default: { total_minor: 105_000 } } };
    return { ok: false, error: { kind: 'network' } };
  });
  const command = vi.fn(async (type: string, payload: unknown) => (o.command?.(type, payload) as never) ?? { ok: true, data: { changed: true } });
  const orderView = vi.fn(async () => ({ ok: true, data: { kind: 'order', order: view(lines) } }));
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

  it('[DeliveryOut] on the road: Add / address / cancel say why; Delivered sends #3 with the trip', async () => {
    const s = setup({ row: row({ state: 'out', trip_id: 'T1', rider: { staff_id: 'R', name: 'Owais' } }), grants: ['take-order', 'dispatch-delivery'] });
    await show(s);
    expect(q('[data-fact="state"]')!.textContent).toBe('On the road');
    expect(q('[data-fact="rider"]')!.textContent).toContain('Owais');
    for (const k of ['add', 'address', 'cancel']) expect(q(`[data-dd="${k}"] [data-why]`)!.textContent).toBe('Not while it’s out');
    await click('[data-dd="delivered"]');
    expect(s.command).toHaveBeenCalledWith('MarkDeliveryDelivered', { order_id: 'O16', trip_id: 'T1' });
  });

  it('[CameBackWhy] a reason first; Other needs a note; blacklist only for its holder; #4 with a fresh id', async () => {
    const s = setup({ row: row({ state: 'out', trip_id: 'T1' }), grants: ['take-order', 'dispatch-delivery'] });
    await show(s);
    await click('[data-dd="came_back"]');
    expect(q('[data-dd-blacklist]')).toBeNull();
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
  });

  it('[CameBackWhy] a holder of blacklist-customer can blacklist with the reason', async () => {
    const s = setup({ row: row({ state: 'out', trip_id: 'T1' }), grants: ['take-order', 'dispatch-delivery', 'blacklist-customer'] });
    await show(s);
    await click('[data-dd="came_back"]');
    await click('[data-reason="wrong_address"]');
    await click('[data-dd-blacklist]');
    await click('[data-dd-go]');
    expect(s.command.mock.calls[0]![1]).toMatchObject({ reason: 'wrong_address', blacklist: true });
  });

  it('[ChangeAddress] the new area shows its charge and door time first; an Urdu address is refused; #5 typed address', async () => {
    const s = setup({ row: row(), grants: ['take-order'] });
    await show(s);
    await click('[data-dd="address"]');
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
});

describe('[12 §8] helpers', () => {
  it('printable refuses Urdu / Arabic script; rupees to minor', () => {
    expect(printable('House 52, Street 8')).toBe(true);
    expect(printable('گلبرگ')).toBe(false);
    expect(rupeesToMinor('1,500')).toBe(150_000);
    expect(rupeesToMinor('12.5')).toBeNull();
  });
});
