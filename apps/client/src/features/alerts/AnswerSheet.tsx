import { shareWords } from '../../i18n/line-qty';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import type { AlertView, DoorReturnNow } from '@pos/events';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { lateNow } from './kitchen-line';
import { createPinPad, type AnswerInput, type AnswerOutcome, type AnswerSender, type DecisionValues, type HubLink } from './answer';
import { alertText, cardAmountText, closedText, inPersonTitle, lateDishText, reasonText, timeText, titleText, waitingText } from './labels';
import { PinStep, type OpenerTap, type PinError } from './PinStep';
import { usePadKeys } from './pad-keys';
import { VoidFacts } from '../voids/VoidFacts';
import { day } from '../suppliers/format';
import { DOOR_RETURN, DoorReturnFacts, doorOrder, mayApprove, useDoorReturn, whoseValues, type CashWhose } from './DoorReturnCard';
import { GiveBackMethod, RequestFactsLine } from './request-facts';
import { CloseX, Dialog, FamilyPill, FromLine, Ico, Msg, Ring, Tag, Tags, amountText, tableOf, toneOf, type RowLike } from './ui';
import { billLabel } from '../../i18n/token-label';

// 01d §8.1, §6.2 (D01–D03, B02–B04; frames Answer, AnswerAccept, AnswerDone, AnswerPortrait, AnswerKiosk,
// Pin*, AnswerReadOnly, AnswerInformed, AnswerOffline, AnswerOwn, AnswerTaken).
// Money kinds (needs_pin 'always') answer through the PIN step; accept kinds are one tap (method session).
// 05a §8 (D-2): no "Approve here" (in-person answering is removed); on an `everyone` device a money card shows
// "Approve on a listed device" and no button (the hub refuses it, §3.9 rule 2). The PIN stays in the pad (answer.ts) and is
// cleared after every response. After success a short "Approved" / "Rejected", then the sheet closes; this seat
// gets no receipt (§3.10).

type Decision = AlertView['answers'] extends readonly (infer D)[] | null | undefined ? D : never;

export interface SheetRow extends RowLike {
  set: AlertView['set'];
  needs_pin?: AlertView['needs_pin'];
  /** ⚠️ 12r v0.10 (01d v1.3.52): what a door payment's return is about (requests-to-answer) */
  door_return?: DoorReturnNow | undefined;
}

export interface Toast {
  text: string;
  sub?: string;
  /** status is icon + word + colour: ok (check), info (i), warn (triangle); default ok */
  tone?: 'ok' | 'info' | 'warn';
  /** 02b-TK L-CLIENT-6a item 9 (frame SentToast): the token shown big at the toast's start */
  token?: string;
  /** 02b-TK L-CLIENT-6a item 9 (frame SentToast "Print again"): one button on the toast */
  action?: { label: string; run(): void };
  /** ⚠️ 02a v1.1.15 DN-19c: how long it shows (the 5 s Ask-for-bill Undo); default the bus's 4 s */
  ms?: number;
  /** 12r QA R-73: it stays until it is tapped away (a refused Send) */
  stay?: true;
  /** …the orders it speaks of: each is taken off it once it was sent after all, or (`gone`) once it has left at all; with the last one it goes.
   *  `sent`: it says who has the order, so that it has left is no reason to go */
  about?: { orders: ReadonlyArray<{ id: string; token: string }>; until: 'gone' | 'sent' };
}

/**
 * ⚠️ 01d v1.3.12 (owner 2026-11-29 DESK-QA, DN-1): kinds registered `answer_elsewhere` (05 v1.0.40 DG-2, DG-3) — the hub
 * refuses an answer from the device the request was raised on (`requester_device`); the sheet offers no button there.
 */
export const ANSWER_ELSEWHERE_KINDS: ReadonlySet<string> = new Set(['petty_cash', 'petty_settle', DOOR_RETURN]);

/** ⚠️ 12 v1.6 S-7: the one kind whose approve carries decision_values (hub `answer-request.ts` DECISION_VALUES_KIND) */
export const RIDER_SHORT = 'rider_short';
/** the rider's name on a rider_short card (details.identifier) */
export function riderName(row: { card?: { details?: unknown } | null }): string {
  const d = row.card?.details as { identifier?: unknown } | undefined;
  return typeof d?.identifier === 'string' && d.identifier !== '' ? d.identifier : t('answer.short_rider');
}

