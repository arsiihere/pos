import { newUlid } from '../../../../app/ulid';
import type { DraftStore, QueueEntry, SubmitOrderPayload } from '../contracts';
import { markNotSent, type CartLine } from '../order-screen/cart';
import { toCart } from './send';

// ⚠️ 02b v1.0.44 DN-B34 (§3.12; review H-1, H-2): the queue let a dependent held round (the naan after the karahi) leave
// unsent — its first was refused to its caller, Discarded, or gone across a reload. Its lines go back to the seating's
// device draft, in the After-karahi group, marked "not sent · the karahi round was not sent" (client reason
// `depends_refused`, Discard / Hold again / Send now as DN-G7), never the queue log; the next Send re-chains them (DN-B8).
// The line keys are the round's order_item_ids (it was never sent), so a second put-back adds nothing.

export const DEPENDS_REFUSED = 'depends_refused';

/** The round's lines as cart lines (keys = its order_item_ids), After karahi, "not sent" with the bill it was for. */
export function linesOfRefused(payload: SubmitOrderPayload): CartLine[] {
  const cart = toCart({ copy_of: payload }, newUlid);
  if (cart === null) return [];
  const lines = cart.lines.map((l, i) => ({ ...l, key: payload.lines[i]?.order_item_id ?? l.key }));
  return markNotSent(lines, { code: DEPENDS_REFUSED, ...(payload.bill_order_id === undefined ? {} : { bill_order_id: payload.bill_order_id }) });
}

/** the open order screens, by seating: an open screen's cart takes the lines (its own save stores them) */
const openScreens = new Map<string, (lines: CartLine[]) => void>();

export function onOpenSeating(seating_id: string, take: (lines: CartLine[]) => void): () => void {
  openScreens.set(seating_id, take);
  return () => {
    if (openScreens.get(seating_id) === take) openScreens.delete(seating_id);
  };
}

/** `existing` + the lines whose key it does not hold yet */
export function withLines(existing: readonly CartLine[], lines: readonly CartLine[]): CartLine[] {
  const keys = new Set(existing.map((l) => l.key));
  return [...existing, ...lines.filter((l) => !keys.has(l.key))];
}

export async function putBackDependsRefused(o: { drafts: DraftStore; entry: QueueEntry; nowMs: number; newId?: () => string }): Promise<void> {
  const payload = o.entry.payload as SubmitOrderPayload;
  const seating_id = payload.seating_id ?? o.entry.seating_id;
  const lines = linesOfRefused(payload);
  if (seating_id === undefined || lines.length === 0) return;
  const take = openScreens.get(seating_id);
  if (take !== undefined) return take(lines);
  const list = await o.drafts.list(o.entry.device_id, o.entry.staff_id);
  const open = list.find((d) => !d.held && d.order_type === 'dine_in' && d.free_table !== true && d.seating_id === seating_id);
  const cart = open === undefined ? null : toCart(open.cart, newUlid);
  const table_id = open?.table_id ?? payload.table_id ?? o.entry.table_id;
  await o.drafts.put({
    draft_id: open?.draft_id ?? (o.newId ?? newUlid)(),
    device_id: o.entry.device_id,
    staff_id: o.entry.staff_id,
    order_type: 'dine_in',
    ...(table_id === undefined ? {} : { table_id }),
    seating_id,
    cart: { ...(cart ?? { lines: [] }), lines: withLines(cart?.lines ?? [], lines) },
    updated_at: o.nowMs,
    held: false,
  });
}
