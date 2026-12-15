import type { OwnerBranchesView, OwnerHomeView, OwnerLeaksView, OwnerSalesView } from '@pos/domain';

// 07 v0.9.3 §8 code layout: the shared screens read through ONE interface. Two adapters implement it, one per entry:
// `hubOwnerApi` (entry admin-owner, the hub reads §6.1, admin session) in features/admin/owner/, and `cloudOwnerApi`
// (the owner app, the reads §6.3, owner JWT) in features/owner/dashboard/. The screens never know which one they
// have, and the hub bundle never carries the cloud one (test/build-output.test.ts). The views are compose's output
// types (`.home` / `.sales` / `.leaks`, R5: the same figures on hub and cloud).

/** One session in the day list (hub `owner-days` `sessions[]` §6.1, cloud `/days` §6.3; newest 62). Only the fields
 *  the reads send: no close time (so "1st day on this date" shows without one). */
export interface OwnerDayRow {
  business_day_id: string;
  business_date: string;
  z_no: number | null;
  closed: boolean;
  /** G-9: the doc's Sales; null while the doc isn't built yet ("Preparing…"). */
  sales_minor: number | null;
  bills: number | null;
  /** Cloud visibility rule (R3-M-7): a day from the branch's earlier hub. The hub never sets it. */
  earlier_hub: boolean;
  /** Hub: the doc isn't built yet. */
  building: boolean;
}

/** §6.1 / §6.3 Home: `.home`, or `{ building: true, left }` while the hub hasn't built that day's doc yet. */
export type OwnerHomeRead = { building: true; left: number } | { building: false; home: OwnerHomeView };

/** §6.1 `owner-sales` / `owner-leaks`: the view, or `{ building: true, left }` while no doc in the range is built. */
export type OwnerRangeRead<T> = { building: true; left: number } | { building: false; view: T };


export type OwnerError =
  | { kind: 'network' }
  | { kind: 'signed_out' }
  /** 403: no view-reports (hub) / branch not allowed (cloud). */
  | { kind: 'forbidden' }
  /** 404 BUSINESS_DAY_NOT_FOUND. */
  | { kind: 'not_found' }
  /** Cloud: 404 BUSINESS_DAY_NOT_FOUND with `business_day_id: null` — the branch has sent no day yet. A state, not an
   *  error ("No data from this branch yet"). */
  | {
      kind: 'no_data';
      /** v0.9.7 §21 Q07-19 / Q-12: when the hub last pushed (cloud clock) and its zone; null: never synced. */
      heard?: { at: number; offset: number } | null;
    }
  /** 400 VALIDATION_FAILED { field: 'to' }: more than 31 dates. */
  | { kind: 'range' }
  | { kind: 'failed'; code: string };

export type OwnerResult<T> = { ok: true; data: T } | { ok: false; error: OwnerError };

export interface OwnerApi {
  /** Where the figures come from: the hub page (one branch, no Not live) or the owner app. */
  readonly where: 'hub' | 'cloud';
  days(): Promise<OwnerResult<OwnerDayRow[]>>;
  /** null → the newest session (the open one, else the newest closed). */
  home(businessDayId: string | null): Promise<OwnerResult<OwnerHomeRead>>;
  /** `from` … `to` inclusive, ≤ 31 dates (YYYY-MM-DD). */
  sales(from: string, to: string): Promise<OwnerResult<OwnerRangeRead<OwnerSalesView>>>;
  leaks(from: string, to: string): Promise<OwnerResult<OwnerRangeRead<OwnerLeaksView>>>;
}

// ---- wire parsing shared by both adapters (the reads' `data`) -----------------------------------------------------

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** A day-list row from either read; a row without an id or a date is dropped. */
export function dayRowOf(raw: unknown): OwnerDayRow | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const id = str(r['business_day_id']);
  const date = str(r['business_date']);
  if (id === null || date === null) return null;
  return {
    business_day_id: id,
    business_date: date,
    z_no: num(r['z_no']),
    closed: r['closed'] === true,
    sales_minor: num(r['sales_minor']),
    bills: num(r['bills']),
    // §6.3 cloud only (R3-M-7); the hub's rows have no such field
    earlier_hub: r['earlier_hub'] === true,
    building: r['building'] === true,
  };
}

/** Both day reads answer `{ sessions: [...] }` (hub `owner-days` §6.1, cloud `/days` §6.3); the adapter contract test
 *  (apps/cloud/test/owner-view/restore-drills.int.test.ts) parses the real answers. */
export function dayRowsOf(data: unknown): OwnerDayRow[] {
  const list = (data as { sessions?: unknown } | null)?.sessions;
  return Array.isArray(list) ? list.map(dayRowOf).filter((r): r is OwnerDayRow => r !== null) : [];
}

/** `owner-home`: `.home` itself, or `{ building: true, left }`. */
export function homeReadOf(data: unknown): OwnerHomeRead {
  const d = (data ?? {}) as Record<string, unknown>;
  if (d['building'] === true) return { building: true, left: num(d['left']) ?? 0 };
  return { building: false, home: data as OwnerHomeView };
}

/** `owner-sales` / `owner-leaks`: `.sales` / `.leaks` itself, or `{ building: true, left }`. */
export function rangeReadOf<T>(data: unknown): OwnerRangeRead<T> {
  const d = (data ?? {}) as Record<string, unknown>;
  if (d['building'] === true) return { building: true, left: num(d['left']) ?? 0 };
  return { building: false, view: data as T };
}

/** v0.9.7 §21 Q07-65: All branches' two chips; each card on its own branch's date (Today) or the one before. */
export type BranchesPick = 'today' | 'yesterday';

/** All branches (§6.3): the view as the read sends it; each card carries its own `utc_offset_ms` (D-3). */
export function branchesReadOf(data: unknown): OwnerBranchesView {
  return data as OwnerBranchesView;
}

/** The error an HTTP status + code means on these reads. */
export function ownerErrorOf(status: number, code: string): OwnerError {
  if (status === 403) return { kind: 'forbidden' };
  if (status === 404 || code === 'BUSINESS_DAY_NOT_FOUND') return { kind: 'not_found' };
  if (status === 400 && code === 'VALIDATION_FAILED') return { kind: 'range' };
  return { kind: 'failed', code };
}

export const rangeQuery = (from: string, to: string): string => `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
