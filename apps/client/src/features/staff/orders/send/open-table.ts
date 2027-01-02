import type { HubError, HubResult } from '../../../../api/hub-admin';
import type { CartSum, SubmitOrderPayload, SubmitResult } from '../contracts';

// ⚠️ 02b v1.0.42 §3.12, §8 DN-2 (02a v1.1.14 §3.2 DN-G2; hostile [H-1]): the first Send of a FREE table. It carries
// `open_table`, so it is never queued (the hub refuses it with X-Queued-At, D1-42) but it is kept in flight: the
// command_id and the frozen payload are stored with the draft BEFORE the first send, and every retry resends exactly
// them (D32 returns the stored 2xx if the first one committed) — never a second order, never a second seating.
// Offline or a lost answer → `needs_hub` with the ids kept; a definite 4xx clears them (the screen keeps the cart).

export interface OpenTableInflight {
  command_id: string;
  payload: SubmitOrderPayload;
  /** 20 P-12: what the cart said at that Send */
  cart_sum?: CartSum;
}

/** 02q H-5: a guest's order is on the table: whose table it is, the guest's name and the items */
export interface GuestThere {
  holder_id: string;
  name: string | null;
  items: number;
}

export type OpenTableOutcome =
  | { kind: 'sent'; result: SubmitResult | undefined; seating_id: string | null; cart_sum?: CartSum | undefined }
  /** `tried`: ⚠️ 02b v1.0.47 DN-B51 (QA13-2) — it was sent and re-checked with no answer ("Not sent · Send again");
   *  absent: offline, nothing was sent */
  | { kind: 'needs_hub'; inflight: OpenTableInflight; tried?: true }
  /** TABLE_NOT_FREE and not our own order: another taker seated the table first, or a guest's order opened it (`guest`) */
  | { kind: 'taken'; holder: string | null; guest?: GuestThere & { seating_id: string } }
  | { kind: 'day_not_open' }
  | { kind: 'refused'; error: Extract<HubError, { kind: 'api' }> };

export interface OpenTableDeps {
  online(): boolean;
  newCommandId(): string;
  /** stores (or clears, null) the in-flight ids with the draft */
  persist(inflight: OpenTableInflight | null): Promise<void>;
  submit(payload: SubmitOrderPayload, opts: { commandId: string }): Promise<HubResult<SubmitResult>>;
  /** the table's open seating now (the next table-map) and its holder's name */
  seatingOf(table_id: string): Promise<{ seating_id: string | null; holder: string | null; guest?: GuestThere }>;
  /** the order ids on that seating (`seating-orders`) */
  ordersOf(seating_id: string): Promise<string[]>;
  /** ⚠️ 02b v1.0.47 DN-B51 (QA13-2): the first send got no answer — the screen says "Not sure it was sent · Checking…" */
  onUnsure?(): void;
}

export async function sendOpenTable(d: OpenTableDeps, kept: OpenTableInflight | null, build: () => SubmitOrderPayload, cart_sum?: CartSum): Promise<OpenTableOutcome> {
  const inflight = kept ?? { command_id: d.newCommandId(), payload: build(), ...(cart_sum === undefined ? {} : { cart_sum }) };
  await d.persist(inflight).catch(() => undefined);
  if (!d.online()) return { kind: 'needs_hub', inflight };
  let answer = await d.submit(inflight.payload, { commandId: inflight.command_id });
  // ⚠️ 02b v1.0.47 DN-B51 (QA13-2 MAJOR): no answer (a timeout or a network error) is never shown as lost — "Not sure it
  // was sent · Checking…", then the hub is asked again by the SAME command id and payload (D32: a committed first send
  // answers its stored 2xx; never a second order or seating). Still no answer → needs_hub `tried` ("Not sent · Send again").
  if (!answer.ok && answer.error.kind !== 'api') {
    d.onUnsure?.();
    answer = await d.submit(inflight.payload, { commandId: inflight.command_id });
  }
  if (answer.ok) {
    await d.persist(null).catch(() => undefined);
    return { kind: 'sent', result: answer.data, seating_id: answer.data.seating_id ?? null, ...(inflight.cart_sum === undefined ? {} : { cart_sum: inflight.cart_sum }) };
  }
  if (answer.error.kind !== 'api') return { kind: 'needs_hub', inflight, tried: true };
  const error = answer.error;
  await d.persist(null).catch(() => undefined);
  const table_id = inflight.payload.open_table?.table_id ?? '';
  const order_id = inflight.payload.order_id;
  if (error.code === 'BUSINESS_DAY_NOT_OPEN') return { kind: 'day_not_open' };
  // our own order is already in (the first answer was lost): shown as sent on the seating that holds it
  if (error.code === 'ORDER_ITEM_ID_IN_USE' && error.details['order_id'] === order_id) {
    const now = await d.seatingOf(table_id).catch(() => ({ seating_id: null, holder: null }));
    return { kind: 'sent', result: undefined, seating_id: now.seating_id };
  }
  if (error.code === 'TABLE_NOT_FREE') {
    const now: Awaited<ReturnType<OpenTableDeps['seatingOf']>> = await d.seatingOf(table_id).catch(() => ({ seating_id: null, holder: null }));
    if (now.seating_id !== null) {
      const ids = await d.ordersOf(now.seating_id).catch(() => [] as string[]);
      if (ids.includes(order_id)) return { kind: 'sent', result: undefined, seating_id: now.seating_id };
      if (now.guest !== undefined) return { kind: 'taken', holder: now.holder, guest: { ...now.guest, seating_id: now.seating_id } };
    }
    return { kind: 'taken', holder: now.holder };
  }
  return { kind: 'refused', error };
}

/**
 * ⚠️ 02b v1.0.48 DN-B53 (QA14-7 MAJOR, lead ruling 2026-12-08): a kept in-flight send restored on reopen is never sent
 * by itself. This READ only (the table-map, then the seating's orders — no command) tells whether the first send
 * already reached the hub: `on_hub` = our order is on the table's open seating (the screen then asks for its stored
 * answer by the same command id, D32: nothing new reaches the kitchen); `not_sent` = the hub answered and it is not
 * there ("1 order not sent · Send / Discard"); `unsure` = a read had no answer (hostile H-4: never read as "not sent" —
 * Discard could drop an order the kitchen has; "Not sure it was sent · Check again / Send", Send being the same ids).
 * The reads THROW on no answer.
 */
export type KeptCheck = 'on_hub' | 'not_sent' | 'unsure';
export async function keptIsOnHub(d: Pick<OpenTableDeps, 'seatingOf' | 'ordersOf'>, kept: OpenTableInflight): Promise<KeptCheck> {
  const table_id = kept.payload.open_table?.table_id;
  if (table_id === undefined) return 'not_sent';
  try {
    const now = await d.seatingOf(table_id);
    if (now.seating_id === null) return 'not_sent';
    return (await d.ordersOf(now.seating_id)).includes(kept.payload.order_id) ? 'on_hub' : 'not_sent';
  } catch {
    return 'unsure';
  }
}
