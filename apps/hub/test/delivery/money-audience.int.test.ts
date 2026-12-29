// ⚠️ 12 v1.4 §3.11 (H4-m9, D5-m2, D6-n1), 05 v1.0.100 BL-4; §10 test 36 (rider money part): TripDispatched,
// RiderSettled, RiderShortBooked, RiderShortRepaid reach only 05's shift audience (the shift's owner and
// `close-shift-for-others` holders, by `payload.shift_id`); RiderShortWrittenOff reaches `close-shift-for-others` holders
// only; a cashier kiosk with another person signed in, and a rider, get none.
import type { DirectoryInput, PosEvent } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SocketCtx } from '../../src/ws/catch-up';
import { audienceAllows } from '../../src/ws/audience';
import { customersDirectory, grant, ok, startCustomers, type CustomersHub, type Who } from '../customers/fixtures';
import { signInOn } from '../billing/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { openDay } from '../orders/fixtures';

let h: CustomersHub;

async function directory(): Promise<DirectoryInput> {
  const base = await customersDirectory();
  const pin = base.staff[0]!.pin_hash;
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  const role = (role_id: string, permissions: ReturnType<typeof grant>[]) => ({ role_id, name: role_id, session_idle_ttl_ms: 3_600_000, permissions });
  return {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [
      ...base.roles,
      role('R_M_CASH', [grant('manage-own-shift'), grant('take-payment'), grant('settle-rider-cash')]),
      role('R_M_MGR', [grant('close-shift-for-others')]),
      role('R_M_RIDER', [grant('deliver-orders')]),
    ],
    staff: [...base.staff, person('S_M_CASH', 'R_M_CASH'), person('S_M_CASH2', 'R_M_CASH'), person('S_M_MGR', 'R_M_MGR'), person('S_M_RIDER', 'R_M_RIDER')],
  } as DirectoryInput;
}

beforeEach(async () => {
  h = await startCustomers();
  await seedDirectory(h.hub, await directory());
  openDay(h.hub);
});
afterEach(async () => {
  await h.hub.close();
});

const socket = (o: Partial<SocketCtx>): SocketCtx => ({ deviceId: 'D', deviceType: 'waiter_tablet', sessionId: 'S', kind: 'staff', staffId: null, stationId: null, asOfSeq: 0, ...o }) as SocketCtx;
const ev = (event_type: string, payload: Record<string, unknown>): PosEvent => ({ event_type, stream_type: 'delivery', stream_id: 'X', payload }) as unknown as PosEvent;

describe('[12 v1.4 §3.11, test 36] rider money audiences', () => {
  it('shift owner + close-shift-for-others only; write-off to the managers only', async () => {
    const cash: Who = signInOn(h.hub, 'S_M_CASH', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'everyone', screens: ['cashier'] } })) as unknown as Who;
    const shift_id = ok(await h.call(cash, 'OpenShift', { float_minor: 0, as_drawer: true })).result!['shift_id'] as string;
    const date = '2026-12-20';
    const money = [
      ev('TripDispatched', { trip_id: 'T1', rider_staff_id: 'S_M_RIDER', order_ids: ['O1'], float_minor: 1_000, shift_id }),
      ev('RiderSettled', { settlement_id: 'ST1', rider_staff_id: 'S_M_RIDER', shift_id, drawer_delta_minor: 0 }),
      ev('RiderShortBooked', { receivable_id: 'RC1', settlement_id: 'ST1', rider_staff_id: 'S_M_RIDER', shift_id, amount_minor: 100, alert_id: 'A', business_date: date }),
      ev('RiderShortRepaid', { receivable_id: 'RC1', repayment_id: 'RP', rider_staff_id: 'S_M_RIDER', amount_minor: 100, mode_id: 'cash', shift_id, business_date: date }),
    ];
    for (const e of money) {
      expect(audienceAllows(e, socket({ staffId: 'S_M_CASH' })), e.event_type).toBe(true);
      expect(audienceAllows(e, socket({ staffId: 'S_M_MGR' })), e.event_type).toBe(true);
      expect(audienceAllows(e, socket({ staffId: 'S_M_CASH2', deviceType: 'cashier_kiosk' })), e.event_type).toBe(false);
      expect(audienceAllows(e, socket({ staffId: 'S_M_RIDER' })), e.event_type).toBe(false);
    }
    // a trip with no float names no shift: managers only
    expect(audienceAllows(ev('TripDispatched', { trip_id: 'T2', rider_staff_id: 'S_M_RIDER', order_ids: ['O2'], float_minor: 0 }), socket({ staffId: 'S_M_CASH' }))).toBe(false);
    const off = ev('RiderShortWrittenOff', { receivable_id: 'RC1', write_off_id: 'W', rider_staff_id: 'S_M_RIDER', amount_minor: 100, reason_code: 'unrecoverable', has_note: false, business_date: date });
    expect(audienceAllows(off, socket({ staffId: 'S_M_MGR' }))).toBe(true);
    expect(audienceAllows(off, socket({ staffId: 'S_M_CASH' }))).toBe(false);
    expect(audienceAllows(off, socket({ staffId: 'S_M_RIDER' }))).toBe(false);
  });

  it('[12r v0.9 §6.3] DeliveryBagChecked reaches settle-rider-cash and close-shift-for-others holders only', () => {
    const e = ev('DeliveryBagChecked', { order_id: 'O1', trip_id: 'T1', here: true, has_note: false });
    expect(['S_M_CASH', 'S_M_MGR', 'S_M_RIDER'].map((staffId) => audienceAllows(e, socket({ staffId })))).toEqual([true, true, false]);
  });
});
