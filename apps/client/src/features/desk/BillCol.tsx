import { Fragment, type ReactNode } from 'react';
import { dt, DtText, type DeskKey } from './i18n';
import { Chip, Ico, Kbd, Money, Num, off, Tm } from './parts';
import { IdBadge, RowTitle, TYPE_ICON } from './Rail';
import { itemCount, receiptsOf, returnedText, summaryOf, unitsLeft, type DeskSplit } from './model';
import { optionLines, taxInsideRows, type BillSummary } from '@pos/domain';
import { money } from './format';
import { groupBillLines } from '../billing/parts';
import type { DeskMethod } from './keymap';
import type { DeskBill } from './data/types';
import { t as i18n } from '../../i18n';
import { fill } from '../../i18n/en';
import { reasonWithNote } from './reason-note';
import { qtyText } from '../../i18n/line-qty';
import { seedName } from '../../i18n/seed-names';
import { billChargeMinor } from '../billing/delivery-charge';

// 05 v1.0.43 DU-6, DU-7 (frames DeskBill, DeskServiceCharge, DeskTotalChanged, DeskBlocked, DeskHome): the bill column —
// header, actions, lines, the totals of the picked method with the one-tap service charge row, the fiscal line; and
// the idle column (gen/core.py `bill_head`, `bill_acts`, `ln`, `totals`, `fisc`, `idle_col`).

const TAX_KEY: Record<DeskMethod, DeskKey> = { cash: 'bill.tax_cash', card: 'bill.tax_card', qr: 'bill.tax_qr' };
const TOTAL_KEY: Record<DeskMethod, DeskKey> = { cash: 'bill.total_cash', card: 'bill.total_card', qr: 'bill.total_qr' };
const LEFT_KEY = { cash: 'billing.desk.left_cash', card: 'billing.desk.left_card', qr: 'billing.desk.left_qr' } as const;
/** the desk's mode kinds as summary modes (an older hub without `summary`) */
const kindModes = (kinds: Readonly<Record<string, string>>) => Object.entries(kinds).map(([mode_id, kind]) => ({ mode_id, kind, name: mode_id, payment_class: kind === 'cash' ? ('cash' as const) : ('digital' as const) }));

/** ⚠️ 05 v1.0.54 QA5-14: a button that acts on a pointer tap only (Enter / Space do nothing) */
export const tapOnly = (e: { key: string; preventDefault: () => void }) => {
  if (e.key === 'Enter' || e.key === ' ') e.preventDefault();
};

export const pct = (bp: number) => `${Number((bp / 100).toFixed(2))}%`;

export interface BillColProps {
  bill: DeskBill;
  /** ⚠️ 05 v1.0.81 QA21-1: the paid bill's receipts (the column's bill is the split bill folded into one) */
  receipts?: DeskSplit[];
  /** ⚠️ 05 v1.0.50 S2: another counter is taking payment for this bill (or took it over from this one): dimmed, inert */
  frozen?: boolean;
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
  onAct: (a: 'split' | 'discount' | 'check' | 'more') => void;
  footer?: ReactNode;
  /** lane U2: the discount reason's label (settings `discount_reasons`); absent = the code */
  discountLabel?: (code: string) => string;
  /** ⚠️ 05 v1.0.52 QA4-5: mode id → kind (the modes the desk read), so every card method's tax reads "card" */
  kinds?: Readonly<Record<string, string>>;
  /** ⚠️ 05 v1.0.54 QA5-3 (R5-3): the hub's bill summary to render (DeskScreen picks the method's); absent = as the bill stands */
  summary?: BillSummary;
  /** ⚠️ 12 v1.6 note D-15 (owner D-15): the snapshot's delivery charge item name — its line's own row under Items; absent / null = none */
  chargeName?: string | null;
}

