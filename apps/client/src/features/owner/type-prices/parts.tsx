import type { PricedOrderType, TypePricesData } from '@pos/events';
import { useState } from 'react';
import { Dialog } from '../../../components/Dialog';
import { Icon } from '../../../components/Icon';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { formatRupees, parseRupees, shownRupees } from '../money';
import { cellOf, farOff, fixedKey, nameOf, nothingToRaise, percentText, pricerOf, TYPES, type Change, type Draft, type Row } from './prices';

// 20 §5: the smaller parts of the page (pictures 02, 03).

export const typeName = (type: PricedOrderType): string => t(`tp.type.${type}`);

export function Money({ minor, bare = false }: { minor: number; bare?: boolean }) {
  return <span dir="ltr">{`${bare ? '' : 'Rs '}${shownRupees(minor)}`}</span>;
}

/** P-19: "62 % less than the menu price" */
export const farText = (far: number): string => fill(t(far < 0 ? 'tp.less' : 'tp.more'), { n: String(Math.abs(far)) });

/** "Delivery 8 · Parking 9": the types that have any */
export const perType = (count: (type: PricedOrderType) => number): string =>
  TYPES.flatMap((type) => {
    const n = count(type);
    return n === 0 ? [] : [`${typeName(type)} ${n}`];
  }).join(' · ');

const MAX_MINOR = 1_000_000_000;

/** Picture 02: one price: by the percentage, or the owner's own (P-4). `onUse(null)` = by the percentage again. */
export function OnePrice({ row, type, data, draft, onUse, onClose }: { row: Row; type: PricedOrderType; data: TypePricesData; draft: Draft; onUse: (price: number | null) => void; onClose: () => void }) {
  const key = fixedKey(type, row.thing.kind, row.thing.ref_id);
  const own = draft.fixed[key];
  const { [key]: _own, ...others } = draft.fixed;
  void _own;
  const byPercent = cellOf(pricerOf(data, { ...draft, fixed: others }), type, row);
  const [fixed, setFixed] = useState(own !== undefined);
  const [text, setText] = useState(own === undefined ? '' : formatRupees(own));
  const typed = parseRupees(text);
  const price = typed.ok && typed.value <= MAX_MINOR ? typed.value : null;
  const now = fixed ? price : byPercent.price_minor;
  const far = now === null ? null : farOff(row.thing.menu_minor, now);
  const how = byPercent.by === 'fixed' || byPercent.by === 'menu' ? t('tp.menu_price') : percentText(byPercent.percent_bp);
  return (
    <Dialog
      x
      title={`${nameOf(row.thing)} · ${typeName(type)}`}
      onClose={onClose}
      footer={
        <button type="button" className="pos-btn pos-btn--primary pos-btn--lg pos-btn--block" disabled={fixed && price === null} onClick={() => onUse(fixed ? price : null)}>
          {t('tp.use')}
        </button>
      }
    >
      <p className="pos-note">
        {t('tp.menu_price')} <Money minor={row.thing.menu_minor} />
      </p>
      <div role="radiogroup" aria-label={typeName(type)} className="tp-ways">
        <label className={`tp-way${fixed ? '' : ' is-on'}`}>
          <input type="radio" name="way" checked={!fixed} onChange={() => setFixed(false)} />
          <span className="tp-way__t">
            <b>{t(own === undefined ? 'tp.by_percent' : 'tp.by_percent_again')}</b>
            <small>
              {row.follows === null ? null : <>{fill(t('tp.follows'), { item: nameOf(row.follows) })} · </>}
              <span dir="ltr">{how}</span>
            </small>
          </span>
          <b>
            <Money minor={byPercent.price_minor} />
          </b>
        </label>
        <div className={`tp-way tp-way--fixed${fixed ? ' is-on' : ''}`}>
          <label className="tp-way__pick">
            <input type="radio" name="way" checked={fixed} onChange={() => setFixed(true)} />
            <b>{t('tp.fixed')}</b>
          </label>
          <label className="pos-input-affix" dir="ltr">
            <span>Rs</span>
            <input
              className="pos-input"
              name="fixed_price"
              inputMode="decimal"
              autoComplete="off"
              maxLength={14}
              aria-label={t('tp.fixed')}
              value={text}
              onFocus={() => setFixed(true)}
              onChange={(e) => (setFixed(true), setText(e.target.value))}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || price === null) return;
                e.preventDefault();
                onUse(price);
              }}
            />
          </label>
          {fixed && text.trim() !== '' && price === null && <span className="tp-error" role="alert">{t('tp.bad_price')}</span>}
          {fixed && price !== null && <small>{fill(t('tp.stays'), { p: `Rs ${shownRupees(price)}` })}</small>}
        </div>
      </div>
      {far !== null && <p className="tp-warn" role="status">{farText(far)}</p>}
      {!fixed && nothingToRaise(row, byPercent) && <p className="tp-warn" role="status">{t('tp.menu_zero')}</p>}
    </Dialog>
  );
}

const FIRST = 4;

/** Picture 03: how many per type, the biggest changes, the rest on a tap. `both` = theirs and yours (someone saved first). */
export function Changes({ changes, both = false }: { changes: readonly Change[]; both?: boolean }) {
  const [all, setAll] = useState(false);
  if (changes.length === 0) return null;
  const rows = all ? changes : changes.slice(0, FIRST);
  return (
    <>
      <p className="pos-note">{perType((type) => changes.filter((c) => c.type === type).length)}</p>
      <ul className="tp-changes">
        {rows.map((c) => {
          const far = farOff(c.menu_minor, c.now_minor);
          return (
            <li key={c.key} data-change={c.key}>
              <span>
                <b><bdi>{c.name}</bdi></b>
                <small>
                  {typeName(c.type)}
                  {c.by === 'category' && <> · <span dir="ltr">{percentText(c.percent_bp)}</span></>}
                  {c.by === 'fixed' && ` · ${t('tp.fixed_short')}`}
                </small>
                {far !== null && <small className="tp-warn">{farText(far)}</small>}
              </span>
              <span className="tp-changes__p">
                <span>{both && <small>{t('tp.theirs')} </small>}<Money minor={c.was_minor} /></span>
                <Icon name="forward" flip />
                <b>{both && <small>{t('tp.yours')} </small>}<Money minor={c.now_minor} /></b>
              </span>
            </li>
          );
        })}
        {changes.length > rows.length && (
          <li>
            <button type="button" className="pos-btn pos-btn--quiet" onClick={() => setAll(true)}>
              {fill(t('tp.n_more'), { n: String(changes.length - rows.length) })}
            </button>
          </li>
        )}
      </ul>
    </>
  );
}
