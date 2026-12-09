import { expect, test, type APIRequestContext } from '@playwright/test';
import { hub } from './02b-support';
import { PIN_MANAGER } from './03b-support';
import { clearStation } from './ipc';
import { qa5Table, t1Station } from './t1-fixture';
import { apiSession, printJobs, printMark, runId, t1Hub, t1Run, t1RunsHere, type ApiSession } from './t1-support';

// ⚠️ 05 v1.0.56 L6 (lead 2026-12-02, lane qa5-leftovers; docs/reviews/05-desk-qa5.md triage process (4): every
// BLOCKER / MAJOR replays QA's steps on the real hub). The five majors the money lane pinned with unit tests only, now
// replayed end to end. The fixture menu's prices stand in for QA's (Paye / Lassi of the run); the assertions are QA's
// relations and the hub's own Rs amounts.
//
//   R5-4  the Paid list credits each split invoice to its own payer and amount (QAS000015 Sana / QAS000016 Ali), its
//         own time; "mine" only for the caller's own money
//   R5-14 a check bill prints ONLY on Check bill: payments, a refused card and the close print none; a second bill on
//         the same seating never reads "printed"
//   R5-40 one discount per bill: asking again after an approved one is a manager request that REPLACES it (never two)
//   R5-50 the credit note prints once: the give-back's "print credit note" prints nothing more (never DUPLICATE #1)
//   R5-52 a shared line prints the person's real share ("1/2 Paye"), never the bill's full quantity at half price

interface Split {
  split_no: number;
  state: string;
  balance_minor: number;
  dues?: { cash_due_minor: number };
}
interface Bill {
  bill_id: string | null;
  state: string;
  splits: Split[];
  check_printed_at: number | null;
  check_bill: { total_minor: number; printed_at: number } | null;
  discount: null | { kind: string; value: number; discount_minor: number };
}
interface Invoice {
  invoice_id: string;
  split_no: number;
  total_minor: number;
  paid_at: number;
  paid_by_name: string | null;
  mine: boolean;
}

const ok = (r: { status: number; body: { error?: unknown } }, what: string) => expect(r.status, `${what}: ${JSON.stringify(r.body.error)}`).toBe(200);
const resultOf = <T>(r: { body: { data?: { result?: unknown } } }) => r.body.data!.result as T;

/** a takeaway order by the API (the counter's Send · pay later) */
async function takeaway(api: ApiSession, prefix: string, lines: Array<{ item_id: string; quantity: number }>): Promise<string> {
  const order_id = runId(prefix);
  const placed = await api.command('SubmitOrder', { order_id, order_type: 'takeaway', lines: lines.map((l, i) => ({ order_item_id: `${order_id}-${i}`, ...l })) });
  ok(placed, 'SubmitOrder');
  return order_id;
}

/** pay one split in cash and close it (the person at the counter) */
async function paySplit(api: ApiSession, ref: Record<string, string>, split_no: number): Promise<{ invoice_id: string; total: number }> {
  const query = Object.entries(ref).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const bill = await api.query<Bill>(`bill?${query}`);
  const s = bill.splits.find((x) => x.split_no === split_no)!;
  const due = s.balance_minor;
  ok(await api.command('AddPayment', { bill_ref: ref, split_no, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: s.dues?.cash_due_minor ?? due, tendered_minor: due }), 'AddPayment');
  const closed = await api.command('CloseSplit', { bill_ref: ref, split_no, expected_total_minor: due });
  ok(closed, 'CloseSplit');
  return { invoice_id: resultOf<{ invoice_id: string }>(closed).invoice_id, total: due };
}

/**
 * The API sessions share the counter device and a device holds one session (a sign-in takes it over): each person
 * signs in for their own step and signs out after it.
 */
async function as<T>(request: APIRequestContext, staff_id: string, pin: string, fn: (api: ApiSession) => Promise<T>): Promise<T> {
  const api = await apiSession(request, staff_id, pin);
  try {
    return await fn(api);
  } finally {
    await api.close();
  }
}

