import { DomainError } from '@pos/domain';
import { calculateETA, checkOrderable, openDayStartMs, paddingOf, reserveStock, type EngineState, type ProposedLine } from '@pos/engine';
import type { BranchConfig, ItemAddedPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Writer } from '../../engine-host/writer.js';
import type { Clock } from '../../lib/clock.js';
import { hubTime } from '../../lib/hub-time.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { buildSubmit } from '../build-submit.js';
import { expandParts } from '../expand-parts.js';
import {
  checkOrderFields,
  checkPickup,
  Line,
  Option,
  PayloadObject,
  pickupBounds,
  seatingHasServedFood,
  soldOutDetails,
  stockUnitsOf,
  submitBuildCtx,
  zoneServe,
} from '../commands/submit-order.js';
import type { SubmitInput } from '../contracts.js';

// 02b v1.0.3 §6.14 GET /queries/eta-preview: §3.2 steps 4–8 read-only on a SubmitOrder draft without ids (temp keys),
// follow_up read as §3.3, reserveStock (pure, nothing appended) then calculateETA. Staff session; polled while a cart
// is edited, so countsAsActivity false (00 M59). Statements: item_availability 1 + zone counts 1 (only with a zone
// candidate) + follow_up 1 (dine-in only); as_of_seq is writer.lastSeq(), read with the state in one synchronous step.
//
// Readings (task 13 report): the draft keeps table_id / seating_id (they are not line ids); the routing and zone table is
// the draft's table_id (the preview reads no seating, so no primary-table lookup, no TABLE_SEATING_CHANGED); a step 4–8
// refusal names its line (`refused`) and the other lines are still previewed as if it were left out; a malformed draft
// (VALIDATION_FAILED) and no open day (BUSINESS_DAY_NOT_OPEN, step 1) refuse the whole request. Ids are minted here and
// never leave this function.

export const DRAFT_MAX_BYTES = 8_192;
const PREVIEW_ORDER_ID = 'eta-preview';
const LINE_REFUSALS = new Set(['MENU_ITEM_NOT_FOUND', 'DEAL_NOT_FOUND', 'ITEM_UNAVAILABLE', 'ITEM_OUT_OF_HOURS', 'OPTION_CHOICE_INVALID', 'STATION_PAUSED', 'ITEM_SOLD_OUT']);

const Key = z.string().min(1);
const OptionDraft = Option.omit({ order_item_id: true }).extend({ key: Key.optional() });
const LineDraft = Line.omit({ order_item_id: true, options: true, deal_choices: true }).extend({
  key: Key,
  options: z.array(OptionDraft).optional(),
  deal_choices: z
    .array(z.object({ deal_part_id: z.string().min(1), item_id: z.string().min(1), key: Key, options: z.array(OptionDraft).optional() }).strict())
    .optional(),
});
// ⚠️ 12 v1.4 (02b v1.0.69 row Q-1 (i)): a delivery draft carries no `delivery` object — no contact reaches a GET URL
// (a draft with one is 400 at the query, before anything is logged)
const DraftObject = PayloadObject.omit({ order_id: true, lines: true, delivery: true }).extend({ lines: z.array(LineDraft).min(1).max(40) });
type Draft = z.infer<typeof DraftObject>;
type DraftLine = Draft['lines'][number];

const Draft = DraftObject.superRefine((d, rc) => {
  checkOrderFields(d, rc);
  // A key names one line of the result: a repeated key → 400 at its path (as §3.2 step 3 does for ids).
  const seen = new Set<string>();
  for (const { key, path } of draftKeys(d.lines)) {
    if (seen.has(key)) rc.addIssue({ code: 'custom', path, message: 'key repeated in the draft' });
    seen.add(key);
  }
});

