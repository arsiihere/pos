import { shareWords } from '../../i18n/line-qty';
import { itemLateText } from '../../i18n/item-late';
import { piece } from '../../i18n';
import { lateMinutes, ALERT_CONSTANTS, BILL_REOPEN_REASONS_READ, CHARGE_REMOVE_REASONS, MANAGER_REQUEST_KINDS as DOMAIN_MANAGER_REQUEST_KINDS, COMP_REMOVE_REASONS, RETURN_REASONS, SUPPLIER_PAYMENT_CATEGORY, VOID_REASON_CODES, type AlertFamily, type VoidReasonCode } from '@pos/domain';
import { withKitchenCard } from './kitchen-line';
import { defaultBillingSettings } from '@pos/events';
import { compReasonText } from '../staff/orders/actions/comp-reasons';
import type { AlertCard, AlertDetails, AlertLinkTarget, AlertLock, AlertView, RequestOutcome, WsAlertClosed } from '@pos/events';
import { language, t, type MessageKey } from '../../i18n';
import { billLabel } from '../../i18n/token-label';
import { en, fill } from '../../i18n/en';
import { shownRupees } from '../owner/money';
import { seedReasonKey } from '../desk/flows/Discount';
import { dt } from '../desk/i18n';
import { REASON_KEY } from '../voids/model';
import { isSilent } from './sounds';
import { fillLine } from './fill-line';
// 03b W0.6 (Q-58, Q-66): the 03b / 03c kinds' texts (lane A's file; it imports nothing from here)
import { closedText03b, is03bKind, text03b, title03b } from './labels-03b';

// 01d §3.12: alert texts from the client string tables. Each kind has `alert.<kind>.card` (signed in) and
// `alert.<kind>.lock` (session-less); the parameters come from `display` (lock-safe) and, on the card only,
// `details`. A kind key or a permission key is never shown: an unknown key falls back to a generic text.

/** §3.10: the kinds 01d ships (apps/hub/src/alerts/kinds.ts). */
export const ALERT_KINDS_01D = Object.freeze([
  'test_alert',
  'request_result',
  'pin_use_failed',
  'approval_receipt',
  'answered_on_requester_device',
  'no_approver',
] as const);

interface Labelled {
  kind: string;
  family: AlertFamily;
  lock: AlertLock;
  card?: AlertCard | undefined;
  /** ⚠️ 03b v1.0.35 KQ21-7: the alert's place (01d §3.13.1), on every view */
  target?: AlertLinkTarget | null | undefined;
  outcome?: RequestOutcome | null | undefined;
  /** ⚠️ 05 v1.0.62 QA9-8: a request_result's answerer (01d v1.3.15 `by_name`) and its request's label key (01d v1.3.24) */
  by_name?: string | null | undefined;
  request_label_key?: string | null | undefined;
  /** ⚠️ 03b v1.0.55 KR4-3: a late dish's notice, on the lock view too; its minutes at `raised_at` (`lateNow` = as now) */
  late?: AlertView['late'];
  raised_at?: number | undefined;
  answers?: readonly string[] | null | undefined;
  /** ⚠️ 05 v1.0.57 P9–P11: a money request's facts read now (requests-to-answer `money`) */
  money?: { direction?: 'in' | 'out' | 'advance' | 'drop' | undefined; drawer_minor?: number | undefined; replaces?: { kind: 'amount' | 'percent'; value: number } | undefined; /** ⚠️ 14 v0.3 P-24 */ supplier?: { name: string; owed_minor: number; bills: Array<{ kind: 'delivery' | 'bill' | 'opening'; date: string; amount_minor: number }> } | undefined } | undefined;
}

const isKey = (key: string): key is MessageKey => key in en;

/**
 * ⚠️ 05 v1.0.55 QA5-12 (R5-12, R5-47, R5-25): the manager requests the desk strip and the bell count (open); the
 * kitchen screen never shows them. ⚠️ 05 v1.0.61 QA8-6 (01d DN-13): the list is @pos/domain's; the hub's day
 * close guard reads it without the take-back request (24 T-10).
 */
export const MANAGER_REQUEST_KINDS: ReadonlySet<string> = new Set(DOMAIN_MANAGER_REQUEST_KINDS);

/** ⚠️ 05 v1.0.55 QA5-46 (R5-46): an alert's amount — "Rs 2,969" / "−Rs 2,969", never "Rs -2,969" (one way everywhere) */
export function amountText(minor: number): string {
  const text = fill(t('alerts.amount'), { amount: shownRupees(Math.abs(minor)) });
  return minor < 0 ? `−${text}` : text;
}

/** 01d v1.2.1 P-1: "T12" only for an all-digit table_code; a table name ("Patio 3") as-is; empty → null. */
export function tableLabel(code: string | null | undefined): string | null {
  // ⚠️ 05 v1.0.50 QD-13 (R3-20): a placeholder dash is no table ("— · Card charged on a paid bill · Zain")
  if (code === null || code === undefined || code === '' || code === '—') return null;
  // ⚠️ 05 v1.0.55 QA5-18 (R5-18): a token's "#7" (the hub's ready / late alerts) reads "Token 7"
  return /^[0-9]+$/.test(code) ? fill(t('alerts.table'), { code }) : (billLabel(code) ?? code);
}

/** ⚠️ 05 v1.0.55 QA5-18 (R5-18): a token reads "Token 7", never "#7" — the one shared helper (i18n/token-label) */
export const tokenText = (identifier: string | null): string | null => billLabel(identifier);

function withAddition(identifier: string | null, disposition: string | null | undefined): string | null {
  return identifier !== null && disposition === 'alert.hand_over_unpaid.addition' ? `${identifier} ${t('pass.addition_tag')}` : identifier;
}

const itemWithCount = (l: { name: string; quantity: number }): string => (l.quantity > 1 ? piece(`${l.quantity} × ${l.name}`) : l.name);

