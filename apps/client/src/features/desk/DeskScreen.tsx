import { buyerIssue } from '../billing/BillScreen';
import { BuyerSheet, type BuyerEntry, type BuyerIssue } from '../billing/BillSheets';
import { isValidElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { latestRead } from './latest-read';
import type { HubError } from '../../api/hub-admin';
import { createLatest } from '../../api/net';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { blockText } from '../billing/BillScreen';
import { billingErrorKey, CARD_CODE_PATTERN, refusalName, returnableUnits } from '../billing/errors';
import { dt, DtText, TText, type DeskKey } from './i18n';
import { Chip, Ico, Money, Num, off, Rs, Sec, Tm } from './parts';
import { BillRow, idName, Rail, rowKey, shownId, type RailSeg } from './Rail';
import { BillCol, checkPrintState, IdleCol, tapOnly } from './BillCol';
import { DOC_CHECK_MS } from '../print/follow';
import { methodName, OpenShiftCard, paidParts, PayCard, PayCash, PayDone, PayFrozen, PayMixed, PayPick, PayQr, PaySettled, PayShell, followReceipt, receiptStateOf, TakenNote, walletName, type MethodTotals, type ReceiptState } from './PayCol';
import { createDeskKeys, KEY_LOCK_MS, SCAN_FLUSH_MS, type DeskKeyAction, type DeskMethod, type DeskPhase } from './keymap';
import { clockText, majorOf, minorOf, mmss, money } from './format';
import { searchGiveBacks, bestMatch, billPaidMinor, cardModes, refundedInFull, refundReady, refundRefBox, dueAt, groupRows, rushCount, toPayCount, toPayRows, hubSearchQ, modeOf, openSplit, paidBillMinor, receiptSplit, receiptsOf, receiptsWithLeft, paidOn, referenceOk, searchRows, stableOrder, summaryOf, walletModes } from './model';
import type { DeskBill, DeskData, DeskRow, DeskShift, DeskShow, PaymentModeRow } from './data/types';
import type { HubResult } from '../../api/hub-admin';
import { THANKS_MS } from '../staff/orders/customer-display/channel';
import type { BillClosedBy, BillRef, FiscalStatusView, VerifyState } from '../billing/contracts';
import type { FlowsData } from './data/flows-types';
import { isSplit, SplitLeft, SplitPeople, SplitSheet, wholeAt, wholeBill } from './flows/Split';
import { clearTypedBoxSelection, typedBoxSelectAll, typedBoxSelected } from './typed-box';
import { DiscountSheet, reasonLabel, type DiscountAsk } from './flows/Discount';
import type { DiscountRight } from '../billing/discount-right';
import { GiveBackPanel, methodOf, paidAtOf, PaidList, PaidPanel, ReopenSheet, ReturnGivePanel, ReturnSheet, type ReturnAsk } from './flows/Paid';
import { asFlowBill, paymentsOf, type FlowPayment } from './data/flows-types';
import { moneyGivenBack } from '../billing/given-back';
import { FixCodeDialog, PaymentsList, RemoveReasonDialog, type RmReason } from './flows/Payments';
import { DrawerDialog, DropSheet, PettySheet, SettleSheet } from './flows/Petty';
import { NoteField, noteNeeded, noteReady } from './reason-note';
import { SendingCtx, useJustAdded } from './sending';
import { Dlg, Reasons, WaitEndCtx, type WaitEnd } from './flows/parts';
import { InStrip, publishToPay } from '../alerts/DeskStrip';
import { waitingForText } from '../alerts/waiting-for';
import { CHARGE_REMOVE_REASONS, COMP_REMOVE_REASONS } from '@pos/domain';
import { RowTitle } from './Rail';
import type { MyWaiting, PettyPayload, DrawerReason } from './data/flows-types';
import type { DeskTodayRow } from './data/types';
import type { GiveBackView } from '../billing/contracts';
import './styles';
import './flows/styles';
import './devices/styles';
import { itemText } from '../../i18n/line-qty';
import { finalButtons, fiscalizeField, pickFinal, plainFinal, type FinalOrderType } from '../billing/final-choice';
import { pendingOf, waitFinalPermit } from '../billing/final-permit';
import { FinalBillLabel, FinalChoiceRow } from '../billing/FinalChoiceRow';

// 05 v1.0.43 DU-1 – DU-14, DU-27 (frames Main = DeskPayCash, DeskHome, DeskBill, DeskPayCash*, DeskPaid, DeskPrintFailed,
// DeskPayCard, DeskCardBadCode, DeskBlocked, DeskTotalChanged, DeskRush, DeskSearch, DeskSearchPhone,
// DeskOffline, DeskError, DeskNoShift, DeskNoDay, DeskEmpty, DeskPayQR, DeskServiceCharge, DeskScanOpened, DeskCashDrop,
// DeskCashConfirm, DeskDrawerOther, DeskPaidElsewhere, CardDeclinedCheck, Desk*Urdu): the cash desk — one screen,
// rail · bill · pay, no page change while paying. Every figure is what DeskData returns (the hub; in PHASE 1 the
// fixture for the 05 v1.0.41 fields).

export interface DeskScreenProps {
  data: DeskData;
  /** ⚠️ 05 v1.0.73 QA15-8: every read of this desk's own shift (a shift opened now, a PIN switch) — the header follows it */
  onShiftRead?: (r: HubResult<DeskShift>) => void;
  /** ⚠️ 05 v1.0.76 QA17-8: every open-bills read's day (the header names the day and its DR) */
  onDay?: (day: { business_date: string; dr: string } | null) => void;
  /** lane U2: the desk flows (split, discount, paid today, reopen, return, petty, drawer, drop); absent = those actions off */
  flows?: FlowsData;
  online: boolean;
  /** catch-up `stock.business_day` (null = not known yet) */
  dayOpen: boolean | null;
  /** page time (tests pass a clock) */
  now: () => number;
  utcOffsetMs: number;
  /** the device's drawer name ("Counter 1"); ⚠️ 05 v1.0.47 QA-9: null = not known on the client (the hub's shift read
   *  names it: the shift view's `drawer_name`, the 404's `device_name`) */
  drawerName: string | null;
  /** ⚠️ 05 v1.0.48 QB-1: this device's id (the pairing's); a card lock is this device's when its `device_id` is this —
   *  never by name (a device's drawer can read another name). null / absent = not known: the name decides */
  deviceId?: string | null;
  /** the shell's Rush (05a / 02b-TK rush slot) */
  rush?: boolean;
  /** `#/bill?…` opens the desk with this bill picked (01d deep links) */
  openRef?: BillRef | null;
  /** a bill frame on the socket: re-read (BILL_LIST_FRAMES) — the desk subscribes through this */
  subscribeLive?: (onChange: () => void) => () => void;
  onTool?: (tool: 'drawer' | 'petty' | 'shift') => void;
  onAct?: (a: 'split' | 'discount' | 'more', bill: DeskBill) => void;
  /** the waiting count for the shell's Cash desk tab (02b v1.0.37 SH-1) */
  onCount?: (n: number) => void;
  /** ⚠️ 05 v1.0.48 QB-13: "Void them (manager)" — the void request flow for these lines (the route opens it) */
  onVoid?: (lines: Array<{ order_id: string; order_item_id: string; name: string; units: number }>, identifier: string) => void;
  /**
   * ⚠️ 05 v1.0.72 QA14-12: "Remove from bill" — 02b's RemoveItems (the existing unsent-line removal) of these held rounds,
   * every live line; resolves null when removed, else the refusal (the route sends it; absent = no Remove)
   */
  onRemoveHeld?: (order_ids: string[], bill_id: string) => Promise<HubError | null>;
  /** the QR image of a static-QR mode (05a / DB-1 `qr.url`) */
  qrImage?: (mode: PaymentModeRow) => ReactNode;
  tablet?: boolean;
  /** ⚠️ 05 v1.0.67 SM-5: Give discount (own PIN on a shared screen) or Ask a manager — the shared discountRight rule */
  discountRight?: DiscountRight;
  /** ⚠️ 12 v1.5 §8 desk Riders (task 11b): the rail's Riders section (the route mounts it); absent = none */
  riders?: ReactNode;
  /** 12r QA R-57: the rider settle this counter sent last: a bill it closed is let go, never "paid elsewhere" */
  ownSettle?: { name: string; order_ids: string[]; state: 'sent' | 'done' } | null;
  /** ⚠️ 14 v0.3 P-21: the rail's suppliers: to pay, and paid in my shift (the route mounts it); absent = none */
  suppliers?: (seg: RailSeg) => ReactNode;
  /** ⚠️ 12 v1.6 note D-15 (owner D-15): the snapshot's delivery charge item name (the bill column's own row); absent = none */
  chargeName?: string | null;
}

/**
 * ⚠️ 05 v1.0.50 S9: "Print the new check bill" is due when the bill changed after its last printed check bill (the bill
 * view's `check_bill` total vs its total now), until reprinted; never on a paid bill or after a split part (R3-23).
 */
export function reprintCheckDue(b: Pick<DeskBill, 'state' | 'splits' | 'check_bill' | 'totals_default'> & { prints?: DeskBill['prints'] }): boolean {
  if (b.state === 'closed' || b.splits.some((x) => x.state === 'closed')) return false;
  // ⚠️ 05 v1.0.52 QA4-15 (R4-15): only a check bill that really printed (or is printing) asks for a new one — a failed or
  // cancelled job is no paper in the customer's hand (Family 2 was never printed)
  const checks = (b.prints ?? []).filter((x) => x.doc_kind === 'check');
  if (checks.length > 0 && !checks.some((x) => x.state !== 'failed' && x.state !== 'cancelled')) return false;
  return b.check_bill != null && b.check_bill.total_minor !== b.totals_default.total_minor;
}

/** ⚠️ 05 v1.0.62 QA9-1: how often the done screen re-reads a receipt still printing (well inside the ruling's 10 s) */
type Done = { method: DeskMethod | null; wallet?: string | null; parts?: ReturnType<typeof paidParts>; paid: number; gave: number | null; change: number; invoiceRef: string; fiscal: string | null; fiscalNotNeeded?: boolean; code: string | null; printed: ReceiptState; at: number; ref: BillRef };
/** CR-8: AddPayment's answer, kept with an unsent pay */
type AddOk = Extract<Awaited<ReturnType<DeskData['addPayment']>>, { ok: true }>;
type Dialog =
  | { kind: 'cashok'; gave: number; due: number; change: number }
  | { kind: 'declined' }
  // ⚠️ 05 v1.0.50 S2 (4): "I'll take it" — the confirm before TakeOverBill
  | { kind: 'takeover'; name: string | null }
  // ⚠️ 05 v1.0.72 QA14-12 (owner ruling A): paying a bill with held (unsent) lines asks first — Send now / Remove from bill
  | { kind: 'held'; units: number; busy?: true; sendOnly?: true }
  | null;
// ⚠️ 05 v1.0.50 S6: QB-13's unsent-items dialog (Send now / Void / Pack) is removed — Paid on a dine-in / parking bill
// fires every unsent line in the hub's closing transaction
/** lane U2: the flow sheet / dialog over the desk */
type Flow = { kind: 'split' } | { kind: 'discount' } | { kind: 'reopen' } | { kind: 'return' } | { kind: 'fixcode'; payment: FlowPayment }
  | { kind: 'petty' }
  | { kind: 'settle'; a: { entry_id: string; amount_minor: number; recorded_at: number; name: string } }
  | { kind: 'drawer' }
  | { kind: 'drop' }
  | { kind: 'more' }
  /** ⚠️ 05 v1.0.114 BD-1: the buyer's details, and why the hub refused the last ones */
  | { kind: 'buyer'; error: BuyerIssue | null; accepted: string[] | null }
  | null;
/** lane U2: a request this desk raised and waits on (the sheet's waiting card) */
type FlowWait = {
  kind: 'reopen' | 'return' | 'fixcode' | 'petty' | 'settle' | 'drop';
  alert_id: string;
  at: number;
  fix?: { amount: number; code: string };
  sent_to?: string[];
  /** ⚠️ 05 v1.0.61 QA8-5 (R8-5): the bill it was asked for — only that bill's sheet shows the wait */
  bill_id?: string;
  /** ⚠️ 05 v1.0.81 QA21-1: Whole bill on a split bill — the other receipts' requests, waited on after this one */
  more?: string[];
  /** ⚠️ 05 v1.0.61 QA8-4 (R8-4): how it ended without a yes ("Rejected by Imran"), kept until the sheet closes */
  end?: Exclude<WaitEnd, null>;
} | null;
/** lane U2: a toast of a flow (frames DiscountWaiting dark with Open, DiscountApproved green) */
type FlowToast = { node: ReactNode; tone: 'ok' | 'dark'; btn?: { label: ReactNode; on: () => void } } | null;

/** ⚠️ 05 v1.0.50 S2 (6) (was DU-35's "… on Counter 2"): "Sana paid this at 10:14 PM. If you charged a card, void it on
 *  the machine now." — from a refusal's / a closed bill's `by_staff_name` and `at`; null when either is unknown */
export function paidElsewhere(d: { by_staff_name?: unknown; at?: unknown }, utcOffsetMs: number): string | null {
  return typeof d.by_staff_name === 'string' && typeof d.at === 'number' ? fill(t('billing.desk.paid_elsewhere'), { name: d.by_staff_name, time: clockText(d.at, utcOffsetMs) }) : null;
}

/** ⚠️ 05 v1.0.108 PC-7: the bill was closed at another counter with money this person took ("Sana took it, Imran closed
 *  it"): never "cancel that charge" — the money is on the bill. No own money on it: the paid-elsewhere words */
export function closedElsewhere(bill: DeskBill, person: { staff_id: string; name: string } | null, utcOffsetMs: number): string | null {
  const me = person?.staff_id ?? null;
  const own = me === null ? 0 : bill.splits.flatMap((s) => s.payments).reduce((sum, x) => (x.taken_by_staff_id !== me ? sum : sum + (x.direction === 'out' ? -x.amount_minor : x.amount_minor)), 0);
  const by = bill.closed_by;
  // ⚠️ 05 v1.0.114 BD-5 (08e QA P9-75): closed by this same person (a rider settled here): nobody else's close to explain
  if (person !== null && by?.by_staff_name === person.name) return null;
  if (own <= 0 || typeof by?.by_staff_name !== 'string' || typeof by.at !== 'number') return paidElsewhere(by ?? {}, utcOffsetMs);
  return fill(t('billing.desk.closed_elsewhere_own'), { name: by.by_staff_name, time: clockText(by.at, utcOffsetMs), amount: money(own) });
}

/** the paid-elsewhere refusal (409 BILL_NOT_OPEN with its closer), else the closed bill view's `closed_by` */
export function paidByText(e: HubError, utcOffsetMs: number, closedBy?: BillClosedBy | null): string | null {
  if (e.kind !== 'api' || e.code !== 'BILL_NOT_OPEN') return null;
  return paidElsewhere(e.details, utcOffsetMs) ?? (closedBy ? paidElsewhere(closedBy, utcOffsetMs) : null);
}

/** ⚠️ 05 v1.0.60 QA7-2 (R7-2): the money a closed split took (its payments in, less any out) — null when unknown */
export function takenIn(r: HubResult<DeskBill>, split_no: number): number | null {
  if (!r.ok) return null;
  const s = r.data.splits.find((x) => x.split_no === split_no);
  if (s === undefined) return null;
  const n = s.payments.reduce((sum, x) => sum + (x.direction === 'out' ? -x.amount_minor : x.amount_minor), 0);
  return n > 0 ? n : null;
}

/** ⚠️ 05 v1.0.73 QA15-9: the one method a closed part was paid by (null: several, or none) — the customer display names it */
export function paidModeIn(r: HubResult<DeskBill>, split_no: number): string | null {
  if (!r.ok) return null;
  const ids = new Set((r.data.splits.find((x) => x.split_no === split_no)?.payments ?? []).filter((x) => x.direction === 'in').map((x) => x.mode_id));
  return ids.size === 1 ? [...ids][0]! : null;
}

/** ⚠️ 05 v1.0.50 S2 (2): a hold with no heartbeat for HOLD_TTL_MS is gone (the hub reads it so; the desk unfreezes with
 *  it). ⚠️ 05 v1.0.61 QA8-11 (R8-11): 10 s, the hub's (was 60 s). ⚠️ 05 v1.0.76 QA17-1: 30 s, the hub's — the holding
 *  device silent for 30 s releases the hold */
const HOLD_TTL_MS = 30_000;
/** ⚠️ 05 v1.0.76 QA17-1 (replaces QA4-1's 60 s idle close, which let the hold go silently while a customer counted
 *  notes): 3 min with no key or tap in the pay panel asks "Still taking payment? · Yes / Let go" — the hold and its
 *  heartbeat go on while it asks; no answer in 30 s lets the hold go with "Payment let go · nothing was charged here" */
export const IDLE_ASK_MS = 180_000;
export const ASK_ANSWER_MS = 30_000;
/** ⚠️ 05 v1.0.52 QA4-24 (R4-24): a holder whose last heartbeat is too old is offline. ⚠️ 05 v1.0.58 QA6-28 (R6-28):
 *  "· offline" within 10 s of the holder losing its network — a heartbeat every 3 s (HOLD_BEAT_MS), the frozen counter
 *  reads the bill every 2 s, offline after 8 s with no heartbeat (was 20 s / 10 s / 30 s: QA saw it after ~35 s) */
/** ⚠️ 05 v1.0.62 QA9-7 (R9-7): the pointer must rest this long before the next bill opens by itself */
export const JUMP_STILL_MS = 1_000;
const HOLD_OFFLINE_MS = 8_000;
const HOLD_BEAT_MS = 3_000;
/** ⚠️ 05 v1.0.79 QA18-2 (lead ruling; restores QA6-33's 10 s over v1.0.76's 30 s): this counter's pay panel closes (its
 *  draft kept, the hold taken again before Paid) once its last heartbeat the hub took is this old — measured by wall
 *  clock whenever the desk looks (a tick, the page shown again, the hub back, Paid, a late heartbeat answer), never by
 *  counting timers that fire during the outage (a background tab throttles them) */
export const OUTAGE_CLOSE_MS = 10_000;
/** ⚠️ 00 v1.16 CR-3 / CR-8: the frames of one commit arrive within a few ms — one re-read of the open bill per burst */
export const LIVE_BURST_MS = 50;
/** ⚠️ 05 v1.0.81 QA21-5 (MAJOR): a receipt the printer has not confirmed within this long is "Not printed" on the done
 *  screen, which then stays (no jump to the next bill) until the cashier moves on — a printer gone from the network
 *  takes the hub about a minute to give up; the cashier must know while the customer is still there */
export const RECEIPT_CONFIRM_MS = 5_000;

/** ⚠️ 05 v1.0.48 QB-12 (R2-2): a refused refund — the credit note is issued (written), only the money is not given back;
 *  never "Not paid — nothing was taken" */
const refundErrText = (e: HubError): ReactNode => {
  const head = t('billing.desk.refund_err_title');
  if (e.kind === 'api') {
    const key = billingErrorKey(e.code, e.details, { direction: 'out' });
    if (key !== 'errors.UNKNOWN') return `${head} · ${fill(t(key), { name: refusalName(e.details) })}`;
  }
  return `${head} · ${dt('pay.err.retry')}`;
};

/** ⚠️ 05 v1.0.81 QA21-1: a refused return reads "Return not asked · Only 0 of this item can be returned" — the units
 *  filled (never a raw "{units}"), never "Not paid — nothing was taken" */
export const returnErrText = (e: HubError): ReactNode => {
  const head = t('billing.desk.ret_err_title');
  if (e.kind === 'api') {
    const key = billingErrorKey(e.code, e.details, {});
    if (key !== 'errors.UNKNOWN') return `${head} · ${fill(t(key), { name: refusalName(e.details), units: String(returnableUnits(e.details)) })}`;
  }
  return `${head} · ${dt('pay.err.retry')}`;
};

/** ⚠️ 05 v1.0.52 QA4-3 (R4-3): a refused RemovePayment — "Payment not removed · why", never "Not paid — nothing was taken" */
const rmErrText = (e: HubError): ReactNode => {
  const head = t('billing.desk.rm_err_title');
  if (e.kind === 'api') {
    const key = billingErrorKey(e.code, e.details, {});
    if (key !== 'errors.UNKNOWN') return `${head} · ${fill(t(key), { name: refusalName(e.details) })}`;
  }
  return `${head} · ${dt('pay.err.retry')}`;
};

/** ⚠️ 05 v1.0.59 QA7-17 (R7-17): a refused discount reads "Discount not asked · why" — never "Not paid" */
const discErrText = (e: HubError): ReactNode => {
  const head = t('billing.desk.disc_err_title');
  if (e.kind === 'api') {
    const key = billingErrorKey(e.code, e.details, {});
    // ⚠️ 05 v1.0.67 SM-5: the cap refusal names its amount ("The most you can give is Rs 1,350")
    const amount = typeof e.details['max_minor'] === 'number' ? money(e.details['max_minor']) : '';
    if (key !== 'errors.UNKNOWN') return `${head} · ${fill(t(key), { name: refusalName(e.details), amount })}`;
  }
  return `${head} · ${dt('pay.err.retry')}`;
};

/** ⚠️ 05 v1.0.91 QA26-1: a refused split's words — the hub's reason (`errText`), its line named by the bill's own name for
 *  it ({item}: BILL_SPLIT_INVALID units_missing / units_exceed / deal_whole / option_with_parent) and its amount */
export const splitErrText = (e: HubError, bill: DeskBill | null): ReactNode => {
  if (e.kind !== 'api') return errText(e);
  const id = e.details['order_item_id'];
  const item = typeof id === 'string' ? (bill?.lines.find((l) => l.order_item_id === id)?.name ?? '') : '';
  const amount = typeof e.details['expected_minor'] === 'number' ? money(e.details['expected_minor']) : '';
  const nos = Array.isArray(e.details['split_nos']) ? (e.details['split_nos'] as unknown[]).join(', ') : '';
  const key = billingErrorKey(e.code, e.details, { direction: 'in' });
  if (key !== 'errors.UNKNOWN') return `${dt('pay.err.title')} · ${fill(t(key), { item, amount, n: nos, name: refusalName(e.details) })}`;
  return errText(e);
};

const errText = (e: HubError): ReactNode => {
  // ⚠️ 05 v1.0.43 DU-12: a refusal says why (desk-build's billing error texts, as the bill screen reads them);
  // a lost reply or an unknown code says "try again" (the same command id is resent, never twice)
  if (e.kind === 'api') {
    const key = billingErrorKey(e.code, e.details, { direction: 'in' });
    if (key !== 'errors.UNKNOWN') return `${dt('pay.err.title')} · ${fill(t(key), { name: refusalName(e.details) })}`;
  }
  return `${dt('pay.err.title')} · ${dt('pay.err.retry')}`;
};

/** ⚠️ 05 v1.0.105 PC-1: the blocks that stop a payment before it is taken (the bill's own, or the paying split's) */
const MONEY_BLOCKS: ReadonlySet<string> = new Set(['void_pending', 'weight_pending', 'tax_unresolved']);
/** PC-1: the block that stops the money of this split (its own, or the whole bill's) */
const moneyBlockOf = (bill: DeskBill, split_no: number) => bill.blocks.find((b) => MONEY_BLOCKS.has(b.reason) && (b.split_no === null || b.split_no === split_no)) ?? null;
type DeskSplit = DeskBill['splits'][number];
/** the payments taken on a split (a removed one is not in the list) */
const inIds = (s: DeskSplit | null): string[] => (s?.payments ?? []).filter((x) => x.direction === 'in').map((x) => x.payment_id);
const inMinor = (s: DeskSplit): number => s.payments.reduce((a, x) => a + (x.direction === 'in' ? x.amount_minor : -x.amount_minor), 0);
/** PC-1: the block in words, with the dish ("1 items need a weight: Fish") */
const blockWords = (b: DeskBill['blocks'][number], bill: DeskBill, split: DeskSplit): string => blockText(b, bill, split, null);

/** ⚠️ 05 v1.0.105 PC-2 (02q QA P1-4): a refused CloseSplit. `taken` = the money already on the bill: "Rs X is taken. The
 *  bill can't close yet: why"; null = no money came in: "Can't close yet: why". Never "Not paid — nothing was taken" */
const closeErrText = (e: HubError, bill: DeskBill | null, split: DeskSplit | null, taken: number | null): string => {
  let reasons: string = dt('pay.err.retry');
  if (e.kind === 'api') {
    const d = e.details;
    const key = billingErrorKey(e.code, d, { direction: 'in' });
    if (e.code === 'BILL_CLOSE_BLOCKED' && typeof d['reason'] === 'string' && bill !== null && split !== null) reasons = blockWords({ reason: d['reason'], split_no: split.split_no, details: d } as DeskBill['blocks'][number], bill, split);
    else if (e.code !== 'BILL_CLOSE_BLOCKED' && key !== 'errors.UNKNOWN') {
      const n = d['total_minor'] ?? d['balance_minor'];
      // §3.5 (7) (02q QA P1-23): the bill got cheaper than its money — "Give back Rs 146 first", never "−Rs 146 still to take"
      if (e.code === 'BILL_BALANCE_DUE' && typeof n === 'number' && n < 0) reasons = fill(t('billing.blocks.refund_due'), { amount: money(-n) });
      else reasons = fill(t(key), { threshold: typeof d['threshold_minor'] === 'number' ? money(d['threshold_minor']) : '', name: refusalName(d), amount: typeof n === 'number' ? money(n) : '', n: String(d['split_no'] ?? split?.split_no ?? '') });
    }
  }
  return taken === null ? fill(t('errors.BILL_CLOSE_BLOCKED'), { reasons }) : fill(t('billing.desk.taken_blocked'), { amount: money(taken), reasons });
};

/** ⚠️ 05 v1.0.55 QA5-23 (R5-23): a paid bill's lines carry no `held` tag (a stale "Held" on the T14 done screen) */
export function withoutHeld(b: DeskBill, paid: boolean): DeskBill {
  return paid && b.lines.some((l) => l.tags.includes('held')) ? { ...b, lines: b.lines.map((l) => (l.tags.includes('held') ? { ...l, tags: l.tags.filter((x) => x !== 'held') } : l)) } : b;
}

/** ⚠️ 05 v1.0.58 QA6-33 (R6-33): a card code typed and not yet paid, by bill (row key) — kept for the page's life, so a
 *  desk that is mounted again (the hub restarted, the shell re-read the session) gives it back on that bill's Card */
const TYPED_CODES = new Map<string, string>();
/** ⚠️ 05 v1.0.110 PC-10: the amount due each typed code or wallet reference was typed for (bill | method | split | mode | part) */
const TYPED_DUE = new Map<string, number>();

/** QA5-35: this desk's drop requests by alert id (kept while the page lives: a desk re-mount keeps the names) */
const DROP_LABELS = new Map<string, string>();

const refOf = (r: { bill_id: string | null; seating_id: string | null; order_id: string | null }): BillRef =>
  r.seating_id !== null ? { seating_id: r.seating_id } : r.order_id !== null ? { order_id: r.order_id } : { bill_id: r.bill_id! };

/** ⚠️ 05 v1.0.47 QA-29 (F51), 05 v1.0.72 QA14-27: the page and the desk's scrolled parents back to the top, so the shell's
 *  bar stays in view (after the open-shift card, and on every bill opened) */
function pageToTop(root: HTMLElement | null): void {
  for (let el = root?.parentElement ?? null; el !== null; el = el.parentElement) if (el.scrollTop > 0) el.scrollTop = 0;
  try {
    window.scrollTo(0, 0);
  } catch {
    /* no scrolling here */
  }
}

export function DeskScreen(p: DeskScreenProps) {
  const { data } = p;
  const [rows, setRows] = useState<DeskRow[]>([]);
  // ⚠️ 05 v1.0.70 QA12-3: approved returns still to give back (open-bills `give_backs`), first on To pay for any cashier
  const [giveBacks, setGiveBacks] = useState<GiveBackView[]>([]);
  const [read, setRead] = useState<'loading' | 'ok' | 'error' | 'offline'>('loading');
  const [readAt, setReadAt] = useState<number | null>(null);
  const [modes, setModes] = useState<PaymentModeRow[]>([]);
  const [shift, setShift] = useState<DeskShift | 'none' | null>(null);
  const [seg, setSeg] = useState<RailSeg>('pay');
  const guestsSending = useContext(SendingCtx);
  const [q, setQ] = useState('');
  const [selKey, setSelKeyState] = useState<string | null>(null);
  // ⚠️ 00 v1.16 CR-5 (QA14-2 BLOCKER): the open bill changes only by the cashier's action — every change of selection
  // (and every open started) moves `selGen`; a read made before it is dropped, and the slower open read is aborted
  const selGen = useRef(0);
  const opening = useRef(createLatest());
  const selKeyRef = useRef<string | null>(null);
  const setSelKey = (k: string | null) => {
    selGen.current += 1;
    if (k === null) opening.current.abort();
    selKeyRef.current = k; // now, not at the next drawing: a live read that starts in between must not read the old bill (12r QA R-57)
    setSelKeyState(k);
  };
  // QA6-20: the row the cashier is on keeps its place in the rail (stableOrder's `pinned`)
  selKeyRef.current = selKey;
  /** QA6-20: this counter is on a pay screen — the rail's rows keep their places (set below with holdingNow) */
  const payingRef = useRef(false);
  /** QA6-20: the open bill's id once it has one (the rail's row may then carry only that id) */
  const billIdRef = useRef<string | null>(null);
  // the ref the bill was opened with (seating / key / bill): commands on a bill with no id yet send it as it came
  const [openRefState, setOpenRef] = useState<BillRef | null>(null);
  const [bill, setBill] = useState<DeskBill | null>(null);
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  // ⚠️ 05 v1.0.74 QA16-19 (MINOR, lead ruling): keys typed right after the cashier opens a bill ("/" 1500 Enter on Token 1
  // before it loaded) are kept — held while it loads and through the 600 ms lock (DU-14), then replayed in order, one
  // key per render; a leading Enter is still dropped (DU-14's stray Enter). `until` null = still loading
  const typeAhead = useRef<{ keys: string[]; until: number | null; owner: unknown } | null>(null);
  const [replay, setReplay] = useState<string[]>([]);
  const releaseTypeAhead = useRef(() => undefined as void);
  releaseTypeAhead.current = () => {
    const h = typeAhead.current;
    if (h === null || h.until === null || p.now() < h.until) return;
    typeAhead.current = null;
    const ks = [...h.keys];
    while (ks[0] === 'Enter') ks.shift();
    if (ks.length > 0) setReplay((x) => [...x, ...ks]);
  };
  const [method, setMethod] = useState<DeskMethod | null>(null);
  const [gave, setGave] = useState<number | null>(null);
  const [noteSel, setNoteSel] = useState<'exact' | number | null>(null);
  // ⚠️ 05 v1.0.48 QB-4 (R2-10): the "Customer gave" the cashier said yes to on the panel (change over the biggest note)
  const [bigOk, setBigOk] = useState<number | null>(null);
  const [code, setCode] = useState('');
  const [wallet, setWallet] = useState<string | null>(null);
  // ⚠️ 05 v1.0.50 S1: the card METHOD picked (a card is a payment method like a wallet: several allowed, each its own
  // reference pattern and rate); null = the first card method
  const [cardSel, setCardSel] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  // ⚠️ 05 v1.0.55 QA5-41 (R5-41): a code / reference box refused a key outside letters and digits — the box is emptied
  // and says "Only letters and digits" (never trimmed silently: scanner junk `]C1POSB<>&"';9x` was accepted as C1POSB);
  // Paid waits until the box is cleared
  const [junk, setJunk] = useState(false);
  const [err, setErr] = useState<ReactNode | null>(null);
  const [blockPaid, setBlockPaid] = useState(false);
  const [headChip, setHeadChip] = useState<ReactNode | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  // ⚠️ 05 v1.0.47 QA-26 (F34): the mixed-pay panel (first method, its amount, the method of the rest), and the part
  // being taken now (the first method's panel pays `amount`, then the second method's panel is current)
  const [mixed, setMixed] = useState<{ first: DeskMethod; then: DeskMethod; amount: number | null } | null>(null);
  const [part, setPart] = useState<{ amount: number; then: DeskMethod } | null>(null);
  // ⚠️ 05 v1.0.50 S2: the bill this counter holds (its StartPaying taken), the bill taken over from it (row key, by whom,
  // when), "Esc" on the Paid screen (no next-bill auto-open), and when this desk last changed a bill's money itself (a
  // live "The bill changed" is another device's change only)
  const holdingRef = useRef<string | null>(null);
  // ⚠️ 05 v1.0.55 QA5-6 (R5-6): a split is ONE hold for the whole bill — after Person 1 is paid this counter keeps the
  // hold (heartbeat and all) until the bill is Paid or its cashier leaves it; Person 2 elsewhere needs "I'll take it"
  const [splitHold, setSplitHold] = useState<string | null>(null);
  const [takenOver, setTakenOver] = useState<{ key: string; by: string | null; at: number } | null>(null);
  const [stayOnPaid, setStayOnPaid] = useState(false);
  const ownChangeAt = useRef(0);
  /** ⚠️ 00 v1.16 CR-3 / CR-8 (QA14-11): a pay whose answer did not come (no reply, a timeout). Try again resends the SAME
   *  commands (the same payload, so the same command_id, M19: the hub's stored answer, never a second payment) and the
   *  done screen and the change come from their answers; a read that meanwhile says the bill is paid finishes it the
   *  same way, never "paid elsewhere" */
  // BD-1: the buyer of the next close, in memory only, for the bill it was typed on (`buyerHeld` = its row key)
  const heldBuyer = useRef<{ key: string | null; entry: BuyerEntry } | null>(null);
  const [buyerHeld, setBuyerHeld] = useState<string | null>(null);
  /** the entry typed on THIS bill, never another's */
  const buyerOf = (key: string | null): { buyer?: BuyerEntry } => (heldBuyer.current === null || heldBuyer.current.key !== key ? {} : { buyer: heldBuyer.current.entry });
  const dropBuyer = (): void => {
    heldBuyer.current = null;
    setBuyerHeld(null);
  };
  const unsent = useRef<{ key: string | null; split_no: number; add: Parameters<DeskData['addPayment']>[0] | null; added: AddOk | null; close: Parameters<DeskData['closeSplit']>[0] | null } | null>(null);
  const closeBuyer = useCallback(() => setFlow((f) => (f?.kind === 'buyer' ? null : f)), []);
  const finishPay = useRef<() => void>(() => undefined);
  const rootRef = useRef<HTMLDivElement | null>(null);
  // ⚠️ 05 v1.0.72 QA14-27 (MINOR): opening a bill never leaves the page scrolled (Counter 2: the top bar was cut)
  useEffect(() => {
    if (selKey !== null) pageToTop(rootRef.current);
  }, [selKey]);
  // BD-1: another bill, or this one closed or no longer above the amount: the entry goes. Only a close with no answer yet keeps it
  const buyerGone = bill !== null && (bill.state === 'closed' || bill.buyer?.required !== true || bill.buyer.waived);
  useEffect(() => {
    if (heldBuyer.current !== null && unsent.current === null && (heldBuyer.current.key !== selKey || buyerGone)) dropBuyer();
  }, [selKey, buyerGone]);
  const [toast, setToast] = useState<ReactNode | null>(null);
  /** ⚠️ 05 v1.0.60 QA7-2 (R7-2): the money the last close took — "Thank you · Rs X" on the customer display for 5 s */
  const [thanks, setThanks] = useState<number | null>(null);
  const [thanksMode, setThanksMode] = useState<string | null>(null); // ⚠️ 05 v1.0.73 QA15-9
  /** ⚠️ 05 v1.0.73 QA15-13: a split person's cash change — on the pay screen until the next payment or bill (was a toast) */
  /** ⚠️ 05 v1.0.105 PC-2: money in, the bill not closed — what the pay column says of it (`text` null = the block is gone,
   *  only the change stays), for this bill until it closes or the cashier leaves it */
  const [moneyIn, setMoneyIn] = useState<{ key: string | null; text: string | null; change: number; ids: string[]; cash_id: string | null } | null>(null);
  const [partChange, setPartChange] = useState<{ person: number; change: number; bill: string | null } | null>(null);
  // lane U4 (DU-26, frame TabletPayAtTable): the tablet pays at the table — bill + a full pay column, no rail
  const [atTable, setAtTable] = useState(false);
  const [scanFlash, setScanFlash] = useState<string | null>(null);
  const [drawerOther, setDrawerOther] = useState<string | null>(null);
  const [floatAmt, setFloatAmt] = useState<number>(500_000);
  const [floatChip, setFloatChip] = useState<'empty' | 5000 | 10000 | 'last' | null>(5000);
  // ⚠️ 05 v1.0.47 QA-9 / QA-29 (F9, F47): what the hub's "no shift" says about this device's drawer — its name and the
  // last counted cash (both optional details of 404 SHIFT_NOT_FOUND); the refusal of OpenShift (409 DRAWER_IN_USE)
  const [noShift, setNoShift] = useState<{ device_name: string | null; last_counted_minor: number | null; held_by?: string | null }>({ device_name: null, last_counted_minor: null });
  const [openErr, setOpenErr] = useState<ReactNode | null>(null);
  const [tick, setTick] = useState(0);
  const [flow, setFlow] = useState<Flow>(null);
  const [flowBusy, setFlowBusy] = useState(false);
  const [flowErr, setFlowErr] = useState<ReactNode | null>(null);
  const [flowToast, setFlowToast] = useState<FlowToast>(null);
  /** row key → when this desk asked a manager (the "Waiting for manager · n′" chip) */
  const [askedAt, setAskedAt] = useState<Record<string, number>>({});
  const approvedSeen = useRef<Set<string>>(new Set());
  // D-2 / DU-16 (build-shots A-14): the hub's rail rows carry no "approved"; this desk follows the 01d answer of its own
  // discount requests (row key → the request) and marks the row approved when the manager said yes
  const discWait = useRef<Map<string, { alert_id: string; ref: BillRef; identifier: string }>>(new Map());
  // ⚠️ 05 v1.0.103 FB-13 (1): the Final bill wait stops when the desk goes
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  const approvedKeys = useRef<Set<string>>(new Set());
  const [paidRows, setPaidRows] = useState<DeskTodayRow[] | null>(null);
  const [paidRow, setPaidRow] = useState<DeskTodayRow | null>(null);
  // ⚠️ 05 v1.0.81 QA21-1 (BLOCKER): the receipt tapped on a paid (split) bill — every per-receipt action takes it
  const [paidInv, setPaidInv] = useState<string | null>(null);
  const [retInit, setRetInit] = useState<Record<string, number> | undefined>(undefined);
  const [flowWait, setFlowWait] = useState<FlowWait>(null);
  // ⚠️ 05 v1.0.61 QA8-4: an ended wait ("Rejected by Imran") lives until its sheet closes
  useEffect(() => {
    if (flow === null && flowWait?.end !== undefined) setFlowWait(null);
  }, [flow, flowWait]);
  const onLive = useRef<() => void>(() => undefined);
  // CR-3 / CR-8: the live re-read of the open bill, once per burst of frames (onLive)
  const liveReread = useRef<() => void>(() => undefined);
  const liveBurst = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (liveBurst.current !== null) clearTimeout(liveBurst.current);
    },
    [],
  );
  const [people, setPeople] = useState<Array<{ staff_id: string; name: string }> | null>(null);
  const [phonePaid, setPhonePaid] = useState<DeskTodayRow[]>([]);
  // ⚠️ 05 v1.0.47 QA-29 (F23): my requests still waiting (01d my-requests), each with Take back
  const [mine, setMine] = useState<MyWaiting[]>([]);
  // ⚠️ 05 v1.0.52 F23: the bill each request of this desk was raised on (alert id → "T7", "Token 4", "Family 2"): the
  // my-requests row is lock-only, so a bill with no table code read "— · Remove service charge"
  const reqBill = useRef(new Map<string, string>());
  // ⚠️ 05 v1.0.55 QA5-35 (R5-35): a request's own name when the hub's lock line names only its kind ("Petty cash · Sana"
  // for a drop) — alert id → "Cash to safe · Rs 16,791"
  const reqLabel = useRef(DROP_LABELS);
  // QA6-33: the code typed on the open bill's card panel, kept beyond this mount (TYPED_CODES)
  const [codeBack, setCodeBack] = useState(false);
  const loadMine = useCallback(async () => {
    const r = await p.flows?.myRequests?.();
    if (r?.ok)
      setMine(
        r.data.map((x) => {
          const own = reqLabel.current.get(x.alert_id);
          if (own !== undefined) return { ...x, text: x.text.startsWith(t('alert.petty_cash.name')) ? `${own}${x.text.slice(t('alert.petty_cash.name').length)}` : own };
          const name = reqBill.current.get(x.alert_id);
          if (name === undefined) return x;
          return { ...x, text: x.text.startsWith('— · ') ? `${name} · ${x.text.slice(4)}` : x.text.includes(name) ? x.text : `${name} · ${x.text}` };
        }),
      );
  }, [p.flows]);
  useEffect(() => void loadMine(), [loadMine]);
  const now = p.now();
  void tick;

  const clock = useCallback((ms: number) => clockText(ms, p.utcOffsetMs), [p.utcOffsetMs]);
  // ⚠️ 05 v1.0.47 QA-9 / QA-23: this device's name — the shift view's drawer device when the hub gives it, else the
  // route's
  const deviceName = (shift !== null && shift !== 'none' ? shift.drawer_name : noShift.device_name) ?? p.drawerName;
  const deviceRef = useRef(deviceName);
  deviceRef.current = deviceName;
  // ⚠️ 05 v1.0.50 S2: a hold is this device's by its device_id (the pairing's), else by its name
  const ownIdRef = useRef(p.deviceId ?? null);
  ownIdRef.current = p.deviceId ?? null;
  const isMine = (c: { device_id?: string; device_name: string | null }): boolean => (ownIdRef.current !== null && c.device_id !== undefined ? c.device_id === ownIdRef.current : c.device_name === deviceRef.current);
  // ---- reads
  const sortMemo = useRef(new Map<string, { asked_at: number | null; opened_at: number; seq?: number }>());
  // ⚠️ 05 v1.0.61 QA8-13: the list is NOT cleared when the desk unmounts — the Cash desk tab's read (useDeskCount) keeps
  // it on every tab, so the counter's inbox knows which Ready cards are still to pay (was QA7-14: cleared here)
  const onDayRef = useRef(p.onDay);
  onDayRef.current = p.onDay;
  // ⚠️ 05 v1.0.90 IQ25-2: an older read answering late never paints over a newer one
  const rowsRead = useRef(latestRead());
  const loadRows = useCallback(async () => {
    const ticket = rowsRead.current.start();
    const r = await data.openBills();
    if (r.ok && !rowsRead.current.fresh(ticket)) return;
    if (r.ok) {
      // ⚠️ 05 v1.0.58 QA6-20: a row keeps its place (stableOrder)
      // ⚠️ 05 v1.0.59 QA7-14 (R7-14): the strip shows a Ready card only while its bill is still to pay
      publishToPay(r.data.bills);
      setRows(stableOrder(r.data.bills, sortMemo.current, rowKey, [selKeyRef.current ?? '', billIdRef.current ?? ''], payingRef.current).map((x) => (approvedKeys.current.has(rowKey(x)) ? { ...x, approved: true } : x)));
      setRead('ok');
      setReadAt(r.data.read_at);
      setGiveBacks(r.data.give_backs ?? []);
      if (r.data.day !== undefined) onDayRef.current?.(r.data.day); // ⚠️ 05 v1.0.76 QA17-8
    } else setRead(r.error.kind === 'network' ? 'offline' : 'error');
  }, [data]);
  const onShiftReadRef = useRef(p.onShiftRead);
  onShiftReadRef.current = p.onShiftRead;
  const loadShift = useCallback(async () => {
    const r = await data.shift();
    onShiftReadRef.current?.(r); // ⚠️ 05 v1.0.73 QA15-8
    if (r.ok) {
      setShift(r.data);
      setDrawerOther(r.data.drawer_held_by?.staff_name ?? null);
    } else if (r.error.kind === 'api' && r.error.code === 'SHIFT_NOT_FOUND') {
      setShift('none');
      const dn = r.error.details['device_name'];
      const last = r.error.details['last_counted_minor'];
      // ⚠️ 05 v1.0.48 QB-11 (R2-18): `drawer_held_by { staff_name, shift_id } | null` — another shift holds this drawer
      const held = r.error.details['drawer_held_by'] as { staff_name?: unknown } | null | undefined;
      setNoShift({
        device_name: typeof dn === 'string' && dn !== '' ? dn : null,
        last_counted_minor: typeof last === 'number' && last >= 0 ? last : null,
        held_by: held != null && typeof held === 'object' ? (typeof held.staff_name === 'string' ? held.staff_name : '') : null,
      });
      if (typeof last === 'number' && last >= 0) {
        setFloatAmt(last);
        setFloatChip('last');
      }
    }
  }, [data]);
  // ⚠️ 05 v1.0.48 QB-9 (R2-11): the PRA status the footer reads (the hub's, the same as the receipt panel's)
  const [fiscal, setFiscal] = useState<FiscalStatusView | null>(null);
  const [finalPick, setFinalPick] = useState<boolean | null>(null); // ⚠️ 05 v1.0.103 FB-12: the tapped choice; null = the default
  const loadFiscal = useCallback(async () => {
    const r = await data.fiscalStatus?.();
    if (r?.ok) setFiscal(r.data);
  }, [data]);
  useEffect(() => {
    void loadRows();
    void loadShift();
    void loadFiscal();
    void data.paymentModes().then((r) => r.ok && setModes(r.data));
  }, [data, loadRows, loadShift]);
  // ⚠️ 05 v1.0.62 QA9-11 (R9-11): the hub refuses the bill list while no day is open and an earlier day's order is
  // still listed (a paid takeaway waiting, DC-2) — the desk said "Bills didn't load" until a reload. The day opening
  // reads the list again (and the shift: the new day's).
  const dayWas = useRef(p.dayOpen);
  useEffect(() => {
    const was = dayWas.current;
    dayWas.current = p.dayOpen;
    if (p.dayOpen === true && was !== true) {
      void loadRows();
      void loadShift();
    }
  }, [p.dayOpen, loadRows, loadShift]);
  useEffect(
    () =>
      p.subscribeLive?.(() => {
        void loadRows();
        onLive.current();
      }) ?? undefined,
    [p.subscribeLive, loadRows],
  );
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  // D-2: a discount approved on the manager's phone — the row is back on top with "Approved" and a toast
  useEffect(() => {
    const now2 = rows.filter((r) => r.approved).map((r) => rowKey(r));
    const fresh = rows.filter((r) => r.approved && !approvedSeen.current.has(rowKey(r)));
    approvedSeen.current = new Set(now2);
    for (const r of fresh) {
      void data.bill(refOf(r)).then((b) => {
        if (!b.ok) return;
        const off = b.data.discount?.discount_minor ?? 0;
        showToast({
          node: (
            <>
              <Ico n="check" /> <DtText k="disc.approved" v={{ n: <Rs m={off} />, b: <Num>{shownId(r.identifier)}</Num> }} />
            </>
          ),
          tone: 'ok',
        });
        if (rowKey(r) === selKeyRef.current) setBill(b.data);
      });
    }
  }, [rows]);

  // ⚠️ 05 v1.0.70 QA12-17: before the first data the desk is loading, never "Hub offline" (the socket is not up yet
  // right after sign-in); a failed first read still says offline
  const offline = read === 'offline' || (!p.online && read !== 'loading');
  const groups = useMemo(() => groupRows(rows), [rows]);
  // ⚠️ 05 v1.0.90 QA25-10: the ONE To pay count (the rail's chip, the Cash desk tab badge)
  const waitingCount = toPayCount(groups);
  useEffect(() => {
    p.onCount?.(waitingCount);
  }, [waitingCount, p.onCount]);
  const rush = p.rush === true || rushCount(groups) >= 12; // ⚠️ 05 v1.0.90 QA25-10: asked bills only

  const search = useMemo(() => (q === '' ? null : { q, ...searchRows(rows, q) }), [q, rows]);
  const giveBackShown = useMemo(() => searchGiveBacks(giveBacks, q), [giveBacks, q]);

  // ---- open a bill
  const resetPay = () => {
    // ⚠️ 05 v1.0.60 QA7-2: the method is gone (another bill, paid, back) — the display follows (derived below)
    setMethod(null);
    setGave(null);
    setNoteSel(null);
    setCode('');
    setReference('');
    setJunk(false);
    setCodeBack(false);
    setErr(null);
    setBlockPaid(false);
    setHeadChip(null);
    setDialog(null);
    setMixed(null);
    setPart(null);
    setMoneyIn(null); // PC-2
    setFinalPick(null); // ⚠️ 05 v1.0.103 FB-12: each bill starts on its order type's default
    // ⚠️ 05 v1.0.52 QA4-14 (R4-14): the card method picked for the last bill never carries over (Meezan stuck after T9)
    setCardSel(null);
  };
  const openBill = useCallback(
    async (ref: BillRef, key: string, o: { auto?: boolean } = {}): Promise<DeskBill | null | undefined> => {
      // CR-5: a newer open (or a close) aborts this read; its late reply never opens this bill
      const ticket = opening.current.next();
      selGen.current += 1;
      // ⚠️ 05 v1.0.74 QA16-19 (MINOR): the cashier's own open keeps what is typed while the bill loads (type-ahead)
      if (o.auto !== true) typeAhead.current = { keys: typeAhead.current?.keys ?? [], until: null, owner: ticket };
      const r = await data.bill(ref, { signal: ticket.signal });
      if (!ticket.current()) {
        if (typeAhead.current?.owner === ticket) typeAhead.current = null; // aborted (a close): the keys are free again
        return undefined;
      }
      if (!r.ok) {
        typeAhead.current = null;
        return null;
      }
      if (typeAhead.current !== null) {
        typeAhead.current.until = p.now() + KEY_LOCK_MS;
        setTimeout(() => releaseTypeAhead.current(), KEY_LOCK_MS);
      }
      setSelKey(key);
      setOpenRef(ref);
      setBill(r.data);
      setPaidRow(null);
      setOpenedAt(p.now());
      setDone(null);
      resetPay();
      // ⚠️ 05 v1.0.68 QA11-1 (R11-1, lead ruling "the search text never vanishes on its own"): only the cashier's own open
      // (a tap, Enter on a search hit) clears the search — the next-bill jump and a deep link keep what is typed
      if (o.auto !== true) setQ('');
      return r.data;
    },
    [data, p],
  );
  /** §6 bill_ref of the open bill: its id once it has one, else the ref it was opened with (a takeaway / parking key
   *  is an `order_id`, never a seating) */
  const refNow = (b: DeskBill): BillRef => (b.bill_id !== null ? { bill_id: b.bill_id } : (openRefState ?? { bill_id: '' }));
  const reread = useCallback(async (o: { live?: boolean } = {}) => {
    // CR-5, 12r QA R-57: this closure still has the bill that was just let go (or left for another): read again, it would come back
    if (bill === null || selKeyRef.current !== selKey) return;
    const gen = selGen.current;
    const r = await data.bill(refNow(bill));
    // CR-5: the cashier moved to another bill (or closed it) meanwhile: this reply is for a bill no longer open
    if (!r.ok || gen !== selGen.current) return;
    // CR-8: this desk's own pay closed it — the pay's own answer (resent, the same command_id) shows the done screen
    if (r.data.state === 'closed' && bill.state !== 'closed' && unsent.current !== null && unsent.current.key === selKey) {
      finishPay.current();
      return;
    }
    // ⚠️ 05 v1.0.50 S2 (6): an open pay panel follows another device's change live — paid elsewhere: the panel closes
    // (the paid-elsewhere text, never a pay panel); changed: "The bill changed: Rs 1,810 → Rs 2,564" and the amounts
    // refresh (this desk's own changes say nothing)
    if (o.live === true && done === null && unsent.current === null && p.now() - ownChangeAt.current > 3_000 && (method !== null || mixed !== null)) {
      if (r.data.state === 'closed' && bill.state !== 'closed') resetPay();
      else if (r.data.state !== 'closed') {
        const mm = method === null ? null : modeOf(modes, method, wallet);
        const was = mm === null ? bill.totals_default.total_minor : (dueAt(bill, mm) ?? bill.totals_default.total_minor);
        const is = mm === null ? r.data.totals_default.total_minor : (dueAt(r.data, mm) ?? r.data.totals_default.total_minor);
        if (was !== is) {
          // the typed "Customer gave" stays (the change follows); "Exact" was the old amount
          if (noteSel === 'exact') {
            setGave(null);
            setNoteSel(null);
          }
          setBlockPaid(false);
          setErr(fill(t('billing.desk.bill_changed'), { from: money(was), to: money(is) }));
        }
      }
    }
    setBill(r.data);
  }, [bill, data, selKey, openRefState, done, method, mixed, modes, wallet, noteSel]);
  // a deep link opens its bill once per ref (the ref object may be new on every render)
  const openKey = p.openRef ? JSON.stringify(p.openRef) : null;
  useEffect(() => {
    if (openKey === null) return;
    const ref = JSON.parse(openKey) as BillRef;
    void openBill(ref, Object.values(ref)[0] as string, { auto: true });
  }, [openKey]);

  // ---- money of the picked bill
  const cashMode = modeOf(modes, 'cash');
  // ⚠️ 05 v1.0.50 S1: the card method picked (several allowed, like wallets), else the first
  const cardMode = modeOf(modes, 'card', cardSel);
  const cards = cardModes(modes);
  const wallets = walletModes(modes);
  const qrMode = modeOf(modes, 'qr', wallet);
  // ⚠️ 05 v1.0.49 QC-1 (R2-15): a part-paid bill says what is left per method, labelled ("Left: Rs 5,100 cash or Rs 6,079
  // card") — the hub's due per mode; a wallet only when its due differs from the card's. Never a bare sum.
  // ⚠️ 05 v1.0.57 P3 (R6-5, R6-26): left to pay is the hub summary's, in ONE method (QC-1's per-method list is gone)
  const totals: MethodTotals | null =
    bill === null
      ? null
      : {
          cash: { due: dueAt(bill, cashMode), rate: cashMode?.tax_rate_bp ?? null, ...(drawerOther !== null ? { off: dt('drawerof.cash_off') } : {}) },
          card: { due: dueAt(bill, cardMode), rate: cardMode?.tax_rate_bp ?? null },
          qr: wallets.length === 0 ? null : { due: dueAt(bill, qrMode), rate: qrMode?.tax_rate_bp ?? null },
        };
  // ⚠️ 05 v1.0.52 QA4-5: mode id → kind, for the footer's tax labels
  const kinds = useMemo(() => Object.fromEntries(modes.map((x) => [x.mode_id, x.kind])), [modes]);
  const methodMode = method === null ? null : modeOf(modes, method, method === 'card' ? cardSel : wallet);
  // ⚠️ 05 v1.0.101 FB-8 / v1.0.103 FB-12: "Final with {AUTHORITY}" / "Final bill" — the order type's default first; greyed
  // while the open split holds (or the picked method is) a mode with no authority code (05-Q4)
  const finalSplit = bill === null ? null : openSplit(bill);
  const finals = finalButtons(fiscal?.final_choice, ((bill?.order_type as string | undefined) ?? 'dine_in') as FinalOrderType, [
    ...(finalSplit?.payments ?? []).filter((x) => x.direction === 'in').map((x) => x.mode_id),
    ...(methodMode === null ? [] : [methodMode.mode_id]),
  ]);
  const finalNow = pickFinal(finals, finalPick);
  // ⚠️ 05 FB-8 (owner D-12 2026-12-21; QA R3-16): no adapter → Paid says "Final bill", the old words small
  const plain = plainFinal(finals);
  const plainPaid = plain ? <FinalBillLabel sub={t('p.done_sub')} /> : undefined;
  // ⚠️ 05 v1.0.114 BD-1 (08e QA P9-43): the buyer's details of a bill above the authority's limit. Asked BEFORE any money is
  // taken; in memory only, sent with the next close, dropped after its answer (B19)
  const needsBuyer = bill !== null && bill.state !== 'closed' && bill.buyer?.required === true && !bill.buyer.waived;
  const buyerIn = needsBuyer && buyerHeld !== null && buyerHeld === selKey;
  const askBuyer = (error: BuyerIssue | null = null, accepted: string[] | null = null) => {
    dropBuyer(); // "Change" starts from an empty form: the number is never shown again
    // as Split: the bill opens and this counter holds it, so Skip has a bill to write on (§6.11)
    if (bill !== null && error === null && accepted === null) startPay(bill);
    setFlow({ kind: 'buyer', error, accepted });
  };
  const buyerRow =
    bill === null || bill.state === 'closed' || bill.buyer?.required !== true ? null : (
      <div className={`tk-banner ${bill.buyer.waived ? 'tk-banner--info' : buyerIn ? 'tk-banner--ok' : 'tk-banner--warn'} dk-buyer`} role="status" data-buyer={bill.buyer.waived ? 'waived' : buyerIn ? 'added' : 'needed'}>
        <Ico n={buyerIn ? 'check' : 'user'} />
        <span className="grow">{bill.buyer.waived ? t('billing.buyer.waived') : buyerIn ? t('billing.buyer.added') : fill(t('billing.buyer.needed'), { threshold: bill.buyer.threshold_minor === null ? '' : money(bill.buyer.threshold_minor) })}</span>
        {!bill.buyer.waived && (
          <button type="button" className="tk-btn" onClick={() => askBuyer()}>
            {t(buyerIn ? 'billing.buyer.change' : 'billing.buyer.add')}
          </button>
        )}
      </div>
    );
  const finalRow = (
    <>
      {buyerRow}
      <FinalChoiceRow buttons={finals} chosen={finalNow} onPick={setFinalPick} />
    </>
  );
  const finalFoot = (extra: ReactNode) => (
    <>
      {extra}
      {finalRow}
    </>
  );
  // ⚠️ 05 v1.0.52 QA4-14: several card methods and none picked yet — Paid waits for the bank
  const cardUnpicked = method === 'card' && cards.length > 1 && cardSel === null;
  const fullDue = bill === null || methodMode === null ? 0 : (dueAt(bill, methodMode) ?? 0);
  // QA-26: while a part of a mixed payment is taken, the method's panel takes that part (held to the full due)
  const due = part !== null && part.amount < fullDue ? part.amount : fullDue;
  const rates = [...new Set(modes.map((m) => m.tax_rate_bp).filter((x): x is number => x !== null))].sort((a, b) => b - a);
  const block = bill?.blocks[0]?.reason ?? null;
  // ⚠️ 05 v1.0.105 PC-1: a dish not weighed, a void waiting, a tax not resolved — on the bill or on the split paying now
  const payingSplit = bill === null || bill.state === 'closed' ? null : openSplit(bill);
  const moneyBlock = payingSplit === null ? null : moneyBlockOf(bill!, payingSplit.split_no);
  const blockIds = moneyBlock?.details['order_item_ids'];
  const blockWhy = moneyBlock === null || !Array.isArray(blockIds) ? null : fill(t('errors.BILL_CLOSE_BLOCKED'), { reasons: blockWords(moneyBlock, bill!, payingSplit!) });
  const whyKey: DeskKey | null = offline
    ? 'pay.why.offline'
    : shift === 'none'
      ? 'pay.why.shift'
      : block === 'void_pending'
        ? 'pay.why.void'
        : block === 'discount_pending' || (bill?.open_requests.some((r) => r.kind === 'discount') ?? false)
          ? 'pay.why.discount'
          : null;

  // ⚠️ 05 v1.0.55 QA5-8 (R5-8): a bill with a discount or a void waiting for a manager can't START a payment (whole or
  // part): the methods and "Pay part …" are off and the reason shows BEFORE any amount is entered (Family 2: the
  // part flow took Rs 5,000, then Paid was off with "discount waiting" — a dead end)
  const reqWait = whyKey === 'pay.why.void' || whyKey === 'pay.why.discount';
  // PC-1: a dish not weighed or a tax not set stops the money too; Split stays (the other people can pay their part)
  const reqBlock = reqWait || blockWhy !== null;
  /** why Paid is off, in words: offline and no shift first, then the block with its dish (PC-1) */
  const whyLine: string | null = whyKey === 'pay.why.offline' || whyKey === 'pay.why.shift' ? dt(whyKey) : (blockWhy ?? (whyKey === null ? null : dt(whyKey)));
  // ⚠️ 12 v1.6 (QA) bug 11 (05 DB-13): a bill the branch's setup keeps from closing (no cash tax rate, the tax office
  // link not ready — the row's `block_reasons`) says so in the pay column; QA saw Cash / Card greyed "—", no reason
  const setupBlock = rows.find((r) => rowKey(r) === selKey)?.block_reasons.find((r): r is 'mode_tax_not_set' | 'fiscal_not_ready' => r === 'mode_tax_not_set' || r === 'fiscal_not_ready') ?? null;
  const setupWhy = offline || setupBlock === null ? undefined : t(`billing.precheck.${setupBlock}`);
  const phase: DeskPhase = done !== null ? 'paid' : bill === null ? 'idle' : method === null ? 'bill' : method;
  // ⚠️ 05 v1.0.50 S9: the bill changed after its last printed check bill (the bill view's check_bill total vs now) —
  // "Print the new check bill" until reprinted; never on a paid bill or after a split part (R3-23)
  const reprintCheck = bill !== null && paidRow === null && reprintCheckDue(bill);
  // ⚠️ 05 v1.0.53 S6b: the bill's held rounds (their lines tagged `held`), never on a paid bill
  const heldOrders = bill === null || bill.state === 'closed' || paidRow !== null ? [] : [...new Set(bill.lines.filter((l) => l.tags.includes('held')).map((l) => l.order_id))];
  // ⚠️ 05 v1.0.72 QA14-12 (owner ruling A): a payment never starts over held lines — the question first (the first
  // payment of a split / partial pay too: either answer leaves no held line, so it is never asked again)
  const heldUnits = bill === null || heldOrders.length === 0 ? 0 : bill.lines.filter((l) => l.tags.includes('held')).reduce((a, l) => a + l.units, 0);
  const heldSay = (text: string) => {
    setToast(text);
    setTimeout(() => setToast((x) => (x === text ? null : x)), 5000);
  };
  const askHeldRef = useRef<() => boolean>(() => false);
  askHeldRef.current = () => {
    if (heldOrders.length === 0 || done !== null) return false;
    setDialog({ kind: 'held', units: heldUnits });
    return true;
  };
  // ⚠️ 05 v1.0.50 S2 (3), (4): another counter is taking payment for the open bill (its live hold) — frozen here; or
  // this counter's hold was taken over ("Taken over by Ali at 10:21") — frozen at once
  const holdOther =
    bill !== null && bill.state !== 'closed' && done === null && paidRow === null && bill.hold != null && !isMine(bill.hold) && now <= bill.hold.last_seen + HOLD_TTL_MS ? bill.hold : null;
  // ⚠️ 05 v1.0.55 QA5-5 (R5-5): the take-over state ends WITH the hold — "Taken over by Ali …" only while Ali's hold is
  // live; once it ends (Paid, Ali leaves, 60 s idle / no heartbeat) this counter un-freezes (live frame, else the
  // frozen re-read and this tick), also after a reload (the hub's hold is the only source)
  const taken = takenOver !== null && takenOver.key === selKey && holdOther !== null ? takenOver : null;
  const frozen = holdOther !== null;
  const reqBlockRef = useRef(false);
  const reqWaitRef = useRef(false);
  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;
  reqBlockRef.current = reqBlock;
  reqWaitRef.current = reqWait;
  // ⚠️ 05 v1.0.50 S2 (6): a bill paid on another counter while open here: the paid-elsewhere text, never a pay panel
  const paidHere = bill !== null && bill.state === 'closed' && done === null && paidRow === null;
  // 12r QA R-57: her own rider settle closed it: nobody else took it and no card charge is to be cancelled
  // ⚠️ 12r QA R-92: it belongs to the bill that was open when she settled, once: the same bill opened later (reopened) is a bill like any other
  const settledOn = useRef<{ settle: DeskScreenProps['ownSettle']; key: string | null }>({ settle: undefined, key: null });
  if (settledOn.current.settle !== p.ownSettle) settledOn.current = { settle: p.ownSettle, key: selKey };
  const ownSettled = bill !== null && p.ownSettle != null && settledOn.current.key !== null && settledOn.current.key === selKey && done === null && paidRow === null && bill.lines.some((l) => p.ownSettle!.order_ids.includes(l.order_id)) ? p.ownSettle : null;
  const ownDone = ownSettled?.state === 'done' ? ownSettled : null;
  useEffect(() => {
    if (ownDone === null) return;
    settledOn.current.key = null;
    setBill(null);
    setSelKey(null);
    resetPay();
    heldSay(fill(t('ds.settled_with'), { name: ownDone.name }));
    void loadRows();
  }, [ownDone]);
  const paidText = paidHere && ownSettled !== null ? t('errors.BILL_NOT_OPEN') : paidHere ? (closedElsewhere(bill, p.flows?.me() ?? null, p.utcOffsetMs) ?? t('errors.BILL_NOT_OPEN')) : null;
  const paying = bill !== null && done === null && paidRow === null && !frozen && bill.state !== 'closed' && (method !== null || mixed !== null || flow?.kind === 'split' || flow?.kind === 'buyer');
  // QA5-6: this counter still holds the bill between the people of a split (no method picked yet)
  const holdingNow = paying || (bill !== null && splitHold !== null && splitHold === bill.bill_id && bill.state !== 'closed' && done === null && paidRow === null && !frozen);
  const holdingNowRef = useRef(holdingNow);
  // ⚠️ 05 v1.0.60 QA7-2 (R7-2, lead ruling): the customer display shows ONE thing — the bill this counter is paying now:
  // the method picked and the hub's due at it, recomputed from the live bill on every read (a re-read, a live frame);
  // a frozen / taken-over / closed bill or no method → idle. After Paid: "Thank you · Rs X" for 5 s, then idle.
  // Never a cached bill: the previous bill's "Paid · Rs 1,255" while Token 7 was paid is gone with the old messages.
  // ⚠️ 05 v1.0.61 QA8-15 (R8-15): a method is shown only once PICKED — with several card methods (or wallets) "Card"
  // alone picks none, never the first one's name ("Card · HBL")
  const methodPicked = method === 'cash' || (method === 'card' ? cardSel !== null || cards.length <= 1 : method !== null && (wallet !== null || wallets.length <= 1));
  const displayNow: DeskShow | null =
    paying && method !== null && methodPicked && methodMode !== null && due > 0 ? { kind: 'pay', mode_id: methodMode.mode_id, amount_minor: due } : thanks !== null ? { kind: 'paid', amount_minor: thanks, ...(thanksMode !== null ? { mode_id: thanksMode } : {}) } : null;
  const displayKey = JSON.stringify(displayNow);
  useEffect(() => {
    data.showOnDisplay(displayNow);
  }, [displayKey]);
  useEffect(() => {
    if (thanks === null) return;
    const t = setTimeout(() => setThanks(null), THANKS_MS);
    return () => clearTimeout(t);
  }, [thanks]);
  useEffect(() => {
    if (paying && method !== null) setThanks(null);
  }, [paying, method]);
  holdingNowRef.current = holdingNow;
  payingRef.current = holdingNow;
  billIdRef.current = bill?.bill_id ?? null;
  /** ⚠️ 05 v1.0.58 QA6-22 (R6-22): the page time of this counter's last StartPaying the hub took (its hold's heartbeat) */
  const lastBeatRef = useRef(0);
  const beatBusy = useRef(false);
  /** ⚠️ 05 v1.0.74 QA6-33 (lead ruling): the pay panel a lapsed hold closed (no heartbeat for 10 s: the hub may give the
   *  bill to another counter) — its method, card and code kept on this device until the hub answers again: the bill
   *  still free → the hold is taken again and the panel comes back as it was; taken or paid elsewhere → nothing comes back
   *  and the cashier is told to cancel a card charge they may have made */
  // ⚠️ 05 v1.0.79 QA18-2: the wallet and its reference are kept too (QA's Easypaisa EP000401)
  const draftRef = useRef<{ key: string; method: DeskMethod; cardSel: string | null; code: string; wallet: string | null; reference: string } | null>(null);
  /** ⚠️ 05 v1.0.76 QA17-1: the page time the "Still taking payment?" ask showed (null: not asking); the bill whose hold
   *  was let go for want of an answer ("Payment let go · nothing was charged here", until a method is picked again) */
  const [stillAsk, setStillAsk] = useState<number | null>(null);
  const [letGo, setLetGo] = useState<string | null>(null);
  const draftBusy = useRef(false);
  const [draftLost, setDraftLost] = useState<string | null>(null);
  useEffect(() => {
    if (draftRef.current !== null && draftRef.current.key !== selKey) draftRef.current = null;
    if (draftLost !== null && draftLost !== selKey) setDraftLost(null);
    if (letGo !== null && letGo !== selKey) setLetGo(null);
  }, [selKey]);
  useEffect(() => {
    if (!holdingNow) setStillAsk(null);
  }, [holdingNow]);
  // S2 (4): this counter's hold moved to another counter (BillTakenOver, read live) — frozen at once: the pay panel,
  // its keypad and Paid go, and so does what the customer display shows (it follows the holder, S2 (7))
  useEffect(() => {
    if (bill === null) return;
    const h = bill.hold ?? null;
    if (holdingRef.current !== null && holdingRef.current === bill.bill_id && h !== null && !isMine(h)) {
      holdingRef.current = null;
      setTakenOver({ key: selKey ?? '', by: h.staff_name, at: h.since });
      resetPay();
      setFlow((f) => (f?.kind === 'split' ? null : f));
    } else if (takenOver !== null && takenOver.key === selKey && h !== null && isMine(h)) setTakenOver(null);
    // ⚠️ 05 v1.0.55 QA5-5 (R5-5; replaces QA4-1's "stays frozen until its cashier leaves"): the losing counter is frozen
    // while the taker's hold lives; when it ends it is back on the bill's normal view (no method picked — never a
    // ready-to-pay screen it had before)
  }, [bill]);
  useEffect(() => {
    if (holdOther === null && takenOver !== null) setTakenOver(null);
  }, [holdOther === null]);
  // ⚠️ 05 v1.0.52 QA4-1 (R4-1): a bill that freezes here drops whatever pay screen it had (never left ready-to-pay)
  useEffect(() => {
    if (!frozen) return;
    resetPay();
    setFlow((f) => (f?.kind === 'split' ? null : f));
  }, [frozen]);
  // ⚠️ 05 v1.0.52 QA4-1 (R4-1, S2 (2)): 60 s with no key or tap on this desk while it holds a bill ends the hold here —
  // the pay screen closes (StopPaying by the leave effect below), so no counter is left ready to take money
  // (counted in the desk's own 1 s ticks: idle is this device's, never the hub clock's)
  // ⚠️ 05 v1.0.58 QA6-22 (R6-22): idle is counted on the page clock (`now`), never in 1 s ticks — a background tab's
  // timers are slowed (or frozen) by the browser, so a tick count said "busy" while the hub had long dropped the hold
  const lastActRef = useRef(p.now());
  useEffect(() => {
    const touch = () => void (lastActRef.current = p.now());
    window.addEventListener('keydown', touch, true);
    window.addEventListener('pointerdown', touch, true);
    return () => {
      window.removeEventListener('keydown', touch, true);
      window.removeEventListener('pointerdown', touch, true);
    };
  }, []);
  // S2 (2): leaving the pay panel (cancel, another bill, Paid) ends this counter's hold — StopPaying (a no-op on the hub
  // once the bill closed); a projected bill's StartPaying opened it (its id arrives with the re-read)
  const billId = bill?.bill_id ?? null;
  useEffect(() => {
    const held = holdingRef.current;
    if (held === null || (holdingNow && (billId === held || billId === null))) return;
    holdingRef.current = null;
    setSplitHold(null);
    void data.stopPaying({ bill_id: held });
  }, [holdingNow, billId]);
  // ⚠️ 05 v1.0.52 QA4-1 (R4-1): only leaving the desk (unmount) ends the hold here — a new `data` object (the route
  // rebuilds it when the shell's session / config refresh) is the same desk; releasing on it dropped the hold every few
  // seconds while this counter stayed on its cash screen, so the other counter saw the bill un-held
  const dataRef = useRef(data);
  dataRef.current = data;
  useEffect(
    () => () => {
      const held = holdingRef.current;
      holdingRef.current = null;
      if (held !== null) void dataRef.current.stopPaying({ bill_id: held });
    },
    [],
  );

  /** ⚠️ 05 v1.0.76 QA17-1: "Let go" (or no answer to "Still taking payment?" in 30 s) — the pay panel closes, so the
   *  leave effect sends StopPaying; with no answer the desk says so ("Payment let go · nothing was charged here") */
  const letGoNow = (unanswered: boolean) => {
    setStillAsk(null);
    resetPay();
    setSplitHold(null);
    setFlow((f) => (f?.kind === 'split' ? null : f));
    if (unanswered) setLetGo(selKey);
  };
  /** ⚠️ 05 v1.0.79 QA18-2 / QA18-3 (lead rulings): this counter's hold, read by wall clock (the page clock), never by
   *  counting ticks — a hidden tab's timers are throttled. In this order: the "Still taking payment?" ask unanswered for
   *  30 s → let go; the last heartbeat the hub took 10 s old or more (an outage) → the panel closes and keeps its draft,
   *  which takes the hold again before Paid is possible (the bill still free → back with "check it"; else "<name> is
   *  paying this · if you charged a card, cancel that charge"); 3 min with no input → ask. True when the panel closed. */
  const holdCheck = useRef<() => boolean>(() => false);
  holdCheck.current = () => {
    if (!holdingNowRef.current || holdingRef.current === null) return false;
    const at = p.now();
    const asking = stillAsk !== null && lastActRef.current <= stillAsk ? stillAsk : null;
    if (stillAsk !== null && asking === null) setStillAsk(null);
    if (asking !== null && at - asking >= ASK_ANSWER_MS) {
      letGoNow(true);
      return true;
    }
    if (!sending && at - lastBeatRef.current >= OUTAGE_CLOSE_MS) {
      // ⚠️ 05 v1.0.74 QA6-33: the hold lapsed — the panel closes, its draft stays on this device
      if (selKey !== null && method !== null && mixed === null) draftRef.current = { key: selKey, method, cardSel, code, wallet, reference };
      holdingNowRef.current = false;
      resetPay();
      setSplitHold(null);
      setFlow((f) => (f?.kind === 'split' ? null : f));
      return true;
    }
    if (asking === null && at - lastActRef.current >= IDLE_ASK_MS) setStillAsk(at);
    return false;
  };
  // ⚠️ 05 v1.0.79 QA18-2 / QA18-3: read at once when the page is shown again and when the hub is back
  useEffect(() => {
    const look = () => void (document.visibilityState === 'visible' && holdCheck.current());
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  useEffect(() => {
    if (!offline) holdCheck.current();
  }, [offline]);

  // ⚠️ 05 v1.0.50 S2 (1): this counter starts paying — StartPaying (the hub's hold; a projected bill opens); another
  // counter's live hold → the bill freezes here (re-read: the hub's `hold`)
  const startPay = (b: DeskBill) => {
    if (b.bill_id !== null && holdingRef.current === b.bill_id) return;
    void data.startPaying({ bill_ref: refNow(b) }).then((r) => {
      if (r.ok) {
        // ⚠️ 05 v1.0.58 QA6-21 (R6-21): Esc (or another bill) came before the hub's answer — the hold this answer gives
        // is released at once; never a hold left on a counter that shows no pay screen (Counter 2 "is taking payment")
        if (!holdingNowRef.current) {
          void data.stopPaying({ bill_id: r.data.bill_id });
          return;
        }
        holdingRef.current = r.data.bill_id;
        lastBeatRef.current = p.now();
        if (b.bill_id === null) void reread();
        return;
      }
      if (r.error.kind === 'api' && r.error.code === 'BILL_HELD_ELSEWHERE') {
        resetPay();
        setFlow((f) => (f?.kind === 'split' || f?.kind === 'buyer' ? null : f));
        void reread();
        void loadRows();
      }
    });
  };

  const pickMethod = (m: DeskMethod) => {
    if (bill === null || offline || p.dayOpen === false) return;
    if (paidRow !== null && bill.state === 'closed') return;
    // ⚠️ 05 v1.0.50 S2: a frozen bill takes no payment here; a paid bill never shows a pay panel
    if (frozenRef.current || bill.state === 'closed') return;
    if (m === 'cash' && drawerOther !== null) return;
    if (reqBlockRef.current) return; // QA5-8
    if (askHeldRef.current()) return; // ⚠️ 05 v1.0.72 QA14-12
    startPay(bill);
    // ⚠️ 05 v1.0.61 QA8-7 (R8-18): a method switch empties the cash box and its note pick (never Rs 700,070)
    if (m !== method) {
      setGave(null);
      setNoteSel(null);
    }
    setMethod(m);
    setErr(null);
    setBlockPaid(false);
    setLetGo(null);
    // ⚠️ 05 v1.0.58 QA6-33 (R6-33): the code typed on this bill before the desk was mounted again comes back, and says so
    if (m === 'card' && selKey !== null && code === '' && TYPED_CODES.has(selKey)) {
      setCode(TYPED_CODES.get(selKey)!);
      setCodeBack(true);
    }
    if (m === 'qr') setWallet(wallet ?? wallets[0]?.mode_id ?? null);
  };

  /** ⚠️ 05 v1.0.50 S1: another card method ("Card · Meezan"): its own pattern and rate; the code typed is checked again */
  const pickCard = (mode_id: string) => {
    setCardSel(mode_id);
    setErr(null);
    setBlockPaid(false);
  };

  useEffect(() => {
    if (selKey === null || method !== 'card') return;
    if (code === '') TYPED_CODES.delete(selKey);
    else TYPED_CODES.set(selKey, code);
  }, [code, method, selKey]);
  useEffect(() => {
    if (done !== null && selKey !== null) TYPED_CODES.delete(selKey);
  }, [done]);
  // ⚠️ 05 v1.0.110 PC-10: a slip's code belongs to the amount it was typed for. That amount due changed (a void, a
  // discount, an item) → the code goes, and the panel says from what to what, so the cashier compares the slip. Not while
  // this desk's own pay is on its way; another card or wallet has its own amount
  const typedRef = method === 'card' ? code : method === 'qr' ? reference : '';
  const typedKey = method === null || methodMode === null || payingSplit === null || done !== null ? null : `${selKey}|${method}|${payingSplit.split_no}|${methodMode.mode_id}|${part?.amount ?? ''}`;
  useEffect(() => {
    if (typedKey === null || sending || unsent.current !== null) return;
    const was = TYPED_DUE.get(typedKey);
    if (typedRef !== '' && (was === undefined || was === due)) return void TYPED_DUE.set(typedKey, due);
    for (const k of [...TYPED_DUE.keys()]) if (k.startsWith(`${selKey}|${method}|`)) TYPED_DUE.delete(k);
    if (typedRef === '') return;
    setCode('');
    setReference('');
    setJunk(false);
    setCodeBack(false);
    setBlockPaid(false);
    const said = fill(t('billing.desk.bill_changed'), { from: money(was!), to: money(due) });
    setErr((e) => (typeof e === 'string' && e.includes(money(due)) ? e : said)); // said once
  }, [typedKey, typedRef, due, sending]);
  const pickMethodRef = useRef(pickMethod);
  pickMethodRef.current = pickMethod;

  // ---- lane U2: the flows (split, discount, more, …)
  const actOn = (a: 'split' | 'discount' | 'more') => {
    if (bill === null || offline) return;
    if (p.flows === undefined) return p.onAct?.(a, bill);
    setFlowErr(null);
    // ⚠️ 05 v1.0.50 S2 (1): opening split pay starts paying too
    if (a === 'split' && frozenRef.current) return;
    // ⚠️ 05 v1.0.58 QA6-7 (R6-7): Split is a payment start like a method — a bill with a discount or a void waiting for
    // a manager takes no hold and opens no split sheet (the other counter stays free); the reason is already on the bill
    if (a === 'split' && reqWaitRef.current) return;
    if (a === 'split' && askHeldRef.current()) return; // ⚠️ 05 v1.0.72 QA14-12
    if (a === 'split') startPay(bill);
    if (a === 'split') setFlow({ kind: 'split' });
    if (a === 'discount') setFlow({ kind: 'discount' });
    if (a === 'more') setFlow({ kind: 'more' });
  };
  const showToast = (t: FlowToast, ms = 6000) => {
    setFlowToast(t);
    setTimeout(() => setFlowToast((x) => (x === t ? null : x)), ms);
  };
  // D-2: the bill shows "Waiting for a manager" (the row too). ⚠️ 05 v1.0.73 QA15-6 (MAJOR, lead; QA14-2 "the desk never
  // changes the open bill by itself"): asking KEEPS this bill open — nothing else opens (was: the next bill opened)
  const doDiscount = async (a: DiscountAsk) => {
    if (p.flows === undefined || bill === null) return;
    const ref = refNow(bill);
    setFlowBusy(true);
    ownChangeAt.current = p.now();
    const r = await data.applyDiscount({ bill_ref: ref, ...a });
    setFlowBusy(false);
    if (!r.ok) return setFlowErr(discErrText(r.error)); // ⚠️ 05 v1.0.59 QA7-17 (R7-17): discount wording
    setFlow(null);
    if (!('pending' in r.data)) return void reread();
    const key = selKey ?? '';
    discWait.current.set(key, { alert_id: r.data.pending.alert_id, ref, identifier: bill.identifier });
    reqBill.current.set(r.data.pending.alert_id, idName(bill.identifier)); // ⚠️ 05 v1.0.74 QA16-12: the request names its bill
    void loadMine();
    setAskedAt((x) => ({ ...x, [key]: p.now() }));
    void reread();
    void loadRows();
  };
  const doSplit = async (payload: Parameters<FlowsData['setSplits']>[0]) => {
    if (p.flows === undefined) return;
    setFlowBusy(true);
    ownChangeAt.current = p.now();
    setFlowErr(null);
    const r = await p.flows.setSplits(payload);
    setFlowBusy(false);
    if (!r.ok) {
      // ⚠️ 05 v1.0.91 QA26-1: every refused split says the hub's reason IN the open sheet (was: the pay column's line,
      // under the sheet — a silent no-op on the counter); a reason naming a line names it ("… Reshmi Kabab is not")
      setFlowErr(splitErrText(r.error, bill));
      return;
    }
    setFlow(null);
    resetPay();
    // ⚠️ 05 v1.0.55 QA5-6 (R5-6): the split keeps this counter's hold for its people (one hold for the whole bill)
    if (holdingRef.current !== null) setSplitHold(holdingRef.current);
    await reread();
  };
  const split = bill !== null && isSplit(bill);
  // ⚠️ 05 v1.0.73 QA15-13: the last split person's cash change, shown above the people until the next payment / bill
  const partChangeNow = partChange !== null && bill !== null && partChange.bill === bill.bill_id && done === null ? partChange : null;
  const takenNow = moneyIn !== null && moneyIn.key === selKey && done === null ? moneyIn : null;
  // ⚠️ QA P9-56 (money out of the drawer): a payment taken off the bill takes its "Rs 2,100 taken" and its "Give change"
  // with it, wherever it was removed from; what stays belongs to a payment still on the bill
  const inKey = payingSplit === null ? null : inIds(payingSplit).join(' ');
  useEffect(() => {
    if (inKey === null) return;
    const on = inKey.split(' ');
    setMoneyIn((x) => {
      if (x === null || x.key !== selKey || x.ids.every((id) => on.includes(id))) return x;
      const change = x.cash_id !== null && on.includes(x.cash_id) ? x.change : 0;
      return change === 0 ? null : { ...x, text: null, change, ids: x.ids.filter((id) => on.includes(id)) };
    });
  }, [inKey, selKey, moneyIn]);
  const takenNote = takenNow === null ? null : <TakenNote text={takenNow.text} change={takenNow.change} />;
  // PC-2 / PC-3: the block went → its sentence goes too (the change stays until the bill closes)
  const hadBlock = useRef(false);
  useEffect(() => {
    if (hadBlock.current && moneyBlock === null) setMoneyIn((x) => (x === null ? x : { ...x, text: null }));
    hadBlock.current = moneyBlock !== null;
  }, [moneyBlock === null]);
  const personNo = bill === null ? null : (openSplit(bill)?.split_no ?? null);
  const givenBack = bill !== null && moneyGivenBack(openSplit(bill), bill.reopen_count);
  const paidIn = bill === null || split ? [] : paymentsOf(bill).filter((x) => (x.direction === 'in' || givenBack) && (openSplit(bill)?.payments as FlowPayment[] | undefined)?.includes(x));
  const payList =
    p.flows !== undefined && paidIn.length > 0 ? (
      <PaymentsList
        payments={paidIn}
        locked={givenBack}
        kinds={kinds}
        meId={p.flows.me()?.staff_id ?? null}
        // ⚠️ 05 v1.0.50 S3: the holder's own part payment on an open bill (never closed) goes with one tap
        ownRemovable={bill !== null && bill.state !== 'closed' && bill.reopen_count === 0 && !frozen}
        clock={clock}
        // ⚠️ 05 v1.0.56 L4 (S3 restored; supersedes QA5-26 for one's own): one's OWN part payment goes with ONE tap and
        // no reason asked (the trail: "Removed by <name> (own payment)"); someone else's asks why, then a manager (QA5-7)
        onUndo={(x) => void undoPayment(x)}
        onAsk={(x) => setRmAsk({ payment: x, own: false })}
        onFix={(x) => (setFlowWait(null), setFlowErr(null), setFlow({ kind: 'fixcode', payment: x }))}
      />
    ) : undefined;
  const splitTop =
    split && bill !== null ? (
      // ⚠️ 05 v1.0.91 QA26-4: person 1's "Give change" lies OVER the people list (`.dk-splittop`, its place kept) — never
      // above it: it pushed person 2's methods, notes and Exact down 115 px under the cashier's next tap
      <div className="dk-splittop" data-split-top="">
        {partChangeNow !== null && (
          <div className="dk-done__change" data-part-change="">
            <span>
              <DtText k="split.person" v={{ n: <Num>{partChangeNow.person}</Num> }} /> · {dt('pay.change')}
            </span>
            <Money m={partChangeNow.change} />
          </div>
        )}
        <SplitPeople bill={bill} method={method} dueNow={method === null ? null : due} modeId={methodMode?.mode_id ?? null} />
      </div>
    ) : paidRow === null ? (
      payList
    ) : undefined;
  // ⚠️ 05 v1.0.57 P3 (R6-26): "n people left" at the same method as the footer's Left (the summary's)
  const splitFoot = split && bill !== null ? <SplitLeft bill={bill} dueNow={method === null ? null : due} method={method} leftMinor={summaryOf(bill, modes, methodMode?.mode_id ?? null).left_minor} onChange={() => (setFlowErr(null), setFlow({ kind: 'split' }))} /> : undefined;
  // QA-26: the first part of a mixed payment says what comes next
  const partPaid =
    part !== null && due < fullDue ? <TText k="billing.desk.mixed_part_paid" v={{ amount: <Rs m={due} />, method: dt(part.then === 'cash' ? 'pay.cash' : part.then === 'card' ? 'pay.card' : 'pay.qr').toLowerCase() }} /> : undefined;
  const splitPaid =
    partPaid ??
    (split && personNo !== null ? (
      plain ? (
        <FinalBillLabel
          main={
            <>
              {t('billing.final.bill')} · <DtText k="split.person" v={{ n: <Num>{personNo}</Num> }} />
            </>
          }
          sub={t('p.done_sub')}
        />
      ) : (
        <>
          {dt('pay.paid')} · <DtText k="split.person" v={{ n: <Num>{personNo}</Num> }} />
        </>
      )
    ) : plainPaid);

  // ---- lane U2: Paid today (DB-11), reopen, return (DB-12)
  const refreshPaid = useCallback(async () => {
    if (p.flows === undefined) return;
    // ⚠️ 05 v1.0.48 QB-11 (R2-19): "Paid · my shift" — only this shift's bills
    const r = await data.billsToday({ state: 'paid', shift: 'mine', ...(q !== '' ? { q: hubSearchQ(q) } : {}) });
    if (!r.ok) return;
    setPaidRows(r.data.data);
    setPaidRow((x) => (x === null ? null : (r.data.data.find((y) => y.bill_id === x.bill_id) ?? x)));
  }, [data, q, p.flows]);
  useEffect(() => {
    if (seg === 'paid') void refreshPaid();
  }, [seg, q, refreshPaid]);
  // ⚠️ 05 v1.0.81 QA21-5: while a Paid row says Not printed the list is read again (DOC_CHECK_MS), so a late print clears it
  const paidUnprinted = seg === 'paid' && (paidRows ?? []).some((r) => r.invoices.some((iv) => iv.receipt_not_printed === true));
  const refreshPaidRef = useRef(refreshPaid);
  refreshPaidRef.current = refreshPaid;
  useEffect(() => {
    if (!paidUnprinted) return;
    const id = setInterval(() => void refreshPaidRef.current(), DOC_CHECK_MS);
    return () => clearInterval(id);
  }, [paidUnprinted]);
  // ⚠️ 05 v1.0.50 QD-13 (R3-19): a paid bill's wallet payments — their reference and to-verify state (one read)
  const [paidVerify, setPaidVerify] = useState<Record<string, { reference: string | null; state: VerifyState }>>({});
  const openPaid = async (r: DeskTodayRow, invoice_id?: string): Promise<boolean> => {
    const ticket = opening.current.next(); // CR-5
    selGen.current += 1;
    const b = await data.bill({ bill_id: r.bill_id }, { signal: ticket.signal });
    if (!ticket.current()) return true; // another bill was opened meanwhile: nothing to say
    if (!b.ok) return false; // ⚠️ 05 v1.0.71 QA13-10: the caller says why
    setPaidVerify({});
    const wallet = b.data.splits.some((s) => s.payments.some((x) => x.direction === 'in' && modes.find((m) => m.mode_id === x.mode_id)?.kind === 'static_qr'));
    if (wallet)
      void data.toVerify({ state: 'all' }).then((v) => {
        if (v.ok) setPaidVerify(Object.fromEntries(v.data.data.filter((x) => x.bill_id === r.bill_id).map((x) => [x.payment_id, { reference: x.reference, state: x.state }])));
      });
    setBill(b.data);
    setSelKey(`paid:${r.bill_id}`);
    setPaidRow(r);
    setPaidInv(invoice_id ?? null); // ⚠️ 05 v1.0.81 QA21-1
    setOpenedAt(p.now());
    setDone(null);
    resetPay();
    setQ('');
    return true;
  };
  // ⚠️ 05 v1.0.71 QA13-12 (MAJOR): the desk's "Check bill" always prints or says why not — "Check bill sent to <printer>"
  // (its line then follows the printer: Not printed · <printer> → Printed / Old amount), "No bill printer…", or the
  // hub's refusal; never nothing
  const printCheck = async () => {
    if (bill === null) return;
    const r = await data.printCheckBill({ bill_ref: refNow(bill) });
    const say = (text: string) => {
      setToast(text);
      setTimeout(() => setToast((x) => (x === text ? null : x)), 5000);
    };
    if (!r.ok) {
      const key = r.error.kind === 'api' ? billingErrorKey(r.error.code, r.error.details, {}) : 'errors.UNKNOWN';
      say(key === 'errors.UNKNOWN' ? t('tables.toast.needs_hub') : fill(t(key), { name: refusalName(r.error.kind === 'api' ? r.error.details : {}) }));
      return;
    }
    say(r.data.printed ? fill(t('billing.check_sent'), { printer: r.data.printer_name ?? '' }) : t('billing.no_printer'));
    void reread();
  };
  // ⚠️ 05 v1.0.71 QA13-7 / QA13-12: the open bill's check bill line follows the printer, whichever device printed it —
  // while its newest check job is queued or Not printed the bill is read again (DOC_CHECK_MS), so a late print moves it
  // to "Printed" (or "Old amount — print again" when the bill changed after that print) without a frame or a reload
  const checkFollow = bill !== null && paidRow === null && ['printing', 'failed'].includes(checkPrintState(bill)?.state ?? 'none');
  const rereadRef = useRef(reread);
  rereadRef.current = reread;
  useEffect(() => {
    if (!checkFollow) return;
    const id = setInterval(() => void rereadRef.current(), DOC_CHECK_MS);
    return () => clearInterval(id);
  }, [checkFollow]);
  // ⚠️ 05 v1.0.70 QA12-2 (R11-2): a picked paid bill's receipt line follows the printer too (THE receipt follow): a
  // receipt still printing or not printed is read again until it is Printed — never a "Receipt printing" left standing
  const paidBillId = paidRow?.bill_id ?? null;
  const paidReceiptOpen = paidBillId !== null && bill !== null && bill.bill_id === paidBillId && ['ok', 'failed'].includes(receiptStateOf(bill.prints)?.state ?? 'printed');
  useEffect(() => {
    if (!paidReceiptOpen || paidBillId === null) return;
    return followReceipt(
      null,
      null,
      async () => {
        const b = await data.bill({ bill_id: paidBillId });
        if (!b.ok) return null;
        setBill((x) => (x !== null && x.bill_id === paidBillId ? b.data : x));
        return receiptStateOf(b.data.prints);
      },
      () => undefined,
    );
  }, [paidReceiptOpen, paidBillId, data]);
  /** ⚠️ 05 v1.0.70 QA12-3: a To pay "Give back" row opens its paid bill on the give-back panel (the Paid list's
   *  path): today's paid row when the hub lists it (any shift), else the row built from the give-back itself */
  const openGiveBack = async (g: GiveBackView) => {
    const r = await data.billsToday({ state: 'paid', q: g.invoice_ref });
    const found = r.ok ? r.data.data.find((x) => x.bill_id === g.bill_id) : undefined;
    await openPaid(found ?? giveBackRow(g));
  };
  const rereadPaid = async () => {
    if (paidRow === null) return;
    const gen = selGen.current;
    const b = await data.bill({ bill_id: paidRow.bill_id });
    if (b.ok && gen === selGen.current) setBill(b.data); // CR-5
    await refreshPaid();
  };
  // ⚠️ 05 v1.0.81 QA21-1: Print again prints THE RECEIPT TAPPED (QAS000019's row prints QAS000019, never QAS000018)
  const paidInvoice = paidRow === null ? undefined : (paidRow.invoices.find((x) => x.invoice_id === paidInv) ?? paidRow.invoices[0]);
  const reprint = async () => {
    const inv = paidInvoice;
    if (inv === undefined) return;
    await data.printBillDocument({ doc: 'receipt', ref_id: inv.invoice_id });
    await refreshPaid();
  };
  // ⚠️ 05 v1.0.103 FB-13c (FB-10, FB-13 (2)): "Send to {AUTHORITY}" on a paid Final bill — sent at once, or a manager
  // asked (the screen waits on my request; the approve sends it itself, so nothing is re-sent here)
  const [sendBusy, setSendBusy] = useState(false);
  const sendAuthority = fiscal?.final_choice?.available === true ? (fiscal.final_choice.authority ?? null) : null;
  const sendLater = async (invoice_id: string) => {
    if (sendAuthority === null || data.fiscalizeLater === undefined) return;
    const authority = sendAuthority;
    setSendBusy(true);
    setErr(null);
    const r = await data.fiscalizeLater(invoice_id);
    if (!r.ok) {
      setSendBusy(false);
      setErr(r.error.kind === 'network' ? fill(t('billing.final.send_failed'), { authority }) : errText(r.error));
      return;
    }
    const asked = pendingOf(r.data);
    if (asked !== null) {
      showToast({ node: fill(t('billing.final.send_asked'), { authority }), tone: 'dark' }, 60_000);
      const flows = p.flows;
      const outcome = await waitFinalPermit({
        alert_id: asked,
        readState: async (id) => {
          if (flows === undefined) return 'gone';
          const q = await flows.request(id);
          if (!q.ok) return 'pending';
          return q.data.state === 'pending' ? 'pending' : q.data.state === 'approved' ? 'approved' : q.data.state === 'closed' ? 'gone' : 'rejected';
        },
        alive: () => aliveRef.current,
      });
      setFlowToast(null);
      if (outcome === 'stopped') return;
      setSendBusy(false);
      if (outcome === 'refused') setErr(t('billing.final.send_refused'));
      else showToast({ node: (<><Ico n="check" /> {fill(t('billing.final.sent_to'), { authority })}</>), tone: 'ok' });
      await refreshPaid();
      return;
    }
    setSendBusy(false);
    showToast({ node: (<><Ico n="check" /> {fill(t('billing.final.sent_to'), { authority })}</>), tone: 'ok' });
    await refreshPaid();
  };
  // ⚠️ 05 v1.0.74 QA16-27: a credit note printed again — the hub's reprint, marked DUPLICATE #n
  const reprintCredit = async (credit_invoice_id: string) => {
    const r = await data.printBillDocument({ doc: 'credit_note', ref_id: credit_invoice_id });
    if (!r.ok) return setErr(errText(r.error));
    // ⚠️ 05 v1.0.76 QA17 NIT 33: the reprint says so (it printed with no word on the screen)
    const ref = bill?.returns?.find((x) => x.credit_invoice_id === credit_invoice_id)?.credit_invoice_ref ?? '';
    showToast({ node: (<><Ico n="print" /> {fill(t('billing.desk.credit_reprinted'), { ref })}</>), tone: 'ok' });
    await refreshPaid();
  };
  const raised =(kind: 'reopen' | 'return' | 'petty' | 'settle' | 'drop', alert_id: string, sent_to?: string[], more?: string[]) => {
    // ⚠️ 05 v1.0.61 QA8-5 (R8-5): a bill request (reopen, return) keeps its bill — the wait shows on that bill only, and
    // the waiting list names it ("Token 7 · Reopen bill · Ali")
    const onBill = (kind === 'reopen' || kind === 'return') && paidRow !== null ? paidRow.bill_id : undefined;
    if (onBill !== undefined && bill !== null) reqBill.current.set(alert_id, idName(bill.identifier));
    if (onBill !== undefined && bill !== null) for (const m of more ?? []) reqBill.current.set(m, idName(bill.identifier));
    setFlowWait({ kind, alert_id, at: p.now(), ...(sent_to !== undefined ? { sent_to } : {}), ...(onBill !== undefined ? { bill_id: onBill } : {}), ...(more !== undefined && more.length > 0 ? { more } : {}) });
    void loadMine();
  };
  // DU-19: the dock's Petty cash / Open drawer, the drop banner
  const tool = (t: 'drawer' | 'petty' | 'drop' | 'shift') => {
    if (p.flows === undefined || t === 'shift') return p.onTool?.(t === 'drop' ? 'drawer' : t);
    if (offline) return; // DU-27: money actions off, nothing queued
    setFlowErr(null);
    setFlowWait(null);
    if (t === 'drawer') return setFlow({ kind: 'drawer' });
    // ⚠️ 05 v1.0.50 R3-Q4: the dock's Cash to safe — the drop sheet; the manager confirm stays (R7 / DG rows)
    if (t === 'drop') return setFlow({ kind: 'drop' });
    setFlow({ kind: 'petty' });
    if (people === null) void p.flows.people().then((r) => r.ok && setPeople(r.data));
  };
  const doPetty = async (x: PettyPayload) => {
    if (p.flows === undefined) return;
    setFlowBusy(true);
    setFlowErr(null);
    const r = await p.flows.recordPettyCash(x);
    setFlowBusy(false);
    // ⚠️ 05 v1.0.52 QA4-2 (R4-2): a drop above the drawer says what the drawer should hold (never "Not paid")
    if (!r.ok && r.error.kind === 'api' && r.error.code === 'DROP_OVER_DRAWER')
      // ⚠️ 05 v1.0.57 P10 (R6-13, lead ruling): why, with no figure — the cashier never sees the drawer (blind count)
      return setFlowErr(t('errors.DROP_OVER_DRAWER'));
    if (!r.ok) return setFlowErr(errText(r.error));
    // ⚠️ 05 v1.0.55 QA5-35 (R5-35): this desk's drop request is "Cash to safe · Rs 16,791" in its rail, never "Petty cash"
    if (r.data.pending !== undefined && x.kind === 'drop') reqLabel.current.set(r.data.pending.alert_id, `${t('alert.petty_cash.reason.drop')} · ${money(x.amount_minor)}`);
    if (r.data.pending !== undefined) return raised(x.kind === 'drop' ? 'drop' : 'petty', r.data.pending.alert_id, r.data.pending.sent_to);
    // ⚠️ 05 v1.0.76 QA17 NIT 34: petty cash out / in say they were written
    if (x.kind === 'out' || x.kind === 'in') showToast({ node: (<><Ico n="check" /> {fill(t(x.kind === 'out' ? 'billing.desk.petty_done_out' : 'billing.desk.petty_done_in'), { amount: money(x.amount_minor) })}</>), tone: 'ok' });
    setFlow(null);
    void loadShift();
  };
  const doSettle = async (x: { entry_id: string; returned_minor: number; spent_minor: number; note?: string }) => {
    if (p.flows === undefined) return;
    setFlowBusy(true);
    setFlowErr(null);
    const r = await p.flows.settlePettyAdvance(x);
    setFlowBusy(false);
    if (!r.ok) return setFlowErr(errText(r.error));
    raised('settle', r.data.pending.alert_id);
  };
  const doDrawer = async (reason_code: DrawerReason, note: string | null) => {
    if (p.flows === undefined) return;
    setFlowBusy(true);
    const r = await p.flows.openCashDrawer({ reason_code, ...(note === null ? {} : { note }) });
    setFlowBusy(false);
    if (!r.ok) return setFlowErr(errText(r.error));
    setFlow(null);
  };
  // DU-18: payments on a part-paid bill — Undo (own cash < 2 min), otherwise a manager (DG-5)
  const curRef = (): BillRef | null => (bill === null ? null : refNow(bill));
  // ⚠️ 05 v1.0.52 QA4-3 (R4-3, S3): the one tap sends a reason the hub takes without a note ("other" needs one — the
  // 400 QA saw as "Not paid — nothing was taken · Check the fields"); a refusal reads "Payment not removed · …"
  const [rmAsk, setRmAsk] = useState<{ payment: FlowPayment; own: boolean } | null>(null);
  const undoPayment = async (x: FlowPayment, reason?: RmReason, note?: string) => {
    ownChangeAt.current = p.now();
    setRmAsk(null);
    // ⚠️ 05 v1.0.56 L4: no reason on one's own one-tap removal (the hub records `own_payment`)
    const r = await data.removePayment({ payment_id: x.payment_id, ...(reason === undefined ? {} : { reason_code: reason }), ...(note === undefined ? {} : { note }) });
    if (!r.ok) return setErr(rmErrText(r.error));
    // DG-9: after a removal the amount, cash given and change reset
    setGave(null);
    setNoteSel(null);
    // ⚠️ 05 v1.0.58 QA6-12 (R6-12): a removal asked of a manager is in this desk's waiting list at once, with its bill
    // ("Token 7 · Remove payment · Sana"), like every other request of this desk
    if (r.data.pending !== undefined) {
      if (bill !== null) reqBill.current.set(r.data.pending.alert_id, idName(bill.identifier)); // QA6-12: "Token 7", never "7"
      void loadMine();
    }
    if (r.data.pending !== undefined)
      showToast({
        node: (
          <>
            <Ico n="shield" /> {dt('disc.needs')}
          </>
        ),
        tone: 'dark',
      });
    await reread();
  };
  const doFix = async (x: FlowPayment, code: string) => {
    setFlowBusy(true);
    const r = await data.removePayment({ payment_id: x.payment_id, reason_code: 'other', note: `card code ${x.reference ?? ''} → ${code}` });
    setFlowBusy(false);
    if (!r.ok) return setFlowErr(errText(r.error)); // ⚠️ 05 v1.0.91 QA26-1 (class): in the open dialog, never under it
    if (r.data.pending !== undefined) return setFlowWait({ kind: 'fixcode', alert_id: r.data.pending.alert_id, at: p.now(), fix: { amount: x.amount_minor, code } });
    await refix({ amount: x.amount_minor, code });
  };
  /** the card payment taken again with the right code, once the old one is gone */
  const refix = async (fix: { amount: number; code: string }) => {
    const ref = curRef();
    if (ref === null || cardMode === null) return;
    const b = await data.bill(ref);
    if (!b.ok) return;
    const s = openSplit(b.data);
    const dueCard = dueAt(b.data, cardMode) ?? 0;
    if (s === null) return;
    const add = await data.addPayment({ bill_ref: ref, split_no: s.split_no, mode_id: cardMode.mode_id, direction: 'in', amount_minor: Math.min(fix.amount, dueCard), expected_due_minor: dueCard, reference: fix.code });
    if (!add.ok) setErr(errText(add.error));
    setFlow(null);
    await reread();
  };
  const doReopen = async (reason: string, note: string) => {
    if (p.flows === undefined || paidRow === null) return;
    setFlowBusy(true);
    const r = await p.flows.reopenBill({ bill_id: paidRow.bill_id, reason_code: reason, ...(note ? { note } : {}) });
    setFlowBusy(false);
    if (!r.ok) return setFlowErr(errText(r.error));
    if ('pending' in r.data) return raised('reopen', r.data.pending.alert_id);
    setFlow(null);
    await rereadPaid();
  };
  // ⚠️ 05 v1.0.81 QA21-1 (BLOCKER): the return is asked of THE RECEIPT TAPPED; Whole bill on a split bill asks 'all' of
  // every receipt with something left (one manager answer each; the give-backs follow one by one)
  const doReturn = async (a: ReturnAsk) => {
    if (p.flows === undefined || paidRow === null || bill === null) return;
    const inv = paidInvoice;
    if (inv === undefined) return;
    const { all_receipts, ...ask } = a;
    const ids = all_receipts === true ? [inv.invoice_id, ...receiptsWithLeft(bill).map((x) => x.invoice!.invoice_id).filter((x) => x !== inv.invoice_id)] : [inv.invoice_id];
    setFlowBusy(true);
    const alerts: string[] = [];
    for (const invoice_id of ids) {
      const r = await p.flows.returnFromInvoice({ invoice_id, ...ask });
      if (!r.ok) {
        setFlowBusy(false);
        if (alerts.length > 0) raised('return', alerts[0]!, undefined, alerts.slice(1));
        return setFlowErr(returnErrText(r.error));
      }
      alerts.push(r.data.pending.alert_id);
    }
    setFlowBusy(false);
    raised('return', alerts[0]!, undefined, alerts.slice(1));
  };
  /** ⚠️ 05 v1.0.61 QA8-5 (R8-5): the minutes a sheet's request has waited — only for its own kind, and for a bill
   *  request only on its own bill (another bill's sheet is fresh) */
  const waitMinFor = (kind: NonNullable<FlowWait>['kind'], bill_id?: string) =>
    flowWait !== null && flowWait.kind === kind && (flowWait.bill_id === undefined || flowWait.bill_id === bill_id) ? Math.max(0, Math.floor((now - flowWait.at) / 60_000)) : null;
  const takeBack = async (alert_id: string) => {
    if (p.flows === undefined) return;
    const r = await p.flows.withdrawRequest(alert_id);
    if (!r.ok) return setErr(errText(r.error));
    if (flowWait?.alert_id === alert_id) setFlowWait(null);
    discWait.current.forEach((w, k) => w.alert_id === alert_id && discWait.current.delete(k));
    await loadMine();
    void loadRows();
  };
  const withdraw = async () => {
    if (p.flows === undefined || flowWait === null) return;
    const r = await p.flows.withdrawRequest(flowWait.alert_id);
    for (const m of flowWait.more ?? []) await p.flows.withdrawRequest(m); // ⚠️ 05 v1.0.81 QA21-1: the whole ask
    if (r.ok) setFlowWait(null);
  };
  // the manager answered on their phone: re-read (a live frame, or every 5 s while a request waits)
  const checkWait = async () => {
    if (p.flows === undefined || flowWait === null || flowWait.end !== undefined) return;
    const r = await p.flows.request(flowWait.alert_id);
    if (!r.ok || r.data.state === 'pending') return;
    const w = flowWait;
    // ⚠️ 05 v1.0.61 QA8-4 (R8-4): a no (or a take back elsewhere) stays on the sheet that asked — "Rejected by Imran" —
    // never a silent reset to the ask; this is the ONE poll every flow sheet's wait uses
    if (r.data.state === 'rejected' || r.data.state === 'withdrawn') {
      setFlowWait({ ...w, end: { state: r.data.state, by: r.data.answerer_name } });
      void loadMine();
      return;
    }
    // ⚠️ 05 v1.0.81 QA21-1: Whole bill on a split bill — the next receipt's request is waited on (the give-back of this
    // one shows now; the next follows when its answer comes)
    setFlowWait(w.more !== undefined && w.more.length > 0 ? { ...w, alert_id: w.more[0]!, more: w.more.slice(1), at: p.now() } : null);
    if (w.kind === 'fixcode' && w.fix) return void refix(w.fix);
    setFlow(null);
    if (w.kind === 'petty' || w.kind === 'settle' || w.kind === 'drop') return void loadShift();
    await rereadPaid();
  };
  /** A-14: the answers to this desk's discount requests — yes marks the row approved (a request no longer listed is
   *  answered: the bill's discount with no discount request open says yes) */
  const checkDiscounts = async () => {
    if (p.flows === undefined || discWait.current.size === 0) return;
    let changed = false;
    for (const [key, w] of [...discWait.current]) {
      const r = await p.flows.request(w.alert_id);
      if (!r.ok || r.data.state === 'pending') continue;
      discWait.current.delete(key);
      let yes = r.data.state === 'approved';
      if (r.data.state === 'closed') {
        const b = await data.bill(w.ref);
        yes = b.ok && b.data.discount !== null && !b.data.open_requests.some((x) => x.kind === 'discount');
      }
      if (yes) approvedKeys.current.add(key);
      // ⚠️ 05 v1.0.73 QA15-14 / QA15-6: a no names its bill on this desk ("Discount rejected · T7 · by Imran"); the open
      // bill stays where it is (read again if it is that bill)
      if (r.data.state === 'rejected') {
        const by = r.data.answerer_name;
        showToast({ node: <TText k={by ? 'billing.desk.disc_rejected_by' : 'billing.desk.disc_rejected'} v={{ id: <Num>{shownId(w.identifier)}</Num>, name: by ?? '' }} />, tone: 'dark' }, 8000);
      }
      if (key === selKeyRef.current) void reread();
      // ⚠️ 05 v1.0.67 SM-6 (system map B5.4): a no clears the row's "waiting" too — every answer re-reads the rows
      changed = true;
    }
    if (changed) await loadRows();
  };
  liveReread.current = () => {
    if (bill !== null && done === null && !sending) void reread({ live: true });
  };
  onLive.current = () => {
    void loadMine();
    void loadFiscal();
    // ⚠️ 05 v1.0.52 QA4-18 (R4-18, F48): the rail's takings follow the hub live — a Not received / Matched on the
    // manager's phone (PaymentVerified) moves "to verify" at once, never only after a reload
    void loadShift();
    // ⚠️ 05 v1.0.47 QA-29 (F22): the open bill is read again — To pay, the tiles and the change follow the hub at once
    // ⚠️ 00 v1.16 CR-3 / CR-8 (lane-05 net-flake): ONE read per burst — a commit's frames come together (a close: three
    // within ~2 ms); the read leaves LIVE_BURST_MS after the first, so it sees them all, and a lost pay is finished
    // with one resent close, never one per frame. The read is of the bill open then (CR-5: never the wrong bill).
    liveBurst.current ??= setTimeout(() => {
      liveBurst.current = null;
      liveReread.current();
    }, LIVE_BURST_MS);
    void checkWait();
    void checkDiscounts();
    if (done !== null && (done.printed.state === 'ok' || done.printed.state === 'failed')) void checkReceipt(done.ref);
    if (seg === 'paid') void refreshPaid();
  };
  useEffect(() => {
    // ⚠️ 05 v1.0.47 QA-29 (F38): the lists also follow the hub every 15 s (a frame lost while the socket was down)
    if (tick > 0 && tick % 15 === 0 && !offline) {
      void loadRows();
      if (seg === 'paid') void refreshPaid();
    }
    // ⚠️ 05 v1.0.55 QA5-37 (R5-37): a waiting request is read every second — the drop dialog closes within 1 s of the
    // manager's yes (it sat on "Waiting for manager" for about 4 s)
    if (flowWait !== null) void checkWait();
    // ⚠️ 05 v1.0.50 S2 (1): the heartbeat while the pay panel is open; a frozen bill is read again (⚠️ 05 v1.0.58 QA6-28:
    // every 3 s / every 2 s, one heartbeat in flight at a time)
    // (an expired or ended hold pushes no frame)
    const held = holdingRef.current;
    const at = p.now();
    // QA6-22: this counter's last heartbeat is older than the hold TTL (the hub has dropped the hold, so another counter
    // may already be paying) — closes the pay panel here; no heartbeat revives a dropped hold.
    // ⚠️ 05 v1.0.76 QA17-1: idle never closes it silently — 3 min with no key or tap asks "Still taking payment?" (the
    // heartbeat goes on); any input answers it; no answer in 30 s lets the hold go, with the notice
    // ⚠️ 05 v1.0.79 QA18-2 / QA18-3: the outage and the 3 min ask are read by wall clock (holdCheck), here and whenever
    // the page is shown again or the hub is back
    if (holdCheck.current()) {
      // the panel closed (outage) or was let go
    } else if (holdingNow && held !== null && at - lastBeatRef.current >= HOLD_BEAT_MS && !beatBusy.current) {
      beatBusy.current = true;
      void data.startPaying({ bill_ref: { bill_id: held } }).then((r) => {
        beatBusy.current = false;
        // ⚠️ 05 v1.0.79 QA18-2: a heartbeat the hub answers only after a 10 s+ outage never makes the old panel live
        // again (QA: the panel "simply became live again") — it closes and the hold is taken again ("check it")
        if (r.ok && !holdCheck.current()) {
          lastBeatRef.current = p.now();
          // ⚠️ 05 v1.0.110 PC-8: a request (a void waiting) sends this desk no frame — the bill is read with each heartbeat
          liveReread.current();
        }
        else if (!r.ok && r.error.kind === 'api' && r.error.code === 'BILL_HELD_ELSEWHERE') void reread({ live: true });
      });
    }
    // ⚠️ 05 v1.0.74 QA6-33: a lapsed hold's draft — StartPaying again each second until the hub answers: taken → the
    // panel comes back as it was (the code with "check it"); refused (another counter holds it, or it is paid) → nothing
    // comes back, and the card warning shows with who has it
    const draft = draftRef.current;
    if (draft !== null && draft.key === selKey && bill !== null && !holdingNow && done === null && !draftBusy.current) {
      draftBusy.current = true;
      void data.startPaying({ bill_ref: refNow(bill) }).then((r) => {
        draftBusy.current = false;
        if (draftRef.current !== draft) {
          if (r.ok) void data.stopPaying({ bill_id: r.data.bill_id }); // the cashier moved on meanwhile
          return;
        }
        if (!r.ok && r.error.kind !== 'api') return; // still no hub: tried again next second
        draftRef.current = null;
        void loadRows();
        if (!r.ok) {
          setDraftLost(draft.key);
          void reread({ live: true });
          return;
        }
        holdingRef.current = r.data.bill_id;
        lastBeatRef.current = p.now();
        lastActRef.current = p.now();
        setMethod(draft.method);
        setCardSel(draft.cardSel);
        setCode(draft.code);
        setWallet(draft.wallet);
        setReference(draft.reference);
        setCodeBack(draft.code !== '' || draft.reference !== '');
      });
    }
    if (frozen && tick > 0 && tick % 2 === 0) void reread(); // QA6-28: the holder's heartbeat, read every 2 s
    if (tick > 0 && tick % 5 === 0) void loadMine();
    if (discWait.current.size > 0 && tick % 5 === 0) void checkDiscounts();
    // ⚠️ 05 v1.0.67 SM-6 (system map B5.4): while the open bill says a discount or void waits for a manager, it is read
    // every 2 s — the manager's no (or yes) on a phone clears "Can't close yet" at once, whoever asked (no frame says so)
    if (reqBlock && bill !== null && done === null && !sending && tick > 0 && tick % 2 === 0) void reread({ live: true });
  }, [tick]);
  // ⚠️ 05 v1.0.103 D-14 (owner D-14, 2026-12-21; was cash only): the difference goes back by the mode the cashier picked
  // — its own refund due (`dues_by_mode`), a card's machine code / a wallet's reference
  const giveBack = async (refund: number, how: { mode_id: string; reference?: string }) => {
    if (bill === null || bill.bill_id === null) return;
    const s = openSplit(bill);
    if (s === null) return;
    if (reopenedOpen && needsBuyer && !buyerIn) return askBuyer(); // BD-1: the close below needs it; no money goes back first
    setFlowBusy(true);
    setFlowErr(null);
    const add = await data.addPayment({ bill_ref: { bill_id: bill.bill_id }, split_no: s.split_no, mode_id: how.mode_id, direction: 'out', amount_minor: refund, expected_due_minor: refund, ...(how.reference === undefined ? {} : { reference: how.reference }) });
    if (!add.ok) {
      setFlowBusy(false);
      return setFlowErr(errText(add.error));
    }
    // §3.5 (7) (02q QA P1-23): a bill never closed before: the difference is back, so nothing is left to pay — read again,
    // it closes by its own button ("Close bill · already paid", with its Final bill choice and its receipt)
    if (!reopenedOpen && add.data.bill_closed !== true) {
      setFlowBusy(false);
      setRefundMode(null);
      setRefundRef('');
      return void (await reread());
    }
    // ⚠️ 05 v1.0.93 D7F-6: the money back closed the bill itself (every order cancelled) — no CloseSplit after it, so
    // never a red "This bill is already closed" over a refund that went through
    if (add.data.bill_closed !== true) {
      const close = await data.closeSplit({ bill_ref: { bill_id: bill.bill_id }, split_no: s.split_no, expected_total_minor: add.data.totals.as_paid.total_minor, ...buyerOf(selKey) });
      dropBuyer();
      if (!close.ok) {
        setFlowBusy(false);
        return setFlowErr(closeErrText(close.error, bill, s, null)); // PC-2: the money back is written
      }
    }
    setFlowBusy(false);
    if (paidRow !== null) return void (await rereadPaid());
    // opened from To pay (A-15): the bill is closed again — it leaves the rail
    setBill(null);
    setSelKey(null);
    resetPay();
    await loadRows();
  };
  // ⚠️ 05 v1.0.50 S8: RecordReturnRefund. ⚠️ 05 v1.0.103 D-10 (owner D-10, 2026-12-21; replaces S8's cash only): by the
  // mode the cashier picked — { return_id, mode_id, reference? } (a card's machine code, a wallet's reference)
  const giveReturn = async (return_id: string, creditId: string | undefined, how: { mode_id: string; reference?: string }) => {
    if (p.flows === undefined || flowBusy) return;
    setFlowBusy(true);
    setFlowErr(null);
    const r = await p.flows.recordReturnRefund({ return_id, ...how });
    setFlowBusy(false);
    if (!r.ok) return setFlowErr(refundErrText(r.error));
    // ⚠️ 05 v1.0.50 QD-7 (R3-7): §6.22 takes the credit's invoice id — the desk sent its ref (AC1-C…) and got 404
    const credit = creditId ?? r.data.credit_invoice_id;
    // ⚠️ 05 v1.0.54 QA5-50 (R5-50): `once` — the hub printed the credit note when it was issued; this prints it only if
    // it never printed, so a give-back is never a "DUPLICATE #1"
    if (credit !== undefined) void data.printBillDocument({ doc: 'credit_note', ref_id: credit, once: true });
    void loadShift();
    await rereadPaid();
  };
  const fBill = bill === null ? null : asFlowBill(bill);
  // ⚠️ 05 v1.0.81 QA21-1: the done screen's receipt — the split whose invoice the pay just issued (by its number)
  const doneInvoice = done === null || bill === null ? null : (bill.splits.find((x) => x.invoice?.invoice_ref === done.invoiceRef)?.invoice ?? null);
  // ⚠️ 05 v1.0.50 S7: removing the service charge from this bill is a manager request like a discount — always asks why
  // (reason + note), before or after the check bill; the cashier never adds it (the branch's setting does)
  const [svcAsk, setSvcAsk] = useState<{ reason: string | null; note: string } | null>(null);
  const svcOff = async (o: { reason_code: string; note?: string }) => {
    if (bill === null) return;
    setSvcAsk(null);
    const r = await data.removeServiceCharge({ bill_ref: refNow(bill), ...o });
    if (!r.ok) return setErr(errText(r.error));
    setToast(null);
    if (r.data.pending !== undefined) {
      reqBill.current.set(r.data.pending.alert_id, idName(bill.identifier)); // QA6-12: "Token 7", never "7"
      void loadMine();
      showToast({
        node: (
          <>
            <Ico n="shield" /> {dt('disc.needs')}
          </>
        ),
        tone: 'dark',
      });
    }
    void reread();
  };
  // ⚠️ 05 v1.0.74 QA16-10 (MAJOR): "Undo a free item" works (§6.14 RemoveComp: done at once with the grant — a manager —,
  // else a manager request); it says exactly why not when it can't (a paid bill, offline, the hub's refusal in words)
  const [compAsk, setCompAsk] = useState<{ line: string | null; reason: string | null; note: string; err: ReactNode } | null>(null);
  const compLines = bill === null ? [] : bill.lines.filter((l) => l.tags.includes('comp'));
  const compWhyNot = bill === null ? null : offline ? t('billing.desk.comp_offline') : done !== null || paidRow !== null || bill.state === 'closed' ? t('billing.desk.comp_paid') : null;
  const compOff = async (o: { order_item_id: string; reason_code: string; note?: string }) => {
    if (bill === null) return;
    const name = compLines.find((l) => l.order_item_id === o.order_item_id)?.name ?? '';
    const r = await data.removeComp(o);
    if (!r.ok) return setCompAsk((x) => (x === null ? x : { ...x, err: errText(r.error) }));
    setCompAsk(null);
    if (r.data.pending !== undefined) {
      reqBill.current.set(r.data.pending.alert_id, idName(bill.identifier));
      void loadMine();
      showToast({ node: (<><Ico n="shield" /> {dt('disc.needs')}</>), tone: 'dark' });
    } else showToast({ node: (<><Ico n="check" /> {fill(t('billing.desk.comp_undone'), { item: name })}</>), tone: 'ok' });
    void reread();
  };
  /** a payment mode's name ("Card", "Easypaisa") from the modes the desk read */
  const modeName = (mode_id: string) => {
    const m = modes.find((x) => x.mode_id === mode_id);
    return m === undefined ? mode_id : methodName(m); // ⚠️ 05 v1.0.52 QA4-6: "Card · HBL", never just "Card"
  };
  /** ⚠️ 05 v1.0.50 S7: More → Remove service charge (a manager request): the bill carries one, not yet removed */
  const svcRemovable = bill !== null && bill.state !== 'closed' && !bill.service_charge.removed && bill.service_charge.rate_bp > 0;
  const pendingReturn = fBill?.state === 'closed' ? (fBill.returns.find((x) => !x.refunded) ?? null) : null;
  // ⚠️ 05 v1.0.103 D-10 (2): the give-back's mode — any active mode with a rate, NONE picked until the cashier picks
  const [refundMode, setRefundMode] = useState<string | null>(null);
  const [refundRef, setRefundRef] = useState('');
  const pendingReturnId = pendingReturn?.return_id ?? null;
  // ⚠️ 05 v1.0.103 D-14: the same pick for a reopened bill's give-back — cleared when the bill or the return changes
  const refundFor = `${pendingReturnId ?? ''}|${fBill?.bill_id ?? ''}`;
  useEffect(() => {
    setRefundMode(null);
    setRefundRef('');
  }, [refundFor]);
  const refundModes = modes.filter((m) => m.tax_set);
  const refundPicked = refundModes.find((m) => m.mode_id === refundMode) ?? null;
  const refundHow = (): { mode_id: string; reference?: string } | null => {
    if (refundPicked === null || !refundReady(refundPicked, refundRef)) return null;
    const reference = refundRefBox(refundPicked) === null ? '' : refundRef.trim();
    return { mode_id: refundPicked.mode_id, ...(reference === '' ? {} : { reference }) };
  };
  // DU-17 (build-shots A-15): a reopened bill is open again — from Paid today, or from To pay where the hub lists it
  const reopenedOpen = fBill !== null && fBill.state !== 'closed' && (paidRow !== null || fBill.reopen_count > 0);
  // ⚠️ 05 v1.0.103 D-14 (owner D-14, 2026-12-21; was the split's cash refund due only): each rated mode's refund due —
  // shown while any mode owes one; the amount is the picked mode's (before a pick: the largest). An older hub without
  // `dues_by_mode`: its cash refund due, by cash
  // ⚠️ §3.5 (7), H17-1 (02q QA P1-23): not only a reopened bill — a void approved after the money makes any open bill cost
  // less than what is in; the same panel gives the difference back (never on a bill another counter is taking payment for)
  const refundOpen = reopenedOpen || (fBill !== null && fBill.state !== 'closed' && done === null && !frozen);
  const reopenSplit = refundOpen ? openSplit(fBill!) : null;
  const refundDueOf = (mode_id: string): number => {
    if (reopenSplit === null) return 0;
    const byMode = reopenSplit.dues_by_mode;
    if (byMode === undefined) return mode_id === cashMode?.mode_id ? (reopenSplit.dues?.cash_refund_due_minor ?? 0) : 0;
    return byMode.find((d) => d.mode_id === mode_id)?.refund_due_minor ?? 0;
  };
  const refundDue = refundPicked !== null ? refundDueOf(refundPicked.mode_id) : refundModes.reduce((a, m) => Math.max(a, refundDueOf(m.mode_id)), 0);
  const giveRef = useRef<(() => void) | null>(null);
  giveRef.current =
    flow !== null
      ? null
      : paidRow !== null && pendingReturn !== null
        ? () => {
            // ⚠️ 05 v1.0.103 D-10: nothing goes back until a mode is picked (and its code typed)
            const how = refundHow();
            if (how !== null) void giveReturn(pendingReturn.return_id, pendingReturn.credit_invoice_id, how);
          }
        : refundDue > 0
          ? () => {
              // ⚠️ 05 v1.0.103 D-14: nothing goes back until a mode is picked (and its code typed)
              const how = refundHow();
              if (how !== null && refundDue > 0) void giveBack(refundDue, how);
            }
          : null;
  // ⚠️ 05 v1.0.62 QA9-6 (R9-6): a reopened, unsplit bill whose money already covers it in every method — nothing to pay
  // ⚠️ 05 v1.0.105 PC-3: so is an open bill (or the person paying now) whose own payments cover it: the money was taken and
  // the close refused, here or at another counter — CloseSplit alone, never a second AddPayment
  const covered = payingSplit !== null && payingSplit.balance_minor === 0 && inMinor(payingSplit) > 0;
  const settled = covered ||
    bill !== null && bill.state !== 'closed' && (paidRow !== null || bill.reopen_count > 0) && !isSplit(bill) && totals !== null &&
    totals.cash.due === 0 && totals.card.due === 0 && (totals.qr === null || totals.qr.due === 0);
  const settledRef = useRef(settled);
  settledRef.current = settled;
  const paidMethod = methodOf(bill?.splits.flatMap((x) => x.payments).find((x) => x.direction === 'in')?.mode_id);

  // DU-3 / D-31: a phone search also lists today's paid bills of that phone (DB-11 `q`)
  // ⚠️ 05 v1.0.55 QA5-20 (R5-20): any search on To pay also finds the paid bills of the "Paid · my shift" tab and says
  // where they are ("Family 2 · Paid"); a search on the Paid tab lists the open bills it matches under "To pay"
  const phone = search?.phone ?? null;
  const crossQ = p.flows === undefined || q.trim() === '' ? null : (phone ?? hubSearchQ(q.trim()));
  useEffect(() => {
    if (crossQ === null) return setPhonePaid([]);
    let live = true;
    // ⚠️ 05 v1.0.70 QA12-5: today's paid bills, any shift — a paid table is findable by "T1" whoever took it
    void data.billsToday({ q: crossQ, state: 'paid' }).then((r) => live && setPhonePaid(r.ok ? r.data.data : []));
    return () => void (live = false);
  }, [crossQ, phone, data]);
  const searchShown =
    search === null || phonePaid.length === 0
      ? search
      : {
          ...search,
          paidAny: true,
          paidCount: phonePaid.length, // QA6-23: "n found" counts both tabs' results
          paidToday: (
            <>
              <Sec icon="checkc" count={phonePaid.length} tone="ok">
                {dt('desk.paid_today')}
              </Sec>
              {phonePaid.map((r) => (
                <BillRow
                  key={r.bill_id}
                  r={{ bill_id: r.bill_id, seating_id: null, order_id: null, identifier: r.identifier, order_type: r.order_type, state: 'open', total_default_minor: paidBillMinor(r), paid_minor: 0, due_minor: paidBillMinor(r), open_total_minor: paidBillMinor(r), open_paid_minor: 0, check_printed_at: null, opened_at: r.closed_at ?? now, open_minutes: 0, flagged: false, partly_paid: false, has_open_request: false, asked_at: null, block_reasons: [], phone_last4: r.phone_last4, who_name: r.customer_name ?? r.customer_first_name, place_name: null, ready: false, approved: false }}
                  now={now}
                  sel={paidRow?.bill_id === r.bill_id}
                  quiet
                  extras={{
                    closed: true, // ⚠️ 05 v1.0.71 QA13-19a
                    extraChip: (
                      <Chip tone={r.methods[0]?.mode_id === 'cash' ? '' : 'info'} icon={r.methods[0]?.mode_id === 'cash' ? 'cash' : 'card'}>
                        {/* QA5-20: where it is — "Paid" */}
                        {t('q.paid')} ·{' '}
                        {r.methods.length === 0 ? '' : r.methods.map((x) => methodName({ ...x, kind: modes.find((y) => y.mode_id === x.mode_id)?.kind ?? null })).join(' + ')}
                        {paidAtOf(r) !== null && <> · {clock(paidAtOf(r)!).replace(/ [AP]M$/, '')}</>}
                      </Chip>
                    ),
                  }}
                  onPick={() => void openPaid(r)}
                />
              ))}
            </>
          ),
        };

  // ---- pay
  // ⚠️ 05 v1.0.74 QA16-6 (MAJOR, owner clarification): the AUTOMATIC pick ("Next bill" / the jump after a payment) skips
  // a bill another counter is paying right now (its live pay hold): it takes the next free one. A bill opened by hand
  // still opens (the "Sana is paying this" notice); only the pick skips it.
  const heldElsewhere = (h: DeskRow['hold']): boolean => h != null && !isMine(h) && p.now() <= h.last_seen + HOLD_TTL_MS;
  const waitingRows = (): DeskRow[] => toPayRows(groups).filter((r) => rowKey(r) !== selKey);
  const nextRow = (skip: ReadonlySet<string> = new Set()): DeskRow | null => waitingRows().find((r) => !skip.has(rowKey(r)) && !heldElsewhere(r.hold)) ?? null;
  /** every waiting bill is being paid at another counter (nothing free to pick) */
  const allHeldElsewhere = (): boolean => nextRow() === null && waitingRows().some((r) => heldElsewhere(r.hold));
  // ⚠️ 05 v1.0.62 QA9-6 (R9-6): `settled` — a reopened bill whose money already covers it closes with ONE button and
  // no method ("Close bill · already paid"): no method, no code, no "Customer gave"; CloseSplit alone (QA-2's zero path)
  const pay = async (o: { confirmed?: boolean; settled?: boolean } = {}) => {
    if (bill === null || sending) return;
    // CR-3 / CR-8: Try again after no answer — the same commands, whatever the bill read since says
    const left = unsent.current !== null && unsent.current.key === selKey ? unsent.current : null;
    if (left !== null) return sendPay(o, left, bill.splits.find((x) => x.split_no === left.split_no) ?? null);
    if (methodMode === null && o.settled !== true) return;
    // ⚠️ 05 v1.0.79 QA18-2: never on a hold an outage may have lost — the panel closes and the hold is taken again first
    if (holdCheck.current()) return;
    // ⚠️ 05 v1.0.50 S2: never on a bill another counter is taking payment for
    if (frozenRef.current) return;
    if (whyLine !== null) return setErr(whyLine);
    if (cardUnpicked) return setErr(t('billing.desk.pick_card'));
    if (junk) return; // QA5-41: the box says "Only letters and digits" until it is cleared
    if (blockPaid) return;
    // ⚠️ 05 v1.0.103 FB-12 (05-Q4): every choice greyed (a mode with no code, no "Final bill" here) — the close can't go
    if (finalNow === null && finals[0]?.fiscalize !== undefined) return setErr(finals[0].disabled_reason);
    const split = openSplit(bill);
    if (split === null || bill.state === 'closed') {
      // ⚠️ 05 v1.0.50 S2 (6): "Sana paid this at 10:14 PM. If you charged a card, cancel that charge now."
      const said = closedElsewhere(bill, p.flows?.me() ?? null, p.utcOffsetMs);
      setErr(said ?? t('errors.BILL_NOT_OPEN'));
      setBlockPaid(true);
      return;
    }
    // BD-1: above the limit the details come first, so no money is ever in on a bill that can't close
    if (needsBuyer && !buyerIn) return askBuyer();
    const ref: BillRef = refNow(bill);
    // ⚠️ 05 v1.0.47 QA-2 (F37): nothing left to pay (a reopened bill whose money already covers it) — Paid closes the
    // split with CloseSplit alone; never an AddPayment of Rs 0 (the hub refuses it)
    const zero = due === 0;
    if (method === 'cash' && !zero && (gave === null || gave < due)) return;
    if (method === 'card' && !zero && !referenceOk(methodMode!, code)) return;
    if (method === 'qr' && reference.trim() === '') return;
    if (method === 'cash' && !zero && !o.confirmed && gave! - due > minorOf(5000)) {
      if (bigOk !== gave) {
        setDialog({ kind: 'cashok', gave: gave!, due, change: gave! - due });
        return;
      }
      o = { ...o, confirmed: true };
    }
    const addP: Parameters<DeskData['addPayment']>[0] | null = zero
      ? null
      : {
          bill_ref: ref,
          split_no: split.split_no,
          mode_id: methodMode!.mode_id,
          direction: 'in',
          amount_minor: due,
          expected_due_minor: fullDue,
          ...(method === 'cash' ? { tendered_minor: gave! } : {}),
          ...(method === 'card' ? { reference: code } : method === 'qr' ? { reference } : {}),
          ...(o.confirmed ? { tender_confirmed: true as const } : {}),
        };
    // ⚠️ 05 v1.0.110 PC-8 (QA M-6): the bill is read once more before any money goes — a void asked meanwhile sends this
    // desk no frame. A read with no answer changes nothing: the payment goes the way it did (CR-3)
    if (addP !== null) {
      const gen = selGen.current;
      setSending(true); // CR-8: no second tap while the bill is read
      const now = await data.bill(ref);
      if (gen !== selGen.current) return setSending(false);
      if (now.ok && moneyBlockOf(now.data, split.split_no) !== null) {
        setSending(false);
        setBill(now.data);
        return;
      }
      // BD-1: the bill went above the amount since it was read (another round, a setting): ask before the money too
      if (now.ok && now.data.buyer.required && !now.data.buyer.waived && heldBuyer.current?.key !== selKey) {
        setSending(false);
        setBill(now.data);
        return askBuyer();
      }
    }
    return sendPay(o, { key: selKey, split_no: split.split_no, add: addP, added: null, close: null }, split);
  };
  const sendPay = async (o: { confirmed?: boolean; settled?: boolean }, rec: NonNullable<typeof unsent.current>, split: ReturnType<typeof openSplit>) => {
    if (bill === null || split === null) return;
    const ref: BillRef = rec.add?.bill_ref ?? rec.close?.bill_ref ?? refNow(bill);
    // the pay button is disabled from the first tap (CR-8); the pay is kept until the hub answers it (CR-3)
    setSending(true);
    setErr(null);
    unsent.current = rec;
    ownChangeAt.current = p.now();
    const add = rec.added !== null ? rec.added : rec.add === null ? null : await data.addPayment(rec.add);
    if (add !== null && add.ok) rec.added = add;
    else if (add !== null && add.error.kind !== 'network') unsent.current = null;
    if (add !== null && !add.ok) {
      setSending(false);
      const e = add.error;
      if (e.kind === 'api' && e.code === 'TENDER_CONFIRM_REQUIRED') return setDialog({ kind: 'cashok', gave: gave!, due, change: gave! - due });
      // ⚠️ 05 v1.0.50 S2 (5): another counter holds this bill (taken over a moment ago) — nothing taken; the re-read
      // freezes it
      if (e.kind === 'api' && e.code === 'BILL_HELD_ELSEWHERE') {
        setErr(errText(e));
        setBlockPaid(true);
        void reread();
        void loadRows();
        return;
      }
      if (e.kind === 'api' && (e.code === 'BILL_DUE_CHANGED' || e.code === 'BILL_TOTAL_CHANGED')) {
        const n = Number(e.details['due_minor'] ?? e.details['total_minor'] ?? 0);
        // DU-32 (A-9): the hub's figure in the neutral text — the hub gives no reason (a void, an added item, …)
        setErr(fill(t('errors.BILL_DUE_CHANGED'), { amount: money(n) }));
        setBlockPaid(true);
        void reread();
        return;
      }
      if (e.kind === 'api' && e.code === 'SHIFT_NOT_OPEN' && e.details['reason'] === 'drawer_of_other') {
        setDrawerOther(String(e.details['staff_name'] ?? ''));
        setMethod(null);
        return;
      }
      if (e.kind === 'api' && e.code === 'BILL_NOT_OPEN') {
        // DU-35: who paid it, when, on which device — the refusal's, else the closed bill view's (read again)
        const said = paidByText(e, p.utcOffsetMs);
        setErr(said ?? errText(e));
        if (said === null && bill !== null)
          void data.bill(refNow(bill)).then((r) => {
            const again = r.ok ? paidByText(e, p.utcOffsetMs, r.data.closed_by) : null;
            if (again !== null) setErr(again);
          });
        setBlockPaid(true);
        setHeadChip(
          <Chip tone="ok" icon="check">
            <DtText k="done.paid" v={{ n: <Rs m={due} /> }} />
          </Chip>,
        );
        void loadRows();
        return;
      }
      if (e.kind === 'api' && e.code === 'PAYMENT_REFERENCE_INVALID') return;
      setErr(errText(e));
      return;
    }
    const changeDue = add === null ? 0 : add.data.change_due_minor;
    /** PC-2: the money on this split — this payment's, else what was already in; null = none */
    const takenOf = (): number | null => (add !== null && rec.add !== null ? rec.add.amount_minor : inMinor(split) > 0 ? inMinor(split) : null);
    /** ⚠️ 05 v1.0.105 PC-2: the close did not go, the money may be in. The bill is read first, then the amount box goes: a
     *  method is never offered on a due the payment has already covered */
    const notClosed = async (text: string | null): Promise<void> => {
      const gen = selGen.current;
      const r = await data.bill(ref);
      setSending(false);
      if (gen !== selGen.current) return;
      if (!r.ok) {
        setGave(null);
        setNoteSel(null);
        setBlockPaid(true);
        setErr(text);
        void reread();
        return;
      }
      resetPay();
      setBill(r.data);
      setMoneyIn({ key: selKey, text, change: changeDue > 0 ? changeDue : (takenNow?.change ?? 0), ids: inIds(openSplit(r.data)), cash_id: changeDue > 0 && add !== null ? add.data.payment_id : (takenNow?.cash_id ?? null) });
      void loadRows();
    };
    if (part !== null && add !== null && rec.add !== null && rec.add.amount_minor < rec.add.expected_due_minor) {
      unsent.current = null;
      // QA-26: the first part is in; the bill stays open and the second method pays the rest (no close yet)
      // ⚠️ 05 v1.0.110 PC-8: the bill is read first, then one step from the first method to the second, so the hold is
      // never let go in between; a cashier who moved on meanwhile keeps the bill they opened (CR-5)
      const then = part.then;
      const gen = selGen.current;
      const r = await data.bill(ref);
      setSending(false);
      if (changeDue > 0) {
        setToast(
          <>
            <Ico n="cash" /> {dt('pay.change')} <Rs m={changeDue} />
          </>,
        );
        setTimeout(() => setToast(null), 6000);
      }
      void loadRows();
      if (gen !== selGen.current) return;
      resetPay();
      if (r.ok) setBill(r.data);
      pickMethodRef.current(then);
      return;
    }
    rec.close ??= { bill_ref: ref, split_no: split.split_no, expected_total_minor: add === null ? split.totals.as_paid.total_minor : add.data.totals.as_paid.total_minor, ...fiscalizeField(finalNow) }; // FB-12
    // ⚠️ 05 v1.0.93 D7F-6: a payment that closed the bill itself (BillClosedEmpty) is the close — no CloseSplit after it
    let close: Awaited<ReturnType<DeskData['closeSplit']>> =
      add !== null && add.data.bill_closed === true ? { ok: true, data: { bill_state: 'closed', empty: true } } : await data.closeSplit({ ...rec.close, ...buyerOf(rec.key) });
    // ⚠️ 05 v1.0.103 FB-13 (1): "Final bill" asked a manager — the payment is in; the counter waits for the answer, then
    // sends the close once more with the permit (approval_alert_id) and goes on as an ordinary close
    const asked = close.ok ? pendingOf(close.data) : null;
    if (asked !== null) {
      showToast({ node: t('billing.final.asked'), tone: 'dark' }, 60_000);
      const flows = p.flows;
      const outcome = await waitFinalPermit({
        alert_id: asked,
        readState: async (id) => {
          if (flows === undefined) return 'gone';
          const r = await flows.request(id);
          if (!r.ok) return 'pending';
          return r.data.state === 'pending' ? 'pending' : r.data.state === 'approved' ? 'approved' : r.data.state === 'closed' ? 'gone' : 'rejected';
        },
        alive: () => aliveRef.current,
      });
      setFlowToast(null);
      if (outcome !== 'approved') {
        unsent.current = null;
        const no = outcome === 'refused' ? t('billing.final.refused') : null;
        const inNow = takenOf();
        await notClosed(no === null || inNow === null ? no : fill(t('billing.desk.taken_blocked'), { amount: money(inNow), reasons: no }));
        return;
      }
      close = await data.closeSplit({ ...rec.close, ...buyerOf(rec.key), approval_alert_id: asked });
    }
    if (close.ok || close.error.kind !== 'network') {
      unsent.current = null;
      dropBuyer(); // B19: sent once; only a lost answer keeps it, for the same close again
    }
    if (!close.ok) {
      const e = close.error;
      const said = closeErrText(e, bill, split, takenOf());
      if (e.kind !== 'api') return (setSending(false), setErr(said)); // no answer: Try again resends the same close (CR-3)
      if (e.code === 'BILL_HELD_ELSEWHERE') {
        setSending(false);
        setErr(said);
        setBlockPaid(true);
        void reread();
        return;
      }
      await notClosed(said);
      if (e.code === 'BUYER_ID_REQUIRED' || buyerIssue(e) !== null) {
        const listed = e.details['accepted_types'];
        askBuyer(buyerIssue(e), Array.isArray(listed) && listed.every((x) => typeof x === 'string') ? (listed as string[]) : null);
      }
      return;
    }
    setSending(false);
    const c = close.data;
    if ('pending' in c) return void setErr(t('billing.final.asked')); // FB-13: a second ask (never expected)
    // lane U2 (DU-15): a split person paid — the bill stays open; the next person's card is current
    if (c.bill_state !== 'closed') {
      resetPay();
      // ⚠️ 05 v1.0.55 QA5-6 (R5-6): the hold stays with this counter for the next person
      if (holdingRef.current !== null) setSplitHold(holdingRef.current);
      // ⚠️ 05 v1.0.60 QA7-2 (R7-2): this person's money is in — "Thank you · Rs X" on the customer display
      const partRead = await data.bill(ref);
      setThanks(takenIn(partRead, split.split_no));
      setThanksMode(paidModeIn(partRead, split.split_no)); // ⚠️ 05 v1.0.73 QA15-9
      void reread();
      void loadRows();
      // ⚠️ 05 v1.0.73 QA15-13: the change stays on the screen with this person's number (never only a 6 s toast)
      setPartChange(changeDue > 0 ? { person: split.split_no, change: changeDue, bill: bill?.bill_id ?? null } : null);
      return;
    }
    const closedFiscal = 'empty' in c ? null : null;
    // ⚠️ 05 v1.0.57 P3 (R6-4): the done screen renders the CLOSED bill's summary (its methods' tax, "Paid in full"),
    // never the bill as it stood before the close ("Left: cash …", "Total in cash" on a card bill)
    const after = await data.bill(ref);
    if (after.ok) setBill(after.data);
    setDone({
      method: o.settled === true ? null : method!,
      // ⚠️ 05 v1.0.47 QA-29 (F29): the wallet's app by name ("Easypaisa"), never "QR / wallet"
      // ⚠️ 05 v1.0.52 QA4-6 (R4-6): a card's full method name too ("Card · HBL · code QA1234")
      wallet: methodMode === null ? null : method === 'qr' ? (methodMode.wallet !== null && methodMode.wallet !== undefined ? walletName(methodMode) : methodMode.name) : method === 'card' ? methodName(methodMode) : null,
      // ⚠️ 05 v1.0.59 QA7-10 (R7-21): the BILL's total (every part, after returns), never this part's due
      parts: after.ok ? paidParts(after.data.splits, modes) : [],
      paid: after.ok ? billPaidMinor(after.data) : due,
      gave: method === 'cash' ? gave : null,
      change: changeDue,
      invoiceRef: 'empty' in c ? '' : c.invoice_ref,
      fiscal: closedFiscal,
      fiscalNotNeeded: !('empty' in c) && (c as { fiscal_state?: string }).fiscal_state === 'not_required',
      code: method === 'card' ? code : method === 'qr' ? reference : null,
      // DU-32 (A-12): the hub's print state — no printer on the route, else printing until a failed job says otherwise
      printed: 'empty' in c ? { state: 'ok' } : c.receipt.printer_name !== null ? { state: 'ok', printer: c.receipt.printer_name } : { state: 'none' },
      at: p.now(),
      ref,
    });
    if (!('empty' in c) && c.receipt.printer_name !== null) void checkReceipt(ref);
    // ⚠️ 05 v1.0.60 QA7-2 (R7-2): "Thank you · Rs X" — the money the closed part took, from the closed bill (never the
    // amount the display showed before; a re-close after a return took Rs 4,360, never "Rs 0")
    setThanks(takenIn(after, split.split_no));
    setThanksMode(paidModeIn(after, split.split_no)); // ⚠️ 05 v1.0.73 QA15-9
    void loadRows();
    void loadShift();
  };
  finishPay.current = () => void pay();

  /** DU-32 (A-12): a receipt job that failed (bill view `prints[]`) turns the Paid screen's print line to "didn't print".
   *  ⚠️ 05 v1.0.62 QA9-1 (R9-1): its state is THE rule (receiptStateOf); printed or not printed ends the check */
  const checkReceipt = async (ref: BillRef) => {
    const b = await data.bill(ref);
    if (!b.ok) return;
    const st = receiptStateOf(b.data.prints);
    if (st === null || st.state === 'ok') return;
    // ⚠️ 05 v1.0.70 QA12-2: a Not printed receipt still turns Printed once the printer is back
    setDone((d) => (d !== null && d.ref === ref && (d.printed.state === 'ok' || (d.printed.state === 'failed' && st.state === 'printed')) ? { ...d, printed: st } : d));
  };
  // ⚠️ 05 v1.0.62 QA9-1 (R9-1 / R9-17 ruling "a print never fails silently, said within 10 s") · ⚠️ 05 v1.0.70 QA12-2
  // (R11-2 / R10-2): while the done screen's receipt is printing OR not printed, it is followed by THE receipt follow
  // (`followReceipt`, the takeaway pay panel's too) until the hub says Printed — off → "Not printed · X", on → "Printed on X"
  const doneRef = done?.ref ?? null;
  const receiptOpen = done !== null && (done.printed.state === 'ok' || done.printed.state === 'failed');
  useEffect(() => {
    if (!receiptOpen || doneRef === null) return;
    return followReceipt(
      null,
      null,
      async () => {
        const b = await data.bill(doneRef);
        return b.ok ? receiptStateOf(b.data.prints) : null;
      },
      (st) => setDone((d) => (d !== null && d.ref === doneRef && st.state !== 'ok' ? { ...d, printed: st } : d)),
    );
  }, [receiptOpen, doneRef, data]);
  // ⚠️ 05 v1.0.81 QA21-5: no printer's word within RECEIPT_CONFIRM_MS of Paid → "Not printed · <printer>" (the follow goes
  // on: a late print still turns it "Printed on <printer>")
  const donePrinting = done !== null && done.printed.state === 'ok' ? done.at : null;
  useEffect(() => {
    if (donePrinting === null) return;
    const id = setTimeout(
      () => setDone((d) => (d !== null && d.at === donePrinting && d.printed.state === 'ok' ? { ...d, printed: { state: 'failed', error: 'unconfirmed', printer: d.printed.printer ?? null } } : d)),
      Math.max(0, RECEIPT_CONFIRM_MS - (p.now() - donePrinting)),
    );
    return () => clearTimeout(id);
  }, [donePrinting]);
  const printedRef = useRef<ReceiptState['state'] | null>(null);
  printedRef.current = done?.printed.state ?? null;

  const checkReceiptRef = useRef(checkReceipt);
  checkReceiptRef.current = checkReceipt;
  const goNextRef = useRef<() => void>(() => undefined);
  const goNext = () => {
    setAtTable(false);
    setDone(null);
    setBill(null);
    setSelKey(null);
    resetPay();
    // ⚠️ 05 v1.0.74 QA16-6: skip a bill another counter holds — by the list's hold, and again by the bill read itself
    // (the list may not have heard of a hold taken a moment ago); none free → say so, nothing opens
    const skip = new Set<string>();
    const all = waitingRows();
    // ⚠️ 05 v1.0.79 QA18-11: nothing free on the list as read → the hub's list now, once (a bill asked a moment ago, its
    // frame not read yet, opens on this Enter — never a dropped Enter)
    let fresh = false;
    const fromHub = async (): Promise<DeskRow | null> => {
      fresh = true;
      const r = await data.openBills();
      if (!r.ok) return null;
      void loadRows();
      const g = groupRows(r.data.bills);
      return toPayRows(g).find((x) => !skip.has(rowKey(x)) && !heldElsewhere(x.hold)) ?? null;
    };
    const pick = async (): Promise<void> => {
      let n = nextRow(skip);
      if (n === null && !fresh) n = await fromHub();
      if (n === null) {
        if (skip.size > 0) {
          setBill(null);
          setSelKey(null);
        }
        if (skip.size > 0 || all.some((r) => heldElsewhere(r.hold))) heldSay(t('billing.desk.next_all_held'));
        return;
      }
      const b = await openBill(refOf(n), rowKey(n), { auto: true });
      if (b != null && b.state !== 'closed' && heldElsewhere(b.hold)) {
        skip.add(rowKey(n));
        await pick();
      }
    };
    void pick();
  };
  goNextRef.current = goNext;
  // D-6: exact / card / QR → next bill after 3 s; never by itself while change is due.
  // ⚠️ 05 v1.0.52 QA4-16 (R4-16, R3-30): the 3 s count from the Paid moment (`done.at`), not from the last re-render of
  // the done screen (a receipt check re-set it, so the countdown sat at "0 s"); Esc wins over a timer already due
  const stayRef = useRef(false);
  stayRef.current = stayOnPaid;
  const doneAt = done === null || done.change > 0 ? null : done.at;
  // ⚠️ 05 v1.0.62 QA9-7 (R9-7, R8-19): never a swap under a hand on its way — the jump waits until the pointer has been
  // still for JUMP_STILL_MS (a move postpones it; a press cancels it, below). THE place the jump is timed.
  const pointerAtRef = useRef(0);
  useEffect(() => {
    if (doneAt === null || stayOnPaid) return;
    let id: ReturnType<typeof setTimeout>;
    const due = () => Math.max(0, 3000 - (p.now() - doneAt), JUMP_STILL_MS - (p.now() - pointerAtRef.current));
    const tick = () => {
      if (stayRef.current) return;
      // ⚠️ 05 v1.0.81 QA21-5: never on to the next bill while the receipt is unconfirmed; Not printed stays
      if (printedRef.current === 'failed') return;
      if (printedRef.current === 'ok' && due() === 0) {
        id = setTimeout(tick, 250);
        return;
      }
      const wait = due();
      if (wait > 0) id = setTimeout(tick, wait);
      else goNextRef.current();
    };
    id = setTimeout(tick, due());
    const moved = () => {
      pointerAtRef.current = p.now();
    };
    window.addEventListener('pointermove', moved, true);
    return () => {
      clearTimeout(id);
      window.removeEventListener('pointermove', moved, true);
    };
  }, [doneAt, stayOnPaid]);
  // ⚠️ 05 v1.0.50 S2 (6): Esc on the Paid screen stops the next-bill auto-open (until the next payment)
  useEffect(() => {
    if (done === null) setStayOnPaid(false);
  }, [done]);
  // ⚠️ 05 v1.0.61 QA8-19 (R8-19): nothing swaps under a tap — any pointer press on the desk while the jump is pending
  // stops it, as Esc's "Stay here" (the tap then lands on the screen the cashier saw; "Next bill" still goes next)
  useEffect(() => {
    if (doneAt === null || stayOnPaid) return;
    const stay = () => {
      stayRef.current = true;
      setStayOnPaid(true);
    };
    window.addEventListener('pointerdown', stay, true);
    // ⚠️ 05 v1.0.68 QA11-1 / QA11-3 (R11-1, R11-3): a hand on the keys is a hand on the desk — a key typed while the jump
    // is pending stops it too (QA typed "QAS000002"; the jump opened the next bill under it and ate the text)
    const typed = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') stay();
    };
    window.addEventListener('keydown', typed, true);
    return () => {
      window.removeEventListener('pointerdown', stay, true);
      window.removeEventListener('keydown', typed, true);
    };
  }, [doneAt, stayOnPaid]);

  // ---- pad / keys
  /** ⚠️ 05 v1.0.86 QA21-33: the typed box `name` was selected whole (Ctrl+A) — the key starts it afresh */
  const fresh = (name: string): boolean => {
    if (!typedBoxSelected(name)) return false;
    clearTypedBoxSelection();
    return true;
  };
  const typeGave = (ch: string) => {
    setNoteSel(null);
    setGave((g) => {
      const s = `${g === null ? '' : String(majorOf(g))}${ch}`.replace(/^0+(?=\d)/, '');
      return s.length > 7 ? g : minorOf(Number(s));
    });
  };
  const backGave = () => setGave((g) => (g === null ? null : String(majorOf(g)).length <= 1 ? null : minorOf(Number(String(majorOf(g)).slice(0, -1)))));
  // ⚠️ 05 v1.0.50 S1: a card method with its own reference rule takes a longer code (up to 20; the default rule is 6)
  const sixRule = methodMode === null || methodMode.reference_pattern === null || methodMode.reference_pattern === CARD_CODE_PATTERN;
  const typeCode = (ch: string) => (setCodeBack(false), setCode((c) => (c.length >= (sixRule ? 6 : 20) ? c : `${c}${ch.toUpperCase()}`)));
  const onCashPad = (k: string) => (k === '⌫' ? backGave() : k === '00' ? (typeGave('0'), typeGave('0')) : typeGave(k));
  const onCardPad = (k: string) => (k === '⌫' ? act.current({ kind: 'code_back' }) : k === 'A–Z' ? undefined : typeCode(k));

  // ⚠️ 05 v1.0.48 QB-11 (R2-23): the mixed-pay amount — the pad and the keyboard's digits both type it
  const mixedPad = (k: string) =>
    setMixed((x) => {
      if (x === null) return x;
      const s0 = x.amount === null ? '' : String(majorOf(x.amount));
      const s1 = k === '⌫' ? s0.slice(0, -1) : `${s0}${k === '00' ? '00' : k}`.replace(/^0+(?=\d)/, '').slice(0, 7);
      return { ...x, amount: s1 === '' ? null : minorOf(Number(s1)) };
    });
  const mixedNext = () => {
    const x = mixed;
    if (x === null || x.amount === null || totals === null) return;
    const firstDue = x.first === 'qr' ? (totals.qr?.due ?? null) : totals[x.first].due;
    if (firstDue === null || x.amount <= 0 || x.amount >= firstDue) return;
    setMixed(null);
    pickMethod(x.first);
    setPart({ amount: x.amount, then: x.then });
  };
  // QA6-24: when the last refused key of a burst came; a key within 80 ms of it is part of that burst (dropped, and the
  // burst goes on from it)
  const junkAtRef = useRef<number | null>(null);
  const junkBurst = (): boolean => {
    const at = junkAtRef.current;
    if (at === null) return false;
    const t = p.now();
    if (t - at < 80) {
      junkAtRef.current = t;
      return true;
    }
    junkAtRef.current = null;
    return false;
  };
  const keys = useRef(createDeskKeys());
  const act = useRef<(a: DeskKeyAction) => void>(() => undefined);
  act.current = (a) => {
    // R2-23: the mixed-pay panel is up — digits go to its amount (never the search), Backspace, Enter goes on
    if (mixed !== null && method === null) {
      // ⚠️ 05 v1.0.86 QA21-33: the amount selected whole (Ctrl+A) starts afresh
      if ((a.kind === 'search_type' && /^\d$/.test(a.ch)) || a.kind === 'search_back') if (fresh('mixed')) setMixed((x) => (x === null ? x : { ...x, amount: null }));
      if (a.kind === 'search_type' && /^\d$/.test(a.ch)) return mixedPad(a.ch);
      if (a.kind === 'search_back') return mixedPad('⌫');
      if (a.kind === 'search_open') return mixedNext();
      if (a.kind === 'search_clear') return setMixed(null);
    }
    switch (a.kind) {
      case 'search_type':
        if (seg !== 'paid' || p.flows === undefined) setSeg('pay');
        setQ((x) => (x.length >= 40 ? x : x + a.ch));
        return;
      case 'search_back':
        setQ((x) => x.slice(0, -1));
        return;
      case 'search_clear':
        // ⚠️ 05 v1.0.50 S2 (6): Esc on the Paid screen keeps it (no next-bill auto-open)
        if (done !== null) {
          stayRef.current = true;
          setQ(''); // ⚠️ 05 v1.0.73 QA15-1: Esc on the done screen also clears a search typed there
          return setStayOnPaid(true);
        }
        // ⚠️ 05 v1.0.58 QA6-21 (R6-21): Esc with nothing typed leaves the pay screen from anywhere — a split's people
        // (no method picked yet), the part-cash panel, or with the focus in the search box — and the hold ends
        if (q === '' && (method !== null || mixed !== null || holdingNow)) {
          resetPay();
          setSplitHold(null);
          setFlow((f) => (f?.kind === 'split' ? null : f));
          return;
        }
        // ⚠️ 05 v1.0.48 QB-2: Esc with nothing typed closes a paid bill's panel (the give-back too)
        if (q === '' && paidRow !== null) {
          setPaidRow(null);
          setBill(null);
          setSelKey(null);
          setFlowErr(null);
          resetPay();
          return;
        }
        setQ('');
        return;
      case 'pay_back':
        // ⚠️ 05 v1.0.55 QA5-34 (R5-34): Esc leaves the pay screen (cash, card, wallet, a mixed part) — the bill stays
        // open with its methods; the hold ends (StopPaying by the leave effect)
        resetPay();
        setSplitHold(null);
        setFlow((f) => (f?.kind === 'split' ? null : f));
        return;
      case 'search_open': {
        if (q === '' && giveRef.current !== null) return giveRef.current();
        // ⚠️ 05 v1.0.58 QA6-23 (R6-23): Enter opens the BEST match across both tabs (bestMatch), never just the top row
        // of the tab shown
        // ⚠️ 05 v1.0.68 QA11-1 (R11-1, lead ruling): Enter opens ONLY an exact bill number / token / table / plate — no
        // exact match opens nothing (the results stay on the rail, the text stays in the box); never a hold by itself
        if (q.trim() !== '') {
          const best = bestMatch(q, search?.hits ?? [], seg === 'paid' ? (paidRows ?? []) : phonePaid, seg === 'paid' ? 'paid' : 'pay');
          if (best === null) return;
          const el = document.activeElement;
          if (el instanceof HTMLInputElement && el.closest('.dk-rail') !== null) el.blur(); // QA5-21
          // ⚠️ 05 v1.0.71 QA13-10 (MAJOR): the exact match opens over an open bill too (its hold ends as with any switch:
          // the leave effect), and the open always ends visibly — a read that fails says so, never "nothing happens"
          const said = (best.row as { identifier: string }).identifier;
          const failed = () => {
            const text = fill(t('billing.desk.open_failed'), { id: said });
            setToast(text);
            setTimeout(() => setToast((x) => (x === text ? null : x)), 5000);
          };
          if (best.tab === 'pay') {
            setSeg('pay');
            void openBill(refOf(best.row), rowKey(best.row)).then((b) => b === null && failed());
          } else {
            // ⚠️ 05 v1.0.81 QA21-1: a receipt number opens THAT receipt of a split bill
            const inv = (best.row as DeskTodayRow).invoices?.find((x) => x.invoice_ref.toLowerCase() === q.trim().toLowerCase())?.invoice_id;
            void openPaid(best.row as DeskTodayRow, inv).then((ok) => !ok && failed());
          }
          return;
        }
        if (seg === 'paid' && p.flows !== undefined) {
          const first = paidRows?.[0];
          if (first && document.activeElement instanceof HTMLInputElement && document.activeElement.closest('.dk-rail') !== null) document.activeElement.blur(); // QA5-21
          if (first) void openPaid(first);
          return;
        }
        // ⚠️ 05 v1.0.76 QA17-2 (MAJOR): Enter with nothing open and nothing typed opens the bill waiting longest, as the
        // idle screen says ("Enter opens it") — the automatic pick's rule (QA16-6: never a bill another counter is paying)
        if (q.trim() === '' && bill === null && paidRow === null && done === null) {
          const el = document.activeElement;
          if (el instanceof HTMLInputElement && el.closest('.dk-rail') !== null) el.blur(); // QA5-21
          goNext();
          return;
        }
        const top = search?.hits[0];
        if (top) {
          // ⚠️ 05 v1.0.55 QA5-21 (R5-21): Enter opened a bill — the cursor leaves the search box ("/5000" went into it)
          const el = document.activeElement;
          if (el instanceof HTMLInputElement && el.closest('.dk-rail') !== null) el.blur();
          void openBill(refOf(top), rowKey(top));
        }
        return;
      }
      case 'method':
        pickMethod(a.method);
        return;
      case 'gave_digit':
        if (fresh('gave')) setGave(null); // ⚠️ 05 v1.0.86 QA21-33: a selected box starts afresh
        typeGave(a.ch);
        return;
      case 'gave_back':
        if (fresh('gave')) return setGave(null);
        backGave();
        return;
      case 'code_char':
        // ⚠️ 05 v1.0.58 QA6-24 (R6-24): after a refused key the rest of that burst (a scanner's keys, < 80 ms apart) is
        // dropped — never a code-looking tail ("AB12CD"); the next keystroke clears the message and types anew
        if (junkBurst()) return;
        // ⚠️ 05 v1.0.61 QA8-7 (R8-12): the next keystroke clears the message and types ON — a refused key never wiped it
        if (junk) setJunk(false);
        if (fresh('code')) setCode(''); // ⚠️ 05 v1.0.86 QA21-33
        typeCode(a.ch);
        return;
      case 'code_back':
        junkAtRef.current = null; // QA6-24: a Backspace is a person's key — the refused burst is over
        if (fresh('code')) return (setJunk(false), setCode(''));
        setCode((c) => {
          if (c.length <= 1) setJunk(false);
          return c.slice(0, -1);
        });
        return;
      case 'code_junk':
        // ⚠️ 05 v1.0.61 QA8-7 (R8-12): a refused character is ignored — what was typed stays ("AB" then "-" keeps "AB")
        setJunk(true);
        junkAtRef.current = p.now();
        return;
      case 'ref_char':
        if (junkBurst()) return; // QA6-24
        if (junk) setJunk(false); // ⚠️ 05 v1.0.61 QA8-7 (R8-12)
        if (fresh('ref')) setReference(''); // ⚠️ 05 v1.0.86 QA21-33
        setReference((r) => (r.length >= 60 ? r : r + a.ch));
        return;
      case 'ref_back':
        junkAtRef.current = null; // QA6-24
        if (fresh('ref')) return (setJunk(false), setReference(''));
        setReference((r) => {
          if (r.length <= 1) setJunk(false);
          return r.slice(0, -1);
        });
        return;
      case 'ref_junk':
        setJunk(true); // ⚠️ 05 v1.0.61 QA8-7 (R8-12): never wipes the reference
        junkAtRef.current = p.now();
        return;
      case 'paid':
        if (frozenRef.current) return; // ⚠️ 05 v1.0.50 S2: never on a frozen bill
        void pay(settledRef.current && method === null ? { settled: true } : {}); // QA9-6: Enter = "Close bill · already paid"
        return;
      case 'next':
        goNext();
        return;
      case 'split':
      case 'round_off':
        if (bill !== null) actOn(a.kind === 'split' ? 'split' : 'discount');
        return;
      case 'print_again':
        if (paidRow !== null) return void reprint();
        // ⚠️ 05 v1.0.81 QA21-1: the done screen's receipt is the one just paid (a split's own), never the first split's
        if (done !== null && doneInvoice !== null) void data.printBillDocument({ doc: 'receipt', ref_id: doneInvoice.invoice_id });
        return;
      case 'scan':
        void data.billByCode(a.code).then(async (r) => {
          if (!r.ok) {
            // ⚠️ 05 v1.0.60 QA7-27 (R7-27): a code that matches no bill says so — never silence
            const text = fill(t('billing.desk.scan_none'), { code: a.code });
            setToast(text);
            setTimeout(() => setToast((x) => (x === text ? null : x)), 4000);
            return;
          }
          setScanFlash(r.data.identifier);
          setTimeout(() => setScanFlash(null), 2000);
          // ⚠️ 05 v1.0.50 S9: the scan opens the bill only (no scan-time "total changed" comparison)
          await openBill(r.data.bill_ref, Object.values(r.data.bill_ref)[0] as string);
        });
        return;
      case 'search_move':
        return;
    }
  };
  // the key clock is the page clock (`now`), the same one a bill's open time is taken from (600 ms lock, D-6)
  const ctxRef = useRef({ phase, openedAt, now: p.now, q });
  ctxRef.current = { phase, openedAt, now: p.now, q };
  // ⚠️ 05 v1.0.74 QA16-19: the kept keys, one per render (each sees the phase the one before it left)
  const replayRef = useRef(false);
  replayRef.current = replay.length > 0;
  useEffect(() => {
    if (replay.length === 0) return;
    const [k, ...rest] = replay;
    const c = ctxRef.current;
    for (const a of keys.current.feed(k!, c.now(), { phase: c.phase, billOpenedAt: null, search: c.q !== '' })) act.current(a);
    setReplay(rest);
  }, [replay]);
  const flowRef = useRef<Flow>(flow);
  flowRef.current = flow;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        typedBoxSelectAll(e); // ⚠️ 05 v1.0.86 QA21-33: Ctrl+A selects the typed box only, never the page
        return;
      }
      // ⚠️ 05 v1.0.47 QA-27 (F35): a key typed into a real text field is that field's — never a desk hotkey or search
      const el = e.target instanceof Element ? e.target : null;
      // ⚠️ 05 v1.0.52 QA4-20 (R4-20, R3-3): in the split sheet Enter ALWAYS confirms "Split into n" — from the count field,
      // from the "3 ways" button just tapped (its own Enter would only press it again), from anywhere but the button itself
      if (e.key === 'Enter' && flowRef.current?.kind === 'split') {
        const go = document.querySelector<HTMLButtonElement>('[data-split-go]');
        if (go !== null && el !== go) {
          e.preventDefault();
          go.click();
        }
        return;
      }
      if (el !== null && el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]') !== null) return;
      // ⚠️ 05 v1.0.74 QA16-20 (MINOR): the Open shift card's button shows "Enter" — Enter opens the shift (from any focus)
      const go = e.key === 'Enter' && flowRef.current === null ? document.querySelector<HTMLButtonElement>('[data-open-shift-go]') : null;
      if (go !== null) {
        e.preventDefault();
        go.click();
        return;
      }
      // lane U2: a flow sheet / dialog owns the keys (its fields type; Esc closes it)
      if (flowRef.current !== null) {
        if (e.key === 'Escape') setFlow(null);
        // ⚠️ 05 v1.0.50 QD-3 (R3-3): Enter presses "Split into n" — ⚠️ 05 v1.0.52 QA4-20: handled above, from any focus
        return;
      }
      // ⚠️ 05 v1.0.47 QA-29 (F3): a pay dialog owns the keys — Tab stays in it, Enter presses the focused button (the
      // safe one first), Esc closes it; nothing reaches the pay panel behind it
      const dlg = document.querySelector<HTMLElement>('[data-desk-dlg]');
      if (dlg !== null) {
        const btns = [...dlg.querySelectorAll<HTMLButtonElement>('button')];
        if (e.key === 'Escape') setDialog(null);
        else if (e.key === 'Tab' && btns.length > 0) {
          const i = btns.indexOf(document.activeElement as HTMLButtonElement);
          btns[(i + (e.shiftKey ? -1 : 1) + btns.length) % btns.length]!.focus();
        } else if (e.key === 'Enter') (btns.includes(document.activeElement as HTMLButtonElement) ? (document.activeElement as HTMLButtonElement) : dlg.querySelector<HTMLButtonElement>('[data-safe]'))?.click();
        e.preventDefault();
        return;
      }
      // ⚠️ 12 v1.6 (QA R3-18): any other sheet or dialog open over the desk (the rider sheet, the settle sheet, …) owns
      // the keys — never the desk's type-to-search or a hotkey behind it (QA typed "900": "0 FOUND" in the search)
      if (document.querySelector('[aria-modal="true"]') !== null) return;
      const c = ctxRef.current;
      // ⚠️ 05 v1.0.74 QA16-19: while a bill the cashier opened loads (and through its lock) the keys wait their turn
      const h = typeAhead.current;
      if (h !== null) {
        const waiting = h.until === null || c.now() < h.until;
        if (waiting || h.keys.length > 0) {
          e.preventDefault();
          h.keys.push(e.key);
          if (!waiting) releaseTypeAhead.current();
          return;
        }
        typeAhead.current = null;
      }
      if (replayRef.current) {
        e.preventDefault();
        setReplay((x) => [...x, e.key]);
        return;
      }
      const out = keys.current.feed(e.key, c.now(), { phase: c.phase, billOpenedAt: c.openedAt, search: c.q !== '' });
      if (out.length > 0 || e.key === 'P' || e.key === 'p') e.preventDefault();
      for (const a of out) act.current(a);
    };
    const id = setInterval(() => {
      for (const a of keys.current.flush(ctxRef.current.now())) act.current(a);
    }, SCAN_FLUSH_MS);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearInterval(id);
    };
  }, []);

  // ⚠️ 05 v1.0.47 QA-29 (F3): a pay dialog takes the focus on its safe button
  useEffect(() => {
    if (dialog === null) return;
    document.querySelector<HTMLButtonElement>('[data-desk-dlg] [data-safe]')?.focus();
  }, [dialog?.kind]);

  // ---- render
  // ⚠️ 05 v1.0.47 QA-22 (F10): "Card · my shift" sums the card-kind modes only; the wallets (static QR) are their own
  // line, with the shift's unverified wallet money marked (DB-4 / DB-20 `unverified`)
  const kindOf = (mode_id: string) => modes.find((x) => x.mode_id === mode_id)?.kind ?? null;
  const takenBy = (kind: 'card' | 'static_qr') =>
    shift !== null && shift !== 'none' && modes.length > 0 ? shift.takings.filter((x) => kindOf(x.mode_id) === kind).reduce((a, x) => a + (x.in_minor ?? 0) - (x.out_minor ?? 0), 0) : null;
  const takings = {
    card_minor: takenBy('card'),
    wallet_minor: wallets.length === 0 ? null : takenBy('static_qr'),
    unverified: shift !== null && shift !== 'none' && shift.unverified.count > 0 ? shift.unverified : null,
    // ⚠️ 05 v1.0.81 QA21-35: bills, one each (a bill split in 2 is 1, as the day report); the Paid tab keeps its rows
    bills: shift !== null && shift !== 'none' ? (shift.paid_bills_count ?? shift.bills_count) : null,
    // ⚠️ 00 v1.16 CR-9 (QA14-16): not read yet → "—", never "Rs 0"
    due_minor: read === 'loading' ? null : rows.reduce((a, r) => a + Math.max(0, r.due_minor), 0), // 02q QA P1-33: money to give back is not money still to take
  };
  const railMode = read === 'error' ? 'error' : read === 'loading' ? 'loading' : offline ? 'offline' : rows.length === 0 ? 'empty' : 'normal'; // QA12-17
  const asOf = readAt === null ? null : clock(readAt);

  let pre: ReactNode = null;
  if (offline)
    pre = (
      <div className="tk-banner tk-banner--danger">
        <Ico n="wifioff" />
        <span>
          {asOf === null ? dt('shell.offline.banner_only') : <DtText k="shell.offline.banner" v={{ t: <Tm>{asOf}</Tm> }} />}
        </span>
        <span className="dk-x-offdo">{dt('shell.offline.do')}</span>
      </div>
    );
  else if (drawerOther !== null)
    pre = (
      <div className="tk-banner tk-banner--warn">
        <Ico n="drawer" />
        <span>{dt('drawerof.banner', { n: drawerOther })}</span>
        <button type="button" className="tk-btn">
          <Ico n="switch" />
          {dt('drawerof.handover', { n: drawerOther })}
        </button>
      </div>
    );
  else if (shift !== null && shift !== 'none' && shift.drop_prompt)
    pre = (
      <div className="tk-banner tk-banner--warn">
        <Ico n="drawer" />
        <span>{dt('drop.banner')}</span>
        {flow?.kind !== 'drop' && (
          <button type="button" className="tk-btn tk-btn--primary" onClick={() => (p.flows ? (setFlowErr(null), setFlowWait(null), setFlow({ kind: 'drop' })) : p.onTool?.('drawer'))}>
            <Ico n="lock" />
            {dt('drop.btn')}
          </button>
        )}
      </div>
    );

  // the code typed against the card method's rule (the default 6-character one, or ⚠️ 05 v1.0.50 S1 the method's own)
  const codeBad = method === 'card' && methodMode !== null && code.length > 0 && !referenceOk(methodMode, code);

  let payCol: ReactNode;
  if (paidRow !== null && fBill !== null && pendingReturn !== null)
    payCol = (
      <ReturnGivePanel
        bill={fBill}
        ret={pendingReturn}
        clock={clock}
        busy={flowBusy}
        err={flowErr}
        onGive={() => giveRef.current?.()}
        refund={{ modes: refundModes, mode_id: refundMode, reference: refundRef, onPick: (id) => (setRefundMode(id), setRefundRef('')), onReference: setRefundRef }}
      />
    );
  else if (paidRow !== null && fBill !== null && fBill.state === 'closed')
    payCol = (
      <PaidPanel
        bill={fBill}
        row={paidRow}
        clock={clock}
        offline={offline}
        onReprint={() => void reprint()}
        onReprintCredit={(id) => void reprintCredit(id)}
        onReturn={() => (setFlowErr(null), setRetInit(undefined), setFlow({ kind: 'return' }))}
        invoiceId={paidInv}
        // ⚠️ 05 v1.0.81 QA21-1: the rest of an equal split's line, on its own receipt
        onReturnShare={(invoice_id, initial) => (setFlowErr(null), setPaidInv(invoice_id), setRetInit(initial), setFlow({ kind: 'return' }))}
        onReopen={() => (setFlowErr(null), setFlow({ kind: 'reopen' }))}
        onScreen={p.flows?.showBillOnScreen === undefined ? null : () => p.flows?.showBillOnScreen?.(paidRow.bill_id)}
        verify={paidVerify}
        {...(sendAuthority !== null && data.fiscalizeLater !== undefined ? { sendLater: { authority: sendAuthority.toUpperCase(), busy: sendBusy, onSend: (id: string) => void sendLater(id) } } : {})}
      />
    );
  else if (refundOpen && refundDue > 0) {
    const s = openSplit(fBill!)!;
    const paidIn = s.payments.reduce((a, x) => a + (x.direction === 'in' ? x.amount_minor : -x.amount_minor), 0);
    payCol = (
      <GiveBackPanel
        bill={fBill!}
        newTotal={s.totals.as_paid.total_minor} // 02q QA P1-33: at the rate it was paid, so paid − total = the give-back
        closes={reopenedOpen}
        paid={paidIn}
        refund={refundDue}
        pick={{ modes: refundModes, mode_id: refundMode, reference: refundRef, onPick: (id) => (setRefundMode(id), setRefundRef('')), onReference: setRefundRef }}
        clock={clock}
        busy={flowBusy}
        err={flowErr}
        // 02q QA P2-4 (05 v1.0.105 PC-5): a payment typed by mistake can still go while nothing was given back
        top={reopenedOpen || split ? takenNote : <>{takenNote}{splitTop}</>}
        onGive={() => giveRef.current?.()}
      />
    );
  } else if (shift === 'none' && p.dayOpen !== false)
    payCol = (
      <OpenShiftCard
        amount={floatAmt}
        chip={floatChip}
        drawerName={deviceName}
        sending={sending}
        last={noShift.last_counted_minor}
        err={openErr}
        held={noShift.held_by == null ? null : noShift.held_by !== '' ? fill(t('billing.desk.shift_already_open'), { name: noShift.held_by }) : t('billing.desk.shift_already_open_anon')}
        onChip={(c) => {
          setFloatChip(c);
          setFloatAmt(c === 'empty' ? 0 : c === 'last' ? (noShift.last_counted_minor ?? 0) : minorOf(c));
        }}
        onPad={(k) => {
          setFloatChip(null);
          setFloatAmt((a) => (k === '⌫' ? minorOf(Math.floor(majorOf(a) / 10)) : minorOf(Number(`${majorOf(a)}${k === '00' ? '00' : k}`.slice(0, 7)))));
        }}
        onOpen={async () => {
          setSending(true);
          setOpenErr(null);
          const r = await data.openShift({ float_minor: floatAmt, as_drawer: true });
          setSending(false);
          if (r.ok) {
            // ⚠️ 05 v1.0.47 QA-29 (F51): the open-shift card was the tall panel — the page and the desk's scrolled
            // parents go back to the top so the shell's bar stays in view
            pageToTop(rootRef.current);
            return void loadShift();
          }
          // QA-9 (DG-6): one drawer, one open shift — say whose (409 DRAWER_IN_USE { shift_id, staff_name, drawer_device_id })
          const e = r.error;
          if (e.kind === 'api' && e.code === 'DRAWER_IN_USE') {
            const who = e.details['staff_name'];
            setOpenErr(typeof who === 'string' && who !== '' ? fill(t('billing.desk.shift_already_open'), { name: who }) : t('billing.desk.shift_already_open_anon'));
          } else setOpenErr(errText(e));
        }}
      />
    );
  else if (done !== null) {
    const n = nextRow();
    payCol = (
      <PayDone
        method={done.method}
        wallet={done.wallet ?? null}
        parts={done.parts ?? []}
        paid={done.paid}
        gave={done.gave}
        change={done.change}
        invoiceRef={done.invoiceRef}
        fiscalNumber={doneInvoice?.fiscal_number ?? done.fiscal}
        fiscalNotNeeded={doneInvoice?.fiscal_state === 'not_required' || done.fiscalNotNeeded === true}
        code={done.code}
        printed={done.printed}
        kitchenNotPrinted={(bill?.not_printed ?? []).map((x) => x.printer_name)}
        next={n === null ? null : idName(n.identifier)} // ⚠️ 05 v1.0.74 QA16 NIT: "Next bill: Token 9", never "#9"
        nextNone={n === null && allHeldElsewhere() ? t('billing.desk.next_all_held') : null} // ⚠️ 05 v1.0.74 QA16-6
        waitChange
        nextIn={stayOnPaid || done.printed.state === 'failed' ? null : Math.max(1, 3 - Math.floor((now - done.at) / 1000))}
        onPrintTo={() => undefined}
        onReprint={() => act.current({ kind: 'print_again' })}
        onNext={goNext}
      />
    );
  } else if (bill !== null && frozen)
    payCol = (
      <PayFrozen
        taken={taken !== null}
        text={
          taken !== null
            ? fill(t('billing.desk.hold.taken'), { name: taken.by ?? t('billing.shift.someone'), time: clock(taken.at) })
            : draftLost === selKey
              ? fill(t('billing.desk.draft_taken'), { name: holdOther!.staff_name ?? holdOther!.device_name ?? t('billing.shift.someone') }) // ⚠️ 05 v1.0.74 QA6-33
              : fill(t('billing.desk.hold.taking'), { device: holdOther!.device_name ?? '', name: holdOther!.staff_name ?? t('billing.shift.someone'), time: mmss(now - holdOther!.since) }) +
              // ⚠️ 05 v1.0.52 QA4-24 (R4-24): the holder missed its heartbeat (every 20 s) — say it is offline
              (now - holdOther!.last_seen > HOLD_OFFLINE_MS ? t('billing.desk.hold.offline') : '')
        }
        disabled={offline}
        onTake={() => setDialog({ kind: 'takeover', name: (holdOther ?? bill.hold)?.staff_name ?? null })}
      />
    );
  else if (paidText !== null)
    payCol = (
      <PayShell
        body={
          <div className={`tk-banner tk-banner--${ownSettled !== null ? 'info' : 'danger'} dk-hold`} role="status" {...(ownSettled !== null ? { 'data-own-settle': '' } : { 'data-paid-elsewhere': '' })}>
            <Ico n="check" />
            <span className="grow">{draftLost === selKey && ownSettled === null ? `${paidText} · ${t('billing.desk.draft_card')}` : paidText}</span>
          </div>
        }
        foot={null}
      />
    );
  else if (bill === null || totals === null) payCol = <PayPick totals={{ cash: { due: null, rate: cashMode?.tax_rate_bp ?? null }, card: { due: null, rate: cardMode?.tax_rate_bp ?? null }, qr: wallets.length ? { due: null, rate: qrMode?.tax_rate_bp ?? null } : null }} disabled why={offline ? 'pay.why.offline' : null} whyDanger {...(setupWhy === undefined ? {} : { whyText: setupWhy })} onPick={pickMethod} />;
  else if (method === null && settled)
    payCol = <PaySettled blocked={reqBlock} disabled={offline || shift === 'none' || p.dayOpen === false || reqBlock || sending} onClose={() => void pay({ settled: true })} footTop={finalRow} err={err} top={<>{takenNote}{splitTop}</>} {...(takenNow?.text == null && (reqBlock || offline) && whyLine !== null ? { whyText: whyLine } : {})} />;
  else if (mixed !== null && method === null)
    payCol = (
      <PayMixed
        totals={totals}
        first={mixed.first}
        then={mixed.then}
        amount={mixed.amount}
        onFirst={(m) => setMixed((x) => (x === null ? x : { ...x, first: m, then: x.then === m ? (m === 'cash' ? 'card' : 'cash') : x.then }))}
        onThen={(m) => setMixed((x) => (x === null ? x : { ...x, then: m }))}
        onPad={mixedPad}
        onBack={() => setMixed(null)}
        onNext={mixedNext}
      />
    );
  else if (method === null)
    payCol = (
      <PayPick
        totals={totals}
        disabled={offline || shift === 'none' || p.dayOpen === false || reqBlock}
        why={offline ? 'pay.why.offline' : whyKey}
        whyDanger={offline}
        {...(setupWhy === undefined ? (blockWhy !== null && whyLine === blockWhy ? { whyText: blockWhy } : {}) : { whyText: setupWhy })}
        onPick={pickMethod}
        top={
          letGo !== null && letGo === selKey ? (
            <>
              <div className="tk-banner tk-banner--warn dk-hold" role="status" data-let-go>
                <Ico n="info" />
                <span className="grow">{t('billing.desk.let_go')}</span>
              </div>
              {splitTop}
            </>
          ) : (
            <>
              {takenNote}
              {splitTop}
            </>
          )
        }
        footTop={<>{buyerRow}{splitFoot}</>}
        {...(split || reopenedOpen || reqBlock ? {} : { onMixed: () => (askHeldRef.current() ? undefined : (resetPay(), startPay(bill), setMixed({ first: 'cash', then: 'card', amount: null }))) })}
      />
    );
  else if (method === 'cash')
    payCol = (
      <PayCash
        offline={offline}
        totals={totals}
        due={due}
        gave={gave}
        noteSel={noteSel}
        why={whyKey}
        whyText={whyLine !== null && whyLine === blockWhy ? blockWhy : null}
        err={err}
        busy={sending}
        doneDisabled={blockPaid}
        showPad={p.tablet !== true}
        onMethod={pickMethod}
        onNote={(n) => {
          setNoteSel(n);
          setGave(n === 'exact' ? due : minorOf(n));
        }}
        onGave={(m) => {
          setNoteSel(null);
          setGave(m);
        }}
        onPad={onCashPad}
        bigAsk={
          gave !== null && gave - due > minorOf(5000) && bigOk !== gave
            ? {
                onFix: () => (setGave(null), setNoteSel(null)),
                onYes: () => setBigOk(gave),
              }
            : null
        }
        onPaid={() => void pay()}
        top={splitTop}
        footTop={finalFoot(splitFoot)}
        paidLabel={splitPaid}
      />
    );
  else if (method === 'card')
    payCol = (
      <PayCard
        offline={offline}
        totals={totals}
        due={due}
        code={code}
        codeBad={codeBad}
        // ⚠️ 05 v1.0.55 QA5-32 (R5-32): no "Pick the card's bank first" before the cashier does anything — it shows
        // only when Paid is tried with no bank picked (pay() says it)
        err={err ?? (whyLine !== null ? whyLine : junk ? t('billing.desk.only_alnum') : codeBack ? t('billing.desk.code_back') : null)}
        locked={whyLine !== null || junk}
        sending={sending}
        onMethod={pickMethod}
        onPad={onCardPad}
        onDeclined={() => setDialog({ kind: 'declined' })}
        onPaid={() => void pay()}
        top={splitTop}
        footTop={finalFoot(splitFoot)}
        paidLabel={splitPaid}
        split={split}
        // ⚠️ 05 v1.0.52 QA4-14 (R4-14): with several card methods none is pre-selected — the cashier picks the bank
        cards={cards.length > 1 ? { list: cards, sel: cardSel, onPick: pickCard } : null}
        ownRule={sixRule ? null : (methodMode?.name ?? null)}
      />
    );
  else
    payCol = (
      <PayQr
        offline={offline}
        totals={totals}
        due={due}
        wallets={wallets}
        wallet={wallet}
        reference={reference}
        qrImage={qrMode !== null ? (p.qrImage?.(qrMode) ?? null) : null}
        err={err ?? (whyLine !== null ? whyLine : junk ? t('billing.desk.only_alnum') : codeBack ? t('billing.desk.code_back') : null)}
        locked={whyLine !== null || junk}
        sending={sending}
        onMethod={pickMethod}
        onWallet={(id) => {
          setWallet(id);
          // ⚠️ 05 v1.0.52 QA4-26 (R4-26): a refusal about the last wallet (a duplicate reference) goes with it
          setErr(null);
          setBlockPaid(false);
        }}
        onPaid={() => void pay()}
        footTop={finalRow}
        {...(plain ? { paidLabel: <FinalBillLabel sub={t('billing.final.sub_verify')} /> } : {})}
      />
    );

  // lane U4 (DU-26, frames TabletDesk, TabletPayAtTable): a tablet shows no pay column until it pays at the table
  const tabletPaying = p.tablet === true && (atTable || method !== null || done !== null);
  if (p.tablet === true && !tabletPaying && isValidElement(payCol) && payCol.type === PayPick) payCol = null;
  const payOff = offline || shift === 'none' || p.dayOpen === false;
  const tabletFoot =
    p.tablet !== true || done !== null || paidRow !== null || totals === null ? undefined : tabletPaying ? (
      <div className="dk-u4-bar">
        <button
          type="button"
          className="tk-btn tk-btn--lg tk-btn--block"
          onClick={() => {
            setAtTable(false);
            resetPay();
          }}
        >
          <Ico n="back" cls="ico flip" />
          {dt('common.back')}
        </button>
      </div>
    ) : (
      <div className="dk-u4-bar">
        <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--ok" {...off(payOff)} onClick={() => !payOff && setAtTable(true)}>
          <Ico n="cash" />
          {dt('pay.how')} · <Money m={totals.cash.due ?? 0} /> / <Money m={totals.card.due ?? 0} />
        </button>
      </div>
    );
  const colBill = bill === null ? null : split ? wholeBill(bill) : refundOpen && refundDue > 0 ? { ...bill, splits: bill.splits.map((x) => ({ ...x, payments: [] })) } : bill;
  // 02q S-1a: the total may change in a moment
  const openRow = done === null && paidRow === null ? rows.find((r) => rowKey(r) === selKey && r.seating_id !== null) : undefined;
  const sendingRow = openRow !== undefined && guestsSending.has(openRow.seating_id!) ? openRow : undefined;
  const justAdded = useJustAdded(openRow?.seating_id ?? null, sendingRow !== undefined, bill?.lines ?? null);
  const billCol =
    bill === null || colBill === null ? (
      <IdleCol banner={pre} />
    ) : (
      <BillCol
        receipts={receiptsOf(bill)}
        frozen={frozen}
        // ⚠️ 05 v1.0.55 QA5-23 (R5-23): no "Held" tag once the bill is paid (the done screen shows the bill as it was)
        bill={withoutHeld(colBill, done !== null || paidRow !== null || bill.state === 'closed')}
        {...(p.flows ? { discountLabel: (c: string) => reasonLabel(c, p.flows!.discountReasons()) } : {})}
        method={method ?? done?.method ?? (paidRow !== null ? paidMethod : null)}
        methodRate={methodMode?.tax_rate_bp ?? (paidRow !== null ? (modeOf(modes, paidMethod)?.tax_rate_bp ?? null) : null)}
        methodDue={done !== null ? done.paid : method !== null ? (split ? wholeAt(bill, methodMode) : due) : paidRow !== null ? paidBillMinor(paidRow) : null}
        rates={rates}
        // ⚠️ 05 v1.0.54 QA5-3 (R5-3): the hub's summary for the picked method — the footer renders it, nothing recomputed
        summary={summaryOf(split ? bill : colBill, modes, done === null && paidRow === null ? (methodMode?.mode_id ?? null) : null)}
        kinds={kinds}
        chargeName={p.chargeName ?? null}
        {...((reprintCheck || heldOrders.length > 0 || pre !== null || sendingRow !== undefined || justAdded !== '') && (done === null || pre !== null)
          ? {
              extraTop: (
                <>
                  {/* ⚠️ 05 v1.0.58 QA6-20 (R6-20): the desk's own banner (Cash to safe, offline, drawer in use) is here,
                      below the bill's actions — it no longer pushes the whole desk down (54 – 63 px) */}
                  {pre}
                  {sendingRow !== undefined && (
                    <div className="tk-banner tk-banner--warn dk-x-r14" role="status" data-guest-sending>
                      <Ico n="clock" />
                      <span className="grow">{fill(t('billing.desk.guest_sending_long'), { who: idName(sendingRow.identifier) })}</span>
                    </div>
                  )}
                  {sendingRow === undefined && justAdded !== '' && (
                    <div className="tk-banner tk-banner--warn dk-x-r14" role="status" data-guest-added>
                      <Ico n="plus" />
                      <span className="grow">{fill(t('billing.desk.guest_added'), { what: justAdded })}</span>
                    </div>
                  )}
                  {/* ⚠️ 05 v1.0.53 S6b (02b v1.0.38): a held round is on the bill, not in the kitchen — Send it from here */}
                  {done === null && heldOrders.map((order_id) => (
                    <div key={order_id} className="tk-banner tk-banner--warn dk-x-r14" data-held-banner={order_id}>
                      <Ico n="clock" />
                      <span className="grow">{t('held.on_bill')}</span>
                      {data.sendHeldOrder !== undefined && (
                        <button
                          type="button"
                          className="tk-btn tk-btn--primary"
                          {...off(offline || frozen)}
                          data-send-held={order_id}
                          onClick={() => {
                            if (offline || frozen) return;
                            void data.sendHeldOrder!({ order_id }).then((r) => (r.ok ? void reread() : setErr(errText(r.error))));
                          }}
                        >
                          {t('held.send')}
                        </button>
                      )}
                    </div>
                  ))}
                  {done === null && reprintCheck && (
                    <div className="tk-banner tk-banner--warn dk-x-r14" data-reprint-check>
                      <Ico n="print" />
                      <span className="grow">{t('billing.desk.check_reprint_p')}</span>
                      <button
                        type="button"
                        className="tk-btn tk-btn--primary"
                        {...off(offline)}
                        onKeyDown={tapOnly} // ⚠️ 05 v1.0.54 QA5-14: a tap only, never Enter
                        onClick={(e) => {
                          e.currentTarget.blur();
                          if (offline) return;
                          void printCheck();
                        }}
                      >
                        {t('billing.desk.check_reprint')}
                      </button>
                    </div>
                  )}
                </>
              ),
            }
          : {})}
        acts={done === null && paidRow === null}
        actsDisabled={offline}
        {...(tabletFoot !== undefined ? { footer: tabletFoot } : {})}
        fiscalWaiting={fiscal !== null && fiscal.adapter_key !== 'none' ? fiscal.pending_count : null}
        fiscal={
          offline
            ? 'offline'
            : (bill.splits.find((x) => x.invoice !== null)?.invoice?.fiscal_state === 'not_required' || done?.fiscalNotNeeded === true || fiscal?.adapter_key === 'none')
              ? 'not_needed'
              : fiscal !== null && fiscal.adapter_health === 'ok' && fiscal.token_missing.length === 0 && fiscal.rejected_count === 0
                ? 'ok'
                : null
        }
        clock={clock}
        headChip={
          done !== null ? (
            <Chip tone="ok" icon="check">
              <DtText k="done.paid" v={{ n: <Rs m={done.paid} /> }} />
            </Chip>
          ) : reopenedOpen ? (
            <Chip tone="warn" icon="undo">
              {dt('paid.reopened')}
            </Chip>
          ) : paidRow !== null ? (
            // ⚠️ 05 v1.0.59 QA7-10 (R7-10): a returned bill's chip says its paid total too (the credit note is a pay line)
            <Chip tone="ok" icon="check">
              {refundedInFull(paidRow) ? fill(t('billing.desk.refunded_net'), { n: money(0) }) : <DtText k="done.paid" v={{ n: <Rs m={paidBillMinor(paidRow)} /> }} />}
            </Chip>
          ) : rows.some((r) => r.approved && rowKey(r) === selKey) ? (
            <Chip tone="ok" icon="check">
              {dt('desk.badge.approved')}
            </Chip>
          ) : (split && bill.splits.some((x) => x.state === 'closed')) || paidOn(bill) > 0 ? (
            <Chip tone="info" icon="split">
              {dt('desk.badge.partly')}
            </Chip>
          ) : (
            headChip
          )
        }
        onAct={(a) => {
          if (a === 'check') {
            void printCheck();
          }
          else actOn(a);
        }}
      />
    );

  // QA8-4: the ended wait reaches the waiting card of its own sheet only (its kind, and for a bill request its bill)
  const waitEnd: WaitEnd = flowWait?.end !== undefined && flow !== null && flow.kind === flowWait.kind && (flowWait.bill_id === undefined || flowWait.bill_id === paidRow?.bill_id) ? flowWait.end : null;
  return (
    <WaitEndCtx.Provider value={waitEnd}>
    <div ref={rootRef} className={`dk-root dk-root--${p.tablet ? 'tablet' : 'kiosk'}`} data-desk-phase={phase}>
      <main className="dk-body">
        {!tabletPaying && (
          <Rail
            rows={rows}
            search={searchShown}
            mode={railMode}
            rush={rush}
            now={now}
            asOf={asOf}
            selKey={done !== null ? null : selKey}
            seg={seg}
            paidCount={shift !== null && shift !== 'none' ? shift.bills_count : null}
            giveBackCount={{ shown: giveBackShown.length, waiting: giveBacks.length }} // ⚠️ 05 v1.0.71 QA13-18
            riders={p.riders}
            suppliers={p.suppliers}
            giveBacks={
              giveBackShown.length === 0 ? null : (
                <div data-give-backs="">
                  <Sec icon="repeat" count={giveBackShown.length} tone="warn">
                    {t('billing.desk.give_backs')}
                  </Sec>
                  {giveBackShown.map((g) => (
                    <button key={g.return_id} type="button" className={`dk-row dk-t--${g.order_type}${selKey === `paid:${g.bill_id}` ? ' is-sel' : ''}`} data-give-back={g.return_id} onClick={() => void openGiveBack(g)}>
                      <span className={`dk-id${g.order_type === 'parking' ? ' dk-id--plate' : ''}${g.identifier.includes('+') ? ' dk-id--long' : ''}`} dir="ltr">
                        {shownId(g.identifier)}
                      </span>
                      <span className="dk-row__m">
                        <b>{fill(t('billing.desk.give_back_row'), { amount: money(g.refund_minor), ref: g.credit_invoice_ref })}</b>
                        <small>{fill(t(g.approver_name === null ? 'billing.desk.give_back_sub_plain' : 'billing.desk.give_back_sub'), { bill: g.invoice_ref, name: g.approver_name ?? '' })}</small>
                      </span>
                    </button>
                  ))}
                </div>
              )
            }
            {...(p.flows !== undefined
              ? {
                  paidList: (
                    <PaidList
                      rows={paidRows}
                      q={q}
                      // ⚠️ 05 v1.0.52 QA4-17 (R4-17, F14): the header counts what the tab counts (this shift's bills)
                      count={shift !== null && shift !== 'none' ? shift.bills_count : null}
                      selId={paidRow?.bill_id ?? null}
                      selInv={paidInv}
                      // ⚠️ 05 v1.0.52 QA4-17 (R4-17): "Reopened" only on a bill really reopened (never a part-paid split bill)
                      reopenedIds={new Set(reopenedOpen && paidRow && (fBill?.reopen_count ?? 0) > 0 ? [paidRow.bill_id] : [])}
                      clock={clock}
                      onPick={(r, inv) => void openPaid(r, inv)}
                      // ⚠️ 05 v1.0.58 QA6-23 (R6-23): "n found" counts the open bills listed under it too ("0 found" sat
                      // above 2 results)
                      openCount={search?.hits.length ?? 0}
                      // ⚠️ 05 v1.0.55 QA5-20 (R5-20): the open bills this search matches, under "To pay"
                      openHits={
                        search !== null && search.hits.length > 0 ? (
                          <>
                            <Sec icon="bill" count={search.hits.length}>
                              {dt('desk.to_pay')}
                            </Sec>
                            {search.hits.map((r) => (
                              <BillRow
                                key={rowKey(r)}
                                r={r}
                                now={now}
                                sel={false}
                                quiet
                                extras={{ extraChip: <Chip icon="bill">{dt('desk.to_pay')}</Chip> }}
                                onPick={() => {
                                  setSeg('pay');
                                  void openBill(refOf(r), rowKey(r));
                                }}
                              />
                            ))}
                          </>
                        ) : null
                      }
                    />
                  ),
                }
              : {})}
            selAmount={bill !== null && method !== null && done === null && paidRow === null && !split ? fullDue : null}
            takings={takings}
            onPick={(r) => void openBill(refOf(r), rowKey(r))}
            onSeg={(x) => {
              // ⚠️ 05 v1.0.47 QA-29 (F38): each segment reads the hub again when it is shown
              setSeg(x);
              if (x === 'pay') void loadRows();
            }}
            onRetry={() => void loadRows()}
            onSearchFocus={() => undefined}
            query={q}
            onQuery={(x) => {
              if (seg !== 'paid' || p.flows === undefined) setSeg('pay');
              setQ(x);
            }}
            onQueryKey={(k) => act.current(k === 'Enter' ? (q.trim().toUpperCase().startsWith('POSB:') ? { kind: 'scan', code: q.trim().toUpperCase() } : { kind: 'search_open' }) : k === 'Escape' ? { kind: 'search_clear' } : { kind: 'search_move', by: k === 'ArrowDown' ? 1 : -1 })}
            onTool={tool}
            waitedMin={Object.fromEntries(Object.entries(askedAt).map(([k, t]) => [k, Math.max(0, Math.floor((now - t) / 60_000))]))}
            // ⚠️ 05 v1.0.55 QA5-11 (rail jump): the block of my waiting requests is ALWAYS there with a fixed height (its
            // rows scroll inside), so the rail's rows never move when a request comes or goes
            {...(p.flows !== undefined
              ? {
                  mine: (
                    <div className="dk-mine dk-mine--slot" data-mine>
                      <Sec icon="shield" count={mine.length} tone="info">
                        {t('billing.desk.my_requests')}
                      </Sec>
                      {mine.length === 0 && <div className="dk-mine__none">{t('billing.desk.my_requests_none')}</div>}
                      {mine.map((x) => (
                        <div key={x.alert_id} className="dk-mine__r">
                          <span className="grow">
                            <b>{x.text}</b>
                            <small data-waiting-for="">
                              {/* ⚠️ 01d v1.3.41 QA26-5: "waiting for Imran · 3 min" — who the hub sends it to, never an Open here */}
                              {x.waiting_for == null ? (
                                <TText k="billing.desk.my_request_wait" v={{ n: <Num>{Math.max(0, Math.floor((now - x.raised_at) / 60_000))}</Num> }} />
                              ) : (
                                <TText k="billing.desk.my_request_wait_for" v={{ who: waitingForText(x.waiting_for), n: <Num>{Math.max(0, Math.floor((now - x.raised_at) / 60_000))}</Num> }} />
                              )}
                            </small>
                          </span>
                          <button type="button" className="tk-btn" {...off(offline)} onClick={() => !offline && void takeBack(x.alert_id)}>
                            <Ico n="undo" />
                            {t(x.withdraw === true ? 'kh.withdraw' : 'billing.desk.take_back')}
                          </button>
                        </div>
                      ))}
                    </div>
                  ),
                }
              : {})}
          />
        )}
        {billCol}
        {payCol}
      </main>
      {/* ⚠️ 05 v1.0.52 QA4-11 (R4-11, F5): the desk's toasts show in the strip's line at the top of the rail — never over
          the method buttons or the bill */}
      {toast !== null && (
        <InStrip>
          <div className="tk-toast tk-toast--ok dk-x-toast">
            <span className="grow">{toast}</span>
          </div>
        </InStrip>
      )}
      {scanFlash !== null && (
        <div className="dk-scanflash">
          <Ico n="qr" />
          <DtText k="scan.opened" v={{ n: <Num>{scanFlash}</Num> }} />
        </div>
      )}
      {rmAsk !== null && <RemoveReasonDialog payment={rmAsk.payment} own={rmAsk.own} busy={false} kinds={kinds} onClose={() => setRmAsk(null)} onPick={(r, n) => void undoPayment(rmAsk.payment, r, n)} />}
      {flow?.kind === 'discount' && bill !== null && p.flows && <DiscountSheet bill={bill} chargeName={p.chargeName ?? null} reasons={p.flows.discountReasons()} busy={flowBusy} err={flowErr} onCancel={() => setFlow(null)} onAsk={(a) => void doDiscount(a)} right={p.discountRight ?? 'ask'} {...(p.flows.discountPreview !== undefined ? { preview: (d: { kind: 'amount' | 'percent'; value: number }) => p.flows!.discountPreview!(refNow(bill), d).then((r) => (r.ok ? { total_minor: r.data.total_minor } : r.error.kind === 'api' && r.error.code === 'DISCOUNT_TOO_LARGE' && typeof r.error.details['max_minor'] === 'number' ? { max_minor: r.error.details['max_minor'] } : null)) } : {})} />}
      {flowToast !== null && (
        <InStrip>
          <div className={flowToast.tone === 'ok' ? 'tk-toast tk-toast--ok dk-x-toast' : 'tk-toast dk-u2-toast'} role="status">
            <span className="grow">{flowToast.node}</span>
            {flowToast.btn && (
              <button type="button" className="tk-btn" onClick={flowToast.btn.on}>
                {flowToast.btn.label}
              </button>
            )}
          </div>
        </InStrip>
      )}
      {flow?.kind === 'reopen' && bill !== null && paidRow !== null && (
        <ReopenSheet
          bill={bill}
          invoiceRef={paidInvoice?.invoice_ref ?? ''}
          waitingMin={waitMinFor('reopen', paidRow.bill_id)}
          busy={flowBusy}
          err={flowErr}
          onClose={() => setFlow(null)}
          onAsk={(r, n) => void doReopen(r, n)}
          onWithdraw={() => void withdraw()}
        />
      )}
      {flow?.kind === 'return' && bill !== null && paidRow !== null && (
        <ReturnSheet
          bill={bill}
          invoiceRef={paidInvoice?.invoice_ref ?? ''}
          paidMethod={paidMethod}
          // ⚠️ 05 v1.0.81 QA21-1 (BLOCKER): the receipt tapped, its lines and its preview; Whole bill covers every receipt
          receipt={receiptSplit(bill, paidInvoice?.invoice_id)}
          {...(retInit !== undefined ? { initial: retInit } : {})}
          {...(receiptsWithLeft(bill).length > 1
            ? {
                wholeBill: {
                  refs: receiptsWithLeft(bill).map((x) => x.invoice!.invoice_ref),
                  ...(p.flows?.returnPreview !== undefined
                    ? {
                        preview: async () => {
                          let sum = 0;
                          for (const x of receiptsWithLeft(bill)) {
                            const r = await p.flows!.returnPreview!(x.invoice!.invoice_id, 'all');
                            if (!r.ok) return null;
                            sum += r.data.credit_minor;
                          }
                          return { credit_minor: sum };
                        },
                      }
                    : {}),
                },
              }
            : {})}
          waitingMin={waitMinFor('return', paidRow.bill_id)}
          busy={flowBusy}
          err={flowErr}
          onClose={() => setFlow(null)}
          onAsk={(a) => void doReturn(a)}
          onWithdraw={() => void withdraw()}
          modeName={modeName}
          {...(p.flows?.returnPreview !== undefined && paidInvoice !== undefined
            ? {
                preview: async (lines) => {
                  const r = await p.flows!.returnPreview!(paidInvoice.invoice_id, lines);
                  return r.ok ? r.data : null;
                },
              }
            : {})}
        />
      )}
      {flow?.kind === 'fixcode' && (
        <FixCodeDialog
          payment={flow.payment}
          busy={flowBusy}
          err={flowErr}
          waitingMin={waitMinFor('fixcode')}
          onClose={() => setFlow(null)}
          onAsk={(code) => void doFix(flow.payment, code)}
          onWithdraw={() => void withdraw()}
        />
      )}
      {(flow?.kind === 'petty' || flow?.kind === 'drop') && shift !== null && shift !== 'none' && p.flows !== undefined
        ? (() => {
            // ⚠️ 05 v1.0.48 QB-11 (R2-28): this device's drawer by name (the hub's), never a hard-coded "Counter 1"
            const sub = deviceName ? (
              <TText k="billing.desk.shift_since" v={{ t: <Tm>{clock(shift.opened_at)}</Tm>, drawer: deviceName, n: <Rs m={shift.float_minor} /> }} />
            ) : (
              <TText k="billing.desk.shift_since_anon" v={{ t: <Tm>{clock(shift.opened_at)}</Tm>, n: <Rs m={shift.float_minor} /> }} />
            );
            const waitMin = (k: 'petty' | 'drop') => waitMinFor(k);
            return flow.kind === 'drop' ? (
              <DropSheet sub={sub} waitingMin={waitMin('drop')} busy={flowBusy} err={flowErr} onClose={() => setFlow(null)} onDrop={(x) => void doPetty(x)} onWithdraw={() => void withdraw()} />
            ) : (
              <PettySheet
                sub={sub}
                limit={shift.limits.petty_cash_limit_minor}
                used={shift.limits.petty_used_minor ?? 0}
                categories={p.flows.pettyCategories()}
                people={people}
                meId={p.flows.me()?.staff_id ?? null}
                advances={async (id) => {
                  const r = await data.advancesToday(id);
                  return r.ok ? r.data : null;
                }}
                waitingMin={waitMin('petty')}
                {...(flowWait?.kind === 'petty' && flowWait.sent_to !== undefined ? { sentTo: flowWait.sent_to } : {})}
                busy={flowBusy}
                err={flowErr}
                onClose={() => setFlow(null)}
                onRecord={(x) => void doPetty(x)}
                onWithdraw={() => void withdraw()}
                onSettle={(a) => (setFlowErr(null), setFlowWait(null), setFlow({ kind: 'settle', a }))}
              />
            );
          })()
        : null}
      {flow?.kind === 'settle' && (
        <SettleSheet
          a={flow.a}
          clock={clock}
          waitingMin={waitMinFor('settle')}
          busy={flowBusy}
          err={flowErr}
          onClose={() => setFlow(null)}
          onAsk={(x) => void doSettle(x)}
          onWithdraw={() => void withdraw()}
        />
      )}
      {flow?.kind === 'buyer' && bill !== null && (
        <BuyerSheet
          bill={bill}
          error={flow.error}
          accepted={flow.accepted}
          onUse={(entry) => {
            heldBuyer.current = { key: selKey, entry };
            setBuyerHeld(selKey);
            setFlow(null);
            setErr(null);
          }}
          onWaived={(r, alert_id) => {
            // 08e QA P9-68: the waiting row names its bill
            if (alert_id !== undefined) {
              reqBill.current.set(alert_id, idName(bill.identifier));
              void loadMine();
            }
            if (r !== 'pending') setFlow(null);
            void reread();
          }}
          onClose={closeBuyer}
        />
      )}
      {flow?.kind === 'more' && bill !== null && (
        <Dlg title={dt('bill.act.more')} p={<RowTitle r={bill} />} onClose={() => setFlow(null)} acts={null}>
          <div className="col">
            {svcRemovable && !offline && done === null && paidRow === null && (
              <button type="button" className="tk-mi" data-svc-remove onClick={() => (setFlow(null), setSvcAsk({ reason: null, note: '' }))}>
                <Ico n="percent" />
                {t('desk.s7.remove_service')}
              </button>
            )}
            {p.flows?.showBillOnScreen !== undefined && (
              <button type="button" className="tk-mi" onClick={() => (setFlow(null), bill.bill_id !== null && p.flows?.showBillOnScreen?.(bill.bill_id))}>
                <Ico n="eye" />
                {dt('bill.more.screen')}
              </button>
            )}
            {/* ⚠️ 05 v1.0.114 BD-1: only on a bill that needs them */}
            {needsBuyer && (
              <button type="button" className="tk-mi" {...off(offline)} onClick={() => !offline && askBuyer()}>
                <Ico n="user" />
                {dt('bill.more.buyer')}
              </button>
            )}
            {/* ⚠️ 05 v1.0.70 QA12-14: only on a bill that has a free item */}
            {/* ⚠️ 05 v1.0.74 QA16-10: it works — or says exactly why not */}
            {compLines.length > 0 && (
              <button
                type="button"
                className="tk-mi"
                data-more-comp
                {...off(compWhyNot !== null)}
                onClick={() => compWhyNot === null && (setFlow(null), setCompAsk({ line: compLines.length === 1 ? compLines[0]!.order_item_id : null, reason: null, note: '', err: null }))}
              >
                <Ico n="gift" />
                {dt('bill.more.comp')}
                {compWhyNot !== null && <small data-more-comp-why>{compWhyNot}</small>}
              </button>
            )}
          </div>
        </Dlg>
      )}
      {flow?.kind === 'drawer' && <DrawerDialog busy={flowBusy} err={flowErr} onClose={() => setFlow(null)} onOpen={(r, note) => void doDrawer(r, note)} />}
      {/* ⚠️ 05 v1.0.86 QA23-2: the people's figures are the hub's quote (SetSplits' own), never a desk division */}
      {flow?.kind === 'split' && bill !== null && <SplitSheet bill={bill} billRef={refNow(bill)} busy={flowBusy} err={flowErr} onCancel={() => setFlow(null)} onSplit={(x) => void doSplit(x)} {...(p.flows?.splitPreview !== undefined ? { preview: (n: number) => p.flows!.splitPreview!(refNow(bill), n).then((r) => (r.ok ? r.data.shares : null)) } : {})} />}
      {dialog !== null && <div className="tk-scrim" onClick={() => setDialog(null)} />}
      {dialog?.kind === 'cashok' && (
        <div className="tk-dlg dk-dlg--720" role="dialog" aria-modal="true" data-desk-dlg>
          <h2>{dt('cashok.title')}</h2>
          <p>
            <DtText k="cashok.p" v={{ g: <Rs m={dialog.gave} />, d: <Rs m={dialog.due} />, c: <Rs m={dialog.change} /> }} />
          </p>
          <div className="tk-dlg__acts">
            <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" data-safe onClick={() => (setDialog(null), setGave(null), setNoteSel(null))}>
              <Ico n="edit" />
              {dt('cashok.fix')}
            </button>
            <button type="button" className="tk-btn tk-btn--lg" onClick={() => (setDialog(null), void pay({ confirmed: true }))}>
              <DtText k="cashok.yes" v={{ c: <Rs m={dialog.change} /> }} />
            </button>
          </div>
        </div>
      )}
      {compAsk !== null && bill !== null && (
        <>
          <div className="tk-scrim" onClick={() => setCompAsk(null)} />
          <div className="tk-dlg dk-dlg--700" role="dialog" aria-modal="true" data-comp-undo>
            <h2>{dt('bill.more.comp')}</h2>
            <p>
              <RowTitle r={bill} />
            </p>
            {compLines.length > 1 && <Reasons items={compLines.map((l) => [l.order_item_id, itemText(l.name, l)] as [string, ReactNode] /* ⚠️ 05 v1.0.94 D7G-1 */)} sel={compAsk.line} cols={2} onSel={(c) => setCompAsk((x) => (x === null ? x : { ...x, line: c, err: null }))} />}
            {compLines.length === 1 && <p data-comp-line>{itemText(compLines[0]!.name, compLines[0]!)}</p>}
            <Reasons items={COMP_REMOVE_REASONS.map((c) => [c, t(`billing.comp_remove.reason.${c}` as const)] as [string, ReactNode])} sel={compAsk.reason} cols={3} onSel={(c) => setCompAsk((x) => (x === null ? x : { ...x, reason: c, err: null }))} />
            {/* ⚠️ 05 v1.0.88 QA24-12: "Note (required)" — the one rule of a reason's note (reason-note.tsx) */}
            {noteNeeded(compAsk.reason) && <NoteField needed reasonLabel={t('billing.comp_remove.reason.other')} value={compAsk.note} onChange={(v) => setCompAsk((x) => (x === null ? x : { ...x, note: v }))} />}
            {compAsk.err != null && (
              <p className="tk-msg c-danger" role="alert" data-comp-err>
                {compAsk.err}
              </p>
            )}
            <div className="tk-dlg__acts">
              <button type="button" className="tk-btn tk-btn--lg" onClick={() => setCompAsk(null)}>
                {dt('common.cancel')}
              </button>
              {(() => {
                const ok = compAsk.line !== null && noteReady(compAsk.reason, compAsk.note);
                return (
                  <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" {...off(!ok)} onClick={() => ok && void compOff({ order_item_id: compAsk.line!, reason_code: compAsk.reason!, ...(compAsk.note.trim() ? { note: compAsk.note.trim() } : {}) })}>
                    {t('billing.desk.comp_undo')}
                  </button>
                );
              })()}
            </div>
          </div>
        </>
      )}
      {svcAsk !== null && bill !== null && (
        <>
          <div className="tk-scrim" onClick={() => setSvcAsk(null)} />
          <div className="tk-dlg dk-dlg--700" role="dialog" aria-modal="true" data-svc-reason>
            <h2>{t('billing.sc.title')}</h2>
            <p>
              <RowTitle r={bill} />
            </p>
            <Reasons items={CHARGE_REMOVE_REASONS.map((c) => [c, t(`billing.sc.reason.${c}` as const)] as [string, ReactNode])} sel={svcAsk.reason} cols={2} onSel={(c) => setSvcAsk((x) => (x === null ? x : { ...x, reason: c }))} />
            {/* ⚠️ 05 v1.0.88 QA24-12: "Note (required)" — the one rule of a reason's note (reason-note.tsx) */}
            {noteNeeded(svcAsk.reason) && <NoteField needed reasonLabel={t('billing.sc.reason.other')} value={svcAsk.note} onChange={(v) => setSvcAsk((x) => (x === null ? x : { ...x, note: v }))} />}
            <div className="tk-dlg__acts">
              <button type="button" className="tk-btn tk-btn--lg" onClick={() => setSvcAsk(null)}>
                {dt('common.cancel')}
              </button>
              {(() => {
                const ok = noteReady(svcAsk.reason, svcAsk.note);
                return (
                  <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" {...off(!ok)} onClick={() => ok && void svcOff({ reason_code: svcAsk.reason!, ...(svcAsk.note.trim() ? { note: svcAsk.note.trim() } : {}) })}>
                    {t('billing.sc.remove')}
                  </button>
                );
              })()}
            </div>
          </div>
        </>
      )}
      {stillAsk !== null && holdingNow && (
        <div className="tk-dlg dk-dlg--700" role="alertdialog" aria-modal="true" data-still-paying data-desk-dlg>
          <h2>{t('billing.desk.still_paying')}</h2>
          <div className="tk-dlg__acts">
            <button type="button" className="tk-btn tk-btn--lg" data-still-letgo onClick={() => letGoNow(false)}>
              {t('billing.desk.still_letgo')}
            </button>
            <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" data-still-yes onClick={() => ((lastActRef.current = p.now()), setStillAsk(null))}>
              {t('billing.desk.still_yes')}
            </button>
          </div>
        </div>
      )}
      {dialog?.kind === 'takeover' && (
        <div className="tk-dlg dk-dlg--700" role="dialog" aria-modal="true" data-takeover-dlg data-desk-dlg>
          <h2>{t('billing.desk.hold.confirm_title')}</h2>
          <p>{fill(t('billing.desk.hold.confirm'), { name: dialog.name ?? t('billing.shift.someone') })}</p>
          <div className="tk-dlg__acts">
            <button type="button" className="tk-btn tk-btn--lg" data-safe onClick={() => setDialog(null)}>
              {dt('common.cancel')}
            </button>
            <button
              type="button"
              className="tk-btn tk-btn--lg tk-btn--primary"
              data-take-confirm
              onClick={() => {
                setDialog(null);
                if (bill === null || bill.bill_id === null) return;
                const id = bill.bill_id;
                // ⚠️ 05 v1.0.50 S2 (4): TakeOverBill — the hold moves here; the bill opens for payment on this counter
                void data.takeOverBill({ bill_id: id }).then((r) => {
                  if (!r.ok) return setErr(errText(r.error));
                  holdingRef.current = id;
                  lastBeatRef.current = p.now();
                  setTakenOver(null);
                  void reread();
                  void loadRows();
                });
              }}
            >
              {t('billing.desk.hold.take')}
            </button>
          </div>
        </div>
      )}
      {dialog?.kind === 'held' && (
        <div className="tk-dlg dk-dlg--700" role="dialog" aria-modal="true" data-held-dlg data-desk-dlg>
          <h2>{fill(t(dialog.units === 1 ? 'held.pay_q_one' : 'held.pay_q'), { n: String(dialog.units) })}</h2>
          <p>{t('held.pay_p')}</p>
          {dialog.sendOnly === true && <p className="tk-banner tk-banner--danger" role="alert" data-held-sent>{t('held.already_sent')}</p>}
          <div className="tk-dlg__acts">
            {p.onRemoveHeld !== undefined && dialog.sendOnly !== true && (
              <button
                type="button"
                className="tk-btn tk-btn--lg"
                data-held-remove
                {...off(dialog.busy === true || offline)}
                onClick={() => {
                  if (dialog.busy === true || offline) return;
                  const ids = heldOrders;
                  setDialog({ ...dialog, busy: true });
                  ownChangeAt.current = p.now();
                  // ⚠️ 05 v1.0.72 QA14-12 (lead Option 1): Remove — only the bill's pay-hold holder (this counter takes the
                  // hold first; released again unless it was already paying), only held lines; the hub recomputes the bill
                  // and writes the trail row. Sent meanwhile (409 ITEM_WRONG_STAGE sent) → asked again, Send now only.
                  const b = bill;
                  if (b === null) return setDialog(null);
                  const owned = b.bill_id !== null && holdingRef.current === b.bill_id;
                  void (async () => {
                    const h = owned ? null : await data.startPaying({ bill_ref: refNow(b) });
                    if (h !== null && !h.ok) {
                      setDialog(null);
                      return setErr(errText(h.error));
                    }
                    const bill_id = h === null ? b.bill_id! : h.data.bill_id;
                    const e = await p.onRemoveHeld!(ids, bill_id);
                    if (h !== null && holdingRef.current !== bill_id) void data.stopPaying({ bill_id });
                    if (e !== null && e.kind === 'api' && e.code === 'ITEM_WRONG_STAGE') {
                      await reread();
                      return setDialog({ kind: 'held', units: dialog.units, sendOnly: true });
                    }
                    setDialog(null);
                    if (e !== null) return setErr(errText(e));
                    heldSay(fill(t('held.removed_toast'), { n: String(dialog.units) }));
                    void reread();
                  })();
                }}
              >
                <Ico n="x" />
                {t('held.pay_remove')}
              </button>
            )}
            {data.sendHeldOrder !== undefined && (
              <button
                type="button"
                className="tk-btn tk-btn--lg tk-btn--primary"
                data-held-send
                {...off(dialog.busy === true || offline)}
                onClick={() => {
                  if (dialog.busy === true || offline) return;
                  const ids = heldOrders;
                  setDialog({ ...dialog, busy: true });
                  ownChangeAt.current = p.now();
                  // ⚠️ 05 v1.0.72 QA14-12: Send now fires them (02b SendHeldOrder), never silently (QA12-6): a toast says so
                  // ⚠️ 02b v1.0.52 DN-B61 (lead ruling 9 Dec): `at_pay` — the cashier's "now" fires the round at once (PAID)
                  void (async () => {
                    for (const order_id of ids) {
                      const r = await data.sendHeldOrder!({ order_id, at_pay: true });
                      if (!r.ok) {
                        setDialog(null);
                        return setErr(errText(r.error));
                      }
                    }
                    setDialog(null);
                    heldSay(fill(t('held.sent_toast'), { n: String(dialog.units) }));
                    void reread();
                  })();
                }}
              >
                <Ico n="check" />
                {t('held.pay_send')}
              </button>
            )}
          </div>
        </div>
      )}
      {dialog?.kind === 'declined' && (
        <div className="tk-dlg dk-dlg--700" role="dialog" aria-modal="true" data-desk-dlg>
          <h2>{dt('card.failed')}?</h2>
          <p>{dt('card.declined_q')}</p>
          <div className="tk-dlg__acts">
            <button
              type="button"
              className="tk-btn tk-btn--lg"
              onClick={() => {
                setDialog(null);
                setMethod(null);
                setCode('');
              }}
            >
              <Ico n="x" />
              {dt('card.failed')}
            </button>
            <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" data-safe onClick={() => setDialog(null)}>
              <Ico n="check" />
              {dt('card.code')}
            </button>
          </div>
        </div>
      )}
    </div>
    </WaitEndCtx.Provider>
  );
}

/** ⚠️ 05 v1.0.70 QA12-3: a give-back's bill as a Paid row when today's paid list does not hold it (an earlier day's
 *  bill): enough for the give-back panel, which reads the bill itself */
function giveBackRow(g: GiveBackView): DeskTodayRow {
  return {
    bill_id: g.bill_id,
    seating_id: null,
    order_id: null,
    state: 'paid',
    identifier: g.identifier,
    order_type: g.order_type as DeskTodayRow['order_type'],
    table_name: null,
    token: null,
    plate: null,
    customer_first_name: null,
    customer_name: null,
    phone_last4: null,
    opened_at: g.returned_at,
    closed_at: g.returned_at,
    total_minor: 0,
    paid_minor: 0,
    methods: [],
    invoices: [{ invoice_id: g.invoice_id, invoice_ref: g.invoice_ref, fiscal_number: null, split_no: 1 }],
    taken_by_name: null,
    reopen_count: 0,
    reprint_count: 0,
    returned_minor: g.refund_minor,
    net_minor: 0,
    not_received_minor: 0,
  } as DeskTodayRow;
}
