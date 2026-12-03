// 05 v1.0.40 (owner 2026-11-29 DESK-QA, D-1 strict; Chrome QA B1 BLOCKER) rows DG-1 – DG-4 and 01d v1.3.12 DN-1:
// no advance to yourself; every advance and every settle asks a manager (holders of close-shift-for-others) who
// answers on their own device; a per-recipient daily advance cap (`advance_daily_cap_minor`, default Rs 5,000)
// counting every entry of the business day and the open advance requests. Tests #64a – #64d. Real commands over HTTP
// through the hub's writer and the real `shifts` fold; PKR amounts (exponent 2).
import { afterEach, describe, expect, it } from 'vitest';
import { alerts } from '../../src/alerts/raise';
import { hubBilling } from '../../src/billing/defaults';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { endSessionNow, type TestHub } from '../helpers/test-hub';
import { answer, drawerDevice, post, signIn, signInOn, STAFF, startBilling, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;
let manager: Who;
let owner: Who;
let kiosk: { deviceId: string; token: string };
let drawerShift: string;

const OWNER = 'S_OWNER';

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

async function start(): Promise<void> {
  hub = await startBilling();
  kiosk = drawerDevice(hub, 'Counter kiosk');
  cashier = signInOn(hub, STAFF.cashier, kiosk);
  manager = signIn(hub, STAFF.manager);
  owner = signIn(hub, OWNER);
  const shift = await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true });
  expect(shift.status, JSON.stringify(shift.error)).toBe(200);
  drawerShift = shift.result!.shift_id as string;
  hub.clock.advance(1_000);
}

const db = () => hub.deps.db;
/** The Manager signs in on the Cashier's kiosk (the Cashier's session ends, as Switch user does). */
function managerOnTheKiosk(): Who {
  endSessionNow(hub, cashier.sessionId);
  return signInOn(hub, STAFF.manager, kiosk);
}
const record = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'record-petty-cash', 'RecordPettyCash', payload);
const settle = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'settle-petty-advance', 'SettlePettyAdvance', payload);
const approve = (who: Who, alert_id: string, decision: 'approve' | 'reject' = 'approve'): Promise<Reply> => answer(hub, who, alert_id, decision);
const pendingOf = (r: Reply): string => (r.result!.pending as { alert_id: string }).alert_id;
const pettyEvents = (type: string) => db().prepare(`SELECT payload FROM events WHERE event_type = ? ORDER BY seq`).pluck().all(type) as string[];
const expectedOf = (shift_id: string) => db().prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(shift_id);
const advanceTo = (who: Who, staff: string, amount_minor: number) => record(who, { kind: 'advance', amount_minor, category_id: 'staff_advance', advance_staff_id: staff });

/** A recorded (approved) advance from the Cashier to `staff`; its entry id. */
async function approvedAdvance(staff: string, amount_minor: number): Promise<string> {
  const r = await advanceTo(cashier, staff, amount_minor);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  const a = await approve(manager, pendingOf(r));
  expect(a.status, JSON.stringify(a.error)).toBe(200);
  return r.result!.entry_id as string;
}

describe('[05 v1.0.40 DG-1, #64a] no advance to yourself', () => {
  it('[#64a] the Cashier recording an advance to himself → 422 PETTY_ADVANCE_SELF; no event, no request', async () => {
    await start();
    const r = await advanceTo(cashier, STAFF.cashier, 490_000);
    expect(r.status).toBe(422);
    expect(r.error).toEqual({ code: 'PETTY_ADVANCE_SELF', details: {} });
    expect(pettyEvents('PettyCashAdvanced')).toEqual([]);
    expect(alerts.listOpen(db(), { kind: 'petty_cash' })).toEqual([]);
  });
});

