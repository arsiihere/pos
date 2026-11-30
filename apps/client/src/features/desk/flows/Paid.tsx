import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { dt, DtText, TText, type DeskKey } from '../i18n';
import { Chip, Ico, Kbd, Money, Num, Rs, Sec, Tm } from '../parts';
import { RowTitle, shownId } from '../Rail';
import { PayShell, Methods, type MethodTotals } from '../PayCol';
import { breakdown, majorOf } from '../format';
import type { DeskTodayRow, DeskBill } from '../data/types';
import type { ApprovalFacts, FlowReturn, ReturnReason } from '../data/flows-types';
import { previewTotal } from './Discount';
import { Reasons, Shield, Sheet, Waiting, WaitingFoot } from './parts';
import { groupBillLines } from '../../billing/parts';
import { paidBillMinor } from '../model';

// 05 v1.0.43 DU-4, DU-17 (frames PaidToday, PaidTodaySearch, ReopenSheet, ReopenGiveBack, ReturnItemSheet,
// ReturnGiveBack, ReturnGiveBackUrdu; gen/frames_flows.py `paid_rows`, `paid_panel`, `reopen_*`; frames_r2.py
// `return_*`): today's paid bills (DB-11), a picked one's facts and actions, Reopen (a manager says yes; payments stay;
// a lower total shows Give back in notes) and Return an item (DB-12: steppers from 0, whole bill, reason chips, the
// money back live, one approval, then "Gave back · print credit note").

export type PaidMethod = 'cash' | 'card' | 'qr';
export const methodOf = (modeId: string | undefined): PaidMethod => (modeId === 'cash' ? 'cash' : modeId === 'card' || modeId === undefined ? 'card' : 'qr');

function MethodChip({ m }: { m: { mode_id: string; name: string } }) {
  if (m.mode_id === 'cash') return <Chip icon="cash">{dt('pay.cash')}</Chip>;
  if (m.mode_id === 'card') return <Chip tone="info" icon="card">{dt('pay.card')}</Chip>;
  return (
    <Chip tone="info" icon="qr">
      {m.name}
    </Chip>
  );
}

/** frames_flows.py `paid_rows`: one paid bill in the rail */
export function PaidRow({ r, sel, reopened, clock, onPick }: { r: DeskTodayRow; sel: boolean; reopened: boolean; clock: (ms: number) => string; onPick: () => void }) {
  const methods = [...new Map(r.methods.map((m) => [m.mode_id, m])).values()];
  return (
    <button type="button" className={`dk-row dk-t--${r.order_type}${sel ? ' is-sel' : ''}`} onClick={onPick} data-paid-row={r.bill_id}>
      <span className={`dk-id${r.order_type === 'parking' ? ' dk-id--plate' : ''}${r.identifier.includes('+') ? ' dk-id--long' : ''}`} dir="ltr">
        {shownId(r.identifier)}
      </span>
      <span className="dk-row__m">
        <b className="mono dk-u2-inv" dir="ltr">
          {r.invoices[0]?.invoice_ref ?? ''}
        </b>
        <small>
          <Tm>{r.closed_at === null ? '' : clock(r.closed_at)}</Tm>
          {r.taken_by_name !== null && <> · {r.taken_by_name}</>}
        </small>
      </span>
      <span className="dk-row__r">
        {/* ⚠️ 05 v1.0.50 QD-11 (R3-12, F43): the one paid-bill amount — the figure the paid bill's head and footer show */}
        <Money m={paidBillMinor(r)} />
        <span className="row dk-x-gap6">
          {reopened && (
            <Chip tone="warn" icon="undo">
              {dt('paid.reopened')}
            </Chip>
          )}
          {methods.map((m) => (
            <MethodChip key={m.mode_id} m={m} />
          ))}
        </span>
      </span>
    </button>
  );
}

