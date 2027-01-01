import type { Slot, SlotBox } from '../kds/fixed-grid';

/**
 * ⚠️ 03b v1.0.46 KR3-16 (Pass redesign round 3, part 2; design `Final`, owner-approved layout (c)): THE layout of the Pass
 * cards — columns of cards as tall as their dishes, a long order sideways. `PassScreen` is the only place that lays out
 * Pass cards and it lays them out only through these functions:
 * - `passColumns(width)`: how many columns the cards' area holds (300 px each, gap 12, at most 4);
 * - `cardSpan(rows, cols)`: how many columns a card takes (a card of more than 8 rows grows sideways, ≤ 3);
 * - `dishColumns(groups, n)`: inside a wide card, the station groups cut into `n` contiguous dish columns;
 * - `fitsGap(gap, span, h)`: a new card takes a gap only when the gap is its span and at least its height;
 * - `placeCards(slots, cards, kept, cols)`: every slot's box (column, span, top, height) in the slot store's order;
 * - `heightStep(...)`: when a card's new height is applied (at once for the card the finger tapped, else after the guard).
 * Was (v1.0.40 KQ23-15 (1) – v1.0.45): one card height for the screen (`PASS_GRID`, `fixedCardHeight`), the lines scrolling
 * inside each card.
 */
export const PASS_LAYOUT = Object.freeze({
  /** the narrowest column (px) */
  colMin: 280, // ⚠️ KR3-16 (1): 1280 × 800 keeps 4 columns once the page's padding and scroll bar are off (~1222 px)
  /** px between columns and between cards in a column */
  gap: 12,
  /** at most this many columns (1333 × 728 → 4 of ~316 px) */
  maxCols: 4,
  /** a card of more rows than this is long ("7 of 15 done") and grows sideways */
  longRows: 8,
  /** a wide card takes one column per this many rows… */
  rowsPerCol: 6,
  /** …and at most this many columns */
  maxSpan: 3,
});

/** ⚠️ KR3-16 (1): the columns an area `width` px wide holds: 300 px each with 12 px gaps, 1–4 */
export function passColumns(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return PASS_LAYOUT.maxCols;
  const fit = Math.floor((width + PASS_LAYOUT.gap) / (PASS_LAYOUT.colMin + PASS_LAYOUT.gap));
  return Math.max(1, Math.min(PASS_LAYOUT.maxCols, fit));
}

/** ⚠️ KR3-16 (3): a card of `rows` rows spans 1 column up to 8 rows, else ⌈rows ÷ 6⌉, at most 3 and at most `cols` */
export function cardSpan(rows: number, cols: number): number {
  if (rows <= PASS_LAYOUT.longRows) return 1;
  return Math.max(1, Math.min(PASS_LAYOUT.maxSpan, cols, Math.ceil(rows / PASS_LAYOUT.rowsPerCol)));
}

/** a station group's weight in a dish column: its heading (half a row) and its rows */
export const groupWeight = (rows: number): number => rows + 0.5;

/**
 * ⚠️ KR3-16 (3): the station groups (in the point's order, with their row counts) cut into `n` contiguous runs — a group
 * never splits — so the heaviest run is as light as it can be (ties: the earlier cut, so the first columns are the fuller).
 * Returns the group indexes of each dish column; never an empty column while there are groups enough.
 */
export function dishColumns(rows: readonly number[], n: number): number[][] {
  const k = Math.max(1, Math.min(n, rows.length));
  if (rows.length === 0) return [[]];
  const w = rows.map(groupWeight);
  const pre = [0];
  for (const x of w) pre.push(pre[pre.length - 1]! + x);
  const sum = (a: number, b: number) => pre[b]! - pre[a]!;
  // best[j][i]: the lightest heaviest run cutting groups [0, i) into j runs; cut[j][i]: where the last run starts
  const best: number[][] = Array.from({ length: k + 1 }, () => Array<number>(rows.length + 1).fill(Infinity));
  const cut: number[][] = Array.from({ length: k + 1 }, () => Array<number>(rows.length + 1).fill(0));
  best[0]![0] = 0;
  for (let j = 1; j <= k; j += 1) {
    for (let i = j; i <= rows.length; i += 1) {
      for (let s = j - 1; s < i; s += 1) {
        const v = Math.max(best[j - 1]![s]!, sum(s, i));
        // strictly lighter wins; on a tie the later start (the earlier columns keep more)
        if (v < best[j]![i]! || (v === best[j]![i]! && s > cut[j]![i]!)) {
          best[j]![i] = v;
          cut[j]![i] = s;
        }
      }
    }
  }
  const out: number[][] = [];
  let i = rows.length;
  for (let j = k; j >= 1; j -= 1) {
    const s = cut[j]![i]!;
    out.unshift(Array.from({ length: i - s }, (_, x) => s + x));
    i = s;
  }
  return out;
}

