import type { BoughtFromWire, BoughtItemWire } from '@pos/events';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { amount, count, counted, Rated, rateRs, type Unit } from '../stock-money/texts';
import { iso } from './prices';

// 15 v0.4 O-39 to O-43, S-13 (pictures 72, 73): what each supplier's goods really cost, the last section of "Delivery
// prices". One item is open, the one with the most money first. Who brought most stands first: the order points at
// nobody, and nothing here says who is better (O-41).
export function Bought({ items }: { items: BoughtItemWire[] | null }) {
  const [open, setOpen] = useState<string | null>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const title = <h2>{t('bs.title')}</h2>;
  if (items === null || items.length === 0) {
    return (
      <section className="bs" data-part="buying">
        <div className="pos-card bs-card">
          {title}
          <p>{t(items === null ? 'bs.not_sent' : 'bs.nothing')}</p>
        </div>
      </section>
    );
  }
  const shown = items.find((i) => i.stock_item_id === open) ?? items[0]!;
  const rest = items.filter((i) => i !== shown);
  const look = (id: string) => {
    flushSync(() => setOpen(id));
    head.current?.focus(); // on a phone it opens above the list
  };
  return (
    <section className="bs" data-part="buying">
      <div className="pos-card bs-card">
        {title}
        <p className="dp-sub">{t('bs.help')}</p>
        <h3 ref={head} tabIndex={-1}>
          {fill(t('bs.item'), { name: iso(shown.name), n: count(shown.suppliers.length) })}
        </h3>
        {shown.suppliers.map((s) => (
          <Supplier key={s.supplier_id} s={s} unit={shown.stock_unit} />
        ))}
        {shown.no_supplier > 0 && <p className="dp-sub">{counted(shown.no_supplier, 'bs.no_supplier', 'bs.no_supplier_one')}</p>}
      </div>
      <div className="pos-card bs-card">
        {rest.length > 0 && (
          <ul className="bs-items">
            {rest.map((i) => (
              <li key={i.stock_item_id} data-bought={i.stock_item_id}>
                <div>
                  <strong>
                    <bdi>{i.name}</bdi>
                  </strong>
                  <span className="dp-sub">{fill(t('bs.suppliers'), { n: count(i.suppliers.length) })}</span>
                </div>
                <button type="button" className="pos-btn" aria-label={fill(t('bs.look'), { name: iso(i.name) })} onClick={() => look(i.stock_item_id)}>
                  {t('dp.look')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="dp-sub">{t('bs.foot')}</p>
      </div>
    </section>
  );
}

function Supplier({ s, unit }: { s: BoughtFromWire; unit: Unit }) {
  const priced = s.deliveries > 0;
  return (
    <article className="bs-from" data-from={s.supplier_id}>
      <div className="bs-from__t">
        <div>
          <h4>{s.name === null ? t('dp.no_supplier') : <bdi>{s.name}</bdi>}</h4>
          {priced && <span className="dp-sub">{counted(s.deliveries, 'bs.deliveries', 'bs.deliveries_one')}</span>}
        </div>
        <div className="bs-real">
          <span className="dp-sub">{t(s.real_rate_minor === null ? 'po.item.no_rate' : 'bs.real')}</span>
          {s.real_rate_minor !== null && <b>{rateRs(s.real_rate_minor)}</b>}
        </div>
      </div>
      {priced && (
        <dl>
          <dt>{t('bs.came')}</dt>
          <dd>{amount(s.came_qty, unit)}</dd>
          {s.rate_minor !== null && (
            <>
              <dt>{t('bs.rate')}</dt>
              <dd>{rateRs(s.rate_minor)}</dd>
            </>
          )}
          <dt>{t('bs.bad')}</dt>
          <dd>{s.bad_charged_qty === 0 ? '0' : amount(s.bad_charged_qty, unit)}</dd>
        </dl>
      )}
      {s.last !== null && s.last.rate_minor !== null && (
        <p className="dp-sub">
          <Rated text="bs.last" rate={s.last.rate_minor} unit={unit} date={s.last.business_date} />
        </p>
      )}
      {s.unpriced > 0 && <p className="dp-sub">{counted(s.unpriced, 'bs.unpriced', 'bs.unpriced_one')}</p>}
      {s.bad_not_charged_qty > 0 && <p className="dp-sub">{fill(t('bs.not_paid'), { qty: amount(s.bad_not_charged_qty, unit) })}</p>}
      {s.orders > 0 && <p className="dp-sub">{fill(t(s.short + s.late === 0 ? 'bs.all_good' : 'bs.orders'), { n: count(s.orders), s: count(s.short), l: count(s.late) })}</p>}
      {s.no_answer > 0 && <p className="dp-sub">{counted(s.no_answer, 'bs.no_answer', 'bs.no_answer_one')}</p>}
      {s.orders === 0 && s.no_answer === 0 && <p className="dp-sub">{t('bs.no_order')}</p>}
    </article>
  );
}
