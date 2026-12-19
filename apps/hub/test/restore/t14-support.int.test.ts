import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 180_000 });
import { openDb } from '../../src/db/connection';
import { FakeHost } from '../../src/host/fake';
import { boot } from '../../src/lib/boot';
import { confirmRestoreDrafts } from '../../src/restore/confirm';
import type { ConfirmInput } from '../../src/restore/confirm-rules';
import { clearRestoreHold, heldRestore } from '../../src/restore/hold';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { unreachableOwnerCloud } from '../helpers/stub-owner-cloud';
import { quiet, readService } from './fake-service';
import {
  bootOnce,
  cleanupPcs,
  clonePc,
  config,
  dataFolders,
  journalOf,
  keyFile,
  liveDir,
  makePair,
  missingCount,
  newLedger,
  provisionedPc,
  restore,
  sell,
  serviceState,
  snapshot,
  WALL,
  type Pc,
} from './pc';

// 10 v0.21 BR-7 (A24f, HA11-6, HA13-4; T14 row "RB-7's support step from a `switched` journal"): the developer-only
// `pos-hub support use-folder <dir> <db.enc> <config.enc>` — operator lock, key prompted, `prior` from every data
// folder of the PC and the decrypted pair, `restored.json { hold: true }` into <dir>, `data_dir` switched through A9a,
// a leftover `upgrade.json` (going_back) and restore journal removed last, the service started. Always held.

afterEach(() => {
  clearRestoreHold();
  cleanupPcs();
});

const pairArgs = (pc: Pc, pair: { db: string; config: string }, key: Buffer): string[] => [pair.db, pair.config, '--key-file', keyFile(pc, key)];
const support = (pc: Pc, dir: string, pair: { db: string; config: string }, key: Buffer) => restore(pc, ['support', 'use-folder', dir, ...pairArgs(pc, pair, key)]);
const noService = (rel: string): boolean => !rel.startsWith('fake-service') && rel !== join('run', 'operator.json') && rel !== join('run', 'operator.lock');
/** offline, no clock-ok: "none found" with its second confirmation (HA17-6) */
const NONE: ConfirmInput = { highest_sale_on_paper: null, highest_credit_on_paper: null, none_found_confirmed: true, old_backup_confirmed: true, confirm_large: false };

async function confirmOn(pc: Pc, input: ConfirmInput = NONE): Promise<{ floors: { sale: number; credit: number }; jump: number }> {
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
    return h.deps.writer.run((tx) => {
      const { drafts, result } = confirmRestoreDrafts({ tx, held: heldRestore(), input, by: 'S_MGR', device_id: 'hub', clock: { hub_now: tx.clock.branchNow(), os_now: WALL, clock_ok_at: null }, record: { home: pc.home, host: new FakeHost() } });
      tx.append(drafts);
      tx.onCommit(clearRestoreHold);
      return result;
    }).result;
  } finally {
    await h.stop();
  }
}

function maxSeq(dir: string): number {
  const db = openDb(join(dir, 'hub.sqlite'));
  try {
    return db.prepare('SELECT MAX(seq) FROM events').pluck().get() as number;
  } finally {
    db.close();
  }
}

function hubRestoredOf(dir: string): Record<string, unknown> {
  const db = openDb(join(dir, 'hub.sqlite'));
  try {
    const payload = db.prepare(`SELECT payload FROM events WHERE event_type = 'HubRestored' ORDER BY seq DESC LIMIT 1`).pluck().get() as string;
    return JSON.parse(payload) as Record<string, unknown>;
  } finally {
    db.close();
  }
}

