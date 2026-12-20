// ⚠️ 12 v1.4 §3.8 S-8, §6.1 #9 RepayRiderShort, #10 WriteOffRiderShort (05 v1.0.100 BL-4); §10 test 28 (repay /
// write-off / ledger part), 42 (own repay / write-off → 403 own_request). The receivable is booked by appending
// RiderShortBooked (its writer, #8, is task 10's settle). Real commands over HTTP.
import type { DirectoryInput } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { openDay } from '../orders/fixtures';

let h: CustomersHub;

async function directory(): Promise<DirectoryInput> {
  const base = await customersDirectory();
  const pin = base.staff[0]!.pin_hash;
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  const role = (role_id: string, permissions: Array<ReturnType<typeof grant> | Record<string, unknown>>) => ({ role_id, name: role_id, session_idle_ttl_ms: 3_600_000, permissions });
  const ask = (permission: string) => ({ permission, grant_type: 'requires_approval' as const, approver_role_id: 'R_S_MGR', approver_role_ids: ['R_S_MGR'], scope: 'branch' as const });
  return {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [
      ...base.roles,
      role('R_S_CASH', [grant('settle-rider-cash'), grant('take-payment'), grant('manage-own-shift'), ask('close-shift-for-others')]),
      role('R_S_MGR', [grant('settle-rider-cash'), grant('take-payment'), grant('close-shift-for-others')]),
      role('R_S_RIDER', [grant('deliver-orders'), grant('manage-own-shift'), grant('settle-rider-cash'), grant('close-shift-for-others')]),
    ],
    staff: [...base.staff, person('S_S_CASH', 'R_S_CASH'), person('S_S_MGR', 'R_S_MGR'), person('S_S_RIDER', 'R_S_RIDER')],
  } as DirectoryInput;
}

beforeEach(async () => {
  h = await startCustomers();
  await seedDirectory(h.hub, await directory());
  openDay(h.hub);
});
afterEach(async () => {
  swapBranchConfig(null);
  await h.hub.close();
});

const db = () => h.hub.deps.db;
const kiosk = (name: string) => pairDevice(h.hub, { type: 'cashier_kiosk', name, profile: { access: 'everyone', screens: ['cashier', 'manager'] } });
const who = (staff: string, name: string): Who => signInOn(h.hub, staff, kiosk(name)) as unknown as Who;
const DATE = () => h.hub.deps.state.get().business_day!.business_date;

function booked(amount_minor: number, rider = 'S_S_RIDER'): string {
  const receivable_id = ulid();
  h.hub.clock.advance(1_000);
  const now = h.hub.clock.branchNow();
  h.hub.deps.writer.run((tx) =>
    tx.append([
      {
        stream_type: 'delivery',
        stream_id: receivable_id,
        event_type: 'RiderShortBooked',
        schema_version: 1,
        payload: { receivable_id, settlement_id: ulid(), rider_staff_id: rider, shift_id: 'SH_X', amount_minor, alert_id: ulid(), business_date: DATE() },
        occurred_at: now,
        actor_id: 'S_S_MGR',
        device_id: 'D_FIXTURE',
      },
    ]),
  );
  return receivable_id;
}
const repay = (w: Who, receivable_id: string, amount_minor: number, mode_id = 'cash') => h.call(w, 'RepayRiderShort', { repayment_id: ulid(), receivable_id, amount_minor, mode_id });
const writeOff = (w: Who, receivable_id: string, amount_minor: number, reason_code = 'unrecoverable', note?: string) =>
  h.call(w, 'WriteOffRiderShort', { write_off_id: ulid(), receivable_id, amount_minor, reason_code, ...(note === undefined ? {} : { note }) });
const expected = (shift_id: string) => db().prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(shift_id);
const open = (receivable_id: string) => db().prepare('SELECT amount_minor - repaid_minor - written_off_minor FROM rider_receivables WHERE receivable_id = ?').pluck().get(receivable_id);

