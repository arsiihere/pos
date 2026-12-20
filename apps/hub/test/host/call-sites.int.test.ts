// 10 §3.1, §6.1 (plan task 3): the OS-specific call sites behind the Host. T3 (A3b, P-0: a Windows hub has no USB
// printers and never forks a USB child), T27's A9d row (client version guard), A9e (config fields every writer
// keeps), A25a (the M58 check reads the live addresses), A9a (the writer retries a busy file), default config path.
import * as fs from 'node:fs';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { minClientVersionInForce } from '../../src/auth/guards';
import { loadHubConfig } from '../../src/config/load';
import { DEFAULT_CONFIG_PATH, HubConfigSchema } from '../../src/config/schema';
import { writeHubConfigAtomic } from '../../src/config/write';
import { FakeHost } from '../../src/host/fake';
import { thisHost } from '../../src/host/index';
import { createLinuxHost } from '../../src/host/linux';
import { hostChoices } from '../../src/lib/net';
import { createPrintWorker, type TransportPrinter } from '../../src/print/worker';
import { registerSetupRoutes } from '../../src/setup/provision';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { aDirectory } from '../helpers/fixtures';
import { stubCloud } from '../helpers/stub-cloud';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';
import { FX, appendOrder, append as kdsAppend, fireLines, openDay } from '../kds/fixtures';
import { fakeClock } from '../print/fixtures';

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
  swapBranchConfig(null);
});

async function hubOn(os: 'linux' | 'win32', o: Parameters<typeof createTestHub>[0] = {}): Promise<{ hub: TestHub; host: FakeHost }> {
  const host = new FakeHost({ os });
  const hub = await createTestHub({ provisioned: true, ...o, host });
  cleanups.push(() => hub.close());
  return { hub, host };
}

type Post = (url: string, payload: Record<string, unknown>) => Promise<{ status: number; body: Record<string, unknown> }>;

async function adminOf(hub: TestHub): Promise<{ post: Post; deviceId: string }> {
  await seedDirectory(hub, await aDirectory());
  const device = pairDevice(hub, { type: 'tablet' });
  const admin = openSession(hub, { kind: 'admin', staffId: 'S_MGR', deviceId: device.deviceId });
  const post: Post = async (url, payload) => {
    const r = await hub.app.inject({ method: 'POST', url, headers: { authorization: `Bearer ${device.token}`, 'x-admin-session': admin.token }, payload });
    return { status: r.statusCode, body: r.json() as Record<string, unknown> };
  };
  return { post, deviceId: device.deviceId };
}

let n = 0;
function savePrinter(hub: TestHub, admin: { post: Post; deviceId: string }, payload: Record<string, unknown>) {
  hub.clock.advance(1_000);
  return admin.post('/admin/commands/save-printer', {
    command_id: `cmd-host-${++n}`,
    tenant_id: 'tenant-a',
    branch_id: 'branch-1',
    command_type: 'SavePrinter',
    payload,
    occurred_at: hub.clock.branchNow(),
    actor_id: 'S_MGR',
    device_id: admin.deviceId,
  });
}

function printerEvent(hub: TestHub, printer_id: string, connection: 'lan' | 'usb', address: string, archived = false): void {
  kdsAppend(hub, [{ stream_type: 'hub', stream_id: 'branch-1', event_type: 'PrinterSaved', payload: { printer_id, name: `P ${printer_id}`, connection, address, paper_width_mm: 80, archived } }], {
    actor: null,
  });
}

