import type { DeviceType } from './enums.js';

// 05a §3.6: the staff-shell screens a device profile may carry.
// ⚠️ Changed by 05a v1.0.6 (08d row D-1): + `inventory`, after `manager` (05a §3.6 table order; 05a v1.0.7's `board`,
// not built, goes after `inventory`). Offered on every staff device type; no existing profile gets it automatically.
// ⚠️ Changed by 12 v1.4 (05a v1.0.15 row S-1): + `delivery`, the 8th key, offered on `cashier_kiosk` and `tablet` only;
// no default or upgrade profile gets it (annex A).
export const SCREEN_KEYS = ['dine_in', 'takeaway', 'parking', 'cashier', 'pass', 'manager', 'inventory', 'delivery'] as const;
export type ScreenKey = (typeof SCREEN_KEYS)[number];

// 05a §3.3a: why a permission is masked on an `everyone` device.
export type Masked = 'listed_only' | 'downgraded';

// 05a §3.6: `cashier` (and 12 S-1 `delivery`) only on cashier_kiosk and tablet; `kds` has no screens.
export function screensOffered(t: DeviceType): readonly ScreenKey[] {
  if (t === 'kds') return [];
  if (t === 'cashier_kiosk' || t === 'tablet') return SCREEN_KEYS;
  return SCREEN_KEYS.filter((k) => k !== 'cashier' && k !== 'delivery');
}
