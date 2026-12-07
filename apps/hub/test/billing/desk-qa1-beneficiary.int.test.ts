// 05 v1.0.47 (lead + owner 2026-11-29 DESK QA round 1) R-Q5 / row QA-7 (F30 BLOCKER, F31 MAJOR), 01d v1.3.15 DN-8:
// nobody approves a request where they are the requester or the recipient. A petty advance names its recipient as the
// request's beneficiary (`request.beneficiary_staff_id`), a settle names the advance's holder; neither is an answerer
// target and AnswerRequest from them → 403 PERMISSION_DENIED { reason: 'own_request' }. The advance card names the
// recipient (`details.identifier`) and reads `reason: 'advance'`. Real commands over HTTP through the hub's writer;
// PKR amounts (exponent 2). In the QA report the recipient was Imran, a manager: here the Manager is the recipient.
import { afterEach, describe, expect, it } from 'vitest';
import { alerts } from '../../src/alerts/raise';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { answer, drawerDevice, post, signIn, signInOn, STAFF, startBilling, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;
let manager: Who;
let owner: Who;

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

async function start(float_minor = 0): Promise<void> {
  hub = await startBilling();
  const kiosk = drawerDevice(hub, 'Counter kiosk');
  cashier = signInOn(hub, STAFF.cashier, kiosk);
  manager = signIn(hub, STAFF.manager);
  owner = signIn(hub, 'S_OWNER');
  const shift = await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor, as_drawer: true });
  expect(shift.status, JSON.stringify(shift.error)).toBe(200);
  hub.clock.advance(1_000);
}

const db = () => hub.deps.db;
const pendingOf = (r: Reply): string => (r.result!.pending as { alert_id: string }).alert_id;
const advanceTo = (staff: string, amount_minor: number) =>
  post(hub, cashier, 'record-petty-cash', 'RecordPettyCash', { kind: 'advance', amount_minor, category_id: 'staff_advance', advance_staff_id: staff });
/** The answerer rows of the request's first step (AttemptSent / EscalationStepped recipients, set 'answerer'). */
function answerers(alert_id: string): string[] {
  const rows = db()
    .prepare(`SELECT payload FROM events WHERE event_type IN ('AttemptSent', 'EscalationStepped') AND json_extract(payload, '$.alert_id') = ? ORDER BY seq`)
    .pluck()
    .all(alert_id) as string[];
  const out = new Set<string>();
  for (const row of rows) {
    for (const r of (JSON.parse(row) as { recipients: { staff_id: string | null; set: string }[] }).recipients) if (r.set === 'answerer' && r.staff_id !== null) out.add(r.staff_id);
  }
  return [...out].sort();
}
const requestOf = (alert_id: string) => JSON.parse(db().prepare('SELECT request_json FROM alerts WHERE alert_id = ?').pluck().get(alert_id) as string) as Record<string, unknown>;

describe('[05 v1.0.47 QA-7, R-Q5, 01d DN-8] the recipient never approves the money that goes to them', () => {
  it('[05 v1.0.47 QA-7, F30] "Imran can\'t approve his own advance": Rs 1,000 to the Manager → his answer with his own PIN → 403 own_request; the Owner approves', async () => {
    await start();
    const r = await advanceTo(STAFF.manager, 100_000);
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const alert_id = pendingOf(r);
    // stored with the request, and the recipient is not an answerer target (the Owner is)
    expect(requestOf(alert_id)).toMatchObject({ right_mode: 'holders', beneficiary_staff_id: STAFF.manager });
    expect(answerers(alert_id)).not.toContain(STAFF.manager);
    expect(answerers(alert_id)).toContain('S_OWNER');
    const own = await answer(hub, manager, alert_id, 'approve');
    expect(own.status).toBe(403);
    expect(own.error).toEqual({ code: 'PERMISSION_DENIED', details: { reason: 'own_request' } });
    expect(db().prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'PettyCashAdvanced'`).pluck().get()).toBe(0);
    expect(alerts.listOpen(db(), { kind: 'petty_cash' }).map((a) => a.alert_id)).toEqual([alert_id]);
    const byOwner = await answer(hub, owner, alert_id, 'approve');
    expect(byOwner.status, JSON.stringify(byOwner.error)).toBe(200);
    expect(byOwner.events.filter((e) => e.event_type === 'PettyCashAdvanced')).toHaveLength(1);
  });

  it('[05 v1.0.47 QA-7, F30] the settle of that advance names its holder: the Manager cannot approve it either; the Owner can', async () => {
    await start();
    const r = await advanceTo(STAFF.manager, 100_000);
    expect((await answer(hub, owner, pendingOf(r), 'approve')).status).toBe(200);
    const entry_id = r.result!.entry_id as string;
    const s = await post(hub, cashier, 'settle-petty-advance', 'SettlePettyAdvance', { entry_id, spent_minor: 60_000, returned_minor: 40_000 });
    expect(s.status, JSON.stringify(s.error)).toBe(200);
    const alert_id = pendingOf(s);
    expect(requestOf(alert_id)).toMatchObject({ beneficiary_staff_id: STAFF.manager });
    expect(answerers(alert_id)).not.toContain(STAFF.manager);
    const own = await answer(hub, manager, alert_id, 'approve');
    expect(own.status).toBe(403);
    expect(own.error).toEqual({ code: 'PERMISSION_DENIED', details: { reason: 'own_request' } });
    const byOwner = await answer(hub, owner, alert_id, 'approve');
    expect(byOwner.status, JSON.stringify(byOwner.error)).toBe(200);
  });

  it('[05 v1.0.47 QA-7] an out (no person) names no beneficiary: the request part has no key', async () => {
    await start(100_000); // ⚠️ 05 v1.0.52 QA4-2: a drop needs the cash in the drawer
    const r = await post(hub, cashier, 'record-petty-cash', 'RecordPettyCash', { kind: 'drop', amount_minor: 100_000 });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(requestOf(pendingOf(r))).not.toHaveProperty('beneficiary_staff_id');
  });
});

describe('[05 v1.0.47 QA-7, F31] the advance card names its recipient', () => {
  it('[05 v1.0.47 QA-7, F31] "the advance card names Ali": details = { amount, reason: advance, identifier: the recipient\'s name }', async () => {
    await start();
    const r = await advanceTo(STAFF.orderTaker, 100_000);
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const details = db().prepare('SELECT details_json FROM alerts WHERE alert_id = ?').pluck().get(pendingOf(r)) as string;
    expect(JSON.parse(details)).toEqual({ amount: 100_000, reason: 'advance', identifier: 'Order taker' });
  });
});
