/// <reference types="node" />
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { OwnerPushRequest } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { backupService, startBackup } from '../../src/backup/service';
import { verifyBackup } from '../../src/backup/verify';
import { FakeHost } from '../../src/host/fake';
import { pushOwnerDays } from '../../src/owner-view/push';
import { aDirectory } from '../helpers/fixtures';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';

// 10 v0.20 A19 (1) HA16-2, §4.2 GET /backup/status (row B-2, HA17-9), A22b heartbeat meta (07 O-2): the backup wired
// into a hub. Ordinary test hubs never start it (boot step 8 does), so no other test runs a backup.
const H = 3_600_000;
const KEY = Buffer.alloc(32, 1);
const hubs: TestHub[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const h of hubs.splice(0)) await h.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function hub(o: { usb?: boolean } = {}): Promise<{ h: TestHub; backupDir: string }> {
  const backupDir = join(mkdtempSync(join(tmpdir(), 'pos-svc-')), 'backups');
  dirs.push(join(backupDir, '..'));
  const usbRoot = o.usb === true ? mkdtempSync(join(tmpdir(), 'pos-svc-usb-')) : null;
  if (usbRoot !== null) dirs.push(usbRoot);
  const h = await createTestHub({ config: { backup_dir: backupDir }, host: new FakeHost({ ipv4: ['192.168.10.2'], backupVolume: usbRoot }) });
  hubs.push(h);
  h.clock.set(new Date('2026-12-18T11:00:00').getTime());
  const directory = await aDirectory();
  for (const role of directory.roles) role.session_idle_ttl_ms = 7 * 86_400_000;
  await seedDirectory(h, directory);
  return { h, backupDir };
}

const inProcessVerify = (h: TestHub) => (file: string, minSeq: number) =>
  verifyBackup({ file, key: KEY, dataDir: h.deps.config.data_dir, minSeq, now: h.clock.branchNow() });

function admin(h: TestHub, staffId = 'S_MGR') {
  const device = pairDevice(h, { type: 'tablet' });
  return { device, session: openSession(h, { kind: 'admin', staffId, deviceId: device.deviceId }) };
}

function command(h: TestHub, a: ReturnType<typeof admin>, name: string, commandType: string, id: string) {
  return h.app.inject({
    method: 'POST',
    url: `/admin/commands/${name}`,
    headers: { authorization: `Bearer ${a.device.token}`, 'x-admin-session': a.session.token },
    payload: { command_id: id, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: commandType, payload: {}, occurred_at: h.clock.branchNow(), actor_id: 'S_MGR', device_id: a.device.deviceId },
  });
}

async function openAndClose(h: TestHub, a: ReturnType<typeof admin>, n: number) {
  expect((await command(h, a, 'open-business-day', 'OpenBusinessDay', `open-${n}`)).statusCode).toBe(200);
  h.clock.advance(12 * H);
  const closed = await command(h, a, 'close-business-day', 'CloseBusinessDay', `close-${n}`);
  expect(closed.json().data.result.reason).toBe('closed');
  return closed;
}

function deskStatus(h: TestHub, staffId: string) {
  const device = pairDevice(h, { type: 'tablet' });
  const session = openSession(h, { kind: 'staff', staffId, deviceId: device.deviceId });
  return h.app.inject({ method: 'GET', url: '/backup/status', headers: { authorization: `Bearer ${device.token}`, 'x-session-token': session.token } });
}

describe('[10 A19 HA16-2] a backup right after close-business-day', () => {
  it('not started (an ordinary test hub, before boot step 8) → the day close runs no backup', async () => {
    const { h, backupDir } = await hub();
    await openAndClose(h, admin(h), 1);
    await backupService(h.app).idle();
    expect(h.published.flat().filter((e) => e.event_type.startsWith('Backup'))).toEqual([]);
    expect(() => readdirSync(backupDir)).toThrow();
  });

  it('started → the close commits, the status reads running at once, then local_only (no stick) with the pair on disk', async () => {
    const { h, backupDir } = await hub();
    const a = admin(h);
    startBackup(h.app, { configPath: '/unused', verify: inProcessVerify(h), timers: false });
    await backupService(h.app).idle(); // the boot catch-up: no backup yet = overdue
    const before = readdirSync(backupDir).length;
    await openAndClose(h, a, 1);
    const running = await deskStatus(h, 'S_MGR');
    expect(running.statusCode).toBe(200);
    expect(running.json().data.state).toBe('running');
    await backupService(h.app).idle();
    const done = await deskStatus(h, 'S_MGR');
    const closeAt = h.clock.branchNow() - (h.clock.branchNow() % 60_000);
    expect(done.json()).toEqual({ data: { state: 'local_only', reason: 'not_found', local_at: closeAt, usb_at: null } });
    expect(readdirSync(backupDir).length).toBe(before + 2);
  });
});

