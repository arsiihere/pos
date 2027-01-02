import { canonicalJson, sha256hex } from '@pos/domain/hash';
import type { TypePricesData } from '@pos/events';
import type { TypePriceRows } from './repository.js';

// The one version builder (01c V13): the read, the compare in the transaction and the save's answer hash the same set.
// 20 §4: what sleeps is part of it, by its ids.
export const versionOf = (branchId: string, s: { live: TypePriceRows; sleeping: TypePricesData['sleeping'] }): string =>
  sha256hex(canonicalJson([branchId, s.live, s.sleeping])).slice(0, 32);
