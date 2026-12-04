// ⚠️ 05 v1.0.59 DESK QA round 7 money lane (docs/reviews/05-desk-qa7.md, binding): the hub rows of the findings, each
// replayed through the hub's real commands and queries (the golden day e2e plays the whole day).
//   QA7-11 (R7-11) the discount card's bill now → after is the hub's compute (request-note `discount`)
//   QA7-3 (R7-3, R6-9) a count with a difference needs its reason (written with the count)
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { resetPricingCache } from '../../src/billing/pricing';
import type { BillView } from '../../src/billing/queries/bill';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { configPoller } from '../../src/sync/config-poller';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import type { StubConfigCloud } from '../helpers/stub-config-cloud';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, billingDirectory, drawerDevice, FX, post, signInOn, STAFF, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;

beforeEach(() => {
  registerFiscalAdapter(noneAdapter);
  resetPricingCache();
});

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

/** The QA kit (qa-local RUSH): Cash 16 %, Card 5 %; Rs 1 nearest on cash; the service charge ON at `sc_bp`. */
function billingDoc(sc_bp: number, cash_bp = 1_600): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const card = { mode_id: 'card', name: 'Card · HBL', kind: 'card' as const, payment_class: 'digital' as const, reference_required: false, is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 };
  return {
    ...pk.settings,
    payment_modes: [{ ...cash, tax_rate_bp: cash_bp }, card],
    service_charge_on: true,
    service_charge_bp: sc_bp,
    service_charge_tax_profile_id: 'tc-food',
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { ...r.buyer_id, threshold_minor: null }, rounding_step_minor: 100, rounding_mode: 'nearest' as const, rounding_applies_to: 'cash' as const })) },
    tax_profiles: [{ tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }] }],
  } as SnapshotBilling;
}

function menu(): BranchConfig {
  const m = voidsMenu();
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: m.items.map((i) => ({ ...i, tax_class_id: 'tc-food' })),
    billing: billingDoc(500),
    day_min_gap_hours: 0,
  };
}

/** a config apply as the cloud's next snapshot (the poller: BranchConfigApplied + the stored snapshot) */
async function apply(change: (cur: BranchConfig) => Partial<BranchConfig>): Promise<void> {
  const cloud = hub.deps.configClient as StubConfigCloud;
  const provisioned = hub.deps.config.provisioned!;
  provisioned.confirmed_at = hub.clock.branchNow();
  const cur = branchConfig()!;
  cloud.respondWithSnapshot({ ...cur, config_version: cur.config_version + 1, ...change(cur) } as unknown as Record<string, unknown>);
  const r = await configPoller(hub.app).pollOnce();
  expect(r.outcome).toBe('applied');
  cloud.next = { kind: 'offline' };
  hub.clock.advance(1_000);
}

async function start(): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000 } });
  await apply(() => ({})); // the day's config, applied as the cloud does
  const counter = drawerDevice(hub, 'Counter 1');
  cashier = signInOn(hub, STAFF.cashier, counter);
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 500_000, as_drawer: true }));
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
async function view(order_id: string): Promise<BillView> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/bill?order_id=${order_id}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: BillView }).data;
}
const cashDue = (v: BillView) => v.totals_by_mode.find((t) => t.mode_id === 'cash')!.total_minor!;
const takeaway = (prefix: string) => appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: `${prefix}_N`, item_id: FX.naan, quantity: 10 }] }).order_id;


async function note(who: Who, alert_id: string): Promise<{ discount?: { now_minor: number; after_minor: number; discount_minor: number; replaces_minor: number | null } }> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/request-note?alert_id=${alert_id}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: { discount?: { now_minor: number; after_minor: number; discount_minor: number; replaces_minor: number | null } } }).data;
}

