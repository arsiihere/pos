import { t, type MessageKey } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { timeText } from '../../../alerts/labels';
import type { IconName } from '../../../alerts/ui';
import type { LineView, SeatingLine } from '../contracts';

// 02b v1.0.11 §8 Table view (frame Stages, handoff Q4): a line's stage as an icon + a word + a colour, from the hub's
// `stage` / `fired` (seating-orders, order-view) and the line's own counters. Pure; the screens draw it.

export type StageTone = 'mute' | 'info' | 'warn' | 'ok' | 'danger' | 'brand';

export interface Stage {
  key: MessageKey;
  tone: StageTone;
  icon: IconName;
  /** hub-clock ms for "Served · {time}" */
  at?: number;
  /** ⚠️ 05 v1.0.61 QA8-9: the printer of "Not printed · {printer}" */
  printer?: string;
  /** ⚠️ 02b v1.0.42 DN-4 (02a v1.1.15 DN-22): who served it, "Served · Owais" */
  by?: string;
}

export interface Badge {
  text: string;
  tone: StageTone;
  icon: IconName;
}

export const isServed = (line: LineView & { stage?: SeatingLine['stage'] }): boolean => line.served_at !== null || line.stage === 'served';
/** ⚠️ 02a v1.1.31 DN-95 (QA23-9): really served to the guest — closed by a return (`refunded`, 02b DN-B78) never counts
 *  as served; the one predicate of every "Served" count, badge and chip */
export const isServedToGuest = (line: LineView & { stage?: SeatingLine['stage'] }): boolean => isServed(line) && line.refunded !== true;

/** ⚠️ 02a v1.1.31 DN-95 (QA23-9): a round's top-level live lines, served (to the guest) and refunded — the round
 *  header's "Served · {served} items · {refunded} refunded" */
export function roundServedCounts(lines: readonly LineView[]): { served: number; refunded: number } {
  // ⚠️ 02a v1.1.33 DN-104 (QA25T-21): in dishes (units, `dishCount`), the ready box's unit — was lines ("11 items" beside
  // the box's "14 dishes")
  const refunded = dishCount(lines.filter((l) => l.refunded === true));
  return { served: dishCount(lines) - refunded, refunded };
}

/**
 * ⚠️ 02a v1.1.33 DN-104 (QA25T-21): THE dish count of the waiter's screens — Σ live units of the dish lines (a deal
 * counts its parts, never its header; an option child never counts on its own). The ready box, the Serve slot, "Served
 * all n" (02a `serveGroups`, Σ live_units) and the round header's "Served · n dishes" count this one unit.
 */
export function dishCount(lines: readonly Pick<LineView, 'line_kind' | 'live_units'>[]): number {
  return lines.reduce((n, l) => (l.line_kind === 'deal' || l.line_kind === 'option_child' || l.live_units <= 0 ? n : n + l.live_units), 0);
}
export const isWeightPending = (line: LineView): boolean => line.quantity === null;
export const isReady = (line: SeatingLine): boolean => line.stage === 'done';

/**
 * ⚠️ 02b v1.0.45 DN-B41 (QA2 D2-1; lane lead H-6): the round's food can run late — the hub's per-round `in_flight`; an
 * older hub (field absent) → some live, unserved food line is fired, weighed and not yet done (a dish at the Pass is
 * not in flight). The one input to `@pos/domain` waiterLate on the sheet, the round line and the token.
 */
export const roundInFlight = (o: { in_flight?: boolean; lines: readonly SeatingLine[] }): boolean =>
  o.in_flight ??
  o.lines.some((l) => l.is_food && l.line_kind !== 'deal' && !isServed(l) && l.live_units > 0 && l.fired && l.stage !== 'done' && !isWeightPending(l));
const isReturned = (line: SeatingLine): boolean => line.stage === 'returned' || line.returned_units > 0;

/** The stage word of a line, or null where the frame shows none (a deal header, a no-station child, a removed line). */
/**
 * ⚠️ 02a v1.1.15 DN-22 (QA D1-31; frame SheetNaan `nn.held`): `held` — the line's round is on the hold (02b S6b): a line
 * the kitchen has not got reads "Held" ("held — after karahi" in a round sent after the karahi), never "Later".
 */
export type HeldRound = 'held' | 'after' | null;

