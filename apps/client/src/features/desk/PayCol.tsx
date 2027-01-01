import { language, piece } from '../../i18n';
import type { ReactNode } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { dt, DtText, TText, type DeskKey } from './i18n';
import { Chip, Ico, Kbd, Money, Num, off, Rs } from './parts';
import { breakdown, majorOf, minorOf, quickNotes } from './format';
import { pct } from './BillCol';
import type { DeskMethod } from './keymap';
import type { PaymentModeRow } from './data/types';
import type { BillPrint } from '../billing/contracts';
import { followDocument } from '../print/follow';
import type { LiveBus } from '../staff/shell/live';

// 05 v1.0.43 DU-8 – DU-13 (frames DeskBill, DeskPayCash*, DeskPayCard, DeskCardBadCode, DeskPayQR,
// DeskPaid, DeskPrintFailed, DeskNoShift): the pay column (gen/core.py `methods`, `notes`, `pad`, `pay_pick`,
// `pay_cash`, `pay_card`, `pay_done`; frames_more.py `pay_qr`). Every amount is the hub's (or the PHASE 1 fixture's).

export interface MethodTotals {
  cash: { due: number | null; rate: number | null; off?: ReactNode };
  card: { due: number | null; rate: number | null };
  qr: { due: number | null; rate: number | null } | null;
}

const METHOD: Record<DeskMethod, { icon: 'cash' | 'card' | 'qr'; lab: DeskKey; key: string; sub: DeskKey }> = {
  cash: { icon: 'cash', lab: 'pay.cash', key: '/', sub: 'pay.cash_sub' },
  card: { icon: 'card', lab: 'pay.card', key: '*', sub: 'pay.card_sub' },
  qr: { icon: 'qr', lab: 'pay.qr', key: '−', sub: 'pay.qr_sub' },
};

export function Methods({ sel, totals, compact, disabled, onPick }: { sel: DeskMethod | null; totals: MethodTotals; compact?: boolean; disabled?: boolean; onPick: (m: DeskMethod) => void }) {
  const items: DeskMethod[] = totals.qr === null ? ['cash', 'card'] : ['cash', 'card', 'qr'];
  return (
    <div className={`dk-how${totals.qr !== null ? ' dk-how--3' : ''}`}>
      {items.map((m) => {
        const d = METHOD[m];
        const tt = m === 'qr' ? totals.qr! : totals[m];
        const cashOff = m === 'cash' && totals.cash.off !== undefined;
        const isOff = disabled === true || cashOff || tt.due === null;
        return (
          <button key={m} type="button" className={`dk-method${compact ? ' dk-method--compact' : ''}${sel === m ? ' is-sel' : ''}`} {...off(isOff)} onClick={() => !isOff && onPick(m)} data-method={m}>
            <span className="lab">
              <Ico n={d.icon} />
              {dt(d.lab)}
              <Kbd k={d.key} />
            </span>
            {tt.due === null ? <span className="money">—</span> : <Money m={tt.due} />}
            {!compact &&
              (cashOff ? (
                <small className="dk-x-danger">{totals.cash.off}</small>
              ) : (
                <small>
                  <DtText k={d.sub} v={{ n: <Num>{tt.rate === null ? '—' : pct(tt.rate)}</Num> }} />
                </small>
              ))}
          </button>
        );
      })}
    </div>
  );
}

export function Pad({ alpha, onKey }: { alpha?: boolean; onKey: (k: string) => void }) {
  const keys = ['7', '8', '9', '⌫', '4', '5', '6', alpha ? 'A–Z' : '00', '1', '2', '3', '0'];
  return (
    <div className="dk-pad" dir="ltr">
      {keys.map((k) => (
        <button key={k} type="button" onClick={() => onKey(k)}>
          {k}
        </button>
      ))}
    </div>
  );
}

const PaidBtn = ({ label, disabled, onClick, icon = 'check', kbd = true }: { label: ReactNode; disabled: boolean; onClick: () => void; icon?: 'check' | 'card' | null; kbd?: boolean }) => (
  <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--ok dk-paid" {...off(disabled)} onClick={() => !disabled && onClick()} data-paid>
    {icon !== null && <Ico n={icon} />}
    {label}
    {kbd && (
      <>
        {' '}
        <Kbd k="Enter" />
      </>
    )}
  </button>
);

const Why = ({ k, danger, text }: { k?: DeskKey; danger?: boolean; text?: ReactNode }) => (
  <div className={`dk-why${danger ? ' dk-why--danger' : ''}`}>
    <Ico n="warn" />
    {text ?? (k !== undefined ? dt(k) : null)}
  </div>
);

const Err = ({ children }: { children: ReactNode }) => (
  <div className="tk-banner tk-banner--danger dk-x-r14" role="alert">
    <Ico n="warn" />
    <span>{children}</span>
  </div>
);

/**
 * ⚠️ 05 v1.0.55 QA5-11 (R5-11): nothing moves under the finger — a pay panel's message has its place even when there
 * is none (a fixed-height slot, two lines at most), so the keypad, the code field and Paid never jump when a banner
 * ("Pick the card's bank", a refusal) shows or goes. T9: a tap meant for the code field landed on "8" → "8HB100".
 */
const ErrSlot = ({ children }: { children: ReactNode | null }) => (
  <div className="dk-msgslot" data-msgslot="">
    {children !== null && children !== undefined && children !== false ? (
      <div className="tk-banner tk-banner--danger dk-x-r14" role="alert">
        <Ico n="warn" />
        <span>{children}</span>
      </div>
    ) : null}
  </div>
);

export function PayShell({ body, foot }: { body: ReactNode; foot: ReactNode }) {
  return (
    <section className="dk-pay">
      <div className="dk-pay__b">{body}</div>
      <div className="dk-pay__f">{foot}</div>
    </section>
  );
}

