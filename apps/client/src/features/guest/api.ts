import { newUlid } from '../../app/ulid';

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
}
export interface Ended {
  ended: true;
  reason: string | null;
  bill_until: number | null;
}
export interface Availability {
  menu: string;
  day_open: boolean;
  unavailable: Array<{ item_id: string; why: Why }>;
}
export interface Menu {
  prices: { currency: string; exponent: number; tax_extra: boolean; service_charge_bp: number };
  categories: Array<{ category_id: string; name: string }>;
  items: Array<{ item_id: string; category_id: string; name: string; size: string | null; description: string | null; price_minor: number; unit: string; weighed: boolean; option_groups: string[]; order: number }>;
  option_groups: Array<{ group_id: string; min: number; options: Array<{ option_id: string; is_default: boolean }> }>;
  deals: Array<{ deal_id: string; category_id: string; name: string; description: string | null; price_minor: number; order: number }>;
}
export type CartOp =
  | { kind: 'add'; item_id: string; options: Array<{ option_id: string; quantity: number }>; deal_choices: never[]; chips: never[]; note: ''; quantity?: number; wanted_g?: number }
  | { kind: 'step'; line_id: string; by: number }
  | { kind: 'set_weight'; line_id: string; wanted_g: number }
  | { kind: 'remove'; line_id: string };

/** `code` = the door's code, `offline` when nothing answered. */
export class GuestError extends Error {
  constructor(
    readonly code: string,
    readonly reason?: string,
  ) {
    super(code);
  }
}

export async function send(method: string, path: string, token: string | null, body?: unknown, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`/g/v1${path}`, {
      method,
      cache: method === 'GET' ? 'no-cache' : 'no-store',
      headers: { ...(token === null ? {} : { authorization: `Bearer ${token}` }), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(signal === undefined ? {} : { signal }),
    });
  } catch {
    throw new GuestError('offline');
  }
  if (res.ok) return res;
  const error = ((await res.json().catch(() => ({}))) as { error?: { code?: string; details?: { reason?: string } } }).error;
  throw new GuestError(error?.code ?? 'unknown', error?.details?.reason);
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
