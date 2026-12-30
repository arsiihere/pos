import { newUlid } from '../../app/ulid';
import { hasKey, type Key } from './text';

// 02q §6.1, §6.2: the guest door from the phone's side.

export type Why = 'off' | 'out_of_hours' | 'sold_out' | 'gone';
export interface ViewLine {
  line_id: string;
  item_id: string | null;
  deal_id: string | null;
  name: string;
  options: string[];
  quantity: number | null;
  wanted_g: number | null;
  chips: string[];
  note: string | null;
  price_minor: number | null;
  added_by: string;
  last_change: { by: string; what: string } | null;
  blocked: Why | null;
}
export interface View {
  version: number;
  state: 'CHOOSING' | 'SEATED' | 'ENDED';
  shown: 'open' | 'being_cleaned' | 'ask_staff' | 'paid' | 'removed' | 'paused' | 'ended';
  tables: string[];
  ask_party_size: boolean;
  still_choosing: boolean;
  me: { member_id: string; name: string };
  members: Array<{ member_id: string; name: string; here: boolean }>;
  cart: { lines: ViewLine[] };
  /** §3.4 (2): an order that waits for its five seconds */
  pending: { send_id: string; by: string; remaining_ms: number; lines: Array<{ name: string; quantity: number | null; wanted_g: number | null }> } | null;
  rounds: Array<{ order_id: string; source: 'qr' | 'staff'; by: string | null; placed_at: number; promise_ms: number | null; lines: Array<{ item_id: string | null; name: string; quantity: number; wanted_g: number | null; status: LineStatus | null; /** §3.6: made again for one that went back */ again?: true }> }>;
  /** PR-6 */
  after_meal: 'served' | 'over' | null;
  /** B-1: the shortcuts that wait or were seen to; B-3: the bill is asked for, by the staff when `mode_id` is null */
  calls: Array<{ shortcut_id: string; at: number; done: boolean }>;
  bill_asked: { mode_id: string | null; at: number } | null;
  notice: Notice | null;
  settings: { show_status: boolean; show_bill: boolean };
}
/** §3.6 */
export type LineStatus = 'removed' | 'held' | 'counter' | 'served' | 'ready' | 'cooking' | 'in_kitchen' | 'queued';
export interface BillSum {
  mode_id: string | null;
  name: string | null;
  rows: Array<{ kind: 'items' | 'discount' | 'service' | 'tax' | 'rounding'; minor: number; rate_bp: number | null; modes: string[]; included: boolean }>;
  total_minor: number;
  paid_minor: number;
  left_minor: number;
  returned_minor: number;
}
/** §3.7 M-4 */
export interface Bill {
  state: 'open' | 'paid';
  lines: Array<{ name: string; options: string[]; units: number; sale_unit: string; quantity: number | null; amount_minor: number | null; returned_units: number; again?: true }>;
  sums: BillSum[];
  invoices: string[];
  /** §3.8: dishes only; `name` null = by the staff; null = not said */
  by_name: Array<{ name: string | null; minor: number }> | null;
}
export interface Bills {
  bills: Bill[];
  prices: { currency: string; exponent: number };
}
export interface Notice {
  kind: 'not_sent';
  reason: 'off' | 'day_closed' | 'ended' | 'table_dirty' | 'ask_staff' | 'paused' | 'bill_paid' | 'items' | 'price_changed' | 'restart' | 'failed';
  items: string[];
}
export interface Quote {
  quote_hash: string;
  lines: Array<ViewLine & { left: number | null }>;
  totals: Array<{ total_minor: number; modes: string[] }>;
  choosing: string[];
  promise_ms: number | null;
}
export type SendAnswer = { state: 'pending' | 'sent' | 'undone' | 'not_sent' };
export interface Ended {
  ended: true;
  reason: string | null;
  bill_until: number | null;
  notice: Notice | null;
}
export interface Availability {
  menu: string;
  day_open: boolean;
  unavailable: Array<{ item_id: string; why: Why }>;
  /** P-2: only where the owner shows it */
  minutes?: Record<string, number>;
  /** G-3: the owner's dishes of the day, now */
  special: string[];
  /** PR-4: a size group or an item */
  most_ordered: string | null;
}
export interface Menu {
  settings: { confirm_popup: boolean; default_serve: 'sync' | 'immediate'; show_bill: boolean; shortcuts: Array<{ shortcut_id: string; kind: 'call' | 'order'; name_en: string; name_ur: string; item_id?: string; quantity?: number }>; note_chips: Array<{ chip_id: string; en: string; ur: string }>; repeat_category_ids: string[]; after_meal_item_id: string | null };
  payment_modes: Array<{ mode_id: string; name: string }>;
  prices: { currency: string; exponent: number; tax_extra: boolean; service_charge_bp: number };
  categories: Array<{ category_id: string; name: string }>;
  groups: Array<{ group_id: string; name: string; description: string | null; item_ids: string[] }>;
  items: Array<{ item_id: string; category_id: string; name: string; size: string | null; description: string | null; price_minor: number; unit: string; weighed: boolean; option_groups: string[]; serves: { min: number; max: number } | null; with: Array<{ item_id: string; quantity: number }>; order: number; photo: string | null }>;
  option_groups: Array<{ group_id: string; name: string; min: number; max: number; options: Array<{ option_id: string; name: string; is_default: boolean; price_minor: number }> }>;
  deals: Array<{ deal_id: string; category_id: string; name: string; description: string | null; price_minor: number; order: number; photo: string | null; parts: Array<{ deal_part_id: string; quantity: number; choices: Array<{ item_id: string; extra_price_minor: number }> }> }>;
  /** P-4: the longest-cooking first; `small` may play by itself */
  videos: Array<{ target_id: string; sha256: string; small: boolean }>;
}
interface PickedOption {
  option_id: string;
  quantity: number;
}
export type CartOp =
  | { kind: 'add'; item_id?: string; deal_id?: string; options: PickedOption[]; deal_choices: Array<{ deal_part_id: string; item_id: string; options: PickedOption[] }>; chips: string[]; note: string; quantity?: number; wanted_g?: number; suggested_from?: string }
  | { kind: 'step'; line_id: string; by: number }
  | { kind: 'set_weight'; line_id: string; wanted_g: number }
  | { kind: 'remove'; line_id: string };

