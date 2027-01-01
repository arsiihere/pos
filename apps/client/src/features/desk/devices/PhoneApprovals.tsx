import { pinDotCount } from '@pos/domain';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AlertBandSlot } from '../../alerts/band-slot';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { createPinPad, PIN_MIN, type AnswerOutcome, type DecisionValues, type PinPad } from '../../alerts/answer';
import { usePadKeys } from '../../alerts/pad-keys';
import { pct } from '../BillCol';
import { clockText, money } from '../format';
import { dt, DtText, TText } from '../i18n';
import { Chip, Ico, Money, Rs, Tm, off } from '../parts';
import { RowTitle } from '../Rail';
import { billLabel } from '../../../i18n/token-label';
import { DOOR_RETURN, DoorReturnFacts, doorOrder, mayApprove, useDoorReturn, whoseValues, type CashWhose } from '../../alerts/DoorReturnCard';
import type { PhoneAnswering, PhoneBill, PhoneRequest } from '../data/devices-types';
import './styles';

// 05 v1.0.43 DU-25, DU-27, DU-29 (lane U4; CHANGES D-16, DG-14; frames PhoneApprove, PhoneApprovePin, PhoneVariance,
// PhoneApproveUrdu; gen/frames_mgr.py `ptop`, `phone_card`, `phone_var`): the 01d request answer screen on the
// approver's own phone, redrawn — the oldest request as the full card (the bill, before → after, reason · % of the bill,
// who asked from which device, that person's discounts today), the others as one-line cards under it. The hub behaviour
// is 01d's, unchanged (AnswerSheet): a money kind (`needs_pin: 'always'`) answers through the PIN — the digits live in
// the pad (alerts/answer.ts), never in React state, cleared after every reply — and the reply codes are handled as there.

type Decision = PhoneRequest['yes'] | PhoneRequest['no'];
type Step = { k: 'card' } | { k: 'pin'; decision: Decision };

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export interface PhoneApprovalsProps extends PhoneAnswering {
  requests: readonly PhoneRequest[];
  /** the approver (this phone's person): the "enter your PIN to reject" line */
  meName: string;
  utcOffsetMs: number;
  /** the inbox count on the tray button */
  inboxCount: number;
  onBack: () => void;
  onInbox: () => void;
}

/** the phone's own top bar (`ptop`): back, title + sub, the tray with its count */
export function PhoneTop({ title, sub, count, onBack, onInbox }: { title: ReactNode; sub: ReactNode; count: number | null; onBack?: () => void; onInbox: () => void }) {
  return (
    <header className="ph-top2">
      {onBack !== undefined && (
        <button type="button" className="tk-ibtn dk-u4-back" aria-label={dt('common.back')} onClick={onBack}>
          <Ico n="back" cls="ico flip" />
        </button>
      )}
      <div>
        <b>{title}</b>
        <small>{sub}</small>
      </div>
      <button type="button" className="tk-ibtn" aria-label={t('alerts.nav.inbox')} onClick={onInbox}>
        <Ico n="tray" />
        {count !== null && count > 0 && <span className="tk-count num">{count}</span>}
      </button>
    </header>
  );
}

function BillName({ bill }: { bill: PhoneBill | null }) {
  if (bill === null) return null;
  // ⚠️ 05 v1.0.58 (QA5-18 sweep): the hub's "#181" reads "Token 181" here too ("Discount on #181" on the phone)
  return 'label' in bill ? <>{billLabel(bill.label) ?? bill.label}</> : <RowTitle r={bill} />;
}

const isDiscount = (r: PhoneRequest) => r.kind === 'discount';
const isVariance = (r: PhoneRequest) => r.kind === 'shift_variance';
/** ⚠️ 12 v1.6 S-7 (01d v1.3.44): a rider's short is approved as a loss or as owed by the rider (decision_values.book_as_owed) */
const isRiderShort = (r: PhoneRequest) => r.kind === 'rider_short' && r.yes === 'approve';
/** the rider's name: the request's identifier (the bill label here) */
const riderOf = (r: PhoneRequest) => (r.bill !== null && 'label' in r.bill && r.bill.label !== '' ? r.bill.label : t('answer.short_rider'));
const billText = (r: PhoneRequest) => (r.bill !== null && 'label' in r.bill ? doorOrder(r.bill.label) : '');
/** "− Rs 571": the discount / the shortage as the frames draw it */
const minus = (m: number) => `− ${money(Math.abs(m))}`;

