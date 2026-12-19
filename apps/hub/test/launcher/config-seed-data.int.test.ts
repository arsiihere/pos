/// <reference types="node" />
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import { boot } from '../../src/lib/boot';
import { seedConfig, type ConfigCtx } from '../../src/launcher/config';
import { confirmRestoreDrafts } from '../../src/restore/confirm';
import type { ConfirmInput } from '../../src/restore/confirm-rules';
import { clearRestoreHold, heldRestore } from '../../src/restore/hold';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { unreachableOwnerCloud } from '../helpers/stub-owner-cloud';
import { quiet, readService } from '../restore/fake-service';
import { cleanupPcs, keyFile, liveDir, makePair, newLedger, provisionedPc, restore, sell, serviceState, WALL, type Pc } from '../restore/pc';

vi.setConfig({ testTimeout: 180_000 });

// 10 v0.22 §13.4 BR-28 (R1-13): the seed never points at an older folder. config.json missing / empty and a `data*`
// folder other than `<home>/data` on the PC → no seed, `config_missing_with_data` (install exits 2, RB-7 §8 is the way
// back). The reviewer's run: a restored hub sells 10 003 …; its config is lost; a reseed used to set data_dir = data/
// and the re-registered hub sold 4, 5 again.

afterEach(() => {
  clearRestoreHold();
  cleanupPcs();
});

const NONE: ConfirmInput = { highest_sale_on_paper: null, highest_credit_on_paper: null, none_found_confirmed: true, old_backup_confirmed: true, confirm_large: false };

async function confirmOn(pc: Pc): Promise<void> {
  const h = await boot({
    configPath: pc.configPath,
    wallNow: () => WALL,
    monoNow: () => 0,
    host: new FakeHost(),
    configClient: stubConfigCloud(),
    cloudClient: offlineCloud(),
    ownerSyncClient: unreachableOwnerCloud(),
    logStream: quiet(),
    requestRestart: () => undefined,
  });
  try {
    h.deps.writer.run((tx) => {
      const { drafts } = confirmRestoreDrafts({ tx, held: heldRestore(), input: NONE, by: 'S_MGR', device_id: 'hub', clock: { hub_now: tx.clock.branchNow(), os_now: WALL, clock_ok_at: null }, record: { home: pc.home, host: new FakeHost() } });
      tx.append(drafts);
      tx.onCommit(clearRestoreHold);
    });
  } finally {
    await h.stop();
  }
}

const ctxOf = (pc: Pc): ConfigCtx => ({ home: pc.home, configPath: pc.configPath, host: new FakeHost(), now: () => WALL, log: () => undefined, write: () => undefined });

describe('[10 BR-28] no seed over a PC with another data folder', () => {
  it('the reviewer\'s run: restored hub sells 60 007 / 60 008 (v0.23 BR-34), config lost → the seed refuses, data/ is never used again, no 4 or 5', async () => {
    const ledger = newLedger();
    const pc = await provisionedPc();
    expect(await sell(pc, ledger, 3)).toEqual([1, 2, 3]);
    const pair = await makePair(pc, join(pc.root, 'stick'));
    const r = restore(pc, [pair.db, pair.config, '--key-file', keyFile(pc, pc.key)], { answers: ['OLD HUB IS OFF'] });
    expect(r.status, r.out).toBe(0);
    expect(liveDir(pc)).not.toBe(join(pc.home, 'data'));
    await confirmOn(pc);
    expect(await sell(pc, ledger, 2)).toEqual([60_007, 60_008]); // 10 v0.22 BR-18: jump 10 000 + 4 × 1 minute; v0.23 BR-34: offline + 50 000

    rmSync(pc.configPath); // lost
    expect(() => seedConfig(ctxOf(pc), { maintenance_hour: 4 }, '1.0.0')).toThrow(/^config_missing_with_data: .*data-/);
    expect(existsSync(pc.configPath)).toBe(false);
    // no config → no hub boots on data/, so no number is sold there again
    await expect(sell(pc, ledger, 2)).rejects.toThrow();
    expect(ledger.sold.map((s) => s.number)).toEqual([1, 2, 3, 60_007, 60_008]);
    expect(ledger.repeats()).toEqual([]);
  });

  it('0 bytes counts as missing; any data* folder (data-<id>, data-<id>.tmp, data.old) refuses; data/ alone or a plain file seeds', async () => {
    for (const other of ['data-01JABC', 'data-01JABC.tmp', 'data.old']) {
      const pc = await provisionedPc();
      mkdirSync(join(pc.home, other));
      rmSync(pc.configPath);
      expect(() => seedConfig(ctxOf(pc), {}, '1.0.0'), other).toThrow(/config_missing_with_data/);
      expect(existsSync(pc.configPath), other).toBe(false);
    }
    const empty = await provisionedPc();
    mkdirSync(join(empty.home, 'data-01JABC'));
    const { writeFileSync } = await import('node:fs');
    writeFileSync(empty.configPath, '');
    expect(() => seedConfig(ctxOf(empty), {}, '1.0.0')).toThrow(/config_missing_with_data/);
    expect(readdirSync(empty.home)).not.toContain('config.json.bad');

    const only = await provisionedPc();
    rmSync(only.configPath);
    writeFileSync(join(only.home, 'data-notes.txt'), 'x');
    expect(seedConfig(ctxOf(only), {}, '1.0.0')).toBe('seeded');
  });
});

