import { DomainError, type Unit } from '@pos/domain';
import { dayDraws, type EngineState } from '@pos/engine';
import { tableQrOf, type BranchConfig } from '@pos/events';
import { z } from 'zod';
import { buildSubmit } from '../orders/build-submit.js';
import type { BuildSubmitCtx, SubmitInput } from '../orders/contracts.js';
import { expandParts } from '../orders/expand-parts.js';

// 02q §3.3: the lines of a guest's cart and what the staff's order code says about them. The checks and the prices are
// `buildSubmit`'s (02b), so a line that is in the cart is a line that can be sent.

export const CART_MAX_LINES = 40;
export const CART_MAX_QUANTITY = 99;
export const CART_MAX_UNITS = 200;
const NOTE_MAX = 80;
/** D-33: half a kilo, one, two */
export const WEIGHTS_G = [500, 1000, 2000] as const;

const Id = z.string().min(1).max(64);
const Option = z.object({ option_id: Id, quantity: z.number().int().min(1).max(20) }).strict();
const Choice = z.object({ deal_part_id: Id, item_id: Id, options: z.array(Option).max(20).default([]) }).strict();
export const WantedG = z.union([z.literal(500), z.literal(1000), z.literal(2000)]);

/** What makes two lines one: the dish, its options, a deal's choices, the note. */
export const CartChoiceShape = {
  item_id: Id.optional(),
  deal_id: Id.optional(),
  options: z.array(Option).max(20).default([]),
  deal_choices: z.array(Choice).max(20).default([]),
  chips: z.array(Id).max(12).default([]),
  note: z.string().max(NOTE_MAX).default(''),
};

export const CartLineSchema = z.object({
  line_id: Id,
  ...CartChoiceShape,
  /** null = a weighed dish, with `wanted_g` */
  quantity: z.number().int().min(1).nullable(),
  wanted_g: WantedG.nullable(),
  /** the member who added it (V-1b takes lines by this) */
  by: Id,
  last: z.object({ by: Id, what: z.enum(['quantity', 'note', 'weight']) }).nullable(),
  /** §3.8: who added how many, in the order they were added */
  units: z.array(z.object({ member_id: Id, units: z.number().int().min(1) })),
  suggested_from: Id.nullable(),
});
export type CartLine = z.infer<typeof CartLineSchema>;
export type CartChoice = Pick<CartLine, 'item_id' | 'deal_id' | 'options' | 'deal_choices' | 'chips' | 'note'>;

const byOption = (a: { option_id: string }, b: { option_id: string }) => (a.option_id < b.option_id ? -1 : a.option_id > b.option_id ? 1 : 0);
const byPart = (a: { deal_part_id: string }, b: { deal_part_id: string }) => (a.deal_part_id < b.deal_part_id ? -1 : a.deal_part_id > b.deal_part_id ? 1 : 0);

/** One order for the same choice, so that it always has the same key. */
export function normalChoice(c: CartChoice): CartChoice {
  return {
    ...(c.item_id === undefined ? {} : { item_id: c.item_id }),
    ...(c.deal_id === undefined ? {} : { deal_id: c.deal_id }),
    options: [...c.options].sort(byOption),
    deal_choices: c.deal_choices.map((x) => ({ ...x, options: [...x.options].sort(byOption) })).sort(byPart),
    chips: [...new Set(c.chips)].sort(),
    note: c.note.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim(),
  };
}
export const choiceKey = (c: CartChoice): string => JSON.stringify(normalChoice(c));

/** 02b `kitchen_note`: the chips' English texts and the typed note, together at most 80 characters (C-2, §3.10). */
export function kitchenNoteOf(config: BranchConfig, c: Pick<CartChoice, 'chips' | 'note'>): string {
  const chips = new Map(tableQrOf(config).note_chips.map((x) => [x.chip_id, x.en]));
  return [...c.chips.flatMap((id) => chips.get(id) ?? []), c.note].filter((x) => x !== '').join(', ');
}

/** The lines as `SubmitOrder` takes them. Ids of children hang on the line's id; a linked option is a line of its own. */
export function submitLines(config: BranchConfig, lines: readonly CartLine[]): SubmitInput['lines'] {
  const linked = new Set(config.modifier_groups.flatMap((g) => g.options.filter((o) => o.linked_item_id !== null).map((o) => o.option_id)));
  const options = (list: CartLine['options'], prefix: string) => list.map((o, k) => ({ ...o, ...(linked.has(o.option_id) ? { order_item_id: `${prefix}-o${k}` } : {}) }));
  return lines.map((l) => {
    const kitchen_note = kitchenNoteOf(config, l);
    return {
      order_item_id: l.line_id,
      ...(l.item_id === undefined ? {} : { item_id: l.item_id }),
      ...(l.deal_id === undefined ? {} : { deal_id: l.deal_id }),
      ...(l.quantity === null ? {} : { quantity: l.quantity }),
      ...(l.options.length === 0 ? {} : { options: options(l.options, l.line_id) }),
      ...(l.deal_id === undefined
        ? {}
        : { deal_choices: l.deal_choices.map((c, k) => ({ deal_part_id: c.deal_part_id, item_id: c.item_id, order_item_id: `${l.line_id}-c${k}`, ...(c.options.length === 0 ? {} : { options: options(c.options, `${l.line_id}-c${k}`) }) })) }),
      ...(kitchen_note === '' ? {} : { kitchen_note }),
    };
  });
}

