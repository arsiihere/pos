import type { StockOrderingWire } from '@pos/events';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CloudAdmin, StockUnit } from '../../../api/cloud-admin';
import { t } from '../../../i18n';
import { apiCode } from '../c01';
import { errorText } from '../form';
import { checked, draftOf, type OrderingDraft, type OrderingErrors } from './ordering';

interface Entry {
  stored: StockOrderingWire;
  draft: OrderingDraft;
  errors: OrderingErrors;
  problem: string | null;
}

const changed = (e: Entry): boolean => JSON.stringify(e.draft) !== JSON.stringify(draftOf(e.stored));

/**
 * 15 v0.3 S-7: how an item is ordered, one branch at a time. What was typed for a branch stays while another one is shown;
 * the page's one Save (01c v1.8 ST-5) saves every changed branch, and shows the one that did not save.
 */
export function useOrdering({ api, stockItemId, unit, branchIds, startBranch, enabled }: { api: CloudAdmin; stockItemId: string; unit: StockUnit; branchIds: readonly string[]; startBranch: string | null; enabled: boolean }) {
  const [branchId, setBranchId] = useState(startBranch !== null && branchIds.includes(startBranch) ? startBranch : (branchIds[0] ?? ''));
  const [entries, setEntries] = useState<ReadonlyMap<string, Entry>>(new Map());
  const [loadError, setLoadError] = useState<string | null>(null);
  const wanted = useRef(branchId);
  wanted.current = branchId;

  const put = useCallback((id: string, next: (e: Entry | undefined) => Entry) => setEntries((all) => new Map(all).set(id, next(all.get(id)))), []);
  const load = useCallback(
    async (id: string) => {
      setLoadError(null);
      const result = await api.getStockOrdering(stockItemId, id);
      if (result.ok) put(id, () => ({ stored: result.data.ordering, draft: draftOf(result.data.ordering), errors: {}, problem: null }));
      else if (wanted.current === id) setLoadError(errorText(result.error));
    },
    [api, stockItemId, put],
  );
  const known = entries.has(branchId);
  useEffect(() => {
    if (enabled && branchId !== '' && !known) void load(branchId);
  }, [enabled, branchId, known, load]);

  const save = async (): Promise<boolean> => {
    let bad: string | null = null;
    for (const [id, e] of entries) {
      if (!changed(e)) continue;
      const ready = checked(e.draft, unit);
      if ('errors' in ready) {
        put(id, () => ({ ...e, errors: ready.errors, problem: null }));
        bad ??= id;
        continue;
      }
      const result = await api.putStockOrdering(stockItemId, id, { expected_version: e.stored.version, ...ready.body });
      if (result.ok) put(id, () => ({ stored: result.data.ordering, draft: draftOf(result.data.ordering), errors: {}, problem: null }));
      else {
        put(id, () => ({ ...e, errors: {}, problem: apiCode(result.error) === 'CONFIG_STALE' ? t('po.item.stale') : errorText(result.error) }));
        bad ??= id;
      }
    }
    if (bad !== null) setBranchId(bad);
    return bad === null;
  };

  return {
    branchId,
    setBranchId,
    entry: entries.get(branchId),
    loadError,
    /** typed for a branch that is not shown */
    othersDirty: [...entries].some(([id, e]) => id !== branchId && changed(e)),
    dirty: enabled && [...entries.values()].some(changed),
    /** drops what was typed for the branch shown and reads it again */
    reload: (): void => void load(branchId),
    edit: (next: Partial<OrderingDraft>) => put(branchId, (e) => ({ ...e!, draft: { ...e!.draft, ...next }, errors: {} })),
    save,
  };
}
export type Ordering = ReturnType<typeof useOrdering>;