export function lineStage(line: SeatingLine, held: HeldRound = null): Stage | null {
  if (line.line_kind === 'deal') return null;
  if (line.live_units === 0 || line.stage === 'removed' || line.stage === 'voided') return null;
  if (isWeightPending(line)) return { key: 'stage.weight_pending', tone: 'warn', icon: 'warn' };
  if (isReturned(line)) return { key: 'stage.sent_back', tone: 'danger', icon: 'undo' };
  if (line.zone_served) return { key: 'stage.counter_served', tone: 'ok', icon: 'tray' };
  if (isServed(line)) {
    // ⚠️ 02b v1.0.58 DN-B78 (05 v1.0.84 QA22-1): closed by its return — never "Served" (the dish was never handed over)
    if (line.refunded === true) return { key: 'stage.refunded', tone: 'mute', icon: 'undo' };
    if (line.stage === 'out_of_engine') return { key: 'stage.served_closed', tone: 'mute', icon: 'lock' };
    const by = (line as { served_by_name?: string | null }).served_by_name;
    return { key: 'stage.served', tone: 'mute', icon: 'check', ...(line.served_at === null ? {} : { at: line.served_at }), ...(typeof by === 'string' && by !== '' ? { by } : {}) };
  }
  switch (line.stage) {
    case 'added':
      // ⚠️ 05 v1.0.61 QA8-9 (R8-9): "Sent to kitchen" only when its ticket printed — else "Not printed · Kitchen printer"
      if (line.fired && typeof line.not_printed_on === 'string') return { key: 'stage.not_printed', tone: 'warn', icon: 'warn', printer: line.not_printed_on };
      if (!line.fired && held !== null) return { key: held === 'after' ? 'stage.held_after' : 'stage.held', tone: 'warn', icon: 'clock' };
      return line.fired ? { key: 'stage.sent', tone: 'info', icon: 'send' } : { key: 'stage.later', tone: 'mute', icon: 'clock' };
    case 'cooking':
      return { key: 'stage.cooking', tone: 'warn', icon: 'pulse' };
    case 'done':
      return { key: 'stage.ready', tone: 'ok', icon: 'checkc' };
    case 'out_of_engine':
      return { key: 'stage.not_tracked', tone: 'mute', icon: 'info' };
    default:
      // never in the engine: a no-station line; an option child with no station follows its parent
      return line.line_kind === 'option_child' ? null : { key: 'stage.no_kitchen', tone: 'mute', icon: 'info' };
  }
}

/** ⚠️ 02a v1.1.33 DN-103: a line's place on the floor (02a `serveWhere`: handed over, the counter's, at the Pass; null = none) */
export type LinePlace = 'with_you' | 'counter' | 'at_pass' | null;

/**
 * ⚠️ 02a v1.1.33 DN-103 (QA25T-16): THE line chip — the line's hand-over before its engine stage. Served (and its
 * kinds) first, then the place from 02a's `serveWhere` (DN-94: the one function behind the ready box) — "With you",
 * "Ready at the Pass", "Counter ready" — then the engine stage (`lineStage`). "Not tracked" (the engine let the order
 * go, `out_of_engine`) only for a line neither handed over nor served. `place` null = no tile known: the stage alone.
 */
export function lineChip(line: SeatingLine, place: LinePlace, held: HeldRound = null): Stage | null {
  const stage = lineStage(line, held);
  if (place === null || stage === null) return stage;
  if (isServed(line) || line.zone_served || isReturned(line) || isWeightPending(line)) return stage;
  if (place === 'with_you') return { key: 'stage.with_you', tone: 'ok', icon: 'check' };
  if (place === 'counter') return { key: 'stage.counter_ready', tone: 'ok', icon: 'tray' };
  return { key: 'stage.at_pass', tone: 'ok', icon: 'checkc' };
}

export function stageText(stage: Stage, utcOffsetMs: number): string {
  if (stage.key === 'stage.not_printed') return fill(t('stage.not_printed'), { printer: stage.printer ?? '' });
  if (stage.key !== 'stage.served') return t(stage.key);
  // ⚠️ 02b v1.0.42 DN-4 (02a v1.1.15 DN-22): a line served by a person names them
  if (stage.by !== undefined) return fill(t('stage.served_by'), { name: stage.by });
  // "Served" alone when the hub has no time for it
  return stage.at === undefined ? t('orders.served') : fill(t('stage.served'), { time: timeText(stage.at, utcOffsetMs) });
}

/** The line's badges (frame Stages "Line badges"). */
export function lineBadges(line: LineView): Badge[] {
  const out: Badge[] = [];
  if (line.comped_units > 0) out.push({ text: fill(t('stage.badge.comped'), { n: String(line.comped_units) }), tone: 'brand', icon: 'checkc' });
  if (line.live_units === 0 && (line.removed_units > 0 || line.voided_units > 0)) out.push({ text: t('stage.badge.removed'), tone: 'mute', icon: 'x' });
  if (line.return_of !== null) out.push({ text: t('stage.badge.replacement'), tone: 'info', icon: 'repeat' });
  return out;
}

/**
 * 02b §3.7: Mark served takes a fired line, a line of an order out of the engine (O16) or a no-station line; never a
 * deal header (AD-29), a served, removed or returned line. A no-station option child goes with its parent.
 */
