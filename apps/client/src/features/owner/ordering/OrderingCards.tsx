import { ORDERING_LEAD_DAYS_MAX, ORDERING_SUPPLIERS_MAX } from '@pos/events';
import { useState } from 'react';
import type { StockUnit } from '../../../api/cloud-admin';
import { Banner } from '../../../components/Banner';
import { Dialog } from '../../../components/Dialog';
import { Skeleton } from '../../../components/Skeleton';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { useBranchName } from '../branch';
import { iso } from '../delivery-prices/prices';
import { quantityAffix } from '../stock-items/stock';
import { BranchPick } from '../suppliers/parts';
import { addedSupplier, daysText, limitsText, moved, packText, qtyOf, rateText, type SupplierDraft } from './ordering';
import type { Ordering } from './useOrdering';

function Amount({ label, name, value, affix, error, disabled, focus = false, onChange }: { label: string; name: string; value: string; affix?: string; focus?: boolean; error: string | undefined; disabled: boolean; onChange: (v: string) => void }) {
  return (
    <label className={`pos-field${error !== undefined ? ' pos-field--error' : ''}`}>
      <span className="pos-field__label">{label}</span>
      <span className={affix === undefined ? undefined : 'pos-input-affix po-amount'}>
        <input className="pos-input pos-input--mono" name={name} inputMode="decimal" autoComplete="off" autoFocus={focus} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
        {affix !== undefined && <span>{affix}</span>}
      </span>
      {error !== undefined && <span className="pos-field__error">{error}</span>}
    </label>
  );
}

/** O-3: at least, at most and the addition for safety; under "How often is it counted?"; ⚠️ 15 v0.4 O-45 (picture 75): for
 *  how many days it is enough. `limit`: the field "Set a limit" opened the form at. */
export function LimitsPart({ ordering, unit, branchIds, disabled, limit }: { ordering: Ordering; unit: StockUnit; branchIds: readonly string[]; disabled: boolean; limit: 'days' | 'max' | null }) {
  const { entry, loadError, branchId, setBranchId, edit } = ordering;
  const say = entry === undefined ? null : limitsText(entry.draft, unit);
  return (
    <div className="po-part" data-part="limits">
      <BranchPick branchId={branchId} branchIds={branchIds} onBranch={setBranchId} />
      <h2>{t('po.item.limits')}</h2>
      {entry === undefined ? (
        loadError !== null ? <Banner tone="danger" text={loadError} /> : <Skeleton lines={3} />
      ) : (
        <>
          {entry.problem !== null && (
            <>
              <Banner tone="danger" text={entry.problem} />
              <button type="button" className="pos-btn" onClick={ordering.reload}>{t('po.item.reload')}</button>
            </>
          )}
          {entry.stored.unit_changed && <Banner tone="warn" text={t('po.item.unit_changed')} />}
          <div className="po-two">
            <Amount label={t('po.item.min')} name="min_qty" value={entry.draft.min} affix={quantityAffix(unit)} error={entry.errors.min} disabled={disabled} onChange={(min) => edit({ min })} />
            <Amount label={t('po.item.max')} name="max_qty" value={entry.draft.max} affix={quantityAffix(unit)} error={entry.errors.max} disabled={disabled} focus={limit === 'max'} onChange={(max) => edit({ max })} />
          </div>
          {(say !== null || entry.draft.keep.trim() === '') && <p className="po-note" data-limits-say="">{say ?? t('po.item.limits_none')}</p>}
          <Amount label={t('po.item.keep')} name="keep_days" value={entry.draft.keep} error={entry.errors.keep} disabled={disabled} focus={limit === 'days'} onChange={(keep) => edit({ keep })} />
          <p className="po-note" data-keep-help="">{t(entry.draft.max.trim() === '' ? 'po.item.keep_help' : 'po.item.keep_max')}</p>
          <Amount label={t('po.item.safety')} name="safety_bp" value={entry.draft.safety} affix="%" error={entry.errors.safety} disabled={disabled} onChange={(safety) => edit({ safety })} />
        </>
      )}
    </div>
  );
}