describe('[10 BR-7, T14] pos-hub support use-folder', () => {
  it('from a switched journal (and a going_back upgrade.json) → the hub starts on the chosen folder, held; Confirm → numbers above every folder and the pair, no repeats', async () => {
    const ledger = newLedger();
    const old = await provisionedPc();
    await sell(old, ledger, 3); // 1 … 3
    const pair = await makePair(old, join(old.root, 'stick'));
    await sell(old, ledger, 2); // 4, 5: only in data/
    const count = String(await missingCount(old, pair.db, old.key));
    restore(old, pairArgs(old, pair, old.key), { cut: 'S8', answers: [count, 'OLD HUB IS OFF'] });
    expect(journalOf(old)?.phase).toBe('switched');
    const staged = liveDir(old);
    const chosen = join(old.home, 'data');
    expect(staged).not.toBe(chosen);
    writeFileSync(join(old.home, 'run', 'upgrade.json'), JSON.stringify({ phase: 'going_back', from: '1.0.1', to: '1.0.0' }));
    const before = config(old);

    const r = support(old, chosen, pair, old.key);
    expect(r.status, r.out).toBe(0);
    expect(r.result?.msg).toBe('support_use_folder_done');
    expect(config(old)).toEqual({ ...before, data_dir: chosen }); // only data_dir changes
    expect(journalOf(old)).toBeNull();
    expect(existsSync(join(old.home, 'run', 'upgrade.json'))).toBe(false);
    expect(serviceState(old)).toBe('running');
    expect(readService(old.home).boots.at(-1)).toMatchObject({ ok: true, data_dir: chosen });
    expect(existsSync(staged)).toBe(true); // the restored folder stays as history (A24-P)
    expect(dataFolders(old).some((n) => n.startsWith('support'))).toBe(false);
    expect(snapshot(old.home, (rel) => rel.endsWith('.sqlite') && !rel.startsWith('data'))).toEqual({}); // no plaintext left

    const hr = hubRestoredOf(chosen);
    expect(hr).toMatchObject({ source: 'pair', hold: true });
    expect((hr.prior as { sale: { max: number } }).sale.max).toBe(5);
    expect((await bootOnce(old)).held).toBe(true);
    expect(await sell(old, ledger, 1)).toBe('held');
    const c = await confirmOn(old);
    expect(c.floors.sale).toBe(5 + 60_003); // BR-18: jump 10 000 + 4 × 1 minute; v0.23 BR-34: offline + 50 000
    const next = await sell(old, ledger, 2);
    expect(next).toEqual([60_009, 60_010]);
    expect(ledger.repeats()).toEqual([]);
  });

  it('prior reads every data folder of the PC and the decrypted pair: the chosen folder is the lowest → Confirm still goes above them all', async () => {
    const ledger = newLedger();
    const old = await provisionedPc();
    await sell(old, ledger, 3); // 1 … 3
    const pc = clonePc(old, 'support'); // its data/ stops at 3
    await sell(old, ledger, 2); // 4, 5
    const pair = await makePair(old, join(old.root, 'stick')); // the pair holds 5
    await sell(old, ledger, 2); // 6, 7
    cpSync(join(old.home, 'data'), join(pc.home, 'data-older'), { recursive: true }); // another folder of the branch: 7
    const folderMax = maxSeq(join(pc.home, 'data'));
    const r = support(pc, join(pc.home, 'data'), pair, old.key);
    expect(r.status, r.out).toBe(0);
    expect(liveDir(pc)).toBe(join(pc.home, 'data'));
    const hr = hubRestoredOf(join(pc.home, 'data'));
    expect(hr).toMatchObject({ hold: true, restored_max_seq: folderMax }); // the folder's own MAX(seq), not the pair's
    expect((hr.prior as { sale: { max: number } }).sale.max).toBe(7);
    const c = await confirmOn(pc);
    expect(c.floors.sale).toBe(7 + 60_003);
    expect(await sell(pc, ledger, 1)).toEqual([60_011]);
    expect(ledger.repeats()).toEqual([]);
  });

  it('refusals write nothing: a wrong key, a folder that is not a data folder of this PC, a usage error', async () => {
    const old = await provisionedPc();
    await sell(old, newLedger(), 2);
    const pair = await makePair(old, join(old.root, 'stick'));
    const before = snapshot(old.home, noService);
    const cfg = readFileSync(old.configPath);
    const wrong = support(old, join(old.home, 'data'), pair, Buffer.alloc(32, 7));
    expect([wrong.status, wrong.result?.msg]).toEqual([2, 'restore_backup_unreadable']);
    const outside = support(old, join(old.root, 'stick'), pair, old.key);
    expect([outside.status, outside.result?.msg]).toEqual([2, 'support_not_a_data_folder']);
    const usage = restore(old, ['support', 'use-folder', join(old.home, 'data')]);
    expect([usage.status, usage.result?.msg]).toEqual([2, 'usage']);
    expect(snapshot(old.home, noService)).toEqual(before);
    expect(readFileSync(old.configPath).equals(cfg)).toBe(true);
    expect(serviceState(old)).toBe('stopped');
  });
});
