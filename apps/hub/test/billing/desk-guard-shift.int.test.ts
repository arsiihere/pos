// ⚠️ 05 v1.0.40 DG-6, DG-7 (owner 2026-11-29 DESK-QA, D-3 "no shift, no money"; Chrome QA B2 BLOCKER, B16). Tests #64f,
// #64g. Real commands over HTTP through the hub's writer and the real `billing` / `shifts` folds.
// B2 repro: Usman's drawer shift is open on the kiosk; Arif (no shift) switches in and takes Rs 40 cash on #6 → it was
// accepted and booked into Usman's shift. Now: refused everywhere (kiosk, tablet), never booked into another shift.
import { afterEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { drawerDevice, post, signIn, signInOn, STAFF, startBilling, takeawayOrder, type Reply, type Who } from './fixtures';

let hub: TestHub;

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

const OWNER = 'S_OWNER';
const db = () => hub.deps.db;
const paymentsOf = (shift_id: string) => db().prepare('SELECT COUNT(*) FROM bill_payments WHERE shift_id = ? AND removed_at IS NULL').pluck().get(shift_id) as number;
const expectedOf = (shift_id: string) => db().prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(shift_id) as number;

async function openShift(who: Who, as_drawer: boolean, float_minor = 0): Promise<string> {
  const r = await post(hub, who, 'open-shift', 'OpenShift', { float_minor, as_drawer });
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r.result!['shift_id'] as string;
}

/** Switch user on a device (00 M20 takeover): `prev`'s session ends, `staffId` signs in on the same device. */
function switchUser(prev: Who, staffId: string): Who {
  db().prepare(`UPDATE staff_sessions SET ended_at = ?, end_reason = 'logout' WHERE session_id = ?`).run(hub.clock.branchNow(), prev.sessionId);
  return signInOn(hub, staffId, { deviceId: prev.deviceId, token: prev.token });
}

const cash = (who: Who, order_id: string, amount_minor = 1_000): Promise<Reply> =>
  post(hub, who, 'add-payment', 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor });

describe('[05 v1.0.40 DG-6, #64f] the money shift is the caller’s own open shift (D-3, B2)', () => {
  it('[05 #64f] B2 repro: the cashier’s drawer shift on the kiosk; the manager (no shift) switches in → cash refused no_shift, nothing booked; with his own non-drawer shift → cash refused drawer_of_other (the cashier’s drawer); the cashier back → accepted into her shift', async () => {
    hub = await startBilling();
    const kiosk = drawerDevice(hub, 'Counter kiosk');
    const cashier = signInOn(hub, STAFF.cashier, kiosk);
    const drawer = await openShift(cashier, true, 50_000);
    const t = takeawayOrder(hub, { prefix: 'B2' });

    const manager = switchUser(cashier, STAFF.manager);
    const noShift = await cash(manager, t.order_id);
    expect(noShift.status).toBe(409);
    expect(noShift.error).toEqual({ code: 'SHIFT_NOT_OPEN', details: { reason: 'no_shift' } });
    expect(paymentsOf(drawer)).toBe(0);
    expect(expectedOf(drawer)).toBe(50_000);

    const own = await openShift(manager, false);
    const other = await cash(manager, t.order_id);
    expect(other.status).toBe(409);
    expect(other.error).toEqual({ code: 'SHIFT_NOT_OPEN', details: { reason: 'drawer_of_other', staff_name: 'Cashier' } });
    expect(paymentsOf(drawer) + paymentsOf(own)).toBe(0);

    const back = switchUser(manager, STAFF.cashier);
    const okCash = await cash(back, t.order_id);
    expect(okCash.status, JSON.stringify(okCash.error)).toBe(200);
    expect(okCash.events.find((e) => e.event_type === 'PaymentAdded')!.payload).toMatchObject({ shift_id: drawer, taken_by_staff_id: STAFF.cashier });
    expect(expectedOf(drawer)).toBe(51_000);
  });

  it('[05 #64f] on a tablet (no drawer): no own shift → no_shift even while another person holds a drawer elsewhere; with an own shift → into that shift', async () => {
    hub = await startBilling();
    const cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter kiosk'));
    await openShift(cashier, true);
    const tablet = signIn(hub, STAFF.manager);
    const t = takeawayOrder(hub, { prefix: 'TB' });
    expect((await cash(tablet, t.order_id)).error).toEqual({ code: 'SHIFT_NOT_OPEN', details: { reason: 'no_shift' } });
    const own = await openShift(tablet, false);
    const r = await cash(tablet, t.order_id);
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.events.find((e) => e.event_type === 'PaymentAdded')!.payload).toMatchObject({ shift_id: own, taken_by_staff_id: STAFF.manager });
  });

  it('[05 #64f] petty cash and the settle: no own shift → no_shift; at another person’s drawer → drawer_of_other; never booked into the drawer shift', async () => {
    hub = await startBilling();
    const kiosk = drawerDevice(hub, 'Counter kiosk');
    const cashier = signInOn(hub, STAFF.cashier, kiosk);
    const drawer = await openShift(cashier, true, 100_000);
    const manager = switchUser(cashier, STAFF.manager);
    const out = { kind: 'out', amount_minor: 1_000, category_id: 'supplies' };
    expect((await post(hub, manager, 'record-petty-cash', 'RecordPettyCash', out)).error).toEqual({ code: 'SHIFT_NOT_OPEN', details: { reason: 'no_shift' } });
    await openShift(manager, false);
    expect((await post(hub, manager, 'record-petty-cash', 'RecordPettyCash', out)).error).toEqual({
      code: 'SHIFT_NOT_OPEN',
      details: { reason: 'drawer_of_other', staff_name: 'Cashier' },
    });
    expect((await post(hub, manager, 'settle-petty-advance', 'SettlePettyAdvance', { entry_id: 'NOPE', spent_minor: 0, returned_minor: 0 })).status).toBe(404);
    expect(expectedOf(drawer)).toBe(100_000);
    expect(db().prepare('SELECT COUNT(*) FROM petty_cash').pluck().get()).toBe(0);
  });
});

