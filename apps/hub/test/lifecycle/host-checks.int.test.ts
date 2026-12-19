// 10 T27 (A30 table test with FakeHost), T18 (A26a printers_reachable levels), A25 (advertised_host red; two in a row →
// error + banner), A23 key_card age, the owner-sync follow-up, the extra-check hook (backup_age, A22b). Never blocks.
import { afterEach, describe, expect, it } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import type { HostCheck } from '../../src/host/types';
import {
  CHECK_IDS,
  createHostChecks,
  KEY_CARD_MAX_AGE_MS,
  KEY_CARD_NOT_PRINTED,
  NOT_CHECKED,
  printersReachable,
  registerHostCheckSource,
  type PrinterRow,
} from '../../src/lifecycle/host-checks';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { append } from '../kds/fixtures';

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
  swapBranchConfig(null);
});

async function setup(o: { host?: FakeHost } = {}) {
  const host = o.host ?? new FakeHost({ ipv4: ['192.168.10.2'] });
  const hub: TestHub = await createTestHub({ provisioned: true, host });
  cleanups.push(() => hub.close());
  const errors: Array<Record<string, unknown>> = [];
  const checks = createHostChecks({ host, config: hub.deps.config, db: hub.deps.db, clock: hub.deps.clock, log: { error: (obj) => errors.push(obj as Record<string, unknown>) } });
  const row = async (id: string): Promise<HostCheck> => (await checks.run()).find((r) => r.id === id)!;
  return { hub, host, checks, errors, row };
}

describe('[10 T27, A30] the check list', () => {
  it('every A30 id once, in order; an id no source gave is amber "not checked on this host"; OS rows from the host pass through', async () => {
    const host = new FakeHost({ ipv4: ['192.168.10.2'], checks: [{ id: 'firewall_rule', level: 'red', detail: 'rule missing' }] });
    const { checks } = await setup({ host });
    const rows = await checks.run();
    expect(rows.map((r) => r.id)).toEqual([...CHECK_IDS]);
    expect(rows.find((r) => r.id === 'firewall_rule')).toEqual({ id: 'firewall_rule', level: 'red', detail: 'rule missing' });
    expect(rows.find((r) => r.id === 'disk_encryption')).toEqual({ id: 'disk_encryption', level: 'amber', detail: NOT_CHECKED });
    expect(checks.last()).toEqual(rows);
  });

  it('never blocks: a host query that fails leaves its rows amber, the hub rows still come', async () => {
    const host = new FakeHost({ ipv4: ['192.168.10.2'] });
    host.hostChecks = () => Promise.reject(new Error('powershell timed out'));
    const { checks } = await setup({ host });
    const rows = await checks.run();
    expect(rows).toHaveLength(CHECK_IDS.length);
    expect(rows.find((r) => r.id === 'advertised_host')?.level).toBe('green');
    expect(rows.find((r) => r.id === 'cable_link')?.level).toBe('amber');
  });

  it('the extra-check hook: a registered source (the backup lane’s backup_age) gives its rows; unregistered → amber', async () => {
    const { checks, row } = await setup();
    // v0.22 BR-22 (R1-5): the two backup rows have their own ids, so both stay in the list
    const off = registerHostCheckSource(() => [
      { id: 'backup_age_local', level: 'green', detail: 'local: 2026-12-18 23:10' },
      { id: 'backup_age_usb', level: 'red', detail: 'usb: never' },
    ]);
    expect(await row('backup_age_local')).toEqual({ id: 'backup_age_local', level: 'green', detail: 'local: 2026-12-18 23:10' });
    expect(await row('backup_age_usb')).toEqual({ id: 'backup_age_usb', level: 'red', detail: 'usb: never' });
    off();
    expect((await checks.run()).find((r) => r.id === 'backup_age_usb')).toEqual({ id: 'backup_age_usb', level: 'amber', detail: NOT_CHECKED });
    const offThrow = registerHostCheckSource(() => {
      throw new Error('boom');
    });
    cleanups.push(offThrow);
    expect((await checks.run()).map((r) => r.id)).toEqual([...CHECK_IDS]);
  });
});

describe('[10 T27, A25] advertised_host', () => {
  it('in host.listOwnIPv4() → green; not → red; two runs in a row → error advertised_host_missing once + banner; back → cleared', async () => {
    const { host, checks, errors, row } = await setup();
    expect((await row('advertised_host')).level).toBe('green');
    host.ipv4 = ['192.168.10.77'];
    expect(await row('advertised_host')).toMatchObject({ level: 'red' });
    expect(checks.advertisedHostMissing()).toBe(false);
    expect(errors).toEqual([]);
    await checks.run();
    expect(checks.advertisedHostMissing()).toBe(true);
    expect(errors).toEqual([expect.objectContaining({ msg: 'advertised_host_missing' })]);
    await checks.run();
    expect(errors).toHaveLength(1);
    host.ipv4 = ['192.168.10.2'];
    await checks.run();
    expect(checks.advertisedHostMissing()).toBe(false);
  });

  it('never rewrites the config', async () => {
    const { hub, host, checks } = await setup();
    host.ipv4 = ['10.0.0.9'];
    await checks.run();
    await checks.run();
    expect(hub.deps.config.advertised_host).toBe('192.168.10.2');
  });
});