function yesLabel(r: PhoneRequest): string {
  if (isVariance(r)) return dt('appr.signoff');
  return r.yes === 'accept' ? t('answer.accept') : dt('appr.approve');
}
function noLabel(r: PhoneRequest): string {
  if (isVariance(r)) return dt('appr.dispute');
  return r.no === 'decline' ? t('answer.decline') : dt('appr.reject');
}

/** the kind chip + time line (`phone_card` head) */
function CardHead({ r, clock }: { r: PhoneRequest; clock: (ms: number) => string }) {
  return (
    <div className="row">
      {isDiscount(r) ? (
        <Chip tone="brand" icon="percent">
          {dt('trail.k.discount')}
        </Chip>
      ) : (
        <Chip tone="brand">{r.chip ?? r.title}</Chip>
      )}
      <span className="muted dk-u4-end">
        <Tm>{clock(r.raised_at)}</Tm>
      </span>
    </div>
  );
}

/** the full card's facts (no buttons) */
function Facts({ r, clock }: { r: PhoneRequest; clock: (ms: number) => string }) {
  // ⚠️ 12r v0.10 §3.7a: a door payment's return has its own card (DoorReturnCard), below the head
  if (r.kind === DOOR_RETURN)
    return (
      <>
        <CardHead r={r} clock={clock} />
        <h2>{fill(t('dpay.card.title'), { d: billText(r) })}</h2>
        {r.requester_name !== null && <small className="muted">{fill(t('dpay.card.asks'), { name: r.requester_name, device: r.requester_device ?? '' })}</small>}
      </>
    );
  if (isVariance(r))
    return (
      <>
        <Chip tone="danger" icon="cash">
          {dt('shift.diff')}
        </Chip>
        <h2>{dt('appr.variance', { n: r.requester_name ?? '' })}</h2>
        {/* ⚠️ 05 v1.0.59 QA7-3 (R7-3): Short or Extra and the amount — never a minus on an extra */}
        {r.amount_minor !== null && (
          <span className={`ph-amt${r.amount_minor < 0 ? ' dk-u4-danger' : ''}`} data-variance={r.amount_minor < 0 ? 'short' : 'extra'}>
            {dt(r.amount_minor < 0 ? 'shift.short' : 'shift.over')} <Rs m={Math.abs(r.amount_minor)} />
          </span>
        )}
        {r.counted_minor !== null && (
          <div className="dk-kv">
            {dt('shift.counted')}
            <Money m={r.counted_minor} />
          </div>
        )}
        {r.expected_minor !== null && (
          <div className="dk-kv">
            {dt('shift.expected')}
            <Money m={r.expected_minor} />
          </div>
        )}
        {r.reason !== null && (
          <div className="dk-kv">
            {dt('appr.reason')}
            <b className="dk-u4-end">{r.reason}</b>
          </div>
        )}
        {r.note !== null && <div className="dk-kv dk-u4-small dk-u4-last">“{r.note}”</div>}
      </>
    );
  return (
    <>
      <CardHead r={r} clock={clock} />
      <h2>{isDiscount(r) && r.bill !== null ? <DtText k="appr.discount" v={{ n: <BillName bill={r.bill} /> }} /> : r.title}</h2>
      {/* ⚠️ 05 v1.0.47 QA-14 (F44): what comes back (a return's "1 × Soft drink"), as the hub words it */}
      {r.item !== null && (
        <div className="dk-kv" data-item="">
          <b dir="auto">{r.item}</b>
        </div>
      )}
      {r.amount_minor !== null && (
        <span className="ph-amt" dir="ltr">
          {isDiscount(r) ? minus(r.amount_minor) : money(r.amount_minor)}
        </span>
      )}
      {r.total_minor !== null && r.after_minor !== null && (
        <div className="dk-kv">
          <DtText k="appr.bill_total" v={{ n: <Rs m={r.total_minor} />, m: <Rs m={r.after_minor} /> }} />
        </div>
      )}
      {/* ⚠️ 05 v1.0.59 QA7-11 (R7-11): what it replaces ("Replaces the Rs 500 discount") */}
      {isDiscount(r) && r.replaces != null && (
        <div className="dk-kv" data-disc-replaces="">
          <b>{r.replaces}</b>
        </div>
      )}
      {r.reason !== null && (
        <div className="dk-kv">
          {dt('appr.reason')}
          <b className="dk-u4-end">
            {r.reason}
            {/* ⚠️ 05 v1.0.61 QA8-24 (lead 2026-12-04): the percent names its base — the pre-tax subtotal (05 v1.0.47 QA-15) */}
            {r.percent_bp !== null && (
              <>
                {' · '}
                {r.percent_base_minor == null ? (
                  fill(t('billing.desk.disc_pct_sub'), { pct: pct(r.percent_bp) })
                ) : (
                  <TText k="billing.desk.disc_pct_base" v={{ pct: pct(r.percent_bp), base: <Rs m={r.percent_base_minor} /> }} />
                )}
              </>
            )}
          </b>
        </div>
      )}
      {/* ⚠️ 05 v1.0.58 QA6-12 (R6-12): the payment to remove — its method and who took it, when */}
      {r.payment_of != null && (
        <div className="dk-kv" data-payment-of="">
          <b dir="auto">{r.payment_of.name === null ? r.payment_of.method : fill(t(r.payment_of.given_back === true ? 'billing.desk.rm.give_back_of' : 'billing.desk.rm.payment_of'), { method: r.payment_of.method, name: r.payment_of.name, time: clock(r.payment_of.at) })}</b>
        </div>
      )}
      {/* ⚠️ 05 v1.0.61 QA8-16 (R8-16): a return names the money it reverses */}
      {r.paid_by != null && (
        <div className="dk-kv" data-paid-by="">
          <b dir="auto">{fill(t('billing.desk.ret.paid_by'), { method: r.paid_by })}</b>
        </div>
      )}
      {/* ⚠️ 05 v1.0.56 L3 (R5-45): the cashier's own note, as typed */}
      {r.note !== null && (
        <div className="dk-kv dk-u4-small" data-note="">
          “<span dir="auto">{r.note}</span>”
        </div>
      )}
      {r.requester_name !== null && (
        <div className="dk-kv dk-u4-small">
          <DtText k="appr.asked_by" v={{ n: r.requester_name, t: <Tm>{clock(r.raised_at)}</Tm> }} />
        </div>
      )}
      {r.requester_name !== null && r.requester_today_minor !== null && (
        <div className="dk-kv dk-u4-small dk-u4-last">
          <DtText k="appr.history" v={{ n: r.requester_name, m: <Rs m={r.requester_today_minor} /> }} />
        </div>
      )}
    </>
  );
}

