import { useCallback, useSyncExternalStore } from 'react';

// Phone layout at ≤ 760 px (the kit's breakpoint): the owner nav behind the app bar's Menu button (01b T50b), price-first item page (S50 a, g).
const QUERY = '(max-width: 760px)';

const media = (query: string): MediaQueryList | null => (typeof window.matchMedia === 'function' ? window.matchMedia(query) : null);

export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = media(query);
      list?.addEventListener('change', onChange);
      return () => list?.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => media(query)?.matches ?? false);
}

export const usePhone = (): boolean => useMedia(QUERY);