describe('[10 T27, A23] key_card', () => {
  it('not printed → amber; printed → green; 180 days later → amber "print the key card again"', async () => {
    const { hub, row } = await setup();
    expect(await row('key_card')).toEqual({ id: 'key_card', level: 'amber', detail: 'Backup key card not printed' });
    hub.deps.config.key_card_printed_at = hub.clock.branchNow();
    expect((await row('key_card')).level).toBe('green');
    hub.clock.advance(KEY_CARD_MAX_AGE_MS - 1);
    expect((await row('key_card')).level).toBe('green');
    hub.clock.advance(1);
    expect(await row('key_card')).toEqual({ id: 'key_card', level: 'amber', detail: 'print the key card again' });
  });

  it('A23 confirm: last() reads key_card from the config at once, not 10 min later (admin home drops "not printed")', async () => {
    const { hub, checks } = await setup();
    await checks.run();
    expect(checks.last().find((r) => r.id === 'key_card')).toEqual({ id: 'key_card', level: 'amber', detail: KEY_CARD_NOT_PRINTED });
    hub.deps.config.key_card_printed_at = hub.clock.branchNow();
    expect(checks.last().find((r) => r.id === 'key_card')?.level).toBe('green');
    expect(checks.last().map((r) => r.id)).toEqual([...CHECK_IDS]);
  });
});

describe('[10 T18, A26a] printers_reachable', () => {
  const p = (name: string, o: Partial<PrinterRow> = {}): PrinterRow => ({ name, connection: 'lan', last_status: 'clean', last_error: null, ...o });
  it.each<[string, PrinterRow[], boolean, 'green' | 'amber' | 'red']>([
    ['no printers', [], false, 'green'],
    ['answered (clean)', [p('Bar')], false, 'green'],
    ['answered (paper out is an answer)', [p('Bar', { last_status: 'paper_out' })], false, 'green'],
    ['unknown status (never read)', [p('Bar', { last_status: null })], false, 'amber'],
    ['unknown status (no answer)', [p('Bar', { last_status: 'unknown' })], false, 'amber'],
    ['failed: offline', [p('Bar', { last_status: 'offline' })], false, 'red'],
    ['failed: send error', [p('Bar', { last_error: 'ECONNREFUSED' })], false, 'red'],
    ['usb row on Windows', [p('Old', { connection: 'usb' })], true, 'red'],
    ['usb row on Linux answered', [p('Usb', { connection: 'usb' })], false, 'green'],
    ['worst wins', [p('A'), p('B', { last_status: null }), p('C', { last_status: 'offline' })], false, 'red'],
  ])('%s → %s', (_name, rows, windows, level) => {
    expect(printersReachable(rows, windows).level).toBe(level);
  });

  it('reads active printers and 03c printer_runtime; an archived printer is ignored; a Windows hub names a usb row red', async () => {
    const { hub, row } = await setup({ host: new FakeHost({ os: 'win32', ipv4: ['192.168.10.2'] }) });
    const saved = (printer_id: string, connection: 'lan' | 'usb', archived = false) =>
      append(hub, [{ stream_type: 'hub', stream_id: 'branch-1', event_type: 'PrinterSaved', payload: { printer_id, name: `P ${printer_id}`, connection, address: connection === 'lan' ? '192.168.10.50' : 'usb:1', paper_width_mm: 80, archived } }], { actor: null });
    saved('P1', 'lan');
    expect(await row('printers_reachable')).toMatchObject({ level: 'amber', detail: 'P P1 (status unknown)' });
    hub.deps.db.prepare(`INSERT INTO printer_runtime (printer_id, supports_status, last_status, last_status_at) VALUES ('P1', 1, 'clean', 1)`).run();
    expect((await row('printers_reachable')).level).toBe('green');
    saved('P2', 'usb');
    expect(await row('printers_reachable')).toMatchObject({ level: 'red', detail: 'P P2 (USB not supported on Windows)' });
    saved('P2', 'usb', true);
    expect((await row('printers_reachable')).level).toBe('green');
  });
});

