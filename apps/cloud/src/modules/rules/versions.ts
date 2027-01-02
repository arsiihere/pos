import type { RuleRow } from '@pos/domain';
import { canonicalJson, sha256hex } from '@pos/domain/hash';

// The one version builder (01c V13): the read, the compare in the transaction and the write's answer hash the same rows.
export const idOf = (r: Pick<RuleRow, 'key' | 'branch_id' | 'category_id' | 'item_id'>): string => JSON.stringify([r.key, r.branch_id, r.category_id, r.item_id]);
export const versionOf = (rows: readonly RuleRow[]): string => {
  const sorted = rows.map((r) => [idOf(r), r.value] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return sha256hex(canonicalJson(sorted)).slice(0, 32);
};
