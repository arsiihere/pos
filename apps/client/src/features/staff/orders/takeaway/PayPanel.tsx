import { piece } from '../../../../i18n';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { HubError } from '../../../../api/hub-admin';
import { navigate } from '../../../../app/router';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { timeText } from '../../../alerts/labels';
import { Ico } from '../../../alerts/ui';
import { billingApi } from '../../../billing/api';
import { finalButtons, fiscalizeField, pickFinal, plainFinal, type FinalButton, type FinalOrderType } from '../../../billing/final-choice';
import { FinalBillLabel } from '../../../billing/FinalChoiceRow';
import { pendingOf, waitFinalPermit } from '../../../billing/final-permit';
import { useFinalChoice } from '../../../billing/useFinalChoice';
import { BILL_LIST_FRAMES } from '../../../billing/frames';
import { useLiveRefetch } from '../lists/OpenOrders';
import { activeModes, buyerIssue, duesOf, refusalText, type Mode } from '../../../billing/BillScreen';
import { BuyerSheet, type BuyerEntry, type BuyerIssue } from '../../../billing/BillSheets';
import type { BillView, BillViewSplit } from '../../../billing/contracts';
import { billMoney, parseMinor } from '../../../billing/money';
import { useShell } from '../../shell/hooks';
import { PopupLayer } from '../../shell/popup-layer';
import { MONEY_DIR, money } from '../money';
import './styles';
import { CARD_CODE_MAX, REFERENCE_MAX, cardCodeOk, referenceLength, typedCardCode, typedReference } from '../../../billing/reference';
import { dt } from '../../../desk/i18n';
import { followReceipt, methodName, receiptStateOf, receiptText, type ReceiptState } from '../../../desk/PayCol';
import { TkIco } from './icons';
import { CarriedDate } from './QueueRail';

// 02b-TK C3-1 (05 v1.0.34 §6.1, §6.9, §6.12, B12, B16; frames PayCash, PayCashShort, PayCard, PayDone, PayError,
// PayUrdu; MAPPING TK-D06): the takeaway pay panel over the cart (the menu and the queue stay live). The bill is the
// hub's (`GET /queries/bill?order_id=` of the order paid — the token's NEWEST order, 05 #44e); To pay is the open
// split's due at the picked mode's class (§3.5 (7): cash and card dues differ, the hub's numbers). Cash: the notes
// Exact / 4,000 / 5,000 / 10,000 or a typed amount (never pre-filled, M-6), the change it leaves or "Short by" in red
// (Paid off); card: the mode's reference when `reference_required`. Paid = `AddPayment` then `CloseSplit` with the
// total the payment answered (rule 7); the receipt prints as today (§3.16). Money commands are never queued (B12):
// offline the panel says so and offers no Paid; the order stays Due. A lost reply resends the same command_id
// (billing api, handbook §10), so Try again never takes the money twice.
// ⚠️ 05 v1.0.37 §6.9, §8 (owner 2026-11-28 QA-R2, R2-1; QA BUG-1 BLOCKER): every AddPayment carries the due the panel
// shows (`expected_due_minor`); the hub refuses a changed bill (BILL_DUE_CHANGED). While open the panel reads the bill
// again on every bill / order / table frame (the cash desk's frames) and on reconnect; when the due it shows changes it
// says "Bill changed — now Rs X" and clears Cash given and the reference, so a stale amount is never paid and no change
// is owed for it. BUG-6: a split bill is paid one open split at a time, "Split 1 of 2 · Rs 33 · Rs 34 more on this bill".
// SHIFT_NOT_OPEN is the AddPayment answer, not a pre-check (the hub decides on the signed-in person, so after Switch
// user it is always the new person's shift). ⚠️ 05 v1.0.40 DG-6 / 02b v1.0.35 DO-2: `no_shift` → "Open your shift to
// take money" with Open shift; `drawer_of_other` → "This drawer is {name}'s …"; nothing is booked either way.

export interface PayTarget {
  /** the order whose bill is paid; null while Send & pay is still sending it */
  order_id: string | null;
  /** the token as shown ("57"), or null */
  ident: string | null;
  /** the day of a carried token (08e QA P9-65); null or absent = a token of the open day */
  from_date?: string | null;
  name: string | null;
  promise_ms: number | null;
}

export interface PayPanelProps {
  target: PayTarget;
  /**
   * Pay later / close: the order stays Due. ⚠️ 02b-TK L-CLIENT-4 item 2 (03c v1.0.16 §8): `unpaid` = the panel closed
   * with the bill still open (anything but the paid "Next customer" state; a partly paid bill is still open)
   */
  onLater(close: { unpaid: boolean }): void;
  /** Next customer (after the bill closed) */
  onDone(): void;
  /** A completed first close of the whole bill, for the counter display. */
  onClosed?(payment: { kind: 'paid'; change_minor: number }, totalMinor: number): void;
  /** phone / portrait: over the whole screen (no cart column to cover) */
  fixed?: boolean;
  /** ⚠️ 05 v1.0.60 QA7-2 (R7-2): the method picked and the hub's due at it while this panel takes money (null = none) —
   *  the customer display shows exactly this */
  onPaying?(p: { mode: Mode; amount_minor: number } | null): void;
  /**
   * ⚠️ 12 v1.6 (QA R3-07, owner D-23 2026-12-21): a delivery that must pay first (a blacklisted number, R-2
   * `cod_blacklisted`): no "Pay later"; closing asks "Cancel this order?" — No stays, Yes runs `cancel` (the unpaid
   * cancel of the order). `cancel` answers null when the order is cancelled (the caller closes the panel), else the reason.
   */
  mustPay?: { cancel(): Promise<string | null> };
}

