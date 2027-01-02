import { useSyncExternalStore } from 'react';

// S35 b: views inside an entry use hash routes (`/owner/#/menu`); no router dependency.
// 02b-TK L-CLIENT-6a item 10: one `hashchange` listener for every route reader, which first runs the guards
// (onHashChangeFirst). A browser may call window listeners in the order they were added, capture or not, and a
// route reader re-renders in a microtask between two listeners — a screen's own listener could run after the screen
// was already gone. Through here a guard always sees the change before any route reader.
const readers = new Set<() => void>();
const guards = new Set<() => void>();
let installed: Window | null = null;
function dispatch(): void {
  for (const g of [...guards]) g();
  for (const r of [...readers]) r();
}
function install(): void {
  if (installed === window) return;
  installed = window;
  window.addEventListener('hashchange', dispatch);
}

function subscribe(onChange: () => void): () => void {
  install();
  readers.add(onChange);
  return () => void readers.delete(onChange);
}

/** A hash change seen before any route reads it (the leave guard may put the route back with replaceState). */
export function onHashChangeFirst(guard: () => void): () => void {
  install();
  guards.add(guard);
  return () => void guards.delete(guard);
}

function currentRoute(): string {
  const path = window.location.hash.replace(/^#/, '');
  return path === '' ? '/' : path;
}

export function useHashRoute(): string {
  return useSyncExternalStore(subscribe, currentRoute);
}

export function navigate(path: string): void {
  window.location.hash = path;
}

// 01b §8: the owner app's 01b views. `null` for any other path (the 01a views match theirs in App).
export type OwnerRoute =
  | { name: 'staff' }
  | { name: 'staff_new' }
  | { name: 'staff_edit'; id: string }
  | { name: 'roles' }
  | { name: 'role_edit'; id: string }
  | { name: 'teams' }
  | { name: 'stock_counting' }
  | { name: 'branches' }
  | { name: 'branch_settings'; id: string }
  // 01a v2.7.1 §8.1 (05 row A-1 (6)): the branch's Billing page
  | { name: 'billing' }
  | { name: 'account_password' }
  // 01c §8 "Views": the Menu section's views (Items stay #/menu, 01a)
  | { name: 'size_groups' }
  | { name: 'size_group_edit'; id: string }
  | { name: 'stock_items' }
  | { name: 'stock_item_edit'; id: string }
  | { name: 'choice_groups' }
  | { name: 'choice_group_edit'; id: string }
  | { name: 'deals' }
  | { name: 'deal_edit'; id: string }
  // 08b §8.1, §8.2: the Recipes page and a recipe's editor
  | { name: 'recipes' }
  | { name: 'recipe_edit'; id: string }
  // 08 v1.4 Part C §8 item 3: Settings → Meal people (tenant-wide, no branch)
  | { name: 'meal_people' }
  // ⚠️ 08 v1.4.9 E6-15: Menu → Delivery prices (per branch)
  | { name: 'delivery_prices' }
  // ⚠️ 16 v0.2 K-8: Menu → Stock shortage (per branch)
  | { name: 'stock_shortage' }
  // ⚠️ 15 v0.4 O-47: Menu → Money in stock (per branch)
  | { name: 'stock_money' }
  // ⚠️ 14 v0.3 P-33: Restaurant → Suppliers (per branch)
  | { name: 'suppliers' }
  | { name: 'suppliers_lowered' }
  | { name: 'supplier'; id: string }
  // 17 v0.4 C-30: Restaurant → Tasks and forms (per branch)
  | { name: 'forms' }
  | { name: 'form_new' }
  | { name: 'form_edit'; id: string }
  | { name: 'form_days' }
  | { name: 'form_day'; id: string }
  // ⚠️ 12 v1.4 §11 task 2b: Restaurant → Delivery (per branch)
  | { name: 'delivery' }
  | { name: 'table_qr' } // 02q §6.6
  | { name: 'type_prices' } // 20 §5
  | { name: 'rules' } // 23 §2
  | { name: 'rules_giving' } // 24 T-8
  | { name: 'rules_late'; branch: string | null };

const FIXED: Record<string, OwnerRoute> = {
  '/staff': { name: 'staff' },
  '/staff/new': { name: 'staff_new' },
  '/roles': { name: 'roles' },
  '/teams': { name: 'teams' },
  '/stock-counting': { name: 'stock_counting' },
  '/branches': { name: 'branches' },
  '/billing': { name: 'billing' },
  '/account/password': { name: 'account_password' },
  '/size-groups': { name: 'size_groups' },
  '/stock-items': { name: 'stock_items' },
  '/choice-groups': { name: 'choice_groups' },
  '/deals': { name: 'deals' },
  '/recipes': { name: 'recipes' },
  '/meal-people': { name: 'meal_people' },
  '/delivery-prices': { name: 'delivery_prices' },
  '/stock-shortage': { name: 'stock_shortage' },
  '/stock-money': { name: 'stock_money' },
  '/suppliers': { name: 'suppliers' },
  '/suppliers/lowered': { name: 'suppliers_lowered' },
  '/delivery': { name: 'delivery' },
  '/forms': { name: 'forms' },
  '/forms/new': { name: 'form_new' },
  '/forms/days': { name: 'form_days' },
  '/table-qr': { name: 'table_qr' },
  '/type-prices': { name: 'type_prices' },
  '/rules': { name: 'rules' },
  '/rules/giving-out': { name: 'rules_giving' },
  '/rules/late': { name: 'rules_late', branch: null },
};

// 01b §8, B05: while the owner must change the password every view redirects to #/account/password.
export const PASSWORD_ROUTE = '/account/password';

export function forcedRoute(path: string, mustChangePassword: boolean): string | null {
  return mustChangePassword && path !== PASSWORD_ROUTE ? PASSWORD_ROUTE : null;
}

export function matchOwnerRoute(path: string): OwnerRoute | null {
  const fixed = FIXED[path];
  if (fixed !== undefined) return fixed;
  const staff = /^\/staff\/([^/]+)$/.exec(path);
  if (staff !== null) return { name: 'staff_edit', id: decodeURIComponent(staff[1]!) };
  const role = /^\/roles\/([^/]+)$/.exec(path);
  if (role !== null) return { name: 'role_edit', id: decodeURIComponent(role[1]!) };
  // `new` opens an empty form (as #/staff/new); any other segment is the entity's id.
  const sizeGroup = /^\/size-groups\/([^/]+)$/.exec(path);
  if (sizeGroup !== null) return { name: 'size_group_edit', id: decodeURIComponent(sizeGroup[1]!) };
  const stockItem = /^\/stock-items\/([^/]+)$/.exec(path);
  if (stockItem !== null) return { name: 'stock_item_edit', id: decodeURIComponent(stockItem[1]!) };
  const choiceGroup = /^\/choice-groups\/([^/]+)$/.exec(path);
  if (choiceGroup !== null) return { name: 'choice_group_edit', id: decodeURIComponent(choiceGroup[1]!) };
  const deal = /^\/deals\/([^/]+)$/.exec(path);
  if (deal !== null) return { name: 'deal_edit', id: decodeURIComponent(deal[1]!) };
  const recipe = /^\/recipes\/([^/]+)$/.exec(path);
  if (recipe !== null) return { name: 'recipe_edit', id: decodeURIComponent(recipe[1]!) };
  const supplier = /^\/suppliers\/([^/]+)$/.exec(path);
  if (supplier !== null) return { name: 'supplier', id: decodeURIComponent(supplier[1]!) };
  const formDay = /^\/forms\/days\/([^/]+)$/.exec(path);
  if (formDay !== null) return { name: 'form_day', id: decodeURIComponent(formDay[1]!) };
  const form = /^\/forms\/([^/]+)$/.exec(path);
  if (form !== null) return { name: 'form_edit', id: decodeURIComponent(form[1]!) };
  const late = /^\/rules\/late\/([^/]+)$/.exec(path);
  if (late !== null) return { name: 'rules_late', branch: decodeURIComponent(late[1]!) };
  const settings = /^\/branches\/([^/]+)\/settings$/.exec(path);
  if (settings !== null) return { name: 'branch_settings', id: decodeURIComponent(settings[1]!) };
  return null;
}
