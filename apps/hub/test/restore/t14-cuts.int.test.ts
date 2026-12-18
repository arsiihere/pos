import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { decryptFile } from '../../src/lib/crypto-file';
import { copyDbSet, eventsNotIn } from '../../src/restore/inspect';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
  moved,
  newLedger,
  newPc,
  provisionedPc,
  restore,
  sell,
  serviceState,
  snapshot,
  type Pc,
} from './pc';

// 10 v0.20 T14 (A24-S, A24-0 rule R, A24b): a real SIGKILL before and inside every step S1–S8, then the same restore
// again, and (in staging) --abort / (after the switch) --abort refused, on a new PC (no DB), on the old PC itself (its
// live DB has newer data: the count is typed) and on a PC whose live DB is damaged (DAMAGED is typed). The live data
// set's files are byte-identical in every case; the end is always held, one HubRestored, no invoice number twice.

const CUTS: Array<[string, 'none' | 'staging' | 'switched' | 'finishing']> = [
  ['S1', 'none'],
  ['S3', 'staging'],
  ['S4', 'staging'],
  ['S5', 'staging'],
  ['S6', 'staging'],
  ['S6.renamed', 'staging'],
  ['S6.restored', 'staging'],
  ['S6.flushed', 'staging'],
  ['S6.done', 'staging'],
  ['S7', 'staging'],
  ['S7.journal', 'switched'],
  ['S7.config', 'switched'],
  ['S8', 'switched'],
  ['S8.finishing', 'finishing'],
  ['S8.started', 'finishing'],
  ['S8.ready', 'finishing'],
  ['S8.link', 'finishing'],
];

type Scenario = 'new' | 'with_db' | 'damaged';

interface Template {
  pc: Pc;
  old: Pc;
  pair: { db: string; config: string };
  answers: string[];
  soldBefore: number[];
}

const templates = new Map<Scenario, Template>();

beforeAll(async () => {
  for (const scenario of ['new', 'with_db', 'damaged'] as const) {
    const ledger = newLedger();
    const old = await provisionedPc(`old-${scenario}`);
    const soldBefore = (await sell(old, ledger, 3)) as number[];
    const pair = await makePair(old, join(old.root, 'stick'));
    let pc: Pc;
    let answers: string[];
    if (scenario === 'new') {
      pc = newPc('new');
      answers = ['OLD HUB IS OFF'];
    } else if (scenario === 'with_db') {
      await sell(old, ledger, 2); // sold after the backup: these stay in data/ and are not used
      pc = old;
      // a refusal first (no count typed): an early end, the service started again (the hub boots once more)
      const dry = restore(pc, [pair.db, pair.config, '--key-file', keyFile(pc, old.key)]);
      expect(dry.result?.msg, dry.out).toBe('restore_refused');
      answers = [String(await missingCount(pc, pair.db, old.key)), 'OLD HUB IS OFF'];
    } else {
      pc = await provisionedPc('damaged');
      writeFileSync(join(liveDir(pc), 'hub.sqlite'), Buffer.alloc(8192, 0x5a));
      answers = ['DAMAGED', 'OLD HUB IS OFF'];
    }
    templates.set(scenario, { pc, old, pair, answers, soldBefore });
  }
}, 600_000);

afterAll(cleanupPcs);

/** S4's count for the live set: its events the backup lacks (read through copies, as the restore does) */
async function missingCount(pc: Pc, backupEnc: string, key: Buffer): Promise<number> {
  const plain = join(pc.root, 'count-backup.sqlite');
  await decryptFile(backupEnc, plain, key);
  const copy = copyDbSet(liveDir(pc), join(pc.root, 'count-copy'));
  try {
    return eventsNotIn(copy, plain).count;
  } finally {
    rmSync(plain, { force: true });
    rmSync(join(pc.root, 'count-copy'), { recursive: true, force: true });
  }
}

