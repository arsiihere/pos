import { DomainError } from '@pos/domain';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import type { IdGen } from '../lib/ids.js';
import { CART_MAX_QUANTITY, CartChoiceShape, CartLineSchema, checkFull, checkLine, choiceKey, kitchenUnits, normalChoice, CART_MAX_LINES, CART_MAX_UNITS, WantedG, type CartLine, type LineContext } from './cart-lines.js';

// 02q §3.3: one cart per visit, shared by its phones. It lives in memory; `qr_carts` holds a copy at most a second old
// (C-1). Every tap is an operation with its own `op_id`, so a repeated request changes nothing.

const Id = z.string().min(1).max(64);
export const CartOpSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('add'), ...CartChoiceShape, quantity: z.number().int().min(1).max(CART_MAX_QUANTITY).optional(), wanted_g: WantedG.optional(), suggested_from: Id.optional() }).strict(),
  z.object({ kind: z.literal('step'), line_id: Id, by: z.number().int().min(-CART_MAX_QUANTITY).max(CART_MAX_QUANTITY) }).strict(),
  z.object({ kind: z.literal('remove'), line_id: Id }).strict(),
  z.object({ kind: z.literal('set_note'), line_id: Id, chips: CartChoiceShape.chips, note: CartChoiceShape.note }).strict(),
  z.object({ kind: z.literal('set_weight'), line_id: Id, wanted_g: WantedG }).strict(),
]);
export type CartOp = z.infer<typeof CartOpSchema>;

const StoredCart = z.object({ lines: z.array(CartLineSchema), pending: z.array(z.object({ send_id: Id, lines: z.array(CartLineSchema) })) });
type StoredCart = z.infer<typeof StoredCart>;

/** A repeated tap is seen again within seconds; the last 200 of a visit are far more than that. */
const OPS_KEPT = 200;

interface Cart extends StoredCart {
  ops: Set<string>;
  /** the last removed lines: a + pressed at the same moment brings one back (R3-3) */
  removed: Map<string, CartLine>;
  dirty: boolean;
  /** when each member last changed the cart: "Sara is still choosing" (§3.4) */
  touched: Map<string, number>;
  /** a send was waiting when the hub stopped: it was not sent */
  interrupted: boolean;
}

/** §3.8: `add` puts units at the end, a minus takes the last added ones. */
function changeUnits(units: CartLine['units'], member_id: string, delta: number): CartLine['units'] {
  const out = units.map((u) => ({ ...u }));
  if (delta > 0) {
    const last = out.at(-1);
    if (last?.member_id === member_id) last.units += delta;
    else out.push({ member_id, units: delta });
    return out;
  }
  for (let left = -delta; left > 0; ) {
    const last = out.at(-1);
    if (last === undefined) break;
    const take = Math.min(left, last.units);
    last.units -= take;
    left -= take;
    if (last.units === 0) out.pop();
  }
  return out;
}

const totalOf = (l: CartLine): number => l.units.reduce((n, u) => n + u.units, 0);

/** One operation on the lines (C-2). Pure; throws before anything changes. */
export function applyOp(lines: readonly CartLine[], op: CartOp, member_id: string, ctx: LineContext, ids: IdGen): CartLine[] {
  if (op.kind === 'add') {
    const choice = normalChoice(op);
    const same = op.wanted_g === undefined ? lines.find((l) => l.wanted_g === null && choiceKey(l) === choiceKey(choice)) : undefined;
    const quantity = op.wanted_g === undefined ? (op.quantity ?? 1) : null;
    if (same !== undefined && quantity !== null) {
      const next = { ...same, quantity: same.quantity! + quantity, units: changeUnits(same.units, member_id, quantity), last: { by: member_id, what: 'quantity' as const } };
      return checked(lines.map((l) => (l === same ? next : l)), ctx);
    }
    if (op.quantity !== undefined && op.wanted_g !== undefined) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'quantity', message: 'a weighed dish has no quantity' }] });
    const line: CartLine = {
      line_id: ids.next(),
      ...choice,
      quantity,
      wanted_g: op.wanted_g ?? null,
      by: member_id,
      last: null,
      units: [{ member_id, units: quantity ?? 1 }],
      suggested_from: op.suggested_from ?? null,
    };
    checkLine(ctx, line);
    return checked([...lines, line], ctx);
  }
  const line = lines.find((l) => l.line_id === op.line_id);
  if (line === undefined) {
    if (op.kind === 'remove' || (op.kind === 'step' && op.by <= 0)) return [...lines]; // it is gone already
    throw new DomainError('QR_LINE_GONE', { line_id: op.line_id });
  }
  const replace = (next: CartLine): CartLine[] => {
    checkLine(ctx, next);
    return checked(lines.map((l) => (l === line ? next : l)), ctx);
  };
  switch (op.kind) {
    case 'remove':
      return lines.filter((l) => l !== line);
    case 'step': {
      if (line.quantity === null) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'by', message: 'a weighed dish has no quantity' }] });
      const quantity = line.quantity + op.by;
      if (quantity <= 0) return lines.filter((l) => l !== line);
      const next: CartLine = { ...line, quantity, units: changeUnits(line.units, member_id, op.by), last: { by: member_id, what: 'quantity' } };
      // fewer of a dish always works, also when the menu does not have it any more
      return op.by < 0 ? lines.map((l) => (l === line ? next : l)) : replace(next);
    }
    case 'set_weight':
      return replace({ ...line, wanted_g: op.wanted_g, last: { by: member_id, what: 'weight' } });
    case 'set_note': {
      // the note is part of what makes two lines one (C-2): a line that now equals another joins it
      const next: CartLine = { ...line, ...normalChoice({ ...line, chips: op.chips, note: op.note }), last: { by: member_id, what: 'note' } };
      const twin = line.wanted_g === null ? lines.find((l) => l !== line && l.wanted_g === null && choiceKey(l) === choiceKey(next)) : undefined;
      if (twin === undefined) return replace(next);
      checkLine(ctx, next);
      const joined: CartLine = { ...twin, quantity: twin.quantity! + line.quantity!, units: [...twin.units, ...line.units], last: next.last };
      return checked(lines.filter((l) => l !== line).map((l) => (l === twin ? joined : l)), ctx);
    }
  }
}

