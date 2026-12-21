import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { createLiveBus } from '../staff/shell/live';
import { createPermissions } from '../staff/shell/permissions';
import { createToastBus } from '../staff/shell/toast';
import { BillScreen } from './BillScreen';
import type { BillView, BillViewSplit, FiscalStatusView, Totals } from './contracts';

// ⚠️ 12 v1.6 note D-15 (owner D-15 2026-12-21, CH-1; QA R3-07 (5)): the staff bill screen's totals table — the split's
// "Subtotal" without the delivery charge, then "Delivery charge" (the charge line's base, "Free" at 0), when the split's
// charge is known exactly. The setup is BillScreen.test.tsx's, with the snapshot's delivery charge item.

const NOW = Date.UTC(2026, 10, 20, 13, 40);
const tax = (payment_class: 'cash' | 'digital', rate_bp: number, tax_minor: number) => ({ tax_profile_id: 'food', tax_code: 'PST', label: 'Punjab sales tax on services', payment_class, rate_bp, base_minor: 571_000, tax_minor, rate_ref: null });
const totals = (over: Partial<Totals>): Totals => ({ subtotal_minor: 571_000, discount_minor: 0, service_charge_minor: 0, taxes: [], rounding_minor: 0, total_minor: 0, ...over });
const CASH = totals({ taxes: [tax('cash', 1_600, 91_360)], rounding_minor: 40, total_minor: 662_400 });
const CARD = totals({ taxes: [tax('digital', 500, 28_550)], rounding_minor: 50, total_minor: 599_600 });

function split(over: Partial<BillViewSplit> = {}): BillViewSplit {
  return { split_no: 1, state: 'open', plan: null, payments: [], totals: { cash: CASH, digital: CARD, as_paid: CASH }, balance_minor: 662_400, invoice: null, ...over };
}
const line = (id: string, name: string, units: number, base_minor: number, tags: BillView['lines'][number]['tags'] = []) => ({ order_item_id: id, order_id: 'O1', name, units, base_minor, tax_profile_id: 'food', tags, added_after_close: false });

function bill(over: Partial<BillView> = {}): BillView {
  return {
    bill_id: 'B7',
    state: 'open',
    order_type: 'dine_in',
    identifier: 'T7',
    lines: [line('K', 'Chicken Karahi Full', 1, 220_000), line('N', 'Naan', 6, 36_000)],
    splits: [split()],
    currency: { code: 'PKR', exponent: 2 },
    as_of_seq: 3,
    service_charge: { rate_bp: 0, removed: false },
    discount: null,
    totals_default: CASH,
    open_requests: [],
    prints: [],
    blocks: [{ reason: 'balance_due', split_no: 1, details: { split_no: 1, balance_minor: 662_400 } }],
    reopen_count: 0,
    check_printed_at: Date.UTC(2026, 10, 20, 13, 32),
    buyer: { required: false, threshold_minor: null, waived: false },
    ...over,
  };
}

const MODES = [
  { mode_id: 'cash', name: 'Cash', kind: 'cash', payment_class: 'cash', reference_required: false, is_active: true, sort_order: 1, authority_codes: [] },
  { mode_id: 'card', name: 'Card', kind: 'card', payment_class: 'digital', reference_required: false, is_active: true, sort_order: 2, authority_codes: [] },
  { mode_id: 'jazz', name: 'JazzCash', kind: 'wallet', payment_class: 'digital', reference_required: true, is_active: true, sort_order: 3, authority_codes: [] },
  { mode_id: 'old', name: 'Cheque', kind: 'other', payment_class: 'digital', reference_required: false, is_active: false, sort_order: 4, authority_codes: [] },
];

type Answer = { ok: true; data: unknown } | { ok: false; error: { kind: 'api'; status: number; code: string; details: Record<string, unknown> } | { kind: 'network' } };

interface Opts {
  views?: BillView[];
  answers?: Answer[];
  online?: boolean;
  grants?: Record<string, unknown>;
  /** ⚠️ 05 v1.0.103 FB-12: fiscal-status's answer (absent = an older hub) */
  fiscal?: FiscalStatusView;
  /** ⚠️ 05 v1.0.103 FB-13: my-requests answers, in order (the last repeats) */
  requests?: unknown[][];
  /** D-15: false = no delivery block in the snapshot */
  delivery?: false;
}

function setup(o: Opts = {}) {
  const views = [...(o.views ?? [bill()])];
  let last = views[0]!;
  const query = vi.fn(async (path: string) => {
    void path;
    last = views.length > 1 ? views.shift()! : views[0]!;
    return { ok: true as const, data: last };
  });
  const fiscal = vi.fn(async (path: string) => {
    void path;
    return o.fiscal === undefined ? { ok: false as const, error: { kind: 'api' as const, status: 404, code: 'NOT_FOUND', message: '', details: {} } } : { ok: true as const, data: o.fiscal };
  });
  const reqs = [...(o.requests ?? [[]])];
  const mine = async () => ({ ok: true as const, data: { requests: reqs.length > 1 ? reqs.shift()! : reqs[0]! } });
  const queue = [...(o.answers ?? [])];
  const command = vi.fn(async (type: string, payload: unknown, opts?: { commandId?: string }): Promise<Answer> => {
    void type;
    void payload;
    void opts;
    return queue.shift() ?? { ok: true, data: {} };
  });
  const toasts = createToastBus();
  const shell = {
    device: { token: 'D', id: 'dev-1', type: 'cashier_kiosk' },
    // ⚠️ 05 v1.0.103 FB-12: the screen reads fiscal-status once (the Final buttons) — answered as an older hub, outside
    // the `query` spy, so the counts below stay the bill reads
    api: { query: (path: string) => (path === '/queries/fiscal-status' ? fiscal(path) : path === '/queries/my-requests' ? mine() : query(path)), command },
    live: createLiveBus(),
    toasts,
    permissions: createPermissions({ 'take-payment': { grant: 'allowed', scope: 'branch' }, ...o.grants } as never),
    config: { config: () => null, snapshot: () => ({ currency_code: 'PKR', billing: { payment_modes: MODES }, delivery: o.delivery === false ? null : { enabled: true, charge_item: { item_id: 'charge-item', name: 'Delivery charge', tax_class_id: 'tc', category_id: 'dc' } } }), subscribe: () => () => {} },
    clock: { nowMs: () => NOW, utcOffsetMs: 0 },
    me: { staff_id: 'S_SANA', name: 'Sana' },
    online: o.online ?? true,
    phone: false,
    portrait: false,
  } as unknown as Shell;
  return { shell, query, command, fiscal };
}