/** the rail body of the Paid today segment (or its search) */
export function PaidList({ rows, q, count, selId, reopenedIds, clock, onPick }: { rows: DeskTodayRow[] | null; q: string; count: number | null; selId: string | null; reopenedIds: ReadonlySet<string>; clock: (ms: number) => string; onPick: (r: DeskTodayRow) => void }) {
  return (
    <>
      {q !== '' ? (
        <Sec icon="search">
          <DtText k="desk.found" v={{ n: <Num>{rows?.length ?? 0}</Num> }} />
        </Sec>
      ) : (
        <Sec icon="checkc" count={count ?? rows?.length ?? 0} tone="ok">
          {dt('desk.paid_today')}
        </Sec>
      )}
      {q !== '' && rows !== null && rows.length === 0 && <div className="tk-hint">{dt('desk.nothing')}</div>}
      {(rows ?? []).map((r) => (
        <PaidRow key={r.bill_id} r={r} sel={r.bill_id === selId} reopened={reopenedIds.has(r.bill_id) || r.reopen_count > 0} clock={clock} onPick={() => onPick(r)} />
      ))}
    </>
  );
}

const Facts = ({ rows }: { rows: Array<[ReactNode, ReactNode]> }) => (
  <dl className="dk-facts">
    {rows.map(([a, b], i) => (
      <Fragment key={i}>
        <dt>{a}</dt>
        <dd>{b}</dd>
      </Fragment>
    ))}
  </dl>
);

const Mono = ({ children }: { children: ReactNode }) => (
  <span className="mono" dir="ltr">
    {children}
  </span>
);

/** "Imran · Imran’s phone · 2:09 PM" */
const Approver = ({ a, clock }: { a: ApprovalFacts; clock: (ms: number) => string }) => (
  <>
    {a.by_name}
    {a.device_name !== null && <> · {a.device_name}</>} · <Tm>{clock(a.at)}</Tm>
  </>
);

/** frames_flows.py `paid_panel`: the paid bill's facts and its actions */
export function PaidPanel({ bill, row, clock, onReprint, onReturn, onReopen, onScreen, offline, verify }: { bill: DeskBill; row: DeskTodayRow; clock: (ms: number) => string; onReprint: () => void; onReturn: () => void; onReopen: () => void; onScreen: (() => void) | null; offline: boolean; verify?: Readonly<Record<string, { reference: string | null; state: 'unverified' | 'flagged' | 'verified' }>> }) {
  const ins = bill.splits.flatMap((s) => s.payments).filter((p) => p.direction === 'in');
  const inv = row.invoices[0];
  const how: ReactNode[] = ins.map((p) =>
    p.mode_id === 'cash' ? (
      <span key={p.payment_id}>
        {dt('pay.cash')} <Rs m={p.amount_minor} />
        {p.tendered_minor !== null && (
          <>
            {' · '}
            {dt('pay.gave')} <Rs m={p.tendered_minor} /> · {dt('pay.change')} <Rs m={p.change_minor} />
          </>
        )}
      </span>
    ) : (
      <span key={p.payment_id} data-paid-pay={p.payment_id}>
        {p.mode_id === 'card' ? dt('pay.card') : p.mode_name} <Rs m={p.amount_minor} />
        {/* ⚠️ 05 v1.0.50 QD-13 (R3-19): a wallet payment's reference and its to-verify state (the hub's to-verify read) */}
        {verify?.[p.payment_id] !== undefined && (
          <>
            {verify[p.payment_id]!.reference !== null && (
              <>
                {' · '}
                <Mono>{verify[p.payment_id]!.reference}</Mono>
              </>
            )}{' '}
            <Chip tone={verify[p.payment_id]!.state === 'verified' ? 'ok' : 'warn'}>{t(`billing.verify.${verify[p.payment_id]!.state}` as const)}</Chip>
          </>
        )}
      </span>
    ),
  );
  const offAttr = offline ? { 'aria-disabled': true as const } : {};
  return (
    <PayShell
      body={
        <>
          <div className="dk-done__hero dk-u2-p14">
            <Ico n="checkc" />
            <b>
              <DtText k="done.paid" v={{ n: <Rs m={paidBillMinor(row)} /> }} />
            </b>
          </div>
          <Facts
            rows={[
              [dt('done.invoice'), <Mono key="i">{inv?.invoice_ref ?? ''}</Mono>],
              [
                dt('done.fiscal'),
                inv?.fiscal_number ? (
                  <span key="f">
                    <Mono>{inv.fiscal_number}</Mono> <Chip tone="ok">✓</Chip>
                  </span>
                ) : bill.splits.some((s) => s.invoice?.fiscal_state === 'not_required') ? (
                  // ⚠️ 05 v1.0.47 QA-13 (F42): one PRA status everywhere — not_required is "Not needed", never "sending…"
                  t('desk.fiscal.not_needed')
                ) : (
                  dt('done.fiscal_wait')
                ),
              ],
              [dt('paid.col.time'), <Tm key="t">{row.closed_at === null ? '' : clock(row.closed_at)}</Tm>],
              [dt('paid.col.by'), row.taken_by_name ?? ''],
              [dt('done.method'), <span key="h">{how.map((h, i) => (i === 0 ? h : <span key={i}> + {h}</span>))}</span>],
              [<Ico key="p" n="print" cls="ico ico--sm" />, <Chip key="c" tone="ok">{t('billing.desk.receipt_printing')}</Chip>],
            ]}
          />
        </>
      }
      foot={
        <>
          <button type="button" className="tk-btn tk-btn--xl tk-btn--block" onClick={onReprint}>
            <Ico n="print" />
            <DtText k="paid.duplicate" v={{ n: <Num>{row.reprint_count + 1}</Num> }} /> <Kbd k="P" />
          </button>
          <button type="button" className="tk-btn tk-btn--lg tk-btn--block" {...offAttr} onClick={() => !offline && onReturn()}>
            <Ico n="undo" />
            {dt('paid.return')}
            <Shield />
          </button>
          <button type="button" className="tk-btn tk-btn--lg tk-btn--block" {...offAttr} onClick={() => !offline && onReopen()}>
            <Ico n="repeat" />
            {dt('paid.reopen')}
            <Shield />
          </button>
          {/* G-18: shown only where a customer-screen bill message exists (none in 05a yet) */}
          {onScreen !== null && (
            <button type="button" className="tk-btn tk-btn--lg tk-btn--block" onClick={onScreen}>
              <Ico n="eye" />
              {dt('bill.more.screen')}
            </button>
          )}
        </>
      }
    />
  );
}