function params(d: AlertLock | AlertCard): Record<string, string | null> {
  return {
    table: tableLabel(d.table_code),
    point: d.point_code ?? null,
    requester: d.requester_name ?? null,
    device: d.device_name ?? null,
    // 02b-TK L-CLIENT-2 item 4 (02b v1.0.25 §6.12a, R3-m-4): "Hand over unpaid {identifier}" — card details only
    // ⚠️ 02b v1.0.27 §6.12a (owner 2026-11-28 Q10): a request for an addition-only bill reads "#14 (addition)"
    identifier: 'details' in d ? withAddition(billLabel(d.details?.identifier ?? null), d.details?.disposition) : null, // ⚠️ 05 v1.0.55 QA5-18: "Token 14"
    // ⚠️ 03a v1.2.20 EF-2: `{item}` — a card listing exactly one line names it ("T12 · Chicken Karahi not started");
    // ⚠️ 03a v1.2.21 NS-1 (QA19-8): with its count when more than one piece ("3 × Garlic Naan")
    item: 'details' in d && d.details?.lines?.length === 1 ? itemWithCount(d.details.lines[0]!) : null,
    // 24 T-10: "Take back 1 Karahi, 2 Naan" (card details only)
    dishes: 'details' in d ? (d.details?.item ?? null) : null,
    // ⚠️ 03a v1.2.20 EF-2: "Tandoor: 3 lines not started · 6 min" (station_not_started, card details only)
    station: 'details' in d ? (d.details?.station_name ?? null) : null,
    count: 'details' in d && d.details?.quantity !== undefined ? String(d.details.quantity) : null,
    minutes: 'details' in d && d.details?.minutes_late !== undefined ? String(d.details.minutes_late) : null,
  };
}

/**
 * ⚠️ 05 v1.0.50 QD-13 (R3-20): the bill a card is about, for its chip — the table ("T12", a table name), else the bill's
 * own identifier from the card details ("Token 6", "#14"): a request on a takeaway names its bill too.
 */
export function billChip(d: AlertLock | AlertCard): string | null {
  return tableLabel(d.table_code) ?? ('details' in d && typeof d.details?.identifier === 'string' && d.details.identifier !== '' ? tokenText(d.details.identifier) : null);
}

/**
 * ⚠️ 05 v1.0.50 QD-13 (R3-20): a card always says what it is — when the kind's own words dropped out with an empty part
 * ("Card charged on a paid bill: refund {amount}" → only "Token 6"), the kind's name (`alert.<kind>.name`) leads.
 */
function withKindName(kind: string, parts: readonly string[], line: string): string {
  const nameKey = `alert.${kind}.name`;
  if (!isKey(nameKey)) return line;
  const words = parts.map((p) => p.replace(/\{\w+\}.*$/, '').trim()).filter((p) => p !== '');
  if (words.length === 0 || words.some((w) => line.includes(w))) return line;
  return line === '' ? t(nameKey) : `${t(nameKey)} · ${line}`;
}


/**
 * 02b Q-25 (frame 02b-C03 CompRequests): a comp request has no table on a takeaway or parking order; its card
 * reads "Comp · Takeaway order" instead of the 01d kind text without a table.
 */
function compTakeaway(a: Labelled, display: AlertLock): boolean {
  return a.kind === 'comp' && (display.table_code === null || display.table_code === undefined || display.table_code === '');
}

/**
 * ⚠️ 02b v1.0.66 QA28-2 (QA27 #39): a takeaway / parking comp card names its order — "Comp · Token 14", "Comp · PARKING
 * LEB 1234 SEDAN" — from the hub's `details.identifier` (as a void card); an older hub's card (none) keeps "Comp ·
 * Takeaway order"
 */
function compCustomerText(display: AlertLock): string {
  const id = 'details' in display ? tokenText((display as AlertCard).details?.identifier ?? null) : null;
  return id === null ? t('comp.takeaway_card') : `${t('alert.comp.card')} · ${id}`;
}

/**
 * ⚠️ 05 v1.0.47 QA-7 / QA-28 (F31): a petty `advance` request names its recipient — the card (signed in, never the
 * lock text) reads "Advance · Ali · Rs 1,000" from `details.identifier` (the recipient) and `details.amount`.
 */
function advanceText(a: Labelled, level: 'card' | 'lock'): string | null {
  const c = level === 'card' ? a.card : undefined;
  const d = c?.details;
  if (c === undefined || !c.kind_label_key.startsWith('alert.petty_cash.') || d?.reason !== 'advance') return null;
  const name = d.identifier ?? c.requester_name ?? '';
  return fillLine(t('alert.petty_cash.advance_card'), { name, amount: d.amount === undefined ? null : amountText(d.amount) });
}

/**
 * ⚠️ 05 v1.0.52 QA4-2 (R4-8): a drop request reads "Cash to safe · Rs 20,000 · drawer has Rs 20,550" (the drawer's
 * expected cash when asked, `details.expected_minor`) — never "Petty cash"; who asked is the card's own "from" line.
 */
function dropText(a: Labelled, level: 'card' | 'lock'): string | null {
  const c = level === 'card' ? a.card : undefined;
  const d = c?.details;
  if (c === undefined || !c.kind_label_key.startsWith('alert.petty_cash.') || d?.reason !== 'drop') return null;
  const rs = (m: number | undefined) => (m === undefined ? null : amountText(m));
  // ⚠️ 05 v1.0.55 QA5-22 (R5-22): the approver sees the bag number ("Bag B-12")
  // ⚠️ 05 v1.0.57 P10 (R6-13): the drawer as it is NOW (requests-to-answer `money.drawer_minor`), else as when asked
  // ⚠️ 05 v1.0.59 QA7-11 / QA7-5: "Cash to safe · Sana · Rs 20,000 · Drawer has Rs X" — who asked, and the drawer's expected cash now
  const drawer = a.money?.drawer_minor ?? d.expected_minor;
  const base = fillLine(t('alert.petty_cash.drop_card'), { name: c.requester_name ?? null, amount: rs(d.amount), expected: rs(drawer) });
  // ⚠️ 05 v1.0.62 QA9-14 (R9-14): more than the drawer holds — the approver reads it BEFORE the PIN (the hub refuses it
  // at the approval; R7-5: never refused at the ask, no oracle for the cashier)
  const line = d.amount !== undefined && drawer !== undefined && d.amount > drawer ? `${base} · ${t('alert.petty_cash.drop_over')}` : base;
  return d.identifier !== undefined && d.identifier !== null && d.identifier !== '' ? `${line} · ${fill(t('alert.petty_cash.drop_bag'), { bag: d.identifier })}` : line;
}

