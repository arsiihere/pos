import { INVENTORY_PERMISSIONS, SCREEN_KEYS, screensOffered, type DeviceType, type Permission, type ScreenKey } from '@pos/domain';
import { t } from '../../../i18n';
import type { Permissions } from './permissions';

// 05a §3.6, §8, C-1: the staff shell's tabs come from the device's profile `screens` (list order), filtered by what
// the signed-in person holds after the mask (O-16). Never from `device_type` or the screen width: with no profile
// (a hub that sends none) the offered set of the hardware stands in, once, here.

/** The hash route each screen opens. `parking` is the open-orders list (its New car order); `takeaway` is the takeaway order
 *  screen (A-7; 02b-TK C2-1). */
export const SCREEN_ROUTE: Record<ScreenKey, string> = {
  dine_in: '/tables',
  takeaway: '/takeaway',
  parking: '/orders',
  cashier: '/bills',
  pass: '/pass',
  manager: '/manager',
  // 05a v1.0.6 D-1: the Inventory screen (08 Part D §8.1; 08d u1, features/inventory)
  inventory: '/inventory',
  // ⚠️ 12 v1.4 (05a v1.0.15 row S-1): the Delivery screen's route; ⚠️ 12 §11 task 11: the board (delivery/board)
  delivery: '/delivery',
  suppliers: '/suppliers', // ⚠️ 14 v0.3 §8
};

/** §3.6: `manager` needs one of these (after the mask). */
export const MANAGER_PERMISSIONS: readonly Permission[] = ['view-reports', 'close-business-day', 'view-audit-log', 'manage-devices'];

export const isScreenKey = (s: string): s is ScreenKey => (SCREEN_KEYS as readonly string[]).includes(s);

/** No profile on the hub: today's order by hardware (Pass first where the catch-up says there is a point). */
export function fallbackScreens(type: DeviceType, hasPoint: boolean): ScreenKey[] {
  // [08d P0.5] 05a v1.0.6 D-1: `inventory` is offered but never given automatically, so the fallback leaves it out
  const base = screensOffered(type).filter((k) => k !== 'pass' && k !== 'manager' && k !== 'inventory' && k !== 'delivery' && k !== 'suppliers');
  const list: ScreenKey[] = type === 'cashier_kiosk' ? ['takeaway', 'parking', 'dine_in', 'cashier'] : base;
  const out: ScreenKey[] = [...(hasPoint ? (['pass'] as const) : []), ...list.filter((k) => k !== 'pass')];
  if (screensOffered(type).includes('manager')) out.push('manager');
  return out;
}

/** §3.6 O-16: a screen is hidden when the person holds none of its permissions (`take-payment` is never masked, §3.3). */
export function screenHeld(key: ScreenKey, p: Permissions): boolean {
  switch (key) {
    case 'cashier':
      return p.allowed('take-payment');
    case 'manager':
      return MANAGER_PERMISSIONS.some((x) => p.allowed(x));
    // §3.6 table: the Pass acts with `run-pass` (BUG-18)
    case 'pass':
      return p.allowed('run-pass');
    // ⚠️ 02b v1.0.27 §8 (owner 2026-11-28 Q11): the order-taking screens need `take-order` (a Cook sees neither)
    case 'takeaway':
    case 'parking':
      return p.allowed('take-order');
    // [08d P0.5] 05a v1.0.6 §3.6 (D-1): Inventory needs any of the five 08 Part D S15 permissions (after the mask)
    case 'inventory':
      return INVENTORY_PERMISSIONS.some((x) => p.allowed(x));
    // ⚠️ 12 v1.4 §8, §11 task 11 (05a v1.0.15 row S-1): the board reads Q1, so the tab needs Q1's permission —
    // `take-order` or `dispatch-delivery` (allowed)
    case 'delivery':
      return p.allowed('take-order') || p.allowed('dispatch-delivery');
    // ⚠️ 14 v0.3 P-43
    case 'suppliers':
      return p.allowed('manage-suppliers');
    default:
      return true;
  }
}

