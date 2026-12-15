import type { OwnerRuleTargetKind } from '@pos/domain';
import type { OwnerRange, OwnerTab } from './OwnerView';

// Q07-12, Q07-28 (07 §8): the owner view's place — tab, picked day, range and open kind — lives in the URL hash, after
// the entry's own route: `#/?tab=sales&range=7&from=…&to=…` on the hub page, `#/dashboard/B2?tab=…` in the owner app.
// Each choice is a new history entry, so Back and a refresh keep them. Anything malformed reads as the default.

export interface OwnerPlace {
  tab: OwnerTab;
  /** The picked session; null → the newest. */
  day: string | null;
  /** A range the owner picked; null → the shown day. */
  range: OwnerRange | null;
  /** The open kind (a Leakage drill, or a Home section a rule landed on). */
  kind: OwnerRuleTargetKind | null;
}

export const HOME_PLACE: OwnerPlace = { tab: 'home', day: null, range: null, kind: null };

const TABS: readonly OwnerTab[] = ['home', 'sales', 'leakage'];
const PRESETS: readonly OwnerRange['preset'][] = ['today', 'yesterday', '7', '28', 'custom'];
const KINDS: readonly OwnerRuleTargetKind[] = ['discount', 'comp', 'reopen', 'return', 'void', 'unpaid_handover', 'cash_short', 'not_received', 'waste', 'cash', 'to_verify', 'open_bills'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `route` is the hash without its `#` ("/dashboard/B2?tab=sales"). */
export function parsePlace(route: string): { base: string; place: OwnerPlace } {
  const q = route.indexOf('?');
  const base = (q === -1 ? route : route.slice(0, q)) || '/';
  const p = new URLSearchParams(q === -1 ? '' : route.slice(q + 1));
  const tab = TABS.find((x) => x === p.get('tab')) ?? 'home';
  const preset = PRESETS.find((x) => x === p.get('range'));
  const from = p.get('from');
  const to = p.get('to');
  const range = preset !== undefined && from !== null && to !== null && DATE.test(from) && DATE.test(to) && from <= to ? { preset, from, to } : null;
  const day = p.get('day');
  const kind = KINDS.find((x) => x === p.get('kind')) ?? null;
  return { base, place: { tab, day: day === null || day === '' ? null : day, range, kind } };
}

export function formatPlace(base: string, place: OwnerPlace): string {
  const p = new URLSearchParams();
  if (place.tab !== 'home') p.set('tab', place.tab);
  if (place.day !== null) p.set('day', place.day);
  if (place.range !== null) {
    p.set('range', place.range.preset);
    p.set('from', place.range.from);
    p.set('to', place.range.to);
  }
  if (place.kind !== null) p.set('kind', place.kind);
  const qs = p.toString();
  return qs === '' ? base : `${base}?${qs}`;
}

export const currentRoute = (): string => window.location.hash.replace(/^#/, '') || '/';
