// The staff shell's layout queries, one source (StaffApp's useMedia, and the deep-link table place, dl cp5).
// 01d §8.1, 02a §8: a phone is ≤ 760 px wide; a tablet in portrait gets the bottom sheets too.

import { useSyncExternalStore } from 'react';

export const PHONE_QUERY = '(max-width: 760px)';
export const PORTRAIT_QUERY = '(orientation: portrait) and (min-width: 761px)';

/** 12r QA R-38: the delivery board has no room for its three columns */
export const ONE_COLUMN_QUERY = '(max-width: 1099px)';

/** … and here the three share the width (staff-12-delivery.css has the same numbers) */
export const SHARED_COLUMNS_QUERY = '(min-width: 1100px) and (max-width: 1500px)';

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (fn) => {
      const list = typeof window.matchMedia === 'function' ? window.matchMedia(query) : null;
      list?.addEventListener('change', fn);
      return () => list?.removeEventListener('change', fn);
    },
    () => (typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false),
  );
}

const matches = (q: string): boolean => typeof window.matchMedia === 'function' && window.matchMedia(q).matches;

/** The table sheet is a bottom sheet (phone, or a tablet in portrait), not the side panel. */
export const bottomSheetLayout = (): boolean => matches(PHONE_QUERY) || matches(PORTRAIT_QUERY);