export function BillCol(p: BillColProps) {
  const b = p.bill;
  const rcs = p.receipts ?? receiptsOf(b);
  // ⚠️ 05 v1.0.54 QA5-3 (R5-3): the hub's summary for the picked method (or as the bill stands) — rendered, never recomputed
  const sum = p.summary ?? summaryOf(b, kindModes(p.kinds ?? {}), null);
  // ⚠️ 05 v1.0.113 TI-1 (QA P3-14): tax inside the prices → the rows that make the total, then the tax as a remark
  const inside = b.prices_include_tax === true ? taxInsideRows(sum, b.splits, sum.left_key === 'cash' ? 'cash' : 'digital', b.currency?.exponent ?? 2) : null;
  const serviceTaxed = inside !== null && inside.adds.find((r) => r.kind === 'service')?.minor !== sum.rows.find((r) => r.kind === 'service')?.minor;
  // ⚠️ 12 v1.6 note D-15 (owner D-15; QA R3-07 (5)): the hub's `items` row shown as Items + "Delivery charge" (the charge
  // line's base in whole units, "Free" at 0) — the two still add up to the hub's row, so the footer still adds up
  const unit = 10 ** (b.currency?.exponent ?? 2);
  const chargeMinor = billChargeMinor(b, p.chargeName);
  const charge = chargeMinor === null ? null : Math.sign(chargeMinor) * Math.round(Math.abs(chargeMinor) / unit) * unit;
  const chargeOf = (itemsMinor: number): number | null => (charge !== null && charge >= 0 && charge <= itemsMinor ? charge : null);
  // ⚠️ 05 v1.0.57 P3 (R6-25): the tax row always shows its amount (the summary's method: cash when none is picked)
  return (
    <section className={`dk-bill${p.frozen === true ? ' dk-bill--frozen' : ''}`} {...(p.frozen === true ? { 'data-frozen': '', 'aria-disabled': true } : {})}>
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
            {/* ⚠️ 05 v1.0.65 QA10-1 (R10-1): the check bill's print state — "Check bill printed <print time>" only from the
                printer's ack (the hub's check_printed_at); a tap that did not print says "Not printed · <printer>"; queued,
                "Check bill printing"; re-read live on the ack / failure (the hub's bill frame) */}
            {(() => {
              const c = checkPrintState(b);
              if (c === null) return null;
              if ('at' in c) {
                // ⚠️ 05 v1.0.68 QA11-9 (R11-9): a check bill printed with an old amount says so (the tablet chip says it too)
                if (c.state === 'old')
                  return (
                    <span data-check-print="old" className="dk-u4-danger">
                      <Ico n="print" />
                      {i18n('tables.mark.check_old')}
                    </span>
                  );
                return (
                  <span data-check-print="printed">
                    <Ico n="print" />
                    <DtText k="bill.check_printed" v={{ t: <Tm>{p.clock(c.at)}</Tm> }} />
                  </span>
                );
              }
              return (
                <span data-check-print={c.state} className={c.state === 'failed' ? 'dk-u4-danger' : undefined}>
                  <Ico n="print" />
                  {c.state === 'failed' ? fill(i18n('stage.not_printed'), { printer: c.printer ?? '' }) : c.printer === null ? i18n('billing.desk.check_printing') : fill(i18n('billing.desk.check_printing_on'), { printer: c.printer })}
                </span>
              );
            })()}
            {p.headChip}
          </div>
        </div>
      </div>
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
          {/* ⚠️ 05 v1.0.54 QA5-14 (R5-14): a check bill prints ONLY on a tap — the button never keeps the focus and ignores
              Enter / Space, so the desk's Enter (Paid, a refused card) can never print one (QA: T9 at 7:35, slip 037) */}
          <button type="button" className="tk-btn" data-check-bill {...off(p.actsDisabled)} onKeyDown={tapOnly} onClick={(e) => (e.currentTarget.blur(), !p.actsDisabled && p.onAct('check'))}>
            <Ico n="print" />
            {dt('bill.act.check')}
          </button>
          <button type="button" className="tk-btn" {...off(p.actsDisabled)} onClick={() => !p.actsDisabled && p.onAct('more')}>
            <Ico n="more" />
            {dt('bill.act.more')}
          </button>
        </div>
      )}
      {/* ⚠️ 05 v1.0.58 QA6-20 (R6-20): banners (a held round, "Print the new check bill", the desk's own: Cash to safe,
          offline, drawer in use) come BELOW the bill's actions — Split / Discount / Check bill never move under the finger
          when one comes or goes (a Discount tap landed on a banner) */}
      {p.extraTop}
      <div className="dk-lines">
        <div className="dk-lines__h">
          <span>{dt('bill.on_bill')}</span>
          <span>
            <DtText k="bill.items" v={{ n: <Num>{itemCount(b, rcs)}</Num> }} />
          </span>
        </div>
        {groupBillLines(b.lines).map(({ line: l, parts }) => {
          // 05 v1.0.33 STAB-5: a split line's parts are one row (billing/parts.ts, the bill screen's rule; build-shots A-3)
          const returned = parts.some((x) => (x.returned_units ?? 0) > 0);
          // ⚠️ 05 v1.0.47 QA-29 (F43): struck only when every unit came back; a part return keeps the line, "1 returned"
          // ⚠️ 05 v1.0.81 QA21-1: an equal / amount split bills the line on every receipt — struck only when every
          // receipt's share is back (one share back leaves it standing, returnable on the other receipt)
          // ⚠️ 05 v1.0.86 QA23-6: by `unitsLeft`, the one rule the header's "n items" reads too
          const allBack = returned && parts.every((x) => unitsLeft(rcs, x) === 0);
          return (
            <div key={l.order_item_id} className={`dk-ln${allBack ? ' dk-ln--off' : ''}`}>
              <span className="q" dir="ltr">
                {qtyText(l) ?? '—' /* ⚠️ 05 v1.0.94 D7G-1: a weighed line its weight ("1.25 kg"), never "1×" */}
              </span>
              <span className="n">
                <span className="dk-ln__name">{seedName(l.name)}</span>
                {l.tags.includes('comp') && <Chip tone="ok" icon="gift">{dt('bill.tag.comp')}</Chip>}
                {l.tags.includes('pending_void') && <Chip tone="warn" icon="warn">{dt('bill.tag.void')}</Chip>}
                {/* ⚠️ 05 v1.0.53 S6b: a held round's line — on the bill, not in the kitchen yet */}
                {l.tags.includes('held') && (
                  <Chip tone="warn" icon="clock">
                    {i18n('held.tag')}
                  </Chip>
                )}
                {l.added_after_close && <Chip tone="info">{dt('bill.tag.new')}</Chip>}
                {/* ⚠️ 05 v1.0.45 DU-37 (05 v1.0.44 DB-42): a returned line keeps its invoiced price; the returned units beside it */}
                {/* ⚠️ 05 v1.0.90 QA25-9: one text with the struck rule — "returned" when every share came back */}
                {returned && <Chip tone="warn" icon="undo">{returnedText(rcs, parts)}</Chip>}
                {/* ⚠️ 05 v1.0.69 DQ2-1: every plain option under the line, by name only (the papers' text, domain optionLines) */}
                {(l.options ?? []).length > 0 && (
                  <span className="dk-ln__opts">
                    {optionLines(l.options).map((t, i) => (
                      <span key={i} className="dk-ln__opt" data-ln-option="">
                        {t}
                      </span>
                    ))}
                  </span>
                )}
              </span>
              <Money m={l.base_minor} />
            </div>
          );
        })}
      </div>
      {/* ⚠️ 05 v1.0.54 QA5-3 (R5-3): the footer is the hub's bill summary, rendered — never recomputed here. Its rows add
          up to its total in every case (part paid, split, mixed, after a return); a mixed bill says "Total". */}
      <div className="dk-tot" data-summary>
        {(inside === null ? sum.rows : [...inside.adds, ...inside.inside]).map((r, i) =>
          r.kind === 'items' ? (
            <Fragment key={i}>
              <div className="dk-tot__r" data-sum-row="items">
                {dt('bill.subtotal')}
                <Money m={r.minor - (chargeOf(r.minor) ?? 0)} />
              </div>
              {chargeOf(r.minor) !== null && (
                <div className="dk-tot__r" data-sum-row="delivery_charge">
                  {i18n('dd.charge')}
                  {chargeOf(r.minor) === 0 ? <span className="money">{i18n('dl.charge_free')}</span> : <Money m={chargeOf(r.minor)!} />}
                </div>
              )}
            </Fragment>
          ) : r.kind === 'discount' ? (
            <div key={i} className="dk-tot__r dk-tot__r--minus" data-sum-row="discount">
              {/* ⚠️ 05 v1.0.88 QA23-8 (counter): the reason, then its typed note (THE join, reasonWithNote) */}
              {dt('bill.discount', { r: reasonWithNote(p.discountLabel ? p.discountLabel(b.discount?.reason_code ?? '') : (b.discount?.reason_code ?? ''), b.discount?.note) })}
              <Money m={r.minor} />
            </div>
          ) : r.kind === 'service' ? (
            <div key={i} className="dk-tot__r" data-svc-row data-sum-row="service">
              <DtText k={serviceTaxed ? 'bill.service_pct_taxed' : 'bill.service_pct'} v={{ n: <Num>{pct(b.service_charge.rate_bp)}</Num> }} />
              <Money m={r.minor} />
            </div>
          ) : r.kind === 'tax' && inside !== null ? (
            <div key={i} className="dk-tot__r" data-tax-row={r.key} data-sum-row="tax" data-tax-inside="">
              <span>
                <DtText k={TAX_KEY[r.key]} v={{ n: <Num>{pct(r.rate_bp)}</Num> }} />
                {dt('bill.tax_inside')}
              </span>
              <small dir="ltr">{money(r.minor)}</small>
            </div>
          ) : r.kind === 'tax' ? (
            <div key={i} className="dk-tot__r" data-tax-row={r.key} data-sum-row="tax">
              <DtText k={TAX_KEY[r.key]} v={{ n: <Num>{pct(r.rate_bp)}</Num> }} />
              <Money m={r.minor} />
            </div>
          ) : (
            <div key={i} className="dk-tot__r" data-sum-row="rounding">
              {dt('bill.round')}
              <small dir="ltr">
                {r.minor > 0 ? '+' : '−'}
                {money(Math.abs(r.minor))}
              </small>
            </div>
          ),
        )}
        {/* ⚠️ 05 v1.0.57 P3 (R6-5, R6-26): a part-paid bill — Total, "Already paid −Rs 500", Left in ONE method (the summary's) */}
        {b.state !== 'closed' && sum.paid_minor > 0 ? (
          <>
            <div className="dk-tot__r" data-sum-total>
              {/* a part-paid bill: "Total", then Already paid and Left by its method — never "Total in cash" above them */}
              {dt('bill.total')}
              <Money m={sum.total_minor} />
            </div>
            <div className="dk-tot__r dk-tot__r--minus" data-sum-paid>
              {dt('bill.paid_part')}
              <Money m={-sum.paid_minor} />
            </div>
            <div className="dk-tot__r dk-tot__r--big" data-foot-total>
              {`${i18n('billing.desk.left')} ${i18n(LEFT_KEY[sum.left_key])}`}
              <Money m={sum.left_minor} />
            </div>
          </>
        ) : (
          <>
            <div className="dk-tot__r dk-tot__r--big" data-foot-total data-sum-total>
              {dt(sum.total_key === 'total' ? 'bill.total' : TOTAL_KEY[sum.total_key])}
              <Money m={sum.total_minor} />
            </div>
            {/* ⚠️ 05 v1.0.57 P3 (R6-4): a paid bill says so — never "Left" */}
            {b.state === 'closed' && (
              <div className="dk-tot__r" data-paid-full>
                <Ico n="checkc" />
                {i18n('billing.desk.paid_full')}
              </div>
            )}
          </>
        )}
        {sum.credits.map((c) => (
          <div key={c.ref} className="dk-tot__r dk-tot__r--minus" data-sum-credit>
            {fill(i18n('billing.desk.credit_row'), { ref: c.ref })}
            <Money m={c.minor} />
          </div>
        ))}
        {sum.after_return_minor !== null && (
          <div className="dk-tot__r dk-tot__r--big" data-sum-after>
            {i18n('billing.desk.after_return')}
            <Money m={sum.after_return_minor} />
          </div>
        )}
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

export function IdleCol({ banner }: { banner?: ReactNode } = {}) {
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
      {banner}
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

/**
 * ⚠️ 05 v1.0.65 QA10-1 (R10-1): THE desk's check bill print state, from the bill view — printed (the hub's ack time),
 * failed ("Not printed · <printer>", 03c's one not-printed rule), queued / printing; null with no check bill job.
 */
export function checkPrintState(b: Pick<DeskBill, 'check_printed_at' | 'prints' | 'check_old'>): { state: 'printed' | 'old'; at: number } | { state: 'failed' | 'printing'; printer: string | null } | null {
  const last = b.prints.find((x) => x.doc_kind === 'check' && x.state !== 'cancelled');
  if (last === undefined) return null;
  if (last.state === 'printed') return b.check_printed_at === null ? null : { state: b.check_old === true ? 'old' : 'printed', at: b.check_printed_at };
  if (last.state === 'failed') return { state: 'failed', printer: last.printer_name };
  return { state: 'printing', printer: last.printer_name };
}