let view: Mounted | null = null;
beforeEach(() => {
  window.location.hash = '';
});
afterEach(() => {
  view?.unmount();
  view = null;
  setLanguage('en');
  vi.useRealTimers();
});

async function show(s: ReturnType<typeof setup>, ref: { bill_id: string } | { seating_id: string } = { bill_id: 'B7' }) {
  view = mount();
  view.render(
    <ShellContext.Provider value={s.shell}>
      <BillScreen billRef={ref} onBack={() => {}} />
    </ShellContext.Provider>,
  );
  await flush();
  return view;
}

const all = (v: Mounted, sel: string) => [...v.container.querySelectorAll<HTMLElement>(sel)];

const rowsOf = (v: Mounted) => all(v, '.b5-tot .b5-tr').map((r) => [...r.children].map((c) => c.textContent).join('|'));
// S000001: Rs 1,370 of food + the Rs 150 charge line (no tax here: the rows are the hub's own split totals)
const FOOD = [line('K', 'Chicken Karahi Half', 1, 92_000), line('N', 'Naan', 1, 45_000)];
const plain = (subtotal_minor: number) => totals({ subtotal_minor, total_minor: subtotal_minor });
const delivery = (charge: number, tags: BillView['lines'][number]['tags'] = [], over: Partial<BillView> = {}) =>
  bill({ order_type: 'delivery', identifier: 'D12', lines: [...FOOD, line('DC', 'Delivery charge', 1, charge, tags)], splits: [split({ totals: { cash: plain(137_000 + charge), digital: plain(137_000 + charge), as_paid: plain(137_000 + charge) }, balance_minor: 137_000 + charge })], blocks: [], ...over });

describe('[12 v1.6 D-15, owner D-15] the staff bill screen: "Delivery charge" under "Subtotal"', () => {
  it('S000001: Subtotal 1,370.00, then Delivery charge 150.00; Total 1,520.00 unchanged', async () => {
    const rows = rowsOf(await show(setup({ views: [delivery(15_000)] })));
    expect(rows.slice(1, 3)).toEqual(['Subtotal|1,370.00', 'Delivery charge|150.00']);
    expect(rows).toContain('Total|1,520.00|1,520.00');
  });

  it('a comped charge reads "Free"', async () => {
    const rows = rowsOf(await show(setup({ views: [delivery(0, ['comp'])] })));
    expect(rows.slice(1, 3)).toEqual(['Subtotal|1,370.00', 'Delivery charge|Free']);
  });

  it('an item split: the part holding the charge line shows it; the part without it shows none', async () => {
    const part = (n: number, plan: BillViewSplit['plan'], sub: number, state: 'open' | 'closed') => split({ split_no: n, state, plan, totals: { cash: plain(sub), digital: plain(sub), as_paid: plain(sub) }, balance_minor: state === 'open' ? sub : 0 });
    // part 1 (closed): the karahi; part 2 (open, the rest): the naan and the charge
    const b = delivery(15_000, [], { splits: [part(1, { lines: [{ order_item_id: 'K', units: 1 }] }, 92_000, 'closed'), part(2, null, 60_000, 'open')] });
    expect(rowsOf(await show(setup({ views: [b] }))).slice(1, 3)).toEqual(['Subtotal|450.00', 'Delivery charge|150.00']);
    view?.unmount();
    // the charge placed in the open item part, the karahi left in the closed remainder
    const c = delivery(15_000, [], { splits: [part(1, null, 92_000, 'closed'), part(2, { lines: [{ order_item_id: 'N', units: 1 }, { order_item_id: 'DC', units: 1 }] }, 60_000, 'open')] });
    expect(rowsOf(await show(setup({ views: [c] }))).slice(1, 3)).toEqual(['Subtotal|450.00', 'Delivery charge|150.00']);
  });

  it('an equal split (the hub\'s pro-rata share) keeps one Subtotal row; a dine-in bill or no charge item: none', async () => {
    const half = plain(76_000);
    const eq = delivery(15_000, [], { splits: [split({ split_no: 1, plan: { n: 2, k: 1 }, totals: { cash: half, digital: half, as_paid: half } }), split({ split_no: 2, plan: { n: 2, k: 2 }, totals: { cash: half, digital: half, as_paid: half } })] });
    let rows = rowsOf(await show(setup({ views: [eq] })));
    expect(rows[1]).toBe('Subtotal|760.00');
    expect(rows.join('#')).not.toContain('Delivery charge');
    view?.unmount();
    rows = rowsOf(await show(setup({ views: [{ ...delivery(15_000), order_type: 'dine_in' }] })));
    expect(rows[1]).toBe('Subtotal|1,520.00');
    view?.unmount();
    rows = rowsOf(await show(setup({ views: [delivery(15_000)], delivery: false })));
    expect(rows[1]).toBe('Subtotal|1,520.00');
    expect(rows.join('#')).not.toContain('Delivery charge');
  });
});
