import type { ReactNode } from 'react';
import type { Totals } from '../billing/contracts';
import { dt, DtText, type DeskKey } from './i18n';
import { Chip, Ico, Kbd, Money, MoneyDec, Num, off, Tm } from './parts';
import { IdBadge, RowTitle, TYPE_ICON } from './Rail';
import { itemCount, totalsFor, type PartTotals } from './model';
import { groupBillLines } from '../billing/parts';
import type { DeskMethod } from './keymap';
import type { DeskBill } from './data/types';
import { t as i18n } from '../../i18n';
import { fill } from '../../i18n/en';

// 05 v1.0.43 DU-6, DU-7 (frames DeskBill, DeskServiceCharge, DeskTotalChanged, DeskBlocked, DeskHome): the bill column —
// header, actions, lines, the totals of the picked method with the one-tap service charge row, the fiscal line; and
// the idle column (gen/core.py `bill_head`, `bill_acts`, `ln`, `totals`, `fisc`, `idle_col`).

const TAX_KEY: Record<DeskMethod, DeskKey> = { cash: 'bill.tax_cash', card: 'bill.tax_card', qr: 'bill.tax_qr' };
const TOTAL_KEY: Record<DeskMethod, DeskKey> = { cash: 'bill.total_cash', card: 'bill.total_card', qr: 'bill.total_qr' };

export const pct = (bp: number) => `${Number((bp / 100).toFixed(2))}%`;

export interface BillColProps {
  bill: DeskBill;
  method: DeskMethod | null;
  /** the method's tax rate (DB-2) and total due (DB-2 (4)) from the hub */
  methodRate: number | null;
  methodDue: number | null;
  /** every distinct rate of the three buttons, for "Sales tax · pick cash or card  16% · 5%" */
  rates: number[];
  acts: boolean;
  actsDisabled: boolean;
  fiscalWaiting: number | null;
  /** ⚠️ 05 v1.0.48 QB-9 (R2-11, R2-21): the PRA line as the hub says — `ok` connected, `not_needed` (no PRA adapter, or
   *  this bill's invoice `not_required`), `offline` (the hub is away: never "connected"); null = not known (no line) */
  fiscal?: 'ok' | 'not_needed' | 'offline' | null;
  clock: (ms: number) => string;
  headChip?: ReactNode;
  extraTop?: ReactNode;
  /** DB-6: the one-tap service charge row is shown on an open dine-in bill */
  onServiceCharge?: ((on: boolean) => void) | null;
  onAct: (a: 'split' | 'discount' | 'check' | 'more') => void;
  footer?: ReactNode;
  /** ⚠️ 05 v1.0.49 QC-1 (R2-15): a part-paid bill's left-to-pay, one amount per method with its word ("Rs 5,100 cash",
   *  "Rs 6,079 card"); null = nothing paid yet (the method's total as before) */
  left?: Array<{ minor: number; word: string }> | null;
  /** ⚠️ 05 v1.0.50 QD-12 (R2-15): a part-paid bill with a method picked — each part's own tax line and their total */
  part?: PartTotals | null;
  /** lane U2: the discount reason's label (settings `discount_reasons`); absent = the code */
  discountLabel?: (code: string) => string;
}

