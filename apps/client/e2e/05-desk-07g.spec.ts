import { expect, test, type APIRequestContext } from '@playwright/test';
import { bootGoldenHub, itemId, PEOPLE, type GoldenDevice, type GoldenHub, type Who } from './golden-fixture';
import * as ui from './helpers/dine-ui';

// ⚠️ 05 v1.0.94 D7G-2 (07 final kit check; owner ruling 15 Dec 2026), on one golden hub at the counter (kiosk):
//   a pay-later token's check bill prints (the printer acks the paper), then a line is removed — still a free removal (no
//   void, no reason, no PIN: D7F-1 logged, not enforced) — and the desk Money trail lists it as "Removed after check
//   bill" (token · item · qty · amount · who), counts it in its badge and its filter. A line removed from a token whose
//   check bill never printed is not listed.
// A new step: a test of its own at the end, the hub state built through commands (the Person helper).
// Fail-first (on ef90bb030): no "Removed after check bill" row, no such filter chip.

test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);

let g: GoldenHub;
test.beforeAll(async () => {
  if (test.info().project.name !== 'kiosk') return;
  g = await bootGoldenHub();
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'kiosk', 'its own golden hub, at the counter');
});

let seq = 0;
class Person {
  token = '';
  constructor(
    readonly who: Who,
    readonly device: GoldenDevice,
  ) {}
  async signIn(request: APIRequestContext): Promise<this> {
    const r = await request.post(`${g.baseURL}/auth/pin`, { headers: { Authorization: `Bearer ${this.device.token}` }, data: { staff_id: PEOPLE[this.who].staff_id, pin: PEOPLE[this.who].pin, takeover: true } });
    expect(r.status(), await r.text()).toBe(200);
    this.token = ((await r.json()) as { data: { session_token: string } }).data.session_token;
    return this;
  }
  async ok<T = Record<string, unknown>>(request: APIRequestContext, type: string, payload: Record<string, unknown>): Promise<T> {
    seq += 1;
    const kebab = type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    const res = await request.post(`${g.baseURL}/commands/${kebab}`, {
      headers: { Authorization: `Bearer ${this.device.token}`, 'X-Session-Token': this.token },
      // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
      data: { command_id: `d7g-${process.pid}-${seq}`, tenant_id: g.tenant_id, branch_id: g.branch_id, command_type: type, payload, occurred_at: Date.now(), actor_id: PEOPLE[this.who].staff_id, device_id: this.device.device_id },
    });
    const body = (await res.json()) as { data?: { result?: T }; error?: unknown };
    expect(res.status(), `${type}: ${JSON.stringify(body.error)}`).toBe(200);
    return (body.data?.result ?? {}) as T;
  }
}

const lines = (order_id: string) => ['Naan', 'Chai'].map((n, i) => ({ order_item_id: `${order_id}-L${i}`, item_id: itemId(n), quantity: 1 }));

test('open the shift', async ({ request }) => {
  const sana = await new Person('sana', g.counter1).signIn(request);
  await sana.ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
});

test('[05 v1.0.94 D7G-2] a line removed after the token\'s check bill printed is "Removed after check bill" on the desk Money trail (row, badge, filter); one removed before any print is not', async ({ browser, request }) => {
  const sana = await new Person('sana', g.counter1).signIn(request);
  // printed, then Chai removed: listed
  const printedId = 'D7G-TK-P';
  const { token } = await sana.ok<{ token: number }>(request, 'SubmitOrder', { order_id: printedId, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lines(printedId) });
  const job = await sana.ok<{ job_id: string }>(request, 'PrintCheckBill', { bill_ref: { order_id: printedId } });
  g.hub.deps.db.prepare('UPDATE print_jobs SET acked_at = ? WHERE job_id = ?').run(g.hub.clock.branchNow(), job.job_id);
  g.hub.clock.advance(1_000); // the removal comes after the printer's ack ("before the removal" is strictly before: 07's rule)
  await sana.ok(request, 'RemoveItems', { order_id: printedId, lines: [{ order_item_id: `${printedId}-L1` }] });
  // never printed, Chai removed: not listed
  const plainId = 'D7G-TK-N';
  const plain = await sana.ok<{ token: number }>(request, 'SubmitOrder', { order_id: plainId, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lines(plainId) });
  await sana.ok(request, 'RemoveItems', { order_id: plainId, lines: [{ order_item_id: `${plainId}-L1` }] });

  // Imran on Counter 2 (Counter 1 holds Sana's session)
  const s = await ui.screenOn(browser, g.baseURL, g.counter2, { viewport: { width: 1568, height: 711 } });
  try {
    const page = s.page;
    const landed = ui.untilSignInLanded(page);
    await ui.signIn(page, PEOPLE.imran.name, PEOPLE.imran.pin);
    await landed;
    await page.evaluate(() => (window.location.hash = '#/trail'));
    const rows = page.locator('.dk-tbl tbody tr');
    const after = rows.filter({ hasText: 'Removed after check bill' });
    await expect(after).toHaveCount(1, { timeout: 15_000 });
    await expect(after).toContainText(`Token ${token}`);
    await expect(after).toContainText('Chai');
    await expect(after).toContainText(PEOPLE.sana.name);
    await expect(rows.filter({ hasText: `Token ${plain.token}` })).toHaveCount(0);
    const all = await rows.count();
    // the filter: only that kind
    await page.locator('.dk-filters button', { hasText: 'Removed after check bill' }).click();
    await expect(rows).toHaveCount(1);
    // the badge = the trail's rows
    await page.evaluate(() => (window.location.hash = '#/manager'));
    await expect(page.locator('button.dk-tool', { hasText: 'Money trail' }).locator('.tk-chip')).toHaveText(String(all), { timeout: 15_000 });
  } finally {
    await s.context.close();
  }
});
