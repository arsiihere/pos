/// <reference types="node" />
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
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
import { quiet } from '../restore/fake-service';
import { cleanupPcs, keyFile, liveDir, makePair, newLedger, provisionedPc, restore, sell, WALL, type Pc } from '../restore/pc';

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