describe('[05 v1.0.40 DG-2, 01d v1.3.12 DN-1, #64b] every advance asks a manager, on the manager’s own device', () => {
  it('[#64b] Rs 1,000 (under the petty limit, grant allowed) raises the request; no PettyCashAdvanced until approved; expected unchanged', async () => {
    await start();
    const r = await advanceTo(cashier, STAFF.orderTaker, 100_000);
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const alert_id = pendingOf(r);
    expect(r.events.map((e) => e.event_type)).not.toContain('PettyCashAdvanced');
    expect(expectedOf(drawerShift)).toBe(0);
    const a = await approve(manager, alert_id);
    expect(a.status, JSON.stringify(a.error)).toBe(200);
    expect(a.events.filter((e) => e.event_type === 'PettyCashAdvanced')).toHaveLength(1);
    expect(expectedOf(drawerShift)).toBe(-100_000);
  });

  it('[#64b, DN-1] the manager answering on the requester’s kiosk → 403 requester_device (nothing written); on his own tablet → approved', async () => {
    await start();
    const r = await advanceTo(cashier, STAFF.orderTaker, 100_000);
    const alert_id = pendingOf(r);
    const managerOnKiosk = managerOnTheKiosk();
    const here = await approve(managerOnKiosk, alert_id);
    expect(here.status).toBe(403);
    expect(here.error).toEqual({ code: 'PERMISSION_DENIED', details: { reason: 'requester_device' } });
    expect(alerts.listOpen(db(), { kind: 'petty_cash' }).map((a) => a.alert_id)).toEqual([alert_id]);
    const there = await approve(manager, alert_id);
    expect(there.status, JSON.stringify(there.error)).toBe(200);
  });

  it('[#64b] the requester never answers his own request (01d rule 5); an out under the limit stays direct', async () => {
    await start();
    const mine = await managerOwnShift();
    const r = await advanceTo(manager, STAFF.cashier, 50_000);
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const self = await approve(manager, pendingOf(r));
    expect(self.status).toBe(403);
    const byOwner = await approve(owner, pendingOf(r));
    expect(byOwner.status, JSON.stringify(byOwner.error)).toBe(200);
    expect(expectedOf(mine)).toBe(-50_000);
    const out = await record(cashier, { kind: 'out', amount_minor: 10_000, category_id: 'supplies' });
    expect(out.result).toEqual({ entry_id: out.result!.entry_id });
    expect(pettyEvents('PettyCashOut')).toHaveLength(1);
  });
});

async function managerOwnShift(): Promise<string> {
  const r = await post(hub, manager, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: false });
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r.result!.shift_id as string;
}

describe('[05 v1.0.40 DG-3, #64c] every settle asks a manager (kind petty_settle)', () => {
  it('[#64c] Settle (spent 4,900) raises petty_settle; nothing settled until approved; approve → PettyCashSettled with requester / approver / alert_id', async () => {
    await start();
    const entry_id = await approvedAdvance(STAFF.orderTaker, 490_000);
    const s = await settle(cashier, { entry_id, spent_minor: 490_000, returned_minor: 0 });
    expect(s.status, JSON.stringify(s.error)).toBe(200);
    const alert_id = pendingOf(s);
    expect(s.result).toEqual({ entry_id, pending: { alert_id } });
    expect(pettyEvents('PettyCashSettled')).toEqual([]);
    expect(db().prepare('SELECT settled_at FROM petty_cash WHERE entry_id = ?').pluck().get(entry_id)).toBeNull();
    const open = alerts.listOpen(db(), { kind: 'petty_settle' });
    expect(open).toHaveLength(1);
    expect(open[0]!.values).toMatchObject({ entry_id, shift_id: drawerShift, spent_minor: 490_000, returned_minor: 0, has_note: false, note_id: null });

    // a second settle while one is open
    const twice = await settle(cashier, { entry_id, spent_minor: 490_000, returned_minor: 0 });
    expect(twice.status).toBe(409);
    expect(twice.error).toEqual({ code: 'PETTY_SETTLE_PENDING', details: { alert_id } });

    // on the requester's kiosk → refused; on the manager's own device → settled
    expect((await approve(managerOnTheKiosk(), alert_id)).error?.details).toEqual({ reason: 'requester_device' });
    const a = await approve(manager, alert_id);
    expect(a.status, JSON.stringify(a.error)).toBe(200);
    const done = a.events.filter((e) => e.event_type === 'PettyCashSettled');
    expect(done).toHaveLength(1);
    expect(done[0]!.payload).toEqual({
      entry_id,
      shift_id: drawerShift,
      spent_minor: 490_000,
      returned_minor: 0,
      has_note: false,
      note_id: null,
      requester_staff_id: STAFF.cashier,
      approver_staff_id: STAFF.manager,
      alert_id,
    });
    expect(db().prepare('SELECT settled_at FROM petty_cash WHERE entry_id = ?').pluck().get(entry_id)).not.toBeNull();
  });

  it('[#64c] reject closes the request and settles nothing; the note is kept under its own note_id; approve after another settle → 409 PETTY_ADVANCE_SETTLED', async () => {
    await start();
    const entry_id = await approvedAdvance(STAFF.orderTaker, 200_000);
    const s = await settle(cashier, { entry_id, spent_minor: 150_000, returned_minor: 50_000, note: 'market change' });
    const alert_id = pendingOf(s);
    const note_id = (alerts.listOpen(db(), { kind: 'petty_settle' })[0]!.values as { note_id: string }).note_id;
    expect(db().prepare('SELECT text FROM bill_texts WHERE subject_id = ?').pluck().get(note_id)).toBe('market change');
    const r = await approve(manager, alert_id, 'reject');
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(pettyEvents('PettyCashSettled')).toEqual([]);
    expect(alerts.listOpen(db(), { kind: 'petty_settle' })).toEqual([]);
    // two settles in flight can't both settle: the first approve wins, the second is refused at answer
    const s1 = await settle(cashier, { entry_id, spent_minor: 200_000, returned_minor: 0 });
    const a1 = await approve(manager, pendingOf(s1));
    expect(a1.status, JSON.stringify(a1.error)).toBe(200);
    expect(expectedOf(drawerShift)).toBe(-200_000);
    const again = await settle(cashier, { entry_id, spent_minor: 200_000, returned_minor: 0 });
    expect(again.error?.code).toBe('PETTY_ADVANCE_SETTLED');
  });

  it('[#64c, §3.14] CountShift closes the shift’s open petty_settle requests obsolete', async () => {
    await start();
    const entry_id = await approvedAdvance(STAFF.orderTaker, 100_000);
    const s = await settle(cashier, { entry_id, spent_minor: 100_000, returned_minor: 0 });
    const alert_id = pendingOf(s);
    // ⚠️ 05 v1.0.59 QA7-3 (R7-3): a count with a difference carries its reason_code
    const c = await post(hub, cashier, 'count-shift', 'CountShift', { shift_id: drawerShift, counted_minor: 0, reason_code: 'unknown' });
    expect(c.status, JSON.stringify(c.error)).toBe(200);
    expect(c.result!.closed_requests).toContain(alert_id);
    expect(alerts.listOpen(db(), { kind: 'petty_settle' })).toEqual([]);
  });
});