/**
 * ⚠️ 05 v1.0.47 QA-29 (F45): a card's amount — a cash difference reads "Short Rs 468" / "Over Rs 120", never "Rs -468"
 */
export function cardAmountText(amount: number, card: { kind_label_key: string } | null | undefined): string {
  const rs = (m: number) => amountText(m);
  if (card?.kind_label_key.startsWith('alert.shift_variance.') !== true || amount === 0) return rs(amount);
  return fill(t(amount < 0 ? 'alerts.amount_short' : 'alerts.amount_over'), { amount: rs(Math.abs(amount)) });
}

/**
 * ⚠️ 05 v1.0.57 P11 (R6-14): a petty cash request says In or Out and names the person who asked — "Petty cash out ·
 * Sana · Rs 5,500" (an advance names its recipient, a drop is "Cash to safe", above).
 */
function pettyText(a: Labelled, level: 'card' | 'lock'): string | null {
  const c = level === 'card' ? a.card : undefined;
  const supplier = c === undefined || a.kind === 'request_result' ? null : supplierTitle(a);
  if (supplier !== null) return supplierRequestText(a.money!.direction, a.money!.supplier!.name, c?.details?.amount);
  const dir = a.money?.direction;
  if (c === undefined || !c.kind_label_key.startsWith('alert.petty_cash.') || (dir !== 'in' && dir !== 'out')) return null;
  const d = c.details;
  return fillLine(t(dir === 'in' ? 'alert.petty_cash.in_card' : 'alert.petty_cash.out_card'), { name: c.requester_name ?? null, amount: d?.amount === undefined ? null : amountText(d.amount) });
}

/** ⚠️ 14 v0.3 P-24: "Pay a supplier from the counter · Karim Traders · Rs 12,000" */
export function supplierRequestText(direction: string | undefined, name: string, amount: number | undefined): string {
  return [t(direction === 'in' ? 'kh.card.in' : 'kh.card.out'), name, amount === undefined ? null : amountText(amount)].filter((x) => x !== null).join(' · ');
}

/** ⚠️ 14 v0.3 P-24 (picture 42): a supplier's payment, or money back from one; null = another request, or a lock text */
export function supplierTitle(a: Pick<Labelled, 'money'>): string | null {
  if (a.money?.supplier === undefined) return null;
  return t(a.money.direction === 'in' ? 'kh.card.in' : 'kh.card.out');
}

/** ⚠️ 05 v1.0.57 P9 (R6-11): a discount request on a bill that has one says what it replaces ("Replaces the Rs 500 discount"). */
export function replacesText(a: Pick<Labelled, 'kind' | 'money'>): string | null {
  const r = a.money?.replaces;
  if (a.kind !== 'discount' || r === undefined) return null;
  return fill(t('alert.discount.replaces'), { what: r.kind === 'percent' ? `${Number((r.value / 100).toFixed(2))}%` : amountText(r.value) });
}

/** 02q §6.5: the card of a guest's call says which one, by the lock key the hub chose; its word ("Water", "Card") is the detail line. */
function guestCallText(a: Labelled, level: 'card' | 'lock'): string | null {
  const key = a.lock.kind_label_key.replace('.lock_', '.card_');
  return a.kind === 'guest_call' && level === 'card' && key !== a.lock.kind_label_key && isKey(key) ? t(key) : null;
}
export const GIVE_BACK_LOCK = 'alert.remove_give_back.lock';
/**
 * ⚠️ 05 v1.0.106 PC-6 (02q QA P2-6): a request to remove a payment `out` (a give-back typed by mistake). The raise put the
 * kind's second lock key on it, and the lock line is on every view; its signed-in words follow from it.
 */
export function isGiveBack(a: Pick<Labelled, 'kind' | 'lock'>): boolean {
  return a.kind === 'remove_payment' && a.lock.kind_label_key === GIVE_BACK_LOCK;
}
/** ⚠️ 03b v1.0.55 KR4-3: a late dish says its minutes, one with nothing to cook "not served yet"; a card raised before
 *  v1.0.55 (no minutes) keeps "cooking long". */
function lateKey(a: Labelled, display: AlertLock): string | null {
  if (a.kind !== 'line_cooking_long') return null;
  const card = display !== a.lock ? a.card?.details : undefined;
  const why = card?.minutes_late !== undefined ? card.late_why : card === undefined ? a.late?.why : undefined;
  return why === undefined ? null : `alert.line_${why === 'cooking' ? 'late' : 'not_served'}.${card === undefined ? 'lock' : 'card'}`;
}
const displayKey = (a: Labelled, display: AlertLock): string => (isGiveBack(a) && display !== a.lock ? 'alert.remove_give_back.card' : (lateKey(a, display) ?? display.kind_label_key));
/** The lock view's minutes of a late dish (the card has them in its details). */
const withLate = (a: Labelled, values: Record<string, string | null>): Record<string, string | null> =>
  a.late === undefined || a.raised_at === undefined || values['minutes'] !== null ? values : { ...values, minutes: String(Math.max(1, lateMinutes(a.raised_at, a.late.since_ms))) };

function textOf(row: Labelled, level: 'card' | 'lock'): string {
  // ⚠️ 03b v1.0.35 KQ21-7 (QA21-7): a kitchen notice on the screen that operates its station reads its card text, from
  // that screen's own line (kitchen-line.ts); a phone keeps the hub's view
  const a = withKitchenCard(row);
  if (a !== row) level = 'card';
  if (is03bKind(a.kind)) return text03b(a, level);
  const display: AlertLock = level === 'card' && a.card !== undefined ? a.card : a.lock;
  if (compTakeaway(a, display)) return compCustomerText(display);
  const advance = guestCallText(a, level) ?? advanceText(a, level) ?? dropText(a, level) ?? pettyText(a, level);
  if (advance !== null) return advance;
  const replaces = level === 'card' ? replacesText(a) : null;
  if (replaces !== null) {
    const key = display.kind_label_key;
    const base = isKey(key) ? fillLine(t(key), params(display)) : t('alerts.unknown.request');
    return `${withKindName(a.kind, t(isKey(key) ? key : 'alerts.unknown.request').split(' · '), base)} · ${replaces}`;
  }
  const result = resultText(a, a.lock, level);
  if (result !== null) return result;
  // AD-82: a request_result reads by its outcome (lock-safe, so on both levels)
  const outcomeKey = a.kind === 'request_result' && a.outcome != null ? `alert.request_result.${a.outcome}` : null;
  const key = outcomeKey ?? displayKey(a, display);
  const template = isKey(key)
    ? t(key)
    : t(a.family === 'urgent' || (a.answers?.length ?? 0) > 0 ? 'alerts.unknown.request' : 'alerts.unknown.alert');
  return withKindName(a.kind, template.split(' · '), fillLine(template, withLate(a, params(display))));
}