function checked(lines: CartLine[], ctx: LineContext): CartLine[] {
  checkFull(ctx, lines);
  return lines;
}

/** V-1b: the lines another cart's member brings, as far as they fit (C-3); the units become the phone's new self. `left` = the ones that stay. */
export function takeAlong(into: readonly CartLine[], brought: readonly CartLine[], member_id: string, ctx: LineContext): { lines: CartLine[]; left: Set<CartLine> } {
  const out = [...into];
  const left = new Set(brought);
  let units = kitchenUnits(ctx, out);
  for (const old of brought) {
    if (out.length >= CART_MAX_LINES) break;
    const line: CartLine = { ...old, by: member_id, last: null, units: [{ member_id, units: totalOf(old) }] };
    try {
      checkLine(ctx, line); // the menu may have changed since
    } catch {
      continue;
    }
    const more = kitchenUnits(ctx, [line]);
    if (units + more > CART_MAX_UNITS) continue;
    units += more;
    out.push(line);
    left.delete(old);
  }
  return { lines: out, left };
}

const addAgain = (l: CartLine, quantity: number): CartOp => ({
  kind: 'add',
  ...(l.item_id === undefined ? {} : { item_id: l.item_id }),
  ...(l.deal_id === undefined ? {} : { deal_id: l.deal_id }),
  options: l.options,
  deal_choices: l.deal_choices,
  chips: l.chips,
  note: l.note,
  quantity,
});

export class GuestCarts {
  private readonly carts = new Map<string, Cart>();

  constructor(private readonly db: Database.Database) {}

  private cart(visit_id: string): Cart {
    let cart = this.carts.get(visit_id);
    if (cart === undefined) {
      const json = this.db.prepare('SELECT cart_json FROM qr_carts WHERE visit_id = ?').pluck().get(visit_id) as string | undefined;
      const stored = json === undefined ? undefined : StoredCart.safeParse(JSON.parse(json));
      // C-1: a send that was waiting when the hub stopped was not sent: its lines are back
      const lines = stored?.success === true ? [...stored.data.pending.flatMap((p) => p.lines), ...stored.data.lines] : [];
      cart = { lines, pending: [], ops: new Set(), removed: new Map(), dirty: false, touched: new Map(), interrupted: stored?.success === true && stored.data.pending.length > 0 };
      this.carts.set(visit_id, cart);
    }
    return cart;
  }

  linesOf(visit_id: string): readonly CartLine[] {
    return this.cart(visit_id).lines;
  }

  /** V-1a: what the question says; a weighed dish counts one. */
  unitsOf(visit_id: string): number {
    return this.cart(visit_id).lines.reduce((n, l) => n + (l.quantity ?? 1), 0);
  }

  locked(visit_id: string): boolean {
    return this.cart(visit_id).pending.length > 0;
  }

  /** §3.4 (2): the whole cart leaves the phones and waits; nobody changes it until it is let go. */
  hold(visit_id: string, send_id: string): readonly CartLine[] {
    const cart = this.cart(visit_id);
    const lines = cart.lines;
    cart.pending = [{ send_id, lines }];
    cart.lines = [];
    cart.interrupted = false;
    cart.dirty = true;
    return lines;
  }

  /** Undone, or not sent: the lines are back. */
  release(visit_id: string): void {
    const cart = this.cart(visit_id);
    if (cart.pending.length === 0) return;
    cart.lines = [...cart.pending.flatMap((p) => p.lines), ...cart.lines];
    cart.pending = [];
    cart.dirty = true;
  }

  /** §6.3 (6), in the order's own transaction: a hub that stops right after it never brings the sent lines back (T-7). */
  writeSent(db: Database.Database, visit_id: string, now: number): void {
    this.write(db, visit_id, { lines: this.cart(visit_id).lines, pending: [] }, now);
  }