const Query = z.object({
  draft: z
    .string()
    .refine((s) => Buffer.byteLength(s, 'utf8') <= DRAFT_MAX_BYTES, { message: 'draft over 8 KB', abort: true })
    .transform((s, rc) => {
      try {
        return JSON.parse(s) as unknown;
      } catch {
        rc.issues.push({ code: 'custom', message: 'draft is not JSON', input: s });
        return z.NEVER;
      }
    })
    .pipe(Draft),
});

/** Every key of the draft (lines, linked options, deal parts and their options), in draft order. */
function draftKeys(lines: readonly DraftLine[]): Array<{ key: string; line: number; path: Array<string | number> }> {
  const out: Array<{ key: string; line: number; path: Array<string | number> }> = [];
  lines.forEach((l, n) => {
    const add = (key: string | undefined, path: Array<string | number>): void => {
      if (key !== undefined) out.push({ key, line: n, path: [...path, 'key'] });
    };
    add(l.key, ['lines', n]);
    l.options?.forEach((o, k) => add(o.key, ['lines', n, 'options', k]));
    l.deal_choices?.forEach((c, k) => {
      add(c.key, ['lines', n, 'deal_choices', k]);
      c.options?.forEach((o, j) => add(o.key, ['lines', n, 'deal_choices', k, 'options', j]));
    });
  });
  return out;
}

export interface EtaPreview {
  as_of_seq: number;
  groups: Array<{ promise_ms: number; keys: string[] }>;
  // ⚠️ 02b v1.0.20 §6.14 (STAB-5): `part` (1…n) on each part of a line split per unit (§3.2 step 4a), same key
  // ⚠️ 02b v1.0.26 CT-4 (owner 2026-11-28, QA BUG-7): `ready_ms` = the customer time, eta_ms + the planned station's padding
  lines: Array<{ key: string; part?: number; eta_ms: number | null; ready_ms: number | null; from_stock: boolean; zone_served: boolean; refused?: { code: string; details: Record<string, unknown> } }>;
  /** ⚠️ 02b v1.0.25 §6.14 (m-8): a takeaway draft's step 2b bounds at hub now (with or without a pickup); else null */
  pickup_bounds: { earliest_ms: number; latest_ms: number } | null;
}

export type Refusal = { code: string; details: Record<string, unknown> };

/** ⚠️ 02b v1.0.25 §4.2 `priceCartDraft` (R2-M-8): the §6.14 draft schema, shared with 05's `PrintCartCheckBill`. */
export const EtaDraftSchema = Draft;
export type EtaDraft = Draft;

/**
 * §6.14 (shared with §4.2 `priceCartDraft`): mint an id per key, build the SubmitInput, `submitBuildCtx` (1 statement,
 * item_availability; 0 with no item), §3.2 step 4a `expandParts` with each part mapped back to its key and draft line,
 * then step 4 per draft line: a step-4 refusal names its line (`refused`), a malformed line throws 400 at its draft
 * path. Nothing is written; the ids never leave the caller.
 */