/**
 * a slot's kept box (the slot store keeps it with the slot, KQ25-1): its column and span, the height it was last placed
 * at (`h`: what a gap keeps when its card leaves) and the least height it holds (`min`: the gap a new card took).
 */
export type { SlotBox as Box } from '../kds/fixed-grid';

/** ⚠️ KR3-16 (4): a new card of `span` columns and `h` px takes the gap `gap` only when it is the same span and as tall */
export function fitsGap(gap: SlotBox | undefined, span: number, h: number): boolean {
  return gap !== undefined && gap.span === span && gap.h >= h;
}

export interface CardSize {
  span: number;
  /** the card's height now (px): applied (measured), or estimated before its first draw */
  h: number;
}

export interface Placed {
  key: string;
  /** the slot is an empty gap (a card that left), drawn as nothing */
  gap: boolean;
  /** the first column (0 = the inline start: the left in English, the right in Urdu) */
  col: number;
  span: number;
  top: number;
  /** the slot's height: the card's own, or more when it took a taller gap */
  h: number;
}

/**
 * ⚠️ KR3-16 (4): every slot's place, in the slot store's order. A slot with a kept box keeps its column (moved in only
 * when the columns got fewer); a card that took a gap (`slot.took`) starts from that gap's box; a new slot goes to the
 * column run whose bottom is highest up (the first on a tie). Its top is the lowest bottom of its columns among the slots
 * before it. A gap keeps its box. Returns the places, the boxes to keep, and the height of the whole.
 */
export function placeCards(
  slots: readonly Slot[],
  cards: ReadonlyMap<string, CardSize>,
  kept: ReadonlyMap<string, SlotBox>,
  cols: number,
  gap: number = PASS_LAYOUT.gap,
): { placed: Placed[]; boxes: Map<string, SlotBox>; height: number } {
  const n = Math.max(1, cols);
  const bottoms = Array<number>(n).fill(0);
  const placed: Placed[] = [];
  const boxes = new Map<string, SlotBox>();
  for (const slot of slots) {
    const tookBox = slot.took === undefined ? undefined : kept.get(slot.took);
    const was = kept.get(slot.key) ?? (tookBox === undefined ? undefined : { ...tookBox, min: tookBox.h });
    const card = slot.gap ? undefined : cards.get(slot.key);
    if (card === undefined && was === undefined) continue; // a gap with no box (an older map), or a card not measured
    const span = Math.min(n, card?.span ?? was!.span);
    const same = was !== undefined && was.span === span;
    const min = same ? was.min : 0;
    const h = card === undefined ? was!.h : Math.max(card.h, min);
    let col: number;
    if (was !== undefined) col = Math.max(0, Math.min(was.col, n - span));
    else {
      col = 0;
      let best = Infinity;
      for (let c = 0; c + span <= n; c += 1) {
        const top = Math.max(...bottoms.slice(c, c + span));
        if (top < best) {
          best = top;
          col = c;
        }
      }
    }
    const top = Math.max(...bottoms.slice(col, col + span));
    for (let c = col; c < col + span; c += 1) bottoms[c] = top + h + gap;
    placed.push({ key: slot.key, gap: card === undefined, col, span, top, h });
    boxes.set(slot.key, { col, span, h, min });
  }
  return { placed, boxes, height: Math.max(0, ...bottoms.map((b) => b - gap)) };
}

/**
 * ⚠️ 03b v1.0.55 KR4-7: how many cards Tidy would give another column because the cards stand in fewer columns than there
 * is room for (the screen was upright and turned back: every card keeps column 1); 0 = they use all the room. `keys` is the
 * true order, the one Tidy lays out in. A card with no box yet (it comes with this draw) is not counted.
 */