/**
 * ⚠️ 02b-TK L-CLIENT-6b item 6 (frames PayCash "Exact / 4,000 / 5,000 / 10,000"; QA: Rs 80 offered 4,000+): the quick
 * cash notes for an amount — the due rounded up to each note size (100, 500, 1,000, 5,000, 10,000), a size at least a
 * tenth of the due, above the due, three at most: Rs 80 → 100 / 500 / 1,000; Rs 3,650 → 4,000 / 5,000 / 10,000.
 * Major units.
 */
export function quickNotes(dueMajor: number): number[] {
  const out = new Set<number>();
  for (const step of [100, 500, 1_000, 5_000, 10_000]) {
    if (step * 10 < dueMajor) continue;
    const up = Math.ceil(dueMajor / step) * step;
    if (up > dueMajor) out.add(up);
  }
  return [...out].sort((a, b) => a - b).slice(0, 3);
}

/** "5000" / "5,000.5" as typed → shown with thousands separators ("5,000"), the decimals as typed. */
export function groupedTyped(text: string): string {
  const clean = text.replace(/[^\d.]/g, '');
  const [whole = '', ...rest] = clean.split('.');
  const grouped = whole.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return rest.length === 0 ? grouped : `${grouped}.${rest.join('')}`;
}

type Phase =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'form' }
  | { kind: 'busy' }
  /** AddPayment did not go through: nothing was charged (or, `offline`, the hub did not answer) */
  | { kind: 'not_paid'; text: string; offline: boolean; shift: boolean }
  /** the payment is in, CloseSplit was refused (or not answered): `expected` is the close to send again */
  | { kind: 'not_closed'; text: string; expected: number }
  | { kind: 'done'; total_minor: number; change_minor: number; receipt: boolean; job_id?: string | null; printer?: string | null };

/** The split this panel pays: the first open one. */
function openSplit(b: BillView): BillViewSplit | undefined {
  return b.splits.find((s) => s.state === 'open');
}

/** §3.5 (7) the due at a mode's class: the hub's dues where the view gives them, else the split's balance. */
function dueAt(split: BillViewSplit, mode: Mode): number {
  // ⚠️ 05 v1.0.37 §6.1: the view's own dues (the hub's numbers, the ones AddPayment checks)
  const dues = split.dues ?? duesOf(split, null);
  if (dues === null) return Math.max(0, split.balance_minor);
  return mode.payment_class === 'cash' ? dues.cash_due_minor : dues.card_due_minor;
}

/**
 * ⚠️ 02b v1.0.31 QK-9a (owner 2026-11-28 QA-R3): the pay panel's shift button opens My shift with `back` = the screen
 * the panel is on (its hash path, no query), so Open shift returns there, as the shell banner's does (QK-9).
 */