/** the Manager answers a request on tablet 2 (a request raised on the counter device is answered elsewhere, 01d DN-1) */
async function managerAnswers(request: APIRequestContext, alert_id: string, decision: 'approve' | 'reject'): Promise<void> {
  const h = hub();
  const dev = { Authorization: `Bearer ${h.device2.token}` };
  const login = await request.post(`${h.baseURL}/auth/pin`, { headers: dev, data: { staff_id: 'S_MGR', pin: PIN_MANAGER, takeover: true } });
  expect(login.status(), await login.text()).toBe(200);
  const session = ((await login.json()) as { data: { session_token: string } }).data.session_token;
  const headers = { ...dev, 'X-Session-Token': session };
  try {
    const res = await request.post(`${h.baseURL}/commands/answer-request`, {
      headers,
      data: {
        command_id: runId('e2e-qa5l-answer'),
        tenant_id: h.tenant_id,
        branch_id: h.branch_id,
        command_type: 'AnswerRequest',
        payload: { alert_id, decision, method: 'pin', pin: PIN_MANAGER },
        // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
        occurred_at: Date.now(),
        actor_id: 'S_MGR',
        device_id: h.device2.device_id,
      },
    });
    expect(res.status(), await res.text()).toBe(200);
  } finally {
    await request.post(`${h.baseURL}/auth/logout`, { headers, data: {} });
  }
}

// These replays order the run's Paye / Lassi and leave some uncooked (unpaid bills, a held split): the T1 journeys that
// follow in the shard time pickups on that same station ("[T1 #7]" read a promise 4 min past its pickup). Each
// replay leaves the station as it found it: every live line on it cooked.
test.afterEach(async ({ request }, info) => {
  void request; // Playwright needs a destructured fixture first
  if (!['kiosk', 'tablet-landscape'].includes(info.project.name)) return;
  await clearStation(t1Station(t1Run('bag', info, 'en').key));
});

test('[05 v1.0.56 L6 R5-4, R5-43, R5-27] QA QAS000015 / QAS000016: a bill split by person, person 1 paid by the Owner, person 2 by Usman → the Paid list has one row per invoice, each with its OWN payer, amount and time; "mine" only on the caller\'s own', async ({ request }, info) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'one replay per run (Usman\'s shift is shared)');
  const run = t1Run('bag', info, 'en');
  await t1Hub({ kind: 'closeShifts', staff_id: 'S_USMAN' });
  type Row = { order_id: string | null; state: string; invoices: Invoice[] };
  const rowOf = (api: ApiSession, order_id: string) =>
    api.query<{ bills: Row[] }>('bills-today?state=paid&limit=50').then((r) => r.bills.find((b) => b.order_id === order_id));
  // T9: two Paye and a Lassi; split by person, two people; Sana (the Owner here) pays person 1 at Counter 1
  const { order_id, first } = await as(request, 'S_OWNER', '1234', async (owner) => {
    await owner.command('OpenShift', { float_minor: 0, as_drawer: false });
    const id = await takeaway(owner, 'QA5L-R54', [{ item_id: run.items.main.item_id, quantity: 2 }, { item_id: run.items.drink.item_id, quantity: 1 }]);
    ok(await owner.command('SetSplits', { bill_ref: { order_id: id }, mode: 'equal', n: 2 }), 'SetSplits');
    const paid = await paySplit(owner, { order_id: id }, 1);
    await owner.command('StopPaying', { bill_id: (await owner.query<Bill>(`bill?order_id=${id}`)).bill_id }).catch(() => undefined);
    return { order_id: id, first: paid };
  });
  // Ali (Usman) pays person 2 after her
  const { second, his } = await as(request, 'S_USMAN', '1234', async (usman) => {
    ok(await usman.command('OpenShift', { float_minor: 0, as_drawer: false }), 'OpenShift Usman');
    const paid = await paySplit(usman, { order_id }, 2);
    return { second: paid, his: await rowOf(usman, order_id) };
  });
  const mine = await as(request, 'S_OWNER', '1234', (owner) => rowOf(owner, order_id));
  expect(mine, 'the bill is on the Paid list').toBeDefined();
  const bySplit = new Map(mine!.invoices.map((i) => [i.split_no, i]));
  // each invoice as it was paid: never "Ali · Rs 777" for Sana's own part (QA R5-4)
  expect(bySplit.get(1)).toMatchObject({ invoice_id: first.invoice_id, total_minor: first.total, paid_by_name: 'Owner', mine: true });
  expect(bySplit.get(2)).toMatchObject({ invoice_id: second.invoice_id, total_minor: second.total, paid_by_name: 'Usman', mine: false });
  expect(bySplit.get(1)!.paid_at).toBeLessThanOrEqual(bySplit.get(2)!.paid_at);
  // Usman's view of the same row: his own invoice is "mine", the Owner's is not (QA R5-27 / R5-4: QAS000016 under Sana)
  expect(new Map(his!.invoices.map((i) => [i.split_no, i.mine]))).toEqual(new Map([[1, false], [2, true]]));
  // read again later: the rows never rewrite (QA R5-43: QAS000014 became "8:01 PM · Rs 2,168")
  const again = await as(request, 'S_OWNER', '1234', (owner) => rowOf(owner, order_id));
  expect(again!.invoices.map((i) => [i.split_no, i.total_minor, i.paid_at])).toEqual(mine!.invoices.map((i) => [i.split_no, i.total_minor, i.paid_at]));
});

