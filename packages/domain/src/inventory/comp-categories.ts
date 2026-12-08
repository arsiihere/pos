// 08 v1.4 Part C §4.4, C9, C11: comp categories ("Kind" in the UI), the meal categories and who-ate kinds.
// Pure and browser-safe.

export const COMP_CATEGORIES = ['staff_meal', 'owner_meal', 'guest_comp', 'remake_quality', 'other'] as const;
export type CompCategory = (typeof COMP_CATEGORIES)[number];
export const MEAL_CATEGORIES: readonly CompCategory[] = ['staff_meal', 'owner_meal']; // C11
export const CONSUMER_KINDS = ['staff', 'meal_person'] as const; // C11

const KNOWN = new Set<string>(COMP_CATEGORIES);
const norm = (s: string): string => s.trim().toLowerCase();

// C9: the category of a comp, resolved when LineComped is written. `chips` and `kinds` are the applied snapshot's
// index-aligned engine_settings arrays (`kinds` may be absent on an older snapshot). The fixed client "Other" chip
// (reason_code 'other') is 'other'. Label match on trim(lower()), the first matching chip wins; no match, absent
// kinds, a missing index or a value this hub does not know (a newer cloud, m-1) → 'other'. Never throws.
export function resolveCompCategory(chips: readonly string[], kinds: readonly string[] | undefined, reason_code: string): CompCategory {
  try {
    if (kinds === undefined || reason_code === 'other') return 'other';
    const want = norm(reason_code);
    const i = chips.findIndex((c) => typeof c === 'string' && norm(c) === want);
    if (i < 0) return 'other';
    const kind = kinds[i];
    return typeof kind === 'string' && KNOWN.has(kind) ? (kind as CompCategory) : 'other';
  } catch {
    return 'other';
  }
}
