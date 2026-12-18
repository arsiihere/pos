import { afterEach, describe, expect, it } from 'vitest';
import { activity } from '../../src/auth/session-store';
import { aDirectory } from '../helpers/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';

// 08c G-3 (a) (00 / 01b as-built for 08 v1.4.1 C11, O-2): `staff-roster` also lists the no-PIN people, ids and
// names only, for the "Who ate?" picker. Memory read: the statement count stays what it was before the change.
const cleanups: Array<() => Promise<void>> = [];

// Measured with `statementCounter` on the pre-change handler (lock read + active-session read).
const ROSTER_STATEMENTS = 2;

describe('staff-roster no_pin_staff (08c G-3 (a))', () => {
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
    activity.drain();
    activity.drainDevices();
  });

  it('[08c G-3] a no-PIN person is in no_pin_staff with exactly {staff_id, name}, and not in staff', async () => {
    const hub = await open();
    const tablet = pairDevice(hub, { type: 'tablet' });
    const data = (await roster(hub, tablet.token)).data;
    expect(data.no_pin_staff).toEqual([
      { staff_id: 'S_ZARA', name: 'Ali Cook' },
      { staff_id: 'S_USMAN', name: 'Usman Cook' },
    ]);
    for (const row of data.no_pin_staff) expect(Object.keys(row).sort()).toEqual(['name', 'staff_id']);
    const ids = (data.staff as Array<{ staff_id: string }>).map((row) => row.staff_id);
    expect(ids).toContain('S_OWNER');
    expect(ids).not.toContain('S_USMAN');
    expect(ids).not.toContain('S_ZARA');
  });

  it('[08c G-3] a listed-profile device still gets the full no_pin_staff (the profile filter governs sign-in only)', async () => {
    const hub = await open();
    const listed = pairDevice(hub, { type: 'tablet', profile: { access: 'listed', staff_ids: ['S_CASH'], screens: ['cashier'] } });
    const data = (await roster(hub, listed.token)).data;
    expect((data.staff as Array<{ staff_id: string }>).map((row) => row.staff_id)).toEqual(['S_CASH']);
    expect(data.no_pin_staff.map((row: { staff_id: string }) => row.staff_id)).toEqual(['S_ZARA', 'S_USMAN']);
    const phone = pairDevice(hub, { type: 'phone', ownerStaffId: 'S_OWNER' });
    expect((await roster(hub, phone.token)).data.no_pin_staff).toHaveLength(2);
  });

  it(`[08c G-3] statement count unchanged: ${ROSTER_STATEMENTS} statements with and without no-PIN people`, async () => {
    const without = await open(false);
    const withoutCounter = statementCounter(without.deps.readDb);
    const a = pairDevice(without, { type: 'tablet' });
    withoutCounter.reset();
    expect((await roster(without, a.token)).data.no_pin_staff).toEqual([]);
    expect(withoutCounter.count).toBe(ROSTER_STATEMENTS);

    const hub = await open();
    const counter = statementCounter(hub.deps.readDb);
    const b = pairDevice(hub, { type: 'tablet' });
    counter.reset();
    expect((await roster(hub, b.token)).data.no_pin_staff).toHaveLength(2);
    expect(counter.count).toBe(ROSTER_STATEMENTS);
  });

  it('[08c G-3] no phone-like key anywhere in the response (C11a)', async () => {
    const hub = await open();
    const tablet = pairDevice(hub, { type: 'tablet' });
    const body = await roster(hub, tablet.token);
    const keys: string[] = [];
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v !== null && typeof v === 'object') {
        for (const [k, inner] of Object.entries(v)) {
          keys.push(k);
          walk(inner);
        }
      }
    };
    walk(body);
    expect(keys.filter((k) => /phone|mobile|msisdn|tel/i.test(k))).toEqual([]);
    expect(keys).not.toContain('lead_staff_id');
  });
});

async function open(withNoPin = true): Promise<TestHub> {
  const hub = await createTestHub();
  cleanups.push(() => hub.close());
  const directory = await aDirectory();
  if (withNoPin) {
    directory.no_pin_staff = [
      { staff_id: 'S_USMAN', display_name: 'Usman Cook', lead_staff_id: 'S_MGR' },
      { staff_id: 'S_ZARA', display_name: 'Ali Cook', lead_staff_id: null },
    ];
  }
  await seedDirectory(hub, directory);
  return hub;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function roster(hub: TestHub, token: string): Promise<{ data: any }> {
  const res = await hub.app.inject({ method: 'GET', url: '/queries/staff-roster', headers: { authorization: `Bearer ${token}` } });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}