/** a request under the current one: kind chip, title, one line (frame PhoneApprove's cash difference card) */
function MiniCard({ r, onOpen }: { r: PhoneRequest; onOpen: () => void }) {
  return (
    <button type="button" className="ph-card dk-u4-mini" data-alert-id={r.alert_id} data-mini="" onClick={onOpen}>
      {isVariance(r) ? <Chip tone="danger">{dt('shift.diff')}</Chip> : isDiscount(r) ? <Chip tone="brand" icon="percent">{dt('trail.k.discount')}</Chip> : <Chip tone="brand">{r.chip ?? r.title}</Chip>}
      <b>
        {isVariance(r) ? (
          <DtText k="appr.variance" v={{ n: <Rs m={Math.abs(r.amount_minor ?? 0)} /> }} />
        ) : isDiscount(r) && r.bill !== null ? (
          <DtText k="appr.discount" v={{ n: <BillName bill={r.bill} /> }} />
        ) : (
          r.title
        )}
      </b>
      {/* ⚠️ 05 v1.0.59 QA7-3 (R7-3): short or extra, never "short" on an extra */}
      {isVariance(r) && r.requester_name !== null && r.amount_minor !== null && (
        <small className="muted">
          <TText k={r.amount_minor < 0 ? 'billing.desk.variance_short_sub' : 'billing.desk.variance_extra_sub'} v={{ n: r.requester_name, m: <Rs m={Math.abs(r.amount_minor)} /> }} />
        </small>
      )}
      {isDiscount(r) && r.amount_minor !== null && (
        <small className="muted" dir="ltr">
          {minus(r.amount_minor)}
        </small>
      )}
    </button>
  );
}