  /** After that commit. */
  sent(visit_id: string): void {
    this.cart(visit_id).pending = [];
  }

  /** After a restart, until the cart is used again: "Not sent, please send again". Reads the memory only. */
  wasInterrupted(visit_id: string): boolean {
    return this.carts.get(visit_id)?.interrupted ?? false;
  }

  private write(db: Database.Database, visit_id: string, cart: StoredCart, now: number): void {
    db.prepare('INSERT INTO qr_carts (visit_id, cart_json, updated_at) VALUES (?, ?, ?) ON CONFLICT (visit_id) DO UPDATE SET cart_json = excluded.cart_json, updated_at = excluded.updated_at').run(visit_id, JSON.stringify(cart), now);
  }

  /** §3.4 (1): the other members who changed the cart in the last 20 s. */
  stillChoosing(visit_id: string, member_id: string, now: number): string[] {
    return [...this.cart(visit_id).touched].filter(([id, at]) => id !== member_id && now - at < 20_000).map(([id]) => id);
  }

  /** `POST /g/v1/cart`. False = this `op_id` was here before: nothing changes. */
  apply(visit_id: string, member_id: string, op_id: string, op: CartOp, ctx: LineContext, ids: IdGen, now: number): boolean {
    const cart = this.cart(visit_id);
    if (cart.ops.has(op_id)) return false;
    if (cart.pending.length > 0) throw new DomainError('QR_NOT_ALLOWED', { reason: 'cart_locked' });
    const back = op.kind === 'step' && op.by > 0 && !cart.lines.some((l) => l.line_id === op.line_id) ? cart.removed.get(op.line_id) : undefined;
    const before = cart.lines;
    cart.lines = applyOp(before, back === undefined || op.kind !== 'step' ? op : addAgain(back, op.by), member_id, ctx, ids);
    for (const l of before) if (l.quantity !== null && !cart.lines.some((x) => x.line_id === l.line_id)) cart.removed.set(l.line_id, l);
    while (cart.removed.size > CART_MAX_LINES) cart.removed.delete(cart.removed.keys().next().value!);
    cart.ops.add(op_id);
    if (cart.ops.size > OPS_KEPT) cart.ops.delete(cart.ops.values().next().value!);
    cart.touched.set(member_id, now);
    cart.interrupted = false; // they are at it again
    cart.dirty = true;
    return true;
  }

  /** R4-8 "send the rest": the refused lines leave the cart. */
  remove(visit_id: string, member_id: string, line_ids: ReadonlySet<string>, now: number): void {
    const cart = this.cart(visit_id);
    cart.lines = cart.lines.filter((l) => !line_ids.has(l.line_id));
    cart.touched.set(member_id, now);
    cart.dirty = true;
  }

  /** V-1b, after the scan's commit. */
  bring(from: { visit_id: string; member_id: string }, to: { visit_id: string; member_id: string }, ctx: LineContext): void {
    if (from.visit_id === to.visit_id) return;
    const source = this.cart(from.visit_id);
    const mine = source.lines.filter((l) => l.by === from.member_id);
    if (mine.length === 0) return;
    const target = this.cart(to.visit_id);
    // C-3 counts what waits to be sent too: an Undo brings it back
    const waiting = target.pending.flatMap((p) => p.lines);
    const { lines, left } = takeAlong([...waiting, ...target.lines], mine, to.member_id, ctx);
    target.lines = lines.slice(waiting.length);
    target.dirty = true;
    source.lines = source.lines.filter((l) => l.by !== from.member_id || left.has(l));
    source.dirty = true;
  }

  /** V-10a: a paid party's unsent lines are dropped. */
  drop(visit_id: string): void {
    const cart = this.cart(visit_id);
    if (cart.lines.length === 0 && cart.pending.length === 0) return;
    cart.lines = [];
    cart.pending = [];
    cart.dirty = true;
  }

  /** C-1: all changed carts in the caller's one transaction. They count as saved only when it has committed: call `saved` then. */
  flush(db: Database.Database, now: number): string[] {
    const written: string[] = [];
    for (const [visit_id, cart] of this.carts) {
      if (!cart.dirty) continue;
      this.write(db, visit_id, { lines: cart.lines, pending: cart.pending }, now);
      written.push(visit_id);
    }
    return written;
  }

  saved(visit_ids: readonly string[]): void {
    for (const id of visit_ids) {
      const cart = this.carts.get(id);
      if (cart !== undefined) cart.dirty = false;
    }
  }

  /** carts in the memory */
  size(): number {
    return this.carts.size;
  }

  hasChanges(): boolean {
    for (const cart of this.carts.values()) if (cart.dirty) return true;
    return false;
  }

  /** An ended visit's cart leaves the memory once it is written; a late V-1b reads it back from the table. */
  forget(visit_id: string): void {
    if (this.carts.get(visit_id)?.dirty === false) this.carts.delete(visit_id);
  }
}
