import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 180_000 });
import { FakeHost } from '../../src/host/fake';
import { boot } from '../../src/lib/boot';
import { confirmRestoreDrafts } from '../../src/restore/confirm';
import type { ConfirmInput } from '../../src/restore/confirm-rules';
import { clearRestoreHold, heldRestore } from '../../src/restore/hold';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { unreachableOwnerCloud } from '../helpers/stub-owner-cloud';
import { quiet } from './fake-service';
import { bootOnce, cleanupPcs, keyFile, liveDir, makePair, missingCount, newLedger, newPc, provisionedPc, restore, sell, WALL, type Pc } from './pc';

// 10 v0.20 T15r on real restores (10a's CLI, A24c's first boot, A24d's boot read): Confirm writes the floors from the
// restored DB and S4's `prior`; every number any PC sold goes into one ledger and none repeats.

afterEach(() => {
  clearRestoreHold();
  cleanupPcs();
});

const pairArgs = (pc: Pc, pair: { db: string; config: string }, key: Buffer): string[] => [pair.db, pair.config, '--key-file', keyFile(pc, key)];
/** offline, no clock-ok: "none found" needs the second confirmation too (HA17-6) */
const NONE: ConfirmInput = { highest_sale_on_paper: null, highest_credit_on_paper: null, none_found_confirmed: true, old_backup_confirmed: true, confirm_large: false };

/** a real boot of the PC's hub, the Confirm's transaction (as ConfirmRestore runs it), stop; the result */
async function confirmOn(pc: Pc, input: ConfirmInput = NONE, wall = WALL): Promise<{ floors: { sale: number; credit: number }; jump: number }> {
  const h = await boot({
    configPath: pc.configPath,
    wallNow: () => wall,
    monoNow: () => 0,
    host: new FakeHost(),
    configClient: stubConfigCloud(),
    cloudClient: offlineCloud(),
    ownerSyncClient: unreachableOwnerCloud(),
    logStream: quiet(),
    requestRestart: () => undefined,
  });
  try {
    return h.deps.writer.run((tx) => {
      const { drafts, result } = confirmRestoreDrafts({ tx, held: heldRestore(), input, by: 'S_MGR', device_id: 'hub', clock: { hub_now: tx.clock.branchNow(), os_now: wall, clock_ok_at: null }, record: { home: pc.home, host: new FakeHost() } });
      tx.append(drafts);
      tx.onCommit(clearRestoreHold);
      return result;
    }).result;
  } finally {
    await h.stop();
  }
}

