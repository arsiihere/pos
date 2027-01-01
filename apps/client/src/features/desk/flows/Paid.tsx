import { piece } from '../../../i18n';
import { seedName } from '../../../i18n/seed-names';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { dt, DtText, TText, type DeskKey } from '../i18n';
import { Chip, Ico, Kbd, Money, Num, Rs, Sec, Tm } from '../parts';
import { RowTitle, shownId } from '../Rail';
import { methodName, PayShell, receiptStateOf, receiptText } from '../PayCol';
import { breakdown, majorOf, money, money as moneyText } from '../format';
import type { DeskTodayRow, DeskBill, PaymentModeRow } from '../data/types';
import type { ApprovalFacts, FlowReturn, ReturnReason } from '../data/flows-types';
import { previewTotal } from './Discount';
import { Reasons, Shield, Sheet, Waiting, WaitingFoot } from './parts';
import { NoteField, noteNeeded, noteReady, reasonWithNote } from '../reason-note';
import { groupBillLines } from '../../billing/parts';
import { paidBillMinor, receiptLeft, receiptReturned, receiptShare, receiptSplit, receiptsOf, sharesElsewhere, refundedInFull, refundReady, refundRefBox, type DeskSplit } from '../model';
import { RETURN_REASONS, returnLineText, type ReturnReason as DomainReturnReason } from '@pos/domain';
import { returnReasonKey } from '../../billing/errors';
import type { VerifyState } from '../../billing/contracts';
import { qtyText, shareWords } from '../../../i18n/line-qty';

const shareText = (...a: Parameters<typeof returnLineText>): string => shareWords(returnLineText(...a)); // 08e QA P9-50

// 05 v1.0.43 DU-4, DU-17 (frames PaidToday, PaidTodaySearch, ReopenSheet, ReopenGiveBack, ReturnItemSheet,
// ReturnGiveBack, ReturnGiveBackUrdu; gen/frames_flows.py `paid_rows`, `paid_panel`, `reopen_*`; frames_r2.py
// `return_*`): today's paid bills (DB-11), a picked one's facts and actions, Reopen (a manager says yes; payments stay;
// a lower total shows Give back in notes) and Return an item (DB-12: steppers from 0, whole bill, reason chips, the
// money back live, one approval, then "Gave back · print credit note").

export type PaidMethod = 'cash' | 'card' | 'qr';
export const methodOf = (modeId: string | undefined): PaidMethod => (modeId === 'cash' ? 'cash' : modeId === 'card' || modeId === undefined ? 'card' : 'qr');

function MethodChip({ m }: { m: { mode_id: string; name: string } }) {
  if (m.mode_id === 'cash') return <Chip icon="cash">{dt('pay.cash')}</Chip>;
  // ⚠️ 05 v1.0.52 QA4-6 (R4-6): the full method name ("Card · HBL")
  if (m.mode_id === 'card' || /^card\b/i.test(m.name)) return <Chip tone="info" icon="card">{methodName({ ...m, kind: 'card' })}</Chip>;
  return (
    <Chip tone="info" icon="qr">
      {methodName(m)}
    </Chip>
  );
}

/** frames_flows.py `paid_rows`: one paid bill in the rail */

type RowInvoice = DeskTodayRow['invoices'][number] & { first: boolean };
/** ⚠️ 05 v1.0.70 QA12-12: a paid bill's ONE paid time — its receipt's (the latest invoice's paid time), else the
 *  bill's close; the Paid list row, the paid panel and the To pay search chip all show this (QA: 4:06 vs 4:04) */
export function paidAtOf(r: Pick<DeskTodayRow, 'invoices' | 'closed_at'>): number | null {
  const at = r.invoices.map((iv) => iv.paid_at).filter((x): x is number => typeof x === 'number');
  return at.length > 0 ? Math.max(...at) : r.closed_at;
}

/** ⚠️ 05 v1.0.61 QA8-NIT: the Paid list's rows — one per invoice, a bill's invoices together in their order; with
 *  `byTime`, bills newest first by the latest time their rows show (an invoice's own paid time, else the bill's close),
 *  the hub's order breaking ties */
type PaidInvoice = DeskTodayRow['invoices'][number];
export function paidListRows(rows: readonly DeskTodayRow[], byTime: boolean): Array<{ r: DeskTodayRow; iv: PaidInvoice | null; i: number }> {
  const shownAt = (r: DeskTodayRow, iv: PaidInvoice | null) => (iv !== null && iv.total_minor !== undefined && iv.paid_at !== undefined ? iv.paid_at : (r.closed_at ?? r.opened_at));
  const keyOf = (r: DeskTodayRow) => (r.invoices.length === 0 ? shownAt(r, null) : Math.max(...r.invoices.map((iv) => shownAt(r, iv))));
  const ordered = byTime ? rows.map((r, k) => ({ r, k, at: keyOf(r) })).sort((a, b) => b.at - a.at || a.k - b.k).map((x) => x.r) : rows;
  return ordered.flatMap((r) => (r.invoices.length > 0 ? r.invoices.map((iv, i) => ({ r, iv: iv as PaidInvoice | null, i })) : [{ r, iv: null, i: 0 }]));
}

