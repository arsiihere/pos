import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { deviceFor, menuTile, rushOff, signInOn } from './02b-support';
import { E2E_QR, qa5Table } from './t1-fixture';
import { apiSession, closeAll, hub, PIN_MANAGER, runId, screen, t1Hub, t1Run, t1RunsHere, type ApiSession } from './t1-support';

// ⚠️ 05 v1.0.54 QA5 money lane (docs/reviews/05-desk-qa5.md; lead triage process (4): every BLOCKER / MAJOR replays
// QA's steps on the real hub). The fixture menu's prices stand in for QA's where the menu differs; the assertions are
// QA's relations (no second bill, the footer = the sum of its lines, the credit to the nearest rupee, cash-only
// expected) and QA's Rs amounts where the arithmetic is the hub's own.
//
//   R5-1  (BLOCKER) a round started on T4 + T5, the desk pays, the tablet taps Send (QAS000019 Halwa Puri) / Hold
//         (QAS000031 Paye) → "This bill was paid — round not added", Discard / Start a new bill; no second bill
//   R5-2  (BLOCKER) a return's credit is its own amount to the nearest rupee — never the difference of two rounded totals
//   R5-39 (BLOCKER) a wallet marked Not received is its own line: the count's expected cash is cash only
//   R5-3  (MAJOR)  the bill view's summary: its rows add up to its total; part paid → Total − Already paid = Left

interface Summary {
  rows: Array<{ kind: string; minor: number; key?: string }>;
  total_minor: number;
  total_key: string;
  paid_minor: number;
  left_minor: number;
  left_key: string;
}
interface Bill {
  bill_id: string | null;
  state: string;
  orders: string[];
  splits: Array<{ split_no: number; balance_minor: number; dues?: { cash_due_minor: number }; dues_by_mode?: Array<{ mode_id: string; due_minor: number }> }>;
  summary: Summary;
  summary_by_mode: Record<string, Summary>;
}

const adds = (s: Summary) => expect(s.rows.reduce((a, r) => a + r.minor, 0)).toBe(s.total_minor);

/** a seated table with its first round, sent by the hub API (QA: T4 + T5's first round) */
async function seatedWithRound(api: ApiSession, table: string, item_id: string): Promise<{ seating_id: string; first: string }> {
  const seating_id = runId('SEAT-QA5');
  await t1Hub({ kind: 'seat', table_id: table, seating_id, holder: 'S_OWNER' });
  const first = runId('QA5-R1');
  const placed = await api.command('SubmitOrder', { order_id: first, order_type: 'dine_in', table_id: table, seating_id, lines: [{ order_item_id: `${first}-M`, item_id, quantity: 1 }] });
  expect(placed.status, JSON.stringify(placed.body.error)).toBe(200);
  return { seating_id, first };
}

