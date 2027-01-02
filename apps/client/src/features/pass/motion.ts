// ⚠️ 03b v1.0.45 KR3-8 (design `Motion.webp`): which Pass card animates now. The motion itself is CSS (`[data-motion]` in
// pass-r3.css: a 1 s orange flash + ±2 px shake of the ⏱ mark when a card becomes late, one 1.2 s green glow
// when it becomes ready, a 0.3 s fade for a new order; never moving a card or a button; no loops; reduced motion =
// colour only). This module only decides who gets a motion: a CHANGE seen between two views (never what is already
// there at the first view or after a catch-up), at most MAX_AT_ONCE at once — a 4th change only changes colour.
// Its late state is the one rule's (marks.ts cardLate), its ready state bagState's.

export type CardMotion = 'late' | 'ready' | 'new';

export const MOTION_MS: Readonly<Record<CardMotion, number>> = { late: 1_000, ready: 1_200, new: 300 };
export const MAX_AT_ONCE = 3;

export interface MotionInput {
  key: string;
  ready: boolean;
  /** cardLate(...)?.kind, or null */
  late: string | null;
  /** ⚠️ 03b v1.0.46 KR3-18 / KR3-20: the card's rows that are late now (marks.ts dishLate `cooking_long` / `due_now`) */
  lateRows?: readonly string[];
  /** ⚠️ 03b v1.0.48 KQ28-6: the card's rows of a "Ready at once" (counter) station */
  counterRows?: readonly string[];
  /** 24 T-4: the card's dishes that were taken back, `id:when` — a new one brings no buzz and no flash with it */
  back?: readonly string[];
}

export interface MotionMemory {
  /** the motions to show now, by card key; call once per view (idempotent for the same view and time) */
  step(cards: readonly MotionInput[], nowMs: number): ReadonlyMap<string, CardMotion>;
  /** forget everything: the next view is a first view (a catch-up) */
  reset(): void;
  /** ⚠️ 03b v1.0.46 KR3-20: the rows flashing now (a row that became late; same MAX_AT_ONCE budget as the cards) */
  rows(): ReadonlySet<string>;
  /**
   * ⚠️ KR3-20: how many things BECAME late since the last call (a dish, an order, a ready order left waiting) — counted
   * even when the motion budget only changed their colour; the buzz / sound takes it once after each draw (buzz.ts). A
   * first view counts none.
   */
  takeBecameLate(): number;
  /**
   * ⚠️ 03b v1.0.48 KQ28-6 (owner ruling 17): how many counter rows ARRIVED since the last call — a counter row never seen
   * before, on a card already shown or on a new one; each row once; a first view (and a catch-up) counts none. The buzz /
   * sound takes it with takeBecameLate (buzz.ts: once per second, `pass_vibrate` / `pass_sound`).
   */
  takeCounterArrived(): number;
}

export function motionOf(): MotionMemory {
  let prev: Map<string, { ready: boolean; late: string | null }> | null = null;
  let prevRows: Set<string> | null = null;
  const seen = new Set<string>();
  const active = new Map<string, { kind: CardMotion; until: number }>();
  /** rows flashing (keys `row:<order_item_id>`), in the same budget as the cards */
  const activeRows = new Map<string, number>();
  let became = 0;
  const counterSeen = new Set<string>();
  let backSeen = new Set<string>();
  let arrived = 0;
  const busy = () => active.size + activeRows.size;
  return {
    reset() {
      prev = null;
      prevRows = null;
      seen.clear();
      active.clear();
      activeRows.clear();
      became = 0;
      counterSeen.clear();
      arrived = 0;
    },
    step(cards, nowMs) {
      for (const [k, a] of active) if (a.until <= nowMs) active.delete(k);
      for (const [k, until] of activeRows) if (until <= nowMs) activeRows.delete(k);
      const rowsNow = new Set(cards.flatMap((c) => c.lateRows ?? []));
      if (prev !== null) {
        for (const c of cards) {
          if ((c.back ?? []).some((b) => !backSeen.has(b))) continue; // 24 T-4
          const p = prev.get(c.key);
          let kind: CardMotion | null = null;
          if (!seen.has(c.key)) kind = 'new';
          else if (p !== undefined && c.late !== null && p.late !== c.late) kind = 'late';
          else if (p !== undefined && c.ready && !p.ready) kind = 'ready';
          if (kind === 'late') became += 1;
          if (kind !== null && !active.has(c.key) && busy() < MAX_AT_ONCE) active.set(c.key, { kind, until: nowMs + MOTION_MS[kind] });
          // ⚠️ KR3-20: a row of a card already on the screen that became late (a new card's rows only fade in with it)
          if (seen.has(c.key))
            for (const id of c.lateRows ?? []) {
              if (prevRows?.has(id) === true) continue;
              became += 1;
              if (!activeRows.has(id) && busy() < MAX_AT_ONCE) activeRows.set(id, nowMs + MOTION_MS.late);
            }
        }
      }
      for (const c of cards)
        for (const id of c.counterRows ?? []) {
          if (counterSeen.has(id)) continue;
          counterSeen.add(id);
          if (prev !== null && !(c.back ?? []).some((b) => b.startsWith(`${id}:`))) arrived += 1;
        }
      for (const c of cards) seen.add(c.key);
      prev = new Map(cards.map((c) => [c.key, { ready: c.ready, late: c.late }]));
      prevRows = rowsNow;
      backSeen = new Set(cards.flatMap((c) => c.back ?? []));
      return new Map([...active].map(([k, a]) => [k, a.kind]));
    },
    rows: () => new Set(activeRows.keys()),
    takeBecameLate: () => {
      const n = became;
      became = 0;
      return n;
    },
    takeCounterArrived: () => {
      const n = arrived;
      arrived = 0;
      return n;
    },
  };
}
