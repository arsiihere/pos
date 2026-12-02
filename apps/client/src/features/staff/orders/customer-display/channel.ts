import type { Language } from '../../../../i18n';
import type { BillRef, PaymentModeView } from '../../../billing/contracts';
import type { Cart, CartLine } from '../order-screen/cart';

export const DISPLAY_CHANNEL = 'pos-customer-display';
export const DISPLAY_ROUTE = '/customer-display';

interface DisplayLine {
  name: string;
  qty: number;
  line_minor: number | null;
}

export interface DisplayMessage {
  v: 1;
  kind: 'cart' | 'paid' | 'idle';
  lines: DisplayLine[];
  total_minor: number | null;
  ready_by_ms: number | null;
  change_minor?: number;
  /** ⚠️ 05 v1.0.58 QA6-27 (R6-27): the bill's own lines above the total — discount, service charge, tax, rounding — the
   *  hub's summary at the method picked (never computed on the display); absent = none */
  rows?: DisplaySumRow[];
  lang: Language;
}

export interface DisplaySumRow {
  kind: 'discount' | 'service' | 'tax' | 'rounding';
  minor: number;
  rate_bp?: number;
}

/**
 * ⚠️ 05a v1.0.10 CD-1 (05 v1.0.41 DB-1, owner 2026-11-29 DESK-BUILD): the cashier picked a QR / wallet method — the
 * display shows that mode's QR big, its name and the exact amount (the hub's due at that mode, never computed here).
 * Cleared by the next `paid` or `idle` message.
 */
export interface PayQrDisplayMessage {
  v: 1;
  kind: 'pay_qr';
  bill_ref: BillRef;
  mode_id: string;
  mode_name: string;
  amount_minor: number;
  /** the hub's `/assets/payment-qr/<mode_id>?v=…` (any device of the branch, 05a CD-2) */
  qr_url: string;
  lang: Language;
}

/** Every message the display channel carries. */
export type AnyDisplayMessage = DisplayMessage | PayQrDisplayMessage;

/** The QR images the display loads: only the hub's own payment-QR route. */
export const PAY_QR_PREFIX = '/assets/payment-qr/';

/**
 * CD-1 builder: the `pay_qr` message for a mode with a QR image; null when the mode has none (the display keeps what it
 * shows). `amount_minor` = the hub's due at that mode (DB-2 `dues_by_mode`, else the split's `card_due_minor`).
 */
export function payQrDisplay(bill_ref: BillRef, mode: Pick<PaymentModeView, 'mode_id' | 'name' | 'qr'>, amount_minor: number, lang: Language): PayQrDisplayMessage | null {
  if (mode.qr === null) return null;
  return { v: 1, kind: 'pay_qr', bill_ref, mode_id: mode.mode_id, mode_name: mode.name, amount_minor, qr_url: mode.qr.url, lang };
}

export function idleDisplay(lang: Language): DisplayMessage {
  return { v: 1, kind: 'idle', lines: [], total_minor: 0, ready_by_ms: null, lang };
}

/** The only fields taken from the draft are quantities and menu lookups for its lines. */
export function cartDisplay(
  cart: Cart,
  nameOf: (line: CartLine) => string,
  priceOf: (line: CartLine) => number | null,
  total: number | null,
  ready: number | null,
  lang: Language,
  quantityOf: (line: CartLine) => number = (line) => line.quantity ?? 1,
): DisplayMessage {
  if (cart.lines.length === 0) return idleDisplay(lang);
  return {
    v: 1,
    kind: 'cart',
    lines: cart.lines.map((line) => ({ name: nameOf(line), qty: quantityOf(line), line_minor: priceOf(line) })),
    total_minor: total,
    ready_by_ms: ready,
    lang,
  };
}

export function openDisplayChannel(): BroadcastChannel | null {
  try {
    return new BroadcastChannel(DISPLAY_CHANNEL);
  } catch {
    return null;
  }
}

const whole = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const amount = (value: unknown): value is number | null => value === null || whole(value);
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const keys = (value: Record<string, unknown>, allowed: readonly string[]) =>
  Object.keys(value).every((key) => allowed.includes(key));

function isLine(value: unknown): value is DisplayLine {
  return object(value) && keys(value, ['name', 'qty', 'line_minor']) &&
    typeof value['name'] === 'string' && whole(value['qty']) && value['qty'] > 0 && amount(value['line_minor']);
}