export function BillCol(p: BillColProps) {
  const b = p.bill;
  const t: Totals = totalsFor(b, p.method);
  const svcRow = b.order_type === 'dine_in' && p.onServiceCharge != null && b.state !== 'closed';
  const svcOn = !b.service_charge.removed && t.service_charge_minor > 0;
  const paid = b.splits.filter((s) => s.state === 'open').flatMap((s) => s.payments).reduce((a, x) => a + (x.direction === 'in' ? x.amount_minor : -x.amount_minor), 0);
  const tax = t.taxes.reduce((a, x) => a + x.tax_minor, 0);
  const rate = p.methodRate ?? t.taxes[0]?.rate_bp ?? 0;
  // ⚠️ 05 v1.0.48 QB-11 (R2-15): a closed bill's tax is what it was paid with (its as-paid rows): one line per class and
  // rate — a mixed bill shows cash 16 % and card 5 % as the receipt does, each label with its own figure
  const paidTaxes = b.state === 'closed' ? (b.splits.find((s) => s.state === 'closed') ?? b.splits[0])?.totals.as_paid.taxes : undefined;
  const taxLines =
    paidTaxes !== undefined && paidTaxes.length > 0
      ? [...paidTaxes.reduce((m, x) => m.set(`${x.payment_class}:${x.rate_bp}`, { cls: x.payment_class, rate: x.rate_bp, minor: (m.get(`${x.payment_class}:${x.rate_bp}`)?.minor ?? 0) + x.tax_minor, qr: x.mode_ids?.some((id) => id !== 'card') === true }), new Map<string, { cls: 'cash' | 'digital'; rate: number; minor: number; qr: boolean }>()).values()]
      : null;
  const taxKeyOf = (cls: 'cash' | 'digital', qr: boolean): DeskKey => (cls === 'cash' ? TAX_KEY.cash : qr || p.method === 'qr' ? TAX_KEY.qr : TAX_KEY.card);
  return (
    <section className="dk-bill">
      <div className={`dk-bh dk-t--${b.order_type}`}>
        <IdBadge r={b} />
        <div>
          <h1>
            <RowTitle r={b} />
          </h1>
          <div className="dk-bh__m">
            <span>
              <Ico n={TYPE_ICON[b.order_type] ?? 'bill'} />
              {dt(`desk.type.${b.order_type}`)}
            </span>
            {b.waiter_name !== null && (
              <span>
                <Ico n="user" />
                {dt('bill.waiter', { n: b.waiter_name })}
              </span>
            )}
            {b.asked_at !== null && b.order_type === 'dine_in' && (
              <span>
                <Ico n="clock" />
                <DtText k="bill.asked_at" v={{ t: <Tm>{p.clock(b.asked_at)}</Tm> }} />
              </span>
            )}
            {/* DU-32 (A-6): the bill view's check_printed_at also carries the seating's bill_requested_at; "printed" only
                with a check-bill job that printed / is printing */}
            {b.check_printed_at !== null && b.prints.some((x) => x.doc_kind === 'check' && x.state !== 'failed' && x.state !== 'cancelled') && (
              <span>
                <Ico n="print" />
                <DtText k="bill.check_printed" v={{ t: <Tm>{p.clock(b.check_printed_at)}</Tm> }} />
              </span>
            )}
            {p.headChip}
          </div>
        </div>
      </div>
      {p.extraTop}
      {p.acts && (
        <div className="dk-acts">
          <button type="button" className="tk-btn" {...off(p.actsDisabled)} onClick={() => !p.actsDisabled && p.onAct('split')}>
            <Ico n="split" />
            {dt('bill.act.split')} <Kbd k="S" />
          </button>
          <button type="button" className="tk-btn" {...off(p.actsDisabled)} onClick={() => !p.actsDisabled && p.onAct('discount')}>
            <Ico n="percent" />
            {dt('bill.act.discount')}
            <span className="tk-chip tk-chip--warn dk-x-mini">
              <Ico n="shield" />
            </span>
          </button>
          <button type="button" className="tk-btn" {...off(p.actsDisabled)} onClick={() => !p.actsDisabled && p.onAct('check')}>
            <Ico n="print" />
            {dt('bill.act.check')}
          </button>
          <button type="button" className="tk-btn" {...off(p.actsDisabled)} onClick={() => !p.actsDisabled && p.onAct('more')}>
            <Ico n="more" />
            {dt('bill.act.more')}
          </button>
        </div>
      )}
      <div className="dk-lines">
        <div className="dk-lines__h">
          <span>{dt('bill.on_bill')}</span>
          <span>
            <DtText k="bill.items" v={{ n: <Num>{itemCount(b)}</Num> }} />
          </span>
        </div>
        {groupBillLines(b.lines).map(({ line: l, parts }) => {
          // 05 v1.0.33 STAB-5: a split line's parts are one row (billing/parts.ts, the bill screen's rule; build-shots A-3)
          const returned = parts.some((x) => (x.returned_units ?? 0) > 0);
          // ⚠️ 05 v1.0.47 QA-29 (F43): struck only when every unit came back; a part return keeps the line, "1 returned"
          const allBack = returned && parts.reduce((a, x) => a + (x.returned_units ?? 0), 0) >= l.units;
          return (
            <div key={l.order_item_id} className={`dk-ln${allBack ? ' dk-ln--off' : ''}`}>
              <span className="q" dir="ltr">
                {l.units}×
              </span>
              <span className="n">
                <span className="dk-ln__name">{l.name}</span>
                {l.tags.includes('comp') && <Chip tone="ok" icon="gift">{dt('bill.tag.comp')}</Chip>}
                {l.tags.includes('pending_void') && <Chip tone="warn" icon="warn">{dt('bill.tag.void')}</Chip>}
                {l.added_after_close && <Chip tone="info">{dt('bill.tag.new')}</Chip>}
                {/* ⚠️ 05 v1.0.45 DU-37 (05 v1.0.44 DB-42): a returned line keeps its invoiced price; the returned units beside it */}
                {returned && <Chip tone="warn" icon="undo">{fill(i18n('billing.desk.returned_units'), { n: String(parts.reduce((a, x) => a + (x.returned_units ?? 0), 0)) })}</Chip>}
              </span>
              <Money m={l.base_minor} />
            </div>
          );
        })}
      </div>
      <div className="dk-tot">
        <div className="dk-tot__r">
          {dt('bill.subtotal')}
          <Money m={t.subtotal_minor} />
        </div>
        {t.discount_minor > 0 && (
          <div className="dk-tot__r dk-tot__r--minus">
            {dt('bill.discount', { r: p.discountLabel ? p.discountLabel(b.discount?.reason_code ?? '') : (b.discount?.reason_code ?? '') })}
            <Money m={-t.discount_minor} />
          </div>
        )}
        {svcRow && svcOn && (
          <div className="dk-tot__r dk-svc is-on">
            <DtText k="bill.service_pct" v={{ n: <Num>{pct(b.service_charge.rate_bp)}</Num> }} />
            <button type="button" className="dk-svc__b" onClick={() => p.onServiceCharge?.(false)}>
              <Ico n="x" cls="ico ico--sm" />
              {dt('bill.svc_remove')}
            </button>
            <Money m={t.service_charge_minor} />
          </div>
        )}
        {svcRow && !svcOn && (
          <div className="dk-tot__r dk-svc">
            <button type="button" className="dk-svc__b" onClick={() => p.onServiceCharge?.(true)}>
              <Ico n="plus" cls="ico ico--sm" />
              <DtText k="bill.svc_add" v={{ n: <Num>{pct(b.service_charge.rate_bp || 500)}</Num> }} />
            </button>
          </div>
        )}
        {!svcRow && t.service_charge_minor > 0 && (
          <div className="dk-tot__r">
            {dt('bill.service')}
            <Money m={t.service_charge_minor} />
          </div>
        )}
        {p.method === null ? (
          <div className="dk-tot__r">
            {dt('bill.tax_pick')}
            <span className="muted dk-x-rates">
              {p.rates.map(pct).join(' · ')}
            </span>
          </div>
        ) : p.part != null ? (
          <>
            {p.part.lines.map((x) => (
              <div key={`${x.cls}:${x.rate}`} className="dk-tot__r" data-part-tax>
                <DtText k={taxKeyOf(x.cls, x.qr)} v={{ n: <Num>{pct(x.rate)}</Num> }} />
                <MoneyDec m={x.minor} />
              </div>
            ))}
            {p.part.rounding !== 0 && (
              <div className="dk-tot__r">
                {dt('bill.round')}
                <small dir="ltr">
                  {p.part.rounding > 0 ? '+' : '−'}
                  {(Math.abs(p.part.rounding) / 100).toFixed(2)}
                </small>
              </div>
            )}
            <div className="dk-tot__r" data-part-total>
              {dt('bill.total')}
              <Money m={p.part.total} />
            </div>
          </>
        ) : (
          <>
            {taxLines !== null ? (
              taxLines.map((x) => (
                <div key={`${x.cls}:${x.rate}`} className="dk-tot__r">
                  <DtText k={taxKeyOf(x.cls, x.qr)} v={{ n: <Num>{pct(x.rate)}</Num> }} />
                  <MoneyDec m={x.minor} />
                </div>
              ))
            ) : (
              <div className="dk-tot__r">
                <DtText k={t.taxes[0] !== undefined ? taxKeyOf(t.taxes[0].payment_class, false) : TAX_KEY[p.method]} v={{ n: <Num>{pct(t.taxes[0]?.rate_bp ?? rate)}</Num> }} />
                <MoneyDec m={tax} />
              </div>
            )}
            {t.rounding_minor !== 0 && (
              <div className="dk-tot__r">
                {dt('bill.round')}
                <small dir="ltr">
                  {t.rounding_minor > 0 ? '+' : '−'}
                  {(Math.abs(t.rounding_minor) / 100).toFixed(2)}
                </small>
              </div>
            )}
            {p.left == null && paid > 0 && (
              <div className="dk-tot__r dk-tot__r--minus">
                {dt('bill.paid_part')}
                <Money m={-paid} />
              </div>
            )}
            {p.left == null && (
              <div className="dk-tot__r dk-tot__r--big">
                {dt(TOTAL_KEY[p.method])}
                <Money m={p.methodDue ?? t.total_minor - paid} />
              </div>
            )}
          </>
        )}
        {p.left != null && <LeftRows left={p.left} paid={paid} />}
      </div>
      {p.fiscal === 'offline' ? (
        <div className="dk-fisc dk-fisc--warn">
          <Ico n="wifioff" />
          {i18n('billing.desk.pra_offline')}
        </div>
      ) : p.fiscal === 'not_needed' ? (
        <div className="dk-fisc">
          <Ico n="info" />
          {i18n('billing.desk.pra_not_needed')}
        </div>
      ) : p.fiscalWaiting !== null && p.fiscalWaiting > 0 ? (
        <div className="dk-fisc dk-fisc--warn">
          <Ico n="clock" />
          <DtText k="bill.fiscal_wait" v={{ n: <Num>{p.fiscalWaiting}</Num> }} />
        </div>
      ) : p.fiscal === 'ok' ? (
        <div className="dk-fisc dk-fisc--ok">
          <Ico n="checkc" />
          {dt('bill.fiscal_ok')}
        </div>
      ) : null}
      {p.footer}
    </section>
  );
}

