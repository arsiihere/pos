import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { shortDate } from '../../i18n/token-label';
import { Ico } from '../alerts/ui';
import { countUnit, po } from '../purchase/words';
import { BadDialog } from './BadGoods';
import { billView, boxesOf, rupees, type BillState } from './bill';
import type { Line, MoveForm, ReceiveForm } from './draft';
import { CHUNK, EMPTY_LINE, type FormItem } from './forms';
import { Field, ItemPicker, Moneyed, Priced, ReasonChips } from './parts';
import { isolated, lastPrice, unitLabel } from './qty';

// 08 v1.4.4 §8.3 S1a-4, S1a-5 and v1.4.8 §8.7 E5-13, E5-14: the boxes of the Inventory forms, to the approved pictures
// docs/design/08e/ (phase 5: 21 – 27). Moved here from InventoryScreen.tsx: Deliveries has them too.

/** E5-13: a money box: typed, worked out from the other one, or grey (last time's, dashed) */
function MoneyBox({ name, label, value, grey, bad, onChange }: { name: string; label: string; value: string; grey: string; bad: boolean; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <input className={`inp${value === '' && grey !== '' ? ' is-grey' : ''}`} name={name} aria-invalid={bad || undefined} inputMode="decimal" autoComplete="off" placeholder={grey} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/** the words above the two boxes; one item's amount is the bill (E5-14) */
const rateLabel = (unit: string | null, inWords = unitLabel) => (unit === null ? t('inventory.f.rate') : fill(t('inventory.f.rate_per'), { unit: inWords(unit) }));

/** ⚠️ 15 v0.3 O-19: the two money boxes of a row, on the bill of an order's goods too (`inWords`: that page's units, picture 64) */
export function LineMoney({ i, line, item, alone, bad, inWords, onChange }: { inWords?: (unit: string) => string; i: number; line: Line; item: FormItem; alone: boolean; bad: string | null; onChange: (l: Line) => void }) {
  const money = boxesOf(line, item);
  return (
    <>
      <MoneyBox name={`rate.${i}`} label={rateLabel(line.unit, inWords)} value={money.rate} grey={money.greyRate} bad={bad === `rate.${i}`} onChange={(rate) => onChange({ ...line, rate, price: '' })} />
      <MoneyBox name={`price.${i}`} label={t(alone ? 'inventory.f.amount_bill' : 'inventory.f.amount')} value={money.price} grey={money.greyPrice} bad={bad === `price.${i}`} onChange={(price) => onChange({ ...line, price, rate: '' })} />
    </>
  );
}
export function Pieces({ i, line, bad, onChange }: { i: number; line: Line; bad: string | null; onChange: (l: Line) => void }) {
  return (
    <Field label={t('inventory.f.pieces')} className="inv-rr__pcs">
      <input className="inp" name={`pieces.${i}`} aria-invalid={bad === `pieces.${i}` || undefined} inputMode="numeric" autoComplete="off" value={line.pieces} onChange={(e) => onChange({ ...line, pieces: e.target.value })} />
    </Field>
  );
}

interface RowProps {
  i: number;
  line: Line;
  bad: string | null;
  items: readonly FormItem[];
  /** Receive: pieces, a rate and an amount */
  goods?: { alone: boolean } | undefined;
  /** ⚠️ 15 v0.3 O-18: goods whose money stands on the bill: pieces, no amounts */
  weights?: boolean;
  /** E5-17: the item and its quantity are only shown */
  fixed?: boolean;
  onChange: (l: Line) => void;
  defaultUnit: (id: string) => string;
  onRemove?: (() => void) | undefined;
}

/** One item of a form: the search, or the picked item with its boxes, S1a-4 / S1a-5. */
function LineRow({ i, line, bad, items, goods, weights = false, fixed = false, onChange, defaultUnit, onRemove }: RowProps) {
  const item = items.find((x) => x.stock_item_id === line.stock_item_id);
  const qty = useRef<HTMLInputElement>(null);
  const justPicked = useRef(false);
  const [badOpen, setBadOpen] = useState(false);
  useEffect(() => {
    if (item === undefined || !justPicked.current) return;
    justPicked.current = false;
    qty.current?.focus();
  }, [item]);
  return (
    <div className={`inv-rr${goods !== undefined ? ' has-price' : ''}${item === undefined ? ' is-new' : ''}${fixed ? ' is-fixed' : ''}`} data-line={i}>
      {fixed && item !== undefined ? (
        <b className="inv-rr__n" dir="auto">
          {item.name}
        </b>
      ) : (
        <ItemPicker
          i={i}
          items={items}
          value={line.stock_item_id}
          search={line.search ?? ''}
          bad={bad === `search.${i}`}
          onSearch={(search) => onChange({ ...line, search })}
          onPick={(id) => {
            justPicked.current = id !== '';
            onChange({ ...line, stock_item_id: id, unit: id === '' ? '' : defaultUnit(id), search: '' });
          }}
        />
      )}
      {item !== undefined && (
        <>
          <Field label={t('inventory.f.qty')}>
            {fixed ? <b className="inv-rr__f">{line.qty}</b> : <input ref={qty} className="inp" name={`qty.${i}`} aria-invalid={bad === `qty.${i}` || undefined} inputMode="decimal" autoComplete="off" value={line.qty} onChange={(e) => onChange({ ...line, qty: e.target.value })} />}
          </Field>
          <Field label={t('inventory.f.unit')}>
            {fixed ? (
              <b className="inv-rr__f">{unitLabel(line.unit)}</b>
            ) : (
              <select className="inp" name={`unit.${i}`} value={line.unit} onChange={(e) => onChange({ ...line, unit: e.target.value })}>
                {item.units.map((u) => (
                  <option key={u.unit_name} value={u.unit_name}>
                    {(weights ? countUnit : unitLabel)(u.unit_name)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {goods !== undefined && <LineMoney i={i} line={line} item={item} alone={goods.alone} bad={bad} onChange={onChange} />}
          {(goods !== undefined || weights) && !fixed && item.track_piece_count && <Pieces i={i} line={line} bad={bad} onChange={onChange} />}
          {/* ⚠️ 15 v0.3 O-29: a correction keeps what was sent back; its quantity box holds what came, the bad with it */}
          {line.bad !== undefined && (
            <div className="inv-rr__bad kh" data-bad-line="">
              <span className="kh-wrn">{po(line.bad.charged ? 'bad.charged' : 'bad.line', { qty: `${line.bad.qty} ${unitLabel(line.unit)}` })}</span>
              {!fixed && (
                <button type="button" className="btn" data-bad="" onClick={() => setBadOpen(true)}>
                  {po('change')}
                </button>
              )}
              {badOpen && <BadDialog line={line} item={item} onClose={() => setBadOpen(false)} onDone={(l) => (setBadOpen(false), onChange(l))} />}
            </div>
          )}
          {goods !== undefined && item.last_delivery !== null && (
            <p className="inv-rr__last">
              <Priced text={fill(t('inventory.f.last_delivery'), { date: shortDate(item.last_delivery.business_date) })} price={lastPrice(item.last_delivery.display_per)} />
            </p>
          )}
        </>
      )}
      {onRemove !== undefined && (
        <button type="button" className="inv-rr__x" aria-label={`${t('inventory.f.remove_line')}${item === undefined ? '' : `: ${item.name}`}`} onClick={onRemove}>
          <Ico name="x" />
        </button>
      )}
    </div>
  );
}

/** the rows of a form with many items; the search row stays last: picking an item there opens the next one, up to 20 (§3.3) */
export function Lines({ lines, items, goods, weights = false, hide = () => false, fixed = false, bad, defaultUnit, onLines }: { lines: readonly Line[]; items: readonly FormItem[]; goods: boolean; weights?: boolean; /** rows that stand elsewhere */ hide?: (l: Line, i: number) => boolean; fixed?: boolean; bad: string | null; defaultUnit: (id: string) => string; onLines: (l: Line[]) => void }) {
  const picked = lines.filter((l) => l.stock_item_id !== '');
  const units = new Set(picked.map((l) => l.unit));
  const alone = picked.length < 2;
  const setLine = (i: number, l: Line) => {
    const next = lines.map((x, j) => (j === i ? l : x));
    onLines(!fixed && next[next.length - 1]!.stock_item_id !== '' && next.length < CHUNK ? [...next, EMPTY_LINE] : next);
  };
  return (
    <>
      <div className="inv-rl">
        {!lines.every(hide) && <div className={`inv-rh${goods ? ' has-price' : ''}`} aria-hidden="true">
          <span>{t('inventory.f.item')}</span>
          <span>{t('inventory.f.qty')}</span>
          <span>{t('inventory.f.unit')}</span>
          {goods && <span>{rateLabel(units.size === 1 ? [...units][0]! : null)}</span>}
          {goods && <span>{t(alone ? 'inventory.f.amount_bill' : 'inventory.f.amount')}</span>}
        </div>}
        {lines.map((l, i) => {
          if (hide(l, i)) return null;
          // S1a-5: an item on another line of this form is not listed (the hub refuses a repeated item)
          const taken = new Set(lines.filter((_, j) => j !== i).map((x) => x.stock_item_id));
          return (
            <LineRow
              key={i}
              i={i}
              line={l}
              bad={bad}
              items={items.filter((x) => !taken.has(x.stock_item_id))}
              goods={goods ? { alone } : undefined}
              weights={weights}
              fixed={fixed}
              defaultUnit={defaultUnit}
              onChange={(x) => setLine(i, x)}
              onRemove={
                fixed || (i === lines.length - 1 && l.stock_item_id === '')
                  ? undefined
                  : () => {
                      const rest = lines.filter((_, j) => j !== i);
                      onLines(rest.length === 0 || rest[rest.length - 1]!.stock_item_id !== '' ? [...rest, EMPTY_LINE] : rest);
                    }
              }
            />
          );
        })}
      </div>
      {!fixed && lines.length >= CHUNK && lines[CHUNK - 1]!.stock_item_id !== '' && <p className="inv-hint inv__max">{t('inventory.f.max_lines')}</p>}
    </>
  );
}

/** E5-14: the bill total, from two items on */
export function BillTotal({ goods, items, bad, onChange }: { goods: ReceiveForm; items: readonly FormItem[]; bad: string | null; onChange: (f: ReceiveForm) => void }) {
  const bill = billView(goods, items);
  // QA P5-04: a total that was there keeps its box while another one is typed
  const hadTotal = useRef(false);
  if ((goods.total ?? '') !== '') hadTotal.current = true;
  if (!bill.ask && !hadTotal.current) return null;
  return (
      <div className="inv-bill">
        {bill.together > 0n && (
          <p className="inv-bill__sum">
            <span>{t('inventory.bill.together')}</span> <bdi>Rs {rupees(bill.together)}</bdi>
          </p>
        )}
        <label className="inv-bill__total">
          <span>{t('inventory.bill.total')}</span>
          <input className="inp" name="total" aria-invalid={bad === 'total' || undefined} inputMode="decimal" autoComplete="off" placeholder="Rs" value={goods.total ?? ''} onChange={(e) => onChange({ ...goods, total: e.target.value })} />
        </label>
      </div>
  );
}

/** E5-13, E5-14: a delivery: its supplier (⚠️ 14 v0.3 P-19: `head`, `settle`: ./SupplierFields.tsx), items with a rate or an amount, the bill total from two items on */
export function GoodsFields({ goods, items, bad, head = null, settle = null, fixed = false, defaultUnit = () => '', onChange }: { goods: ReceiveForm; items: readonly FormItem[]; bad: string | null; head?: ReactNode; settle?: ReactNode; fixed?: boolean; defaultUnit?: (id: string) => string; onChange: (f: ReceiveForm) => void }) {
  return (
    <>
      {head}
      <Lines lines={goods.lines} items={items} goods fixed={fixed} bad={bad} defaultUnit={defaultUnit} onLines={(lines) => onChange({ ...goods, lines })} />
      <BillTotal goods={goods} items={items} bad={bad} onChange={onChange} />
      {settle}
    </>
  );
}

/** E5-14: the seller left something, or wrote a little more */
const roundText = (diff: bigint): string => fill(t(diff < 0n ? 'inventory.bill.round' : 'inventory.bill.round_up'), { money: rs(diff) });
const rs = (minor: bigint): string => `Rs ${rupees(minor < 0n ? -minor : minor)}`;

function Tint({ tone, state, title, sub, children }: { tone: 'ok' | 'warn'; state: BillState['k']; title: string; sub?: string | undefined; children?: ReactNode }) {
  return (
    <div className={`inv-tint is-${tone}`} role="status" data-bill={state}>
      <span>
        <b>
          {tone === 'ok' && '✓ '}
          <Moneyed text={title} />
        </b>
        {sub !== undefined && (
          <small>
            <Moneyed text={sub} />
          </small>
        )}
      </span>
      {children}
    </div>
  );
}

/** E5-14: the one line above Save */
export function BillLine({ goods, items, busy, onChange }: { goods: ReceiveForm; items: readonly FormItem[]; busy: boolean; onChange: (f: ReceiveForm) => void }) {
  const { state: s, greyOf } = billView(goods, items);
  const hint = (text: string) => (
    <p className="inv-hint inv-bill__hint" role="status" data-bill={s.k}>
      <Moneyed text={text} />
    </p>
  );
  if (s.k === 'idle') return null;
  if (s.k === 'one_grey') return hint(t(greyOf === 'order' ? 'inventory.bill.one_grey_order' : 'inventory.bill.one_grey'));
  if (s.k === 'sum') return hint([s.sum > 0n ? fill(t('inventory.bill.typed_sum'), { money: rs(s.sum) }) : '', s.grey ? t('inventory.bill.grey_off') : ''].filter((x) => x !== '').join(' '));
  if (s.k === 'no_rate') return <Tint tone="warn" state={s.k} title={fill(t(s.sum === 0n ? 'inventory.bill.no_rate_any' : 'inventory.bill.no_rate'), { names: s.names.map(isolated).join(', '), sum: rs(s.sum), total: rs(s.total) })} />;
  if (s.k === 'match')
    return (
      <Tint tone="ok" state={s.k} title={t('inventory.bill.match')} sub={s.rounded === null ? t('inventory.bill.match_sub') : roundText(s.rounded)}>
        {s.rounded !== null && (
          <button type="button" className="inv-sbtn" disabled={busy} onClick={() => onChange({ ...goods, rounded: undefined })}>
            {t('inventory.bill.unround')}
          </button>
        )}
      </Tint>
    );
  return (
    <Tint tone="warn" state={s.k} title={fill(t(s.diff > 0n ? 'inventory.bill.more' : 'inventory.bill.less'), { money: rs(s.diff) })} sub={s.grey ? t(greyOf === 'last' ? 'inventory.bill.grey_sub' : `inventory.bill.grey_sub_${greyOf}`) : undefined}>
      {s.canRound && (
        <button type="button" className="inv-sbtn" disabled={busy} onClick={() => onChange({ ...goods, rounded: String(s.diff) })}>
          <Moneyed text={roundText(s.diff)} />
        </button>
      )}
    </Tint>
  );
}

/** Transfer in, Waste, Receive */
export function MoveFields({ head, settle, form, bad, raw, cooked, notPacket, onChange, defaultUnit }: { head?: ReactNode; settle?: ReactNode; form: MoveForm; /** the box to mark (S1a-8) */ bad: string | null; raw: readonly FormItem[]; cooked: readonly FormItem[]; notPacket: ReadonlySet<string>; onChange: (f: MoveForm) => void; defaultUnit: (id: string) => string }) {
  if (form.kind === 'receive') return <GoodsFields goods={form} items={raw} bad={bad} head={head} settle={settle} defaultUnit={defaultUnit} onChange={onChange} />;
  if (form.kind === 'waste') {
    return (
      <>
        <div className="seg seg--fill inv-seg" role="group" aria-label={t('inventory.f.stage')}>
          {(['raw', 'cooked'] as const).map((stage) => (
            <button key={stage} type="button" aria-pressed={form.stage === stage} onClick={() => form.stage !== stage && onChange({ ...form, stage, line: EMPTY_LINE, reason: stage === 'cooked' && form.reason === 'sent_back' ? null : form.reason })}>
              {t(`inventory.stage.${stage}`)}
            </button>
          ))}
        </div>
        <LineRow i={0} line={form.line} bad={bad} items={form.stage === 'cooked' ? cooked : raw} defaultUnit={defaultUnit} onChange={(line) => onChange({ ...form, line })} />
        <ReasonChips raw={form.stage === 'raw'} value={form.reason} bad={bad === 'reason'} onPick={(reason) => onChange({ ...form, reason })} />
        <Field label={t('inventory.f.note')}>
          <input className="inp" name="note" aria-invalid={bad === 'note' || undefined} maxLength={200} value={form.note} onChange={(e) => onChange({ ...form, note: e.target.value })} />
        </Field>
      </>
    );
  }
  return (
    <>
      <Field label={t('inventory.f.from')} className="inv-sup">
        <input className="inp" name="from" maxLength={40} value={form.from} onChange={(e) => onChange({ ...form, from: e.target.value })} />
      </Field>
      <Lines lines={form.lines} items={raw.filter((a) => !notPacket.has(a.stock_item_id))} goods={false} bad={bad} defaultUnit={defaultUnit} onLines={(lines) => onChange({ ...form, lines })} />
    </>
  );
}

/** "+ Add item": to the search row at the end */
export function AddItem({ busy }: { busy: boolean }) {
  return (
    <button
      type="button"
      className="btn inv-ft__add"
      disabled={busy}
      onClick={(e) => {
        const search = [...e.currentTarget.closest('.inv-form')!.querySelectorAll<HTMLInputElement>('[name^="search."]')].pop();
        search?.scrollIntoView?.({ block: 'center' });
        search?.focus();
      }}
    >
      + {t('inventory.f.add_line')}
    </button>
  );
}