/**
 * ⚠️ 05 v1.0.50 S2 (3), (4): one bill, one counter — the pay column of a bill another counter is taking payment for:
 * no methods, no keypad, Paid off. `text` says who ("Counter 1 (Sana) is taking payment · 0:42") or, on the counter it
 * was taken from, "Taken over by Ali at 10:21. Don't take money for this bill."; "I'll take it" asks first.
 */
export function PayFrozen({ text, taken, onTake, disabled }: { text: ReactNode; taken: boolean; onTake: () => void; disabled?: boolean }) {
  return (
    <PayShell
      body={
        <div className={`tk-banner ${taken ? 'tk-banner--danger' : 'tk-banner--warn'} dk-hold`} role="status" data-hold={taken ? 'taken' : 'other'}>
          <Ico n={taken ? 'warn' : 'lock'} />
          <span className="grow">{text}</span>
          {/* ⚠️ 05 v1.0.55 QA5-5 (R5-5): readable on the red and the amber banner (was white on white) */}
          <button type="button" className="tk-btn tk-btn--lg dk-hold__take" {...off(disabled === true)} onClick={() => disabled !== true && onTake()} data-take-over>
            {t('billing.desk.hold.take')}
          </button>
        </div>
      }
      // ⚠️ 05 v1.0.55 QA5-31 (R5-31): a frozen counter shows no Paid button at all (not even a disabled one)
      foot={null}
    />
  );
}

export function PayPick({ totals, disabled, why, whyDanger, whyText, onPick, top, footTop, onMixed }: { totals: MethodTotals; disabled: boolean; why: DeskKey | null; whyDanger?: boolean; whyText?: ReactNode; onPick: (m: DeskMethod) => void; top?: ReactNode; footTop?: ReactNode; onMixed?: () => void }) {
  return (
    <PayShell
      body={
        <>
          {/* ⚠️ 05 v1.0.58 QA6-20 (R6-20): the question sits in the pay screens' fixed message slot — the method tiles
              start at the same place before and after a method is picked (they moved 57 px) */}
          <div className="dk-msgslot dk-msgslot--q">
            <h2 className="dk-q">{dt('pay.how')}</h2>
          </div>
          {top}
          <Methods sel={null} totals={totals} disabled={disabled} onPick={onPick} />
          <div className="tk-hint">
            <Ico n="info" cls="ico ico--sm" />
            {dt('pay.say')}
          </div>
          <button type="button" className="tk-btn tk-btn--quiet dk-x-start" {...off(disabled || onMixed === undefined)} onClick={() => !disabled && onMixed?.()}>
            <Ico n="split" />
            {dt('pay.mixed')}
          </button>
        </>
      }
      foot={
        <>
          {footTop}
          {whyText != null ? <Why text={whyText} danger /> : why !== null && <Why k={why} danger={whyDanger} />}
          <PaidBtn label={dt('pay.pick_first')} disabled onClick={() => undefined} kbd={false} />
        </>
      }
    />
  );
}

/** ⚠️ 05 v1.0.47 QA-26 (F34, frame MixedPay): part one way, the rest another — the first method and its amount, then
 *  the method of the rest. The amount is taken first (AddPayment of that part, the bill stays open), then the second
 *  method's panel pays what the hub says is left. */
export interface MixedProps {
  totals: MethodTotals;
  first: DeskMethod;
  then: DeskMethod;
  /** minor; null = nothing typed */
  amount: number | null;
  onFirst: (m: DeskMethod) => void;
  onThen: (m: DeskMethod) => void;
  onPad: (k: string) => void;
  onBack: () => void;
  onNext: () => void;
}

export function PayMixed(p: MixedProps) {
  const items: DeskMethod[] = p.totals.qr === null ? ['cash', 'card'] : ['cash', 'card', 'qr'];
  const dueOf = (m: DeskMethod) => (m === 'qr' ? (p.totals.qr?.due ?? null) : p.totals[m].due);
  const firstDue = dueOf(p.first);
  const ok = p.amount !== null && p.amount > 0 && firstDue !== null && p.amount < firstDue;
  const thenDue = dueOf(p.then);
  const name = (m: DeskMethod) => dt(METHOD[m].lab);
  const chips = (sel: DeskMethod, on: (m: DeskMethod) => void, skip: DeskMethod | null) => (
    <div className={`dk-reasons${items.length - (skip === null ? 0 : 1) === 2 ? ' dk-reasons--2' : ''}`}>
      {items
        .filter((m) => m !== skip)
        .map((m) => (
          <button key={m} type="button" className={m === sel ? 'is-sel' : ''} aria-pressed={m === sel} {...off(dueOf(m) === null)} onClick={() => dueOf(m) !== null && on(m)}>
            {name(m)}
          </button>
        ))}
    </div>
  );
  return (
    <section className="dk-pay dk-mixed">
      <div className="dk-pay__b">
        <h2 className="dk-q">{dt('pay.mixed')}</h2>
        <div className="dk-fld" data-first>
          <label>{t('billing.desk.mixed_first')}</label>
          {chips(p.first, p.onFirst, null)}
        </div>
        <div className="dk-due">
          <span>
            {t('billing.desk.mixed_amount')}
            {firstDue !== null && (
              <small>
                <TText k="billing.desk.mixed_of" v={{ amount: <Rs m={firstDue} />, method: name(p.first) }} />
              </small>
            )}
          </span>
          {p.amount === null ? (
            <span className="money dk-x-faint" dir="ltr">
              Rs 0
            </span>
          ) : (
            // ⚠️ 05 v1.0.86 QA21-33: a typed box (Ctrl+A selects it only)
            <span data-typed-box="mixed">
              <Money m={p.amount} />
            </span>
          )}
        </div>
        <div className="dk-fld" data-then>
          <label>{t('billing.desk.mixed_then')}</label>
          {chips(p.then, p.onThen, p.first)}
        </div>
        {/* ⚠️ 05 v1.0.48 QB-11 (R2-23): the rest by the second method, live — the second method's due on the part of the
            bill the first amount leaves (its own tax: thenDue × (firstDue − amount) / firstDue, whole rupees); the hub's
            figure replaces it once the first part is in */}
        {ok && thenDue !== null ? (
          <div className="tk-hint" data-rest>
            <TText k="billing.desk.mixed_rest_live" v={{ amount: <Rs m={Math.round((thenDue * (firstDue - p.amount!)) / firstDue / 100) * 100} />, method: name(p.then).toLowerCase() }} />
          </div>
        ) : (
          <div className="tk-hint">
            <Ico n="info" cls="ico ico--sm" />
            {t('billing.desk.mixed_rest')}
          </div>
        )}
        <Pad onKey={p.onPad} />
      </div>
      <div className="dk-pay__f">
        <div className="row">
          <button type="button" className="tk-btn tk-btn--lg" onClick={p.onBack}>
            <Ico n="back" cls="ico flip" />
            {dt('common.back')}
          </button>
          <button type="button" className="tk-btn tk-btn--xl tk-btn--ok grow" {...off(!ok)} onClick={() => ok && p.onNext()} data-next>
            <TText k="billing.desk.mixed_next" v={{ amount: <Rs m={p.amount ?? 0} />, method: name(p.first).toLowerCase() }} />
          </button>
        </div>
      </div>
    </section>
  );
}