const Notes = ({ minor }: { minor: number }) => (
  <div className="dk-give dk-u2-red">
    {dt('pay.notes')}{' '}
    {breakdown(majorOf(minor)).map(([v, c]) => (
      <Chip key={v}>{`${c} × ${v.toLocaleString('en-US')}`}</Chip>
    ))}
  </div>
);

/** UI string with no hand-off key (urdu-todo): the chip on a credit note's number */
const CREDIT_NOTE = 'credit note';

// ---- reopen
const REOPEN: Array<[string, DeskKey]> = [
  ['wrong_item_billed', 'reopen.r.wrong_item'],
  ['wrong_payment_mode', 'reopen.r.wrong_mode'],
  ['customer_returned_item', 'reopen.r.returned'],
  ['price_error', 'reopen.r.price'],
  ['other', 'reopen.r.other'],
];

export function ReopenSheet({ bill, invoiceRef, waitingMin, busy, err, onClose, onAsk, onWithdraw }: { bill: DeskBill; invoiceRef: string; waitingMin: number | null; busy: boolean; err: ReactNode | null; onClose: () => void; onAsk: (reason: string, note: string) => void; onWithdraw: () => void }) {
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const ready = reason !== null && !busy && (reason !== 'other' || note.trim() !== '');
  return (
    <Sheet
      title={<DtText k="reopen.title" v={{ n: <Mono>{invoiceRef}</Mono> }} />}
      sub={
        <>
          <RowTitle r={bill} />
          {bill.waiter_name !== null && <> · {bill.waiter_name}</>}
        </>
      }
      width={820}
      onClose={onClose}
      foot={
        waitingMin !== null ? (
          <WaitingFoot onClose={onClose} />
        ) : (
          <>
            <button type="button" className="tk-btn tk-btn--lg" onClick={onClose}>
              {dt('common.close')}
            </button>
            <button type="button" className="tk-btn tk-btn--xl tk-btn--primary" {...(ready ? {} : { 'aria-disabled': true as const })} onClick={() => ready && onAsk(reason!, note.trim())}>
              <Ico n="shield" />
              {dt('reopen.ask')}
            </button>
          </>
        )
      }
    >
      <p className="muted dk-x-p17">{dt('reopen.sub')}</p>
      <div className="dk-fld">
        <label>{dt('disc.reason')}</label>
        <Reasons items={REOPEN.map(([c, k]) => [c, dt(k)] as [string, ReactNode])} sel={reason} cols={2} onSel={(c) => waitingMin === null && setReason(c)} />
      </div>
      <div className="dk-fld">
        <label>{dt('common.note')}</label>
        <div className="dk-in">
          <input dir="auto" aria-label={dt('common.note')} value={note} maxLength={200} readOnly={waitingMin !== null} onChange={(e) => setNote(e.currentTarget.value)} />
        </div>
      </div>
      {err !== null && (
        <div className="dk-why dk-why--danger">
          <Ico n="warn" />
          {err}
        </div>
      )}
      {waitingMin !== null && <Waiting min={waitingMin} onWithdraw={onWithdraw} />}
    </Sheet>
  );
}