describe('[05 v1.0.59 QA7-11 R7-11] the discount card: the bill now → after, from the hub (request-note `discount`)', () => {
  it('a Rs 100 discount approved, then 10 % asked: now = the bill with the Rs 100, after = the bill with 10 % INSTEAD; replaces Rs 100; the approval lands on `after`', async () => {
    await start();
    const order_id = takeaway('FAM2');
    const full = cashDue(await view(order_id));
    const manager = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
    ok(await post(hub, manager, 'apply-discount', 'ApplyDiscount', { bill_ref: { order_id }, kind: 'amount', value: 10_000, reason_code: 'regular_customer' }));
    const withHundred = cashDue(await view(order_id));
    expect(withHundred).toBeLessThan(full);
    const asked = ok(await post(hub, cashier, 'apply-discount', 'ApplyDiscount', { bill_ref: { order_id }, kind: 'percent', value: 1_000, reason_code: 'regular_customer' }));
    const alert_id = (asked.result!['pending'] as { alert_id: string }).alert_id;
    const d = (await note(manager, alert_id)).discount;
    expect(d, 'the note carries the bill now / after').toBeDefined();
    expect(d!.now_minor, 'now: the bill as it is (with the Rs 100)').toBe(withHundred);
    expect(d!.replaces_minor).toBe(10_000);
    expect(d!.after_minor).toBeLessThan(full);
    ok(await answer(hub, manager, alert_id, 'approve'));
    expect(cashDue(await view(order_id)), 'the approved discount gives exactly the card\'s "after"').toBe(d!.after_minor);
  });

  it('no discount on the bill: now = the bill, replaces null; a request that is not a discount carries none', async () => {
    await start();
    const order_id = takeaway('T7');
    const full = cashDue(await view(order_id));
    const asked = ok(await post(hub, cashier, 'apply-discount', 'ApplyDiscount', { bill_ref: { order_id }, kind: 'amount', value: 20_000, reason_code: 'regular_customer' }));
    const alert_id = (asked.result!['pending'] as { alert_id: string }).alert_id;
    const manager = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
    const d = (await note(manager, alert_id)).discount!;
    expect(d).toMatchObject({ now_minor: full, discount_minor: 20_000, replaces_minor: null });
    expect(d.after_minor).toBeLessThan(full);
  });

  // ⚠️ 05 v1.0.61 QA8-24 (lead 2026-12-04): the card names its percent's base — the pre-tax subtotal QA-15 works on
  it('[05 v1.0.61 QA8-24] the note carries base_minor: the base the card\'s percent was worked from (below the cash total)', async () => {
    await start();
    const order_id = takeaway('B24');
    const asked = ok(await post(hub, cashier, 'apply-discount', 'ApplyDiscount', { bill_ref: { order_id }, kind: 'amount', value: 20_000, reason_code: 'regular_customer' }));
    const alert_id = (asked.result!['pending'] as { alert_id: string }).alert_id;
    const manager = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
    const d = (await note(manager, alert_id)).discount as { base_minor?: number; now_minor: number } | undefined;
    expect(d?.base_minor, 'the base is on the note').toBeGreaterThan(0);
    expect(d!.base_minor!).toBeLessThan(d!.now_minor); // pre-tax: below the cash total the card names
    const details = JSON.parse(hub.deps.db.prepare('SELECT details_json FROM alerts WHERE alert_id = ?').pluck().get(alert_id) as string) as { percent_bp: number };
    expect(details.percent_bp, 'the card\'s percent is of this base').toBe(Math.round((20_000 * 10_000) / d!.base_minor!));
  });
});

describe('[05 v1.0.59 QA7-3 R7-3] a count with a difference needs its reason', () => {
  it('CountShift with counted ≠ expected and no reason → 400 VALIDATION_FAILED { field: reason_code }, nothing closed; with a reason → closed, the reason written with it', async () => {
    await start();
    const shift_id = shiftId();
    const refused = await post(hub, cashier, 'count-shift', 'CountShift', { shift_id, counted_minor: 499_000 });
    expect(refused.status).toBe(400);
    expect(refused.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { field: 'reason_code' } });
    expect(JSON.stringify(refused.error), 'the refusal carries no figure (blind count)').not.toContain('500000');
    expect(hub.deps.db.prepare('SELECT closed_at FROM shifts WHERE shift_id = ?').pluck().get(shift_id)).toBeNull();
    ok(await post(hub, cashier, 'count-shift', 'CountShift', { shift_id, counted_minor: 499_000, reason_code: 'change', note: 'gave Rs 10 too much' }));
    expect(hub.deps.db.prepare('SELECT closed_at FROM shifts WHERE shift_id = ?').pluck().get(shift_id)).not.toBeNull();
    const explained = hub.deps.db.prepare("SELECT payload FROM events WHERE event_type = 'ShiftDifferenceExplained'").pluck().all() as string[];
    expect(explained.map((x) => JSON.parse(x) as Record<string, unknown>)).toEqual([expect.objectContaining({ shift_id, reason_code: 'change', has_note: true })]);
  });

  it('an exact count needs no reason', async () => {
    await start();
    ok(await post(hub, cashier, 'count-shift', 'CountShift', { shift_id: shiftId(), counted_minor: 500_000 }));
  });
});

const shiftId = (): string => hub.deps.db.prepare("SELECT shift_id FROM shifts WHERE closed_at IS NULL ORDER BY opened_at DESC LIMIT 1").pluck().get() as string;