/** ⚠️ 05 v1.0.55 QA5-38 (R5-38): during an outage the amount is "Hub offline", never "To pay Rs 0" */
const Due = ({ due, off }: { due: number; off?: boolean | undefined }) =>
  off === true ? (
    <div className="dk-due" data-due-offline="">
      {/* ⚠️ 05 v1.0.76 QA17 NIT 26: "To pay · ⌁ Hub offline", never "Hub offline ⌁ Hub offline" */}
      <span>{dt('pay.to_pay')}</span>
      <span className="row dk-x-gap6">
        <Ico n="wifioff" />
        {dt('shell.offline')}
      </span>
    </div>
  ) : (
    <div className="dk-due">
      <span>
        {dt('pay.to_pay')}
        <small>{dt('pay.say')}</small>
      </span>
      <Money m={due} />
    </div>
  );

export interface CashProps {
  /** ⚠️ 05 v1.0.55 QA5-38: the hub is offline — the amount reads "Hub offline" */
  offline?: boolean;
  totals: MethodTotals;
  due: number;
  /** what the customer gave, minor (null: nothing typed) */
  gave: number | null;
  noteSel: 'exact' | number | null;
  why: DeskKey | null;
  /** ⚠️ 05 v1.0.105 PC-1: the bill's block with its dish, in words (over `why`) */
  whyText?: string | null;
  whyDanger?: boolean;
  err: ReactNode | null;
  busy: boolean;
  doneDisabled: boolean;
  showPad: boolean;
  onMethod: (m: DeskMethod) => void;
  onNote: (n: 'exact' | number) => void;
  onGave: (minor: number) => void;
  onPad: (k: string) => void;
  onPaid: () => void;
  /** lane U2: the payments on a bill (MixedPay) / the people of a split (SplitPay) above the panel */
  top?: ReactNode;
  /** lane U2: "2 people left · Rs 4,206 · Change split" above Paid (SplitPay) */
  footTop?: ReactNode;
  /** lane U2: "Paid · Person 2" */
  paidLabel?: ReactNode;
  /** ⚠️ 05 v1.0.48 QB-4 (R2-10, R2-Q4): the change is over the biggest note and not yet confirmed — "Is that right?" on
   *  the panel the moment the amount is typed or picked (Paid opens the same question until it is answered) */
  bigAsk?: { onFix: () => void; onYes: () => void } | null;
}

