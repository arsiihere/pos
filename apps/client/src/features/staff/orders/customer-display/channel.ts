import type { Language } from '../../../../i18n';

export const DISPLAY_CHANNEL = 'pos-customer-display';
export const DISPLAY_ROUTE = '/customer-display';
/** ⚠️ 05 v1.0.60 QA7-2 (R7-2): how long "Thank you · Rs X" stays after Paid before the display goes idle */
export const THANKS_MS = 5_000;

/**
 * ⚠️ 05 v1.0.60 QA7-2 (R7-2, lead ruling: simplify the customer display): the display shows ONE thing — the bill the
 * counter is paying now (its total at the picked method, the method's name, and the QR for a wallet), else the idle
 * welcome. No bill lines, no rows, no ready time (the old `cart` message is gone). On Paid: "Thank you · Rs X" for
 * THANKS_MS, then idle. The sender derives `pay` from its live hold every render — never a cached bill.
 */
export type DisplayMessage = IdleDisplayMessage | PayDisplayMessage | PaidDisplayMessage;

export interface IdleDisplayMessage {
  v: 1;
  kind: 'idle';
  lang: Language;
}

export interface PayDisplayMessage {
  v: 1;
  kind: 'pay';
  /** the method as the owner named it ("Cash", "Card · HBL", "Easypaisa") */
  mode_name: string;
  /** the hub's due at that method (DB-2 `dues_by_mode` / `totals_by_mode`), never computed on the display */
  amount_minor: number;
  /** a wallet's QR: the hub's `/assets/payment-qr/<mode_id>?v=…` (any device of the branch, 05a CD-2); else null */
  qr_url: string | null;
  lang: Language;
}

export interface PaidDisplayMessage {
  v: 1;
  kind: 'paid';
  /** the money this close took (the closed part's payments) */
  amount_minor: number;
  /** ⚠️ 05 v1.0.73 QA15-9: the method it was paid by ("Cash", "Card · HBL"); absent = not one method (or not known) */
  mode_name?: string;
  lang: Language;
}

/** Every message the display channel carries. */
export type AnyDisplayMessage = DisplayMessage;

/** The QR images the display loads: only the hub's own payment-QR route. */
export const PAY_QR_PREFIX = '/assets/payment-qr/';

/** QA7-2: the bill being paid at a method — a wallet with an uploaded QR carries it, any other method none */
export function payDisplay(mode: { name: string; qr: { url: string } | null }, amount_minor: number, lang: Language): PayDisplayMessage {
  return { v: 1, kind: 'pay', mode_name: mode.name, amount_minor, qr_url: mode.qr?.url ?? null, lang };
}

export function paidDisplay(amount_minor: number, lang: Language, mode_name?: string | null): PaidDisplayMessage {
  return mode_name ? { v: 1, kind: 'paid', amount_minor, mode_name, lang } : { v: 1, kind: 'paid', amount_minor, lang };
}

export function idleDisplay(lang: Language): IdleDisplayMessage {
  return { v: 1, kind: 'idle', lang };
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
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const keys = (value: Record<string, unknown>, allowed: readonly string[]) =>
  Object.keys(value).every((key) => allowed.includes(key)) && allowed.every((key) => key in value);

/** QA7-2: exactly one of the three messages, exactly its keys; a QR image only from the hub's payment-QR route */
export function readDisplayMessage(value: unknown): DisplayMessage | null {
  if (!object(value) || value['v'] !== 1) return null;
  const lang = value['lang'];
  if (lang !== 'en' && lang !== 'ur') return null;
  if (value['kind'] === 'idle') return keys(value, ['v', 'kind', 'lang']) ? { v: 1, kind: 'idle', lang } : null;
  if (value['kind'] === 'paid') {
    // ⚠️ 05 v1.0.73 QA15-9: + the optional method name
    const named = 'mode_name' in value;
    if (!keys(value, named ? ['v', 'kind', 'amount_minor', 'mode_name', 'lang'] : ['v', 'kind', 'amount_minor', 'lang']) || !whole(value['amount_minor'])) return null;
    const mode_name = value['mode_name'];
    if (named && (typeof mode_name !== 'string' || mode_name === '' || mode_name.length > 80)) return null;
    return named ? { v: 1, kind: 'paid', amount_minor: value['amount_minor'], mode_name: mode_name as string, lang } : { v: 1, kind: 'paid', amount_minor: value['amount_minor'], lang };
  }
  if (value['kind'] !== 'pay' || !keys(value, ['v', 'kind', 'mode_name', 'amount_minor', 'qr_url', 'lang'])) return null;
  const { mode_name, amount_minor, qr_url } = value;
  if (typeof mode_name !== 'string' || mode_name === '' || mode_name.length > 80 || !whole(amount_minor)) return null;
  if (qr_url !== null && (typeof qr_url !== 'string' || !qr_url.startsWith(PAY_QR_PREFIX) || qr_url.includes('//') || qr_url.length > 300)) return null;
  return { v: 1, kind: 'pay', mode_name, amount_minor, qr_url, lang };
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

/**
 * QA7-2: one sender of the display (the desk, or the takeaway screen's pay panel). It sends what changed; a display
 * that opens late (BUG-11's hello) gets the last message again. `close` puts the display back to idle first.
 */
export function createDisplayPublisher(initialLanguage: Language) {
  const channel = openDisplayChannel();
  let lang = initialLanguage;
  let lastSent: string | null = null;
  let last: DisplayMessage | null = null;

  function send(message: DisplayMessage, force = false) {
    const serialized = JSON.stringify(message);
    if (serialized === lastSent && !force) return;
    channel?.postMessage(message);
    lastSent = serialized;
    last = message;
  }
  channel?.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (!isDisplayHello(event.data)) return;
    if (last !== null) send(last, true);
  });

  function publish(message: DisplayMessage) {
    if (channel === null) return;
    const safe = readDisplayMessage(message);
    if (safe === null) return;
    lang = safe.lang;
    send(safe);
  }

  return {
    publish,
    close() {
      publish(idleDisplay(lang));
      channel?.close();
    },
  };
}