const printerEvents = (hub: TestHub): number =>
  hub.deps.db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'PrinterSaved'`).pluck().get() as number;

describe('[10 T3, A3b, 03c P-0] a Windows hub has no USB printers', () => {
  it('SavePrinter usb → 422 USB_NOT_SUPPORTED_ON_HOST, nothing written; LAN saves; archiving a restored usb row is allowed', async () => {
    const { hub } = await hubOn('win32');
    const admin = await adminOf(hub);
    const before = printerEvents(hub);
    for (const address of ['/dev/usb/lp0', '/dev/pos-printer-bar']) {
      const r = await savePrinter(hub, admin, { name: 'Bar', connection: 'usb', address, paper_width_mm: 80 });
      expect(r.status).toBe(422);
      expect((r.body.error as { code: string }).code).toBe('USB_NOT_SUPPORTED_ON_HOST');
    }
    expect(printerEvents(hub)).toBe(before);
    expect((await savePrinter(hub, admin, { name: 'Kitchen', connection: 'lan', address: '192.168.1.50', paper_width_mm: 80 })).status).toBe(200);
    // a Linux backup restored on Windows: the row exists; it can be archived, never saved active again
    printerEvent(hub, 'PU1', 'usb', '/dev/usb/lp0');
    const edit = await savePrinter(hub, admin, { printer_id: 'PU1', name: 'P PU1', connection: 'usb', address: '/dev/usb/lp0', paper_width_mm: 80 });
    expect(edit.status).toBe(422);
    const archive = await savePrinter(hub, admin, { printer_id: 'PU1', name: 'P PU1', connection: 'usb', address: '/dev/usb/lp0', paper_width_mm: 80, archived: true });
    expect(archive.status).toBe(200);
  });

  it('Linux is unchanged: SavePrinter usb saves', async () => {
    const { hub } = await hubOn('linux');
    const admin = await adminOf(hub);
    expect((await savePrinter(hub, admin, { name: 'Bar', connection: 'usb', address: '/dev/usb/lp0', paper_width_mm: 80 })).status).toBe(200);
  });

  it('an existing usb row is never forked: its jobs fail at once; the worker never builds a transport for it', async () => {
    const { hub } = await hubOn('win32');
    openDay(hub);
    printerEvent(hub, 'PU1', 'usb', '/dev/usb/lp0');
    kdsAppend(hub, [{ stream_type: 'hub', stream_id: 'branch-1', event_type: 'StationOutputSet', payload: { station_id: FX.station, mode: 'both', printer_id: 'PU1', show_taker: true, show_order_id: true } }], {
      actor: null,
    });
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.naan, quantity: 1 }] });
    fireLines(hub, FX.station, ['A1']);
    const asked: TransportPrinter[] = [];
    const w = createPrintWorker({
      db: hub.deps.db,
      state: hub.deps.state,
      clock: hub.clock,
      timers: fakeClock(),
      usbChild: hub.deps.host.usbPrinter.supported,
      transportFor: (p) => {
        asked.push(p);
        return undefined;
      },
      log: { error: () => undefined },
    });
    cleanups.push(() => w.stop());
    w.pass();
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
    const row = hub.deps.db.prepare(`SELECT attempts, last_error, sent_at, acked_at FROM print_jobs WHERE kind = 'kitchen'`).get();
    expect(row).toEqual({ attempts: 1, last_error: 'connect_failed:usb_not_supported_on_host', sent_at: null, acked_at: null });
    expect(asked).toEqual([]);
  });

  it('the test print of a usb row on Windows does not open the device', { timeout: 20_000 }, async () => {
    const { hub } = await hubOn('win32');
    const admin = await adminOf(hub);
    const dir = mkdtempSync(join(tmpdir(), 'pos-usbfile-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, 'lp0');
    writeFileSync(file, '');
    printerEvent(hub, 'PU1', 'usb', file);
    expect((await admin.post('/admin/print/test', { printer_id: 'PU1' })).body).toEqual({ data: { printed: false, status: 'unknown', error: 'usb_not_supported_on_host' } });
    expect(readFileSync(file, 'utf8')).toBe('');
  });
});

describe('[10 T27, A9d] client version guard = max(config, manifest)', () => {
  it('the higher of the two is in force', () => {
    expect(minClientVersionInForce('1.0.0', '1.2.0')).toBe('1.2.0');
    expect(minClientVersionInForce('1.3.0', '1.2.0')).toBe('1.3.0');
    expect(minClientVersionInForce('1.0.10', '1.0.9')).toBe('1.0.10');
    expect(minClientVersionInForce('1.0.0', undefined)).toBe('1.0.0');
  });

  it('a client between the config value and the manifest value is refused 426', async () => {
    const { hub } = await hubOn('linux', { config: { min_client_version: '1.0.0' }, manifestMinClientVersion: '1.2.0' });
    hub.app.get('/commands/test', { config: { group: 'device' } }, async () => ({ data: { ok: true } }));
    const old = await hub.app.inject({ method: 'GET', url: '/commands/test', headers: { 'x-client-version': '1.1.0' } });
    expect(old.statusCode).toBe(426);
    expect(old.json().error.code).toBe('CLIENT_UPGRADE_REQUIRED');
    const device = pairDevice(hub, { type: 'tablet' });
    const ok = await hub.app.inject({ method: 'GET', url: '/commands/test', headers: { authorization: `Bearer ${device.token}`, 'x-client-version': '1.2.0' } });
    expect(ok.statusCode).toBe(200);
    const { hub: higher } = await hubOn('linux', { config: { min_client_version: '1.3.0' }, manifestMinClientVersion: '1.2.0' });
    higher.app.get('/commands/test', { config: { group: 'device' } }, async () => ({ data: { ok: true } }));
    const between = await higher.app.inject({ method: 'GET', url: '/commands/test', headers: { 'x-client-version': '1.2.5' } });
    expect(between.statusCode).toBe(426);
  });
});

describe('[10 A9e] config fields of spec 10', () => {
  const minimal = {
    cloud_base_url: 'https://pos.linecard.co',
    http_port: 3000,
    data_dir: '/var/lib/pos-hub/data',
    backup_dir: '/var/lib/pos-hub/backups',
    min_client_version: '1.0.0',
  };

  it('key_card_printed_at (Unix ms) and opening_hours { opens, closes } (whole hours) parse and survive a write', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pos-cfg-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, 'config.json');
    const cfg = HubConfigSchema.parse({ ...minimal, key_card_printed_at: 1_766_000_000_000, opening_hours: { opens: 11, closes: 23 } });
    writeHubConfigAtomic(path, cfg);
    const back = loadHubConfig(path);
    expect(back.key_card_printed_at).toBe(1_766_000_000_000);
    expect(back.opening_hours).toEqual({ opens: 11, closes: 23 });
    expect(HubConfigSchema.parse(minimal).opening_hours).toBeUndefined();
    for (const bad of [{ opens: 24, closes: 2 }, { opens: 10.5, closes: 22 }, { opens: 10 }]) {
      expect(HubConfigSchema.safeParse({ ...minimal, opening_hours: bad }).success, JSON.stringify(bad)).toBe(false);
    }
    expect(HubConfigSchema.safeParse({ ...minimal, key_card_printed_at: -1 }).success).toBe(false);
  });
});

describe('[10 A25a, A26] live addresses and adapter kinds through the Host', () => {
  it('POST /setup/provision checks advertised_host against host.listOwnIPv4() at request time', async () => {
    const host = new FakeHost({ os: 'linux', ipv4: ['192.168.10.2'] });
    const hub = await createTestHub({ provisioned: false, host });
    cleanups.push(() => hub.close());
    delete hub.deps.config.backup_encryption_key;
    const configPath = `${hub.deps.config.data_dir}/config.json`;
    writeHubConfigAtomic(configPath, hub.deps.config);
    const cloud = stubCloud();
    registerSetupRoutes(hub.app, { ...hub.deps, cloud, configPath, exit: () => undefined });
    // the address moved after boot (DHCP): the boot-time list still has .2, the check reads the live one
    host.ipv4 = ['192.168.10.7'];
    const body = { registration_code: 'ABCD-EFGH-JKMN', guest_network_cidrs: ['192.168.20.0/24'], advertised_host: '192.168.10.2' };
    const res = await hub.app.inject({ method: 'POST', url: '/setup/provision', payload: body });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_FAILED');
    expect(cloud.registerCalls).toEqual([]);
  });

  it('setup tiles take their kind from host.nicKind(); hidden adapters are left out', () => {
    const ifaces = {
      Ethernet: [{ address: '192.168.0.107', family: 'IPv4' as const, internal: false, netmask: '255.255.255.0', mac: '', cidr: null }],
      'Wi-Fi': [{ address: '192.168.1.34', family: 'IPv4' as const, internal: false, netmask: '255.255.255.0', mac: '', cidr: null }],
      'vEthernet (WSL)': [{ address: '172.20.0.1', family: 'IPv4' as const, internal: false, netmask: '255.255.240.0', mac: '', cidr: null }],
    };
    const kinds: Record<string, 'cable' | 'wifi' | 'hidden'> = { Ethernet: 'cable', 'Wi-Fi': 'wifi', 'vEthernet (WSL)': 'hidden' };
    expect(hostChoices(ifaces, (name) => kinds[name] ?? 'other')).toEqual([
      { address: '192.168.0.107', kind: 'cable', name: 'Ethernet' },
      { address: '192.168.1.34', kind: 'wifi', name: 'Wi-Fi' },
    ]);
  });
});

describe('[10 A9a, §6.1] config writer and default path', () => {
  it('a rename refused with EBUSY / EPERM / EACCES is retried (antivirus), up to 10 s', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pos-cfg-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, 'config.json');
    const cfg = HubConfigSchema.parse({ cloud_base_url: 'https://x', http_port: 3000, data_dir: dir, backup_dir: dir, min_client_version: '1.0.0' });
    const codes = ['EBUSY', 'EPERM', 'EACCES'];
    const slept: number[] = [];
    const io = {
      writeFileSync: fs.writeFileSync,
      fsyncSync: fs.fsyncSync,
      openSync: fs.openSync,
      closeSync: fs.closeSync,
      renameSync(from: fs.PathLike, to: fs.PathLike) {
        const code = codes.shift();
        if (code !== undefined) throw Object.assign(new Error(code), { code });
        fs.renameSync(from, to);
      },
    };
    writeHubConfigAtomic(path, cfg, io, new FakeHost({ os: 'win32' }), (ms) => slept.push(ms));
    expect(JSON.parse(readFileSync(path, 'utf8')).http_port).toBe(3000);
    expect(slept.length).toBe(3);

    const busy = (): never => {
      throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
    };
    const waited: number[] = [];
    expect(() => writeHubConfigAtomic(path, { ...cfg, http_port: 9 }, { ...io, renameSync: busy }, new FakeHost({ os: 'win32' }), (ms) => waited.push(ms))).toThrow('EBUSY');
    expect(waited.reduce((a, b) => a + b, 0)).toBe(10_000);
    expect(fs.existsSync(`${path}.tmp`)).toBe(false);

    const full = (): never => {
      throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' });
    };
    const none: number[] = [];
    expect(() => writeHubConfigAtomic(path, cfg, { ...io, renameSync: full }, new FakeHost({ os: 'linux' }), (ms) => none.push(ms))).toThrow('ENOSPC');
    expect(none).toEqual([]);
  });

  it("the default config path is the host's", () => {
    expect(DEFAULT_CONFIG_PATH).toBe(thisHost().paths.config);
    expect(createLinuxHost().paths.config).toBe('/etc/pos-hub/config.json');
  });
});