/** How long the "Approved" / "Rejected" confirmation shows before the sheet closes. */
export const DONE_MS = 1_500;

type Step =
  | { k: 'detail' }
  | { k: 'pin'; decision: Decision }
  | { k: 'done'; decision: Decision };

function decisionsOf(row: SheetRow): { yes: Decision; no: Decision } {
  const answers = row.answers ?? [];
  const accept = answers.includes('accept') || answers.includes('decline');
  return accept ? { yes: 'accept', no: 'decline' } : { yes: 'approve', no: 'reject' };
}

const positive = (d: Decision) => d === 'approve' || d === 'accept';
const LABEL: Record<Decision, string> = {
  approve: 'answer.approve',
  reject: 'answer.reject',
  accept: 'answer.accept',
  decline: 'answer.decline',
};

/**
 * ⚠️ 01d v1.3.31 QA19-13 (QA19-13): a slip ("Running late") offers only what does something. Accept releases the
 * slip's ready (`done`) lines (03a planRelease), so it shows as "Send what's ready" / "Wait" (the late card's words)
 * only while a line is ready; with none, the sheet shows the facts and Close.
 */
function slipLabels(row: SheetRow): { send: boolean } | null {
  if (row.kind !== 'slip_warning') return null;
  const lines = (row.card?.details as { lines?: Array<{ state?: string }> } | null | undefined)?.lines ?? [];
  return { send: lines.some((l) => l.state === 'done') };
}

/** "Void request · T12 · Rs 2,200" (the PIN step's request line and the done line). */
function requestLine(row: SheetRow): ReactNode {
  const table = tableOf(row);
  const amount = row.card?.details?.amount;
  return (
    <>
      {titleText(row)}
      {table !== null && (
        <>
          {' · '}
          <span className="num">{table}</span>
        </>
      )}
      {amount !== undefined && (
        <>
          {' · '}
          <span className="num">{amountText(amount)}</span>
        </>
      )}
      <GiveBackMethod row={row} />
    </>
  );
}

/** 02a §6.15 (02a-C02 HandoverAnswer): a handover's facts are its orders and running total. */
function HandoverFacts({ d }: { d: NonNullable<NonNullable<SheetRow['card']>['details']> }) {
  if (d.quantity === undefined && d.amount === undefined) return null;
  return (
    <div className="facts">
      {d.quantity !== undefined && (
        <div className="fact">
          <span>{t('handover.fact.orders')}</span>
          <b className="num">{d.quantity}</b>
        </div>
      )}
      {d.amount !== undefined && (
        <div className="fact fact--amt">
          <span>{t('handover.fact.total')}</span>
          <b className="num">{amountText(d.amount)}</b>
        </div>
      )}
    </div>
  );
}

/** ⚠️ 14 v0.3 P-24 (picture 42): whose money it is, the bills it is for and what is owed, as they are now */
function SupplierFacts({ s }: { s: NonNullable<NonNullable<SheetRow['money']>['supplier']> }) {
  const bills = s.bills.map((b) => `${t(`kh.kind.${b.kind}`)}${t('kh.comma')}${day(b.date)}`);
  return (
    <div data-supplier-facts="">
      <div className="fact">
        <span>{t('kh.supplier')}</span>
        <b>
          <bdi>{s.name}</bdi>
        </b>
      </div>
      {s.owed_minor > 0 && (
        <div className="fact">
          <span>{t('kh.card.bill')}</span>
          <b>{bills.length === 0 ? t('kh.card.oldest') : bills.map((b, i) => <div key={i}>{b}</div>)}</b>
        </div>
      )}
      <div className="fact">
        <span>{t(s.owed_minor < 0 ? 'kh.card.have' : 'kh.card.owe')}</span>
        <b className="num">{amountText(Math.abs(s.owed_minor))}</b>
      </div>
    </div>
  );
}

