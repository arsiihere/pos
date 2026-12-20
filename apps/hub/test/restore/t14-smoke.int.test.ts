import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { bootOnce, cleanupPcs, config, journalOf, keyFile, liveDir, makePair, newLedger, newPc, provisionedPc, restore, sell, serviceState } from './pc';

afterEach(cleanupPcs);

it('smoke: new PC, pair restore → switched to data-<id>, the hub starts held, no number sold twice', async () => {
  const ledger = newLedger();
  const old = await provisionedPc();
  expect(await sell(old, ledger, 3)).toEqual([1, 2, 3]);
  const pair = await makePair(old, join(old.root, 'stick'));
  const pc = newPc();
  const r = restore(pc, [pair.db, pair.config, '--key-file', keyFile(pc, old.key)], { answers: ['OLD HUB IS OFF'] });
  expect(r.out).toContain('"msg":"restored"');
  expect(r.status).toBe(0);
  expect(liveDir(pc)).toMatch(/data-[0-9a-z]+$/);
  expect(config(pc).provisioned).toMatchObject({ branch_id: 'branch-1' });
  expect(journalOf(pc)).toBeNull();
  expect(serviceState(pc)).toBe('running');
  expect(r.out).toContain('http://localhost:3000/admin/bootstrap#t=');
  const b = await bootOnce(pc);
  expect(b.held).toBe(true);
  expect(b.events.filter((e) => e === 'HubRestored')).toHaveLength(1);
  expect(await sell(pc, ledger, 1)).toBe('held');
  expect(ledger.repeats()).toEqual([]);
});
