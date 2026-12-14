import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { railEntry, readyTile, takeawayTab } from './02b-support';
import { bootGoldenHub, itemId, PEOPLE, type GoldenDevice, type GoldenHub, type Who } from './golden-fixture';
import * as ui from './helpers/dine-ui';

// ⚠️ 02b v1.0.64 DN-B89 – DN-B91, 05 v1.0.93 D7F-1 – D7F-4 (module 07 QA rounds 2–4, desk notes; owner ruling 14 Dec 2026,
// THEFT PATH), on one golden hub at the counter (kiosk):
//   D7F-3 / DN-B90  a token's only lines picked in Remove: "Bill goes from Rs 174 to Rs 0" (the hub's compute; was the
//                   tax left over) and the reason chips first (was: no reason)
//   DN-B89 / D7F-1  once its check bill printed (the printer's ack), the token's lines are "On the printed check bill"
//                   (no free stepper); RemoveItems is refused `check_printed`; the void request is the way out, and the
//                   approved void is a real ItemVoided (07 reads it as "Void value (after print)")
// A new step: a test of its own at the end, the hub state built through commands (the Person helper).
// Fail-first (on 12d36de80): D7F-3 "to Rs 24" (the tax left over) and no reason block; DN-B89 a stepper on the printed line and RemoveItems 200.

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
interface Answer {
  status: number;
  body: { data?: { result?: Record<string, unknown> }; error?: { code: string; details: Record<string, unknown> } };
}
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
  async send(request: APIRequestContext, type: string, payload: Record<string, unknown>): Promise<Answer> {
    seq += 1;
    const kebab = type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    const res = await request.post(`${g.baseURL}/commands/${kebab}`, {
      headers: { Authorization: `Bearer ${this.device.token}`, 'X-Session-Token': this.token },
      // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
      data: { command_id: `d7f-${process.pid}-${seq}`, tenant_id: g.tenant_id, branch_id: g.branch_id, command_type: type, payload, occurred_at: Date.now(), actor_id: PEOPLE[this.who].staff_id, device_id: this.device.device_id },
    });
    return { status: res.status(), body: (await res.json()) as Answer['body'] };
  }
  async ok<T = Record<string, unknown>>(request: APIRequestContext, type: string, payload: Record<string, unknown>): Promise<T> {
    const a = await this.send(request, type, payload);
    expect(a.status, `${type}: ${JSON.stringify(a.body.error)}`).toBe(200);
    return (a.body.data?.result ?? {}) as T;
  }
}

async function openToken(page: Page, token: string): Promise<void> {
  await takeawayTab(page);
  const strip = page.locator('.tk-rstrip');
  if ((await strip.count()) > 0 && (await readyTile(page, token).count()) === 0 && (await railEntry(page, token).count()) === 0) await strip.locator('.tk-rstrip__q').click();
  await railEntry(page, token).first().click();
  await expect(page.locator('section.tk-drawer')).toBeVisible();
}

test('open the shift', async ({ request }) => {
  const sana = await new Person('sana', g.counter1).signIn(request);
  await sana.ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
});

test('[05 v1.0.93 D7F-3, D7F-4; 02b DN-B89, DN-B90] a pay-later token: Remove before the check bill is free (the hub\'s "to Rs 0", a reason first); after the printed check bill it is a void', async ({ browser, request }) => {
  const sana = await new Person('sana', g.counter1).signIn(request);
  const order_id = 'D7F-TK';
  const lines = ['Naan', 'Chai'].map((n, i) => ({ order_item_id: `${order_id}-L${i}`, item_id: itemId(n), quantity: 1 }));
  const { token } = await sana.ok<{ token: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines });
  const s = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: { width: 1568, height: 711 } });
  try {
    const page = s.page;
    await ui.signIn(page, PEOPLE.sana.name, PEOPLE.sana.pin);
    await openToken(page, String(token));
    await page.locator('section.tk-drawer').getByRole('button', { name: 'Remove / cancel' }).click();
    const dlg = page.locator('.tk-remove');
    await expect(dlg).toBeVisible();
    for (const name of ['Naan', 'Chai']) await dlg.locator('.tk-il', { hasText: name }).locator('.tk-step button').nth(1).click();
    // D7F-3: the hub's own compute of the removal — every line goes, the bill goes to Rs 0 (never the tax left over)
    await expect(dlg.locator('.tk-remove__bill')).toHaveText(/^Bill goes from Rs [\d,]+ to Rs 0\. Not paid yet, so no refund\.$/, { timeout: 10_000 });
    // DN-B90: the order would be cancelled — a reason first
    await expect(dlg.locator('[data-remove-reason]')).toBeVisible();
    await expect(dlg.locator('.tk-btn--danger')).toHaveAttribute('aria-disabled', 'true');
    await dlg.getByRole('button', { name: 'Keep' }).click();
    await expect(dlg).toHaveCount(0);

    // the check bill prints (the printer acks the paper): from here its lines leave only by a void (the screen's
    // sign-in took Sana's session on this counter: the API signs in again)
    await sana.signIn(request);
    const printed = await sana.ok<{ job_id: string }>(request, 'PrintCheckBill', { bill_ref: { order_id } });
    expect(printed.job_id).toBeTruthy();
    g.hub.deps.db.prepare('UPDATE print_jobs SET acked_at = ? WHERE job_id = ?').run(g.hub.clock.branchNow(), printed.job_id);
    const refused = await sana.send(request, 'RemoveItems', { order_id, lines: [{ order_item_id: `${order_id}-L1` }] });
    expect(refused.status, 'DN-B89: a free removal after the printed check bill').toBe(409);
    expect(refused.body.error).toMatchObject({ code: 'ITEM_WRONG_STAGE', details: { order_item_id: `${order_id}-L1`, stage: 'check_printed' } });

    await page.reload();
    await ui.signIn(page, PEOPLE.sana.name, PEOPLE.sana.pin).catch(() => undefined);
    await openToken(page, String(token));
    await page.locator('section.tk-drawer').getByRole('button', { name: 'Remove / cancel' }).click();
    await expect(dlg).toBeVisible();
    for (const name of ['Naan', 'Chai']) {
      const row = dlg.locator('.tk-il', { hasText: name });
      await expect(row, `DN-B89: ${name} is on the printed check bill`).toHaveAttribute('data-remove-block', 'check_printed');
      await expect(row).toContainText('On the printed check bill');
      await expect(row.locator('.tk-step'), `DN-B89: no free stepper on ${name}`).toHaveCount(0);
    }
  } finally {
    await s.context.close();
  }

  // the way out is a void: reason, the manager's approval — a real ItemVoided (the Money trail, X / Z, 07's after-print void)
  await sana.signIn(request);
  const asked = await sana.ok<{ pending?: Array<{ alert_id: string }> }>(request, 'VoidItems', { order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: `${order_id}-L1`, disposition: 'wastage' }] });
  const imran = await new Person('imran', g.imranPhone).signIn(request);
  for (const p of asked.pending ?? []) await imran.ok(request, 'AnswerRequest', { alert_id: p.alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin });
  const voided = g.hub.deps.db.prepare("SELECT COUNT(*) FROM events WHERE event_type = 'ItemVoided' AND json_extract(payload, '$.order_item_id') = ?").pluck().get(`${order_id}-L1`);
  expect(voided, 'the approved void is an ItemVoided').toBe(1);
  const removed = g.hub.deps.db.prepare("SELECT COUNT(*) FROM events WHERE event_type = 'ItemRemoved' AND stream_id = ?").pluck().get(order_id);
  expect(removed, 'never a free removal').toBe(0);
});