export function PayCash(p: CashProps) {
  const dueM = majorOf(p.due);
  const gaveM = p.gave === null ? null : majorOf(p.gave);
  const short = gaveM !== null && gaveM < dueM;
  const change = gaveM !== null && !short ? gaveM - dueM : null;
  // ⚠️ 05 v1.0.50 S4: no round-the-change helper (removed; was QA-29 F4 / R2-6)
  const notes = quickNotes(dueM);
  const noteBtns: ReactNode[] = [
    <button key="exact" type="button" className={p.noteSel === 'exact' ? 'is-sel' : ''} onClick={() => p.onNote('exact')}>
      {dt('pay.exact')}
      <small dir="ltr">{`Rs ${dueM.toLocaleString('en-US')}`}</small>
    </button>,
    ...notes.map((v) => (
      <button key={v} type="button" className={p.noteSel === v ? 'is-sel' : ''} dir="ltr" onClick={() => p.onNote(v)}>
        {`Rs ${v.toLocaleString('en-US')}`}
      </button>
    )),
  ];
  while (noteBtns.length < 4) noteBtns.push(<button key={`h${noteBtns.length}`} type="button" aria-disabled="true" className="dk-x-hide" />);
  return (
    <PayShell
      body={
        <>
          <ErrSlot>{p.err}</ErrSlot>
          {p.top}
          <Methods sel="cash" totals={p.totals} compact onPick={p.onMethod} />
          <Due due={p.due} off={p.offline} />
          <div className="tk-notes">{noteBtns}</div>
          <div className="tk-tendered">
            <span>
              {dt('pay.gave')} <Kbd k={language() === 'ur' ? 'لکھیں' : 'type'} />
            </span>
            {!p.showPad ? (
              // lane U4 (DU-26, frame TabletPayAtTable): keypad hidden — a number field, so the tablet keyboard pops
              <input
                className="money"
                dir="ltr"
                inputMode="numeric"
                aria-label={dt('pay.gave')}
                placeholder="Rs 0"
                value={p.gave === null ? '' : `Rs ${majorOf(p.gave).toLocaleString('en-US')}`}
                onKeyDown={(e) => e.stopPropagation()}
                onChange={(e) => p.onGave(minorOf(Number(e.target.value.replace(/\D/g, '').slice(0, 7))))}
              />
            ) : p.gave !== null ? (
              // ⚠️ 05 v1.0.86 QA21-33: a typed box (Ctrl+A selects it only)
              <span data-typed-box="gave">
                <Money m={p.gave} />
              </span>
            ) : (
              <span className="money dk-x-faint" dir="ltr">
                Rs 0
              </span>
            )}
          </div>
          {/* ⚠️ 05 v1.0.61 QA8-NIT: one slot for Short / Change, its height kept (the keypad never jumps) */}
          <div className="dk-cash-out" data-cash-out>
          {short && (
            <div className="tk-change tk-change--short">
              <span>{dt('pay.short')}</span>
              <Money m={p.due - p.gave!} />
            </div>
          )}
          {change !== null && (
            <>
              <div className="tk-change">
                <span>{dt('pay.change')}</span>
                <Money m={minorOf(change)} />
              </div>
              <div className="dk-give">
                {change > 0 && <>{dt('pay.notes')} </>}
                {breakdown(change).map(([v, c]) => (
                  <Chip key={v}>{piece(`${c} × ${v.toLocaleString('en-US')}`)}</Chip>
                ))}
                {gaveM! >= 5000 && (
                  <Chip tone="warn" icon="warn">
                    {dt('pay.big_note')}
                  </Chip>
                )}
              </div>
              {p.bigAsk != null && (
                <div className="tk-banner tk-banner--warn dk-cashask" role="alert" data-cash-ask>
                  <Ico n="warn" />
                  <span className="grow">
                    <b>{dt('cashok.title')}</b> <DtText k="cashok.p" v={{ g: <Rs m={p.gave!} />, d: <Rs m={p.due} />, c: <Rs m={minorOf(change)} /> }} />
                  </span>
                  <button type="button" className="tk-btn tk-btn--primary" onClick={p.bigAsk.onFix}>
                    <Ico n="edit" />
                    {dt('cashok.fix')}
                  </button>
                  <button type="button" className="tk-btn" onClick={p.bigAsk.onYes}>
                    <DtText k="cashok.yes" v={{ c: <Rs m={minorOf(change)} /> }} />
                  </button>
                </div>
              )}
            </>
          )}
          </div>
          {p.showPad && <Pad onKey={p.onPad} />}
        </>
      }
      foot={
        <>
          {p.footTop}
          {p.whyText != null ? <Why text={p.whyText} danger /> : p.why !== null && <Why k={p.why} danger={p.whyDanger} />}
          {short ? (
            <PaidBtn label={<DtText k="pay.short_btn" v={{ n: <Rs m={p.due - p.gave!} /> }} />} disabled onClick={() => undefined} icon={null} kbd={false} />
          ) : (
            <PaidBtn label={p.paidLabel ?? dt('pay.paid')} disabled={p.why !== null || p.whyText != null || p.doneDisabled || p.busy || p.gave === null} onClick={p.onPaid} />
          )}
        </>
      }
    />
  );
}

export interface CardProps {
  /** ⚠️ 05 v1.0.55 QA5-38: the hub is offline — the amount reads "Hub offline" */
  offline?: boolean;
  totals: MethodTotals;
  due: number;
  code: string;
  codeBad: boolean;
  err: ReactNode | null;
  sending: boolean;
  onMethod: (m: DeskMethod) => void;
  onPad: (k: string) => void;
  onDeclined: () => void;
  onPaid: () => void;
  /** lane U2 (SplitPay): the people above, "n people left" above Paid, "Paid · Person n"; the split panel drops the
   *  To pay row and the code hint as the frame does */
  top?: ReactNode;
  footTop?: ReactNode;
  paidLabel?: ReactNode;
  split?: boolean;
  /** ⚠️ 05 v1.0.50 S1: the branch's card methods when there is more than one ("Card · HBL", "Card · Meezan") — picked
   *  like a wallet; null = one card method */
  cards?: { list: PaymentModeRow[]; sel: string | null; onPick: (mode_id: string) => void } | null;
  /** ⚠️ 05 v1.0.50 S1: the method's name when its reference rule is its own (not the 6-character default) */
  ownRule?: string | null;
  /** ⚠️ 05 v1.0.48 QB-1: Paid can't go on (the reason is `err`) */
  locked?: boolean;
}

/**
 * ⚠️ 05 v1.0.50 S1 (owner 2026-11-30 DESK simplify): card machines are not a product concept — Card → code → Paid. No
 * machine picker, no "card on the machine" lane or busy state (frames DeskPayCard's machine lines and DeskCardBusy no
 * longer match). With several card methods each is its own button, picked like a wallet.
 */