describe('[10 v0.22 BR-23] the desk day close: due while the day is open, running → done right after the close', () => {
  it('stick there: boot pair, day opened → due; close-business-day → running, then done', async () => {
    const { h } = await hub({ usb: true });
    const a = admin(h);
    startBackup(h.app, { configPath: '/unused', verify: inProcessVerify(h), timers: false });
    await backupService(h.app).idle();
    expect((await command(h, a, 'open-business-day', 'OpenBusinessDay', 'open-1')).statusCode).toBe(200);
    h.clock.advance(9 * H);
    expect((await deskStatus(h, 'S_MGR')).json().data.state).toBe('due');
    expect((await command(h, a, 'close-business-day', 'CloseBusinessDay', 'close-1')).json().data.result.reason).toBe('closed');
    expect((await deskStatus(h, 'S_MGR')).json().data.state).toBe('running');
    await backupService(h.app).idle();
    const closeAt = h.clock.branchNow() - (h.clock.branchNow() % 60_000);
    expect((await deskStatus(h, 'S_MGR')).json()).toEqual({ data: { state: 'done', reason: null, local_at: closeAt, usb_at: closeAt } });
  });
});

describe('[10 §4.2, row B-2, HA17-9] GET /backup/status', () => {
  it('a desk session with close-business-day, or admin; without the permission 403; without a session 401', async () => {
    const { h } = await hub();
    startBackup(h.app, { configPath: '/unused', verify: inProcessVerify(h), timers: false, atBoot: false });
    // v0.23 BR-39 (R2-12): a hub with no pair and no closing yet is due, not failed
    expect((await deskStatus(h, 'S_MGR')).json()).toEqual({ data: { state: 'due', reason: null, local_at: null, usb_at: null } });
    const cashier = await deskStatus(h, 'S_CASH');
    expect(cashier.statusCode).toBe(403);
    expect(cashier.json().error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'close-business-day' } });
    const device = pairDevice(h, { type: 'tablet' });
    expect((await h.app.inject({ method: 'GET', url: '/backup/status', headers: { authorization: `Bearer ${device.token}` } })).statusCode).toBe(401);
    const a = admin(h);
    const viaAdmin = await h.app.inject({ method: 'GET', url: '/admin/backup/status', headers: { authorization: `Bearer ${a.device.token}`, 'x-admin-session': a.session.token } });
    expect(viaAdmin.statusCode).toBe(200);
    expect(viaAdmin.json().data.state).toBe('due');
  });
});

describe('[10 A22b, 07 O-2] the heartbeat carries meta.last_backup_at by the pairs\' own time', () => {
  it('the owner push sends { local, usb } from the backup ledger (null = never)', async () => {
    const { h } = await hub();
    const a = admin(h);
    startBackup(h.app, { configPath: '/unused', verify: inProcessVerify(h), timers: false, atBoot: false });
    await openAndClose(h, a, 1);
    await backupService(h.app).idle();
    h.deps.db.prepare("INSERT INTO owner_sync_state (k, generation, status, status_at) VALUES (1, 1, 'ok', 0)").run();
    const sent: OwnerPushRequest[] = [];
    await pushOwnerDays(
      {
        db: h.deps.db,
        clock: h.deps.clock,
        client: { push: async (gz: Buffer) => (sent.push(OwnerPushRequest.parse(JSON.parse(gunzipSync(gz).toString()))), { kind: 'offline' as const }) } as never,
        lastBackupAt: () => backupService(h.app).lastBackupAt(),
      },
      { id: null, current: false },
    );
    const closeAt = h.clock.branchNow() - (h.clock.branchNow() % 60_000);
    expect(sent[0]!.meta).toEqual({ last_backup_at: { local: closeAt, usb: null } });
  });
});