describe('[10 T27, A24e] owner_sync_reset', () => {
  const restored = (hold: boolean) => ({ restore_id: 'R1', source: 'pre_migrate', hold, restored_max_seq: 1, backup_at: 1, prior: { sale: null, credit: null, floors: { sale: 0, credit: 0 } } });

  it('no restore → green; a go-back without a hold → amber until OwnerSyncReset; a held restore → green until Confirm', async () => {
    const { hub, row } = await setup();
    expect((await row('owner_sync_reset')).level).toBe('green');
    hub.deps.db.prepare(`INSERT INTO events (event_id, tenant_id, branch_id, stream_type, stream_id, event_type, schema_version, payload, occurred_at, recorded_at, actor_id, device_id, seq)
      VALUES ('E_R1', 'tenant-a', 'branch-1', 'hub', 'branch-1', 'HubRestored', 1, ?, 1, 1, NULL, 'hub', 900001)`).run(JSON.stringify(restored(false)));
    expect(await row('owner_sync_reset')).toMatchObject({ level: 'amber', detail: 'owner sync reset due after the restore' });
    hub.deps.db.prepare(`INSERT INTO events (event_id, tenant_id, branch_id, stream_type, stream_id, event_type, schema_version, payload, occurred_at, recorded_at, actor_id, device_id, seq)
      VALUES ('E_O1', 'tenant-a', 'branch-1', 'hub', 'branch-1', 'OwnerSyncReset', 1, '{}', 2, 2, NULL, 'hub', 900002)`).run();
    expect((await row('owner_sync_reset')).level).toBe('green');
    hub.deps.db.prepare(`INSERT INTO events (event_id, tenant_id, branch_id, stream_type, stream_id, event_type, schema_version, payload, occurred_at, recorded_at, actor_id, device_id, seq)
      VALUES ('E_R2', 'tenant-a', 'branch-1', 'hub', 'branch-1', 'HubRestored', 1, ?, 3, 3, NULL, 'hub', 900003)`).run(JSON.stringify(restored(true)));
    expect((await row('owner_sync_reset')).level).toBe('green');
    hub.deps.db.prepare(`INSERT INTO events (event_id, tenant_id, branch_id, stream_type, stream_id, event_type, schema_version, payload, occurred_at, recorded_at, actor_id, device_id, seq)
      VALUES ('E_C1', 'tenant-a', 'branch-1', 'hub', 'branch-1', 'RestoreConfirmed', 1, '{}', 4, 4, 'S_MGR', 'D1', 900004)`).run();
    expect((await row('owner_sync_reset')).level).toBe('amber');
  });
});

describe('[10 v0.22 BR-32, A24-P] backup_volume shows the total size of the old data folders', () => {
  it('data / data-* folders other than the live one are summed (recursively); the level stays the volume\'s; none → "none"', async () => {
    const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const home = mkdtempSync(join(tmpdir(), 'pos-br32-'));
    cleanups.push(() => rmSync(home, { recursive: true, force: true }));
    const host = new FakeHost({ ipv4: ['192.168.10.2'], checks: [{ id: 'backup_volume', level: 'green', detail: 'E:\\' }] });
    const hub: TestHub = await createTestHub({ provisioned: true, host });
    cleanups.push(() => hub.close());
    const live = join(home, 'data-01LIVE');
    const config = { ...hub.deps.config, data_dir: live };
    const checks = createHostChecks({ host, config, db: hub.deps.db, clock: hub.deps.clock, log: { error: () => undefined }, home });
    const volume = async (): Promise<HostCheck> => (await checks.run()).find((r) => r.id === 'backup_volume')!;

    mkdirSync(live);
    writeFileSync(join(live, 'hub.sqlite'), Buffer.alloc(9_000_000)); // the live set never counts
    expect(await volume()).toEqual({ id: 'backup_volume', level: 'green', detail: 'E:\\; old data folders: none' });

    mkdirSync(join(home, 'data'));
    writeFileSync(join(home, 'data', 'hub.sqlite'), Buffer.alloc(1_048_576));
    mkdirSync(join(home, 'data-01OLD', 'apk'), { recursive: true });
    writeFileSync(join(home, 'data-01OLD', 'hub.sqlite-wal'), Buffer.alloc(524_288));
    writeFileSync(join(home, 'data-01OLD', 'apk', 'a.apk'), Buffer.alloc(524_288));
    writeFileSync(join(home, 'data-notes.txt'), 'not a folder');
    mkdirSync(join(home, 'backups'));
    writeFileSync(join(home, 'backups', 'x.enc'), Buffer.alloc(5_000_000)); // not a data folder
    expect(await volume()).toEqual({ id: 'backup_volume', level: 'green', detail: 'E:\\; old data folders: 2, 2.0 MB' });

    host.checks = [{ id: 'backup_volume', level: 'amber', detail: 'POSBACKUP USB drive not found' }];
    expect(await volume()).toEqual({ id: 'backup_volume', level: 'amber', detail: 'POSBACKUP USB drive not found; old data folders: 2, 2.0 MB' });
  });
});