describe('[12 v1.4 S-8, #9, test 28] RepayRiderShort', () => {
  it('cash in on the caller’s own drawer shift (+ amount there), mode_id on the event, ledger move; over open → EXCEEDED; paid off → CLOSED', async () => {
    const cash = who('S_S_CASH', 'Counter 1');
    const shift = ok(await h.call(cash, 'OpenShift', { float_minor: 0, as_drawer: true })).result!['shift_id'] as string;
    const rc = booked(6_000);
    const r = ok(await repay(cash, rc, 2_000));
    expect(r.events[0]).toMatchObject({ event_type: 'RiderShortRepaid', payload: { receivable_id: rc, rider_staff_id: 'S_S_RIDER', amount_minor: 2_000, mode_id: 'cash', shift_id: shift, business_date: DATE() } });
    expect(r.result).toEqual({ receivable_id: rc, open_minor: 4_000, changed: true }); // ⚠️ 12 v1.5 §6.1 common (review F-2): + changed
    expect(expected(shift)).toBe(2_000);
    expect(db().prepare("SELECT kind, amount_minor, mode_id, shift_id FROM rider_receivable_moves WHERE receivable_id = ?").all(rc)).toEqual([{ kind: 'repaid', amount_minor: 2_000, mode_id: 'cash', shift_id: shift }]);
    expect((await repay(cash, rc, 4_001)).error).toMatchObject({ code: 'RIDER_RECEIVABLE_EXCEEDED', details: { open_minor: 4_000 } });
    ok(await repay(cash, rc, 4_000));
    expect(open(rc)).toBe(0);
    expect((await repay(cash, rc, 1)).error).toMatchObject({ code: 'RIDER_RECEIVABLE_CLOSED' });
    expect(db().prepare("SELECT COUNT(*) FROM audit_entries WHERE action = 'rider_short_repaid'").pluck().get()).toBe(2);
  });

  it('no open shift → SHIFT_NOT_OPEN; a non-cash or unknown mode → PAYMENT_MODE_INVALID; unknown receivable → 400', async () => {
    const cash = who('S_S_CASH', 'Counter 1');
    const rc = booked(6_000);
    expect((await repay(cash, rc, 1_000)).error).toMatchObject({ code: 'SHIFT_NOT_OPEN' });
    ok(await h.call(cash, 'OpenShift', { float_minor: 0, as_drawer: true }));
    expect((await repay(cash, rc, 1_000, 'NOPE')).error).toMatchObject({ code: 'PAYMENT_MODE_INVALID' });
    expect((await repay(cash, 'NOPE', 1_000)).status).toBe(400);
  });
});

describe('[12 v1.4 S-8, #10, test 28] WriteOffRiderShort', () => {
  it('close-shift-for-others allowed: no cash, ledger move, the note only in delivery_texts; other needs a note; requires_approval → 403', async () => {
    const mgr = who('S_S_MGR', 'Office');
    const cash = who('S_S_CASH', 'Counter 1');
    const rc = booked(6_000);
    expect((await writeOff(cash, rc, 1_000)).status).toBe(403);
    expect((await writeOff(mgr, rc, 1_000, 'other')).status).toBe(400);
    const r = ok(await writeOff(mgr, rc, 4_000, 'other', 'Left for Karachi'));
    expect(r.events[0]).toMatchObject({ event_type: 'RiderShortWrittenOff', payload: { receivable_id: rc, amount_minor: 4_000, reason_code: 'other', has_note: true } });
    expect(JSON.stringify(r.events)).not.toContain('Karachi');
    const write_off_id = (r.events[0]!.payload as { write_off_id: string }).write_off_id;
    expect(db().prepare("SELECT text FROM delivery_texts WHERE subject_id = ? AND field = 'write_off_note'").pluck().get(write_off_id)).toBe('Left for Karachi');
    expect(db().prepare("SELECT kind, amount_minor, shift_id FROM rider_receivable_moves WHERE receivable_id = ?").all(rc)).toEqual([{ kind: 'written_off', amount_minor: 4_000, shift_id: null }]);
    expect(open(rc)).toBe(2_000);
    expect((await writeOff(mgr, rc, 2_001)).error).toMatchObject({ code: 'RIDER_RECEIVABLE_EXCEEDED', details: { open_minor: 2_000 } });
    expect(db().prepare("SELECT COUNT(*) FROM audit_entries WHERE action = 'rider_short_written_off'").pluck().get()).toBe(1);
  });
});