export function IdleCol() {
  const keys: Array<[string, DeskKey]> = [
    ['7', 'desk.keys.type'],
    ['Enter', 'desk.keys.open'],
    ['/ * −', 'desk.keys.method3'],
    ['0–9', 'desk.keys.given'],
    ['Enter', 'desk.keys.paid'],
    ['S', 'desk.keys.split'],
    ['▮▯▮', 'desk.keys.scan'],
  ];
  return (
    <section className="dk-bill">
      <div className="dk-idle">
        <div className="tk-empty__ic">
          <Ico n="bill" />
        </div>
        <b>{dt('desk.idle_t')}</b>
        <p>{dt('desk.idle_p')}</p>
        <div className="dk-keys">
          {keys.map(([k, s], i) => (
            <span key={i} className="dk-x-contents">
              <Kbd k={k} />
              <span>{dt(s)}</span>
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

/** ⚠️ 05 v1.0.49 QC-1 (R2-15): "Already paid Rs 5,000" told (never subtracted from a total at another rate) and "Left:
 *  Rs 5,100 cash or Rs 6,079 card" — each amount with its method word */
function LeftRows({ left, paid }: { left: Array<{ minor: number; word: string }>; paid: number }) {
  return (
    <>
      {paid > 0 && (
        <div className="dk-tot__r">
          {dt('bill.paid_part')}
          <Money m={paid} />
        </div>
      )}
      <div className="dk-tot__r dk-tot__r--big dk-left" data-left>
        {i18n('billing.desk.left')}{' '}
        {left.map((x, i) => (
          <span key={x.word} className="dk-left__m">
            {i > 0 && ` ${i18n('billing.desk.left_or')} `}
            <Money m={x.minor} /> {x.word}
          </span>
        ))}
      </div>
    </>
  );
}
