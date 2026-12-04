// 05 v1.0.41 (owner 2026-11-29 DESK-BUILD) lane C — the drawer: DB-9 cash drop to the safe and the drawer limit
// (#65t, #65u), DB-10 blind count by notes (#65v), DB-18 advances-today (#65al), DB-20 shift view reads (#65an).
// Real commands over HTTP through the hub's writer and the real `shifts` fold; PKR amounts (exponent 2).
import { afterEach, describe, expect, it } from 'vitest';
import type { ReportDocInput } from '@pos/domain';
import { hubBilling } from '../../src/billing/defaults';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { startVoids } from '../voids/fixtures';
import { answer, billingDirectory, drawerDevice, post, signIn, signInOn, STAFF, startBilling, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;
let manager: Who;
let kiosk: { deviceId: string; token: string };
let drawerShift: string;

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

const db = () => hub.deps.db;

async function start(float_minor = 0): Promise<void> {
  hub = await startBilling();
  kiosk = drawerDevice(hub, 'Counter kiosk');
  cashier = signInOn(hub, STAFF.cashier, kiosk);
  manager = signIn(hub, STAFF.manager);
  const shift = await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor, as_drawer: true });
  expect(shift.status, JSON.stringify(shift.error)).toBe(200);
  drawerShift = shift.result!['shift_id'] as string;
  hub.clock.advance(1_000);
}

/** Switch user on a device (00 M20 takeover): `prev`'s session ends, `staffId` signs in on the same device. */
function switchUser(prev: Who, staffId: string): Who {
  db().prepare(`UPDATE staff_sessions SET ended_at = ?, end_reason = 'logout' WHERE session_id = ?`).run(hub.clock.branchNow(), prev.sessionId);
  return signInOn(hub, staffId, { deviceId: prev.deviceId, token: prev.token });
}

/** The branch's billing settings with `over` merged in (the sync holder, as the DG-4 tests do). */
function setBilling(over: Record<string, unknown>): void {
  const cur = currentConfigEntry()!;
  const hb = hubBilling(cur.config);
  swapBranchConfig({ ...cur, config: { ...cur.config, billing: { ...hb.settings, jurisdiction: hb.jurisdiction, tax_profiles: [], ...over } as never } });
}

async function get<T>(who: Who, url: string): Promise<{ status: number; data: T; error?: { code: string; details?: unknown } }> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  const body = res.json() as { data: T; error?: { code: string; details?: unknown } };
  return { status: res.statusCode, data: body.data, ...(body.error === undefined ? {} : { error: body.error }) };
}

const record = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'record-petty-cash', 'RecordPettyCash', payload);
const drop = (who: Who, amount_minor: number, extra: Record<string, unknown> = {}): Promise<Reply> => record(who, { kind: 'drop', amount_minor, ...extra });
const pendingOf = (r: Reply): string => (r.result!['pending'] as { alert_id: string }).alert_id;
const expectedOf = (shift_id: string) => db().prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(shift_id) as number;
const eventsOf = (type: string) => (db().prepare('SELECT payload FROM events WHERE event_type = ? ORDER BY seq').pluck().all(type) as string[]).map((p) => JSON.parse(p) as Record<string, unknown>);

interface ShiftViewData {
  shift_id: string;
  petty: Array<{ entry_id: string; kind: string }>;
  cash_to_safe: { count: number; amount_minor: number; entries: Array<{ entry_id: string; amount_minor: number; bag_no: string | null; at: number }> };
  expected_minor: number | null;
  drop_prompt: boolean;
  drawer_held_by: { staff_name: string | null } | null;
  limits: { petty_cash_limit_minor: number; advance_daily_cap_minor: number; drawer_drop_limit_minor: number };
}
/** The query handler's own statements on the read connection: the request minus a probe that fails at Zod (auth / session only). */
async function handlerStatements(who: Who, url: string): Promise<number> {
  const counter = statementCounter(hub.deps.readDb);
  const before = counter.count;
  const probe = await get(who, `${url}${url.includes('?') ? '&' : '?'}__zod_fail=1`);
  expect(probe.status).toBe(400);
  const mid = counter.count;
  const real = await get(who, url);
  expect(real.status, JSON.stringify(real.error)).toBe(200);
  return counter.count - mid - (mid - before);
}