/**
 * ⚠️ 05 v1.0.62 QA9-8 (R9-8): THE line of a request_result — the request it answers, named by the request's own lock
 * text (the result carries the request's display, 01d §3.10: "Cash to safe", "Petty cash", "Discount", …), then the
 * outcome with who answered: "Cash to safe · Rejected by Imran". Every place that titles a row (bell, inbox, banner,
 * the requester's history before and after a reload — the catch-up row carries `outcome` and `by_name`) reads it.
 * null when the request's kind is unknown (the AD-82 outcome text stays).
 */
function resultText(a: Labelled, display: AlertLock, level: 'card' | 'lock'): string | null {
  if (a.kind !== 'request_result' || a.outcome == null) return null;
  const key = a.request_label_key ?? display.kind_label_key;
  if (!isKey(key) || key.startsWith('alert.request_result.')) return null;
  // ⚠️ 05 v1.0.81 QA21-34: a bill request's lock text starts with its table ("{table} · Discount · {requester}"): the
  // request is its first plain part ("Discount"), never a bare "Request approved"; then the bill it was about and, on the
  // signed-in card, its amount (01d v1.3.32: the result's card carries the request's `identifier` and `amount`) —
  // "Discount · Token 4 · Rs 500 · Approved by Imran"
  const head = (t(key).split(' · ').find((p) => p.trim() !== '' && !p.includes('{')) ?? '').trim();
  if (head === '') return null;
  const d = a.card?.details ?? null;
  const bill = (d?.identifier !== undefined ? billLabel(d.identifier) : null) ?? tableLabel(display.table_code);
  const amount = bill !== null && d?.amount !== undefined ? amountText(d.amount) : null;
  const by = a.by_name ?? null;
  const decided = a.outcome === 'approved' || a.outcome === 'rejected';
  const verdict =
    decided && by !== null && by !== ''
      ? fill(t(a.outcome === 'approved' ? 'alerts.result.approved_by' : 'alerts.result.rejected_by'), { name: by })
      : decided
        ? t(a.outcome === 'approved' ? 'alerts.result.approved' : 'alerts.result.rejected')
        : (t(`alert.request_result.${a.outcome}` as MessageKey).split(' · ')[0] ?? '');
  // ⚠️ 14 v0.3 P-24 (08e P7-28): a supplier's payment says whom it was for; signed in only, never on a lock line
  if (level === 'card' && a.card !== undefined && a.money?.supplier !== undefined) return inOrder([supplierRequestText(a.money.direction, a.money.supplier.name, d?.amount)], verdict).join(' · ');
  return inOrder([head, bill, amount], verdict).filter((x): x is string => x !== null && x !== '').join(' · ');
}

/** QA P9-41: a card cuts the end of a long line, and in Urdu the verb stands last ("… نے رد کیا"): there the answer comes first */
const inOrder = <T,>(about: T[], verdict: T): T[] => (language() === 'ur' ? [verdict, ...about] : [...about, verdict]);

/** The signed-in text when the row has a card, else the lock text (AD-162/163: lock-only rows). */
export function alertText(a: Labelled): string {
  return textOf(a, a.card !== undefined ? 'card' : 'lock');
}

/**
 * C01 / D01 title (task 41): the alert's text without the parts the card shows on their own (the table chip and
 * "from <name>"), e.g. "Void request", "Test alert". Card text when the row has a card, else lock text.
 */
export function titleText(row: Labelled): string {
  const a = withKitchenCard(row); // ⚠️ 03b v1.0.35 KQ21-7
  if (is03bKind(a.kind)) return title03b(a);
  const level = a.card !== undefined ? 'card' : 'lock';
  const display: AlertLock = level === 'card' && a.card !== undefined ? a.card : a.lock;
  if (compTakeaway(a, display)) return compCustomerText(display);
  const advance = guestCallText(a, level) ?? advanceText(a, level) ?? dropText(a, level) ?? (level === 'card' && a.kind !== 'request_result' ? supplierTitle(a) : null);
  if (advance !== null) return advance;
  const result = resultText(a, a.lock, level);
  if (result !== null) return result;
  const outcomeKey = a.kind === 'request_result' && a.outcome != null ? `alert.request_result.${a.outcome}` : null;
  const key = outcomeKey ?? displayKey(a, display);
  const template = isKey(key)
    ? t(key)
    : t(a.family === 'urgent' || (a.answers?.length ?? 0) > 0 ? 'alerts.unknown.request' : 'alerts.unknown.alert');
  // ⚠️ 05 v1.0.48 QB-11 (R2-30): the card's table chip already names a seating bill — its identifier (the hub sends the
  // table code, 05 DG-14) is not repeated in the title ("T12 · Remove service charge · T12")
  const values = withLate(a, params(display));
  const chip = tableLabel(display.table_code);
  if (chip !== null && (values['identifier'] === chip || values['identifier'] === display.table_code)) values['identifier'] = null;
  const kept = template.split(' · ').filter((part) => !/\{(table|requester|point)\}/.test(part));
  return withKindName(a.kind, kept.length > 0 ? kept : template.split(' · '), fillLine(kept.length > 0 ? kept.join(' · ') : template, values));
}

/** F01 lock line: never an amount, item or reason. */
export function lockText(a: Labelled): string {
  return textOf(a, 'lock');
}

/**
 * 04 v1.0.5 §8 / §3.5 (dl cs13): `details.reason` is `reason_code[: note]` on a void card. A V12 code reads through
 * the existing `void.reason.*` labels, the note after it; an unknown code on a void card reads as the generic
 * "Other" (never the raw string). Any other reason (a comp's chip text, 02b Q-19; a closer's note) is shown as stored.
 */