function Facts({ row }: { row: SheetRow }) {
  const d = row.card?.details;
  if (d === null || d === undefined) return null;
  if (row.kind === 'table_handover') return <HandoverFacts d={d} />;
  const voidKind = row.kind === 'void_approval';
  // ⚠️ 12 v1.6 #7 (QA, owner 12-Q51): the cash-once permit's quantity is the open blacklist entries, its amount the order total
  const permitKind = row.kind === 'blacklisted_cod';
  return (
    <div className="facts">
      {d.item !== undefined && (
        <div className="fact">
          <span>{t('answer.item')}</span>
          <b>
            <bdi>{lateDishText(d) ?? shareWords(d.item)}</bdi>
          </b>
        </div>
      )}
      {d.quantity !== undefined && (
        <div className="fact">
          <span>{t(permitKind ? 'answer.open_entries' : 'answer.quantity')}</span>
          <b className="num">{permitKind ? d.quantity : `×${d.quantity}`}</b>
        </div>
      )}
      {d.amount !== undefined && (
        <div className="fact fact--amt">
          <span>{t(permitKind ? 'answer.order_total' : 'answer.amount')}</span>
          {/* ⚠️ 05 v1.0.65 QA10-3: a cash difference says Extra / Short (cardAmountText), never a bare "Rs 62" */}
          <b className="num">{cardAmountText(d.amount, row.card)}</b>
        </div>
      )}
      {row.money?.supplier !== undefined && <SupplierFacts s={row.money.supplier} />}
      {/* ⚠️ 05 v1.0.65 QA10-3 / QA10-4 (R10-3, R10-4): the request's facts (reason, note, paid by), the line every surface shows */}
      {/* ⚠️ 05 v1.0.79 QA18-19: the Reason row below names the reason — the facts line never repeats it */}
      <RequestFactsLine alert_id={row.alert_id} kind={row.kind} amount_minor={d.amount} className="fact" noReason={reasonText(d.reason, row.card) !== null} />
      {reasonText(d.reason, row.card) !== null && (
        <div className="fact">
          <span>{t('answer.reason')}</span>
          <b>
            <bdi>“{reasonText(d.reason, row.card)}”</bdi>
          </b>
        </div>
      )}
      {/* 04 §8 (§3.5 details, owner Q16, D-3): where it goes and each line's stage, shown separately */}
      {voidKind && <VoidFacts disposition={d.disposition} lines={d.lines} />}
    </div>
  );
}

