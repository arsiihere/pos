import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Slot, StableSlots } from '../kds/fixed-grid';
import { HANDOVER_GUARD_MS } from '../kds/actions/tap-rule';
import { CARD_RESERVE, heightStep, layoutHeight, overDrawn, passColumns, placeCards, PASS_LAYOUT, type CardSize } from './layout';

// ⚠️ 03b v1.0.46 KR3-16 (layout (c), owner-approved; design `Final.webp`): the ONE place that lays out Pass cards.
// - columns from the area's width (pass/layout.ts passColumns: ~300 px each, at most 4);
// - a card as tall as its dishes (measured; never an inner scroll), wide cards span 2–3 columns (cardSpan);
// - places from pass/layout.ts placeCards: a card keeps its column from arrival to hand-over, a card that left keeps its
//   box as a gap, a new card takes the first gap it fits (StableSlots.arrange `fits`) else the first free place, Tidy packs;
// - nothing moves under a finger: a height change waits while a finger is down and for HANDOVER_GUARD_MS after it lifts
//   (heightStep); until then a card is clipped to its old height, except the card the finger tapped, drawn at its new
//   height on top of what is under it (KR3-23 overDrawn), so its own new button shows at once and nothing moves;
// - the page scrolls when the cards are taller than the area (`.pscroll`), never a card.
// Replaces 03b KQ23-15 (1), (2), KQ24-10, KQ26-8b's floor and KR3-10 / 11 / 14's card height (the equal-height grid).

export interface PassGridProps {
  /** the slots (StableSlots.arrange, with `fits`) */
  slots: readonly Slot[];
  /** each card's span and its estimated height (before it is measured) */
  sizes: ReadonlyMap<string, { span: number; est: number }>;
  /** the slot store: its kept boxes in, the boxes placed now out */
  store: Pick<StableSlots, 'boxes' | 'keepBoxes'>;
  /** the area's columns (portrait: 1) — absent = from its width */
  cols?: number;
  now: () => number;
  /** a card by key (null = not drawn) */
  card: (key: string, span: number) => ReactNode;
  className?: string;
  /** tell the screen how many columns there are now (for the spans and the `fits` it passes) */
  onCols?: (cols: number) => void;
  /** ⚠️ KR3-23: keep the room of a card's foot and status line free under it until it shows them (the Pass: true) */
  reserve?: boolean;
}

/** a row's height while its time showed, and its card's width then (another width: measured anew), by dish */
type KeptRows = Map<string, { w: number; h: number }>;
const TIME = '.pl__mk[data-mark="next_round"], .pl__mk[data-mark="due_now"]';

/**
 * ⚠️ 03b v1.0.55 KR4-7 (QA KR-10): a waiting dish's time leaves at Start; where its name beside the time took more lines than
 * the button is high (Urdu: two), the row got shorter and what is under it jumped up. A row keeps the height it had.
 */
function keepRows(card: HTMLElement, kept: KeptRows): void {
  const w = card.offsetWidth;
  for (const r of card.querySelectorAll<HTMLElement>('.pl[data-id]')) {
    const id = r.dataset['id']!;
    const was = kept.get(id);
    const live = !r.classList.contains('pl--muted');
    if (was !== undefined && (!live || was.w !== w)) kept.delete(id);
    if (live && r.querySelector(TIME) !== null) {
      r.style.minBlockSize = '';
      const h = r.getBoundingClientRect().height;
      if (h > 0) kept.set(id, { w, h: Math.max(h, kept.get(id)?.h ?? 0) });
    }
    const h = kept.get(id)?.h;
    r.style.minBlockSize = h === undefined ? '' : `${h}px`;
  }
}

