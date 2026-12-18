// 10 T27 (A25 / Change settings, HA16-7): Admin → Change settings offers this PC's addresses that pass M58's check
// (`host.listOwnIPv4()` at request time) and writes `advertised_host` through A9a; never anything else in the config.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import { startAddressRestart } from '../../src/lifecycle/hub-address';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { aDirectory } from '../helpers/fixtures';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
  swapBranchConfig(null);
});

async function setup(staffId = 'S_MGR') {
  const host = new FakeHost({ ipv4: ['192.168.10.2', '192.168.10.40'] });
  const hub: TestHub = await createTestHub({ provisioned: true, host });
  cleanups.push(() => hub.close());
  const dir = mkdtempSync(join(tmpdir(), 'pos-addr-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const configPath = join(dir, 'config.json');
  writeFileSync(configPath, JSON.stringify({ ...hub.deps.config, opening_hours: { opens: 12, closes: 3 } }));
  hub.deps.configPath = configPath;
  await seedDirectory(hub, await aDirectory());
  const device = pairDevice(hub, { type: 'tablet' });
  const admin = openSession(hub, { kind: 'admin', staffId, deviceId: device.deviceId });
  const headers = { authorization: `Bearer ${device.token}`, 'x-admin-session': admin.token };
  let n = 0;
  const set = async (advertised_host: string) => {
    hub.clock.advance(1_000);
    const r = await hub.app.inject({
      method: 'POST',
      url: '/admin/commands/set-hub-address',
      headers,
      payload: { command_id: `cmd-addr-${++n}`, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: 'SetHubAddress', payload: { advertised_host }, occurred_at: hub.clock.branchNow(), actor_id: staffId, device_id: device.deviceId },
    });
    return { status: r.statusCode, body: r.json() as { data?: { result?: unknown }; error?: { code: string; details?: unknown } } };
  };
  const offer = async () => {
    const r = await hub.app.inject({ method: 'GET', url: '/admin/queries/hub-addresses', headers });
    return { status: r.statusCode, body: r.json() as { data?: unknown; error?: { code: string } } };
  };
  return { hub, host, configPath, set, offer };
}

describe('[10 T27, A25] Change settings → advertised_host', () => {
  it('offers this PC’s addresses at request time, with the current one', async () => {
    const { host, offer } = await setup();
    expect((await offer()).body.data).toEqual({ advertised_host: '192.168.10.2', addresses: ['192.168.10.2', '192.168.10.40'], current_missing: false });
    host.ipv4 = ['192.168.10.41'];
    expect((await offer()).body.data).toEqual({ advertised_host: '192.168.10.2', addresses: ['192.168.10.41'], current_missing: true });
  });

  it('choosing one writes advertised_host through A9a (only that field changes) and says the tablets need the new address', async () => {
    const { hub, configPath, set } = await setup();
    const before = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, unknown>;
    const r = await set('192.168.10.40');
    expect(r.status).toBe(200);
    expect(r.body.data?.result).toEqual({ advertised_host: '192.168.10.40', devices_need_new_address: true });
    const after = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, unknown>;
    expect(after).toEqual({ ...before, advertised_host: '192.168.10.40' });
    expect(hub.deps.config.advertised_host).toBe('192.168.10.40');
  });

  it('an address that fails M58 (not this PC’s, now) → 400 VALIDATION_FAILED, the config untouched', async () => {
    const { configPath, set, host } = await setup();
    const before = readFileSync(configPath, 'utf8');
    const r = await set('10.9.9.9');
    expect(r.status).toBe(400);
    expect(r.body.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'advertised_host', message: 'not an address of this host' }] } });
    host.ipv4 = ['192.168.10.2'];
    expect((await set('192.168.10.40')).status).toBe(400);
    expect(readFileSync(configPath, 'utf8')).toBe(before);
  });

  it('needs manage-devices', async () => {
    const { set, offer } = await setup('S_WAIT');
    expect((await set('192.168.10.40')).body.error?.code).toBe('PERMISSION_DENIED');
    expect((await offer()).body.error?.code).toBe('PERMISSION_DENIED');
  });

  it('v0.21 BR-12: after SetHubAddress the hub restarts (requestRestart) at the next quiet.ok, once; none without a change', async () => {
    const { hub, set } = await setup();
    let quiet = true;
    const restarts: number[] = [];
    const watch = startAddressRestart(hub.app, { quietOk: () => quiet, requestRestart: () => restarts.push(hub.clock.branchNow()), timers: false });
    cleanups.push(() => watch.stop());
    watch.check();
    expect(restarts).toEqual([]); // nothing changed yet
    quiet = false;
    const r = await set('192.168.10.40');
    expect(r.body.data?.result).toEqual({ advertised_host: '192.168.10.40', devices_need_new_address: true });
    watch.check();
    expect(restarts).toEqual([]); // the restaurant works: wait
    quiet = true;
    watch.check();
    expect(restarts).toHaveLength(1);
    watch.check();
    expect(restarts).toHaveLength(1);
  });

  it('v0.21 BR-12: a change before boot step 8 started the watch restarts at its first quiet check', async () => {
    const { hub, set } = await setup();
    await set('192.168.10.40');
    const restarts: string[] = [];
    const watch = startAddressRestart(hub.app, { quietOk: () => true, requestRestart: () => restarts.push('exit 3'), timers: false });
    cleanups.push(() => watch.stop());
    watch.check();
    expect(restarts).toEqual(['exit 3']);
  });
});