const BILL_REF_KEYS = ['bill_id', 'seating_id', 'order_id'] as const;
function isBillRef(value: unknown): value is BillRef {
  if (!object(value)) return false;
  const entries = Object.entries(value);
  return entries.length === 1 && (BILL_REF_KEYS as readonly string[]).includes(entries[0]![0]) && typeof entries[0]![1] === 'string' && entries[0]![1] !== '';
}

/** CD-1: a `pay_qr` message, exactly its keys; the image only from the hub's payment-QR route. */
function readPayQr(value: Record<string, unknown>): PayQrDisplayMessage | null {
  if (!keys(value, ['v', 'kind', 'bill_ref', 'mode_id', 'mode_name', 'amount_minor', 'qr_url', 'lang'])) return null;
  const { bill_ref, mode_id, mode_name, amount_minor, qr_url, lang } = value;
  if (lang !== 'en' && lang !== 'ur') return null;
  if (!isBillRef(bill_ref) || typeof mode_id !== 'string' || mode_id === '' || typeof mode_name !== 'string' || !whole(amount_minor)) return null;
  if (typeof qr_url !== 'string' || !qr_url.startsWith(PAY_QR_PREFIX) || qr_url.includes('//') || qr_url.length > 300) return null;
  return { v: 1, kind: 'pay_qr', bill_ref, mode_id, mode_name, amount_minor, qr_url, lang };
}

export function readDisplayMessage(value: unknown): AnyDisplayMessage | null {
  if (object(value) && value['v'] === 1 && value['kind'] === 'pay_qr') return readPayQr(value);
  if (!object(value) || !keys(value, ['v', 'kind', 'lines', 'total_minor', 'ready_by_ms', 'change_minor', 'lang'])) return null;
  const { v, kind, lines, total_minor, ready_by_ms, change_minor, lang } = value;
  if (v !== 1 || (lang !== 'en' && lang !== 'ur')) return null;
  if (kind !== 'idle' && kind !== 'cart' && kind !== 'paid') return null;
  if (!Array.isArray(lines) || !lines.every(isLine) || !amount(total_minor) || !amount(ready_by_ms)) return null;
  if (ready_by_ms !== null && ready_by_ms > 8.63e15) return null;
  if (kind === 'idle' && (lines.length !== 0 || total_minor !== 0 || ready_by_ms !== null)) return null;
  if (kind === 'cart' && lines.length === 0) return null;
  if (change_minor !== undefined && (kind !== 'paid' || !whole(change_minor))) return null;
  return { v, kind, lines, total_minor, ready_by_ms, lang, ...(change_minor === undefined ? {} : { change_minor }) };
}

/**
 * ⚠️ 02b-TK L-CLIENT-6b item 7 (QA BUG-11, frame CustomerDisplay; G-14): a display window that opens (or reloads)
 * after the cart was built asks for the current screen with this hello; the order screen's publisher answers with what
 * it last showed (or has pending), so the customer sees the cart at once, not only after the next change.
 */
export const DISPLAY_HELLO = { v: 1, hello: true } as const;

export function isDisplayHello(value: unknown): boolean {
  return object(value) && value['v'] === 1 && value['hello'] === true && keys(value, ['v', 'hello']);
}

/** Cart and ETA updates share a trailing send. Paid and idle supersede pending cart updates. */
export function createDisplayPublisher(initialLanguage: Language) {
  const channel = openDisplayChannel();
  let lang = initialLanguage;
  let pending: AnyDisplayMessage | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastSent: string | null = null;
  let last: AnyDisplayMessage | null = null;

  function send(message: AnyDisplayMessage, force = false) {
    const serialized = JSON.stringify(message);
    if (serialized === lastSent && !force) return;
    channel?.postMessage(message);
    lastSent = serialized;
    last = message;
  }
  channel?.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (!isDisplayHello(event.data)) return;
    const now = pending ?? last;
    if (now !== null) send(now, true);
  });

  function cancel() {
    clearTimeout(timer);
    timer = undefined;
    pending = null;
  }

  function publish(message: AnyDisplayMessage) {
    if (channel === null) return;
    const safe = readDisplayMessage(message);
    if (safe === null) return;
    lang = safe.lang;
    if (safe.kind !== 'cart') {
      cancel();
      send(safe);
      return;
    }
    pending = safe;
    timer ??= setTimeout(() => {
      if (pending !== null) send(pending);
      cancel();
    }, 150);
  }

  return {
    publish,
    close() {
      publish(idleDisplay(lang));
      channel?.close();
    },
  };
}
