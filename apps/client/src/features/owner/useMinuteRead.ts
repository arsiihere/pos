import { useEffect, useState } from 'react';
import type { CloudResult } from '../../api/cloud-admin';
import { errorText } from './form';

/** as the home's own figures (07 §8, 00 §8.7) */
const READ_EVERY_MS = 60_000;

/** 16 v0.2 K-6: what changes at the branch shows on an open page. Read again every minute while the page is seen, and at
 *  once when it is seen again. The newest answer wins; a later read that fails keeps the figures, a refusal takes them away. */
export function useMinuteRead<T>(ask: () => Promise<CloudResult<T>>, deps: readonly unknown[]): { data: T | null; error: string | null } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  useEffect(() => {
    let live = true;
    let [asked, answered] = [0, 0];
    const read = () => {
      if (document.visibilityState !== 'visible') return;
      const no = ++asked;
      void ask().then((result) => {
        if (!live || no < answered) return;
        answered = no;
        if (result.ok) return setState({ data: result.data, error: null });
        const { error } = result;
        setState((prev) => ({ data: error.kind === 'permission_denied' ? null : prev.data, error: errorText(error) }));
      });
    };
    setState({ data: null, error: null });
    read();
    const timer = setInterval(read, READ_EVERY_MS);
    document.addEventListener('visibilitychange', read);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', read);
    };
  }, deps);
  return state;
}