describe('[05 v1.0.40 DG-4, #64d] the daily advance cap per recipient', () => {
  it('[#64d] B1 repro: Rs 4,900 to the Order taker, then another Rs 4,900 → the second is refused 422 PETTY_ADVANCE_CAP (open requests count too)', async () => {
    await start();
    const first = await advanceTo(cashier, STAFF.orderTaker, 490_000);
    expect(first.status, JSON.stringify(first.error)).toBe(200);
    // still pending: the open request counts
    const second = await advanceTo(cashier, STAFF.orderTaker, 490_000);
    expect(second.status).toBe(422);
    expect(second.error).toEqual({ code: 'PETTY_ADVANCE_CAP', details: { cap_minor: 500_000, used_minor: 490_000, left_minor: 10_000 } });
    // once approved (recorded) it still counts; Rs 100 fits exactly
    expect((await approve(manager, pendingOf(first))).status).toBe(200);
    const fits = await advanceTo(cashier, STAFF.orderTaker, 10_000);
    expect(fits.status, JSON.stringify(fits.error)).toBe(200);
    const over = await advanceTo(cashier, STAFF.orderTaker, 1);
    expect(over.error).toEqual({ code: 'PETTY_ADVANCE_CAP', details: { cap_minor: 500_000, used_minor: 500_000, left_minor: 0 } });
    // another recipient has their own cap
    expect((await advanceTo(cashier, STAFF.manager, 490_000)).status).toBe(200);
  });

  it('[#64d] settled advances still count; the apply re-checks the cap against recorded entries', async () => {
    await start();
    const a = await advanceTo(cashier, STAFF.orderTaker, 300_000);
    const b = await advanceTo(cashier, STAFF.orderTaker, 200_000);
    expect(b.status, JSON.stringify(b.error)).toBe(200);
    // the owner withdraws nothing; both pending sum to the cap. Approve the first, settle it; the second still fits.
    expect((await approve(manager, pendingOf(a))).status).toBe(200);
    expect((await approve(manager, pendingOf(b))).status).toBe(200);
    expect(pettyEvents('PettyCashAdvanced')).toHaveLength(2);
    const full = await advanceTo(cashier, STAFF.orderTaker, 1);
    expect(full.error?.code).toBe('PETTY_ADVANCE_CAP');
  });

  it('[#64d] a branch cap from the billing settings (advance_daily_cap_minor) replaces the default', async () => {
    await start();
    const cur = currentConfigEntry()!;
    const hb = hubBilling(cur.config);
    swapBranchConfig({
      ...cur,
      config: { ...cur.config, billing: { ...hb.settings, jurisdiction: hb.jurisdiction, tax_profiles: [], advance_daily_cap_minor: 100_000 } as never },
    });
    const r = await advanceTo(cashier, STAFF.orderTaker, 100_001);
    expect(r.error).toEqual({ code: 'PETTY_ADVANCE_CAP', details: { cap_minor: 100_000, used_minor: 0, left_minor: 100_000 } });
    expect((await advanceTo(cashier, STAFF.orderTaker, 100_000)).status).toBe(200);
  });
});