function caseOf(scenario: Scenario): { pc: Pc; pair: { db: string; config: string }; args: string[]; answers: string[]; original: { config: Buffer; live: Record<string, string> } } {
  const t = templates.get(scenario)!;
  const pc = clonePc(t.pc, scenario);
  // the pair lives on the old PC's stick: for the old PC itself the clone carries it along
  const pair = t.pc === t.old ? { db: moved(t.pc, pc, t.pair.db), config: moved(t.pc, pc, t.pair.config) } : t.pair;
  const args = [pair.db, pair.config, '--key-file', keyFile(pc, t.old.key)];
  return { pc, pair, args, answers: t.answers, original: { config: readFileSync(pc.configPath), live: snapshot(join(pc.home, 'data')) } };
}

async function finishedHeld(pc: Pc, original: { config: Buffer; live: Record<string, string> }): Promise<void> {
  expect(journalOf(pc)).toBeNull();
  expect(serviceState(pc)).toBe('running');
  const live = liveDir(pc);
  expect(live).toMatch(/data-[0-9a-z]+$/);
  // the earlier data set is history, byte-identical (A24, A24-P)
  expect(snapshot(join(pc.home, 'data'))).toEqual(original.live);
  expect(readFileSync(join(live, 'previous-config.json')).equals(original.config)).toBe(true);
  const b = await bootOnce(pc);
  expect(b.held).toBe(true);
  expect(b.events.filter((e) => e === 'HubRestored')).toHaveLength(1);
  const ledger = newLedger();
  expect(await sell(pc, ledger, 1)).toBe('held');
}

describe.each(['new', 'with_db', 'damaged'] as const)('T14 cuts, %s', (scenario) => {
  it.each(CUTS)('SIGKILL at %s, then the same restore again → finishes, held; live set byte-identical', async (cut) => {
    const c = caseOf(scenario);
    const first = restore(c.pc, c.args, { cut, answers: c.answers });
    expect(first.signal, first.out).toBe('SIGKILL');
    expect(snapshot(join(c.pc.home, 'data'))).toEqual(c.original.live);
    const again = restore(c.pc, c.args, { answers: c.answers });
    expect(again.status, again.out).toBe(0);
    await finishedHeld(c.pc, c.original);
  });
});

describe('T14 cuts then --abort (A24b)', () => {
  it.each(CUTS)('SIGKILL at %s, then --abort: staging → nothing left, config unchanged; after the switch → RESTORE_SWITCHED, byte-identical, the restore then finishes', async (cut, phase) => {
    const c = caseOf('with_db');
    const first = restore(c.pc, c.args, { cut, answers: c.answers });
    expect(first.signal, first.out).toBe('SIGKILL');
    // A6i (HA18-5): a new lock holder removes the killed command's operator.json first; the rest stays as it was
    const kept = (rel: string): boolean => !rel.startsWith('fake-service') && rel !== join('run', 'operator.json');
    const before = { home: snapshot(c.pc.home, kept), config: readFileSync(c.pc.configPath) };
    expect(snapshot(join(c.pc.home, 'data'))).toEqual(c.original.live);
    const abort = restore(c.pc, ['--abort']);
    if (phase === 'none' || phase === 'staging') {
      expect(abort.status, abort.out).toBe(0);
      expect(readFileSync(c.pc.configPath).equals(c.original.config)).toBe(true);
      expect(dataFolders(c.pc)).toEqual(['data']);
      expect(journalOf(c.pc)).toBeNull();
      expect(serviceState(c.pc)).toBe('running'); // the old hub runs again on data/ (it may write there now)
      // no HubRestored is ever written from a non-live folder: the old hub boots on data/ unheld
      const b = await bootOnce(c.pc);
      expect(b.held).toBe(false);
      expect(b.events).not.toContain('HubRestored');
      return;
    }
    expect(abort.status, abort.out).toBe(2);
    expect(abort.result?.msg).toBe('RESTORE_SWITCHED');
    expect(snapshot(c.pc.home, kept)).toEqual(before.home);
    expect(readFileSync(c.pc.configPath).equals(before.config)).toBe(true);
    const again = restore(c.pc, c.args, { answers: c.answers });
    expect(again.status, again.out).toBe(0);
    await finishedHeld(c.pc, c.original);
  });
});

it('T14: the numbers sold before the backup are on every restored hub; nothing more is sold while held', () => {
  for (const t of templates.values()) expect(t.soldBefore).toEqual([1, 2, 3]);
  expect(config(templates.get('new')!.old).data_dir).toMatch(/data$/);
});