/** ⚠️ 03b v1.0.55 KR4-7: a dish turning late moves no card — the room its words may still need (layout.ts CARD_RESERVE). */
function lateRoom(card: HTMLElement, kept: KeptRows): { late?: { head: boolean; rows: number } } {
  const open = [...card.querySelectorAll<HTMLElement>('.pl:not(.pl--muted)')];
  if (open.length === 0) return {};
  // a name on one line has the room inside its 48 px row; one that wraps grows by the late word's line
  // ("Not served yet · 30 min late" of a counter dish: two lines on a narrow card)
  const ur = card.closest('[lang="ur"]') !== null ? CARD_RESERVE.ur : 0;
  // ⚠️ KR4-7: a waiting row's time ("7:15 PM") narrows its name and is gone when the dish is late, so the name is measured
  // without it: else the room changed, and the cards below moved, the moment the time left
  const times = open.flatMap((r) => [...r.querySelectorAll<HTMLElement>(TIME)]);
  const held = open.filter((r) => kept.has(r.dataset['id'] ?? '')).map((r) => ({ r, h: r.getBoundingClientRect().height, min: r.style.minBlockSize }));
  for (const m of times) m.style.display = 'none';
  for (const { r } of held) r.style.minBlockSize = '';
  const wraps = new Map(open.map((r) => [r, (r.querySelector<HTMLElement>('.pl__t')?.offsetHeight ?? 0) > 34]));
  // what a row that keeps its height already has over its height without the time: that much less to reserve
  const has = new Map(held.map(({ r, h }) => [r, h - r.getBoundingClientRect().height]));
  for (const m of times) m.style.display = '';
  for (const { r, min } of held) r.style.minBlockSize = min;
  const rows = open.reduce((n, r) => {
    if (r.querySelector('.pl__say') !== null) return n;
    const lines = (wraps.get(r) === true ? 1 : 0) + (r.hasAttribute('data-counter') && card.offsetWidth < 340 ? 1 : 0);
    return n + Math.max(0, lines * CARD_RESERVE.say + ur - (has.get(r) ?? 0));
  }, 0);
  return { late: { head: card.querySelector('[data-late-mark="order"]') !== null, rows } };
}