/** ReopenGiveBack: the reopened bill now costs less — give the difference back in notes */
export function GiveBackPanel({ bill, totals, newTotal, paid, refund, clock, busy, err, onGive }: { bill: DeskBill & { reopened?: { credit_invoice_ref: string; approved: ApprovalFacts | null } | null }; totals: MethodTotals; newTotal: number; paid: number; refund: number; clock: (ms: number) => string; busy: boolean; err: ReactNode | null; onGive: () => void }) {
  const r = bill.reopened ?? null;
  return (
    <PayShell
      body={
        <>
          {err !== null && (
            <div className="tk-banner tk-banner--danger dk-x-r14">
              <Ico n="warn" />
              <span>{err}</span>
            </div>
          )}
          <div className="tk-banner tk-banner--warn dk-x-r14">
            <Ico n="undo" />
            <span>
              <DtText k="reopen.give_back_sub" v={{ n: <Rs m={newTotal} />, m: <Rs m={paid} /> }} />
            </span>
          </div>
          <Methods sel="cash" totals={totals} compact onPick={() => undefined} />
          <div className="tk-change tk-change--short dk-u2-p18">
            <span>{dt('reopen.give_back')}</span>
            <Money m={refund} />
          </div>
          <Notes minor={refund} />
          {r !== null && (
            <Facts
              rows={[
                [
                  dt('done.invoice'),
                  <span key="c">
                    <Mono>{r.credit_invoice_ref}</Mono> <Chip tone="warn">{CREDIT_NOTE}</Chip>
                  </span>,
                ],
                ...(r.approved ? ([[dt('trail.col.ok'), <Approver key="a" a={r.approved} clock={clock} />]] as Array<[ReactNode, ReactNode]>) : []),
              ]}
            />
          )}
        </>
      }
      foot={
        <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--danger dk-paid" {...(busy ? { 'aria-disabled': true as const } : {})} onClick={() => !busy && onGive()} data-paid>
          <Ico n="cash" />
          {dt('reopen.give_back_btn')} <Kbd k="Enter" />
        </button>
      }
    />
  );
}

// ---- return an item (DB-12)
const RETURN: Array<[ReturnReason, DeskKey]> = [
  ['cold', 'ret.r.cold'],
  ['wrong_item', 'ret.r.wrong'],
  ['quality', 'ret.r.quality'],
  ['late', 'ret.r.late'],
  ['other', 'ret.r.other'],
];
export const returnReasonLabel = (c: string | undefined) => {
  const k = RETURN.find(([x]) => x === c)?.[1];
  return k ? dt(k) : (c ?? '');
};

export interface ReturnAsk {
  lines: Array<{ order_item_id: string; units: number }> | 'all';
  reason_code: ReturnReason;
  note?: string;
}

/** ⚠️ 05 v1.0.48 QB-2: a refund mode's line — "Cash Rs 2,170", "Card refund Rs 2,638" */
export function RefundText({ r, modeName }: { r: { mode_id: string; amount_minor: number }; modeName: (mode_id: string) => string }) {
  return r.mode_id === 'cash' ? <TText k="billing.desk.refund_cash" v={{ amount: <Rs m={r.amount_minor} /> }} /> : <TText k="billing.desk.refund_mode" v={{ mode: modeName(r.mode_id), amount: <Rs m={r.amount_minor} /> }} />;
}

/** ⚠️ 05 v1.0.48 QB-2 (R2-Q2): the hub's figure of a return (`return-preview`) — null while it is read or when it can't be */
export type ReturnPreviewFn = (lines: ReturnAsk['lines']) => Promise<{ credit_minor: number; refunds: Array<{ mode_id: string; amount_minor: number }> } | null>;

