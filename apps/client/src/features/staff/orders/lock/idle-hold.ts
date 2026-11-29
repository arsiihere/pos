// ⚠️ 03b v1.0.22 §3.4a, 01b v1.15 §6.3a (owner 2026-11-29 QA-R4, ruling R4-1): the page's idle hold — the Pass screen
// sets it while it shows an open bag (a card with a line not handed over); the device idle lock never closes while it
// is set, and counts the idle time from its release. One per staff page (keyed by its live bus). The hub holds the
// session the same way on its own (it is never bypassed by a page that does not set this).

export interface IdleHold {
  held(): boolean;
  set(held: boolean): void;
  subscribe(listener: () => void): () => void;
}

export function createIdleHold(): IdleHold {
  let held = false;
  const listeners = new Set<() => void>();
  return {
    held: () => held,
    set(next) {
      if (next === held) return;
      held = next;
      for (const l of [...listeners]) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const perPage = new WeakMap<object, IdleHold>();

export function idleHoldOf(live: object): IdleHold {
  let hold = perPage.get(live);
  if (hold === undefined) perPage.set(live, (hold = createIdleHold()));
  return hold;
}