export function servable(line: SeatingLine): boolean {
  if (line.line_kind === 'deal' || line.live_units === 0 || isServed(line) || isReturned(line)) return false;
  if (line.stage === 'removed' || line.stage === 'voided') return false;
  if (line.stage === null) return line.line_kind !== 'option_child';
  return line.fired || line.stage === 'out_of_engine';
}

/**
 * 02b §3.5 stage 1, as the hub's RemoveItems checks it (remove-items.ts stageCheck): a line of an order still in the
 * engine whose engine stage is `added` (fired or not), or a line the engine never held (a no-station line: stage
 * null) that is not served yet. A deal header, or an item with option children, only when every live line the
 * remove cascades to passes the same check (§3.4 deal actions). A zone-served line is undone from the table view
 * (zone undo, 27a3), not here.
 */
function lineAtStageOne(line: SeatingLine): boolean {
  if (line.live_units === 0 || line.zone_served) return false;
  // ⚠️ 02b v1.0.61 DN-B82 (QA24-6 MINOR): a line whose kitchen ticket printed is past stage 1 — the hub's own check
  // (readOrder `ticket_printed`, 409 ITEM_WRONG_STAGE { stage: 'printed' }); never offered as "not cooking yet"
  if (line.ticket_printed === true) return false;
  // ⚠️ 02b v1.0.64 DN-B89 (owner ruling 2026-12-14): on a printed check bill — the hub refuses it `check_printed`
  if (line.check_printed === true) return false;
  if (line.stage === null) return line.served_at === null;
  return line.stage === 'added';
}

/** the live lines a remove of `line` cascades to (a deal's parts, an item's option children) */
function cascade(line: SeatingLine, orderLines: readonly SeatingLine[]): SeatingLine[] {
  const childKind = line.line_kind === 'deal' ? 'deal_part' : line.line_kind === 'item' ? 'option_child' : null;
  return childKind === null ? [] : orderLines.filter((l) => l.parent_order_item_id === line.order_item_id && l.line_kind === childKind && l.live_units > 0);
}

export function atStageOne(line: SeatingLine, orderLines: readonly SeatingLine[]): boolean {
  if (line.live_units === 0 || line.zone_served) return false;
  const children = cascade(line, orderLines);
  if (line.line_kind === 'deal') return children.length > 0 && children.every(lineAtStageOne);
  return lineAtStageOne(line) && children.every(lineAtStageOne);
}

/**
 * ⚠️ 02b v1.0.61 DN-B82 (QA24-6): why a line is not a free removal — THE words' rule for every Remove dialog (the table
 * view's `RemoveSheet`, the takeaway's `TkRemove`): `'printed'` = its kitchen ticket (or one it cascades to) printed
 * ("Ticket printed · use Void"), `'cooking'` = past stage 1 otherwise ("Already cooking — use Void"); null = free
 * (`atStageOne`, the hub's stage check). ⚠️ 02b v1.0.64 DN-B89: `'check_printed'` = it (or a line it cascades to)
 * appeared on a printed check bill ("On the printed check bill · use Void"), first: once the customer saw the total,
 * taking a line off is a void whatever the kitchen did.
 */
export type RemoveBlock = 'check_printed' | 'printed' | 'cooking';
export function removeBlock(line: SeatingLine, orderLines: readonly SeatingLine[]): RemoveBlock | null {
  if (atStageOne(line, orderLines)) return null;
  const touched = [line, ...cascade(line, orderLines)];
  if (touched.some((l) => l.check_printed === true && l.live_units > 0)) return 'check_printed';
  return touched.some((l) => l.ticket_printed === true && l.live_units > 0) ? 'printed' : 'cooking';
}

/** ⚠️ 02b v1.0.64 DN-B89: the Remove row's words for a line that is not a free removal (every Remove dialog) */
export const REMOVE_BLOCK_KEY = { check_printed: 'remove.check_void', printed: 'remove.printed_void', cooking: 'remove.use_void' } as const;

/** 02b §6.16 (AD-39 R3) ready n / m over the order's lines: deal headers left out, ready = served or done. */
export function readyCount(lines: readonly (LineView & { stage?: SeatingLine['stage'] })[]): { n: number; m: number } {
  const counted = lines.filter((l) => l.line_kind !== 'deal' && l.live_units > 0);
  return { n: counted.filter((l) => isServed(l) || l.stage === 'done').length, m: counted.length };
}

/** Q-7: the plain options as one muted line, or null when the hub sends none (H2 not there yet, or no options). */
export function optionsText(line: LineView): string | null {
  const options = line.options ?? [];
  if (options.length === 0) return null;
  return `+ ${options.map((o) => (o.quantity > 1 ? `${o.name} ×${o.quantity}` : o.name)).join(' · ')}`;
}
