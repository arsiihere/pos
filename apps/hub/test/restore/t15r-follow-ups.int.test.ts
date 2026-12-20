/// <reference types="node" />
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backupService, startBackup } from '../../src/backup/service';
import { verifyBackup } from '../../src/backup/verify';
import { FakeHost } from '../../src/host/fake';
import { clearRestoreHold, loadRestoreHold } from '../../src/restore/hold';
import { readFollowUps, restoreFollowUps, startRestoreFollowUps } from '../../src/restore/follow-ups';
import { createHostChecks } from '../../src/lifecycle/host-checks';
import { aDirectory } from '../helpers/fixtures';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';
import { appendHub, hubRestored } from './t15r';

// 10 v0.20 A24e2 (HA7-9, HA8-10, HA9-14), T15r: the follow-up work is derived from events, never from flags.
// reset due = the newest `HubRestored` with `hold: false` (a go-back) or `RestoreConfirmed`, with no later
// `OwnerSyncReset`; backup due = a `RestoreConfirmed` with no later local `BackupCompleted`. Right after Confirm and on
// every 10-min check the hub does what is due; a restart (a kill right after the commit) does it again, once.

const KEY = Buffer.alloc(32, 1);
const T0 = Date.UTC(2026, 11, 19, 9, 0, 0);
let hub: TestHub;
let root: string;
let resets: number;
let cloudUp: boolean;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pos-t15r-fu-'));
  mkdirSync(join(root, 'run'));
  vi.stubEnv('POS_HUB_HOME', root);
  resets = 0;
  cloudUp = true;
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  clearRestoreHold();
  await hub?.close();
  hub = undefined as unknown as TestHub;
  rmSync(root, { recursive: true, force: true });
});

async function start(o: { started?: boolean } = {}): Promise<void> {
  hub = await createTestHub({ config: { backup_dir: join(root, 'backups') }, host: new FakeHost({ ipv4: ['192.168.10.2'], backupVolume: null }) });
  hub.clock.set(T0);
  await seedDirectory(hub, await aDirectory());
  hub.deps.ownerSyncClient = {
    reset: async () => {
      if (!cloudUp) return { kind: 'unavailable' };
      resets += 1;
      return { kind: 'ok', generation: resets + 1 };
    },
    push: async () => ({ kind: 'offline' }),
  };
  if (o.started !== false) boot();
}

/** boot step 8: the backup service, then the follow-ups (boot run + 10-min check; tests: no timer) */
function boot(): void {
  startBackup(hub.app, {
    configPath: '/unused',
    verify: (file, minSeq) => verifyBackup({ file, key: KEY, dataDir: hub.deps.config.data_dir, minSeq, now: hub.clock.branchNow() }),
    timers: false,
    atBoot: false,
  });
  startRestoreFollowUps(hub.app, { timers: false });
}

async function settle(): Promise<void> {
  await restoreFollowUps(hub.app)!.idle();
  await backupService(hub.app).idle();
}