export function PassGrid({ slots, sizes, store, cols: fixedCols, now, card, className, onCols, reserve = false }: PassGridProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  /** the heights the layout uses (applied), by key */
  const [applied, setApplied] = useState<ReadonlyMap<string, number>>(new Map());
  const measured = useRef(new Map<string, number>());
  const keptRows = useRef<KeptRows>(new Map());
  const appliedNow = useRef(applied);
  appliedNow.current = applied;
  const touch = useRef<{ down: boolean; tapped: string | null; last: number | null }>({ down: false, tapped: null, last: null });
  /** ⚠️ KR3-23: the cards tapped since their height was last applied (drawn over while the layout waits) */
  const tappedSince = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cols = fixedCols ?? passColumns(width);
  useEffect(() => onCols?.(cols), [cols, onCols]);

  /** apply every measured height that may change now; schedule the rest */
  const flush = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    let wait: number | null = null;
    setApplied((prev) => {
      let next: Map<string, number> | null = null;
      for (const [key, h] of measured.current) {
        if (prev.get(key) === h) continue;
        const step = heightStep(key, { tapped: touch.current.tapped, touching: touch.current.down, lastTouchMs: touch.current.last, nowMs: now(), guardMs: HANDOVER_GUARD_MS });
        if (step.now || !prev.has(key)) {
          (next ??= new Map(prev)).set(key, h);
          tappedSince.current.delete(key);
        }
        else if (step.waitUntil !== null) wait = wait === null ? step.waitUntil : Math.min(wait, step.waitUntil);
      }
      return next ?? prev;
    });
    if (wait !== null) timer.current = setTimeout(flush, Math.max(0, (wait as number) - now()) + 10);
  }, [now]);

  // the area's width
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** ⚠️ KR3-23: the tapped card drawn at its new height over what is under it while the layout waits (overDrawn) */
  const paintOver = useCallback(() => {
    const el = ref.current;
    if (el === null) return;
    for (const box of el.querySelectorAll<HTMLElement>(':scope > [data-slot-key]')) {
      const key = box.dataset['slotKey'] ?? '';
      const at = appliedNow.current.get(key);
      const m = measured.current.get(key);
      const over = at === undefined ? null : overDrawn(key, at, m, tappedSince.current);
      if (over === null) {
        if (box.dataset['over'] !== undefined) {
          delete box.dataset['over'];
          Object.assign(box.style, { minBlockSize: box.dataset['h'] ?? '', maxBlockSize: box.dataset['h'] ?? '' });
        }
        continue;
      }
      box.dataset['over'] = '';
      Object.assign(box.style, { minBlockSize: `${over}px`, maxBlockSize: `${over}px` });
    }
  }, []);

  // the cards' natural heights
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const read = () => {
      let changed = false;
      const seen = new Set<string>();
      for (const box of el.querySelectorAll<HTMLElement>(':scope > [data-slot-key]')) {
        const key = box.dataset['slotKey'] ?? '';
        const inner = box.firstElementChild as HTMLElement | null;
        if (inner === null) continue;
        seen.add(key);
        if (reserve) keepRows(inner, keptRows.current);
        // ⚠️ KR3-23: with `reserve`, the layout keeps the foot's and the status line's room under a card that does not
        // show them yet (its box is that much taller than the card), so they appear without moving anything
        const drawn = Math.ceil(inner.scrollHeight);
        const h = reserve ? layoutHeight(drawn, { foot: inner.querySelector(':scope > .pc__f') !== null, strip: inner.querySelector(':scope > .pc__slot:not(:empty)') !== null, ...lateRoom(inner, keptRows.current) }) : drawn;
        if (h > 0 && measured.current.get(key) !== h) {
          measured.current.set(key, h);
          changed = true;
        }
      }
      for (const key of [...measured.current.keys()]) if (!seen.has(key)) measured.current.delete(key);
      // a height still waiting for a finger (heightStep) is tried again at every draw too, not only by its timer
      const waiting = [...measured.current].some(([key, h]) => appliedNow.current.get(key) !== h);
      if (changed || (waiting && !touch.current.down)) flush();
      paintOver();
    };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(read);
    for (const box of el.querySelectorAll<HTMLElement>(':scope > [data-slot-key] > *')) ro.observe(box);
    return () => ro.disconnect();
  });

  // a finger on the cards: which card, and when it lifted
  useEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const down = (e: PointerEvent) => {
      const box = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-slot-key]');
      touch.current = { down: true, tapped: box?.dataset['slotKey'] ?? null, last: touch.current.last };
      if (touch.current.tapped !== null) tappedSince.current.add(touch.current.tapped);
    };
    const up = () => {
      if (!touch.current.down) return;
      // a card tapped before an earlier guard ended and unchanged since: no longer "tapped since" for a later change
      if (touch.current.last !== null && now() - touch.current.last >= HANDOVER_GUARD_MS) for (const k of [...tappedSince.current]) if (k !== touch.current.tapped && measured.current.get(k) === appliedNow.current.get(k)) tappedSince.current.delete(k);
      touch.current = { down: false, tapped: touch.current.tapped, last: now() };
      flush();
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, [flush, now]);

  const cards = new Map<string, CardSize>();
  for (const s of slots) {
    const z = s.gap ? undefined : sizes.get(s.key);
    if (z !== undefined) cards.set(s.key, { span: z.span, h: applied.get(s.key) ?? z.est });
  }
  const { placed, boxes, height } = placeCards(slots, cards, store.boxes(), cols, PASS_LAYOUT.gap);
  useEffect(() => store.keepBoxes(boxes));

  const gap = PASS_LAYOUT.gap;
  const colW = cols <= 0 ? 0 : (width - (cols - 1) * gap) / cols;
  // S35 d (no style attribute in the client): the places are written on the elements after each draw, as the old grid's
  // hook wrote --card-h; the CSS (pass-r3.css) makes each place absolute
  const boxOf = new Map(placed.map((p) => [p.key, p]));
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    // ⚠️ KR3-23: the grid never gets shorter than the part of it on screen — a shorter page would pull the scroll back
    // and move every card under the finger (a foot that goes, a card handed over at the bottom); it shrinks as the view
    // moves up, or at Tidy
    const view = el.closest<HTMLElement>('.pscroll');
    const seen = view === null ? 0 : Math.round(view.getBoundingClientRect().bottom - el.getBoundingClientRect().top);
    el.style.height = `${Math.max(height, Math.min(seen, parseFloat(el.style.height) || 0))}px`;
    for (const child of el.querySelectorAll<HTMLElement>(':scope > [data-place]')) {
      const p = boxOf.get(child.dataset['place'] ?? '');
      if (p === undefined) continue;
      child.dataset['h'] = `${p.h}px`;
      if (child.dataset['over'] !== undefined) delete child.dataset['over'];
      Object.assign(child.style, {
        insetBlockStart: `${p.top}px`,
        insetInlineStart: `${p.col * (colW + gap)}px`,
        inlineSize: `${p.span * colW + (p.span - 1) * gap}px`,
        minBlockSize: `${p.h}px`,
        maxBlockSize: `${p.h}px`,
      });
    }
    paintOver();
  });
  return (
    <div ref={ref} className={className} data-cols={cols}>
      {placed.map((p) =>
        p.gap ? (
          <div key={`gap:${p.key}`} className="pc pc--gap pslot" data-gap="" data-place={p.key} data-col={p.col} data-span={p.span} aria-hidden="true" />
        ) : (
          <div key={p.key} className="pslot" data-slot-key={p.key} data-place={p.key} data-col={p.col} data-span={p.span}>
            {card(p.key, p.span)}
          </div>
        ),
      )}
    </div>
  );
}
