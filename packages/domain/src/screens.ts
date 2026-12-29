import type { DeviceType } from './enums.js';

// 05a §3.6: the staff-shell screens a device profile may carry.
// ⚠️ Changed by 05a v1.0.6 (08d row D-1): + `inventory`, after `manager` (05a §3.6 table order; 05a v1.0.7's `board`,
// not built, goes after `inventory`). Offered on every staff device type; no existing profile gets it automatically.
// ⚠️ Changed by 12 v1.4 (05a v1.0.15 row S-1): + `delivery`, the 8th key, offered on `cashier_kiosk` and `tablet` only;
// no default or upgrade profile gets it (annex A).
// ⚠️ Changed by 14 v0.3 row R-1 (05a v1.0.17): + `suppliers`, the 9th key, offered like `delivery`, and carried only by a
// device whose access is `listed` (P-43: money owed is not for whoever stands there).
export const SCREEN_KEYS = ['dine_in', 'takeaway', 'parking', 'cashier', 'pass', 'manager', 'inventory', 'delivery', 'suppliers'] as const;
export type ScreenKey = (typeof SCREEN_KEYS)[number];

/** ⚠️ 14 v0.3 P-43: the screens a profile may carry only when its access is `listed`. */
export const LISTED_ONLY_SCREENS: readonly ScreenKey[] = ['suppliers'];

// 05a §3.3a: why a permission is masked on an `everyone` device.
export type Masked = 'listed_only' | 'downgraded';

// 05a §3.6: `cashier` (and 12 S-1 `delivery`, 14 R-1 `suppliers`) only on cashier_kiosk and tablet; `kds` and 12r's `rider` have no screens.
export function screensOffered(t: DeviceType): readonly ScreenKey[] {
  if (t === 'kds' || t === 'rider') return []; // 12r v0.9 RP-2: the rider app has its own screens
  if (t === 'cashier_kiosk' || t === 'tablet') return SCREEN_KEYS;
  return SCREEN_KEYS.filter((k) => k !== 'cashier' && k !== 'delivery' && k !== 'suppliers');
}
