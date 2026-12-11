// ⚠️ 05 v1.0.81 QA21-3 (MAJOR, docs/reviews/00-qa21.md): Token 4 (Hamza, Rs 1,767, pay later) was handed over unpaid
// with Imran's approval; the cash desk then listed it under "Takeaway · being made" (To pay 0 on both counters) — a
// key's asked time was only its bag at the Pass. An approved unpaid hand-over IS asked: the open-bills row carries
// `asked_at` = the approval time and `unpaid_handover: true` (additive), and sorts first (oldest such first) on every
// counter. Real commands over HTTP; same statement count (the KEYS read's own columns).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { OpenBillRow } from '../../src/billing/queries/open-bills';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { answer, appendOrder, drawerDevice, FX, post, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;
let manager: Who;

beforeEach(async () => {
  registerFiscalAdapter(noneAdapter);
  hub = await startBilling({ stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter kiosk'));
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  manager = signIn(hub, STAFF.manager);
});

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

function ok(r: Reply): Reply {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
}
async function rows(): Promise<OpenBillRow[]> {
  const res = await hub.app.inject({ method: 'GET', url: '/queries/open-bills', headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: { bills: OpenBillRow[] } }).data.bills;
}
const lassis = (n: number, line: string, customer_name?: string) =>
  appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.cashier, lines: [{ order_item_id: line, item_id: VX.drink, quantity: n }], ...(customer_name === undefined ? {} : { customer_name }) }).order_id;

describe('[05 v1.0.81 QA21-3] an approved unpaid hand-over stays in Waiting to pay', () => {
  it('asked when approved (never "being made"), flagged, and first in the list; asked only once approved (a pending request is not)', async () => {
    const other = lassis(1, 'O1');
    const hamza = lassis(2, 'H1', 'Hamza');
    hub.clock.advance(60_000);
    const asked = ok(await post(hub, cashier, 'request-unpaid-handover', 'RequestUnpaidHandover', { order_id: hamza }));
    const alert_id = (asked.result as { pending?: { alert_id: string }; alert_id?: string }).pending?.alert_id ?? (asked.result as { alert_id: string }).alert_id;
    let h = (await rows()).find((r) => r.order_id === hamza)!;
    expect(h.asked_at).toBeNull();
    expect(h.unpaid_handover ?? false).toBe(false);
    hub.clock.advance(60_000);
    const at = hub.clock.branchNow();
    ok(await answer(hub, manager, alert_id, 'approve'));
    const list = await rows();
    h = list.find((r) => r.order_id === hamza)!;
    expect(h.asked_at).toBeGreaterThanOrEqual(at);
    expect(h.unpaid_handover).toBe(true);
    expect(list[0]!.order_id).toBe(hamza);
    expect(list.find((r) => r.order_id === other)!.unpaid_handover ?? false).toBe(false);
  });
});