/**
 * E2E E-8: 05's request kinds send their reason as a code (05 §3.14). The card reads it as the label the bill sheets and
 * the Z use; an unknown code stays as sent.
 */
/** 12 §6.1 #4 `MarkDeliveryCameBack.reason` (the drawer's CAME_BACK_REASONS) */
const CAME_BACK_REASON_CODES = ['customer_not_found', 'refused', 'wrong_address', 'customer_cancelled', 'other'] as const;
const KIND_REASONS: ReadonlyArray<{ prefix: string; codes: readonly string[]; key: (code: string) => MessageKey }> = [
  { prefix: 'alert.reopen_bill.', codes: BILL_REOPEN_REASONS_READ, key: (c) => `billing.report.credit_reason.${c}` as MessageKey },
  { prefix: 'alert.remove_service_charge.', codes: CHARGE_REMOVE_REASONS, key: (c) => `billing.sc.reason.${c}` as MessageKey },
  { prefix: 'alert.remove_comp.', codes: COMP_REMOVE_REASONS, key: (c) => `billing.comp_remove.reason.${c}` as MessageKey },
  // ⚠️ 05 v1.0.41 DB-12: a return's reason reads its billing.return_reason.* label
  { prefix: 'alert.return_items.', codes: RETURN_REASONS, key: (c) => `billing.return_reason.${c}` as MessageKey },
  // ⚠️ 05 v1.0.56 L3 (R5-45): a payment removal's reason in words ("Wrong amount"), never the raw code
  { prefix: 'alert.remove_payment.', codes: ['wrong_mode', 'wrong_amount', 'customer_changed', 'other'], key: (c) => `billing.pay_remove.reason.${c}` as MessageKey },
  // ⚠️ 12 v1.6 (QA) R3-06: a blacklist ask and a cash-once ask carry the came-back reason; R3-09 (3): a rider short its reason
  { prefix: 'alert.blacklist_request.', codes: CAME_BACK_REASON_CODES, key: (c) => `dl.board.reason.came_back.${c}` as MessageKey },
  { prefix: 'alert.blacklisted_cod.', codes: CAME_BACK_REASON_CODES, key: (c) => `dl.board.reason.came_back.${c}` as MessageKey },
  { prefix: 'alert.rider_short.', codes: ['counted_wrong', 'change_given', 'lost', 'other'], key: (c) => `ds.r.${c}` as MessageKey },
];

/**
 * UX (02b v1.0.25 §3.7a Close (R3-M-3), §6.19 `due_changed`): the closer's note of an unpaid hand-over request in
 * words — "Bill went up — ask again", "Bill paid", …; null for any other note.
 */
const HAND_OVER_UNPAID_NOTES = ['due_changed', 'handed_over', 'order_cancelled', 'bill_closed', 'day_closed'] as const;
export function handOverUnpaidNoteText(note: string | null | undefined): string | null {
  return note != null && (HAND_OVER_UNPAID_NOTES as readonly string[]).includes(note) ? t(`alert.hand_over_unpaid.why.${note}` as MessageKey) : null;
}

/** 24 T-10: why a take-back request ended by itself (the hub's note) */
const TAKE_BACK_NOTES = ['replaced', 'not_given_out', 'order_cancelled', 'bill_paid', 'left', 'day_closed'] as const;
export function takeBackNoteText(note: string | null | undefined): string | null {
  return note != null && (TAKE_BACK_NOTES as readonly string[]).includes(note) ? t(`alert.take_back_request.why.${note}` as MessageKey) : null;
}

/**
 * ⚠️ 01d v1.3.12 DN-2, 05 v1.0.40 DG-14 (B22): a discount request's reason is one of the branch's owner-named discount
 * reasons (billing settings); the shell sets them from the branch config (`null` = the built-in defaults).
 */
const DEFAULT_DISCOUNT_REASONS = defaultBillingSettings({ currency_code: 'PKR', currency_exponent: 2 }).discount_reasons;
let discountReasonLabels: ReadonlyMap<string, string> = new Map(DEFAULT_DISCOUNT_REASONS.map((r) => [r.code, r.label]));
export function setDiscountReasonLabels(list: ReadonlyArray<{ code: string; label: string }> | null): void {
  discountReasonLabels = new Map((list ?? DEFAULT_DISCOUNT_REASONS).map((r) => [r.code, r.label]));
}

/** ⚠️ 05 v1.0.96 DR-1: the branch's own label for a discount reason code (undefined = none) */
export function ownerDiscountLabel(code: string): string | undefined {
  return discountReasonLabels.get(code);
}

export function reasonText(reason: string | null | undefined, card: { kind_label_key: string } | null | undefined): string | null {
  if (reason === null || reason === undefined || reason === '') return null;
  if (card?.kind_label_key.startsWith('alert.discount.') === true) {
    // QA P9-42: the word the cashier tapped, as in the Activity log (05 v1.0.96 DR-1: a renamed one as the owner wrote it)
    const seed = seedReasonKey(reason, discountReasonLabels.get(reason));
    return seed !== null ? dt(seed) : (discountReasonLabels.get(reason) ?? reason);
  }
  // the requester's request_result of an unpaid hand-over carries the closer's note (01d §3.13.2 rule 5)
  if (card?.kind_label_key.startsWith('alert.hand_over_unpaid.') === true) return handOverUnpaidNoteText(reason) ?? reason;
  if (card?.kind_label_key.startsWith('alert.take_back_request.') === true) return takeBackNoteText(reason) ?? reason;
  // ⚠️ 05 v1.0.41 DB-31 (DB-9): a petty request for a drop carries the reason `drop` → "Cash to safe"
  if (card?.kind_label_key.startsWith('alert.petty_cash.') === true && reason === 'drop') return t('alert.petty_cash.reason.drop');
  // ⚠️ 05 v1.0.47 QA-7 (F31): an advance's reason `advance` → "Advance"
  if (card?.kind_label_key.startsWith('alert.petty_cash.') === true && reason === 'advance') return t('alert.petty_cash.reason.advance');
  if (card?.kind_label_key.startsWith('alert.petty_') === true && reason === 'settle') return t('alert.petty_cash.reason.settle');
  // ⚠️ 14 v0.3 P-24: a supplier's payment carries its fixed category; nobody typed it as a reason
  if (card?.kind_label_key.startsWith('alert.petty_cash.') === true && reason === SUPPLIER_PAYMENT_CATEGORY) return null;
  const at = reason.indexOf(': ');
  const code = at < 0 ? reason : reason.slice(0, at);
  const note = at < 0 ? null : reason.slice(at + 2);
  // ⚠️ 02b v1.0.66 QA28-3 (QA27 #47, owner ruling 14): a comp card's reason in the same words as the chip the waiter
  // tapped (`compReasonText`: the owner app's reasons in the screen's language; an owner-typed label as typed)
  if (card?.kind_label_key.startsWith('alert.comp.') === true) {
    const words = compReasonText(code);
    return note === null || note === '' ? words : fill(t('audit.reason.with_note'), { reason: words, note });
  }
  const kind = KIND_REASONS.find((k) => card?.kind_label_key.startsWith(k.prefix) === true);
  if (kind !== undefined) {
    if (!kind.codes.includes(code)) return reason;
    const words = t(kind.key(code));
    return note === null || note === '' ? words : fill(t('audit.reason.with_note'), { reason: words, note });
  }
  const known = (VOID_REASON_CODES as readonly string[]).includes(code);
  const voidCard = card?.kind_label_key.startsWith('alert.void_approval.') === true;
  if (!known && !voidCard) return reason;
  const words = t(known ? REASON_KEY[code as VoidReasonCode] : 'void.reason.other');
  return note === null || note === '' ? words : fill(t('audit.reason.with_note'), { reason: words, note });
}