const openConfigs = new WeakMap<BranchConfig, BranchConfig>();
/** The same menu without its hours: a dish out of hours may stay in the cart, marked (C-5); its price still shows. */
function withoutHours(config: BranchConfig): BranchConfig {
  let open = openConfigs.get(config);
  if (open === undefined) {
    const strip = <T extends { availability_windows: unknown }>(xs: readonly T[]): T[] => xs.map((x) => ({ ...x, availability_windows: [] }));
    open = { ...config, items: strip(config.items), deals: strip(config.deals), categories: strip(config.categories) };
    openConfigs.set(config, open);
  }
  return open;
}

export interface LineContext {
  config: BranchConfig;
  state: EngineState;
  /** the table the order goes to: its zone decides the station (02b §3.10) */
  table_id: string;
}

function buildCtx({ config, state, table_id }: LineContext): BuildSubmitCtx {
  const items = new Map(config.items.map((i) => [i.item_id, i]));
  const units: Record<string, Unit> = Object.fromEntries(config.stock_items.map((s) => [s.stock_item_id, s.stock_unit]));
  return { now: 0, utc_offset_ms: 0, isAvailable: () => true, draws: (id) => dayDraws(state, items.get(id)!, units), primary_table_id: table_id, follow_up: false };
}

const input = (config: BranchConfig, lines: readonly CartLine[]): SubmitInput => ({ order_id: 'cart', order_type: 'dine_in', seating_id: 'cart', lines: submitLines(config, lines) });

export interface PricedLine {
  name: string;
  options: string[];
  /** null = priced after weighing (M-3) */
  price_minor: number | null;
}

/** Name, options and price of one line. Throws what `SubmitOrder` would: an unknown dish, a wrong option or deal choice. */
export function priceLine(ctx: LineContext, line: CartLine): PricedLine {
  const open = withoutHours(ctx.config);
  const { itemAdded } = buildSubmit(open, input(open, [line]), buildCtx(ctx));
  const own = itemAdded.find((a) => a.order_item_id === line.line_id)!;
  const total = itemAdded.reduce<number | null>((sum, a) => (sum === null || a.line_total_minor === null ? null : sum + a.line_total_minor), 0);
  const options = itemAdded.flatMap((a) => (a.order_item_id === line.line_id ? [] : [a.name]).concat((a.options ?? []).map((o) => (o.quantity > 1 ? `${o.name} × ${o.quantity}` : o.name))));
  return { name: own.name, options, price_minor: own.quantity === null ? null : total };
}

/** C-3: lines the writer would write for these, as `expandParts` splits them; a deal counts itself and its parts (K-13). */
export function kitchenUnits(ctx: LineContext, lines: readonly CartLine[]): number {
  const expanded = expandParts(ctx.config, input(ctx.config, lines), buildCtx(ctx)).lines;
  const linked = (options: SubmitInput['lines'][number]['options']): number => (options ?? []).filter((o) => o.order_item_id !== undefined).length;
  return expanded.reduce((n, l) => n + 1 + linked(l.options) + (l.deal_choices ?? []).reduce((m, c) => m + 1 + linked(c.options), 0), 0);
}

export function checkFull(ctx: LineContext, lines: readonly CartLine[]): void {
  if (lines.length > CART_MAX_LINES || lines.some((l) => (l.quantity ?? 1) > CART_MAX_QUANTITY) || kitchenUnits(ctx, lines) > CART_MAX_UNITS) {
    throw new DomainError('QR_CART_FULL', { max_lines: CART_MAX_LINES, max_quantity: CART_MAX_QUANTITY, max_units: CART_MAX_UNITS });
  }
}

/** C-2: a weighed dish has a wanted weight and no quantity, any other the reverse; the note fits the kitchen's. */
export function checkLine(ctx: LineContext, line: CartLine): void {
  const invalid = (path: string, message: string): never => {
    throw new DomainError('VALIDATION_FAILED', { issues: [{ path, message }] });
  };
  if ((line.item_id === undefined) === (line.deal_id === undefined)) invalid('item_id', 'exactly one of item_id, deal_id');
  const weighed = line.item_id !== undefined && (ctx.config.items.find((i) => i.item_id === line.item_id)?.requires_weighing ?? false);
  if (weighed !== (line.wanted_g !== null)) invalid('wanted_g', weighed ? 'a weighed dish needs a weight' : 'not a weighed dish');
  if (weighed !== (line.quantity === null)) invalid('quantity', weighed ? 'a weighed dish has no quantity' : 'quantity needed');
  const known = new Set(tableQrOf(ctx.config).note_chips.map((c) => c.chip_id));
  if (line.chips.some((c) => !known.has(c))) invalid('chips', 'unknown note');
  if ([...kitchenNoteOf(ctx.config, line)].length > NOTE_MAX) invalid('note', 'at most 80 characters');
  priceLine(ctx, line);
}