export function spreadable(keys: readonly string[], boxes: ReadonlyMap<string, SlotBox>, spans: ReadonlyMap<string, number>, cols: number): number {
  const known = keys.filter((k) => boxes.has(k));
  const cards = new Map(known.map((k) => [k, { span: spans.get(k) ?? boxes.get(k)!.span, h: boxes.get(k)!.h }]));
  const slots = known.map((key) => ({ key, gap: false }));
  const used = (placed: readonly Placed[]) => new Set(placed.flatMap((p) => Array.from({ length: p.span }, (_, i) => p.col + i))).size;
  const now = placeCards(slots, cards, boxes, cols).placed;
  const tidy = placeCards(slots, cards, new Map(), cols).placed;
  return used(now) >= used(tidy) ? 0 : now.filter((p, i) => p.col !== tidy[i]!.col).length;
}

/**
 * ⚠️ KR3-16 (5), KR3-23: whether a card's measured height (≠ its applied height) is applied to the layout now: when no
 * finger has touched the cards for the guard; otherwise at `waitUntil` (the guard's end), so nothing moves under a finger
 * — the tapped card's own change too (Ready to serve after its last Done), since applying it would push the cards under
 * it. The tapped card is DRAWN at its new height at once, over the gap under it (`overDrawn`); the layout follows.
 */
export function heightStep(_key: string, ctx: { tapped: string | null; touching: boolean; lastTouchMs: number | null; nowMs: number; guardMs: number }): { now: true } | { now: false; waitUntil: number | null } {
  if (ctx.touching) return { now: false, waitUntil: null };
  if (ctx.lastTouchMs !== null && ctx.nowMs - ctx.lastTouchMs < ctx.guardMs) return { now: false, waitUntil: ctx.lastTouchMs + ctx.guardMs };
  return { now: true };
}

/**
 * ⚠️ KR3-23: the height a card is drawn at while its layout height waits (heightStep): a card the finger tapped since its
 * height was last applied (`tapped`; a tap on another card does not hide it again) shows its measured height at once (on top of what is under it, never moving it); every other card keeps its applied height
 * (clipped) until the guard ends.
 */
export function overDrawn(key: string, applied: number, measured: number | undefined, tapped: ReadonlySet<string>): number | null {
  if (!tapped.has(key) || measured === undefined || measured === applied) return null;
  return measured;
}

/**
 * ⚠️ KR3-23 (owner 2026-12-15): the room the layout keeps free under a card for the parts it will show later, so nothing
 * under it moves when they come: the foot (Ready to serve, 64 px) and the status line (the Ready's Undo, a message,
 * 44 px). A part already shown keeps no extra room (it is in the card's own height).
 */
export const CARD_RESERVE = Object.freeze({ foot: 64, strip: 44, /** ⚠️ 03b v1.0.55 KR4-2, KR4-7: the head's "Karahi 8 min late" on its second line */ late: 20, /** a late word's second line, or under a dish name that already wraps */ say: 18, /** an Urdu late row is this much taller than 48 */ ur: 6 });

/** ⚠️ KR3-23: a card's height in the layout: its drawn height + the room for the parts it does not show yet */
export function layoutHeight(drawn: number, shows: { foot: boolean; strip: boolean; /** ⚠️ KR4-7: absent = nothing can turn late any more */ late?: { head: boolean; /** px the open rows may still grow by */ rows: number } }): number {
  const late = shows.late === undefined ? 0 : (shows.late.head ? 0 : CARD_RESERVE.late) + shows.late.rows;
  return drawn + late + (shows.foot ? 0 : CARD_RESERVE.foot) + (shows.strip ? 0 : CARD_RESERVE.strip);
}

/** px of a card's parts before its first draw (pass-r3.css): the head, a station heading, a dish row, the foot, a message */
export const CARD_PX = Object.freeze({ head: 72, heading: 24, row: 48, foot: 66, msg: 44, pad: 8 });

/** ⚠️ KR3-16: a card's estimated height before it is drawn (its tallest dish column's headings and rows, the foot) */
export function estimateHeight(columns: ReadonlyArray<{ headings: number; rows: number }>, extra: { foot: boolean; msgs: number }): number {
  const body = Math.max(0, ...columns.map((c) => c.headings * CARD_PX.heading + c.rows * CARD_PX.row));
  return CARD_PX.head + body + (extra.foot ? CARD_PX.foot : 0) + extra.msgs * CARD_PX.msg + CARD_PX.pad;
}