const shiftView = async (who: Who, shift_id?: string): Promise<ShiftViewData> => {
  const r = await get<ShiftViewData>(who, `/queries/shift${shift_id === undefined ? '' : `?shift_id=${shift_id}`}`);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r.data;
};

/** A drop by the cashier, approved by the manager on his own device; the entry id. */
async function approvedDrop(amount_minor: number, extra: Record<string, unknown> = {}): Promise<string> {
  const r = await drop(cashier, amount_minor, extra);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  const a = await answer(hub, manager, pendingOf(r), 'approve');
  expect(a.status, JSON.stringify(a.error)).toBe(200);
  return r.result!['entry_id'] as string;
}

// ------------------------------------------------------------------------------------------------ DB-9

describe('[05 v1.0.61 QA8-4 R8-4] a Cash to safe request reads "Cash to safe" on every lock-only row, never "Petty cash"', () => {
  it('the asker\'s my-requests row carries alert.cash_drop.lock; a petty out keeps alert.petty_cash.lock', async () => {
    await start(1_000_000);
    const dropId = pendingOf(await drop(cashier, 50_000, { bag_no: 'B-40' }));
    const res = await hub.app.inject({ method: 'GET', url: '/queries/my-requests', headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    expect(res.statusCode, res.body).toBe(200);
    const rows = (res.json() as { data: { requests: Array<{ alert_id: string; lock: { kind_label_key: string } }> } }).data.requests;
    expect(rows.find((r) => r.alert_id === dropId)!.lock.kind_label_key).toBe('alert.cash_drop.lock');
  });

  it('[05 v1.0.62 QA9-8 R9-8; 01d v1.3.24] the manager says no → the asker\'s request_result names the drop (request_label_key alert.cash_drop.lock) and who answered, in the inbox (a reload / restart) as live', async () => {
    await start(1_000_000);
    const dropId = pendingOf(await drop(cashier, 50_000, { bag_no: 'B-41' }));
    expect((await answer(hub, manager, dropId, 'reject')).status).toBe(200);
    const res = await hub.app.inject({ method: 'GET', url: '/queries/alerts-inbox', headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    expect(res.statusCode, res.body).toBe(200);
    const rows = (res.json() as { data: { alerts: Array<{ kind: string; outcome?: string; by_name?: string; request_label_key?: string | null }> } }).data.alerts;
    expect(rows.find((r) => r.kind === 'request_result')).toMatchObject({ outcome: 'rejected', by_name: 'Manager', request_label_key: 'alert.cash_drop.lock' });
  });
});

describe('[05 v1.0.41 DB-9, #65t] RecordPettyCash kind drop — always a manager request, on the caller’s own shift', () => {
  it('[#65t] Rs 500 (under the petty limit, grant allowed) raises the petty_cash request; nothing moves until the manager approves; then PettyCashDropped with bag_no and expected − amount', async () => {
    await start(1_000_000);
    const r = await drop(cashier, 50_000, { bag_no: ' B-07 ', note: 'evening bag' });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const alert_id = pendingOf(r);
    expect(r.events.map((e) => e.event_type)).not.toContain('PettyCashDropped');
    expect(expectedOf(drawerShift)).toBe(1_000_000);
    const raised = db().prepare(`SELECT kind, values_json FROM alerts WHERE alert_id = ?`).get(alert_id) as { kind: string; values_json: string };
    expect(raised.kind).toBe('petty_cash');
    expect(JSON.parse(raised.values_json)).toMatchObject({ kind: 'drop', category_id: null, advance_staff_id: null, bag_no: 'B-07', amount_minor: 50_000, shift_id: drawerShift, has_note: true });

    const a = await answer(hub, manager, alert_id, 'approve');
    expect(a.status, JSON.stringify(a.error)).toBe(200);
    expect(eventsOf('PettyCashDropped')).toEqual([
      { entry_id: r.result!['entry_id'], shift_id: drawerShift, amount_minor: 50_000, bag_no: 'B-07', has_note: true, requester_staff_id: STAFF.cashier, approver_staff_id: STAFF.manager, alert_id },
    ]);
    expect(eventsOf('PettyCashOut')).toEqual([]);
    expect(expectedOf(drawerShift)).toBe(950_000);
    expect(db().prepare(`SELECT kind, category_id, bag_no FROM petty_cash WHERE entry_id = ?`).get(r.result!['entry_id'])).toEqual({ kind: 'drop', category_id: null, bag_no: 'B-07' });
    // the audit row: action petty_cash, kind drop, the bag number; never the note text
    const audit = db().prepare(`SELECT action, amount_minor, detail_json FROM audit_entries WHERE action = 'petty_cash'`).all() as Array<{ action: string; amount_minor: number; detail_json: string }>;
    expect(audit).toHaveLength(1);
    expect(audit[0]!.amount_minor).toBe(50_000);
    expect(JSON.parse(audit[0]!.detail_json)).toMatchObject({ kind: 'drop', bag_no: 'B-07', category_id: null });
    expect(audit[0]!.detail_json).not.toContain('evening bag');
  });

  it('[#65t] reject → nothing recorded; a drop without bag_no records bag_no null', async () => {
    await start(1_000_000);
    const r = await drop(cashier, 10_000);
    expect((await answer(hub, manager, pendingOf(r), 'reject')).status).toBe(200);
    expect(eventsOf('PettyCashDropped')).toEqual([]);
    expect(expectedOf(drawerShift)).toBe(1_000_000);
    await approvedDrop(20_000);
    expect(eventsOf('PettyCashDropped').map((e) => e['bag_no'])).toEqual([null]);
    expect(expectedOf(drawerShift)).toBe(980_000);
  });

  it('[#65t] shape: a drop with a category, paid_to or advance_staff_id → 400; bag_no > 20 → 400; an out with bag_no or without a category → 400', async () => {
    await start();
    for (const [payload, path] of [
      [{ kind: 'drop', amount_minor: 1_000, category_id: 'supplies' }, 'category_id'],
      [{ kind: 'drop', amount_minor: 1_000, paid_to: 'Bank' }, 'paid_to'],
      [{ kind: 'drop', amount_minor: 1_000, advance_staff_id: STAFF.orderTaker }, 'advance_staff_id'],
      [{ kind: 'drop', amount_minor: 1_000, bag_no: 'x'.repeat(21) }, 'bag_no'],
      [{ kind: 'out', amount_minor: 1_000, category_id: 'supplies', bag_no: 'B1' }, 'bag_no'],
      [{ kind: 'out', amount_minor: 1_000 }, 'category_id'],
    ] as const) {
      const r = await record(cashier, payload);
      expect(r.status, JSON.stringify(payload)).toBe(400);
      expect(JSON.stringify(r.error), JSON.stringify(payload)).toContain(path);
    }
    expect(db().prepare(`SELECT COUNT(*) FROM alerts WHERE kind = 'petty_cash'`).pluck().get()).toBe(0);
  });

  it('[#65t, DG-6] no own shift → 409 no_shift; at another person’s drawer with an own shift → 409 drawer_of_other; nothing raised', async () => {
    await start(100_000);
    const mgr = switchUser(cashier, STAFF.manager);
    expect((await drop(mgr, 1_000)).error).toEqual({ code: 'SHIFT_NOT_OPEN', details: { reason: 'no_shift' } });
    const own = await post(hub, mgr, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: false });
    expect(own.status).toBe(200);
    expect((await drop(mgr, 1_000)).error).toEqual({ code: 'SHIFT_NOT_OPEN', details: { reason: 'drawer_of_other', staff_name: 'Cashier' } });
    expect(db().prepare(`SELECT COUNT(*) FROM alerts WHERE kind = 'petty_cash'`).pluck().get()).toBe(0);
  });
});

describe('[05 v1.0.41 DB-9, #65u] Cash to safe on the shift view and X; not an expense', () => {
  it('[#65u] the shift view lists drops under cash_to_safe, never in petty; the X has cash_to_safe and no drop petty row', async () => {
    await start(1_000_000);
    const d1 = await approvedDrop(300_000, { bag_no: 'B1' });
    hub.clock.advance(1_000);
    const d2 = await approvedDrop(200_000);
    const out = await record(cashier, { kind: 'out', amount_minor: 5_000, category_id: 'supplies' });
    expect(out.status, JSON.stringify(out.error)).toBe(200);

    const v = await shiftView(cashier);
    expect(v.petty.map((p) => p.kind)).toEqual(['out']);
    expect(v.cash_to_safe).toMatchObject({ count: 2, amount_minor: 500_000 });
    expect(v.cash_to_safe.entries.map((e) => [e.entry_id, e.amount_minor, e.bag_no])).toEqual([[d1, 300_000, 'B1'], [d2, 200_000, null]]);
    expect(v.expected_minor).toBeNull(); // B23: still blind before the count

    const owner = signIn(hub, 'S_OWNER');
    const x = await get<{ report: ReportDocInput }>(owner, '/queries/x-report');
    expect(x.status, JSON.stringify(x.error)).toBe(200);
    expect(x.data.report.cash_to_safe).toEqual({ count: 2, amount_minor: 500_000 });
    expect(x.data.report.petty_cash.map((p) => p.kind)).toEqual(['out']);
  });
});

// ------------------------------------------------------------------------------------------------ DB-10

const NOTES = { n5000: 1, n1000: 2, n500: 1, n100: 3, n50: 0, n20: 1, n10: 2, coins_minor: 700 };
/** Σ: 5 000 + 2 000 + 500 + 300 + 20 + 20 = 7 840 rupees = 784 000 paisa, + 700 coins */
const NOTES_MINOR = 784_700;

describe('[05 v1.0.41 DB-10, #65v] blind count by notes', () => {
  it('[#65v] CountShift { notes } without counted_minor: counted = Σ notes; ShiftCounted carries notes; expected / variance returned after the write', async () => {
    await start(780_000);
    // ⚠️ 05 v1.0.59 QA7-3 (R7-3): a count with a difference carries its reason_code
    const r = await post(hub, cashier, 'count-shift', 'CountShift', { shift_id: drawerShift, notes: NOTES, reason_code: 'change' });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result).toMatchObject({ shift_id: drawerShift, expected_minor: 780_000, variance_minor: NOTES_MINOR - 780_000 });
    expect(eventsOf('ShiftCounted')).toEqual([expect.objectContaining({ counted_minor: NOTES_MINOR, notes: NOTES, expected_minor: 780_000 })]);
  });

  it('[#65v] counted_minor equal to Σ notes → accepted; a differing counted_minor → VALIDATION_FAILED { field: counted_minor }, nothing written, no amount in the refusal', async () => {
    await start(780_000);
    const bad = await post(hub, cashier, 'count-shift', 'CountShift', { shift_id: drawerShift, notes: NOTES, counted_minor: NOTES_MINOR + 1 });
    expect(bad.status).toBe(400);
    expect(bad.error).toEqual({ code: 'VALIDATION_FAILED', details: { field: 'counted_minor' } });
    expect(eventsOf('ShiftCounted')).toEqual([]);
    // ⚠️ 05 v1.0.59 QA7-3 (R7-3): a count with a difference carries its reason_code
    const ok = await post(hub, cashier, 'count-shift', 'CountShift', { shift_id: drawerShift, notes: NOTES, counted_minor: NOTES_MINOR, reason_code: 'change' });
    expect(ok.status, JSON.stringify(ok.error)).toBe(200);
  });

  it('[#65v] shape: neither counted_minor nor notes → 400; a negative or fractional count → 400; an unknown note → 400; a plain counted_minor still works (no notes key on the event)', async () => {
    await start(10_000);
    for (const payload of [
      { shift_id: drawerShift },
      { shift_id: drawerShift, notes: { ...NOTES, n10: -1 } },
      { shift_id: drawerShift, notes: { ...NOTES, n100: 1.5 } },
      { shift_id: drawerShift, notes: { ...NOTES, n2: 1 } },
    ]) {
      const r = await post(hub, cashier, 'count-shift', 'CountShift', payload);
      expect(r.status, JSON.stringify(payload)).toBe(400);
    }
    const plain = await post(hub, cashier, 'count-shift', 'CountShift', { shift_id: drawerShift, counted_minor: 10_000 });
    expect(plain.status, JSON.stringify(plain.error)).toBe(200);
    expect('notes' in eventsOf('ShiftCounted')[0]!).toBe(false);
  });

  it('[#65v] HandoverCount { notes, to_staff_id }: the handover and the count carry notes; the receiver’s float = Σ notes; a differing counted_minor → VALIDATION_FAILED', async () => {
    await start(780_000);
    const bad = await post(hub, cashier, 'handover-count', 'HandoverCount', { shift_id: drawerShift, notes: NOTES, counted_minor: 1, to_staff_id: STAFF.manager });
    expect(bad.error).toEqual({ code: 'VALIDATION_FAILED', details: { field: 'counted_minor' } });
    // ⚠️ 05 v1.0.59 QA7-3 (R7-3): a count with a difference carries its reason_code
    const r = await post(hub, cashier, 'handover-count', 'HandoverCount', { shift_id: drawerShift, notes: NOTES, to_staff_id: STAFF.manager, reason_code: 'change' });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result).toMatchObject({ counted_minor: NOTES_MINOR, expected_minor: 780_000, variance_minor: NOTES_MINOR - 780_000 });
    expect(eventsOf('HandoverCounted')).toEqual([expect.objectContaining({ counted_minor: NOTES_MINOR, notes: NOTES })]);
    expect(eventsOf('ShiftCounted')).toEqual([expect.objectContaining({ counted_minor: NOTES_MINOR, notes: NOTES })]);
    expect(eventsOf('ShiftOpened').at(-1)).toMatchObject({ staff_id: STAFF.manager, float_minor: NOTES_MINOR });
  });
});

// ------------------------------------------------------------------------------------------------ DB-18

interface AdvancesToday {
  staff_id: string;
  used_minor: number;
  cap_minor: number;
  left_minor: number;
  open_requests: number;
  open_advances: Array<{ entry_id: string; amount_minor: number; recorded_at: number; recipient_name: string | null }>;
}

describe('[05 v1.0.41 DB-18, #65al] GET /queries/advances-today', () => {
  const advanceTo = (who: Who, staff: string, amount_minor: number) => record(who, { kind: 'advance', amount_minor, category_id: 'staff_advance', advance_staff_id: staff });

  it('[#65al] used = recorded advances of the day + open requests (the DG-4 Σ); left = cap − used; open_advances = the person’s unsettled advances; 2 statements', async () => {
    await start(1_000_000);
    const a1 = await advanceTo(cashier, STAFF.orderTaker, 100_000);
    expect((await answer(hub, manager, pendingOf(a1), 'approve')).status).toBe(200);
    hub.clock.advance(1_000);
    const a2 = await advanceTo(cashier, STAFF.orderTaker, 50_000); // open request
    expect(a2.status).toBe(200);
    // someone else's advance does not count (⚠️ 05 v1.0.47 R-Q5 / QA-7: an advance to the Manager is approved by the
    // Owner — the recipient never answers it)
    expect((await answer(hub, signIn(hub, 'S_OWNER'), pendingOf(await advanceTo(cashier, STAFF.manager, 70_000)), 'approve')).status).toBe(200);

    expect(await handlerStatements(cashier, `/queries/advances-today?staff_id=${STAFF.orderTaker}`)).toBe(2);
    const r = await get<AdvancesToday>(cashier, `/queries/advances-today?staff_id=${STAFF.orderTaker}`);
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.data).toEqual({
      staff_id: STAFF.orderTaker,
      used_minor: 150_000,
      cap_minor: 500_000, // DG-4 default Rs 5,000
      left_minor: 350_000,
      open_requests: 1,
      open_advances: [{ entry_id: a1.result!['entry_id'], amount_minor: 100_000, recorded_at: expect.any(Number), recipient_name: 'Order taker' }],
    });

    // the same Σ as the DG-4 check: the cap refusal reports the same used_minor
    const over = await advanceTo(cashier, STAFF.orderTaker, 350_001);
    expect(over.error).toEqual({ code: 'PETTY_ADVANCE_CAP', details: { cap_minor: 500_000, used_minor: 150_000, left_minor: 350_000 } });
  });

  it('[#65al] the branch cap; left never below 0; a settled advance leaves open_advances but still counts in used', async () => {
    await start(1_000_000);
    const a1 = await advanceTo(cashier, STAFF.orderTaker, 100_000);
    expect((await answer(hub, manager, pendingOf(a1), 'approve')).status).toBe(200);
    const s = await post(hub, cashier, 'settle-petty-advance', 'SettlePettyAdvance', { entry_id: a1.result!['entry_id'], spent_minor: 100_000, returned_minor: 0 });
    expect((await answer(hub, manager, pendingOf(s), 'approve')).status).toBe(200);
    setBilling({ advance_daily_cap_minor: 60_000 });
    const r = await get<AdvancesToday>(cashier, `/queries/advances-today?staff_id=${STAFF.orderTaker}`);
    expect(r.data).toMatchObject({ used_minor: 100_000, cap_minor: 60_000, left_minor: 0, open_requests: 0, open_advances: [] });
  });

  it('[#65al] permission: record-petty-cash or take-payment (an Order taker denied both → 403; with take-payment for own tables → 200); unknown staff → 422; no staff_id → 400', async () => {
    const directory = await billingDirectory();
    hub = await startVoids({ directory: { ...directory, staff: directory.staff.map((s) => (s.staff_id === STAFF.orderTaker ? { ...s, denied_permissions: ['take-payment', 'record-petty-cash'] } : s)) } });
    cashier = signIn(hub, STAFF.cashier);
    expect((await get<AdvancesToday>(signIn(hub, STAFF.manager), `/queries/advances-today?staff_id=${STAFF.cashier}`)).status).toBe(200);
    const waiter = signIn(hub, STAFF.orderTaker);
    const denied = await get<AdvancesToday>(waiter, `/queries/advances-today?staff_id=${STAFF.cashier}`);
    expect(denied.status).toBe(403);
    expect(denied.error).toMatchObject({ code: 'PERMISSION_DENIED' });
    expect((await get<AdvancesToday>(cashier, `/queries/advances-today?staff_id=NOPE`)).error).toMatchObject({ code: 'CONFIG_REFERENCE_INVALID', details: { field: 'staff_id', reason: 'not_found' } });
    expect((await get<AdvancesToday>(cashier, `/queries/advances-today`)).status).toBe(400);
  });
});