export function PaidRow({ r, sel, reopened, clock, onPick, invoice }: { r: DeskTodayRow; sel: boolean; reopened: boolean; clock: (ms: number) => string; onPick: () => void; invoice?: RowInvoice }) {
  // ⚠️ 05 v1.0.52 QA4-17 (R4-17): a split bill shows one row per invoice (its own ref, whole — never "QAS000…")
  const inv: RowInvoice = invoice ?? { ...(r.invoices[0] ?? { invoice_id: '', invoice_ref: '', fiscal_number: null, split_no: 1 }), first: true };
  // ⚠️ 05 v1.0.54 QA5-4 (R5-4, R5-43): the row IS the invoice — its own payer, amount, time and methods (QAS000015 is
  // "Sana · Card · HBL Rs 369", never "Ali · Rs 777"; QAS000014 keeps 7:15 PM · Rs 1,535, never rewritten).
  // ⚠️ 05 v1.0.57 P2 (R6-3): EVERY invoice row (one invoice or many) — its payers with their own amounts ("Ali Rs 500 ·
  // Sana Rs 426", never folded into the closer), its paid time (the receipt's); in "Paid · my shift" my money only
  const own = inv.total_minor !== undefined;
  const methods = own && inv.methods !== undefined ? inv.methods : [...new Map(r.methods.map((m) => [m.mode_id, m])).values()];
  const at = own && inv.paid_at !== undefined ? inv.paid_at : r.closed_at;
  const payers = inv.payers ?? [];
  const by = payers.length > 1 ? payers.map((x) => `${x.name ?? '—'} ${money(x.amount_minor)}`).join(' · ') : payers.length === 1 ? payers[0]!.name : own && inv.paid_by_name !== undefined ? inv.paid_by_name : r.taken_by_name;
  const mineMinor = payers.filter((x) => x.mine).reduce((a, x) => a + x.amount_minor, 0);
  const amount = own ? (mineMinor > 0 && mineMinor !== inv.total_minor && payers.some((x) => !x.mine) ? mineMinor : inv.total_minor!) : null;
  // ⚠️ 05 v1.0.72 QA14-19 (MINOR): a bill returned in full reads "Refunded" at Rs 0 (never "Rs 1,158 · Cash")
  const refunded = refundedInFull(r);
  return (
    <button type="button" className={`dk-row dk-t--${r.order_type}${sel ? ' is-sel' : ''}`} onClick={onPick} data-paid-row={r.bill_id} data-paid-inv={inv.invoice_ref}>
      <span className={`dk-id${r.order_type === 'parking' ? ' dk-id--plate' : ''}${r.identifier.includes('+') ? ' dk-id--long' : ''}`} dir="ltr">
        {shownId(r.identifier)}
      </span>
      <span className="dk-row__m">
        <b className="mono dk-u2-inv" dir="ltr">
          {inv.invoice_ref}
        </b>
        <small>
          {/* ⚠️ 05 v1.0.55 QA5-19 (R5-19): every row has a time (a bill not closed yet: when it opened) */}
          <Tm>{clock(at ?? r.opened_at)}</Tm>
          {by !== null && <> · {by}</>}
        </small>
      </span>
      <span className="dk-row__r">
        {/* ⚠️ 05 v1.0.50 QD-11 (R3-12, F43), S8: the one paid-bill amount — the figure the paid bill's head and footer show */}
        {refunded ? inv.first ? <Money m={0} /> : null : amount !== null ? <Money m={amount} /> : inv.first ? <Money m={paidBillMinor(r)} /> : <small className="muted">{fill(t('billing.desk.split_part'), { n: String(inv.split_no) })}</small>}
        <span className="row dk-x-gap6">
          {/* ⚠️ 05 v1.0.52 QA4-17 (R4-17, S5): a wallet payment marked Not received is marked on its row */}
          {inv.first && (r.not_received_minor ?? 0) > 0 && (
            <Chip tone="warn" icon="warn">
              {t('billing.desk.not_received_chip')}
            </Chip>
          )}
          {/* ⚠️ 05 v1.0.81 QA21-5: a receipt no printer confirmed keeps "Not printed" on its row until a copy prints */}
          {inv.receipt_not_printed === true && (
            <Chip tone="warn" icon="warn">
              <span data-not-printed={inv.invoice_ref}>{t('billing.desk.not_printed_chip')}</span>
            </Chip>
          )}
          {reopened && (
            <Chip tone="warn" icon="undo">
              {dt('paid.reopened')}
            </Chip>
          )}
          {refunded ? (
            <Chip tone="warn" icon="undo">
              {t('billing.desk.refunded_chip')}
            </Chip>
          ) : (
            methods.map((m) => <MethodChip key={m.mode_id} m={m} />)
          )}
        </span>
      </span>
    </button>
  );
}

/** the rail body of the Paid today segment (or its search) */
export function PaidList({ rows, q, count, selId, selInv = null, reopenedIds, clock, onPick, openHits, openCount = 0 }: { rows: DeskTodayRow[] | null; q: string; count: number | null; selId: string | null; /** ⚠️ 05 v1.0.81 QA21-1: the receipt picked */ selInv?: string | null; reopenedIds: ReadonlySet<string>; clock: (ms: number) => string; onPick: (r: DeskTodayRow, invoice_id?: string) => void; openHits?: ReactNode; openCount?: number }) {
  return (
    <>
      {q !== '' ? (
        <Sec icon="search">
          <DtText k="desk.found" v={{ n: <Num>{(rows?.length ?? 0) + openCount}</Num> }} />
        </Sec>
      ) : (
        // ⚠️ 05 v1.0.55 QA5-19 (R5-19): the list's header is the tab's name ("Paid · my shift", never "PAID TODAY")
        <Sec icon="checkc" count={count ?? rows?.length ?? 0} tone="ok">
          {t('billing.desk.paid_my_shift')}
        </Sec>
      )}
      {q !== '' && rows !== null && rows.length === 0 && (openHits === undefined || openHits === null) && <div className="tk-hint">{dt('desk.nothing')}</div>}
      {/* ⚠️ 05 v1.0.57 P2 (R6-3): one row per invoice, every bill. ⚠️ 05 v1.0.61 QA8-NIT: newest paid first, by the time
          each row shows (a split's first part paid at 1:09 sits below the 1:20 rows; search keeps its own order) */}
      {paidListRows(rows ?? [], q === '').map(({ r, iv, i }) =>
        iv !== null ? (
          // ⚠️ 05 v1.0.81 QA21-1 (BLOCKER): a receipt row opens THAT receipt (QAS000021 opens QAS000021, never QAS000020)
          <PaidRow key={`${r.bill_id}:${iv.invoice_id}`} r={r} invoice={{ ...iv, first: i === 0 }} sel={r.bill_id === selId && (r.invoices.length <= 1 || (selInv ?? r.invoices[0]?.invoice_id) === iv.invoice_id)} reopened={reopenedIds.has(r.bill_id) || r.reopen_count > 0} clock={clock} onPick={() => onPick(r, iv.invoice_id)} />
        ) : (
          <PaidRow key={r.bill_id} r={r} sel={r.bill_id === selId} reopened={reopenedIds.has(r.bill_id) || r.reopen_count > 0} clock={clock} onPick={() => onPick(r)} />
        ),
      )}
      {q !== '' && openHits}
    </>
  );
}

