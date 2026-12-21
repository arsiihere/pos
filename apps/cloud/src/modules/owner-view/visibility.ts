// 07 v0.9.2 §5.4 (R3-M-7): which owner_days rows the owner reads see. For each branch and business date, the rows of the
// highest generation that has that date are visible; rows of a lower generation are visible only for dates no higher
// generation has. v0.9.4 Q07-48: earlier_hub = the row's generation < branch_owner_sync.generation (right after a Reset
// every row is labelled until the new hub pushes it again; reverses v0.9.3's "below the highest stored"). Every other row is hidden, never
// deleted. A sub-select for the batch-6 reads to embed in their own statement (no extra statement): it reads $1
// (tenant_id) and $2 (allowed branch ids) as every TenantScopedRepository query does, plus an optional branch expression.

export function visibleOwnerDaysSql(branch?: string): string {
  const oneBranch = branch === undefined ? '' : ` AND o.branch_id = ${branch}`;
  return `(SELECT r.tenant_id, r.branch_id, r.business_day_id, r.business_date, r.open_seq, r.generation, r.schema_version,
                 r.doc, r.doc_hash, r.built_seq, r.as_of, r.received_at,
                 r.sent_gross_minor, r.sent_tax_minor, r.system_only_gross_minor, r.system_only_tax_minor, r.sent_later_gross_minor, r.sent_later_tax_minor, -- ⚠️ 07 v0.9.13 FB-O1 (0037)
                 (r.generation < COALESCE(r.sync_generation, r.generation)) AS earlier_hub
            FROM (SELECT o.*,
                         MAX(o.generation) OVER (PARTITION BY o.branch_id, o.business_date) AS date_top,
                         s.generation AS sync_generation
                    FROM owner_days o
                    LEFT JOIN branch_owner_sync s ON s.tenant_id = o.tenant_id AND s.branch_id = o.branch_id
                   WHERE o.tenant_id = $1 AND o.branch_id = ANY($2)${oneBranch}) r
           WHERE r.generation = r.date_top)`;
}