export function prepareDraft(
  db: Database.Database,
  state: EngineState,
  config: BranchConfig,
  draft: Draft,
  time: { now: number; utc_offset_ms: number },
  primary_table_id: string | null,
  follow_up: boolean,
) {
  const { now, utc_offset_ms } = time;
  // Mint an id per key (never written anywhere); map each id back to its key and its draft line. The ids sort in draft
  // order (zero-padded): the engine breaks placement ties by order_item_id (03a), so the preview plans as a submit whose
  // ids the device minted in line order (ULIDs) does.
  const keys = draftKeys(draft.lines);
  const idOf = new Map(keys.map((k, i) => [k.key, `${PREVIEW_ORDER_ID}:${String(i).padStart(4, '0')}`]));
  const keyOf = new Map(keys.map((k) => [idOf.get(k.key)!, k.key]));
  const lineOf = new Map(keys.map((k) => [idOf.get(k.key)!, k.line]));
  const id = (key: string | undefined): { order_item_id?: string } => (key === undefined ? {} : { order_item_id: idOf.get(key)! });
  const { lines: draftLines, ...order } = draft;
  const lines: SubmitInput['lines'] = draftLines.map(({ key, options, deal_choices, ...rest }) => ({
    ...rest,
    order_item_id: idOf.get(key)!,
    ...(options === undefined ? {} : { options: options.map(({ key: k, ...o }) => ({ ...o, ...id(k) })) }),
    ...(deal_choices === undefined
      ? {}
      : {
          deal_choices: deal_choices.map(({ key: k, options: o, ...c }) => ({
            ...c,
            order_item_id: idOf.get(k)!,
            ...(o === undefined ? {} : { options: o.map(({ key: ok, ...x }) => ({ ...x, ...id(ok) })) }),
          })),
        }),
  }));
  const input: SubmitInput = { ...order, order_id: PREVIEW_ORDER_ID, lines };

  const buildCtx = submitBuildCtx(db, state, config, input, { now, utc_offset_ms }, primary_table_id, follow_up);
  // 02b v1.0.20 §3.2 step 4a (STAB-5): the same split as SubmitOrder; each part maps back to its key and draft line,
  // with its part number.
  const expanded = expandParts(config, input, buildCtx);
  const register = (id: string | undefined, part_of: string | undefined): void => {
    if (id === undefined || part_of === undefined) return;
    keyOf.set(id, keyOf.get(part_of)!);
    lineOf.set(id, lineOf.get(part_of)!);
  };
  for (const l of expanded.lines) {
    register(l.order_item_id, l.part_of);
    for (const o of l.options ?? []) register(o.order_item_id, o.part_of);
  }
  const partOf = new Map<string, number>();
  const counted = new Map<string, number>();
  for (const l of expanded.lines) {
    const ids = [l.order_item_id, ...(l.options ?? []).map((o) => o.order_item_id)];
    const roots = [l.part_of, ...(l.options ?? []).map((o) => o.part_of)];
    ids.forEach((id, i) => {
      const root = roots[i];
      if (id === undefined || root === undefined) return;
      const k = (counted.get(root) ?? 0) + 1;
      counted.set(root, k);
      partOf.set(id, k);
    });
  }

  const refused = new Map<number, Refusal>();
  const refuse = (n: number, e: DomainError): void => {
    const details = { ...(e.details as Record<string, unknown> | undefined) };
    if (typeof details.order_item_id === 'string') details.order_item_id = keyOf.get(details.order_item_id) ?? details.order_item_id;
    refused.set(n, { code: e.code, details });
  };

  // Step 4 per line: a line-level refusal names its line; a malformed line refuses the draft (400 at its draft path).
  lines.forEach((l, n) => {
    try {
      buildSubmit(config, { ...input, lines: [l] }, buildCtx);
    } catch (e) {
      if (e instanceof DomainError && LINE_REFUSALS.has(e.code)) return refuse(n, e);
      if (e instanceof DomainError && e.code === 'VALIDATION_FAILED') throw atDraftLine(e, n);
      throw e;
    }
  });

  return { input, lines, keys, keyOf, lineOf, partOf, expanded, buildCtx, refused, refuse };
}