export function ReturnSheet({ bill, invoiceRef, paidMethod, waitingMin, busy, err, onClose, onAsk, onWithdraw, preview, modeName = (id) => id }: { bill: DeskBill; invoiceRef: string; paidMethod: PaidMethod; waitingMin: number | null; busy: boolean; err: ReactNode | null; onClose: () => void; onAsk: (a: ReturnAsk) => void; onWithdraw: () => void; preview?: ReturnPreviewFn; modeName?: (mode_id: string) => string }) {
  // 05 v1.0.33 STAB-5 (build-shots A-3): a split line's parts are one row (billing/parts.ts, the bill column's rule); the
  // row steps its units and the ask names the parts not yet returned, one unit each
  const live = groupBillLines(bill.lines.filter((l) => l.units - (l.returned_units ?? 0) > 0 && !l.tags.includes('comp'))).map(({ line, parts }) => ({
    ...line,
    left: parts.reduce((a, x) => a + x.units - (x.returned_units ?? 0), 0),
    parts,
  }));
  const [back, setBack] = useState<Record<string, number>>({});
  const [reason, setReason] = useState<ReturnReason | null>(null);
  const [note, setNote] = useState('');
  const split = bill.splits[0]!;
  const paidTotal = split.totals.as_paid.total_minor;
  const removed = live.reduce((a, l) => a + Math.round((l.base_minor * (back[l.order_item_id] ?? 0)) / l.units), 0);
  const local = removed === 0 ? 0 : paidTotal - previewTotal(split.totals.as_paid, removed);
  const all = live.every((l) => (back[l.order_item_id] ?? 0) === l.left);
  const ready = removed > 0 && reason !== null && !busy && waitingMin === null && (reason !== 'other' || note.trim() !== '');
  const step = (id: string, by: number, max: number) => waitingMin === null && setBack((x) => ({ ...x, [id]: Math.max(0, Math.min(max, (x[id] ?? 0) + by)) }));
  const ask = () => {
    if (!ready) return;
    onAsk({ lines: linesOf(), reason_code: reason!, ...(note.trim() ? { note: note.trim() } : {}) });
  };
  function linesOf(): ReturnAsk['lines'] {
    const take = (l: (typeof live)[number], n: number) => {
      const out: Array<{ order_item_id: string; units: number }> = [];
      for (const x of l.parts) {
        const k = Math.min(n, x.units - (x.returned_units ?? 0));
        if (k > 0) out.push({ order_item_id: x.order_item_id, units: k });
        n -= Math.max(0, k);
        if (n === 0) break;
      }
      return out;
    };
    return all ? 'all' : live.filter((l) => (back[l.order_item_id] ?? 0) > 0).flatMap((l) => take(l, back[l.order_item_id]!));
  }
  // ⚠️ 05 v1.0.48 QB-2 (R2-Q2, R2-7): the figure before asking is the hub's (the same the manager's card and the give-back
  // show) — its refunds by the bill's own modes; a local estimate only when this hub has no preview
  const [hub, setHub] = useState<Awaited<ReturnType<ReturnPreviewFn>>>(null);
  const linesKey = removed === 0 ? '' : JSON.stringify(linesOf());
  useEffect(() => {
    setHub(null);
    if (preview === undefined || linesKey === '') return;
    let on = true;
    void preview(JSON.parse(linesKey) as ReturnAsk['lines']).then((r) => on && setHub(r));
    return () => void (on = false);
  }, [linesKey]);
  const money = preview === undefined || removed === 0 ? local : (hub?.credit_minor ?? null);
  return (
    <Sheet
      title={<DtText k="ret.title" v={{ n: <Mono>{invoiceRef}</Mono> }} />}
      sub={
        <>
          <RowTitle r={bill} />
          {bill.waiter_name !== null && <> · {bill.waiter_name}</>} · {paidMethod === 'cash' ? dt('pay.cash') : paidMethod === 'card' ? dt('pay.card') : dt('pay.qr')} <Rs m={paidTotal} />
        </>
      }
      width={980}
      onClose={onClose}
      foot={
        waitingMin !== null ? (
          <WaitingFoot onClose={onClose} />
        ) : (
          <>
            <button type="button" className="tk-btn tk-btn--lg" onClick={onClose}>
              {dt('common.close')}
            </button>
            <button type="button" className="tk-btn tk-btn--xl tk-btn--primary" {...(ready ? {} : { 'aria-disabled': true as const })} onClick={ask} data-ret-ask>
              <Ico n="shield" />
              {dt('ret.ask')}
            </button>
          </>
        )
      }
    >
      <p className="muted dk-x-p17">{dt('ret.sub')}</p>
      <div className="row dk-u2-head">
        <b>{dt('ret.what')}</b>
        <button type="button" className="tk-btn" onClick={() => waitingMin === null && setBack(Object.fromEntries(live.map((l) => [l.order_item_id, l.left])))}>
          <Ico n="undo" />
          {dt('ret.whole')}
        </button>
      </div>
      <div className="dk-lines dk-u2-flat">
        {live.map((l) => {
          const n = back[l.order_item_id] ?? 0;
          const max = l.left;
          return (
            <div key={l.order_item_id} className={`dk-ln dk-u2-ret${n > 0 ? ' dk-u2-on' : ''}`}>
              <span className="q" dir="ltr">
                {max}×
              </span>
              <span className="n">{l.name}</span>
              <Money m={l.base_minor} />
              <span className="row dk-x-gap6" dir="ltr">
                <button type="button" className="tk-btn dk-u2-step" aria-label="−" onClick={() => step(l.order_item_id, -1, max)}>
                  <Ico n="minus" />
                </button>
                <b className="dk-u2-n">{n}</b>
                <button type="button" className="tk-btn dk-u2-step" aria-label="+" onClick={() => step(l.order_item_id, 1, max)}>
                  <Ico n="plus" />
                </button>
              </span>
            </div>
          );
        })}
      </div>
      <div className="dk-fld">
        <label>{dt('disc.reason')}</label>
        <Reasons items={RETURN.map(([c, k]) => [c, dt(k)] as [ReturnReason, ReactNode])} sel={reason} cols={5} onSel={(c) => waitingMin === null && setReason(c)} />
      </div>
      {reason === 'other' && (
        <div className="dk-fld">
          <label>{dt('common.note')}</label>
          <div className="dk-in">
            <input dir="auto" aria-label={dt('common.note')} value={note} maxLength={200} onChange={(e) => setNote(e.currentTarget.value)} />
          </div>
        </div>
      )}
      <div className="dk-kv dk-kv--b">
        {dt('ret.back')}{' '}
        {paidMethod === 'cash' && (hub === null || hub.refunds.every((x) => x.mode_id === 'cash')) && <small>· {dt('ret.how_back')}</small>}
        {money === null ? <span className="money">—</span> : <Money m={money} />}
      </div>
      {hub !== null && hub.refunds.some((x) => x.mode_id !== 'cash') && (
        <div className="dk-kv" data-refunds>
          {hub.refunds.map((r, i) => (
            <Fragment key={r.mode_id}>
              {i > 0 && ' · '}
              <RefundText r={r} modeName={modeName} />
            </Fragment>
          ))}
        </div>
      )}
      {err !== null && (
        <div className="dk-why dk-why--danger">
          <Ico n="warn" />
          {err}
        </div>
      )}
      {waitingMin !== null && <Waiting min={waitingMin} onWithdraw={onWithdraw} />}
    </Sheet>
  );
}