describe('[05 v1.0.40 DG-7, #64g] after a handover the receiver’s payments go to the receiver', () => {
  it('[05 #64g] the cashier hands her drawer to the Owner (counted Rs 510): the Owner’s cash lands in the Owner’s new drawer shift; the cashier (no shift now) is refused', async () => {
    hub = await startBilling();
    const kiosk = drawerDevice(hub, 'Counter kiosk');
    const cashier = signInOn(hub, STAFF.cashier, kiosk);
    const drawer = await openShift(cashier, true, 50_000);
    const t = takeawayOrder(hub, { prefix: 'HO' });
    expect((await cash(cashier, t.order_id)).status).toBe(200);

    const h = await post(hub, cashier, 'handover-count', 'HandoverCount', { shift_id: drawer, counted_minor: 51_000, to_staff_id: OWNER });
    expect(h.status, JSON.stringify(h.error)).toBe(200);
    const to_shift_id = h.result!['to_shift_id'] as string;
    expect(h.result).toMatchObject({ expected_minor: 51_000, variance_minor: 0, sign_off: null });
    expect(db().prepare('SELECT staff_id, drawer_device_id, state, float_minor FROM shifts WHERE shift_id = ?').get(to_shift_id)).toEqual({
      staff_id: OWNER,
      drawer_device_id: kiosk.deviceId,
      state: 'open',
      float_minor: 51_000,
    });

    expect((await cash(cashier, t.order_id, 1_000)).error).toEqual({ code: 'SHIFT_NOT_OPEN', details: { reason: 'no_shift' } });
    const owner = switchUser(cashier, OWNER);
    const r = await cash(owner, t.order_id, 1_000);
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.events.find((e) => e.event_type === 'PaymentAdded')!.payload).toMatchObject({ shift_id: to_shift_id, taken_by_staff_id: OWNER });
    expect(expectedOf(to_shift_id)).toBe(52_000);
    expect(db().prepare('SELECT state, counted_minor FROM shifts WHERE shift_id = ?').get(drawer)).toEqual({ state: 'closed', counted_minor: 51_000 });
  });
});