/** the PIN dots and the 3 × 4 keypad of the frame; the empty key answers once the PIN is long enough */
function PinPadView({ pad, up, locked, label, onSubmit }: { pad: PinPad; up: boolean; locked: boolean; label: string; onSubmit: () => void }) {
  const length = useSyncExternalStore(pad.subscribe, () => pad.length());
  const padOff = useSyncExternalStore(pad.subscribe, () => pad.disabled());
  const disabled = !up || locked || padOff;
  const ready = length >= PIN_MIN && !disabled;
  // ⚠️ 05 v1.0.91 QA26-6: the keys are heard wherever the focus is in the pad's layer (was the keypad's own onKeyDown)
  const keysRef = useRef<HTMLDivElement>(null);
  usePadKeys(keysRef, (key) => {
    if (disabled) return false;
    if (/^\d$/.test(key)) pad.press(key);
    else if (key === 'Backspace') pad.back();
    else if (key === 'Enter' && ready) onSubmit();
    else return false;
    return true;
  });
  return (
    <>
      <div className="ph-pin" role="status" aria-label={fill(t('pin.digits'), { n: String(length) })}>
        {/* ⚠️ Changed by 05a v1.0.14 (HA-11, QA28 #10): one dot per digit typed */}
        {Array.from({ length: pinDotCount(length) }, (_, i) => (
          <span key={i} className={i < length ? 'on' : ''} />
        ))}
      </div>
      <div ref={keysRef} className="tk-keypad" dir="ltr">
        {DIGITS.map((d) => (
          <button key={d} type="button" disabled={disabled} onClick={() => pad.press(d)}>
            {d}
          </button>
        ))}
        <button type="button" className="dk-u4-pinok" disabled={!ready} aria-label={label} onClick={onSubmit}>
          {ready && <Ico n="check" />}
        </button>
        <button type="button" disabled={disabled} onClick={() => pad.press('0')}>
          0
        </button>
        <button type="button" disabled={disabled} aria-label={t('pin.delete')} onClick={() => pad.back()}>
          ⌫
        </button>
      </div>
    </>
  );
}

