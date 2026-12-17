import { afterEach, describe, expect, it } from 'vitest';
import { deviceProfile } from '../../src/auth/device-profile';
import { pairHubConsole } from '../../src/auth/hub-console';
import { sha256hex } from '../../src/lib/hash';
import { PIN } from '../helpers/fixtures';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';

// 05a v1.0.14 HA-6, 00 v1.21 HP-2 (QA28, owner ruling 16 (2)): the hub's own screen is a paired device, "Hub console",
// created at setup; a browser on the hub machine (loopback socket only) claims its token with POST /pair/console.

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function open(withConsole = true): Promise<TestHub> {
  const hub = await createTestHub();
  cleanups.push(() => hub.close());
  await seedDirectory(hub);
  if (withConsole) hub.deps.writer.run((tx) => pairHubConsole(tx, hub.deps));
  return hub;
}

const claim = (hub: TestHub, ip = '127.0.0.1') => hub.app.inject({ method: 'POST', url: '/pair/console', remoteAddress: ip });
const consoles = (hub: TestHub) =>
  hub.deps.db.prepare(`SELECT device_id, device_name, device_type, paired_by, revoked_at FROM devices WHERE paired_by = 'hub-console' ORDER BY paired_at`).all() as Array<{
    device_id: string;
    device_name: string;
    device_type: string;
    paired_by: string;
    revoked_at: number | null;
  }>;
const eventsOf = (hub: TestHub, type: string) =>
  (hub.deps.db.prepare('SELECT payload, actor_id, device_id FROM events WHERE event_type = ? ORDER BY seq').all(type) as Array<{ payload: string; actor_id: string | null; device_id: string }>).map((e) => ({
    ...e,
    payload: JSON.parse(e.payload) as Record<string, unknown>,
  }));

describe('[05a v1.0.14 HA-6] the Hub console device', () => {
  it('pairHubConsole: a cashier_kiosk "Hub console", everyone, screens [manager], paired_by hub-console; DevicePaired + DeviceProfileSet, actor null, device hub', async () => {
    const hub = await open();
    const [row] = consoles(hub);
    expect(row).toMatchObject({ device_name: 'Hub console', device_type: 'cashier_kiosk', paired_by: 'hub-console', revoked_at: null });
    expect(deviceProfile(row!.device_id)).toMatchObject({ access: 'everyone', screens: ['manager'] });
    const [paired] = eventsOf(hub, 'DevicePaired');
    expect(paired).toMatchObject({ actor_id: null, device_id: 'hub', payload: { device_id: row!.device_id, device_name: 'Hub console', device_type: 'cashier_kiosk', pairing_request_id: 'hub-console', pairing_token_id: null } });
    const [profile] = eventsOf(hub, 'DeviceProfileSet');
    expect(profile).toMatchObject({ actor_id: null, device_id: 'hub', payload: { cause: 'approved', profile_version: 1, access: 'everyone', screens: ['manager'] } });
  });

  it('POST /pair/console from loopback rotates the console token (DeviceTokenRotated); the old token stops working; a manager opens admin with a PIN (3 min)', async () => {
    const hub = await open();
    const first = await claim(hub);
    expect(first.statusCode).toBe(200);
    const data = first.json().data as { device_id: string; device_token: string; device_type: string };
    expect(data.device_type).toBe('cashier_kiosk');
    expect(data.device_id).toBe(consoles(hub)[0]!.device_id);
    expect(hub.deps.db.prepare('SELECT token_hash FROM devices WHERE device_id = ?').pluck().get(data.device_id)).toBe(sha256hex(data.device_token));
    for (const ip of ['::1', '::ffff:127.0.0.1', '127.4.5.6']) expect((await claim(hub, ip)).statusCode, ip).toBe(200);
    const rotated = eventsOf(hub, 'DeviceTokenRotated');
    expect(rotated).toHaveLength(4);
    expect(rotated[0]).toMatchObject({ actor_id: null, device_id: 'hub', payload: { device_id: data.device_id, pair_request_id: 'hub-console' } });

    const latest = (await claim(hub)).json().data.device_token as string;
    const old = await hub.app.inject({ method: 'GET', url: '/admin/login-roster', headers: { authorization: `Bearer ${data.device_token}` } });
    expect(old.statusCode).toBe(401);
    const admin = await hub.app.inject({ method: 'POST', url: '/admin/auth', headers: { authorization: `Bearer ${latest}` }, payload: { staff_id: 'S_MGR', pin: PIN.b } });
    expect(admin.statusCode).toBe(200);
    expect(admin.json().data.idle_ttl_ms).toBe(180_000);
    expect(consoles(hub)).toHaveLength(1);
  });

  it('a LAN address → 403 DEVICE_ACCESS_DENIED not_hub_console, nothing written', async () => {
    const hub = await open();
    const before = hub.deps.db.prepare('SELECT COUNT(*) FROM events').pluck().get();
    for (const ip of ['192.168.10.5', '10.0.0.1', '::ffff:192.168.10.5']) {
      const res = await claim(hub, ip);
      expect(res.statusCode, ip).toBe(403);
      expect(res.json().error).toMatchObject({ code: 'DEVICE_ACCESS_DENIED', details: { reason: 'not_hub_console' } });
    }
    expect(hub.deps.db.prepare('SELECT COUNT(*) FROM events').pluck().get()).toBe(before);
  });

  it('a removed (or never made) console: the claim pairs a new "Hub console"', async () => {
    const hub = await open(false);
    const res = await claim(hub);
    expect(res.statusCode).toBe(200);
    expect(consoles(hub)).toHaveLength(1);
    hub.deps.db.prepare('UPDATE devices SET revoked_at = 1 WHERE paired_by = ?').run('hub-console');
    const again = await claim(hub);
    expect(again.statusCode).toBe(200);
    expect(again.json().data.device_id).not.toBe(res.json().data.device_id);
    expect(consoles(hub).filter((c) => c.revoked_at === null)).toHaveLength(1);
  });
});