// ------------------------------------------------------------------------------------------------ DB-20

describe('[05 v1.0.41 DB-20, DB-9, #65an] the shift view: drawer_held_by, limits, drop_prompt', () => {
  it('[#65an] limits from the branch settings (defaults: petty Rs 5,000, advance cap Rs 5,000, drawer Rs 100,000), then the owner’s values; no extra statement', async () => {
    await start();
    expect(await handlerStatements(cashier, '/queries/shift')).toBe(5); // §6.16's 4, + 1 DB-4 unverified (lane A1), + 0 (DB-20 reads ride in the shift statement)
    const v = await shiftView(cashier);
    expect(v.limits).toEqual({ petty_cash_limit_minor: 500_000, advance_daily_cap_minor: 500_000, drawer_drop_limit_minor: 10_000_000, petty_used_minor: 0 }); // ⚠️ 05 v1.0.52 QA4-21: + the shift's used
    expect(v.drawer_held_by).toBeNull();
    setBilling({ petty_cash_limit_minor: 100_000, advance_daily_cap_minor: 200_000, drawer_drop_limit_minor: 3_000_000 });
    expect((await shiftView(cashier)).limits).toEqual({ petty_cash_limit_minor: 100_000, advance_daily_cap_minor: 200_000, drawer_drop_limit_minor: 3_000_000, petty_used_minor: 0 });
  });

  it('[#65an, DB-9] drop_prompt: a drawer shift whose expected cash is above the limit (no amount shown); a drop brings it back under; a non-drawer shift never prompts', async () => {
    await start(2_000_000);
    setBilling({ drawer_drop_limit_minor: 2_000_000 });
    expect((await shiftView(cashier)).drop_prompt).toBe(false); // expected 2 000 000 = the limit: not above
    setBilling({ drawer_drop_limit_minor: 1_999_999 });
    const v = await shiftView(cashier);
    expect(v.drop_prompt).toBe(true);
    expect(v.expected_minor).toBeNull(); // B23: the prompt carries no amount
    await approvedDrop(1_000_000);
    expect((await shiftView(cashier)).drop_prompt).toBe(false);

    const own = await post(hub, manager, 'open-shift', 'OpenShift', { float_minor: 9_000_000, as_drawer: false });
    expect(own.status).toBe(200);
    expect((await shiftView(manager)).drop_prompt).toBe(false);
  });

  it('[#65an, DG-6] drawer_held_by: on the cashier’s kiosk the manager’s own shift view names the cashier; the cashier’s own view and a tablet show null', async () => {
    await start();
    expect((await shiftView(cashier)).drawer_held_by).toBeNull();
    const tablet = await post(hub, manager, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: false });
    expect(tablet.status).toBe(200);
    expect((await shiftView(manager)).drawer_held_by).toBeNull();
    const onKiosk = switchUser(cashier, STAFF.manager);
    expect((await shiftView(onKiosk)).drawer_held_by).toEqual({ staff_name: 'Cashier' });
    // the manager viewing the cashier's shift from the kiosk: still another person's drawer for him
    expect((await shiftView(onKiosk, drawerShift)).drawer_held_by).toEqual({ staff_name: 'Cashier' });
  });
});