export function AnswerSheet({
  row,
  canAnswer,
  access,
  deviceId,
  me,
  sender,
  link,
  nowMs,
  utcOffsetMs,
  sheet,
  onClose,
  onToast,
}: {
  row: SheetRow;
  canAnswer: boolean;
  /** 05a §6.7: this device's access from `GET /queries/session` `device`; absent (a hub without it) = as a listed device */
  access?: 'everyone' | 'listed' | undefined;
  /** this device's id (01d v1.3.12 DN-1: an `answer_elsewhere` request raised here is answered on another device) */
  deviceId?: string | undefined;
  me: { staffId: string; name: string };
  sender: AnswerSender;
  link: HubLink;
  nowMs: number;
  utcOffsetMs: number;
  sheet: boolean;
  onClose: () => void;
  onToast: (toast: Toast) => void;
}) {
  const pad = useMemo(() => createPinPad(link), [link]);
  useEffect(() => () => pad.dispose(), [pad]);
  const up = useSyncExternalStore(link.subscribe, () => link.isUp());
  const [step, setStep] = useState<Step>({ k: 'detail' });
  const [message, setMessage] = useState<string | null>(null);
  const [pinError, setPinError] = useState<PinError | null>(null);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  // 02a §8 Table sheet: a stale handover (bill paid) stays open with a warning; it closes when the table is cleaned
  const [stale, setStale] = useState(false);
  // 04 v1.0.4 §8: a void approve refused because the line was served meanwhile: Approve off, Reject stays
  const [served, setServed] = useState(false);
  // ⚠️ 12r v0.10 §3.7a (frame DoorReturnCard): whose the cash was; nothing is chosen for him
  const [whose, setWhose] = useState<CashWhose | null>(null);
  const back = useDoorReturn(row);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // ⚠️ 01d v1.3.37 QA24-3: a sheet closed (Escape, a tap outside, another request opened) before its answer came back
  // is gone: the late outcome sets no close timer and closes nothing — never the request sheet open by then
  const gone = useRef(false);
  useEffect(
    () => () => {
      gone.current = true;
      if (closeTimer.current !== null) clearTimeout(closeTimer.current);
    },
    [],
  );

  const { yes, no } = decisionsOf(row);
  const money = row.needs_pin === 'always';
  // 05a §3.9 rule 2: a money answer from an `everyone` device is refused by the hub; the sheet offers no button for it
  const sharedMoney = money && access === 'everyone';
  // 01d v1.3.12 DN-1: a petty request raised on this very device is approved on the manager's own phone or tablet
  const raisedHere =
    ANSWER_ELSEWHERE_KINDS.has(row.kind) && deviceId !== undefined && (row as { raised_device_id?: string }).raised_device_id === deviceId;
  const table = tableOf(row);
  const subLine = `${titleText(row)}${table === null ? '' : ` · ${table}`}`;

  // ⚠️ 01d v1.3.42 QA28-6 (QA27 #38): where the Approve / Reject tap landed (the PIN pad's one ghost tap is there)
  const opener = useRef<OpenerTap | null>(null);
  const go = (next: Step, keepDigits = false) => {
    setMessage(null);
    setPinError(null);
    setLocked(false);
    if (!keepDigits) pad.clear();
    setStep(next);
  };

  function settle(outcome: AnswerOutcome, decision: Decision, where: Step['k']): void {
    if (gone.current) return;
    if (outcome.ok) {
      setStep({ k: 'done', decision });
      closeTimer.current = setTimeout(onClose, DONE_MS);
      return;
    }
    switch (outcome.code) {
      case 'IN_FLIGHT':
        return; // a double tap; the first answer is still on its way
      case 'REQUEST_NOT_PENDING':
      case 'ALERT_NOT_FOUND': {
        const approved = outcome.details['decision'] === 'approve' || outcome.details['decision'] === 'accept';
        const tone = outcome.code === 'ALERT_NOT_FOUND' ? 'warn' : approved ? 'ok' : 'info';
        onToast({ text: outcome.message, sub: subLine, tone });
        onClose();
        return;
      }
      case 'REQUEST_PIN_REQUIRED':
        // ⚠️ 01d v1.3.42 QA28-6: the digits typed while the hub was asked are kept — the pad opens with them
        go({ k: 'pin', decision }, true);
        return;
      case 'PIN_INVALID':
        setPinError({ text: outcome.message, tone: 'danger', icon: 'warn' });
        return;
      case 'PIN_LOCKED_OUT':
      case 'DEVICE_LOCKED_OUT':
        setPinError({ text: outcome.message, tone: 'danger', icon: 'lock' });
        setLocked(true);
        return;
      case 'SERVICE_UNAVAILABLE':
        setPinError({ text: outcome.message, tone: 'warn', icon: 'sync' });
        return;
      case 'NETWORK':
        // ⚠️ 01d v1.3.32 (QA21-22): an answer lost with the hub (a restart while the PIN was typed) says so — "Not saved ·
        // try again" in the sheet, and as a toast so it is seen even when the sheet closes with the reconnect (it went
        // back to Approve with no word). The PIN is already cleared; nothing is kept for later (H-10).
        if (where === 'pin') setPinError({ text: t('answer.not_saved'), tone: 'warn', icon: 'sync' });
        else setMessage(t('answer.not_saved'));
        onToast({ text: t('answer.not_saved'), sub: subLine, tone: 'warn' });
        return;
      case 'TABLE_HANDOVER_STALE':
        setStale(true);
        setMessage(outcome.message);
        return;
      case 'VOID_NOT_ALLOWED':
        if (outcome.details['hint'] === 'withdraw_and_reask') setServed(true);
        break;
      case 'SUPPLIER_CHANGED': // ⚠️ 14 v0.3 P-24: Approve off, Reject stays
        setServed(true);
        break;
      default:
        break;
    }
    if (where === 'pin') {
      // a refusal that is not about the PIN goes back to the request (AnswerOwn: the danger line in the sheet)
      setStep({ k: 'detail' });
      setPinError(null);
    }
    setMessage(outcome.message);
  }

  async function send(input: AnswerInput, where: Step['k']): Promise<void> {
    setBusy(true);
    setMessage(null);
    const outcome = await sender.answer(input, input.method === 'session' ? undefined : pad, { requester_name: row.lock.requester_name ?? null, kind: row.kind });
    setBusy(false);
    // ⚠️ 01d v1.3.42 QA28-6: digits typed ahead are for a PIN step only — any other outcome drops them
    if (where === 'detail' && !(!outcome.ok && outcome.code === 'REQUEST_PIN_REQUIRED')) pad.clear();
    settle(outcome, input.decision, where);
  }

  // ⚠️ 12 v1.6 S-7, row D-1 b (frame ApproveShort): a rider_short approve carries `book_as_owed` — "He owes it" or
  // "Approve as a loss"; the choice rides with the PIN step too. Every other kind sends no decision_values.
  const values = useRef<DecisionValues | undefined>(undefined);
  const withValues = (decision: Decision) => (decision === 'approve' && values.current !== undefined ? { decision_values: values.current } : {});
  const choose = (decision: Decision, e?: MouseEvent<HTMLButtonElement>, decided?: DecisionValues) => {
    opener.current = e === undefined || e.detail === 0 ? null : { x: e.clientX, y: e.clientY };
    values.current = decided;
    if (money) go({ k: 'pin', decision });
    else void send({ alert_id: row.alert_id, decision, method: 'session', ...withValues(decision) }, 'detail');
  };

  // the row is live (StaffApp): closed while open (answered elsewhere, withdrawn, expired) → back to the detail
  // with the result line and the buttons off (RequestsTaken); the confirmation of our own answer stays
  const closed = row.state === 'closed';
  const view: Step = closed && step.k !== 'done' ? { k: 'detail' } : step;
  // ⚠️ 01d v1.3.42 QA28-6 (QA27 #38): from the Approve tap on, a typed PIN is heard — while the hub is asked whether
  // this device may answer without one (the detail step, an answer in flight), the digits go into the pad (never
  // React state), and the PIN step opens with them (REQUEST_PIN_REQUIRED); the pad's own keys take over there
  const actsRef = useRef<HTMLDivElement>(null);
  usePadKeys(actsRef, (key) => {
    if (view.k !== 'detail' || !busy) return false;
    if (/^\d$/.test(key)) pad.press(key);
    else if (key === 'Backspace') pad.back();
    else return false;
    return true;
  });
  let body: ReactNode;
  if (view.k === 'done') {
    const ok = positive(view.decision);
    body = (
      <div className="done" role="status">
        <Ring size={110} pct={100} tone={ok ? 'ok' : 'danger'}>
          <Ico name={ok ? 'check' : 'x'} className={`ico--44 ${ok ? 'ico--ok' : 'ico--danger'}`} />
        </Ring>
        <strong id="dt">{t(ok ? 'answer.done_approved' : 'answer.done_rejected')}</strong>
        <span>{requestLine(row)}</span>
      </div>
    );
  } else if (view.k === 'pin') {
    body = (
      <PinStep
        title={fill(t(positive(view.decision) ? 'answer.pin_title_approve' : 'answer.pin_title_reject'), { name: me.name })}
        sub={requestLine(row)}
        pad={pad}
        link={link}
        actionLabel={t(LABEL[view.decision] as 'answer.approve')}
        onSubmit={() => void send({ alert_id: row.alert_id, decision: view.decision, method: 'pin', ...withValues(view.decision) }, 'pin')}
        error={pinError}
        locked={locked}
        help={pinError === null && up ? t('answer.pin_not_kept') : null}
        topMessage={message}
        onBack={() => go({ k: 'detail' })}
        onClose={onClose}
        opener={opener.current}
      />
    );
  } else {
    const open = !closed;
    const roText =
      row.set === 'informed' ? fill(t('answer.ro_informed'), { name: t('answer.an_approver') }) : fill(t('answer.ro_team'), { name: t('answer.an_approver') });
    // 05a §8: on an `everyone` device a money card cannot be answered: no Approve / Reject, only the line and Close
    const slip = slipLabels(row);
    const answerHere = canAnswer && !sharedMoney && !raisedHere && (slip === null || slip.send);
    const label = (d: Decision): string => (slip === null ? t(LABEL[d] as 'answer.approve') : t(d === 'accept' ? 'late.send_ready' : 'late.wait'));
    const off = !up || busy || stale;
    body = (
      <>
        <div className="dlg__h">
          {table !== null && <span className="tcode">{table}</span>}
          <div className="dlg__t">
            <Tags row={row} readOnly={!answerHere} />
            <h2 id="dt">{titleText(row)}</h2>
            <FromLine row={row} utcOffsetMs={utcOffsetMs}>
              {open && (
                <>
                  {' · '}
                  <Tag tone="danger" icon="clock" className="atag--mid">
                    {waitingText(row.raised_at, nowMs)}
                  </Tag>
                </>
              )}
            </FromLine>
          </div>
          <CloseX onClose={onClose} />
        </div>
        <div className="dlg__body">
          {row.kind === DOOR_RETURN ? <DoorReturnFacts r={back} order={doorOrder(row.card?.details?.identifier ?? table ?? '')} whose={whose} onWhose={setWhose} locked={busy || closed || !canAnswer} /> : <Facts row={lateNow(row, nowMs)} />}
          {!up ? <Msg tone="danger" icon="wifioff" text={t('answer.error.offline')} /> : message !== null && <Msg tone={stale || served ? 'warn' : 'danger'} icon="warn" text={message} />}
          {closed && (
            <div className="ro ro--result" role="status">
              <Ico name={row.close_reason === 'withdrawn' ? 'undo' : row.decision === 'reject' || row.decision === 'decline' ? 'x' : 'check'} />
              <span>{closedText({ close_reason: row.close_reason ?? null, decision: row.decision ?? undefined, by_name: row.by_name, kind: row.kind, problem: row.card?.details?.problem, note: row.close_note }, utcOffsetMs)}</span>
            </div>
          )}
          {sharedMoney && open && (
            <div className="ro" role="status">
              <Ico name="userlock" />
              <span>{t('answer.approve_on_listed')}</span>
            </div>
          )}
          {raisedHere && !sharedMoney && open && (
            <div className="ro" role="status">
              <Ico name="userlock" />
              <span>{t('answer.approve_elsewhere')}</span>
            </div>
          )}
          {!canAnswer && open && (
            <div className="ro" role="status">
              <Ico name={row.set === 'informed' ? 'info' : 'lock'} />
              <span>{roText}</span>
            </div>
          )}
        </div>
        {answerHere ? (
          <div className="acts" ref={actsRef}>
            <button type="button" className={`btn btn--tone c-${yes === 'accept' ? 'mute' : 'danger'}`} disabled={off || closed} onClick={(e) => choose(no, e)}>
              <Ico name="x" />
              {label(no)}
            </button>
            {row.kind === RIDER_SHORT && yes === 'approve' ? (
              <>
                <button type="button" className="btn btn--tone c-mute" disabled={off || closed} data-short-loss="" onClick={(e) => choose('approve', e, { book_as_owed: false })}>
                  <Ico name="check" />
                  {t('answer.short_loss')}
                </button>
                <button type="button" className="btn btn--primary" disabled={off || closed} data-short-owed="" onClick={(e) => choose('approve', e, { book_as_owed: true })}>
                  <Ico name="check" />
                  {fill(t('answer.short_owed'), { name: riderName(row) })}
                </button>
              </>
            ) : row.kind === DOOR_RETURN && yes === 'approve' ? (
              <button type="button" className="btn btn--primary" data-door-approve="" disabled={off || closed || !mayApprove(back, whose)} onClick={(e) => choose('approve', e, whoseValues(back, whose))}>
                <Ico name="shield" />
                {back?.ask_whose === true && whose === null ? t('dpay.card.first') : label(yes)}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn--primary"
                disabled={off || closed}
                aria-disabled={served ? 'true' : undefined}
                onClick={(e) => (served ? undefined : choose(yes, e))}
              >
                <Ico name="check" />
                {label(yes)}
              </button>
            )}
          </div>
        ) : (
          <button type="button" className="btn btn--block btn--lg" onClick={onClose}>
            {t('common.close')}
          </button>
        )}
        {answerHere && open && !closed && row.kind === 'void_approval' && <p className="muted pinboth">{t('void.answer.pin_both')}</p>}
      </>
    );
  }

  return (
    <Dialog sheet={sheet} labelledBy="dt" onClose={onClose}>
      {body}
    </Dialog>
  );
}