/** The profile's screens, in list order, that this person may use. Unknown keys are dropped. */
export function visibleScreens(screens: readonly string[], p: Permissions): ScreenKey[] {
  const seen = new Set<string>();
  const out: ScreenKey[] = [];
  for (const s of screens) {
    if (!isScreenKey(s) || seen.has(s)) continue;
    seen.add(s);
    if (screenHeld(s, p)) out.push(s);
  }
  return out;
}

export interface TabItem {
  key: ScreenKey;
  path: string;
  label: string;
  /** a downgraded grant: shown, with the hint "Confirm on your phone" */
  hint: string | null;
  /** ⚠️ 02b v1.0.37 SH-1: a count on the tab (the Cash desk's bills waiting); absent / null = none */
  count?: number | null;
}

export function tabsOf(screens: readonly ScreenKey[]): TabItem[] {
  return screens.map((key) => ({
    key,
    path: SCREEN_ROUTE[key],
    label: t(`alerts.screen.${key}`),
    hint: null,
  }));
}

/** C-1: home = the first screen; none left → the inbox. */
export const homeOf = (screens: readonly ScreenKey[]): string => (screens[0] === undefined ? '/inbox' : SCREEN_ROUTE[screens[0]]);

/** The screen a route belongs to, or null (inbox, requests, me, shift, and routes shared by two screens). */
export function screenOfPath(path: string, orderType?: string, listType?: string | null): ScreenKey | null {
  if (path === '/tables' || path.startsWith('/tables/')) return 'dine_in';
  if (path === '/takeaway') return 'takeaway';
  // ⚠️ 02b v1.0.45 DN-B46 (QA2 D2-19): `/orders?type=dine_in` is the Dine in floor's open orders (its tab stays selected)
  if (path === '/orders') return listType === 'dine_in' ? 'dine_in' : 'parking';
  if (path.startsWith('/order/')) return orderType === 'dine_in' ? 'dine_in' : orderType === 'takeaway' ? 'takeaway' : orderType === 'parking' ? 'parking' : null;
  if (path === '/bills' || path === '/bill') return 'cashier';
  if (path === '/pass') return 'pass';
  if (path === '/inventory') return 'inventory'; // 08d u1
  if (path === '/suppliers') return 'suppliers'; // ⚠️ 14 v0.3 §8
  if (path === '/delivery') return 'delivery'; // ⚠️ 12 §11 task 11
  // ⚠️ 05 v1.0.86 QA23-11: every Manager tools page (Money trail, Closed days, To verify too) is the Manager tools tab
  if (['/manager', '/reports', '/day-close', '/days', '/trail', '/to-verify', '/audit', '/test-alert', '/devices', '/rider-trips'].includes(path) || path.startsWith('/receipts/')) return 'manager';
  return null;
}

/** 02b v1.0.37 SH-3: the desk lane's routes that fill the context slot besides the Takeaway and Cash desk tabs — My
 *  shift ("My shift · Shift since …") and Manager tools ("Manager tools · Day … · open") (build-shots A-17). */
const DESK_CONTEXT_ROUTES = ['/shift', '/manager', '/reports', '/days', '/trail', '/to-verify', '/day-close', '/rider-trips'];

/** whether the top bar shows the context slot on this route (the screen there fills it; elsewhere the brand block) */
export const fillsContext = (path: string, routeKey: ScreenKey | 'me' | null): boolean =>
  // ⚠️ 12 §8 Board: "Delivery board · 19 open · 4 late"
  routeKey === 'takeaway' || routeKey === 'cashier' || routeKey === 'delivery' || DESK_CONTEXT_ROUTES.includes(path);

const LAST_TAB_KEY = 'pos.staff.last_tab';

/** §3.6 "the device remembers its last tab" (a per-device convenience: browser storage, never required). */
export function rememberTab(deviceId: string, key: ScreenKey): void {
  try {
    window.localStorage.setItem(`${LAST_TAB_KEY}.${deviceId}`, key);
  } catch {
    /* private window: the first screen stays home */
  }
}

export function landingOf(deviceId: string, screens: readonly ScreenKey[]): string {
  try {
    const last = window.localStorage.getItem(`${LAST_TAB_KEY}.${deviceId}`);
    if (last !== null && isScreenKey(last) && screens.includes(last)) return SCREEN_ROUTE[last];
  } catch {
    /* ignore */
  }
  return homeOf(screens);
}