describe('[10 T15r] Confirm after a real pair restore', () => {
  it('the old hub sold past its backup and died; the pair restored on a new PC → held → Confirm "none found" → next above every lost number', async () => {
    const ledger = newLedger();
    const old = await provisionedPc();
    await sell(old, ledger, 3);
    const pair = await makePair(old, join(old.root, 'stick'));
    await sell(old, ledger, 40); // 4 … 43: lost with the old disk
    const pc = newPc();
    expect(restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] }).status).toBe(0);
    expect((await bootOnce(pc)).held).toBe(true);
    expect(await sell(pc, ledger, 1)).toBe('held');
    const r = await confirmOn(pc);
    expect(r).toMatchObject({ jump: 10_004, floors: { sale: 3 + 10_003 } }); // BR-18: the Confirm is 1 minute (rounded up) after the backup's newest event
    expect((await bootOnce(pc)).held).toBe(false); // the next boot reads it confirmed
    expect(await sell(pc, ledger, 3)).toEqual([10_007, 10_008, 10_009]);
    expect(ledger.repeats()).toEqual([]);
  });

  it('the same backup restored twice on the PC with "none found": S4\'s prior carries the first restore\'s sales and floor → numbers stay unique', async () => {
    const ledger = newLedger();
    const old = await provisionedPc();
    await sell(old, ledger, 3);
    const pair = await makePair(old, join(old.root, 'stick'));
    const pc = newPc();
    expect(restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] }).status).toBe(0);
    await confirmOn(pc);
    expect(await sell(pc, ledger, 2)).toEqual([10_007, 10_008]);
    const count = String(await missingCount(pc, pair.db, old.key));
    const again = restore(pc, pairArgs(pc, pair, old.key), { answers: [count, 'OLD HUB IS OFF'] });
    expect(again.status, again.out).toBe(0);
    expect((await bootOnce(pc)).held).toBe(true);
    const r = await confirmOn(pc);
    expect(r.floors.sale).toBe(10_008 + 10_003);
    expect(await sell(pc, ledger, 1)).toEqual([20_012]);
    expect(ledger.repeats()).toEqual([]);
  });

  it('v0.22 BR-18, review R1-2 (a): the first restored folder damaged, the same pair restored again on this PC, "none found" → the PC restore record keeps numbers unique', async () => {
    const ledger = newLedger();
    const old = await provisionedPc();
    await sell(old, ledger, 3);
    const pair = await makePair(old, join(old.root, 'stick'));
    const pc = newPc();
    expect(restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] }).status).toBe(0);
    const first = await confirmOn(pc);
    expect(first.floors.sale).toBe(3 + 10_003);
    expect(await sell(pc, ledger, 3)).toEqual([10_007, 10_008, 10_009]);
    // the record lives in <home>, outside every data folder: it survives the switch to data-<id> and the damage
    const firstDir = liveDir(pc);
    expect(firstDir).not.toBe(join(pc.home, 'data'));
    expect(JSON.parse(readFileSync(join(pc.home, 'restores.json'), 'utf8'))).toMatchObject([{ floors: { sale: 10_006 } }]);
    expect(existsSync(join(firstDir, 'restores.json'))).toBe(false);
    writeFileSync(join(firstDir, 'hub.sqlite'), Buffer.alloc(8_192, 7)); // damaged: S4 cannot read it (prior.unread)
    rmSync(join(firstDir, 'hub.sqlite-wal'), { force: true });
    const again = restore(pc, pairArgs(pc, pair, old.key), { answers: ['DAMAGED', 'OLD HUB IS OFF'] });
    expect(again.status, again.out).toBe(0);
    expect(liveDir(pc)).not.toBe(firstDir);
    expect((await bootOnce(pc)).held).toBe(true);
    const r = await confirmOn(pc);
    expect(r.floors.sale).toBe(10_006 + 10_003);
    expect(await sell(pc, ledger, 3)).toEqual([20_010, 20_011, 20_012]);
    expect(ledger.repeats()).toEqual([]);
  });

  it.each([60, 24 * 60, 2_600])(
    'v0.22 BR-18, review R1-2 (b): the first restored PC lost, the same pair restored on another PC %i min later, "none found" → the jump by the minutes keeps numbers unique',
    async (minutes) => {
      const ledger = newLedger();
      const old = await provisionedPc();
      await sell(old, ledger, 3);
      const pair = await makePair(old, join(old.root, 'stick'));
      const pc1 = newPc('pc1');
      expect(restore(pc1, pairArgs(pc1, pair, old.key), { answers: ['OLD HUB IS OFF'] }).status).toBe(0);
      await confirmOn(pc1);
      // the first restored hub sells 3 a minute (under BR-18's 4), then its PC is lost with its restores.json
      const first = await sell(pc1, ledger, 3 * minutes > 300 ? 300 : 3 * minutes);
      expect(first).not.toBe('held');
      const pc2 = newPc('pc2');
      expect(restore(pc2, pairArgs(pc2, pair, old.key), { answers: ['OLD HUB IS OFF'] }).status).toBe(0);
      const later = WALL + minutes * 60_000;
      await confirmOn(pc2, NONE, later);
      expect(await sell(pc2, ledger, 3, later)).not.toBe('held');
      expect(ledger.repeats()).toEqual([]);
    },
  );
});
