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
}

export interface MotionMemory {
  /** the motions to show now, by card key; call once per view (idempotent for the same view and time) */
  step(cards: readonly MotionInput[], nowMs: number): ReadonlyMap<string, CardMotion>;
  /** forget everything: the next view is a first view (a catch-up) */
  reset(): void;
}

export function motionOf(): MotionMemory {
  let prev: Map<string, { ready: boolean; late: string | null }> | null = null;
  const seen = new Set<string>();
  const active = new Map<string, { kind: CardMotion; until: number }>();
  return {
    reset() {
      prev = null;
      seen.clear();
      active.clear();
    },
    step(cards, nowMs) {
      for (const [k, a] of active) if (a.until <= nowMs) active.delete(k);
      if (prev !== null) {
        for (const c of cards) {
          const p = prev.get(c.key);
          let kind: CardMotion | null = null;
          if (!seen.has(c.key)) kind = 'new';
          else if (p !== undefined && c.late !== null && p.late !== c.late) kind = 'late';
          else if (p !== undefined && c.ready && !p.ready) kind = 'ready';
          if (kind !== null && !active.has(c.key) && active.size < MAX_AT_ONCE) active.set(c.key, { kind, until: nowMs + MOTION_MS[kind] });
        }
      }
      for (const c of cards) seen.add(c.key);
      prev = new Map(cards.map((c) => [c.key, { ready: c.ready, late: c.late }]));
      return new Map([...active].map(([k, a]) => [k, a.kind]));
    },
  };
}
