import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

// 07 v0.9.2 §5.4: the cloud tables owner_days and branch_owner_sync, exactly as the spec lists them.

let cloud: TestCloud;
beforeAll(async () => {
  cloud = await createTestCloud();
});
afterAll(async () => {
  await cloud.close();
});

async function columns(table: string): Promise<Array<[string, string, string, string | null]>> {
  const { rows } = await cloud.pool.query<{ column_name: string; data_type: string; is_nullable: string; column_default: string | null }>(
    `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
    [table],
  );
  return rows.map((r) => [r.column_name, r.data_type, r.is_nullable, r.column_default]);
}

describe('[07 §5.4] cloud migration 0030_owner_view', () => {
  it('owner_days has the §5.4 columns, key, branch FK and the date index', async () => {
    expect(await columns('owner_days')).toEqual([
      ['tenant_id', 'text', 'NO', null],
      ['branch_id', 'text', 'NO', null],
      ['business_day_id', 'text', 'NO', null],
      ['business_date', 'text', 'NO', null],
      ['open_seq', 'bigint', 'NO', null],
      ['generation', 'integer', 'NO', null],
      ['schema_version', 'integer', 'NO', null],
      ['doc', 'jsonb', 'NO', null],
      ['doc_hash', 'text', 'NO', null],
      ['built_seq', 'bigint', 'NO', null],
      ['as_of', 'bigint', 'NO', null],
      ['received_at', 'bigint', 'NO', null],
      // ⚠️ 07 v0.9.13 FB-O1: 0037 adds six nullable STORED generated columns (the doc's sums.money.fiscal)
      ['sent_gross_minor', 'bigint', 'YES', null],
      ['sent_tax_minor', 'bigint', 'YES', null],
      ['system_only_gross_minor', 'bigint', 'YES', null],
      ['system_only_tax_minor', 'bigint', 'YES', null],
      ['sent_later_gross_minor', 'bigint', 'YES', null],
      ['sent_later_tax_minor', 'bigint', 'YES', null],
    ]);
    const { rows } = await cloud.pool.query<{ def: string }>(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'owner_days'::regclass ORDER BY contype, conname`,
    );
    expect(rows.map((r) => r.def)).toEqual([
      'FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, branch_id)',
      'PRIMARY KEY (tenant_id, branch_id, business_day_id)',
    ]);
    const index = await cloud.pool.query<{ indexdef: string }>(`SELECT indexdef FROM pg_indexes WHERE indexname = 'owner_days_date'`);
    expect(index.rows[0]?.indexdef).toContain('(tenant_id, branch_id, business_date, generation)');
  });

  it('branch_owner_sync has the §5.4 columns (v0.9.4: max_hub_seq, needs_reset); generation defaults to 0', async () => {
    expect(await columns('branch_owner_sync')).toEqual([
      ['tenant_id', 'text', 'NO', null],
      ['branch_id', 'text', 'NO', null],
      ['generation', 'integer', 'NO', '0'],
      ['last_push_at', 'bigint', 'YES', null],
      ['last_hub_time', 'bigint', 'YES', null],
      ['open_business_day_id', 'text', 'YES', null],
      ['open_as_of', 'bigint', 'YES', null],
      ['max_hub_seq', 'bigint', 'YES', null], // v0.9.4 Q07-47
      ['needs_reset', 'boolean', 'NO', 'false'],
      ['stale_hub_seen_at', 'bigint', 'YES', null], // v0.9.6 Q-2
      ['utc_offset_ms', 'integer', 'YES', null], // v0.9.7 Q07-19
      ['last_backup_at', 'jsonb', 'YES', null], // v0.9.12 O-2 (0033): null = the hub never sent it
      ['supplier_generation', 'integer', 'YES', null], // ⚠️ 14 v0.3 O-1 (0040)
      ['supplier_as_of', 'bigint', 'YES', null],
      ['supplier_behind_since', 'bigint', 'YES', null],
    ]);
    const { rows } = await cloud.pool.query<{ def: string }>(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'branch_owner_sync'::regclass ORDER BY contype, conname`,
    );
    expect(rows.map((r) => r.def)).toEqual([
      'FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, branch_id)',
      'PRIMARY KEY (tenant_id, branch_id)',
    ]);
  });
});