function handle(ctx: QueryCtx, draft: Draft, clock: Clock, asOfSeq: number): EtaPreview {
  const state = ctx.state as EngineState;
  const config = ctx.branchConfig;
  // Step 1's day: reserveStock needs the open day (no line can be previewed without it).
  const dayStart = openDayStartMs(state);
  if (dayStart === null || config === null || state.business_day === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const { now_ms: now, utc_offset_ms } = hubTime(clock);
  // ⚠️ Step 2b (02b v1.0.25 §6.14; R4, G-2, m-8): never queued, so t0 = now; a refused pickup refuses the whole preview
  // (422 PICKUP_TIME_INVALID), a checked one reaches proposed.order.pickup_at_ms through buildSubmit. 0 statements.
  // ⚠️ 12 v1.4 (annex A): a delivery draft has the takeaway pickup bounds too
  const pickup_bounds = draft.order_type === 'takeaway' || draft.order_type === 'delivery' ? pickupBounds(state.business_day, config, now, utc_offset_ms) : null;
  if (pickup_bounds !== null && draft.pickup_at_ms !== undefined && draft.pickup_at_ms !== null) checkPickup(draft.pickup_at_ms, state.business_day, pickup_bounds);

  // §3.3 follow_up (dine-in): 1 statement. The draft's table routes the lines (§3.10; no seating read).
  const dineIn = draft.order_type === 'dine_in';
  // ⚠️ 02b v1.0.42 DN-2 §6.14 (DN-G2, [H-13]): an `open_table` draft previews on its FREE table (its zone route); no
  // seating is read or opened, and a first round is no follow-up (0 extra statements)
  const { open_table, ...rest } = draft;
  const routed: Draft = open_table === undefined ? draft : { ...rest, table_id: open_table.table_id, seating_id: PREVIEW_ORDER_ID };
  const follow_up = dineIn && open_table === undefined && seatingHasServedFood(ctx.db, draft.seating_id!);
  const primary_table_id = dineIn ? routed.table_id! : null;
  const { input, lines, keys, keyOf, lineOf, partOf, expanded, buildCtx, refused, refuse } = prepareDraft(ctx.db, state, config, routed, { now, utc_offset_ms }, primary_table_id, follow_up);
  const accepted = lines.filter((_, n) => !refused.has(n));
  const eta = new Map<string, number>();
  const ready = new Map<string, number>();
  let groups: EtaPreview['groups'] = [];
  let itemAdded: ItemAddedPayload[] = [];
  let zoneServed = new Set<string>();
  let fromStock: Record<string, boolean> = {};
  if (accepted.length > 0) {
    // Steps 4–7 on the accepted lines, step 5's zone counts (1 statement with a candidate), as SubmitOrder does. Each
    // line passed buildSubmit alone; a cross-line rule raising here (none exists today) would be a whole-request error.
    const built = buildSubmit(config, { ...input, lines: expanded.lines.filter((l) => !refused.has(lineOf.get(l.order_item_id)!)) }, buildCtx);
    itemAdded = built.itemAdded;
    zoneServed = zoneServe(ctx.db, primary_table_id, built.itemAdded, built.zoneCandidates).served;
    const proposed = { ...built.proposed, lines: built.proposed.lines.filter((l) => !zoneServed.has(l.order_item_id)) };
    const ofLine = (n: number): ProposedLine[] => proposed.lines.filter((l) => lineOf.get(l.order_item_id) === n);

    // Step 8: STATION_PAUSED per line (checkOrderable reads each line on its own). Any other error, or a future
    // cross-line rule raising here, is a whole-request error.
    for (const n of new Set(proposed.lines.map((l) => lineOf.get(l.order_item_id)!))) {
      try {
        checkOrderable(state, { ...proposed, lines: ofLine(n) });
      } catch (e) {
        if (e instanceof DomainError && e.code === 'STATION_PAUSED') refuse(n, e);
        else throw e;
      }
    }
    // Step 8: reserveStock in line order; the FIRST refused line is refused (its available counted as SubmitOrder does)
    // and the draft is re-reserved without it, one refusal per pass: reserveStock still claims for the other parts of a
    // deal whose part is refused (each part is its own proposed line), so a later refusal in the same pass may be due
    // only to a claim that dropping the deal frees. Leaving lines out only frees stock, so the loop ends.
    const configStockUnits = stockUnitsOf(config);
    let live = proposed.lines.filter((l) => !refused.has(lineOf.get(l.order_item_id)!));
    let reserved = reserveStock(state, { ...proposed, lines: live }, dayStart, config.stock_items, configStockUnits);
    while (reserved.refused.length > 0) {
      const refusedId = reserved.refused[0]!;
      refused.set(lineOf.get(refusedId)!, { code: 'ITEM_SOLD_OUT', details: soldOutDetails(state, config, live, reserved, dayStart, configStockUnits, refusedId) });
      live = live.filter((l) => !refused.has(lineOf.get(l.order_item_id)!));
      reserved = reserveStock(state, { ...proposed, lines: live }, dayStart, config.stock_items, configStockUnits);
    }
    fromStock = reserved.from_stock;
    const plan = calculateETA(state, { ...proposed, lines: live }, now, reserved.from_stock);
    for (const l of plan.lines) {
      eta.set(l.order_item_id, l.eta_ms);
      // CT-3 / CT-4: one clock on the cart — the customer time, as receipts (03c §4.2): land + the engine's padding
      ready.set(l.order_item_id, l.eta_ms + paddingOf(state, l.station_id, draft.order_type));
    }
    // promise_ms only, never target_land_ms (03a #9).
    // ⚠️ 05 v1.0.81 QA21-11: a line of a counter station (01a `is_counter`, "ready at once": Chai, done at its fire, 03a
    // LN-5) is in no promise — the cart shows it "From the counter · Now" and its time never makes "All ready by"
    // (the ticket's READY NOW, the receipt's "Ready now"); a group left with no line is dropped
    const counters = new Set(config.stations.filter((s) => s.is_counter === true).map((s) => s.station_id));
    const counterIds = new Set(plan.lines.filter((l) => counters.has(l.station_id)).map((l) => l.order_item_id));
    groups = plan.groups
      .map((g) => ({ promise_ms: g.promise_ms, keys: [...new Set(g.order_item_ids.filter((i) => !counterIds.has(i)).map((i) => keyOf.get(i)!))] }))
      .filter((g) => g.keys.length > 0);
  }

  // Lines in draft order: a refused line lists every key it has with its refusal; the others are SubmitOrder's §3.2
  // step 11 lines (ItemAdded order) under their keys.
  const out: EtaPreview['lines'] = [];
  draft.lines.forEach((_, n) => {
    const refusal = refused.get(n);
    if (refusal !== undefined) {
      for (const k of keys) if (k.line === n) out.push({ key: k.key, eta_ms: null, ready_ms: null, from_stock: false, zone_served: false, refused: refusal });
      return;
    }
    for (const a of itemAdded) {
      if (lineOf.get(a.order_item_id) !== n) continue;
      const part = partOf.get(a.order_item_id);
      out.push({
        key: keyOf.get(a.order_item_id)!,
        ...(part === undefined ? {} : { part }),
        eta_ms: eta.get(a.order_item_id) ?? null,
        ready_ms: ready.get(a.order_item_id) ?? null,
        from_stock: fromStock[a.order_item_id] === true,
        zone_served: zoneServed.has(a.order_item_id),
      });
    }
  });
  return { as_of_seq: asOfSeq, groups, lines: out, pickup_bounds };
}

// buildSubmit's 400 paths name the one-line input (`lines.0…order_item_id`): restate them at the draft line, by key.
function atDraftLine(e: DomainError, n: number): DomainError {
  const issues = ((e.details as { issues?: Array<{ path: string; message: string }> } | undefined)?.issues ?? []).map((i) => ({
    ...i,
    path: `draft.${i.path.replace(/^lines\.0(?=\.|$)/, `lines.${n}`).replace(/(^|\.)order_item_id$/, '$1key')}`,
  }));
  return new DomainError('VALIDATION_FAILED', { issues });
}

export function registerEtaPreviewQuery(app: FastifyInstance, writer: Pick<Writer, 'lastSeq'>, clock: Clock): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'eta-preview',
      sessionKind: 'device',
      session: 'required',
      countsAsActivity: false,
      querySchema: Query,
      // The state (ctx.state) and lastSeq are read in one synchronous step: no commit runs between them.
      handle: (ctx, q) => ({ data: handle(ctx, q.draft, clock, writer.lastSeq()) }),
    }),
  );
}