// 10 v0.23 BR-36 (review R2-5, X2): the way back BR-28 names works. `use-folder` with config.json missing or empty takes
// branch, keys and settings from the decrypted pair config (as a pair restore does), writes the config (A9a) with
// data_dir = the chosen folder and goes on as BR-7 (held; Confirm with the paper numbers).
describe('[10 BR-36] use-folder without a config: the way back from config_missing_with_data', () => {
  it('the seed\'s message names the command', async () => {
    const pc = await provisionedPc();
    mkdirSync(join(pc.home, 'data-01JABC'));
    rmSync(pc.configPath);
    expect(() => seedConfig(ctxOf(pc), {}, '1.0.0')).toThrow(/RB-7 §8: pos-hub support use-folder <data folder> <db\.enc> <config\.enc>/);
  });

  it.each(['missing', 'empty'])('X2, config %s: the seed refuses → use-folder on the restored folder → a running hub on it, held; Confirm → no lower number, no repeat', async (how) => {
    const ledger = newLedger();
    const pc = await provisionedPc();
    expect(await sell(pc, ledger, 3)).toEqual([1, 2, 3]);
    const pair = await makePair(pc, join(pc.root, 'stick'));
    expect(restore(pc, [pair.db, pair.config, '--key-file', keyFile(pc, pc.key)], { answers: ['OLD HUB IS OFF'] }).status).toBe(0);
    const restored = liveDir(pc);
    const before = JSON.parse(readFileSync(pc.configPath, 'utf8')) as Record<string, unknown>;
    await confirmOn(pc);
    const sold = await sell(pc, ledger, 2);
    expect(sold).not.toBe('held');

    if (how === 'missing') rmSync(pc.configPath);
    else writeFileSync(pc.configPath, '');
    expect(() => seedConfig(ctxOf(pc), { maintenance_hour: 4 }, '1.0.0')).toThrow(/config_missing_with_data/);

    const r = restore(pc, ['support', 'use-folder', restored, pair.db, pair.config, '--key-file', keyFile(pc, pc.key)]);
    expect([r.status, r.result?.msg], r.out).toEqual([0, 'support_use_folder_done']);
    const cfg = JSON.parse(readFileSync(pc.configPath, 'utf8')) as Record<string, unknown>;
    expect(cfg).toMatchObject({ data_dir: restored, provisioned: before.provisioned, backup_encryption_key: pc.key.toString('base64'), advertised_host: before.advertised_host });
    expect(serviceState(pc)).toBe('running');
    expect(readService(pc.home).boots.at(-1)).toEqual({ ok: true, data_dir: restored });
    expect(await sell(pc, ledger, 1)).toBe('held'); // BR-7: always held
    await confirmOn(pc);
    const after = await sell(pc, ledger, 2);
    expect(after).not.toBe('held');
    expect((after as number[])[0]).toBeGreaterThan(Math.max(...(sold as number[])));
    expect(ledger.repeats()).toEqual([]);
  });
});
