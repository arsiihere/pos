import type { HubError } from '../api/hub-admin';

// ⚠️ 12 v1.6 (QA, owner D-18 2026-12-21; QA R3-22 MAJOR), amending foundation v1.21 §6.3 "Base" and 05b M-13 (pending the
// owner's next foundation bump): a page left open across a hub restart onto a new build is on old code. It compares its
// build with the hub's 05b H-1 `staff_build` (non-guest /health) and, once they differ ("stale"):
// - reloads itself at the first safe moment (no open sheet / dialog, no busy mark such as a cart with lines; KDS: no
//   station command waiting for its answer), checked every SAFE_POLL_MS;
// - until then the page shows "New version — send this order, then reload" with Reload (the cart is its device
//   draft, so it survives the reload);
// - every command the page would send is refused on the device (`CLIENT_RELOAD_REQUIRED`, local, never on the wire)
//   and shown as "Reload first", never a silent no-op.

/** the slow check (05b M-13's 10 min); the page also checks at load, on each socket (re)connect and after a sign-in */
export const VERSION_CHECK_MS = 600_000;
/** while stale: how often the page looks for its safe moment */
export const SAFE_POLL_MS = 2_000;

/** the device's own refusal of a command while stale (as CLIENT_SESSION_WITHOUT_ACTOR: status 0, `local`) */
export const RELOAD_FIRST_CODE = 'CLIENT_RELOAD_REQUIRED';

export function reloadFirstError(): Extract<HubError, { kind: 'api' }> {
  return { kind: 'api', status: 0, code: RELOAD_FIRST_CODE, details: { local: true } };
}

export function isReloadFirst(error: HubError): boolean {
  return error.kind === 'api' && error.status === 0 && error.code === RELOAD_FIRST_CODE;
}

export type NewVersionAction = 'none' | 'reload' | 'banner';

/** a missing or empty build on either side → nothing; differ + safe → reload; differ + busy → the banner */
export function newVersionAction(o: { pageBuild: string | null | undefined; hubBuild: string | null | undefined; safe: boolean }): NewVersionAction {
  if (typeof o.pageBuild !== 'string' || o.pageBuild === '' || typeof o.hubBuild !== 'string' || o.hubBuild === '') return 'none';
  if (o.pageBuild === o.hubBuild) return 'none';
  return o.safe ? 'reload' : 'banner';
}

const DIALOG = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]';

/** an open sheet or dialog on the page (the kit's sheets and dialogs carry role="dialog" / aria-modal) */
export function dialogOpen(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): boolean {
  return doc?.querySelector(DIALOG) != null;
}

// what else makes the moment unsafe (the order screen: its cart has lines); one page, one set
const busy = new Set<string>();

export function markBusy(key: string, on: boolean): void {
  if (on) busy.add(key);
  else busy.delete(key);
}

export function anyBusy(): boolean {
  return busy.size > 0;
}

/** the hub's `staff_build` from non-guest /health; null on anything else (no answer, guest, no build) */
export async function readHubBuild(fetchFn: (input: string) => Promise<Response>): Promise<string | null> {
  try {
    const res = await fetchFn('/health');
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: { staff_build?: unknown } } | null;
    const build = body?.data?.staff_build;
    return typeof build === 'string' && build !== '' ? build : null;
  } catch {
    return null;
  }
}

export interface VersionWatchTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface VersionWatchDeps {
  /** the page's own build (the `pos-staff-build` meta), null = none (nothing is checked); 'first' = the KDS: the first build read after load */
  pageBuild: string | null | 'first';
  readHubBuild: () => Promise<string | null>;
  /** no open sheet / dialog, nothing mid-action */
  safe: () => boolean;
  reload: () => void;
  timers: VersionWatchTimers;
}

export interface VersionWatch {
  /** compare once (load, socket up, sign-in) */
  check(): Promise<void>;
  /** the slow check every VERSION_CHECK_MS, and answers acted on, until the returned stop (StrictMode-safe) */
  start(): () => void;
  stale(): boolean;
  /** the banner's Reload */
  reloadNow(): void;
  subscribe(listener: () => void): () => void;
}

export function createVersionWatch(d: VersionWatchDeps): VersionWatch {
  let own: string | null = d.pageBuild === 'first' ? null : d.pageBuild;
  let isStale = false;
  let reloaded = false;
  let running = false;
  let slow: unknown = null;
  let poll: unknown = null;
  const listeners = new Set<() => void>();

  const reload = () => {
    if (reloaded || !running) return;
    reloaded = true;
    if (poll !== null) d.timers.clearTimeout(poll);
    poll = null;
    d.reload();
  };
  const lookForSafe = () => {
    poll = d.timers.setTimeout(() => {
      poll = null;
      if (!running || reloaded) return;
      if (d.safe()) reload();
      else lookForSafe();
    }, SAFE_POLL_MS);
  };
  const checks = () => d.pageBuild !== null;

  const watch: VersionWatch = {
    async check() {
      if (!checks() || !running || reloaded) return;
      const hub = await d.readHubBuild();
      if (!running || reloaded) return;
      if (own === null) {
        // the KDS: its own build is the first one the hub names after load
        if (d.pageBuild === 'first' && hub !== null) own = hub;
        return;
      }
      const action = isStale ? (d.safe() ? 'reload' : 'banner') : newVersionAction({ pageBuild: own, hubBuild: hub, safe: d.safe() });
      if (action === 'none') return;
      if (!isStale) {
        isStale = true;
        for (const l of [...listeners]) l();
      }
      if (action === 'reload') reload();
      else if (poll === null) lookForSafe();
    },
    start() {
      running = true;
      const loop = () => {
        slow = d.timers.setTimeout(() => {
          void watch.check();
          loop();
        }, VERSION_CHECK_MS);
      };
      if (checks() && slow === null) loop();
      if (isStale && poll === null && !reloaded) lookForSafe();
      return () => {
        running = false;
        if (slow !== null) d.timers.clearTimeout(slow);
        if (poll !== null) d.timers.clearTimeout(poll);
        slow = null;
        poll = null;
      };
    },
    stale: () => isStale,
    reloadNow: () => reload(),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return watch;
}
