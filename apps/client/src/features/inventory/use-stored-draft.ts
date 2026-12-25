import { useEffect, useRef, useState } from 'react';

/** a stored draft changed after its screen had gone (a send answered meanwhile): a screen opened again reads it again */
export const DRAFT_CHANGED = 'pos.inventory.changed';

/**
 * 08 §6 local draft, one per key. ⚠️ 08 v1.4.4 S1a-4: `set` also works after the screen has gone (the person tapped
 * another tab while a send ran): it then changes the stored draft of the key the send began with, so a form the hub
 * has stored never comes back filled.
 */
export function useStoredDraft<T>(key: string | null, empty: T, load: (key: string) => T, save: (key: string, d: T) => void): [T, (fn: (d: T) => T) => void] {
  const [state, setState] = useState<{ key: string | null; d: T }>({ key: null, d: empty });
  if (key !== null && state.key !== key) setState({ key, d: load(key) });
  const mounted = useRef(true);
  const loadRef = useRef(load);
  useEffect(() => {
    mounted.current = true;
    const again = () => setState((s) => (s.key === null ? s : { key: s.key, d: loadRef.current(s.key) }));
    window.addEventListener(DRAFT_CHANGED, again);
    return () => {
      mounted.current = false;
      window.removeEventListener(DRAFT_CHANGED, again);
    };
  }, []);
  const set = (fn: (d: T) => T) => {
    if (mounted.current)
      return setState((s) => {
        const d = fn(s.d);
        if (s.key !== null) save(s.key, d);
        return { key: s.key, d };
      });
    if (key === null) return;
    save(key, fn(load(key)));
    window.dispatchEvent(new Event(DRAFT_CHANGED));
  };
  return [state.key === key ? state.d : empty, set];
}