/** ⚠️ 01d v1.3.13 DN-4 (05 v1.0.41 DB-7): the percent of a request card, one decimal at most ("4.3", "10"). */
export function percentText(percent_bp: number): string {
  return String(Math.round(percent_bp / 10) / 10);
}

/**
 * ⚠️ 01d v1.3.13 DN-4 (05 v1.0.41 DB-7): "Rs 286 off Rs 6,624 (4.3%)" when the card carries both `amount` and `total`
 * (05's discount card); null otherwise. `percent_bp` absent → computed from the two.
 */
export function discountOfTotalText(details: Pick<AlertDetails, 'amount' | 'total' | 'percent_bp'> | null | undefined): string | null {
  if (details?.amount === undefined || details.total === undefined) return null;
  // ⚠️ 05 v1.0.61 QA8-24 (lead 2026-12-04): the hub's percent is of the pre-tax subtotal (05 v1.0.47 QA-15), so the card
  // says "of the subtotal"; an older card without percent_bp computes it from the two, so it is of the named total
  const vars = { amount: shownRupees(details.amount), total: shownRupees(details.total) };
  if (details.percent_bp === undefined) return fill(t('alert.details.discount_of_total'), { ...vars, percent: percentText(details.total > 0 ? Math.round((details.amount * 10_000) / details.total) : 0) });
  return fill(t('alert.details.discount_of_subtotal'), { ...vars, percent: percentText(details.percent_bp) });
}

/**
 * ⚠️ 03b v1.0.55 KR4-5: "Running late" names its dish: "Karahi 8 min late · Karahi station · + 2 more". The same words on
 * the banner, the inbox and the late card; null on a card without a named dish (raised before v1.0.55).
 */
export function lateDishText(d: Pick<AlertDetails, 'item' | 'minutes_late' | 'late_since_ms' | 'station_name' | 'late_more'> | null | undefined): string | null {
  if (d?.item === undefined || d.late_since_ms === undefined) return null;
  const station = d.station_name ?? '';
  return [
    d.minutes_late === undefined || d.minutes_late === 0 ? shareWords(d.item) : itemLateText(shareWords(d.item), d.minutes_late),
    station === '' ? null : /\bstation$/i.test(station) ? station : fill(t('alerts.late_station'), { station }),
    d.late_more === undefined ? null : fill(t('alerts.late_more'), { n: String(d.late_more) }),
  ].filter((x) => x !== null).join(' · ');
}

/** §3.12 card only: "Chicken Karahi — Full ×1 · Rs 2,200 · “Customer changed mind”". */
export function detailsText(details: AlertDetails | null | undefined, card?: { kind_label_key: string } | null): string | null {
  if (details === null || details === undefined) return null;
  const late = lateDishText(details); // ⚠️ 03b v1.0.55 KR4-5
  if (late !== null) return late;
  const parts: string[] = [];
  // 03a §3.8 slip_warning (AD-37 (3)): "≈ N min late", against the engine target
  if (details.minutes_late !== undefined) parts.push(fill(t('alerts.minutes_late'), { n: String(details.minutes_late) }));
  // 24 T-10: a take-back's title names its dishes
  if (details.item !== undefined && card?.kind_label_key !== 'alert.take_back_request.card') parts.push(itemQty(shareWords(details.item), details.quantity)); // QA6 NIT: never "×6 ×1"
  const ofTotal = discountOfTotalText(details); // ⚠️ 01d v1.3.13 DN-4: the discount card's one line
  if (ofTotal !== null) parts.push(ofTotal);
  else if (details.amount !== undefined) parts.push(cardAmountText(details.amount, card));
  const reason = reasonText(details.reason, card);
  if (reason !== null) parts.push(`“${reason}”`);
  return parts.length === 0 ? null : parts.join(' · ');
}

/**
 * 02a §6.15 (02a-C02 HandoverBanner, HandoverAnswer): the handover card's `{ quantity: orders, amount: running
 * total }` read "3 orders · Rs 14,250"; both are absent with no live order.
 */
export function handoverDetailsText(details: Pick<AlertDetails, 'quantity' | 'amount'> | null | undefined): string | null {
  if (details === null || details === undefined) return null;
  const parts: string[] = [];
  if (details.quantity !== undefined) parts.push(fill(t('handover.det.orders'), { n: String(details.quantity) }));
  if (details.amount !== undefined) parts.push(amountText(details.amount));
  return parts.length === 0 ? null : parts.join(' · ');
}

/** DQ4: the family word (icon + word + colour); the silent kind reads "Receipt" (by flag, or by kind on lock views). */
export function familyText(family: AlertFamily, silent: boolean | { kind: string; silent?: boolean | undefined } = false): string {
  const quiet = typeof silent === 'boolean' ? silent : isSilent(silent);
  return t(quiet ? 'alerts.family.silent' : `alerts.family.${family}`);
}