describe('[12 v1.5 §6.1 common, test 37, review F-2] repayment_id / write_off_id reused under a new command_id', () => {
  it('same receivable and kind → changed false, nothing written; another receivable or kind → DELIVERY_ID_ALREADY_EXISTS; no 500', async () => {
    const cash = who('S_S_CASH', 'Counter 1');
    const mgr = who('S_S_MGR', 'Office');
    ok(await h.call(cash, 'OpenShift', { float_minor: 0, as_drawer: true }));
    const rc = booked(6_000);
    const other = booked(3_000);
    const repayment_id = ulid();
    expect(ok(await h.call(cash, 'RepayRiderShort', { repayment_id, receivable_id: rc, amount_minor: 1_000, mode_id: 'cash' })).result).toEqual({ receivable_id: rc, open_minor: 5_000, changed: true });
    const same = ok(await h.call(cash, 'RepayRiderShort', { repayment_id, receivable_id: rc, amount_minor: 1_000, mode_id: 'cash' }));
    expect(same.result).toEqual({ receivable_id: rc, open_minor: 5_000, changed: false });
    expect(same.events).toEqual([]);
    expect((await h.call(cash, 'RepayRiderShort', { repayment_id, receivable_id: other, amount_minor: 1_000, mode_id: 'cash' })).error).toMatchObject({ code: 'DELIVERY_ID_ALREADY_EXISTS', details: { field: 'repayment_id', id: repayment_id } });
    expect((await h.call(mgr, 'WriteOffRiderShort', { write_off_id: repayment_id, receivable_id: rc, amount_minor: 1_000, reason_code: 'unrecoverable' })).error).toMatchObject({ code: 'DELIVERY_ID_ALREADY_EXISTS', details: { field: 'write_off_id', id: repayment_id } });
    const write_off_id = ulid();
    ok(await h.call(mgr, 'WriteOffRiderShort', { write_off_id, receivable_id: rc, amount_minor: 1_000, reason_code: 'other', note: 'Gone' }));
    expect(ok(await h.call(mgr, 'WriteOffRiderShort', { write_off_id, receivable_id: rc, amount_minor: 1_000, reason_code: 'other', note: 'Gone' })).result).toEqual({ receivable_id: rc, open_minor: 4_000, changed: false });
    expect((await h.call(mgr, 'WriteOffRiderShort', { write_off_id, receivable_id: other, amount_minor: 1_000, reason_code: 'unrecoverable' })).error).toMatchObject({ code: 'DELIVERY_ID_ALREADY_EXISTS', details: { field: 'write_off_id', id: write_off_id } });
    expect(open(rc)).toBe(4_000);
    expect(open(other)).toBe(3_000);
    expect(db().prepare('SELECT COUNT(*) FROM rider_receivable_moves').pluck().get()).toBe(2);
  });
});

describe('[12 v1.4 S-1, S-8, test 42] own repay / write-off → 403 own_request', () => {
  it('the rider cannot repay or write off his own short', async () => {
    const rider = who('S_S_RIDER', 'Counter 2');
    ok(await h.call(rider, 'OpenShift', { float_minor: 0, as_drawer: true }));
    const rc = booked(6_000);
    expect((await repay(rider, rc, 1_000)).error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'own_request' } });
    expect((await writeOff(rider, rc, 1_000)).error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'own_request' } });
  });
});
