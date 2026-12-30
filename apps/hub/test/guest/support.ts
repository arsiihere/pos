import { toKebab } from '../../src/commands/registry';
import { openSession, pairDevice, type TestHub } from '../helpers/test-hub';

export interface CommandAnswer {
  status: number;
  result?: Record<string, unknown>;
  code?: string;
  details?: Record<string, unknown>;
}

let seq = 0;

/** Commands of one signed-in person on a device of his own: `admin` through /admin/commands, `staff` through /commands. */
export function commandAs(hub: TestHub, kind: 'admin' | 'staff', staffId: string): (type: string, payload: Record<string, unknown>) => Promise<CommandAnswer> {
  const device = pairDevice(hub, { type: 'tablet' });
  const session = openSession(hub, { kind, staffId, deviceId: device.deviceId });
  return async (command_type, payload) => {
    seq += 1;
    const res = await hub.app.inject({
      method: 'POST',
      url: `${kind === 'admin' ? '/admin' : ''}/commands/${toKebab(command_type)}`,
      headers: { authorization: `Bearer ${device.token}`, [kind === 'admin' ? 'x-admin-session' : 'x-session-token']: session.token },
      payload: { command_id: `guest-cmd-${seq}`, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type, payload, occurred_at: hub.clock.branchNow(), actor_id: staffId, device_id: device.deviceId },
    });
    const body = res.json() as { data?: { result: Record<string, unknown> }; error?: { code: string; details: Record<string, unknown> } };
    return { status: res.statusCode, ...(body.data === undefined ? {} : { result: body.data.result }), ...(body.error === undefined ? {} : { code: body.error.code, details: body.error.details }) };
  };
}