// ------------------------------------------------------------------------------------------------- D04

const NOTICE_ICON: Record<string, 'userlock' | 'lock' | 'checkc' | 'pulse' | 'receipt' | 'warn'> = {
  answered_on_requester_device: 'userlock',
  pin_use_failed: 'lock',
  request_result: 'checkc',
  test_alert: 'pulse',
  approval_receipt: 'receipt',
  no_approver: 'warn',
};

/**
 * 01d D04 (frames NoticePinFailed, NoticePhone): family mark, the title line, a facts box, and
 * for N01 / N03 the "Not you?" line. Close is the only (primary) button.
 */
export function NoticeSheet({ row, utcOffsetMs, sheet, onClose }: { row: RowLike; utcOffsetMs: number; sheet: boolean; onClose: () => void }) {
  const tone = toneOf(row);
  const display = row.card ?? row.lock;
  const d = row.card?.details ?? null;
  const title = row.kind === 'answered_on_requester_device' ? inPersonTitle(row) : alertText(row);
  const notYou = row.kind === 'answered_on_requester_device' || row.kind === 'pin_use_failed';
  const table = tableOf(row);
  return (
    <Dialog sheet={sheet} labelledBy="dt" onClose={onClose}>
      <div className="dlg__h">
        <span className={`tcode tcode--icon c-${tone}`}>
          <Ico name={row.kind === 'request_result' && row.outcome === 'rejected' ? 'x' : (NOTICE_ICON[row.kind] ?? 'info')} className="ico--30" />
        </span>
        <div className="dlg__t">
          <div className="ac__top">
            <FamilyPill row={row} />
          </div>
          <h2 id="dt">{title}</h2>
        </div>
        <CloseX onClose={onClose} />
      </div>
      <div className="dlg__body">
        <div className="facts">
          <div className="fact">
            <span>{t('answer.fact.when')}</span>
            <b className="num">{timeText(row.raised_at, utcOffsetMs)}</b>
          </div>
          {display.device_name != null && display.device_name !== '' && (
            <div className="fact">
              <span>{t('answer.fact.device')}</span>
              <b>{display.device_name}</b>
            </div>
          )}
          {table !== null && row.kind !== 'request_result' && (
            <div className="fact">
              <span>{t('answer.fact.request')}</span>
              <b>{table}</b>
            </div>
          )}
          {d?.amount !== undefined && (
            <div className="fact">
              <span>{t('answer.amount')}</span>
              <b className="num">{amountText(d.amount)}</b>
            </div>
          )}
          {d?.item !== undefined && (
            <div className="fact">
              <span>{t('answer.item')}</span>
              <b>
                <bdi>{shareWords(d.item)}</bdi>
              </b>
            </div>
          )}
          {/* ⚠️ 03a v1.2.22 / 01d v1.3.32 (QA21-8): a notice naming its lines ("Handi: 4 lines not started") lists which
              tables and items — "T5 · Garlic Naan ×2" — never only the time */}
          {(d?.lines ?? []).map((l, i) => (
            <div key={`l${i}`} className="fact fact--line">
              <span>
                <bdi>{row.kind === 'station_not_started' ? (billLabel(l.name) ?? l.name) : l.name}</bdi>
              </span>
              <b className="num">×{l.quantity}</b>
            </div>
          ))}
          {/* 01d v1.3.1 §3.13.2 rule 5 (B3; #256 ruling): the closer's note on a rejected or closed result */}
          {reasonText(d?.reason, row.card) !== null && (
            <div className="fact">
              <span>{t('answer.reason')}</span>
              <b>
                <bdi>{reasonText(d?.reason, row.card)}</bdi>
              </b>
            </div>
          )}
        </div>
        {notYou && (
          <div className="ro" role="status">
            <Ico name="warn" />
            <span>{t('notice.not_you')}</span>
          </div>
        )}
      </div>
      <button type="button" className="btn btn--block btn--primary btn--lg" onClick={onClose}>
        {t('common.close')}
      </button>
    </Dialog>
  );
}