test('[05 v1.0.56 L6 R5-14] QA T9 / T4 + T5 #2: payments, a refused card and the close print NO check bill; Check bill prints one; the seating\'s next bill never reads "printed"', async ({ request }, info) => {
  t1RunsHere(info);
  const run = t1Run('bag', info, 'en');
  const table = qa5Table(info.project.name, 'check');
  const api = await apiSession(request, 'S_OWNER');
  try {
    await api.command('OpenShift', { float_minor: 0, as_drawer: false });
    const seating_id = runId('SEAT-QA5L');
    await t1Hub({ kind: 'seat', table_id: table, seating_id, holder: 'S_OWNER' });
    const round = runId('QA5L-R514');
    ok(await api.command('SubmitOrder', { order_id: round, order_type: 'dine_in', table_id: table, seating_id, lines: [{ order_item_id: `${round}-M`, item_id: run.items.main.item_id, quantity: 2 }] }), 'SubmitOrder');
    const ref = { seating_id };
    const checkJobs = async (mark: number) => (await printJobs(mark)).filter((j) => (j.kind_label ?? '').startsWith('Check bill'));

    // T9 at 7:35: a part in cash, then a refused card payment (no code) — nothing prints by itself
    const mark = await printMark();
    const b0 = await api.query<Bill>(`bill?seating_id=${seating_id}`);
    const part = Math.floor(b0.splits[0]!.balance_minor / 200) * 100;
    ok(await api.command('AddPayment', { bill_ref: ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: part, expected_due_minor: b0.splits[0]!.dues?.cash_due_minor ?? b0.splits[0]!.balance_minor, tendered_minor: part }), 'AddPayment part');
    const refused = await api.command('AddPayment', { bill_ref: ref, split_no: 1, mode_id: 'card', direction: 'in', amount_minor: 100 });
    expect(refused.status).not.toBe(200);
    expect(await checkJobs(mark)).toEqual([]);
    expect((await api.query<Bill>(`bill?seating_id=${seating_id}`)).check_printed_at).toBeNull();

    // the Check bill tap: one check bill job. ⚠️ 05 v1.0.65 QA10-1 (R10-1): the bill reads "printed" only on the
    // printer's ack — this hub's printer never answers, so the queued job leaves check_printed_at null
    const tap = await printMark();
    ok(await api.command('PrintCheckBill', { bill_ref: ref }), 'PrintCheckBill');
    await expect.poll(async () => (await checkJobs(tap)).length).toBe(1);
    expect((await api.query<Bill>(`bill?seating_id=${seating_id}`)).check_printed_at).toBeNull();

    // paid and closed: still the one check bill
    const left = (await api.query<Bill>(`bill?seating_id=${seating_id}`)).splits[0]!;
    ok(await api.command('AddPayment', { bill_ref: ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: left.balance_minor, expected_due_minor: left.dues?.cash_due_minor ?? left.balance_minor, tendered_minor: left.balance_minor }), 'AddPayment rest');
    ok(await api.command('CloseSplit', { bill_ref: ref, split_no: 1, expected_total_minor: b0.splits[0]!.balance_minor }), 'CloseSplit');
    expect(await checkJobs(mark)).toHaveLength(1);

    // T4 + T5 #2: a brand-new bill on the same seating (Start a new bill) — not "Check bill printed"
    const next = runId('QA5L-R514B');
    ok(await api.command('SubmitOrder', { order_id: next, order_type: 'dine_in', table_id: table, seating_id, lines: [{ order_item_id: `${next}-M`, item_id: run.items.main.item_id, quantity: 1 }] }), 'SubmitOrder new bill');
    const fresh = await api.query<Bill>(`bill?seating_id=${seating_id}`);
    expect(fresh.state).not.toBe('closed');
    expect(fresh.check_printed_at).toBeNull();
    expect(fresh.check_bill).toBeNull();
    expect(await checkJobs(mark)).toHaveLength(1);
  } finally {
    await api.close();
  }
});

