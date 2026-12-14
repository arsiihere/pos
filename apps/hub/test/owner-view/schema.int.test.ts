// 07 v0.9.2 §5.1 (hub migration 0045_owner_view (numbered 0044 until the module-02b-tk merge): owner_days + owner_sync_state, hub state, not projections) and §7.1 /
// R6 (`ownerReadDb`: one read-only connection opened at boot, closed at shutdown, used only by owner builds).
import { afterEach, describe, expect, it } from 'vitest';
import { createTestHub, type TestHub } from '../helpers/test-hub';

let hub: TestHub | undefined;
afterEach(async () => {
  await hub?.close();
  hub = undefined;
});

const cols = (h: TestHub, table: string) => (h.deps.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string; notnull: number; pk: number }>).map((c) => [c.name, c.notnull, c.pk]);

describe('[07 §5.1] migration 0045_owner_view', () => {
  it('owner_days: the spec columns, business_day_id the key, the two indexes (worker order, date range)', async () => {
    hub = await createTestHub();
    expect(cols(hub, 'owner_days')).toEqual([
      ['business_day_id', 0, 1],
      ['business_date', 1, 0],
      ['open_seq', 1, 0],
      ['opened_at', 1, 0],
      ['closed', 1, 0],
      ['schema_version', 1, 0],
      ['doc_json', 1, 0],
      ['doc_hash', 1, 0],
      ['built_seq', 1, 0],
      ['built_at', 1, 0],
      ['pushed_hash', 0, 0],
      ['pushed_at', 0, 0],
      ['push_error', 0, 0],
      ['push_error_at', 0, 0],
    ]);
    const idx = hub.deps.db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'owner_days' AND sql IS NOT NULL ORDER BY name").all() as Array<{ name: string; sql: string }>;
    expect(idx.map((i) => i.name)).toEqual(['owner_days_date', 'owner_days_order']);
    expect(idx[0]!.sql).toMatch(/\(business_date\)/);
    expect(idx[1]!.sql).toMatch(/\(open_seq\)/);
    const row = { id: 'D1', date: '2026-12-11', seq: 1, at: 1, closed: 0, v: 1, doc: '{}', hash: 'h', built_seq: 1, built_at: 1 };
    const ins = hub.deps.db.prepare('INSERT INTO owner_days (business_day_id, business_date, open_seq, opened_at, closed, schema_version, doc_json, doc_hash, built_seq, built_at) VALUES (@id, @date, @seq, @at, @closed, @v, @doc, @hash, @built_seq, @built_at)');
    ins.run(row);
    expect(() => ins.run({ ...row, id: 'D2', closed: 2 })).toThrow(/CHECK/);
    expect(() => ins.run(row)).toThrow(/UNIQUE|PRIMARY/);
  });

  it('owner_sync_state: one row (k = 1), generation, status ∈ ok / reset_required / unauthorized / offline, status_at, last_ok_at (nullable, A1); no hub_schema column (C-11)', async () => {
    hub = await createTestHub();
    expect(cols(hub, 'owner_sync_state')).toEqual([
      ['k', 0, 1],
      ['generation', 1, 0],
      ['status', 1, 0],
      ['status_at', 1, 0],
      ['last_ok_at', 0, 0],
    ]);
    const ins = hub.deps.db.prepare('INSERT INTO owner_sync_state (k, generation, status, status_at) VALUES (?, ?, ?, ?)');
    expect(hub.deps.db.prepare('SELECT COUNT(*) FROM owner_sync_state').pluck().get()).toBe(0); // the worker creates it after its first reset
    expect(() => ins.run(2, 1, 'ok', 1)).toThrow(/CHECK/);
    expect(() => ins.run(1, 1, 'broken', 1)).toThrow(/CHECK/);
    for (const status of ['ok', 'reset_required', 'unauthorized', 'offline']) {
      hub.deps.db.prepare('DELETE FROM owner_sync_state').run();
      expect(() => ins.run(1, 1, status, 1)).not.toThrow();
    }
  });
});

describe('[07 §7.1, R6] ownerReadDb', () => {
  it('its own read-only connection on the hub file: sees committed rows, refuses a write, is not readDb; closed with the hub', async () => {
    hub = await createTestHub();
    const owner = hub.deps.ownerReadDb;
    expect(owner).not.toBe(hub.deps.readDb);
    expect(owner.readonly).toBe(true);
    expect(owner.name).toBe(hub.deps.db.name);
    hub.deps.db.prepare("INSERT INTO owner_sync_state (k, generation, status, status_at) VALUES (1, 3, 'ok', 1)").run();
    expect(owner.prepare('SELECT generation FROM owner_sync_state').pluck().get()).toBe(3);
    expect(() => owner.prepare('DELETE FROM owner_sync_state').run()).toThrow(/readonly/i);
    await hub.close();
    hub = undefined;
    expect(owner.open).toBe(false);
  });
});