/** O-1: the branch's suppliers of the item, the first choice at the top */
export function SuppliersPart({ ordering, unit, branchIds, disabled }: { ordering: Ordering; unit: StockUnit; branchIds: readonly string[]; disabled: boolean }) {
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const branchName = useBranchName();
  const { entry, edit } = ordering;
  if (entry === undefined) return ordering.loadError === null ? <Skeleton lines={4} /> : null;
  const list = entry.draft.suppliers;
  const on = new Set(list.map((s) => s.supplier_id));
  // One removed here can be chosen again at once; one no longer used cannot (14 P-4).
  const others = [
    ...entry.stored.not_listed.map((s) => ({ one: addedSupplier(s), brought: s.brought })),
    ...entry.stored.suppliers.filter((s) => s.active).map((s) => ({ one: addedSupplier({ ...s, brought: false }), brought: s.last_rate !== null })),
  ].filter(({ one }) => !on.has(one.supplier_id));
  const full = list.length >= ORDERING_SUPPLIERS_MAX;
  const add = (s: SupplierDraft) => {
    edit({ suppliers: [...list, s] });
    setAdding(false);
  };
  const move = (i: number, by: 1 | -1) => edit({ suppliers: moved(list, i, by) });
  const chosen = list.find((s) => s.supplier_id === open);
  return (
    <div className="po-part" data-part="suppliers">
      {branchIds.length > 1 && <p className="po-note">{branchName(ordering.branchId)}</p>}
      {list.length > 0 && (
        <ol className="po-list">
          {list.map((s, i) => (
            <li key={s.supplier_id} className="po-row" data-supplier={s.supplier_id}>
              <span className="po-row__n">{i + 1}.</span>
              <button type="button" className="po-row__what" disabled={disabled} aria-label={fill(t('po.item.change_named'), { name: iso(s.name) })} onClick={() => setOpen(s.supplier_id)}>
                <strong><bdi>{s.name}</bdi></strong>
                {!s.active && <em>{t('po.item.not_used')}</em>}
                <small>{packText(s, unit)}</small>
                <small>{rateText(s.last_rate)}</small>
                {!disabled && <u>{t('po.item.change')}</u>}
              </button>
              {list.length > 1 && !disabled && (
                <span className="po-row__move">
                  {i > 0 && <button type="button" className="pos-btn" aria-label={fill(t('po.item.up'), { name: iso(s.name) })} onClick={() => move(i, -1)}>↑</button>}
                  {i < list.length - 1 && <button type="button" className="pos-btn" aria-label={fill(t('po.item.down'), { name: iso(s.name) })} onClick={() => move(i, 1)}>↓</button>}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {list.length === 0 && <p className="po-note">{t('po.item.none')}</p>}
      {!disabled && !full && others.filter((o) => o.brought).map(({ one: s }) => (
        <div key={s.supplier_id} className="po-brought" data-brought={s.supplier_id}>
          <p>
            {fill(t('po.item.brought'), { name: iso(s.name) })}
            <small>{rateText(s.last_rate)}</small>
          </p>
          <button type="button" className="pos-btn" aria-label={fill(t('po.item.add_named'), { name: iso(s.name) })} onClick={() => add(s)}>{t('po.item.add')}</button>
        </div>
      ))}
      {full ? <p className="po-note">{t('po.item.full')}</p> : !disabled && <button type="button" className="pos-btn po-add" onClick={() => setAdding(true)}>{t('po.item.add_supplier')}</button>}
      {adding && (
        <Dialog title={t('po.item.add_title')} onClose={() => setAdding(false)}>
          {others.length === 0 ? (
            <p>{t('po.item.no_others')}</p>
          ) : (
            <ul className="po-list">
              {others.map(({ one: s }) => (
                <li key={s.supplier_id}>
                  <button type="button" className="po-pick" data-pick={s.supplier_id} onClick={() => add(s)}>
                    <strong><bdi>{s.name}</bdi></strong>
                    <small>{rateText(s.last_rate)}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Dialog>
      )}
      {chosen !== undefined && (
        <SupplierSheet
          supplier={chosen}
          unit={unit}
          onClose={() => setOpen(null)}
          onDone={(next) => {
            edit({ suppliers: next === null ? list.filter((s) => s !== chosen) : list.map((s) => (s === chosen ? next : s)) });
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}

/** His pack and how long he takes, or off the list; kept in the page until its Save. */
function SupplierSheet({ supplier, unit, onClose, onDone }: { supplier: SupplierDraft; unit: StockUnit; onClose: () => void; onDone: (next: SupplierDraft | null) => void }) {
  const [pack, setPack] = useState(supplier.pack);
  const [days, setDays] = useState(supplier.days);
  const [error, setError] = useState<string | undefined>(undefined);
  const done = () => (Number.isNaN(qtyOf(pack, unit, 1)) ? setError(t('po.item.pack_wrong')) : onDone({ ...supplier, pack: pack.trim(), days }));
  return (
    <Dialog
      title={iso(supplier.name)}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="pos-btn" onClick={() => onDone(null)}>{t('po.item.remove')}</button>
          <button type="button" className="pos-btn pos-btn--primary" onClick={done}>{t('po.item.done')}</button>
        </>
      }
    >
      <div className="pos-stack">
        <Amount label={t('po.item.pack_label')} name="pack_qty" value={pack} affix={quantityAffix(unit)} error={error} disabled={false} onChange={(v) => { setPack(v); setError(undefined); }} />
        <p className="po-note">{t('po.item.pack_help')}</p>
        <label className="pos-field">
          <span className="pos-field__label">{t('po.item.days_label')}</span>
          <select className="pos-select" name="lead_days" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {Array.from({ length: ORDERING_LEAD_DAYS_MAX + 1 }, (_, n) => (
              <option key={n} value={n}>{daysText(n)}</option>
            ))}
          </select>
        </label>
      </div>
    </Dialog>
  );
}
