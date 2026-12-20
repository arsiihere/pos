import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { isRestoreHeld } from '../../src/billing/restore-hold';
import { HOLD_CONFIRMED_SQL, HOLD_RESTORED_SQL } from '../../src/restore/first-boot';
import { clearRestoreHold, heldRestore, loadRestoreHold } from '../../src/restore/hold';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { appendHub, hubRestored } from './t15r';

// 10 v0.20 A24d, HA16-8, T15r: the hold is read once at boot from stream `hub` through an index (query plan asserted)
// and kept in memory: 05's flag and the held HubRestored's backup_at / prior for the banner and Confirm.

const hubs: TestHub[] = [];
afterEach(async () => {
  clearRestoreHold();
  for (const h of hubs.splice(0)) await h.close();
});

function plan(db: Database.Database, sql: string, ...args: unknown[]): string[] {
  return (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args) as Array<{ detail: string }>).map((r) => r.detail);
}

describe('[10 A24d HA16-8 T15r] the hold read: once, from stream hub, through an index, kept in memory', () => {
  it('both statements are index lookups on events_stream (stream_type, stream_id[, seq]); no scan, no temp b-tree', async () => {
    const h = await createTestHub();
    hubs.push(h);
    const a = plan(h.deps.db, HOLD_RESTORED_SQL, 'branch-1');
    const b = plan(h.deps.db, HOLD_CONFIRMED_SQL, 'branch-1', 1);
    expect(a).toEqual(['SEARCH events USING INDEX events_stream (stream_type=? AND stream_id=?)']);
    expect(b).toEqual(['SEARCH events USING INDEX events_stream (stream_type=? AND stream_id=? AND seq>?)']);
  });

  it('held → 05 flag on, backup_at and prior in memory; a later RestoreConfirmed appended behind its back is not re-read', async () => {
    const h = await createTestHub();
    hubs.push(h);
    expect(loadRestoreHold(h.deps.db, 'branch-1')).toBeNull();
    expect(isRestoreHeld()).toBe(false);
    const prior = { sale: { max: 130, floor: null }, credit: { max: 4, floor: 10 }, unread: ['data-old'] };
    hubRestored(h, { backup_at: 1_700_000_000_000, prior });
    const held = loadRestoreHold(h.deps.db, 'branch-1');
    expect(held).toMatchObject({ restore_id: 'r-1', backup_at: 1_700_000_000_000, prior });
    expect(isRestoreHeld()).toBe(true);
    appendHub(h, 'RestoreConfirmed', { by: 'S_MGR', floors: { sale: 1, credit: 1 }, jump: 10_000 }, 'S_MGR');
    expect(heldRestore()).toMatchObject({ restore_id: 'r-1' }); // memory, not the DB
    expect(isRestoreHeld()).toBe(true);
    expect(loadRestoreHold(h.deps.db, 'branch-1')).toBeNull(); // the next boot reads it confirmed
    expect(isRestoreHeld()).toBe(false);
  });

  it('a newer HubRestored without a hold (a go-back) → not held; an older held one does not count', async () => {
    const h = await createTestHub();
    hubs.push(h);
    hubRestored(h, { restore_id: 'r-1', hold: true });
    hubRestored(h, { restore_id: 'r-2', hold: false });
    expect(loadRestoreHold(h.deps.db, 'branch-1')).toBeNull();
  });
});