const Facts = ({ rows }: { rows: Array<[ReactNode, ReactNode]> }) => (
  <dl className="dk-facts">
    {rows.map(([a, b], i) => (
      <Fragment key={i}>
        <dt>{a}</dt>
        {/* ⚠️ 05 v1.0.61 QA8-17: a fact reads as words ("Bill Rs 1,301"), never run together */}{' '}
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
/** ⚠️ 05 v1.0.84 QA22-2: the next copy's DUPLICATE number — the receipt's own reprints + 1 (an older hub: the bill's). */
export function duplicateNo(inv: { reprint_count?: number } | undefined, row: Pick<DeskTodayRow, 'reprint_count'>): number {
  const own = inv?.reprint_count;
  const n = typeof own === 'number' && Number.isFinite(own) ? own : Number.isFinite(row.reprint_count) ? row.reprint_count : 0;
  return n + 1;
}

/** ⚠️ 05 v1.0.103 FB-13c: "Send to {AUTHORITY}" for the receipt tapped (a Final bill not sent yet). */
export interface SendLater {
  /** the uppercased authority ("PRA") */
  authority: string;
  /** sending, or a manager was asked: the button is off */
  busy: boolean;
  onSend: (invoice_id: string) => void;
}

export function PaidPanel({ bill, row, clock, onReprint, onReprintCredit, onReturn, onReopen, onScreen, offline, verify, invoiceId, onReturnShare, sendLater }: { bill: DeskBill; row: DeskTodayRow; clock: (ms: number) => string; onReprint: () => void; /** ⚠️ 05 v1.0.74 QA16-27 */ onReprintCredit?: (credit_invoice_id: string) => void; onReturn: () => void; onReopen: () => void; onScreen: (() => void) | null; offline: boolean; verify?: Readonly<Record<string, { reference: string | null; state: VerifyState }>>; /** ⚠️ 05 v1.0.81 QA21-1: the receipt tapped (null: the first) */ invoiceId?: string | null; /** ⚠️ 05 v1.0.81 QA21-1: return the rest of a share from its own receipt */ onReturnShare?: (invoice_id: string, initial: Record<string, number>) => void; /** ⚠️ 05 v1.0.103 FB-13c */ sendLater?: SendLater }) {
  // ⚠️ 05 v1.0.81 QA21-1 (BLOCKER): a split bill is many receipts — the panel is THE RECEIPT TAPPED: its number, PRA
  // number, time, payers, methods, amount and credit notes (never the first receipt's)
  const many = receiptsOf(bill).length > 1;
  const rs = receiptSplit(bill, invoiceId ?? null);
  const inv = row.invoices.find((x) => x.invoice_id === (rs?.invoice?.invoice_id ?? invoiceId)) ?? row.invoices[0];
  const ins = (many && rs !== null ? rs.payments : bill.splits.flatMap((s) => s.payments)).filter((p) => p.direction === 'in');
  const receipt = receiptStateOf(bill.prints);
  const myReturns = many ? (bill.returns ?? []).filter((x) => x.invoice_id === undefined || x.invoice_id === inv?.invoice_id) : (bill.returns ?? []);
  const receiptMinor = many && inv?.total_minor !== undefined ? inv.total_minor : null;
  // ⚠️ 05 v1.0.81 QA21-1: a line returned here whose share on another receipt is still paid (an equal split) — offer it
  const shares =
    rs?.invoice == null
      ? []
      : bill.lines.flatMap((l) =>
          receiptReturned(rs, l.order_item_id) > 0
            ? sharesElsewhere(bill, rs.invoice!.invoice_id, l.order_item_id).map((x) => ({ ...x, order_item_id: l.order_item_id, units: Math.min(x.left, receiptReturned(rs, l.order_item_id)), name: l.name }))
            : [],
        );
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
        {methodName({ mode_id: p.mode_id, name: p.mode_name })} <Rs m={p.amount_minor} />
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
  // ⚠️ 05 v1.0.71 QA13-17: nothing is left to return; ⚠️ 05 v1.0.81 QA21-1: on a split bill, nothing left on THIS receipt
  const refunded = refundedInFull(row) || (many && rs?.invoice?.lines !== undefined && rs.invoice.lines.every((l) => l.units - l.returned_units <= 0));
  return (
    <PayShell
      body={
        <>
          <div className="dk-done__hero dk-u2-p14">
            <Ico n="checkc" />
            <b>
              {/* ⚠️ 05 v1.0.71 QA13-17: returned in full → "Refunded · net Rs 0" (never "Paid · Rs 2,010") */}
              {refunded ? fill(t('billing.desk.refunded_net'), { n: money(0) }) : <DtText k="done.paid" v={{ n: <Rs m={receiptMinor ?? paidBillMinor(row)} /> }} />}
            </b>
          </div>
          {!offline &&
            onReturnShare !== undefined &&
            shares.map((x) => (
              <div key={`${x.invoice_id}:${x.order_item_id}`} className="tk-banner tk-banner--warn dk-x-r14" data-share-left={x.invoice_ref}>
                <Ico n="undo" />
                {/* ⚠️ 05 v1.0.91 QA26-9: the share left on that receipt reads "½ of 1 × …" (returnLineText) */}
                <span className="grow">{fill(t('billing.desk.share_left'), { item: shareText(x.name, x.units, receiptShare(bill, x.invoice_id), bill.lines.find((y) => y.order_item_id === x.order_item_id)) /* ⚠️ 05 v1.0.94 D7G-1 */, ref: x.invoice_ref })}</span>
                <button type="button" className="tk-btn" onClick={() => onReturnShare(x.invoice_id, { [x.order_item_id]: x.units })}>
                  {fill(t('billing.desk.share_return'), { ref: x.invoice_ref })}
                </button>
              </div>
            ))}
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
              [dt('paid.col.time'), <Tm key="t">{many && inv?.paid_at !== undefined ? clock(inv.paid_at) : paidAtOf(row) === null ? '' : clock(paidAtOf(row)!)}</Tm>],
              [dt('paid.col.by'), (many ? (inv?.payers?.map((x) => x.name ?? '—').join(' · ') || inv?.paid_by_name) : null) ?? row.taken_by_name ?? ''],
              [dt('done.method'), <span key="h">{how.map((h, i) => (i === 0 ? h : <span key={i}> + {h}</span>))}</span>],
              // ⚠️ 05 v1.0.61 QA8-17 (R8-17): after a return both amounts are labelled — "Bill Rs 1,301" (the invoice
              // total, as the Paid list keeps it), each credit note, then "After returns Rs 1,213"
              ...(myReturns.length === 0
                ? []
                : [[t('billing.desk.bill_row'), <span key="bt" className="money" dir="ltr" data-paid-bill>{money(receiptMinor ?? row.total_minor)}</span>] as [ReactNode, ReactNode]]),
              // ⚠️ 05 v1.0.59 QA7-10 (R7-10): a returned bill shows its credit note line ("Credit note QAC… −Rs 548")
              ...myReturns.map((x): [ReactNode, ReactNode] => [
                fill(t('billing.desk.credit_row'), { ref: x.credit_invoice_ref }),
                <span key={x.return_id} className="money" dir="ltr" data-paid-credit>
                  {'−' + money(x.credit_minor)}
                </span>,
              ]),
              // ⚠️ 05 v1.0.103 D-10b (2) (owner correction 2026-12-21; QA R3-08 leftover (b)): how each refunded return went
              // back — "Refunded · Card · Rs 650"; the approval code small after it (this staff screen only, never paper)
              ...myReturns.flatMap((x) =>
                x.refunded
                  ? (x.refunded_by ?? []).map((r): [ReactNode, ReactNode] => [
                      t('billing.desk.refunded_row'),
                      <span key={`${x.return_id}:${r.mode_id}`} data-paid-refunded={r.mode_id}>
                        {seedName(r.mode_name)} · <span className="money" dir="ltr">{money(r.amount_minor)}</span>
                        {r.reference != null && r.reference !== '' && (
                          <small className="muted mono" dir="ltr">
                            {' · ' + r.reference}
                          </small>
                        )}
                      </span>,
                    ])
                  : [],
              ),
              ...(myReturns.length === 0
                ? []
                : [[t('billing.desk.after_returns_row'), <span key="ar" className="money" dir="ltr" data-paid-after>{money(receiptMinor !== null ? receiptMinor - myReturns.reduce((a, x) => a + x.credit_minor, 0) : (row.net_minor ?? row.total_minor - row.returned_minor))}</span>] as [ReactNode, ReactNode]]),
              // ⚠️ 05 v1.0.62 QA9-1 (R9-1): the receipt's REAL state (receiptStateOf), never a fixed "Receipt printing"
              [<Ico key="p" n="print" cls="ico ico--sm" />, <Chip key="c" tone={receipt?.state === 'failed' || receipt?.state === 'none' ? 'danger' : 'ok'}>{receipt === null ? t('billing.desk.receipt_printing') : receiptText(receipt)}</Chip>],
            ]}
          />
        </>
      }
      foot={
        <>
          <button type="button" className="tk-btn tk-btn--xl tk-btn--block" onClick={onReprint}>
            <Ico n="print" />
            {/* ⚠️ 05 v1.0.58 QA6 NIT ("DUPLICATE #" with no number): the next copy's number always shows — a row with no
                count (an older hub, a cross-tab search row) is a first reprint */}
            {/* ⚠️ 05 v1.0.84 QA22-2: the tapped receipt's own count, like its paper (an older hub: the bill's) */}
            <DtText k="paid.duplicate" v={{ n: <Num>{duplicateNo(inv, row)}</Num> }} /> <Kbd k="P" />
          </button>
          {/* ⚠️ 05 v1.0.74 QA16-27 (MINOR): each credit note can be printed again (the hub marks it DUPLICATE #n); the
              receipt's Print again never reprints it */}
          {onReprintCredit !== undefined &&
            myReturns.flatMap((x) =>
              x.credit_invoice_id === undefined
                ? []
                : [
                    <button key={x.return_id} type="button" className="tk-btn tk-btn--lg tk-btn--block" data-credit-reprint={x.credit_invoice_ref} onClick={() => onReprintCredit(x.credit_invoice_id!)}>
                      <Ico n="print" />
                      {fill(t('billing.desk.credit_reprint'), { ref: x.credit_invoice_ref })}
                    </button>,
                  ],
            )}
          {!refunded && (
            <button type="button" className="tk-btn tk-btn--lg tk-btn--block" {...offAttr} onClick={() => !offline && onReturn()}>
              <Ico n="undo" />
              {dt('paid.return')}
              <Shield />
            </button>
          )}
          {/* ⚠️ 05 v1.0.103 FB-13c (FB-10): a Final bill not sent yet, never after a return (the hub refuses `credited`) */}
          {sendLater !== undefined && inv?.system_only === true && myReturns.length === 0 && (
            <button
              type="button"
              className="tk-btn tk-btn--lg tk-btn--block"
              data-send-authority={inv.invoice_id}
              {...(sendLater.busy || offline ? { 'aria-disabled': true as const } : {})}
              onClick={() => !sendLater.busy && !offline && sendLater.onSend(inv.invoice_id)}
            >
              <Ico n="send" />
              {fill(t('billing.final.send_to'), { authority: sendLater.authority })}
            </button>
          )}
          {/* ⚠️ 05 v1.0.72 QA14-19: returned in full — nothing to reopen */}
          {!refunded && (
            <button type="button" className="tk-btn tk-btn--lg tk-btn--block" {...offAttr} onClick={() => !offline && onReopen()}>
              <Ico n="repeat" />
              {dt('paid.reopen')}
              <Shield />
            </button>
          )}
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
      <Chip key={v}>{piece(`${c} × ${v.toLocaleString('en-US')}`)}</Chip>
    ))}
  </div>
);

/** UI string with no hand-off key (urdu-todo): the chip on a credit note's number */
const creditNote = () => t('billing.print.kind.credit').toLowerCase();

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
  // ⚠️ 05 v1.0.88 QA24-12: the one rule of a reason's note (reason-note.tsx) — the field's label and this button
  const ready = !busy && noteReady(reason, note);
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
      <NoteField needed={noteNeeded(reason)} reasonLabel={dt('reopen.r.other')} value={note} readOnly={waitingMin !== null} onChange={setNote} />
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

/**
 * ReopenGiveBack: the reopened bill now costs less — give the difference back. ⚠️ 05 v1.0.103 D-14 (owner D-14,
 * 2026-12-21; was cash only, in notes): by ANY active mode the cashier picks (none picked), D-10's pieces — how the bill
 * was paid, the mode chips, a card's machine code; `refund` is the picked mode's refund due (before a pick: the largest).
 */
export function GiveBackPanel({ bill, newTotal, paid, refund, pick, clock, busy, err, top, closes = true, onGive }: { /** the bill closes and prints with it (a reopened bill); else it closes by its own button after it */ closes?: boolean; /** 05 PC-2: the money just taken and its change */ top?: ReactNode; bill: DeskBill & { reopened?: { credit_invoice_ref: string; approved: ApprovalFacts | null } | null }; newTotal: number; paid: number; refund: number; pick: RefundPick; clock: (ms: number) => string; busy: boolean; err: ReactNode | null; onGive: () => void }) {
  const r = bill.reopened ?? null;
  const ready = refundPickReady(pick);
  const give = () => {
    if (!busy && ready) onGive();
  };
  return (
    <PayShell
      body={
        <>
          {top}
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
          <div className="tk-change tk-change--short dk-u2-p18">
            <span>{dt('reopen.give_back')}</span>
            <Money m={refund} />
          </div>
          <RefundBy bill={bill} refund={pick} amount={refund} onEnter={give} />
          {r !== null && (
            <Facts
              rows={[
                [
                  dt('done.invoice'),
                  <span key="c">
                    <Mono>{r.credit_invoice_ref}</Mono> <Chip tone="warn">{creditNote()}</Chip>
                  </span>,
                ],
                ...(r.approved ? ([[dt('trail.col.ok'), <Approver key="a" a={r.approved} clock={clock} />]] as Array<[ReactNode, ReactNode]>) : []),
              ]}
            />
          )}
        </>
      }
      foot={
        <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--danger dk-paid" {...(busy || !ready ? { 'aria-disabled': true as const } : {})} onClick={give} data-paid>
          <Ico n="cash" />
          {closes ? dt('reopen.give_back_btn') : t('billing.desk.rm.given_back')} <Kbd k="Enter" />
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
  if (k) return dt(k);
  // 12r QA R-26 (2): a delivery's own reasons (12 D-6) are not picked here, but they are read here
  return (RETURN_REASONS as readonly string[]).includes(c ?? '') ? t(returnReasonKey(c as DomainReturnReason)) : (c ?? '');
};

export interface ReturnAsk {
  lines: Array<{ order_item_id: string; units: number }> | 'all';
  reason_code: ReturnReason;
  note?: string;
  /** ⚠️ 05 v1.0.81 QA21-1: Whole bill on a split bill — 'all' from EVERY receipt with something left (one ask each) */
  all_receipts?: boolean;
}

/** ⚠️ 05 v1.0.81 QA21-1: Whole bill on a split bill — the receipts it covers and the hub's figure of them all */
export interface WholeBill {
  refs: string[];
  preview?: () => Promise<{ credit_minor: number } | null>;
}


/** ⚠️ 05 v1.0.48 QB-2 (R2-Q2): the hub's figure of a return (`return-preview`) — null while it is read or when it can't be */
// ⚠️ 05 v1.0.50 S8: `{ credit_minor }` only — the money always goes back as cash
// ⚠️ 12 v1.6 (owner D-22): + the delivery charge that comes back with the last food line (absent = none)
export type ReturnPreviewFn = (lines: ReturnAsk['lines']) => Promise<{ credit_minor: number; delivery_charge_minor?: number; delivery_charge_elsewhere?: { invoice_ref: string } } | null>;

/** ⚠️ 05 v1.0.61 QA8-16 (R8-16): the methods a bill was paid by, each by its full name (the desk's `modeName`, else the
 *  payment's own name through methodName), in order, joined " + "; null when it has no payment in */
export function paidByText(bill: DeskBill, modeName?: (mode_id: string) => string): string | null {
  const names = bill.splits
    .flatMap((s) => s.payments)
    .filter((p) => p.direction === 'in')
    .map((p) => (modeName !== undefined ? modeName(p.mode_id) : methodName({ mode_id: p.mode_id, name: p.mode_name })));
  const distinct = [...new Set(names)];
  return distinct.length === 0 ? null : distinct.join(' + ');
}

export function ReturnSheet({ bill, invoiceRef, paidMethod, waitingMin, busy, err, onClose, onAsk, onWithdraw, preview, modeName, receipt, initial, wholeBill }: { bill: DeskBill; invoiceRef: string; paidMethod: PaidMethod; waitingMin: number | null; busy: boolean; err: ReactNode | null; onClose: () => void; onAsk: (a: ReturnAsk) => void; onWithdraw: () => void; preview?: ReturnPreviewFn; modeName?: (mode_id: string) => string; /** ⚠️ 05 v1.0.81 QA21-1: the receipt tapped (its own lines and what is left of them); absent = the first */ receipt?: DeskSplit | null; /** ⚠️ 05 v1.0.81 QA21-1: units picked when the sheet opens (the rest of a share) */ initial?: Record<string, number>; /** ⚠️ 05 v1.0.81 QA21-1: a split bill's Whole bill covers every receipt */ wholeBill?: WholeBill }) {
  // ⚠️ 05 v1.0.81 QA21-1 (BLOCKER): the lines of THE RECEIPT TAPPED, what is left of each on it (a by-items receipt has
  // only its own dishes; an equal split's line stays returnable on each receipt until its share there is back) — never
  // the bill's first receipt; an older hub (no receipt lines) keeps the bill's lines
  const rc = receipt ?? receiptSplit(bill, null);
  const leftOf = (x: DeskBill['lines'][number]) => receiptLeft(rc, x.order_item_id) ?? x.units - (x.returned_units ?? 0);
  // 05 v1.0.33 STAB-5 (build-shots A-3): a split line's parts are one row (billing/parts.ts, the bill column's rule); the
  // row steps its units and the ask names the parts not yet returned, one unit each
  const live = groupBillLines(bill.lines.filter((l) => leftOf(l) > 0 && !l.tags.includes('comp'))).map(({ line, parts }) => ({
    ...line,
    left: parts.reduce((a, x) => a + leftOf(x), 0),
    parts,
  }));
  const [back, setBack] = useState<Record<string, number>>(() => Object.fromEntries(Object.entries(initial ?? {}).filter(([id]) => live.some((l) => l.order_item_id === id)).map(([id, n]) => [id, Math.min(n, live.find((l) => l.order_item_id === id)!.left)])));
  const [reason, setReason] = useState<ReturnReason | null>(null);
  const [note, setNote] = useState('');
  // ⚠️ 05 v1.0.81 QA21-1: Whole bill on a split bill — every receipt (cleared by any step)
  const [allReceipts, setAllReceipts] = useState(false);
  const split = rc ?? bill.splits[0]!;
  const paidTotal = split.totals.as_paid.total_minor;
  const removed = live.reduce((a, l) => a + Math.round((l.base_minor * (back[l.order_item_id] ?? 0)) / l.units), 0);
  const local = removed === 0 ? 0 : paidTotal - previewTotal(split.totals.as_paid, removed);
  const all = live.every((l) => (back[l.order_item_id] ?? 0) === l.left);
  // ⚠️ 05 v1.0.88 QA24-12: the one rule of a reason's note (reason-note.tsx) — the field's label and this button
  const ready = removed > 0 && !busy && waitingMin === null && noteReady(reason, note);
  const step = (id: string, by: number, max: number) => {
    if (waitingMin !== null) return;
    setAllReceipts(false);
    setBack((x) => ({ ...x, [id]: Math.max(0, Math.min(max, (x[id] ?? 0) + by)) }));
  };
  const everyReceipt = allReceipts && all && wholeBill !== undefined;
  const ask = () => {
    if (!ready) return;
    onAsk({ lines: everyReceipt ? 'all' : linesOf(), reason_code: reason!, ...(note.trim() ? { note: note.trim() } : {}), ...(everyReceipt ? { all_receipts: true } : {}) });
  };
  // ⚠️ 05 v1.0.81 QA21-1: a picked line also paid on another receipt (an equal / amount split) — say where the rest is
  const shareRefs = rc?.invoice == null || everyReceipt ? [] : [...new Set(live.filter((l) => (back[l.order_item_id] ?? 0) > 0).flatMap((l) => l.parts.flatMap((x) => sharesElsewhere(bill, rc.invoice!.invoice_id, x.order_item_id).map((y) => y.invoice_ref))))];
  function linesOf(): ReturnAsk['lines'] {
    const take = (l: (typeof live)[number], n: number) => {
      const out: Array<{ order_item_id: string; units: number }> = [];
      for (const x of l.parts) {
        const k = Math.min(n, leftOf(x));
        if (k > 0) out.push({ order_item_id: x.order_item_id, units: k });
        n -= Math.max(0, k);
        if (n === 0) break;
      }
      return out;
    };
    return all ? 'all' : live.filter((l) => (back[l.order_item_id] ?? 0) > 0).flatMap((l) => take(l, back[l.order_item_id]!));
  }
  // ⚠️ 05 v1.0.48 QB-2 (R2-Q2, R2-7); ⚠️ 05 v1.0.50 S8: the figure before asking is the hub's one figure (the same the
  // manager's card, the give-back and the paid list show), given back in cash; a local estimate only with no preview
  const [hub, setHub] = useState<Awaited<ReturnType<ReturnPreviewFn>>>(null);
  const linesKey = removed === 0 ? '' : JSON.stringify(linesOf());
  useEffect(() => {
    setHub(null);
    if (preview === undefined || linesKey === '') return;
    let on = true;
    void preview(JSON.parse(linesKey) as ReturnAsk['lines']).then((r) => on && setHub(r));
    return () => void (on = false);
  }, [linesKey]);
  // ⚠️ 05 v1.0.81 QA21-1: Whole bill on a split bill — the hub's figure of every receipt together
  const [hubAll, setHubAll] = useState<{ credit_minor: number } | null>(null);
  useEffect(() => {
    setHubAll(null);
    if (!everyReceipt || wholeBill?.preview === undefined) return;
    let on = true;
    void wholeBill.preview().then((r) => on && setHubAll(r));
    return () => void (on = false);
  }, [everyReceipt]);
  const money = everyReceipt ? (hubAll?.credit_minor ?? null) : preview === undefined || removed === 0 ? local : (hub?.credit_minor ?? null);
  return (
    <Sheet
      title={<DtText k="ret.title" v={{ n: <Mono>{invoiceRef}</Mono> }} />}
      sub={
        <>
          <RowTitle r={bill} />
          {/* ⚠️ 05 v1.0.61 QA8-16 (R8-16): the money it reverses, named as paid ("Card · HBL"), never just "Card" */}
          {bill.waiter_name !== null && <> · {bill.waiter_name}</>} · {paidByText({ ...bill, splits: [split] }, modeName) ?? (paidMethod === 'cash' ? dt('pay.cash') : paidMethod === 'card' ? dt('pay.card') : dt('pay.qr'))} <Rs m={paidTotal} />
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
        <button
          type="button"
          className="tk-btn"
          data-ret-whole
          onClick={() => {
            if (waitingMin !== null) return;
            setBack(Object.fromEntries(live.map((l) => [l.order_item_id, l.left])));
            setAllReceipts(wholeBill !== undefined);
          }}
        >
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
                {qtyText({ ...l, units: max }) ?? '—' /* ⚠️ 05 v1.0.94 D7G-1: a weighed line its weight */}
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
      {reason !== null && <NoteField needed={noteNeeded(reason)} reasonLabel={dt(RETURN.find(([c]) => c === 'other')![1])} value={note} onChange={setNote} />}
      {everyReceipt && (
        <div className="dk-why dk-u2-ok" data-ret-all>
          <Ico n="bill" />
          {fill(t('billing.desk.ret_all'), { refs: wholeBill!.refs.join(' + ') })}
        </div>
      )}
      {shareRefs.length > 0 && (
        <div className="dk-why" data-ret-share>
          <Ico n="warn" />
          {fill(t('billing.desk.ret_share'), { refs: shareRefs.join(' + ') })}
        </div>
      )}
      <div className="dk-kv dk-kv--b">
        {dt('ret.back')}{' '}
        {/* ⚠️ 05 v1.0.50 S8: always cash from the drawer, whatever the bill was paid with */}
        <small>· {dt('ret.how_back')}</small>
        {money === null ? <span className="money">—</span> : <Money m={money} />}
      </div>
      {/* ⚠️ 12 v1.6 (QA R3-24, owner D-22): the last food line of a delivery takes its charge back in the same give-back */}
      {!everyReceipt && hub?.delivery_charge_minor !== undefined && (
        <p className="muted" data-ret-charge="">
          {fill(t('billing.desk.ret_charge'), { amount: moneyText(hub.delivery_charge_minor) })}
        </p>
      )}
      {/* ⚠️ 12 v1.6 (owner D-26 "B"): the charge is on another receipt — return it there (no money moves here) */}
      {!everyReceipt && hub?.delivery_charge_elsewhere !== undefined && (
        <p className="muted" data-ret-charge-elsewhere="">
          {fill(t('billing.desk.ret_charge_elsewhere'), { ref: hub.delivery_charge_elsewhere.invoice_ref })}
        </p>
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

/** ⚠️ 05 v1.0.103 D-10: "Paid by Card · Rs 1,040" — each mode's money in on the bill, by its full name, in the order
 *  taken, " + " between modes; null when it has no payment in */
export function paidByAmounts(bill: DeskBill, modes: readonly PaymentModeRow[]): string | null {
  const by = new Map<string, { name: string; minor: number }>();
  for (const p of bill.splits.flatMap((s) => s.payments)) {
    if (p.direction !== 'in') continue;
    const m = modes.find((x) => x.mode_id === p.mode_id);
    const name = methodName(m ?? { mode_id: p.mode_id, name: p.mode_name });
    const had = by.get(name);
    by.set(name, { name, minor: (had?.minor ?? 0) + p.amount_minor });
  }
  if (by.size === 0) return null;
  return fill(t('billing.desk.paid_by'), { modes: [...by.values()].map((x) => `${x.name} · ${money(x.minor)}`).join(' + ') });
}

/** ⚠️ 05 v1.0.103 D-10: the give-back's mode — every active mode, nothing picked until the cashier picks one */
export interface RefundPick {
  modes: readonly PaymentModeRow[];
  mode_id: string | null;
  reference: string;
  onPick: (mode_id: string) => void;
  onReference: (v: string) => void;
}

/** ⚠️ 05 v1.0.103 D-10 / D-14: the picked mode's give-back is ready — a mode picked (no default), its code passes */
export function refundPickReady(refund: RefundPick): boolean {
  return refundReady(refund.modes.find((m) => m.mode_id === refund.mode_id) ?? null, refund.reference);
}

/**
 * ⚠️ 05 v1.0.103 D-10 (owner D-10, 2026-12-21) and D-14 (owner D-14, 2026-12-21, the reopened bill's give-back): how the
 * bill was paid, a chip per active mode (none picked), then the picked mode's amount — the notes for cash, the card
 * machine's code (referenceOk) or a wallet's reference. Enter in the code box gives it back.
 */
function RefundBy({ bill, refund, amount, onEnter }: { bill: DeskBill; refund: RefundPick; amount: number; onEnter: () => void }) {
  const picked = refund.modes.find((m) => m.mode_id === refund.mode_id) ?? null;
  const box = picked === null ? null : refundRefBox(picked);
  const codeBad = box === 'card' && refund.reference.trim() !== '' && !refundReady(picked, refund.reference);
  const paidBy = paidByAmounts(bill, refund.modes);
  return (
    <>
      {/* ⚠️ 05 v1.0.103 D-10 (1): how the bill was paid */}
      {paidBy !== null && (
        <div className="dk-kv" data-paid-by="">
          {paidBy}
        </div>
      )}
      {/* ⚠️ 05 v1.0.103 D-10 (2): the cashier / manager picks the mode — none picked by default */}
      {/* ⚠️ 05 v1.0.103 D-10b (4) (QA R3-08 leftover (a)): the desk's dk-reasons buttons, the picked one `is-sel` — the
          card-method picker's selected look (a bare tk-chip showed no pick) */}
      <div className="dk-fld" role="group" aria-label={t('billing.desk.refund_by')} data-refund-modes="">
        <label>{t('billing.desk.refund_by')}</label>
        <div className={`dk-reasons${refund.modes.length === 2 ? ' dk-reasons--2' : ' dk-reasons--3'}`}>
          {refund.modes.map((m) => (
            <button key={m.mode_id} type="button" className={refund.mode_id === m.mode_id ? 'is-sel' : ''} aria-pressed={refund.mode_id === m.mode_id} data-refund-mode={m.mode_id} onClick={() => refund.onPick(m.mode_id)}>
              {methodName(m)}
            </button>
          ))}
        </div>
      </div>
      {picked === null ? (
        <div className="dk-why" data-refund-pick="">
          {t('billing.desk.refund_pick')}
        </div>
      ) : (
        <div className="dk-fld dk-refund" data-refund={picked.mode_id}>
          <b>
            {picked.kind === 'cash' ? (
              <TText k="billing.desk.refund_cash" v={{ amount: <Rs m={amount} /> }} />
            ) : (
              <>
                {methodName(picked)} <Rs m={amount} />
              </>
            )}
          </b>
          {picked.kind === 'cash' && <Notes minor={amount} />}
          {/* ⚠️ 05 v1.0.103 D-10 (4): a card refund asks the card machine's code, as a card payment (referenceOk) */}
          {box !== null && (
            <label className="dk-ref-in">
              <span>{box === 'card' ? dt('card.code') : dt('qr.ref')}</span>
              <input
                type="text"
                dir="ltr"
                autoComplete="off"
                maxLength={60}
                value={refund.reference}
                data-refund-ref={box}
                aria-invalid={codeBad || undefined}
                onChange={(e) => refund.onReference(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onEnter();
                }}
              />
              {box === 'card' && <small className={codeBad ? 'dk-why dk-why--danger' : 'muted'}>{dt('card.code_hint')}</small>}
            </label>
          )}
        </div>
      )}
    </>
  );
}

/** ReturnGiveBack: approved — give the money back, the credit note prints */
const NO_PICK: RefundPick = { modes: [], mode_id: null, reference: '', onPick: () => undefined, onReference: () => undefined };

export function ReturnGivePanel({ bill, ret, clock, busy, err, onGive, refund = NO_PICK }: { bill: DeskBill; ret: FlowReturn; clock: (ms: number) => string; busy: boolean; err: ReactNode | null; onGive: () => void; refund?: RefundPick }) {
  // ⚠️ 05 v1.0.50 S8: the hub's one figure. ⚠️ 05 v1.0.103 D-10 (owner D-10, 2026-12-21; replaces S8's cash only): given
  // back by the mode the cashier picks (no default); a card asks the machine's code, a wallet its reference
  const ready = refundPickReady(refund);
  const give = () => {
    if (!busy && ready) onGive();
  };
  const paid = bill.splits.flatMap((s) => s.payments).reduce((a, p) => a + (p.direction === 'in' ? p.amount_minor : -p.amount_minor), 0);
  // ⚠️ 05 v1.0.46 DU-42: an older hub's return names no lines; with one return on the bill, its lines are the returned
  // units. ⚠️ 05 v1.0.61 QA8-NIT: the hub names every return's own lines (the second credit note's "Why?" too)
  const lines = ret.lines ?? ((bill.returns ?? []).length === 1 ? bill.lines.filter((l) => (l.returned_units ?? 0) > 0).map((l) => ({ order_item_id: l.order_item_id, units: l.returned_units! })) : []);
  // ⚠️ 05 v1.0.91 QA26-9: a share of a split receipt reads "½ of 1 × …" (the return's receipt plan, returnLineText)
  const share = receiptShare(bill, ret.invoice_id);
  const what = lines
    .map((l) => {
      const line = bill.lines.find((x) => x.order_item_id === l.order_item_id);
      return line ? shareText(line.name, l.units, share, line) : null; // ⚠️ 05 v1.0.94 D7G-1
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
          <RefundBy bill={bill} refund={refund} amount={ret.credit_minor} onEnter={give} />
          <Facts
            rows={[
              [
                dt('done.invoice'),
                <span key="c">
                  <Mono>{ret.credit_invoice_ref}</Mono> <Chip tone="warn">{creditNote()}</Chip>
                </span>,
              ],
              ...(ret.approved ? ([[dt('trail.col.ok'), <Approver key="a" a={ret.approved} clock={clock} />]] as Array<[ReactNode, ReactNode]>) : []),
              // ⚠️ 05 v1.0.45 DU-39: Why? only when known (the hub's returns[] carries no reason; this desk's own ask does)
              // ⚠️ 05 v1.0.88 QA23-8 (counter): the reason, its typed note (THE join, reasonWithNote), then what came back
              ...(ret.reason_code !== undefined ? ([[dt('disc.reason'), <span key="w" data-ret-why="">{reasonWithNote(reasonWithNote(returnReasonLabel(ret.reason_code), ret.note), what)}</span>]] as Array<[ReactNode, ReactNode]>) : []),
            ]}
          />
        </>
      }
      foot={
        <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--danger dk-paid" {...(busy || !ready ? { 'aria-disabled': true as const } : {})} onClick={give} data-paid>
          <Ico n="cash" />
          <DtText k="ret.give_btn" v={{ n: <Rs m={ret.credit_minor} /> }} /> <Kbd k="Enter" />
        </button>
      }
    />
  );
}