export function PayCard(p: CardProps) {
  const n = p.code.length;
  return (
    <PayShell
      body={
        <>
          <ErrSlot>{p.err}</ErrSlot>
          {p.top}
          <Methods sel="card" totals={p.totals} compact onPick={p.onMethod} />
          {p.split !== true && <Due due={p.due} off={p.offline} />}
          {p.cards != null && (
            <div className="dk-fld" data-card-methods="">
              <label>{t('billing.card_method.pick')}</label>
              <div className={`dk-reasons${p.cards.list.length === 2 ? ' dk-reasons--2' : ' dk-reasons--3'}`}>
                {p.cards.list.map((m) => (
                  <button key={m.mode_id} type="button" className={`dk-x-gap8${m.mode_id === p.cards!.sel ? ' is-sel' : ''}`} aria-pressed={m.mode_id === p.cards!.sel} data-card-method={m.mode_id} onClick={() => p.cards!.onPick(m.mode_id)}>
                    <Ico n="card" cls="ico ico--sm" />
                    {methodName(m)}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="dk-fld">
            <label>{dt('card.code')}</label>
            <div className={p.codeBad ? 'dk-ref dk-ref--err' : 'dk-ref'}>
              <span>
                <Ico n="card" />
              </span>
              <b dir="ltr" data-code data-typed-box="code">
                {p.code}
              </b>
              <span className="cur" />
            </div>
            {(p.split !== true || p.codeBad) && (
              <small className="muted dk-x-hint15">
                {p.ownRule != null
                  ? p.codeBad
                    ? fill(t('billing.card_method.code_bad'), { name: p.ownRule })
                    : null
                  : p.codeBad
                    ? dt('card.code_bad').replace('5', String(n))
                    : dt('card.code_hint')}
              </small>
            )}
          </div>
          <Pad alpha onKey={p.onPad} />
        </>
      }
      foot={
        <>
          {p.footTop}
          {p.split !== true && (
            <button type="button" className="tk-btn tk-btn--lg dk-x-stretch" onClick={p.onDeclined}>
              <Ico n="x" />
              {dt('card.failed')}
            </button>
          )}
          <PaidBtn label={p.paidLabel ?? dt('pay.paid')} disabled={p.locked === true || p.codeBad || n === 0 || p.sending} onClick={p.onPaid} />
        </>
      }
    />
  );
}

export interface QrProps {
  /** ⚠️ 05 v1.0.55 QA5-38: the hub is offline — the amount reads "Hub offline" */
  offline?: boolean;
  totals: MethodTotals;
  due: number;
  wallets: PaymentModeRow[];
  wallet: string | null;
  reference: string;
  qrImage: ReactNode;
  err: ReactNode | null;
  sending: boolean;
  onMethod: (m: DeskMethod) => void;
  onWallet: (mode_id: string) => void;
  /** ⚠️ 05 FB-8 (owner D-12; QA R3-16): no adapter → "Final bill", the rest small */
  paidLabel?: ReactNode;
  onPaid: () => void;
  /** ⚠️ 05 v1.0.48 QB-1: Paid can't go on (the reason is `err`) */
  locked?: boolean;
  /** ⚠️ 05 v1.0.103 FB-12: the Final with {AUTHORITY} / Final bill row above Paid */
  footTop?: ReactNode;
}

const WALLET_KEY: Record<string, DeskKey> = { easypaisa: 'qr.w.easypaisa', jazzcash: 'qr.w.jazzcash', bank_raast: 'qr.w.bank' };
/** a static-QR mode's app by name (the hand-off's names for the known wallets, else the owner's mode name) */
export const walletName = (m: Pick<PaymentModeRow, 'wallet' | 'name'>) => (m.wallet !== null && WALLET_KEY[m.wallet] ? dt(WALLET_KEY[m.wallet]!) : m.name);

/**
 * ⚠️ 05 v1.0.52 QA4-6 (R4-6, R4-14, S1): the FULL name of a payment method, the same everywhere (Paid list, done screen,
 * receipt panel, payments on a bill, the return dialog): "Cash"; a card method by its bank — "Card · HBL" (a mode named
 * "Card · Meezan" or just "Card" as it is); a wallet by its app. `kind` from the modes the desk read when known, else
 * from the built-in ids (`cash`, `card`).
 */
export function methodName(m: { mode_id: string; name: string; kind?: string | null; wallet?: string | null }): string {
  // ⚠️ 05 v1.0.76 QA17-20: a mode named "Card …" read without its kind is a card too ("Card · HBL" → "کارڈ · HBL")
  const kind = m.kind ?? (m.mode_id === 'cash' ? 'cash' : m.mode_id === 'card' || /^card\b/i.test(m.name) ? 'card' : null);
  if (kind === 'cash') return dt('pay.cash');
  if (kind === 'card') {
    const card = dt('pay.card');
    // the "Card" word in the reader's language; the bank as the owner named it ("Card · Meezan" / "HBL" → "Card · HBL")
    const bank = m.name.replace(/^card\b\s*(·\s*)?/i, '').trim();
    return bank === '' || bank === card ? card : `${card} · ${bank}`;
  }
  return walletName({ wallet: (m.wallet ?? null) as PaymentModeRow['wallet'], name: m.name });
}

export function PayQr(p: QrProps) {
  const w = p.wallets.find((x) => x.mode_id === p.wallet) ?? null;
  const wName = w === null ? '' : w.wallet !== null && WALLET_KEY[w.wallet] ? dt(WALLET_KEY[w.wallet]!) : w.name;
  return (
    <PayShell
      body={
        <>
          <ErrSlot>{p.err}</ErrSlot>
          <Methods sel="qr" totals={p.totals} compact onPick={p.onMethod} />
          <Due due={p.due} off={p.offline} />
          <div className="dk-fld">
            <label>{dt('qr.wallet')}</label>
            <div className="dk-reasons dk-reasons--3">
              {p.wallets.map((m) => (
                <button key={m.mode_id} type="button" className={`dk-x-gap8${m.mode_id === p.wallet ? ' is-sel' : ''}`}  onClick={() => p.onWallet(m.mode_id)}>
                  <Ico n="qr" cls="ico ico--sm" />
                  {m.wallet !== null && WALLET_KEY[m.wallet] ? dt(WALLET_KEY[m.wallet]!) : m.name}
                </button>
              ))}
            </div>
          </div>
          {w !== null && (
            <div className="dk-qrbox">
              {p.qrImage !== null && <span className="qr">{p.qrImage}</span>}
              <div>
                <b>
                  <Ico n="tv" cls="ico ico--sm" /> {dt('qr.on_screen', { n: wName })}
                </b>
                <Money m={p.due} />
                <small>
                  <DtText k="qr.on_screen_p" v={{ n: <Rs m={p.due} /> }} />
                </small>
              </div>
            </div>
          )}
          <div className="dk-fld">
            <label>{dt('qr.ref')}</label>
            <div className="dk-ref">
              <span>
                <Ico n="qr" />
              </span>
              <b dir="ltr" className="dk-x-refbig" data-ref data-typed-box="ref">
                {p.reference}
              </b>
              <span className="cur" />
            </div>
          </div>
          <div className="tk-hint">
            <Ico n="shield" cls="ico ico--sm" />
            {dt('qr.verify_note')}
          </div>
        </>
      }
      foot={
        <>
          {p.footTop}
          <PaidBtn label={p.paidLabel ?? dt('qr.paid')} disabled={p.locked === true || w === null || p.reference.trim() === '' || p.sending} onClick={p.onPaid} />
        </>
      }
    />
  );
}

/** DU-32 (A-12): the receipt as the hub says — printing, no bill printer on the route, or a failed job with its reason */
export type ReceiptState = { state: 'ok'; printer?: string | null } | { state: 'printed'; printer: string | null } | { state: 'none' } | { state: 'failed'; error: string | null; printer: string | null };

/**
 * ⚠️ 05 v1.0.62 QA9-1 (R9-1; 03c v1.0.21 PQ9-1): THE receipt line's state, from the bill's `prints[]` (the hub's one
 * not-printed rule: 'failed' = the job's send failed, or its printer's did, or it has an open printer problem) — the
 * done screen and the Paid view read it. null: no receipt job known yet. Never "printed" without the hub's ack.
 */
export function receiptStateOf(prints: readonly BillPrint[]): ReceiptState | null {
  const job = prints.filter((x) => x.doc_kind === 'receipt').at(-1);
  if (job === undefined) return null;
  if (job.state === 'printed') return { state: 'printed', printer: job.printer_name };
  if (job.state === 'failed') return { state: 'failed', error: job.last_error, printer: job.printer_name };
  return { state: 'ok', printer: job.printer_name };
}

/**
 * ⚠️ 05 v1.0.70 QA12-2 (R11-2 / R10-2): THE follow of a receipt already queued (`followDocument`, the one print-state
 * rule) — the desk's done screen and Paid panel and the takeaway pay panel: "Receipt printing" until the printer's ack
 * ("Printed on X") or a failed send ("Not printed · X"); a Not printed receipt goes on being followed until it prints.
 * `read` = the bill view's `prints[]` through `receiptStateOf`. Returns the stop function.
 */
export function followReceipt(live: Pick<LiveBus, 'subscribe'> | null | undefined, job_id: string | null, read: () => Promise<ReceiptState | null>, on: (s: ReceiptState) => void): () => void {
  return followDocument<ReceiptState>({
    live: live ?? null,
    job_id,
    read,
    fromFrame: (state, printer) => (state === 'printed' ? { state: 'printed', printer } : { state: 'failed', error: null, printer }),
    rank: (s) => (s.state === 'printed' || s.state === 'none' ? 2 : s.state === 'failed' ? 1 : 0),
    on,
  });
}

/** ⚠️ 05 v1.0.62 QA9-1: the receipt line's text — "Receipt printing on X" · "Printed on X" · "Not printed · X" */
export function receiptText(r: ReceiptState): string {
  if (r.state === 'none') return t('billing.no_printer');
  if (r.state === 'printed') return fill(t('billing.print.printed'), { printer: r.printer ?? '' });
  if (r.state === 'failed') return r.error === 'paper_out' ? dt('done.receipt_failed') : fill(t('stage.not_printed'), { printer: r.printer ?? '' });
  return r.printer ? fill(t('billing.desk.receipt_on'), { printer: r.printer }) : t('billing.desk.receipt_printing');
}

export interface DoneProps {
  method: DeskMethod | null;
  /** ⚠️ 05 v1.0.47 QA-29 (F29): the wallet's app ("Easypaisa") when paid by QR / wallet */
  wallet?: string | null;
  /** ⚠️ 05 v1.0.62 QA9-10 (R9-10): every method the closed bill took money by, in order (paidParts) — two or more
   *  are all named ("Cash Rs 1,474 · Card · HBL Rs 1,334"), never only the last part's */
  parts?: readonly PaidPart[];
  paid: number;
  gave: number | null;
  change: number;
  invoiceRef: string;
  fiscalNumber: string | null;
  /** ⚠️ 05 v1.0.47 QA-13 (F42): the invoice needs no PRA submission ("Not needed", never "sending…") */
  fiscalNotNeeded?: boolean;
  code: string | null;
  printed: ReceiptState;
  /** ⚠️ 05 v1.0.61 QA8-9 (R8-9): the kitchen printers this bill's tickets wait on (the bill view's `not_printed`) */
  kitchenNotPrinted?: readonly string[];
  next: string | null;
  waitChange: boolean;
  /** ⚠️ 05 v1.0.52 QA4-16: null = Esc kept this screen (no countdown) */
  nextIn: number | null;
  /** ⚠️ 05 v1.0.74 QA16-6: why there is no Next bill (every waiting bill is being paid at another counter) */
  nextNone?: string | null;
  onPrintTo: () => void;
  onReprint: () => void;
  onNext: () => void;
}

export type PaidPart = { name: string; amount: number };

/** ⚠️ 05 v1.0.62 QA9-10 (R9-10): THE place a bill's methods are named on the done screen — its money in, per method, in
 *  the order taken (net of nothing: the in-payments the bill's parts took). */
export function paidParts(
  splits: readonly { payments: readonly { mode_id: string; direction: string; amount_minor: number }[] }[],
  modes: readonly { mode_id: string; name: string; kind?: string | null; wallet?: string | null }[],
): PaidPart[] {
  const out = new Map<string, PaidPart>();
  for (const pay of splits.flatMap((x) => x.payments)) {
    if (pay.direction !== 'in') continue;
    const mode = modes.find((x) => x.mode_id === pay.mode_id);
    const name = mode === undefined ? pay.mode_id : methodName(mode);
    const was = out.get(name);
    out.set(name, { name, amount: (was?.amount ?? 0) + pay.amount_minor });
  }
  return [...out.values()];
}

/** ⚠️ 05 v1.0.105 PC-2: the payment is in, the bill could not close — said until the block goes; its change, once */
export function TakenNote({ text, change }: { text: ReactNode | null; change: number }) {
  return (
    <>
      {text !== null && (
        <div className="tk-banner tk-banner--warn dk-hold" role="status" data-taken="">
          <Ico n="info" />
          <span className="grow">{text}</span>
        </div>
      )}
      {change > 0 && (
        <div className="dk-done__change" data-taken-change="">
          <span>{dt('pay.change')}</span>
          <Money m={change} />
        </div>
      )}
    </>
  );
}

/** `blocked` (PC-2): the money is in but something still stops the close — never "Close it".
 *  `top` also carries the bill's payments (on a reopened bill with Remove: row 9 of 12r §3.7a starts here, QA R-30); `err`: why Remove or Close was refused */
export function PaySettled({ disabled, blocked = false, onClose, footTop, top, whyText, err = null }: { disabled: boolean; blocked?: boolean; onClose: () => void; footTop?: ReactNode; top?: ReactNode; whyText?: ReactNode; err?: ReactNode }) {
  return (
    <PayShell
      body={
        <>
          <div className="dk-msgslot dk-msgslot--q">
            <h2 className="dk-q">{t(blocked ? 'billing.blocks.head' : 'billing.desk.settled_q')}</h2>
          </div>
          {!blocked && (
            <div className="tk-hint" data-settled>
              <Ico n="info" cls="ico ico--sm" />
              {t('billing.desk.settled_hint')}
            </div>
          )}
          {top}
          {err !== null && <ErrSlot>{err}</ErrSlot>}
        </>
      }
      foot={
        <>
          {footTop}
          {whyText != null && <Why text={whyText} danger />}
          <PaidBtn label={t('billing.desk.close_paid')} disabled={disabled} onClick={onClose} />
        </>
      }
    />
  );
}

export function PayDone(p: DoneProps) {
  const parts = p.parts ?? [];
  // ⚠️ 05 v1.0.52 QA4-6: `wallet` carries the method's full name for a card too ("Card · HBL")
  // ⚠️ 05 v1.0.62 QA9-6 (R9-6): no method (a re-close of a bill already paid) → "Already paid"; QA9-10: a mixed bill
  // names every method
  const m =
    p.method === null
      ? t('billing.already_paid')
      : parts.length > 1
        ? parts.map((x) => x.name).join(' + ')
        : p.method === 'cash'
          ? dt('pay.cash')
          : p.method === 'card'
            ? (p.wallet ?? dt('pay.card'))
            : (p.wallet ?? dt('pay.qr'));
  return (
    <section className="dk-pay">
      <div className="dk-done">
        <div className="dk-done__hero">
          <Ico n="checkc" />
          <b>
            <DtText k="done.paid" v={{ n: <Rs m={p.paid} /> }} /> · {m}
          </b>
        </div>
        {p.change > 0 && (
          <div className="dk-done__change">
            <span>{dt('pay.change')}</span>
            <Money m={p.change} />
            <div className="dk-give">
              {breakdown(majorOf(p.change)).map(([v, c]) => (
                <Chip key={v}>{piece(`${c} × ${v.toLocaleString('en-US')}`)}</Chip>
              ))}
            </div>
          </div>
        )}
        <dl className="dk-facts">
          <dt>{dt('done.invoice')}</dt>
          <dd>
            <span className="mono" dir="ltr">
              {p.invoiceRef}
            </span>
          </dd>
          <dt>{dt('done.fiscal')}</dt>
          <dd>{p.fiscalNumber !== null ? <span className="mono" dir="ltr">{p.fiscalNumber}</span> : p.fiscalNotNeeded === true ? t('desk.fiscal.not_needed') : dt('done.fiscal_wait')}</dd>
          <dt>{dt('done.method')}</dt>
          <dd data-paid-by>
            {p.method === null ? (
              t('billing.already_paid')
            ) : parts.length > 1 ? (
              parts.map((x, i) => (
                <span key={x.name}>
                  {i > 0 && ' · '}
                  {x.name} <Rs m={x.amount} />
                </span>
              ))
            ) : p.method === 'cash' ? (
              <>
                {dt('pay.cash')} · {dt('pay.gave')} <Rs m={p.gave ?? p.paid} />
              </>
            ) : p.method === 'card' ? (
              <TText k="billing.desk.method_code" v={{ method: m, code: <Num>{p.code ?? ''}</Num> }} />
            ) : (
              <>
                {p.wallet ?? dt('pay.qr')} · <Num>{p.code ?? ''}</Num>
              </>
            )}
          </dd>
          <dt>
            <Ico n="print" cls="ico ico--sm" />
          </dt>
          <dd>
            {p.printed.state === 'ok' || p.printed.state === 'printed' ? (
              <Chip tone="ok" icon="print">
                {/* ⚠️ 05 v1.0.48 QB-11 (R2-22): this counter's printer, from the close's receipt.printer_name */}
                {receiptText(p.printed)}
              </Chip>
            ) : (
              <>
                <Chip tone="danger" icon="warn">
                  {/* ⚠️ 05 v1.0.62 QA9-1 (R9-1): "Not printed · Counter printer" (03c PQ9-1) */}
                  {receiptText(p.printed)}
                </Chip>
                <button type="button" className="tk-btn dk-x-h48" onClick={p.onPrintTo}>
                  {dt('done.print_to')}
                </button>
              </>
            )}
          </dd>
        </dl>
        {/* ⚠️ 05 v1.0.61 QA8-9 (R8-9): the counter is told a kitchen ticket did not print; it prints when the printer is back */}
        {(p.kitchenNotPrinted ?? []).map((printer) => (
          <div key={printer} className="dk-done__kitchen" data-not-printed>
            <Chip tone="warn" icon="warn">
              {fill(t('billing.desk.kitchen_not_printed'), { printer })}
            </Chip>
          </div>
        ))}
        <span className="grow" />
        <div className="dk-next">
          <Ico n="info" />
          {/* ⚠️ 05 v1.0.76 QA17-16: no free bill to go to → no "opens in 2 s" / "press Enter" beside "All waiting bills are open…" */}
          {/* ⚠️ 05 v1.0.80 QA19-24: the last bill paid (no next bill) → no "opens in 1 s, or press Enter" / "Enter for the next
              one" with nothing to open (the change line stays: it is about the change in their hand) */}
          <span className="grow">{p.next === null && p.nextNone != null ? null : p.change > 0 && p.waitChange ? dt('done.next_change') : p.next === null ? null : p.nextIn === null ? t('billing.desk.done_stay') : <DtText k="done.next_sub" v={{ n: <Num>{p.nextIn}</Num> }} />}</span>
          <button type="button" className="tk-btn" onClick={p.onReprint}>
            <Ico n="print" />
            {dt('done.reprint')}
          </button>
        </div>
        {p.next === null && p.nextNone != null && (
          <p className="dk-next" role="status" data-next-none>
            <Ico n="info" />
            <span className="grow">{p.nextNone}</span>
          </p>
        )}
        {p.next !== null && (
          <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--primary" onClick={p.onNext} data-next>
            <DtText k="done.next" v={{ n: <Num>{p.next}</Num> }} /> <Kbd k="Enter" />
          </button>
        )}
      </div>
    </section>
  );
}

export interface OpenShiftProps {
  amount: number;
  chip: 'empty' | 5000 | 10000 | 'last' | null;
  /** ⚠️ 05 v1.0.47 QA-9: this device's own drawer name; null = not known (no name is made up) */
  drawerName: string | null;
  sending: boolean;
  /** ⚠️ 05 v1.0.47 QA-29 (F47): the drawer's last counted cash (the hub's), offered first; null = not known */
  last?: number | null;
  /** ⚠️ 05 v1.0.47 QA-9: OpenShift refused (DRAWER_IN_USE: "{name}'s shift is open on this drawer") */
  err?: ReactNode | null;
  /** ⚠️ 05 v1.0.48 QB-11 (R2-18): the hub says another shift holds this drawer (404 details `drawer_held_by`) — the
   *  refusal shows first, with no starting cash and no Open */
  held?: ReactNode | null;
  onChip: (c: 'empty' | 5000 | 10000 | 'last') => void;
  onPad: (k: string) => void;
  onOpen: () => void;
}

export function OpenShiftCard(p: OpenShiftProps) {
  if (p.held != null)
    return (
      <section className="dk-pay">
        <div className="dk-pay__b">
          <Err>{p.held}</Err>
          <h2 className="dk-q">{dt('shift.open_t')}</h2>
        </div>
      </section>
    );
  return (
    <section className="dk-pay">
      <div className="dk-pay__b">
        {p.err != null && <Err>{p.err}</Err>}
        <h2 className="dk-q">{dt('shift.open_t')}</h2>
        <p className="muted dk-x-p17">
          {dt('shift.open_p')}
        </p>
        <div className="dk-fld">
          <label>{dt('shift.start_cash')}</label>
          <div className="dk-in is-focus">
            <Ico n="cash" />
            <Money m={p.amount} />
          </div>
        </div>
        <div className="dk-chips">
          {p.last != null && (
            <button type="button" className={p.chip === 'last' ? 'is-sel' : ''} onClick={() => p.onChip('last')}>
              <TText k="billing.desk.last_counted" v={{ amount: <Rs m={p.last} /> }} />
            </button>
          )}
          <button type="button" className={p.chip === 'empty' ? 'is-sel' : ''} onClick={() => p.onChip('empty')}>
            {dt('shift.empty_drawer')}
          </button>
          <button type="button" className={p.chip === 5000 ? 'is-sel' : ''} dir="ltr" onClick={() => p.onChip(5000)}>
            Rs 5,000
          </button>
          <button type="button" className={p.chip === 10000 ? 'is-sel' : ''} dir="ltr" onClick={() => p.onChip(10000)}>
            Rs 10,000
          </button>
        </div>
        <label className="row dk-x-chk">
          <Ico n="checkc" /> {p.drawerName !== null ? fill(t('billing.desk.use_drawer'), { name: p.drawerName }) : t('billing.desk.use_drawer_here')}
        </label>
        <Pad onKey={p.onPad} />
      </div>
      <div className="dk-pay__f">
        <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--primary" {...off(p.sending)} onClick={() => !p.sending && p.onOpen()} data-open-shift-go>
          <Ico n="cash" />
          <DtText k="shift.open_btn" v={{ n: <Rs m={p.amount} /> }} /> <Kbd k="Enter" />
        </button>
      </div>
    </section>
  );
}