export function PhoneApprovals(p: PhoneApprovalsProps) {
  const pad = useMemo(() => createPinPad(p.link), [p.link]);
  useEffect(() => () => pad.dispose(), [pad]);
  const up = useSyncExternalStore(p.link.subscribe, () => p.link.isUp());
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [step, setStep] = useState<Step>({ k: 'card' });
  const [message, setMessage] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const clock = (ms: number) => clockText(ms, p.utcOffsetMs);

  const open = p.requests.filter((r) => !answered.has(r.alert_id));
  const current = open.find((r) => r.alert_id === currentId) ?? open[0] ?? null;
  const rest = open.filter((r) => r !== current);
  // ⚠️ 12r v0.10 §3.7a: whose the cash was, of the card on screen only
  const [whoseOf, setWhoseOf] = useState<{ id: string; w: CashWhose } | null>(null);
  const whose = whoseOf !== null && whoseOf.id === current?.alert_id ? whoseOf.w : null;
  const back = useDoorReturn(current ?? { kind: '', alert_id: '' });
  // ⚠️ 01d v1.3.37 QA24-3: the card whose answer is on its way, while the person stays on it; picking another card
  // clears it, so that card's late outcome never moves or resets the card picked since
  const sentOn = useRef<string | null>(null);

  const go = (next: Step) => {
    setMessage(null);
    setPinError(null);
    setLocked(false);
    pad.clear();
    setStep(next);
  };
  const pick = (id: string) => {
    sentOn.current = null;
    setCurrentId(id);
    go({ k: 'card' });
  };

  // 01d AnswerSheet `settle`, unchanged in meaning
  const settle = (r: PhoneRequest, outcome: AnswerOutcome, where: Step['k']) => {
    if (sentOn.current !== r.alert_id) {
      // another card was picked meanwhile: this one leaves the list once answered; the card on screen stays as it is
      if (outcome.ok || outcome.code === 'REQUEST_NOT_PENDING' || outcome.code === 'ALERT_NOT_FOUND') setAnswered((s) => new Set([...s, r.alert_id]));
      return;
    }
    if (outcome.ok) {
      setAnswered((s) => new Set([...s, r.alert_id]));
      setCurrentId(null);
      go({ k: 'card' });
      return;
    }
    switch (outcome.code) {
      case 'IN_FLIGHT':
      case 'NETWORK':
        return;
      case 'REQUEST_NOT_PENDING':
      case 'ALERT_NOT_FOUND':
        setAnswered((s) => new Set([...s, r.alert_id]));
        setCurrentId(null);
        go({ k: 'card' });
        setMessage(outcome.message);
        return;
      case 'REQUEST_PIN_REQUIRED':
        go({ k: 'pin', decision: step.k === 'pin' ? step.decision : r.yes });
        return;
      case 'PIN_INVALID':
      case 'SERVICE_UNAVAILABLE':
        setPinError(outcome.message);
        return;
      case 'PIN_LOCKED_OUT':
      case 'DEVICE_LOCKED_OUT':
        setPinError(outcome.message);
        setLocked(true);
        return;
      default:
        if (where === 'pin') setStep({ k: 'card' });
        setPinError(null);
        setMessage(outcome.message);
    }
  };
  const values = useRef<DecisionValues | undefined>(undefined);
  const send = async (r: PhoneRequest, decision: Decision, method: 'session' | 'pin') => {
    setBusy(true);
    setMessage(null);
    sentOn.current = r.alert_id;
    const decision_values = decision === r.yes ? values.current : undefined;
    const outcome = await p.sender.answer({ alert_id: r.alert_id, decision, method, ...(decision_values === undefined ? {} : { decision_values }) }, method === 'pin' ? pad : undefined, { requester_name: r.requester_name, kind: r.kind });
    setBusy(false);
    settle(r, outcome, method === 'pin' ? 'pin' : 'card');
  };
  const choose = (r: PhoneRequest, decision: Decision, decided?: DecisionValues) => {
    if (!up || busy) return;
    values.current = decided;
    if (r.needs_pin) go({ k: 'pin', decision });
    else void send(r, decision, 'session');
  };

  const sub = dt('appr.waiting_n', { n: String(open.length) });
  let body: ReactNode;
  if (current === null)
    body = (
      <div className="ph-card dk-u4-empty">
        <Ico n="check" />
        <b>{t('requests.empty')}</b>
        <small className="muted">{t('requests.empty_sub')}</small>
      </div>
    );
  else
    body = (
      <>
        <div className="ph-card" data-alert-id={current.alert_id}>
          <Facts r={current} clock={clock} />
          {current.kind === DOOR_RETURN && step.k === 'card' && <DoorReturnFacts r={back} order={billText(current)} whose={whose} onWhose={(w) => setWhoseOf({ id: current.alert_id, w })} locked={!up || busy} />}
          {!up && (
            <div className="tk-hint dk-u4-err" role="alert">
              <Ico n="wifioff" cls="ico ico--sm" />
              {t('answer.error.offline')}
            </div>
          )}
          {up && message !== null && (
            <div className="tk-hint dk-u4-err" role="alert">
              <Ico n="warn" cls="ico ico--sm" />
              {message}
            </div>
          )}
          {step.k === 'pin' ? (
            <>
              <b className="dk-u4-center">{step.decision === current.yes ? dt('appr.pin') : fill(t('answer.pin_title_reject'), { name: p.meName })}</b>
              {pinError !== null && (
                <div className="tk-hint dk-u4-err" role="alert">
                  <Ico n={locked ? 'lock' : 'warn'} cls="ico ico--sm" />
                  {pinError}
                </div>
              )}
              <PinPadView pad={pad} up={up} locked={locked} label={step.decision === current.yes ? yesLabel(current) : noLabel(current)} onSubmit={() => void send(current, step.decision, 'pin')} />
            </>
          ) : (
            <div className="ph-acts">
              <button type="button" className="tk-btn tk-btn--lg" {...off(!up || busy)} onClick={() => choose(current, current.no)}>
                {noLabel(current)}
              </button>
              {isRiderShort(current) ? (
                <>
                  <button type="button" className="tk-btn tk-btn--lg" data-short-loss {...off(!up || busy)} onClick={() => choose(current, current.yes, { book_as_owed: false })}>
                    {t('answer.short_loss')}
                  </button>
                  <button type="button" className="tk-btn tk-btn--lg tk-btn--ok" data-short-owed {...off(!up || busy)} onClick={() => choose(current, current.yes, { book_as_owed: true })}>
                    <Ico n="check" />
                    {fill(t('answer.short_owed'), { name: riderOf(current) })}
                  </button>
                </>
              ) : current.kind === DOOR_RETURN ? (
                <button type="button" className="tk-btn tk-btn--lg tk-btn--ok" data-door-approve="" {...off(!up || busy || !mayApprove(back, whose))} onClick={() => mayApprove(back, whose) && choose(current, current.yes, whoseValues(back, whose))}>
                  <Ico n="shield" />
                  {back?.ask_whose === true && whose === null ? t('dpay.card.first') : yesLabel(current)}
                </button>
              ) : (
                <button type="button" className="tk-btn tk-btn--lg tk-btn--ok" {...off(!up || busy)} onClick={() => choose(current, current.yes)}>
                  <Ico n="check" />
                  {yesLabel(current)}
                </button>
              )}
            </div>
          )}
        </div>
        {step.k === 'card' && rest.map((r) => <MiniCard key={r.alert_id} r={r} onOpen={() => pick(r.alert_id)} />)}
      </>
    );

  return (
    <div className="dk-root dk-root--phone dk-u4-phone" data-phone="approve">
      <PhoneTop title={dt('appr.title')} sub={sub} count={p.inboxCount} onBack={p.onBack} onInbox={p.onInbox} />
      <div className="ph-b">
        {/* ⚠️ 01d v1.3.41 QA26-3 (integration): the alert band at the top of the page's scrolling region */}
        <AlertBandSlot />
        {body}
      </div>
    </div>
  );
}