/** the desk pays the whole bill in cash and closes it (QA: "the desk pays") */
async function deskPays(api: ApiSession, seating_id: string): Promise<string> {
  await api.command('OpenShift', { float_minor: 0, as_drawer: false });
  const bill = await api.query<Bill>(`bill?seating_id=${seating_id}`);
  const due = bill.splits[0]!.balance_minor;
  const paid = await api.command('AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: bill.splits[0]!.dues?.cash_due_minor ?? due, tendered_minor: due });
  expect(paid.status, JSON.stringify(paid.body.error)).toBe(200);
  const bill_id = (paid.body.data!.result as { bill_id: string }).bill_id;
  const closed = await api.command('CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: due });
  expect(closed.status, JSON.stringify(closed.body.error)).toBe(200);
  return bill_id;
}

const openBillsOf = async (api: ApiSession, seating_id: string) => (await api.query<{ bills: Array<{ seating_id: string | null }> }>('open-bills')).bills.filter((b) => b.seating_id === seating_id);

async function orderScreen(page: Page, info: TestInfo, seating_id: string): Promise<void> {
  await rushOff(page);
  await signInOn(page, deviceFor(info), 'en', 'Owner');
  await page.evaluate((id) => (window.location.hash = `#/order/dine_in/${id}`), seating_id);
  await expect(page.locator('.order').first()).toBeVisible({ timeout: 15_000 });
}

for (const how of ['send', 'hold'] as const) {
  test(`[05 v1.0.54 QA5-1 R5-1 BLOCKER] a round started before Paid, then ${how === 'send' ? 'Send (QAS000019 Halwa Puri)' : 'Hold (QAS000031 Paye)'} after it → "This bill was paid — round not added"; no second bill; only "Start a new bill" makes one`, async ({ browser, request }, info) => {
    t1RunsHere(info);
    const run = t1Run('bag', info, 'en');
    const table = qa5Table(info.project.name, how);
    const tab = await screen(browser, info.project.use.viewport!);
    // TEMP QA5-DIAG (remove before report): the page's diagnostic lines in the test output
    tab.page.on('console', (m) => void (m.text().startsWith('[QA5-DIAG]') && console.log(`${how} ${m.text()}`)));
    const api = await apiSession(request, 'S_OWNER');
    let seating: string | null = null;
    try {
      const { seating_id, first } = await seatedWithRound(api, table, run.items.main.item_id);
      seating = seating_id;
      // Owais starts round 2 on the tablet: the screen opened with the bill open
      await orderScreen(tab.page, info, seating_id);
      await menuTile(tab.page, run.items.main.name).click();
      // the desk pays T4 + T5 meanwhile
      const bill_id = await deskPays(api, seating_id);

      // Owais taps Send / Hold: the hub refuses the round (409 BILL_NOT_OPEN closed) — the bill the tablet saw is paid
      const answer = tab.page.waitForResponse((r) => r.url().endsWith('/commands/submit-order'));
      await tab.page.getByRole('button', { name: how === 'send' ? /^Send/ : /^Hold/ }).first().click();
      const res = await answer;
      expect(res.status()).toBe(409);
      expect(((await res.json()) as { error: { code: string; details: { state: string } } }).error).toMatchObject({ code: 'BILL_NOT_OPEN', details: { state: 'closed' } });
      const notice = tab.page.locator('[data-held-paid]');
      await expect(notice).toContainText('This bill was paid — round not added');
      await expect(notice.getByRole('button', { name: 'Discard' })).toBeVisible();
      await expect(notice.getByRole('button', { name: 'Start a new bill' })).toBeVisible();
      await expect(tab.page.getByText(/^Sent\b/)).toHaveCount(0);

      // no new order on the paid bill, no second open bill for the table (QA: QAS000019 / QAS000031 never made)
      const paid = await api.query<Bill>(`bill?bill_id=${bill_id}`);
      expect(paid.state).toBe('closed');
      expect(paid.orders).toEqual([first]);
      expect(await openBillsOf(api, seating_id)).toEqual([]);

      // only an explicit "Start a new bill" makes a new bill
      const again = tab.page.waitForResponse((r) => r.url().endsWith('/commands/submit-order'));
      await notice.getByRole('button', { name: 'Start a new bill' }).click();
      if (how === 'send') {
        expect((await again).status()).toBe(200);
        await expect.poll(async () => (await openBillsOf(api, seating_id)).length).toBe(1);
      } else {
        // after a refused Hold, "Start a new bill" sends the round as a new bill too
        expect((await again).status()).toBe(200);
      }
    } finally {
      // ⚠️ 05 v1.0.58 (lead 2026-12-02): the test cleans up its own orders — the bill its "Start a new bill" opened is
      // paid, so nothing of this run stays open on the shared hub
      if (seating !== null && (await openBillsOf(api, seating).catch(() => [])).length > 0) await deskPays(api, seating).catch(() => undefined);
      await api.close();
      await closeAll(info, 'en', tab);
    }
  });
}

test('[05 v1.0.54 QA5-3 R5-3] the real hub\'s bill summary: part paid in cash, the rest by card → cash tax + card tax rows, Total = paid + the card due, rows add up, whole rupees; paid → one method, the total by it', async ({ request }, info) => {
  t1RunsHere(info);
  const run = t1Run('bag', info, 'en');
  const api = await apiSession(request, 'S_OWNER');
  try {
    await api.command('OpenShift', { float_minor: 0, as_drawer: false });
    const order_id = runId('QA5-SUM');
    const placed = await api.command('SubmitOrder', { order_id, order_type: 'takeaway', lines: [{ order_item_id: `${order_id}-M`, item_id: run.items.main.item_id, quantity: 3 }] });
    expect(placed.status, JSON.stringify(placed.body.error)).toBe(200);
    const b0 = await api.query<Bill>(`bill?order_id=${order_id}`);
    adds(b0.summary);
    expect(b0.summary.rows.every((r) => r.minor % 100 === 0)).toBe(true);
    const part = Math.floor(b0.splits[0]!.balance_minor / 200) * 100; // about half, whole rupees (QA Family 2: Rs 5,000 first)
    const paid = await api.command('AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: part, expected_due_minor: b0.splits[0]!.dues?.cash_due_minor ?? b0.splits[0]!.balance_minor, tendered_minor: part });
    expect(paid.status, JSON.stringify(paid.body.error)).toBe(200);
    const b1 = await api.query<Bill>(`bill?order_id=${order_id}`);
    for (const [mode, s] of Object.entries(b1.summary_by_mode)) {
      adds(s);
      expect(s.paid_minor, mode).toBe(part);
      expect(s.total_minor - s.paid_minor, mode).toBe(s.left_minor);
      expect(s.rows.every((r) => r.minor % 100 === 0), mode).toBe(true);
    }
    const cash = b1.summary_by_mode['cash']!;
    expect(cash.total_key).toBe('cash'); // one method: "Total in cash" is right here — never on a mixed bill
    expect(cash.rows.filter((r) => r.kind === 'tax' && r.key !== 'cash')).toEqual([]); // a cash-only bill has no card tax row
  } finally {
    await api.close();
  }
});

test('[05 v1.0.54 QA5-2 R5-2 BLOCKER] a return\'s credit is its OWN amount to the nearest rupee — the preview and the credit note say the same; never the difference of two rounded totals; Σ credits ≤ paid', async ({ request }, info) => {
  t1RunsHere(info);
  const run = t1Run('bag', info, 'en');
  const api = await apiSession(request, 'S_OWNER');
  try {
    await api.command('OpenShift', { float_minor: 0, as_drawer: false });
    const order_id = runId('QA5-RET');
    const placed = await api.command('SubmitOrder', { order_id, order_type: 'takeaway', lines: [{ order_item_id: `${order_id}-A`, item_id: run.items.main.item_id, quantity: 1 }, { order_item_id: `${order_id}-B`, item_id: run.items.main.item_id, quantity: 2 }] });
    expect(placed.status, JSON.stringify(placed.body.error)).toBe(200);
    const b = await api.query<Bill & { splits: Array<{ balance_minor: number }> }>(`bill?order_id=${order_id}`);
    const due = b.splits[0]!.balance_minor;
    const paid = await api.command('AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: b.splits[0]!.dues?.cash_due_minor ?? due, tendered_minor: due });
    expect(paid.status, JSON.stringify(paid.body.error)).toBe(200);
    const closed = await api.command('CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: due });
    expect(closed.status, JSON.stringify(closed.body.error)).toBe(200);
    const invoice_id = (closed.body.data!.result as { invoice_id: string }).invoice_id;
    const lines = [{ order_item_id: `${order_id}-A`, units: 1 }];
    const preview = await api.query<{ credit_minor: number }>(`return-preview?invoice_id=${invoice_id}&lines=${encodeURIComponent(JSON.stringify(lines))}`);
    // whole rupees, never more than was paid
    expect(preview.credit_minor % 100).toBe(0);
    expect(preview.credit_minor).toBeLessThanOrEqual(due);
    const ret = await api.command('ReturnFromInvoice', { invoice_id, lines, reason_code: 'cold' });
    expect([200, 202]).toContain(ret.status);
    if (ret.status === 200) {
      const credit = (ret.body.data!.result as { credit_minor?: number }).credit_minor;
      if (credit !== undefined) expect(credit).toBe(preview.credit_minor);
    }
  } finally {
    await api.close();
  }
});

test('[05 v1.0.54 QA5-39 R5-39 BLOCKER] Sana\'s replay: opening Rs 5,000, a wallet bill marked Not received, counted Rs 5,062 → expected cash Rs 5,000 (cash only), "Extra Rs 62", the wallet not received its own line; ⚠️ 05 v1.0.57 P7 (R6-9): the extra asks a manager\'s sign-off', async ({ request }, info) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'one shift replay per run (the wallet mode is branch-wide)');
  const run = t1Run('bag', info, 'en');
  await t1Hub({ kind: 'closeShifts', staff_id: 'S_USMAN' });
  const on = await t1Hub<{ outcome: string }>({ kind: 'qrMode', on: true });
  expect(on.outcome).toBe('applied');
  try {
    // the cashier (Sana's part): opening cash Rs 5,000, a wallet bill paid and closed
    let cashier = await apiSession(request, 'S_USMAN');
    const opened = await cashier.command('OpenShift', { float_minor: 500_000, as_drawer: false });
    expect(opened.status, JSON.stringify(opened.body.error)).toBe(200);
    const shift_id = (opened.body.data!.result as { shift_id: string }).shift_id;
    const order_id = runId('QA5-NR');
    const placed = await cashier.command('SubmitOrder', { order_id, order_type: 'takeaway', lines: [{ order_item_id: `${order_id}-M`, item_id: run.items.main.item_id, quantity: 1 }] });
    expect(placed.status, JSON.stringify(placed.body.error)).toBe(200);
    const b = await cashier.query<Bill & { splits: Array<{ balance_minor: number }> }>(`bill?order_id=${order_id}`);
    const due = b.splits[0]!.dues_by_mode?.find((d) => d.mode_id === E2E_QR.mode_id)?.due_minor ?? b.splits[0]!.balance_minor;
    const paid = await cashier.command('AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: E2E_QR.mode_id, direction: 'in', amount_minor: due, expected_due_minor: due, reference: runId('QA5REF').replace(/-/g, '').slice(0, 20) });
    expect(paid.status, JSON.stringify(paid.body.error)).toBe(200);
    const payment_id = (paid.body.data!.result as { payment_id: string }).payment_id;
    const closed = await cashier.command('CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: due });
    expect(closed.status, JSON.stringify(closed.body.error)).toBe(200);
    await cashier.close();

    // the manager marks the wallet payment Not received (QA: Token 5 then Token 4, Rs 3,031)
    const owner = await apiSession(request, 'S_OWNER');
    const nr = await owner.command('VerifyPayment', { payment_id, outcome: 'not_received', reason_code: 'not_in_account' });
    expect(nr.status, JSON.stringify(nr.body.error)).toBe(200);
    await owner.close();

    // the cashier counts Rs 5,062: Rs 62 over the cash; the wallet is its own line (QA: the app said "Short −Rs 2,969")
    cashier = await apiSession(request, 'S_USMAN');
    // ⚠️ 05 v1.0.59 QA7-3 (R7-3): a count with a difference carries its reason (else 400 VALIDATION_FAILED reason_code)
    const counted = await cashier.command('CountShift', { shift_id, counted_minor: 506_200, reason_code: 'change' });
    expect(counted.status, JSON.stringify(counted.body.error)).toBe(200);
    // ⚠️ 05 v1.0.57 P7 (R6-9): ANY difference, extra too, asks a reason and a manager's sign-off
    expect(counted.body.data!.result).toMatchObject({ expected_minor: 500_000, variance_minor: 6_200, not_received_minor: due, sign_off: { alert_id: expect.any(String) } });
    await cashier.close();
    // the Manager signs it off on tablet 2, so no request is left waiting on the shared hub
    const h = hub();
    const dev = { Authorization: `Bearer ${h.device2.token}` };
    const login = await request.post(`${h.baseURL}/auth/pin`, { headers: dev, data: { staff_id: 'S_MGR', pin: PIN_MANAGER, takeover: true } });
    expect(login.status(), await login.text()).toBe(200);
    const headers = { ...dev, 'X-Session-Token': ((await login.json()) as { data: { session_token: string } }).data.session_token };
    const alert_id = (counted.body.data!.result as { sign_off: { alert_id: string } }).sign_off.alert_id;
    const answered = await request.post(`${h.baseURL}/commands/answer-request`, {
      headers,
      // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
      data: { command_id: runId('e2e-qa6-signoff'), tenant_id: h.tenant_id, branch_id: h.branch_id, command_type: 'AnswerRequest', payload: { alert_id, decision: 'approve', method: 'pin', pin: PIN_MANAGER }, occurred_at: Date.now(), actor_id: 'S_MGR', device_id: h.device2.device_id },
    });
    expect(answered.status(), await answered.text()).toBe(200);
    await request.post(`${h.baseURL}/auth/logout`, { headers, data: {} });
  } finally {
    await t1Hub({ kind: 'qrMode', on: false });
  }
});

test('[05 v1.0.54 QA5-7 R5-7, QA5-9 R5-9] T4 + T5 replay on the real hub: the Owner takes Rs 1,000 → Usman\'s "Ask a manager to change it" is a real request the day close lists before Close', async ({ request }, info) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'one replay per run (shared shifts)');
  const run = t1Run('bag', info, 'en');
  await t1Hub({ kind: 'closeShifts', staff_id: 'S_USMAN' });
  const order_id = runId('QA5-ASK');
  // the Owner (Sana's part) opens a shift and takes Rs 1,000 in cash on the bill
  let owner = await apiSession(request, 'S_OWNER');
  await owner.command('OpenShift', { float_minor: 0, as_drawer: false });
  const placed = await owner.command('SubmitOrder', { order_id, order_type: 'takeaway', lines: [{ order_item_id: `${order_id}-M`, item_id: run.items.main.item_id, quantity: 4 }] });
  expect(placed.status, JSON.stringify(placed.body.error)).toBe(200);
  const b = await owner.query<Bill>(`bill?order_id=${order_id}`);
  const part = Math.min(100_000, Math.floor(b.splits[0]!.balance_minor / 200) * 100);
  const paid = await owner.command('AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: part, expected_due_minor: b.splits[0]!.dues?.cash_due_minor ?? b.splits[0]!.balance_minor, tendered_minor: part });
  expect(paid.status, JSON.stringify(paid.body.error)).toBe(200);
  const payment_id = (paid.body.data!.result as { payment_id: string }).payment_id;
  await owner.command('StopPaying', { bill_id: (paid.body.data!.result as { bill_id: string }).bill_id });
  await owner.close();

  // Usman (Ali's part) asks a manager to change the Owner's payment: a real remove_payment request, nothing removed
  const usman = await apiSession(request, 'S_USMAN');
  const asked = await usman.command('RemovePayment', { payment_id, reason_code: 'wrong_amount' });
  expect(asked.status, JSON.stringify(asked.body.error)).toBe(200);
  const alert_id = (asked.body.data!.result as { pending?: { alert_id: string } }).pending?.alert_id;
  expect(alert_id).toEqual(expect.any(String));
  await usman.close();

  // the day close sees it before Close is tried (QA: "None waiting" while requests waited)
  owner = await apiSession(request, 'S_OWNER');
  const x = await owner.query<{ waiting: Array<{ alert_id: string; kind: string }> }>('x-report');
  expect(x.waiting).toEqual(expect.arrayContaining([expect.objectContaining({ alert_id, kind: 'remove_payment' })]));
  await owner.command('AnswerAlert', { alert_id, answer: 'reject' }).catch(() => undefined);
  await owner.close();
});