export function shiftBackRoute(hash: string = window.location.hash): string {
  const path = hash.replace(/^#/, '').split('?')[0] ?? '';
  return /^\/[a-z0-9/_-]+$/i.test(path) && path !== '/shift' ? `/shift?back=${encodeURIComponent(path)}` : '/shift';
}

/**
 * ⚠️ 05 v1.0.81 QA21-16: "Open my shift" from the pay panel returns to THAT token's payment, never an empty new
 * takeaway: the panel's target is kept here (memory, this tab; the hash route change keeps it) when its shift button
 * is tapped, and the order screen it returns to (the same path, within RESUME_PAY_MS) takes it once and opens the panel.
 */
export const RESUME_PAY_MS = 15 * 60_000;
let resumePay: { target: PayTarget; path: string; at: number } | null = null;
const hashPath = (hash: string = window.location.hash): string => hash.replace(/^#/, '').split('?')[0] ?? '';
export function keepPayForShift(target: PayTarget, now: number = Date.now()): void {
  resumePay = target.order_id === null ? null : { target, path: hashPath(), at: now };
}
export function takeResumePay(now: number = Date.now()): PayTarget | null {
  const r = resumePay;
  if (r === null || r.path !== hashPath()) return null;
  resumePay = null;
  return now - r.at <= RESUME_PAY_MS ? r.target : null;
}

export function PayPanel({ target, onLater, onDone, onClosed, fixed, onPaying, mustPay }: PayPanelProps) {
  const shell = useShell();
  const api = useMemo(() => billingApi(shell.api), [shell.api]);
  // ⚠️ 05 v1.0.101 FB-8 / v1.0.103 FB-12: "Final with {AUTHORITY}" / "Final bill"; `chosen` is the button the close sends
  // read once the order is in (never while it is still being sent, C3-1), before the bill's read
  const choiceApi = useMemo(() => (target.order_id === null ? null : api), [target.order_id === null, api]);
  const finalChoice = useFinalChoice(choiceApi);
  const chosen = useRef<FinalButton | null>(null);
  // ⚠️ 05 v1.0.103 FB-13 (1): the Final bill wait stops when the panel goes
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const modes = useSyncExternalStore(shell.config.subscribe, () => activeModes(shell.config.snapshot()));
  const [bill, setBill] = useState<BillView | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [modeId, setModeId] = useState<string | null>(null);
  const [tendered, setTendered] = useState('');
  const [reference, setReference] = useState('');
  // ⚠️ 05 v1.0.60 QA7-25: a refused character in the card code box ("Only letters and digits")
  const [codeJunk, setCodeJunk] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  // ⚠️ 05 v1.0.40 DG-8 (owner 2026-11-29 DESK-QA, B4): the hub asked to confirm this tender (TENDER_CONFIRM_REQUIRED)
  const [confirmTender, setConfirmTender] = useState<{ tendered_minor: number; change_minor: number } | null>(null);
  const busy = useRef(false);
  const orderId = target.order_id;
  // ⚠️ 05 v1.0.114 BD-1: the buyer's details are asked before the money, as at the Cash desk. What was typed is held in
  // memory for one close of this bill only (B19: never stored, logged or shown again)
  const [askBuyer, setAskBuyer] = useState<{ error: BuyerIssue | null; accepted: string[] | null } | null>(null);
  const buyer = useRef<BuyerEntry | null>(null);
  const [buyerIn, setBuyerIn] = useState(false);
  const holdBuyer = useCallback((entry: BuyerEntry | null) => {
    buyer.current = entry;
    setBuyerIn(entry !== null);
  }, []);
  const closeBuyer = useCallback(() => setAskBuyer(null), []);

  const request = useRef(0);
  const load = useCallback(async (): Promise<BillView | null> => {
    if (orderId === null) return null;
    const mine = ++request.current;
    const answer = await api.bill({ order_id: orderId });
    if (mine !== request.current) return null;
    if (!answer.ok) {
      setPhase((p) => (p.kind === 'loading' ? { kind: 'failed' } : p));
      return null;
    }
    setBill(answer.data);
    setPhase((p) => (p.kind === 'loading' || p.kind === 'failed' ? { kind: 'form' } : p));
    return answer.data;
  }, [api, orderId]);
  useEffect(() => {
    void load();
  }, [load]);

  useLiveRefetch(shell.live, () => void load(), BILL_LIST_FRAMES);

  const needsBuyer = bill !== null && bill.state !== 'closed' && bill.buyer?.required === true && !bill.buyer.waived;
  useEffect(() => {
    if (bill !== null && !needsBuyer) holdBuyer(null);
  }, [bill, needsBuyer, holdBuyer]);
  const openBuyer = (error: BuyerIssue | null = null, accepted: string[] | null = null) => {
    holdBuyer(null); // "Change" starts from an empty form
    setAskBuyer({ error, accepted });
  };

  // ⚠️ 05 v1.0.70 QA12-2 (R11-2 / R10-2): the done screen's receipt line ends in the printer's answer — "Printed on X"
  // or "Not printed · X" (then Printed once the printer is back) — by THE receipt follow (desk = takeaway); never a
  // fixed "Receipt is printing"
  const [receiptSt, setReceiptSt] = useState<ReceiptState | null>(null);
  const doneJob = phase.kind === 'done' && phase.receipt ? (phase.job_id ?? null) : null;
  useEffect(() => {
    if (doneJob === null || orderId === null) return;
    setReceiptSt(null);
    return followReceipt(
      shell.live,
      doneJob,
      async () => {
        const b = await api.bill({ order_id: orderId });
        return b.ok ? receiptStateOf(b.data.prints.filter((x) => x.job_id === doneJob)) : null;
      },
      setReceiptSt,
    );
  }, [doneJob, orderId, api, shell.live]);

  const mode = modes.find((m) => m.mode_id === modeId) ?? modes[0] ?? null;
  const split = bill === null ? undefined : openSplit(bill);
  const exponent = bill?.currency.exponent ?? 2;
  const due = split === undefined || mode === null ? null : dueAt(split, mode);
  // R2-1: the due the cashier is looking at, per split and mode; a change that is not this panel's own payment says so
  const seen = useRef<{ key: string; due: number } | null>(null);
  const ownChange = useRef(false);
  useEffect(() => {
    if (split === undefined || mode === null || due === null) return;
    const key = `${split.split_no} ${mode.mode_id}`;
    const was = seen.current;
    seen.current = { key, due };
    if (ownChange.current) {
      ownChange.current = false;
      return;
    }
    if (was === null || was.key !== key || was.due === due) return;
    setBanner(fill(t('p.bill_changed'), { amount: money(due) }));
    setTendered('');
    setReference('');
    setCodeJunk(false);
  }, [split, mode, due]);
  // ⚠️ 05 v1.0.60 QA7-2 (R7-2): the display follows this panel's live bill read — the method and its due, else nothing
  // ⚠️ 05 v1.0.61 QA8-15 (R8-15): only a PICKED method (`modeId`), never the first mode shown by default
  // ⚠️ 05 v1.0.67 SM-3 (system map B2.7): the method shown by default counts as picked once the cashier works its money
  // box (Exact, a note, a typed amount or a card code) — cash paid without tapping "Cash" reaches the display too
  const picked = modeId !== null || tendered !== '' || reference !== '';
  const payingNow = (phase.kind === 'form' || phase.kind === 'busy') && picked && mode !== null && due !== null && due > 0 ? `${mode.mode_id}\u0000${due}` : null;
  const onPayingRef = useRef(onPaying);
  onPayingRef.current = onPaying;
  useEffect(() => {
    onPayingRef.current?.(payingNow === null || mode === null || due === null ? null : { mode, amount_minor: due });
  }, [payingNow]);
  useEffect(() => () => onPayingRef.current?.(null), []);
  const others = bill === null || split === undefined ? 0 : bill.splits.filter((s) => s.state === 'open' && s.split_no !== split.split_no).reduce((n, s) => n + Math.max(0, s.balance_minor), 0);
  const cash = mode?.payment_class === 'cash';
  const tenderedMinor = tendered.trim() === '' ? null : parseMinor(tendered, exponent);
  const short = cash && due !== null && tenderedMinor !== null && tenderedMinor < due ? due - tenderedMinor : null;
  const change = cash && due !== null && tenderedMinor !== null && tenderedMinor > due ? tenderedMinor - due : null;
  const online = shell.online;
  // ⚠️ 05 v1.0.81 QA21-17: Send & pay › Cash opens with "Customer gave" ready for typing (as on the cash desk), never
  // waiting for a tap; again on a switch back to Cash — whatever the tab was doing before (a background tab included)
  const givenRef = useRef<HTMLInputElement | null>(null);
  const givenOpen = phase.kind === 'form' && askBuyer === null && online && cash && due !== null && due > 0;
  useEffect(() => {
    if (givenOpen) givenRef.current?.focus({ preventScroll: true });
  }, [givenOpen, mode?.mode_id]);
  const ready =
    phase.kind === 'form' &&
    online &&
    split !== undefined &&
    mode !== null &&
    due !== null &&
    (due === 0 ||
      (cash
        ? tenderedMinor !== null && tenderedMinor >= due
        : mode.kind === 'card'
          ? cardCodeOk(mode as { reference_pattern?: string | null }, reference) // ⚠️ 05 v1.0.60 QA7-25: the desk's code
          : !mode.reference_required || reference.trim() !== ''));
  const billRef = { order_id: orderId ?? '' };
  const finals = finalButtons(finalChoice, ((bill?.order_type as string | undefined) ?? 'takeaway') as FinalOrderType, [...(split?.payments ?? []).filter((x) => x.direction === 'in').map((x) => x.mode_id), ...(mode === null ? [] : [mode.mode_id])]);
  const ctxOf = (b: BillView, s: BillViewSplit) => ({ bill: b, split: s, dues: duesOf(s, null), mode, modes, direction: 'in' as const, utcOffsetMs: shell.clock.utcOffsetMs });
  const textOf = (e: HubError, b: BillView, s: BillViewSplit) => {
    if (e.kind === 'api' && e.code === 'BUSINESS_DAY_NOT_OPEN') return t('p.err_day');
    return refusalText(e, ctxOf(b, s));
  };

  const close = async (b: BillView, s: BillViewSplit, expected: number, report?: PayPanelProps['onClosed'], approval_alert_id?: string): Promise<void> => {
    const answer = await api.closeSplit({ bill_ref: billRef, split_no: s.split_no, expected_total_minor: expected, ...(buyer.current === null ? {} : { buyer: buyer.current }), ...fiscalizeField(chosen.current), ...(approval_alert_id === undefined ? {} : { approval_alert_id }) });
    // ⚠️ 05 v1.0.103 FB-13 (1): "Final bill" asked a manager — the payment is in; wait, then close once with the permit
    const asked = answer.ok ? pendingOf(answer.data) : null;
    if (asked !== null) {
      setBanner(t('billing.final.asked'));
      const outcome = await waitFinalPermit({ alert_id: asked, readState: (id) => api.finalPermitState(id), alive: () => alive.current });
      if (outcome === 'approved') {
        setBanner(null);
        return close(b, s, expected, report, asked);
      }
      if (outcome === 'refused') setPhase({ kind: 'not_closed', text: t('billing.final.refused'), expected });
      return;
    }
    if (answer.ok || answer.error.kind !== 'network') holdBuyer(null); // B19: only a lost answer keeps it, for the same close
    if (!answer.ok) {
      const e = answer.error;
      if (e.kind === 'api' && (e.code === 'BILL_TOTAL_CHANGED' || e.code === 'BILL_BALANCE_DUE')) {
        // rule 7: read again and show the new total; never close by itself (the payment is in, the rest is due)
        setBanner(
          e.code === 'BILL_TOTAL_CHANGED'
            ? fill(t('billing.total_changed'), { amount: typeof e.details['total_minor'] === 'number' ? billText(e.details['total_minor'], b) : '' })
            : textOf(e, b, s),
        );
        // the close's own banner says what changed (never replaced by "Bill changed")
        ownChange.current = true;
        await load();
        setPhase({ kind: 'form' });
        return;
      }
      setPhase({ kind: 'not_closed', text: e.kind === 'network' ? t('p.offline') : textOf(e, b, s), expected });
      if (e.kind === 'api') {
        ownChange.current = true;
        void load();
        const listed = e.details['accepted_types'];
        if (e.code === 'BUYER_ID_REQUIRED' || buyerIssue(e) !== null) openBuyer(buyerIssue(e), Array.isArray(listed) && listed.every((x) => typeof x === 'string') ? (listed as string[]) : null);
      }
      return;
    }
    const r = answer.data;
    if ('pending' in r) return; // handled above (FB-13)
    if ('empty' in r) {
      setPhase({ kind: 'done', total_minor: 0, change_minor: 0, receipt: false });
      report?.({ kind: 'paid', change_minor: 0 }, 0);
      return;
    }
    if (r.bill_state !== 'closed') {
      // another split of this bill is still open (a split bill): the panel goes on with it
      ownChange.current = true;
      setTendered('');
      await load();
      setPhase({ kind: 'form' });
      return;
    }
    setPhase({ kind: 'done', total_minor: r.total_minor, change_minor: r.change_minor, receipt: r.receipt.job_id !== null, job_id: r.receipt.job_id, printer: r.receipt.printer_name });
    report?.({ kind: 'paid', change_minor: r.change_minor }, r.total_minor);
  };

  const pay = async (confirmed = false, button?: FinalButton) => {
    if (!ready || busy.current || bill === null || split === undefined || mode === null || due === null) return;
    // FB-12: a tapped button, or Enter's primary; a tender confirmation keeps the one chosen; a greyed one does nothing
    const b = button ?? (confirmed ? chosen.current : pickFinal(finals, null)) ?? null;
    if (b !== null && b.disabled_reason !== null) return;
    if (needsBuyer && buyer.current === null) return openBuyer(); // BD-1: before any money
    chosen.current = b;
    busy.current = true;
    setBanner(null);
    setPhase({ kind: 'busy' });
    try {
      let expected = split.totals.as_paid.total_minor;
      if (due > 0) {
        const answer = await api.addPayment({
          bill_ref: billRef,
          split_no: split.split_no,
          mode_id: mode.mode_id,
          direction: 'in',
          amount_minor: due,
          expected_due_minor: due,
          ...(cash ? { tendered_minor: tenderedMinor! } : {}),
          ...(!cash && reference.trim() !== '' ? { reference: reference.trim() } : {}),
          ...(confirmed ? { tender_confirmed: true as const } : {}),
        });
        if (!answer.ok) {
          const e = answer.error;
          // 00 command pipeline: the first send was applied (its reply lost) and the resend differs — the payment may be in
          const reused = e.kind === 'api' && e.code === 'VALIDATION_FAILED' && Array.isArray(e.details['issues']) && (e.details['issues'] as Array<{ path?: unknown }>).some((i) => i.path === 'command_id');
          if (reused) {
            setBanner(t('pad.maybe_in'));
            await load();
            setPhase({ kind: 'form' });
            return;
          }
          if (e.kind === 'api' && e.code === 'TENDER_CONFIRM_REQUIRED' && typeof e.details['change_minor'] === 'number' && tenderedMinor !== null) {
            // DG-8: nothing was taken; ask, and send again only on Yes
            setConfirmTender({ tendered_minor: tenderedMinor, change_minor: e.details['change_minor'] });
            setPhase({ kind: 'form' });
            return;
          }
          if (e.kind === 'api' && e.code === 'BILL_DUE_CHANGED') {
            // R2-1: nothing was taken; the new amount is shown and the tendered amount cleared — never paid by itself
            const now = e.details['due_minor'];
            ownChange.current = true;
            setTendered('');
            setReference('');
            setCodeJunk(false);
            setBanner(fill(t('p.bill_changed'), { amount: typeof now === 'number' ? money(now) : '' }));
            await load();
            setPhase({ kind: 'form' });
            return;
          }
          const shift = e.kind === 'api' && e.code === 'SHIFT_NOT_OPEN' && e.details['reason'] === 'no_shift' && shell.permissions.allowed('manage-own-shift');
          setPhase({ kind: 'not_paid', text: e.kind === 'network' ? t('p.offline') : textOf(e, bill, split), offline: e.kind === 'network', shift });
          // a refusal means the screen was stale (a due, the split's state): read the bill again
          if (e.kind === 'api') {
            ownChange.current = true;
            void load();
          }
          return;
        }
        // B30: the reference is not kept once sent
        setReference('');
        setCodeJunk(false);
        if (answer.data.balance_minor > 0) {
          ownChange.current = true;
          setTendered('');
          await load();
          setPhase({ kind: 'form' });
          return;
        }
        expected = answer.data.totals?.as_paid?.total_minor ?? expected;
      }
      await close(bill, split, expected, onClosed);
    } finally {
      busy.current = false;
    }
  };

  const retryClose = async (expected: number) => {
    if (busy.current || bill === null || split === undefined) return;
    if (needsBuyer && buyer.current === null) return openBuyer();
    busy.current = true;
    setPhase({ kind: 'busy' });
    try {
      await close(bill, split, expected);
    } finally {
      busy.current = false;
    }
  };

  // Enter = Paid on the pad, Next customer when paid (frames PayCash, PayDone; a focused button takes its own Enter)
  const keys = useRef({ pay, onDone, phase, ready, form: askBuyer !== null });
  keys.current = { pay, onDone, phase, ready, form: askBuyer !== null };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.target instanceof HTMLTextAreaElement) return;
      // a tapped note or mode keeps the focus: its Enter is Paid ("Exact ⏎", TAPS row 1); any other button its own
      if (e.target instanceof HTMLButtonElement && e.target.closest('.tk-notes, .tk-modes') === null) return;
      const k = keys.current;
      if (k.form) return; // the buyer form is over the panel
      if (k.phase.kind === 'done') {
        e.preventDefault();
        k.onDone();
      } else if (k.ready) {
        e.preventDefault();
        void k.pay();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const pickMode = (m: Mode) => {
    setModeId(m.mode_id);
    setTendered('');
    setReference('');
    setCodeJunk(false);
  };
  const sub = [target.name, target.promise_ms === null ? null : `${t('t.sent')} ${piece(timeText(target.promise_ms, shell.clock.utcOffsetMs))}`].filter((x) => x !== null).join(' · ');

  // ⚠️ 12 v1.6 (QA R3-07, D-23): the must-pay-first close asks first; no money in flight or taken (busy / not_closed: the
  // close is the old one), and only once the order is in (while it is sent there is nothing to cancel yet)
  const [asking, setAsking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelErr, setCancelErr] = useState<string | null>(null);
  const asksFirst = mustPay !== undefined && phase.kind !== 'done' && phase.kind !== 'not_closed';
  const shut = () => {
    if (!asksFirst) return onLater({ unpaid: phase.kind !== 'done' });
    if (orderId === null || phase.kind === 'busy') return;
    setCancelErr(null);
    setAsking(true);
  };
  const cancelOrder = async () => {
    if (mustPay === undefined || cancelling) return;
    setCancelling(true);
    try {
      const why = await mustPay.cancel();
      if (!alive.current) return;
      setAsking(false);
      if (why !== null) setCancelErr(fill(t('p.cancel_err'), { why }));
    } finally {
      if (alive.current) setCancelling(false);
    }
  };
  const head = (
    <div className="tk-pay__h">
      {target.ident !== null && (
        <span className="tk-tok" dir="ltr">
          {target.ident}
        </span>
      )}
      <div className="grow">
        <b className="tk-pay__t">{t('p.title')}</b>
        {target.ident !== null && target.from_date != null && <CarriedDate q={{ token: Number(target.ident), from_date: target.from_date }} />}
        {sub !== '' && <div className="muted">{sub}</div>}
      </div>
      {!(asksFirst && (orderId === null || phase.kind === 'busy')) && (
        <button type="button" className="tk-x" aria-label={t('common.close')} onClick={shut}>
          <Ico name="x" />
        </button>
      )}
    </div>
  );

  if (phase.kind === 'done')
    return (
      <section className={fixed === true ? 'tk-paypanel tk-paypanel--fixed' : 'tk-paypanel'} role="dialog" aria-label={t('p.title')}>
        {head}
        <div className="tk-empty tk-pay__done" role="status">
          <div className="tk-empty__ic tk-empty__ic--ok">
            <Ico name="check" />
          </div>
          <b>
            {t('p.paid_t')} · <span dir={MONEY_DIR}>{money(phase.total_minor)}</span>
          </b>
          {phase.change_minor > 0 && (
            <div className="tk-change tk-change--block">
              <span>{t('p.change_big')}</span>
              <span className="money" dir={MONEY_DIR}>
                {money(phase.change_minor)}
              </span>
            </div>
          )}
          <p className="tk-pay__receipt" data-receipt-state={phase.receipt ? (receiptSt?.state ?? 'ok') : 'none'}>
            {phase.receipt && <TkIco name="printer" />}
            {phase.receipt ? receiptText(receiptSt ?? { state: 'ok', printer: phase.printer ?? null }) : t('billing.no_printer')}
          </p>
        </div>
        <div className="tk-foot">
          <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--primary" onClick={onDone}>
            {t('p.next')} <span className="tk-kbd" dir="ltr">Enter</span>
          </button>
        </div>
      </section>
    );

  const later =
    mustPay !== undefined ? null : (
      <button type="button" className="tk-btn tk-btn--lg" onClick={() => onLater({ unpaid: true })}>
        {t('p.later')}
      </button>
    );
  if (asking)
    return (
      <section className={fixed === true ? 'tk-paypanel tk-paypanel--fixed' : 'tk-paypanel'} role="dialog" aria-label={t('p.title')}>
        {head}
        <div className="tk-pay__b">
          <div className="tk-pay__err" role="alertdialog" aria-labelledby="tk-pay-cancel-q">
            <h2 id="tk-pay-cancel-q">
              <Ico name="warn" /> {t('p.cancel_q')}
            </h2>
            <p>{t('p.cancel_sub')}</p>
          </div>
        </div>
        <div className="tk-foot">
          <div className="tk-acts">
            <button type="button" className="tk-btn tk-btn--lg" disabled={cancelling} onClick={() => setAsking(false)}>
              {t('p.cancel_no')}
            </button>
            <button type="button" className="tk-btn tk-btn--xl tk-btn--danger" disabled={cancelling} onClick={() => void cancelOrder()}>
              {t('p.cancel_yes')}
            </button>
          </div>
        </div>
      </section>
    );
  let body: ReactNode;
  let primary: ReactNode = null;
  if (orderId === null) body = <p className="tk-hint tk-pay__pad">{t('send.sending')}</p>;
  else if (phase.kind === 'loading') body = <p className="tk-hint tk-pay__pad">{t('common.loading')}</p>;
  else if (phase.kind === 'failed') {
    body = (
      <div className="tk-msg tk-msg--danger tk-pay__pad" role="alert">
        <Ico name="warn" />
        <span>{t('billing.bill.load_failed')}</span>
      </div>
    );
    primary = (
      <button type="button" className="tk-btn tk-btn--xl tk-btn--primary" onClick={() => void load()}>
        {t('q.retry')}
      </button>
    );
  } else if (phase.kind === 'not_paid' || phase.kind === 'not_closed') {
    const paid = phase.kind === 'not_closed';
    body = (
      <div className="tk-pay__err" role="alert">
        <h2>
          <Ico name="warn" /> {t(paid ? 'p.close_err' : 'p.err')}
        </h2>
        <p>{paid ? t('p.close_err_sub') : phase.offline ? null : `${t('p.err_sub')} ${t('p.err_kitchen')}`}</p>
        <p className="tk-pay__why">{phase.text}</p>
        {phase.kind === 'not_paid' && phase.shift && (
          <button
            type="button"
            className="tk-btn"
            onClick={() => {
              keepPayForShift({ ...target, order_id: orderId }); // ⚠️ 05 v1.0.81 QA21-16
              navigate(shiftBackRoute());
            }}
          >
            {t('billing.shift.nav')}
          </button>
        )}
        {paid && (
          <button type="button" className="tk-btn" onClick={() => navigate(`/bill?order_id=${encodeURIComponent(orderId)}`)}>
            {t('p.open_bill')}
          </button>
        )}
      </div>
    );
    primary = (
      <button
        type="button"
        className="tk-btn tk-btn--xl tk-btn--primary"
        onClick={() => {
          if (phase.kind === 'not_closed') void retryClose(phase.expected);
          else if (phase.offline) {
            setPhase({ kind: 'form' });
            // the same payment again: the billing api resends the kept command_id (never a second payment)
            setTimeout(() => void keys.current.pay(), 0);
          } else setPhase({ kind: 'form' });
        }}
      >
        {t('q.retry')}
      </button>
    );
  } else if (split === undefined || mode === null || due === null) {
    body = <p className="tk-hint tk-pay__pad">{t('billing.closed_empty')}</p>;
  } else {
    const noteMinor = (major: number) => major * 10 ** exponent;
    body = (
      <>
        <div className="tk-pay__due">
          <span>{t('p.due')}</span>
          <span className="money" dir={MONEY_DIR}>
            {money(due)}
          </span>
        </div>
        {bill !== null && bill.splits.length > 1 && (
          // BUG-6 (05 v1.0.37 §8): which split this is and what else the bill still asks
          <div className="tk-hint tk-pay__pad tk-pay__split">
            {[
              fill(t('p.split_of'), { k: String(split.split_no), n: String(bill.splits.length) }),
              money(due),
              ...(others > 0 ? [fill(t('p.split_more'), { amount: money(others) })] : []),
            ].join(' · ')}
          </div>
        )}
        {banner !== null && (
          <div className="tk-msg tk-pay__pad" role="status">
            <Ico name="info" />
            <span>{banner}</span>
          </div>
        )}
        {bill !== null && bill.buyer?.required === true && (
          <div className={`tk-msg tk-pay__pad${bill.buyer.waived ? ' tk-msg--info' : ''}`} role="status" data-buyer={bill.buyer.waived ? 'waived' : buyerIn ? 'added' : 'needed'}>
            <Ico name={buyerIn ? 'check' : 'info'} />
            <span className="grow">
              {bill.buyer.waived ? t('billing.buyer.waived') : buyerIn ? t('billing.buyer.added') : fill(t('billing.buyer.needed'), { threshold: bill.buyer.threshold_minor === null ? '' : money(bill.buyer.threshold_minor) })}
            </span>
            {!bill.buyer.waived && online && (
              <button type="button" className="tk-btn" onClick={() => openBuyer()}>
                {t(buyerIn ? 'billing.buyer.change' : 'billing.buyer.add')}
              </button>
            )}
          </div>
        )}
        <div className="tk-modes">
          {modes.map((m) => (
            <button key={m.mode_id} type="button" className={m.mode_id === mode.mode_id ? 'tk-mode is-sel' : 'tk-mode'} aria-pressed={m.mode_id === mode.mode_id} onClick={() => pickMode(m)}>
              {/* frame PayCash: an icon on each way to pay */}
              <TkIco name={m.payment_class === 'cash' ? 'cash' : m.kind === 'wallet' || /qr|raast/i.test(m.name) ? 'qr' : 'card'} />
              {/* ⚠️ 05 v1.0.79 QA18-7: the cash desk's method name — Cash / Card / Bank in the reader's language, the bank as named */}
              <bdi>{methodName(m as Mode & { wallet?: string | null })}</bdi>
            </button>
          ))}
        </div>
        {!online ? (
          <div className="tk-msg tk-pay__pad" role="alert">
            <Ico name="warn" />
            <span>{t('p.offline')}</span>
          </div>
        ) : cash ? (
          due > 0 && (
            <>
              <div className="tk-sec tk-pay__sec">{t('p.given')}</div>
              <div className="tk-notes">
                <button type="button" className={tenderedMinor === due ? 'is-sel' : ''} onClick={() => setTendered(plain(due, exponent))}>
                  {t('p.exact')}
                  <small dir={MONEY_DIR}>{money(due)}</small>
                </button>
                {quickNotes(Math.ceil(due / 10 ** exponent)).map((n) => (
                  <button key={n} type="button" className={tenderedMinor === noteMinor(n) && tenderedMinor !== due ? 'is-sel' : ''} onClick={() => setTendered(String(n))}>
                    <span dir={MONEY_DIR}>{money(noteMinor(n))}</span>
                  </button>
                ))}
              </div>
              <label className="tk-tendered">
                <span>{t('p.given')}</span>
                <span className="tk-tendered__v" dir={MONEY_DIR}>
                  <span aria-hidden="true">Rs</span>
                  <input ref={givenRef} data-given className="money" inputMode="decimal" dir={MONEY_DIR} autoComplete="off" value={groupedTyped(tendered)} onChange={(e) => setTendered(e.currentTarget.value.replace(/,/g, ''))} />
                </span>
              </label>
              {short !== null && (
                <div className="tk-change tk-change--short" role="alert">
                  <span>{t('p.short')}</span>
                  <span className="money" dir={MONEY_DIR}>
                    {money(short)}
                  </span>
                </div>
              )}
              {confirmTender !== null && confirmTender.tendered_minor === tenderedMinor && (
                <div className="tk-msg" role="alert">
                  <Ico name="warn" />
                  <span>{fill(t('pad.tender_confirm'), { tendered: money(confirmTender.tendered_minor), amount: money(due), change: money(confirmTender.change_minor) })}</span>
                  <button type="button" className="tk-btn" onClick={() => setConfirmTender(null)}>
                    {t('pad.tender_fix')}
                  </button>
                  <button type="button" className="tk-btn tk-btn--ok" onClick={() => void pay(true)}>
                    {t('pad.tender_yes')}
                  </button>
                </div>
              )}
              {change !== null && (
                <div className="tk-change">
                  <span>{t('p.change')}</span>
                  <span className="money" dir={MONEY_DIR}>
                    {money(change)}
                  </span>
                </div>
              )}
            </>
          )
        ) : (
          <div className="tk-qrbox tk-qrbox--start">
            {/* ⚠️ 05 v1.0.67 SM-8 (system map B2.4): a wallet asks for ITS payment and reference — never "Card approved?" */}
            <b>{t(mode.kind === 'card' ? 'p.machine' : 'p.wallet_ok')}</b>
            {/* frame PayCard: where the card is taken */}
            <small className="tk-pay__hint">{t(mode.kind === 'card' ? 'p.card_hint' : 'p.wallet_hint')}</small>
            {mode.kind === 'card' ? (
              // ⚠️ 05 v1.0.60 QA7-25 (R7-25): the same 6-character approval code as the desk (frame PayCard "card.code")
              <label className="tk-field">
                <span>{dt('card.code')}</span>
                <input
                  className="tk-input"
                  dir="ltr"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={CARD_CODE_MAX}
                  value={reference}
                  onChange={(e) => {
                    const v = typedCardCode(e.currentTarget.value);
                    setCodeJunk(v === null);
                    if (v !== null) setReference(v);
                  }}
                />
                <small className="tk-pay__hint">{codeJunk ? t('billing.desk.only_alnum') : dt('card.code_hint')}</small>
              </label>
            ) : (mode.reference_required || mode.kind === 'static_qr') && (
              <label className="tk-field">
                <span>{t(mode.kind === 'static_qr' ? 'p.wallet_ref' : 'p.ref')}</span>
                <input className="tk-input" dir="ltr" autoComplete="off" maxLength={REFERENCE_MAX} value={reference} onChange={(e) => setReference(typedReference(e.currentTarget.value))} />
                {/* QA BUG-27: the limit is visible; leading spaces dropped as typed, sent trimmed */}
                <span className="cntr num">{fill(t('note.count'), { n: String(referenceLength(reference)), max: String(REFERENCE_MAX) })}</span>
              </label>
            )}
          </div>
        )}
      </>
    );
    if (online)
      primary = (
        <div className="tk-final" data-testid="final-buttons">
          {finals.map((b) => (
            <button
              key={String(b.fiscalize)}
              type="button"
              className={b.primary ? 'tk-btn tk-btn--xl tk-btn--ok' : 'tk-btn tk-btn--xl'}
              aria-disabled={!ready || b.disabled_reason !== null}
              title={b.disabled_reason ?? undefined}
              onClick={() => void pay(false, b)}
            >
              {b.primary && <TkIco name="check" />}
              {/* ⚠️ 05 FB-8 (owner D-12 2026-12-21; QA R3-16): no adapter → "Final bill", "print receipt" small */}
              <span className="tk-pay__go">{plainFinal(finals) ? <FinalBillLabel main={t('p.done')} sub={t('p.done_sub')} /> : b.label}</span>
              {b.primary && (
                <>
                  {' '}
                  <span className="tk-kbd" dir="ltr">Enter</span>
                </>
              )}
              {b.disabled_reason !== null && <small className="tk-final__why">{b.disabled_reason}</small>}
            </button>
          ))}
        </div>
      );
  }
  if (phase.kind === 'busy' && split !== undefined)
    primary = (
      <button type="button" className="tk-btn tk-btn--xl tk-btn--ok" aria-disabled="true">
        {t('p.done')}
      </button>
    );

  return (
    <section className={fixed === true ? 'tk-paypanel tk-paypanel--fixed' : 'tk-paypanel'} role="dialog" aria-label={t('p.title')}>
      {head}
      {cancelErr !== null && (
        <div className="tk-msg tk-msg--danger tk-pay__pad" role="alert">
          <Ico name="warn" />
          <span>{cancelErr}</span>
        </div>
      )}
      <div className="tk-pay__b">{body}</div>
      <div className="tk-foot">
        <div className={primary === null ? 'tk-acts tk-acts--one' : 'tk-acts'}>
          {later}
          {primary}
        </div>
      </div>
      {askBuyer !== null && bill !== null && (
        <PopupLayer>
          <BuyerSheet
            key={askBuyer.error ?? 'new'}
            bill={bill}
            orderId={orderId}
            error={askBuyer.error}
            accepted={askBuyer.accepted}
            onUse={(entry) => {
              holdBuyer(entry);
              setAskBuyer(null);
            }}
            onWaived={(r) => {
              if (r !== 'pending') setAskBuyer(null);
              void load();
            }}
            onClose={closeBuyer}
          />
        </PopupLayer>
      )}
    </section>
  );
}

/** A minor amount as typed text in major units ("3650", "3650.5"), for the tendered field. */
function plain(minor: number, exponent: number): string {
  if (exponent === 0) return String(minor);
  const whole = Math.floor(minor / 10 ** exponent);
  const frac = String(minor % 10 ** exponent).padStart(exponent, '0').replace(/0+$/, '');
  return frac === '' ? String(whole) : `${whole}.${frac}`;
}

/** An amount in the bill's own currency format (the billing texts' "Rs 3,850.00"). */
function billText(minor: number, b: BillView): string {
  return billMoney(minor, b.currency.code);
}