/** `code` = the door's code, `offline` when nothing answered. */
export class GuestError extends Error {
  constructor(
    readonly code: string,
    readonly reason?: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}
export const wordOf = (err: unknown): Key => {
  if (!(err instanceof GuestError)) return 'unknown';
  if (err.reason === 'off') return 'off_now';
  if (err.reason !== undefined && hasKey(err.reason)) return err.reason;
  if (err.code === 'QR_CART_FULL') return 'cart_full';
  return hasKey(err.code) ? err.code : 'unknown';
};

/** the hub's clock as its last answer said it; a guest's phone may be hours wrong */
let ahead = 0;
export const hubNow = (): number => Date.now() + ahead;

/** QA P6-13: a hub without power closes no line: a call without an answer after this long is the first sign of it */
const ANSWER_MS = 4_000;
let unanswered: (asked_at: number) => void = () => undefined;
export const onUnanswered = (f: typeof unanswered): void => void (unanswered = f);
let failed: () => void = () => undefined;
/** a call that could not be made at all */
export const onFailed = (f: typeof failed): void => void (failed = f);

export async function send(method: string, path: string, token: string | null, body?: unknown, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  const asked_at = Date.now();
  const slow = signal === undefined ? setTimeout(() => unanswered(asked_at), ANSWER_MS) : undefined;
  try {
    res = await fetch(`/g/v1${path}`, {
      method,
      cache: method === 'GET' ? 'no-cache' : 'no-store',
      headers: { ...(token === null ? {} : { authorization: `Bearer ${token}` }), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(signal === undefined ? {} : { signal }),
    });
  } catch {
    if (signal === undefined) failed();
    throw new GuestError('offline');
  } finally {
    clearTimeout(slow);
  }
  const date = Date.parse(res.headers.get('date') ?? '');
  if (!Number.isNaN(date)) ahead = date - Date.now();
  if (res.ok) return res;
  const error = ((await res.json().catch(() => ({}))) as { error?: { code?: string; details?: Record<string, unknown> } }).error;
  const reason = error?.details?.['reason'];
  throw new GuestError(error?.code ?? 'unknown', typeof reason === 'string' ? reason : undefined, error?.details);
}
async function data<R>(res: Promise<Response>): Promise<R> {
  return ((await (await res).json()) as { data: R }).data;
}

export interface JoinInput {
  code: string;
  token?: string;
  /** made here, before the call: the same one again is the same phone, when an answer was lost */
  new_token: string;
  name?: string;
  party_size?: number;
  together?: boolean;
  asked?: string;
}
export type JoinAnswer = { ask: { visit_id: string; name: string; items: number } } | { ask?: undefined; token: string; view: View };

export const guestApi = {
  join: (input: JoinInput) => data<JoinAnswer>(send('POST', '/join', null, input)),
  me: (token: string) => data<{ view: View } | Ended>(send('GET', '/me', token)),
  here: async (token: string) => void (await send('POST', '/here', token)),
  menu: (token: string) => data<Menu>(send('GET', '/menu', token)),
  quote: (token: string, body: { drop_refused?: true; for?: 'popup'; serve?: 'sync' | 'immediate' }) => data<Quote>(send('POST', '/quote', token, body)),
  send: (token: string, body: { send_id: string; quote_hash: string; serve: 'sync' | 'immediate' }) => data<SendAnswer>(send('POST', '/send', token, body)),
  call: (token: string, shortcut_id: string) => data<{ first_at: number; repeated: boolean }>(send('POST', '/call', token, { shortcut_id })),
  askBill: (token: string, mode_id: string) => data<{ first_at: number; repeated: boolean }>(send('POST', '/ask-bill', token, { mode_id })),
  /** G-4: only a count; nothing waits for it */
  suggestionShown: (token: string, from_item_id: string, item_id: string) => void send('POST', '/suggestion-shown', token, { from_item_id, item_id }).catch(() => undefined),
  bill: (token: string) => data<Bills>(send('GET', '/bill', token)),
  /** §3.12 */
  billPdf: async (token: string): Promise<Blob> => (await send('GET', '/bill.pdf', token)).blob(),
  undo: (token: string, send_id: string) => data<{ undone: boolean; state: 'undone' | 'sent' | 'not_sent' | 'unknown' }>(send('POST', '/undo', token, { send_id })),
  /** A lost answer is asked again with the same op_id: the hub does it once (C-2). */
  async cart(token: string, op: CartOp): Promise<{ version: number; lines: ViewLine[] }> {
    const body = { op_id: newUlid(), op };
    const go = async () => (await data<{ cart: { version: number; lines: ViewLine[] } }>(send('POST', '/cart', token, body))).cart;
    try {
      return await go();
    } catch (err) {
      if (!(err instanceof GuestError) || err.code !== 'offline') throw err;
      return go();
    }
  },
};