test('[05 v1.0.56 L6 R5-40] QA Family 2: a discount approved, then asked again → a manager request that REPLACES it; the bill has one discount (the new one), never two', async ({ request }, info) => {
  t1RunsHere(info);
  const run = t1Run('bag', info, 'en');
  type Read = Bill & { totals_default: { total_minor: number; discount_minor: number } };
  const order_id = await as(request, 'S_OWNER', '1234', (api) => takeaway(api, 'QA5L-R540', [{ item_id: run.items.main.item_id, quantity: 4 }]));
  const ref = { order_id };
  const read = () => as(request, 'S_OWNER', '1234', (api) => api.query<Read>(`bill?order_id=${order_id}`));
  // the cashier (fixture R_CASH: apply-discount needs a manager) asks; a manager request every time
  const ask = (value: number) =>
    as(request, 'S_CASH', '999999', async (api) => {
      const r = await api.command('ApplyDiscount', { bill_ref: ref, kind: 'percent', value, reason_code: 'regular_customer' });
      ok(r, 'ApplyDiscount');
      const pending = resultOf<{ pending?: { alert_id: string } }>(r).pending;
      expect(pending, 'a manager request').toBeDefined();
      return pending!.alert_id;
    });
  expect((await read()).discount).toBeNull();
  // 10 % asked and approved
  await managerAnswers(request, await ask(1_000), 'approve');
  const first = await read();
  expect(first.discount).toMatchObject({ kind: 'percent', value: 1_000 });
  // asked again (QA: the dialog allowed a second discount on Family 2): a request, never DISCOUNT_APPROVED / a second one
  const again = await ask(500);
  expect((await read()).discount).toMatchObject({ value: 1_000 }); // nothing changes until the manager says yes
  await managerAnswers(request, again, 'approve');
  const after = await read();
  expect(after.discount).toMatchObject({ kind: 'percent', value: 500 });
  // one discount: 5 % of the bill, not 10 % + 5 %
  expect(after.totals_default.discount_minor).toBeLessThan(first.totals_default.discount_minor);
  expect(after.totals_default.discount_minor).toBeGreaterThan(0);
});

