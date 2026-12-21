// ⚠️ 05 v1.0.103 FB-12: fiscal-status' `final_choice`, read once on mount (null until read, on a refusal or an older hub).
import { useEffect, useState } from 'react';
import type { HubResult } from '../../api/hub-admin';
import type { FinalChoiceView, FiscalStatusView } from './contracts';

export function useFinalChoice(api: { fiscalStatus?: () => Promise<HubResult<FiscalStatusView>> } | null): FinalChoiceView | null {
  const [fc, setFc] = useState<FinalChoiceView | null>(null);
  useEffect(() => {
    let live = true;
    void api
      ?.fiscalStatus?.()
      .then((r) => {
        if (live && r.ok) setFc(r.data.final_choice ?? null);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api]);
  return fc;
}
