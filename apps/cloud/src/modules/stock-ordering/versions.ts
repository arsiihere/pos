import { canonicalJson, sha256hex } from '@pos/domain/hash';
import type { OrderingRecord } from './repository.js';

// The one version builder (01c V13): the read, the compare in the transaction and the write's answer hash the same row.
export const orderingVersion = (stockItemId: string, branchId: string, stored: OrderingRecord | null): string =>
  sha256hex(canonicalJson({ stock_item_id: stockItemId, branch_id: branchId, stored }));