const count = (type: string, where = '') => hub.deps.db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = ? ${where}`).pluck().get(type) as number;
const resetEvents = () => hub.deps.db.prepare(`SELECT actor_id, payload FROM events WHERE event_type = 'OwnerSyncReset' ORDER BY seq`).all() as Array<{ actor_id: string | null; payload: string }>;
const localBackups = () => count('BackupCompleted', `AND json_extract(payload, '$.destination') = 'local'`);
const confirmed = (by = 'S_MGR') => appendHub(hub, 'RestoreConfirmed', { by, floors: { sale: 10_000, credit: 9_999 }, jump: 10_000 }, by);

describe('[10 A24e2] readFollowUps — derived from events', () => {
  it('nothing → nothing due; a held HubRestored → nothing due yet', async () => {
    await start({ started: false });
    expect(readFollowUps(hub.deps.db, 'branch-1')).toMatchObject({ reset: null, backup: false });
    hubRestored(hub, { hold: true });
    expect(readFollowUps(hub.deps.db, 'branch-1')).toMatchObject({ reset: null, backup: false });
  });

  it('HA8-10: a go-back without a hold → reset due with no actor; no backup due', async () => {
    await start({ started: false });
    hubRestored(hub, { hold: false });
    expect(readFollowUps(hub.deps.db, 'branch-1')).toMatchObject({ reset: { actor_id: null }, backup: false });
    appendHub(hub, 'OwnerSyncReset', { generation: 2, reason: 'admin' });
    expect(readFollowUps(hub.deps.db, 'branch-1')).toMatchObject({ reset: null, backup: false });
  });

  it('RestoreConfirmed → reset due (by) and backup due; a usb pair alone does not end it; a local one does', async () => {
    await start({ started: false });
    hubRestored(hub, { hold: true });
    confirmed();
    expect(readFollowUps(hub.deps.db, 'branch-1')).toMatchObject({ reset: { actor_id: 'S_MGR' }, backup: true });
    appendHub(hub, 'BackupCompleted', { destination: 'usb', file: 'pos-branch-1-20261219-0900.sqlite.enc', max_seq: 3, bytes: 1 });
    expect(readFollowUps(hub.deps.db, 'branch-1').backup).toBe(true);
    appendHub(hub, 'BackupCompleted', { destination: 'local', file: 'pos-branch-1-20261219-0900.sqlite.enc', max_seq: 4, bytes: 1 });
    appendHub(hub, 'OwnerSyncReset', { generation: 2, reason: 'admin' });
    expect(readFollowUps(hub.deps.db, 'branch-1')).toMatchObject({ reset: null, backup: false });
  });

  it('the follow-up read: index lookups on events_stream only', async () => {
    await start({ started: false });
    const { FOLLOW_UPS_SQL } = await import('../../src/restore/follow-ups');
    const plan = (hub.deps.db.prepare(`EXPLAIN QUERY PLAN ${FOLLOW_UPS_SQL}`).all({ branch: 'branch-1' }) as Array<{ detail: string }>).map((r) => r.detail);
    expect(plan.filter((d) => (d.startsWith('SCAN') && d !== 'SCAN CONSTANT ROW') || d.includes('SEARCH events') && !d.includes('USING INDEX events_stream') && !d.includes('USING COVERING INDEX events_stream'))).toEqual([]);
  });
});

describe('[10 A24e2 HA9-14] the hub does what is due', () => {
  it('right after Confirm: 07\'s reset with the confirmer as actor, device hub; a local backup pair; then nothing more', async () => {
    await start();
    hubRestored(hub, { hold: true, backup_at: hub.clock.branchNow() - 86_400_000 });
    loadRestoreHold(hub.deps.db, 'branch-1');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(hub.clock.branchNow());
    writeFileSync(join(root, 'run', 'clock-ok'), JSON.stringify({ at: hub.clock.branchNow() }));
    const device = pairDevice(hub, { type: 'tablet' });
    const s = openSession(hub, { kind: 'admin', staffId: 'S_MGR', deviceId: device.deviceId });
    const res = await hub.app.inject({
      method: 'POST',
      url: '/admin/commands/confirm-restore',
      headers: { authorization: `Bearer ${device.token}`, 'x-admin-session': s.token },
      payload: { command_id: 'c-1', tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: 'ConfirmRestore', payload: { highest_sale_on_paper: null, highest_credit_on_paper: null, none_found_confirmed: true }, occurred_at: hub.clock.branchNow(), actor_id: 'S_MGR', device_id: device.deviceId },
    });
    expect(res.statusCode, res.body).toBe(200);
    await settle();
    expect(resetEvents()).toEqual([{ actor_id: 'S_MGR', payload: JSON.stringify({ generation: 2, reason: 'admin' }) }]);
    expect(localBackups()).toBe(1);
    expect(readFollowUps(hub.deps.db, 'branch-1')).toMatchObject({ reset: null, backup: false });
    await restoreFollowUps(hub.app)!.run();
    await settle();
    expect(resets).toBe(1);
    expect(localBackups()).toBe(1);
  });

  it('a kill right after the commit (nothing done) → the next start does the reset and the backup, once; a third start does nothing', async () => {
    await start({ started: false });
    hubRestored(hub, { hold: true });
    confirmed();
    expect(count('OwnerSyncReset')).toBe(0);
    boot(); // the restart's boot step 8
    await settle();
    expect(resets).toBe(1);
    expect(count('OwnerSyncReset')).toBe(1);
    expect(localBackups()).toBe(1);
    await restoreFollowUps(hub.app)!.run(); // the next 10-min check / another start
    await settle();
    expect(count('OwnerSyncReset')).toBe(1);
    expect(localBackups()).toBe(1);
  });

  it('the cloud down → the reset stays due (amber host check), the backup still runs; the next check resets', async () => {
    await start();
    cloudUp = false;
    hubRestored(hub, { hold: false }); // an ordinary go-back
    await restoreFollowUps(hub.app)!.run();
    await settle();
    expect(count('OwnerSyncReset')).toBe(0);
    expect(localBackups()).toBe(0); // a go-back makes no backup due
    const checks = createHostChecks({ host: hub.deps.host, config: hub.deps.config, db: hub.deps.db, clock: hub.deps.clock, log: { error: () => undefined } });
    expect((await checks.run()).find((r) => r.id === 'owner_sync_reset')).toMatchObject({ level: 'amber' });
    cloudUp = true;
    await restoreFollowUps(hub.app)!.run();
    await settle();
    expect(resetEvents().map((e) => e.actor_id)).toEqual([null]);
    expect((await checks.run()).find((r) => r.id === 'owner_sync_reset')).toMatchObject({ level: 'green' });
  });
});