/**
 * §3.10 D04 `answered_on_requester_device` title. `{kind}` is filled only from the label `alert.<kind>.name` when
 * the owning module defines one, else the neutral word: a kind key is never shown (§3.12).
 */
export function inPersonTitle(a: { kind: string; lock: AlertLock }): string {
  const nameKey = `alert.${a.kind}.name`;
  const kind = isKey(nameKey) ? t(nameKey) : t('alerts.kind_fallback');
  const p = params(a.lock);
  return fill(t('notice.in_person_title'), { kind, table: p.table ?? '', requester: p.requester ?? '' });
}

/**
 * C01 step marker: "Reminder" on a later step, "Escalated" on the escalation step. ⚠️ 01d v1.3.12 DN-2 (B23): with
 * the raise time and a clock, the escalation step counts only once the escalation time has passed since the raise —
 * the step written at once because no one else could answer (G1-9d) reads as a plain urgent request until then.
 */
export function stepTag(a: { step: number; escalation: boolean; raised_at?: number }, nowMs?: number): string | null {
  if (a.escalation) {
    if (a.raised_at !== undefined && nowMs !== undefined && nowMs - a.raised_at < ALERT_CONSTANTS.approval_branch_ms) return null;
    return t('alerts.tag.escalated');
  }
  return a.step > 0 ? t('alerts.tag.reminder') : null;
}

/** ⚠️ 01d v1.3.12 DN-2: when a row's escalation tag becomes due (null = already, or never). */
export function escalationDueAt(a: { escalation: boolean; raised_at?: number }, nowMs: number): number | null {
  if (!a.escalation || a.raised_at === undefined) return null;
  const at = a.raised_at + ALERT_CONSTANTS.approval_branch_ms;
  return at > nowMs ? at : null;
}

/** BF-4: "from 1 Nov" for a row from an earlier business day (YYYY-MM-DD, the hub's date). */
export function fromDayText(day: string | null | undefined): string | null {
  if (day === null || day === undefined) return null;
  const [, month, date] = day.split('-').map(Number);
  const name = t('alerts.months').split(',')[(month ?? 1) - 1] ?? '';
  return fill(t('alerts.tag.earlier'), { date: `${date ?? ''} ${name}` });
}