/** ReturnGiveBack: approved — give the money back, the credit note prints */
export function ReturnGivePanel({ bill, ret, clock, busy, err, onGive, refs = {}, onRef, modeName = (id) => id }: { bill: DeskBill; ret: FlowReturn; clock: (ms: number) => string; busy: boolean; err: ReactNode | null; onGive: () => void; refs?: Record<string, string>; onRef?: (mode_id: string, v: string) => void; modeName?: (mode_id: string) => string }) {
  // ⚠️ 05 v1.0.48 QB-2 (R2-Q2): the refund by the bill's own modes — the cash part in notes, each other mode with its
  // reference in a real field (Enter in it gives back); Gave back waits for every reference and says which
  const refunds = ret.refunds.length > 0 ? ret.refunds : [{ mode_id: 'cash', amount_minor: ret.credit_minor }];
  const cash = refunds.filter((r) => r.mode_id === 'cash').reduce((a, r) => a + r.amount_minor, 0);
  const others = refunds.filter((r) => r.mode_id !== 'cash');
  const missing = others.find((r) => (refs[r.mode_id] ?? '').trim() === '') ?? null;
  const [asked, setAsked] = useState(false);
  const give = () => {
    if (missing !== null) return setAsked(true);
    if (!busy) onGive();
  };
  const paid = bill.splits.flatMap((s) => s.payments).reduce((a, p) => a + (p.direction === 'in' ? p.amount_minor : -p.amount_minor), 0);
  // ⚠️ 05 v1.0.46 DU-42: the hub's return names no lines; with one return on the bill, its lines are the returned units
  const lines = ret.lines ?? ((bill.returns ?? []).length === 1 ? bill.lines.filter((l) => (l.returned_units ?? 0) > 0).map((l) => ({ order_item_id: l.order_item_id, units: l.returned_units! })) : []);
  const what = lines
    .map((l) => {
      const line = bill.lines.find((x) => x.order_item_id === l.order_item_id);
      return line ? `${l.units} × ${line.name}` : null;
    })
    .filter((x): x is string => x !== null)
    .join(', ');
  return (
    <PayShell
      body={
        <>
          {err !== null && (
            <div className="tk-banner tk-banner--danger dk-x-r14" role="alert">
              <Ico n="warn" />
              <span>{err}</span>
            </div>
          )}
          {ret.approved && (
            <div className="dk-why dk-u2-ok">
              <Ico n="checkc" />
              {dt('ret.approved', { n: ret.approved.by_name })} · <Tm>{clock(ret.approved.at)}</Tm>
            </div>
          )}
          <div className="dk-kv">
            {dt('ret.new_total')}
            <Money m={paid - ret.credit_minor} />
          </div>
          <div className="dk-kv">
            {dt('ret.paid')}
            <Money m={paid} />
          </div>
          {/* QB-12: what the hub did — the credit note is issued; the money is what is left to do */}
          <div className="tk-change tk-change--short dk-u2-p18">
            <span>{t('billing.desk.credit_issued_give')}</span>
            <Money m={ret.credit_minor} />
          </div>
          {others.length === 0 ? (
            <Notes minor={ret.credit_minor} />
          ) : (
            refunds.map((r) => (
              <div key={r.mode_id} className="dk-fld dk-refund" data-refund={r.mode_id}>
                <b>
                  <RefundText r={r} modeName={modeName} />
                </b>
                {r.mode_id === 'cash' ? (
                  <Notes minor={cash} />
                ) : (
                  <div className="dk-in">
                    <input
                      dir="ltr"
                      data-ref-mode={r.mode_id}
                      aria-label={fill(t('billing.desk.refund_ref'), { mode: modeName(r.mode_id) })}
                      placeholder={fill(t('billing.desk.refund_ref'), { mode: modeName(r.mode_id) })}
                      maxLength={60}
                      autoComplete="off"
                      value={refs[r.mode_id] ?? ''}
                      onChange={(e) => (setAsked(false), onRef?.(r.mode_id, e.currentTarget.value))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          give();
                        }
                      }}
                    />
                  </div>
                )}
              </div>
            ))
          )}
          {asked && missing !== null && (
            <div className="dk-why dk-why--danger" role="status">
              <Ico n="warn" />
              {fill(t('billing.desk.refund_ref_needed'), { mode: modeName(missing.mode_id).toLowerCase() })}
            </div>
          )}
          <Facts
            rows={[
              [
                dt('done.invoice'),
                <span key="c">
                  <Mono>{ret.credit_invoice_ref}</Mono> <Chip tone="warn">{CREDIT_NOTE}</Chip>
                </span>,
              ],
              ...(ret.approved ? ([[dt('trail.col.ok'), <Approver key="a" a={ret.approved} clock={clock} />]] as Array<[ReactNode, ReactNode]>) : []),
              // ⚠️ 05 v1.0.45 DU-39: Why? only when known (the hub's returns[] carries no reason; this desk's own ask does)
              ...(ret.reason_code !== undefined ? ([[dt('disc.reason'), `${returnReasonLabel(ret.reason_code)}${what ? ` · ${what}` : ''}`]] as Array<[ReactNode, ReactNode]>) : []),
            ]}
          />
        </>
      }
      foot={
        <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--danger dk-paid" {...(busy || missing !== null ? { 'aria-disabled': true as const } : {})} onClick={give} data-paid>
          <Ico n="cash" />
          <DtText k="ret.give_btn" v={{ n: <Rs m={ret.credit_minor} /> }} /> <Kbd k="Enter" />
        </button>
      }
    />
  );
}