test('[05 v1.0.56 L6 R5-50; 05 v1.0.73 QA15-19] QA QAC000001 (slips 048 / 049): the return\'s credit note prints once, at the give-back; "Gave back · print credit note" prints nothing more — DUPLICATE #1 only on a real reprint', async ({ request }, info) => {
  t1RunsHere(info);
  const run = t1Run('bag', info, 'en');
  const api = await apiSession(request, 'S_OWNER');
  try {
    await api.command('OpenShift', { float_minor: 0, as_drawer: false });
    const order_id = await takeaway(api, 'QA5L-R550', [{ item_id: run.items.main.item_id, quantity: 1 }, { item_id: run.items.drink.item_id, quantity: 1 }]);
    const { invoice_id } = await paySplit(api, { order_id }, 1);
    // T14: the Lassi comes back (QA: Mix Sabzi) — asked, the Manager approves on tablet 2
    const mark = await printMark();
    const asked = await api.command('ReturnFromInvoice', { invoice_id, lines: [{ order_item_id: `${order_id}-1`, units: 1 }], reason_code: 'cold' });
    ok(asked, 'ReturnFromInvoice');
    const { pending, return_id } = resultOf<{ pending: { alert_id: string }; return_id: string }>(asked);
    await managerAnswers(request, pending.alert_id, 'approve');
    const creditNotes = async () => (await printJobs(mark)).filter((j) => /CREDIT NOTE/.test(j.text));
    // ⚠️ 05 v1.0.73 QA15-19: one return = ONE credit note, printed at the give-back with the final wording — the approval
    // prints nothing (it printed "Given back in cash", then the give-back an unmarked second original)
    await new Promise((r) => setTimeout(r, 1_500));
    expect(await creditNotes(), 'QA15-19: the approval prints no credit note').toHaveLength(0);

    // "Gave back · print credit note": the refund prints the note once; the print asked once — nothing more (QA: 049 DUPLICATE #1)
    const refund = await api.command('RecordReturnRefund', { return_id });
    ok(refund, 'RecordReturnRefund');
    const credit_invoice_id = resultOf<{ credit_invoice_id: string }>(refund).credit_invoice_id;
    await expect.poll(async () => (await creditNotes()).length, { message: 'QA15-19: the give-back printed the credit note (once)' }).toBe(1);
    const once = await api.command('PrintBillDocument', { doc: 'credit_note', ref_id: credit_invoice_id, once: true });
    ok(once, 'PrintBillDocument once');
    expect(resultOf(once)).toMatchObject({ printed: false, already_printed: true });
    expect(await creditNotes()).toHaveLength(1);
    expect((await creditNotes()).some((j) => /DUPLICATE/.test(j.text))).toBe(false);

    // a real reprint is a DUPLICATE #1
    ok(await api.command('PrintBillDocument', { doc: 'credit_note', ref_id: credit_invoice_id }), 'PrintBillDocument reprint');
    await expect.poll(async () => (await creditNotes()).length).toBe(2);
    expect((await creditNotes())[1]!.text).toMatch(/DUPLICATE #1/);
  } finally {
    await api.close();
  }
});

test('[05 v1.0.56 L6 R5-52] QA QAS000015 (slip 038): a bill split between two people, a 1-unit Paye and a 1-unit Lassi each shared — person 1\'s receipt prints "1/2 Paye" and "1/2 Lassi", never "1 Halwa Puri 225" (the full quantity at half price)', async ({ request }, info) => {
  t1RunsHere(info);
  const run = t1Run('bag', info, 'en');
  const api = await apiSession(request, 'S_OWNER');
  try {
    await api.command('OpenShift', { float_minor: 0, as_drawer: false });
    // one of each (a slot station makes every unit its own one-unit line, so the shares are per unit)
    const order_id = await takeaway(api, 'QA5L-R552', [{ item_id: run.items.main.item_id, quantity: 1 }, { item_id: run.items.drink.item_id, quantity: 1 }]);
    ok(await api.command('SetSplits', { bill_ref: { order_id }, mode: 'equal', n: 2 }), 'SetSplits');
    const mark = await printMark();
    await paySplit(api, { order_id }, 1);
    let receipt: string | undefined;
    await expect(async () => {
      receipt = (await printJobs(mark)).find((j) => j.kind_label === 'Receipt')?.text;
      expect(receipt, 'person 1\'s receipt').toBeDefined();
    }).toPass({ timeout: 10_000 });
    const lines = receipt!.split('\n');
    const lineOf = (name: string) => lines.find((l) => l.includes(name)) ?? '';
    for (const name of [run.items.main.name, run.items.drink.name]) {
      expect(lineOf(name), name).toMatch(new RegExp(`^1/2 of 1 ${name}`)); // ⚠️ 05 v1.0.76 QA17 NIT 41: "1/2 of 1 Paye"
      expect(receipt, name).not.toMatch(new RegExp(`^\\s*1 ${name}`, 'm'));
    }
  } finally {
    await api.close();
  }
});