/** AD-167: 12-hour times in the hub zone, "2:02 PM" (Latin digits, LTR). */
export function timeText(ms: number, utcOffsetMs: number): string {
  const d = new Date(ms + utcOffsetMs);
  const h = d.getUTCHours();
  const m = String(d.getUTCMinutes()).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

/** C01: "waiting 2 min" on an open request (whole minutes). */
export function waitingText(raisedAt: number, nowMs: number): string {
  return fill(t('alerts.waiting'), { n: String(Math.max(0, Math.floor((nowMs - raisedAt) / 60_000))) });
}

/** C02: hidden at 0, "99+" above 99. */
export function badgeText(n: number): string | null {
  if (n <= 0) return null;
  return n > 99 ? '99+' : String(n);
}

/** §8.1 tablet header (B05): bound and active, paused after the route deadline, or no binding. */
export function bindText(binding: { name: string; until: number } | null, nowMs: number, utcOffsetMs: number): string {
  if (binding === null) return t('bind.none');
  if (nowMs >= binding.until) return t('bind.paused');
  return fill(t('bind.active'), { name: binding.name, time: timeText(binding.until, utcOffsetMs) });
}

/** C01 closed row: "Approved by Imran 2:02 PM" · "Withdrawn" · "Expired" · "Closed". */
export function closedText(
  c: {
    close_reason: WsAlertClosed['reason'] | null;
    decision?: WsAlertClosed['decision'] | undefined;
    by_name?: string | null | undefined;
    at?: number | undefined;
    /** 03b W0.6 (Q-66): the row's kind, its printer problem and a re-targeted Ready's table, for the 03b / 03c lines */
    kind?: string | undefined;
    problem?: string | null | undefined;
    moved_to?: string | null | undefined;
    /** the closer's note when the place knows it (a request_result, or ⚠️ 01d v1.3.8 Q10 the `alert_closed` frame's note) */
    note?: string | null | undefined;
  },
  utcOffsetMs: number,
): string {
  const own = c.kind === undefined ? null : closedText03b(c.kind, c);
  if (own !== null) return own;
  // UX (02b v1.0.25 §3.7a Close, §6.19): an unpaid hand-over request closed by its owner says why, never bare "Closed"
  if (c.kind === 'hand_over_unpaid' && (c.close_reason === 'obsolete' || c.close_reason === 'done')) return handOverUnpaidNoteText(c.note) ?? t('alert.hand_over_unpaid.closed');
  if (c.kind === 'take_back_request' && c.close_reason === 'obsolete') return takeBackNoteText(c.note) ?? t('alert.take_back_request.closed');
  switch (c.close_reason) {
    case 'answered': {
      const approved = c.decision === 'approve' || c.decision === 'accept';
      const rejected = c.decision === 'reject' || c.decision === 'decline';
      if (!approved && !rejected) return t('alerts.closed.closed');
      const name = c.by_name ?? null;
      if (name === null) return t(approved ? 'answer.done_approved' : 'answer.done_rejected');
      // P9-51: no time known, no word for it ("Hamza نے پر رد کیا")
      if (c.at === undefined) return fill(t(approved ? 'alerts.result.approved_by' : 'alerts.result.rejected_by'), { name });
      const time = timeText(c.at, utcOffsetMs);
      return fill(t(approved ? 'alerts.closed.approved' : 'alerts.closed.rejected'), { name, time }).trim();
    }
    case 'withdrawn':
      return t('alerts.closed.withdrawn');
    case 'expired':
      return t('alerts.closed.expired');
    default:
      // done / obsolete / overridden / undone: the owning module may name the reason (e.g. "bill closed")
      return t('alerts.closed.closed');
  }
}

/** ⚠️ 12r: the refusals whose reason the answer window says since the rider app */
const RIDER_APP_REFUSALS: ReadonlySet<string> = new Set(['DELIVERY_BILL_FROZEN', 'DELIVERY_STATE_CHANGED', 'PAYMENT_REFERENCE_DUPLICATE']);

/** §8.1 / brief §6: the answer sheet's error text for a code and its details. 'NETWORK' = socket down. */
export function answerErrorText(
  code: string,
  details: Record<string, unknown>,
  request: { requester_name?: string | null | undefined; kind?: string; /** ⚠️ 12r v0.12 SW-3: the switch */ rider_app?: boolean } = {},
): string {
  // ⚠️ 12r v0.12 §3.1a SW-3 (12-Q72, QA R-55, R-66): off = the words before the rider app; an open door payment is still finished with its own (SW-4)
  if (request.rider_app === false && request.kind !== 'door_payment_return' && RIDER_APP_REFUSALS.has(code)) return t('answer.error.failed');
  const name = typeof details.answered_by_name === 'string' ? details.answered_by_name : null;
  switch (code) {
    case 'REQUEST_NOT_PENDING': {
      if (details.close_reason === 'withdrawn' && request.requester_name != null) {
        return fill(t('answer.error.withdrawn_by'), { requester: request.requester_name });
      }
      if (details.close_reason === 'answered' && name !== null) {
        const approved = details.decision === 'approve' || details.decision === 'accept';
        return fill(t(approved ? 'answer.error.already_approved' : 'answer.error.already_rejected'), { name });
      }
      return t('answer.error.closed');
    }
    case 'PERMISSION_DENIED':
      switch (details.reason) {
        case 'out_of_range':
          return t('answer.error.out_of_range');
        case 'in_person_elsewhere':
          return t('answer.error.in_person_elsewhere');
        case 'listed_device_only': // 05a §8
          return t('answer.error.listed_device_only');
        case 'self':
          return t('answer.error.self');
        default:
          return t('answer.error.not_approver');
      }
    // 05a §8 Errors: DEVICE_NOT_OWNED is no longer returned but reads the same
    case 'DEVICE_ACCESS_DENIED':
    case 'DEVICE_NOT_OWNED':
      return t('answer.error.device_not_set_up');
    case 'DEVICE_ACCESS_SELF':
      return t('answer.error.device_access_self');
    case 'PIN_INVALID':
      return t('answer.error.pin_invalid');
    case 'PIN_LOCKED_OUT':
    case 'DEVICE_LOCKED_OUT': {
      const ms = typeof details.retry_after_ms === 'number' ? details.retry_after_ms : 60_000;
      return fill(t('answer.error.locked_out'), { n: String(Math.max(1, Math.ceil(ms / 60_000))) });
    }
    case 'ALERT_NOT_FOUND':
      return t('answer.error.not_found');
    // 02a §8 Table sheet (G4-2 #19): the bill was paid; the handover closes when the table is cleaned
    case 'TABLE_HANDOVER_STALE':
      return t('handover.stale');
    case 'STAFF_NOT_FOUND':
      return t('answer.error.staff_not_found');
    // 04 v1.0.4 §8: an approve refused before the PIN because a stored `moved` line was served meanwhile
    case 'VOID_NOT_ALLOWED':
      if (details.hint === 'withdraw_and_reask') return t('void.answer.served_meanwhile');
      // any other refusal names its reason (§9: not_movable_stage, stock_not_tracked, day_closed)
      switch (details.reason) {
        case 'not_movable_stage':
          return t('void.block.not_movable_stage');
        case 'stock_not_tracked':
          return t('void.block.stock_not_tracked');
        case 'day_closed':
          return t('void.block.day_closed');
        default:
          return t('errors.UNKNOWN');
      }
    case 'ORDER_BILLED':
      return t('void.err.ORDER_BILLED');
    // ⚠️ 05 v1.0.57 P10 (R6-13): a drop the drawer cannot give says why (never "Something went wrong"); no figure
    // ⚠️ 05 v1.0.61 QA8-NIT: the approver IS the manager — never "ask a manager"
    case 'DROP_OVER_DRAWER':
      return t(request.kind === 'door_payment_return' ? 'dpay.err.over_drawer' : 'answer.error.drop_over_drawer'); // 12r QA R-40
    // ⚠️ 12r RC-8 (QA R-55): the bill waits for the bag
    case 'DELIVERY_BILL_FROZEN':
      return t(details.state === 'came_back' ? 'errors.bag_not_checked' : 'errors.DELIVERY_BILL_FROZEN');
    // ⚠️ 14 v0.3 P-24: we owe less by now, or a bill it was for is gone or paid
    case 'SUPPLIER_CHANGED':
      return t('answer.error.supplier_changed');
    // ⚠️ 12r v0.10 §6.4: the approval of a door payment's return computes it again
    case 'DELIVERY_STATE_CHANGED':
      // ⚠️ 12r QA R-31: and "Remove payment" of cash that went back meanwhile says why
      if (details.reason === 'cash_given_back') return t('errors.DELIVERY_STATE_CHANGED.cash_given_back');
      return t(details.reason === 'return_changed' ? 'dpay.err.changed' : 'errors.DELIVERY_STATE_CHANGED');
    case 'PAYMENT_REFERENCE_DUPLICATE':
      return t('ds.err.duplicate_reference');
    case 'SERVICE_UNAVAILABLE':
      return t('answer.error.busy');
    // ⚠️ 05 v1.0.61 QA8-1 (R8-1): an answer the hub could not apply rolled back — the request still waits; say so
    case 'INTERNAL_ERROR':
      return t('answer.error.internal');
    case 'NETWORK':
      return t('answer.error.offline');
    default:
      return t('answer.error.failed');
  }
}

/** ⚠️ 05 v1.0.58 QA6 NIT ("Seekh Kabab ×6 ×1"): a name with its own "×n" takes the count first ("1 × Seekh Kabab ×6"),
 *  never a second "×" after it; any other name as 01d words it ("Naan ×2") */
export function itemQty(item: string, quantity: number | undefined): string {
  if (quantity === undefined) return item;
  return /×\s*\d+\s*$/.test(item) ? piece(`${quantity} × ${item}`) : piece(`${item} ×${quantity}`);
}

/** "Seekh kebab ×2 · Naan ×4": the dishes of an alert */
export const dishesText = (lines: ReadonlyArray<{ name: string; quantity: number }>): string => lines.map((l) => itemQty(l.name, l.quantity)).join(' · ');
