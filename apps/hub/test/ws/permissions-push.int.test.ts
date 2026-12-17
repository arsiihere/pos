import type { DirectoryInput } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { applyStaffDirectory } from '../../src/auth/apply-directory';
import { swapDirectory } from '../../src/auth/guards';
import { aDirectory } from '../helpers/fixtures';
import { createTestHub, endSessionNow, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';
import { connectWs, type WsClient } from '../helpers/ws-client';

// 00 v1.21 HP-6 (QA28 #43): a role change applies to a signed-in person without a reload or a new sign-in. After a
// commit holding StaffDirectoryApplied every staff-session socket gets { type: 'permissions' }; the session read then
// answers the new permissions.
describe('[00 v1.21 HP-6] permissions push', () => {
  const cleanups: Array<() => Promise<void>> = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
  });

  it('a directory that grants the Cashier role manage-devices → the signed-in cashier socket gets `permissions`, and the session read shows the grant', async () => {
    const hub = await createTestHub();
    cleanups.push(() => hub.close());
    const directory = await aDirectory();
    await seedDirectory(hub, directory);
    const device = pairDevice(hub, { type: 'tablet' });
    const staff = openSession(hub, { kind: 'staff', staffId: 'S_CASH', deviceId: device.deviceId });
    const ws: WsClient = await connectWs(hub.app);
    ws.send({ type: 'auth', device_token: device.token, session_token: staff.token });
    await ws.untilCount(1);
    const grant = async () =>
      (
        await hub.app.inject({ method: 'GET', url: '/queries/session', headers: { authorization: `Bearer ${device.token}`, 'x-session-token': staff.token } })
      ).json().data.permissions['manage-devices']?.grant;
    expect(await grant()).not.toBe('allowed');

    const next: DirectoryInput = {
      ...directory,
      directory_version: directory.directory_version + 1,
      roles: directory.roles.map((role) =>
        role.role_id !== 'R_CASH'
          ? role
          : {
              ...role,
              permissions: [...role.permissions, { permission: 'manage-devices', grant_type: 'allowed', approver_role_id: null, approver_role_ids: [], scope: 'branch' }],
            },
      ),
    } as DirectoryInput;
    const before = ws.messages.length;
    hub.deps.writer.run((tx) => {
      applyStaffDirectory(tx, next, (dir) => swapDirectory(hub.app, dir));
    });
    await ws.untilCount(before + 1);
    expect(ws.messages.slice(before)).toContainEqual({ type: 'permissions' });
    expect(await grant()).toBe('allowed');
  });

  it('a commit without StaffDirectoryApplied sends no `permissions` frame', async () => {
    const hub = await createTestHub();
    cleanups.push(() => hub.close());
    await seedDirectory(hub);
    const device = pairDevice(hub, { type: 'tablet' });
    const staff = openSession(hub, { kind: 'staff', staffId: 'S_MGR', deviceId: device.deviceId });
    const ws = await connectWs(hub.app);
    ws.send({ type: 'auth', device_token: device.token, session_token: staff.token });
    await ws.untilCount(1);
    const other = pairDevice(hub, { type: 'tablet' });
    const ending = openSession(hub, { kind: 'staff', staffId: 'S_CASH', deviceId: other.deviceId });
    endSessionNow(hub, ending.sessionId, 'logout'); // a commit (SessionEnded) without StaffDirectoryApplied
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(ws.messages.filter((m) => (m as { type?: string }).type === 'permissions')).toEqual([]);
  });
});
