import type { DeliveryPricesData, DeliveryPriceWire } from '@pos/events';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CloudAdmin } from '../../../api/cloud-admin';
import { Banner } from '../../../components/Banner';
import { BusyButton } from '../../../components/BusyButton';
import { Skeleton } from '../../../components/Skeleton';
import { language, t, type MessageKey } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { useBranchName } from '../branch';
import { useCloudDown } from '../cloud';
import { errorText } from '../form';
import { Page } from '../Shell';
import { amountText, asOfText, changes, dateText, iso, lineRate, ownRates, percentText, perText, questions, rupees, supplierText, untilText, updatePrice } from './prices';
import { Bought } from './Bought';
import { Figures } from './Figures';
import { UpdatePrice } from './UpdatePrice';

// 08 v1.4.9 §8.8 (E6-15 – E6-18; pictures 30 – 32): #/delivery-prices, one branch at a time. First what differs from the
// price the owner set, with "Update" and "Keep my price"; then what got dearer or cheaper. Nothing here changes a price
// without a tap, and without the right to set prices there are no buttons.
export function DeliveryPrices({ api, branchId, branchIds, onBranch }: { api: CloudAdmin; branchId: string; branchIds: readonly string[]; onBranch: (branchId: string) => void }) {
  const [data, setData] = useState<DeliveryPricesData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [unsure, setUnsure] = useState<string | null>(null); // QA P6-06: closed without an answer
  const [updating, setUpdating] = useState<string | null>(null);
  const [keeping, setKeeping] = useState<string | null>(null);
  const branchName = useBranchName();
  const down = useCloudDown(api);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    const result = await api.getDeliveryPrices(branchId);
    if (mine !== latest.current) return;
    if (result.ok) {
      setData(result.data);
      setError(null);
    } else setError(errorText(result.error));
  }, [api, branchId]);
  useEffect(() => {
    void load();
  }, [load]);

  async function keep(item: DeliveryPriceWire) {
    setKeeping(item.stock_item_id);
    setSaved(null);
    setUnsure(null);
    const result = await api.keepDeliveryPrice({
      branch_id: branchId,
      stock_item_id: item.stock_item_id,
      receipt_event_id: item.newest.receipt_event_id,
      line_no: item.newest.line_no,
      amount_minor: item.newest.amount_minor,
      price_id: item.set_price?.price_id ?? null,
    });
    if (result.ok) await load();
    else setError(errorText(result.error));
    setKeeping(null);
  }

  const asks = data === null ? [] : questions(data.items);
  const moved = data === null ? [] : changes(data.items);
  const target = data?.items.find((i) => i.stock_item_id === updating) ?? null;
  const price = target === null ? null : updatePrice(target);
  return (
    <Page api={api} title={t('dp.title')}>
      {(saved !== null || unsure !== null || error !== null) && (
        <div className="dp-said">
          {saved !== null && <Banner tone="ok" text={saved} />}
          {unsure !== null && <Banner tone="warn" text={unsure} />}
          {error !== null && <Banner tone="danger" text={error} />}
        </div>
      )}
      <div className="dp">
        <div className="dp-top">
          {branchIds.length > 1 && (
            <label className="pos-field">
              <span className="pos-field__label">{t('owner.branch')}</span>
              <select className="pos-select" name="branch" value={branchId} onChange={(e) => onBranch(e.target.value)}>
                {branchIds.map((id) => (
                  <option key={id} value={id}>
                    {branchName(id)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {data !== null && data.as_of !== null && (
            <p className="dp-sub" data-as-of>
              <Figures text={fill(t('dp.as_of'), { t: asOfText(data.as_of) })} />
              {data.earlier_hub && ` · ${t('owner_view.earlier_hub')}`}
              {data.unpriced_receipts > 0 && (
                <>
                  <br />
                  {data.unpriced_receipts === 1 ? t('dp.unpriced_one') : fill(t('dp.unpriced'), { n: String(data.unpriced_receipts) })}
                </>
              )}
            </p>
          )}
        </div>
        {data === null ? (
          error === null && <Skeleton lines={6} />
        ) : data.as_of === null || data.items.length === 0 ? (
          <p className="pos-note" data-state="none">
            {t('dp.none')}
          </p>
        ) : (
          <>
            <section data-part="questions">
              <h2>
                {t('dp.differs')} {asks.length > 0 && <span className="pos-chip pos-chip--warn num">{asks.length}</span>}
              </h2>
              {asks.length > 0 ? (
                <div className="pos-cards">
                  {asks.map((i) => (
                    <Question key={i.stock_item_id} item={i} canAnswer={data.can_edit_tenant} disabled={down || keeping !== null} busy={keeping === i.stock_item_id} onUpdate={() => { setSaved(null); setUnsure(null); setUpdating(i.stock_item_id); }} onKeep={() => void keep(i)} />
                  ))}
                </div>
              ) : (
                <NothingToAsk data={data} />
              )}
            </section>
            <section data-part="changes">
              <h2>{t('dp.changes')}</h2>
              <p className="dp-sub">{t('dp.changes_help')}</p>
              {moved.length === 0 ? (
                <p className="pos-note">{t('dp.no_changes')}</p>
              ) : (
                <ul className="pos-card dp-list">
                  {moved.map((i) => (
                    <Change key={i.stock_item_id} item={i} />
                  ))}
                </ul>
              )}
            </section>
            {data.purchases !== null && <Purchases of={data.purchases} />}
          </>
        )}
        {/* ⚠️ 15 v0.4 O-43; a branch that sent nothing at all is said above */}
        {data !== null && (data.as_of !== null || data.buying !== null) && <Bought items={data.buying} />}
      </div>
      {data !== null && target !== null && price !== null && (
        <UpdatePrice
          key={target.stock_item_id}
          api={api}
          item={target}
          price={price}
          branchId={branchId}
          rates={ownRates(data, target.stock_item_id)}
          onClose={(changed, noAnswer) => {
            setUpdating(null);
            if (noAnswer) setUnsure(fill(t('dp.may_be_saved'), { name: iso(target.name) }));
            if (changed) void load();
          }}
          onSaved={(text) => {
            setUpdating(null);
            setSaved(text);
            void load();
          }}
        />
      )}
    </Page>
  );
}

/** ⚠️ 15 v0.3 O-37, picture 62: how many deliveries came without an order written before */
function Purchases({ of }: { of: NonNullable<DeliveryPricesData['purchases']> }) {
  const n = (key: MessageKey, one: MessageKey, v: number) => (v === 1 ? t(one) : fill(t(key), { n: String(v) }));
  return (
    <section className="pos-card dp-week" data-part="purchases">
      <h2>{n('dp.week', 'dp.week_one', of.received)}</h2>
      <p className="dp-week__n">
        <b>{n('dp.no_order', 'dp.no_order_one', of.without_order)}</b>
      </p>
      <p className="dp-sub">{t('dp.no_order_help')}</p>
      {of.unknown_days > 0 && <p className="dp-sub">{n('dp.unknown_days', 'dp.unknown_days_one', of.unknown_days)}</p>}
    </section>
  );
}

/** E6-16: why no question stands: they are off, or answered with "Keep my price", or every price matches. */
function NothingToAsk({ data }: { data: DeliveryPricesData }) {
  if (data.alert_bp === 0) {
    return (
      <p className="pos-note" data-state="off">
        {t('dp.off')} <a className="pos-link" href={`#/branches/${encodeURIComponent(data.branch_id)}/settings`}>{t('dp.off_open')}</a>
      </p>
    );
  }
  const kept = data.items.filter((i) => i.kept).length;
  return (
    <p className="pos-note" data-state={kept > 0 ? 'kept' : 'match'}>
      {kept === 0 ? t('dp.match') : kept === 1 ? t('dp.kept_one') : fill(t('dp.kept'), { n: String(kept) })}
    </p>
  );
}

function Question({ item, canAnswer, disabled, busy, onUpdate, onKeep }: { item: DeliveryPriceWire; canAnswer: boolean; disabled: boolean; busy: boolean; onUpdate: () => void; onKeep: () => void }) {
  const set = item.set_price;
  const more = (item.gap_bp ?? 0) > 0;
  return (
    <article className="pos-card dp-ask" data-ask={item.stock_item_id}>
      <div className="dp-ask__t">
        <h3>
          <bdi>{item.name}</bdi>
        </h3>
        {set === null ? (
          <span className="pos-chip pos-chip--warn">{t('dp.no_price')}</span>
        ) : (
          <span className={`pos-chip ${more ? 'pos-chip--danger' : 'pos-chip--ok'}`}>
            {more ? '▲' : '▼'} {item.gap_bp === null ? '' : fill(t(more ? 'dp.more' : 'dp.less'), { pct: percentText(item.gap_bp) })}
          </span>
        )}
      </div>
      <div className="dp-two">
        <div>
          <small>{t('dp.delivery')}</small>
          <b>{perText(lineRate(item.newest, item.stock_unit))}</b>
        </div>
        {set !== null && (
          <div>
            <small>{t('dp.your_price')}</small>
            <b>{perText(set.display_per)}</b>
          </div>
        )}
      </div>
      <p className="dp-sub">
        {supplierText(item.newest)} · <Figures text={dateText(item.newest.business_date)} />
        {set !== null && set.valid_until_at !== null && (
          <>
            <br />
            <Figures text={fill(t('dp.ends'), { until: untilText(set.valid_until_at) })} />
          </>
        )}
      </p>
      {canAnswer && (
        <div className="dp-btns">
          {updatePrice(item) === null ? (
            <a className="pos-btn" href={`#/stock-items/${encodeURIComponent(item.stock_item_id)}/inventory`}>
              {t('dp.set_on_page')}
            </a>
          ) : (
            <button type="button" className="pos-btn pos-btn--primary" data-update disabled={disabled} onClick={onUpdate}>
              {t(set === null ? 'dp.use' : 'dp.update')}
            </button>
          )}
          <BusyButton busy={busy} disabled={disabled} onClick={onKeep}>
            {t(set === null ? 'dp.not_now' : 'dp.keep')}
          </BusyButton>
        </div>
      )}
    </article>
  );
}

function Change({ item }: { item: DeliveryPriceWire }) {
  const before = item.before!;
  const [was, now] = [perText(lineRate(before, item.stock_unit)), perText(lineRate(item.newest, item.stock_unit))];
  const arrow = language() === 'ur' ? '←' : '→';
  const name = (
    <strong>
      <bdi>{item.name}</bdi>
    </strong>
  );
  if (!item.before_same_supplier || item.effect_minor === null) {
    return (
      <li className="dp-row" data-change={item.stock_item_id}>
        <div className="dp-row__n">
          {name}
          <span>{t('dp.other_supplier')}</span>
        </div>
        <div className="dp-row__o">
          <span><Figures plain unit="all" text={fill(t('dp.who_rate'), { who: supplierText(before), price: was, date: dateText(before.business_date) })} /></span>
          <span><Figures plain unit="all" text={fill(t('dp.who_rate'), { who: supplierText(item.newest), price: now, date: dateText(item.newest.business_date) })} /></span>
        </div>
      </li>
    );
  }
  const up = !item.effect_minor.startsWith('-');
  return (
    <li className="dp-row" data-change={item.stock_item_id}>
      <div className="dp-row__n">
        {name}
        <span>{supplierText(item.newest)}</span>
        <span className="dp-nw">
          {dateText(before.business_date)} {arrow} {dateText(item.newest.business_date)}
        </span>
      </div>
      <div className="dp-row__r">
        <b>
          <span className="dp-nw">{amountText(lineRate(before, item.stock_unit))}</span> {arrow} <span className="dp-nw">{now}</span>
        </b>
        <span className={up ? 'dp-up' : 'dp-down'}>
          {up ? '▲' : '▼'} {item.change_bp === null ? '' : `${percentText(item.change_bp)} `}
          {t(up ? 'dp.dearer' : 'dp.cheaper')}
        </span>
      </div>
      <div className="dp-row__e">{fill(t(up ? 'dp.effect_more' : 'dp.effect_less'), { amount: rupees(item.effect_minor.replace('-', '')) })}</div>
    </li>
  );
}

/** E6-19 (picture 33): the dashboard's one line; its own read, and no line when that fails or nothing is asked. */
export function DeliveryPricesLine({ api, branchId, onOpen }: { api: CloudAdmin; branchId: string; onOpen: () => void }) {
  const [seen, setSeen] = useState<{ count: number; canAnswer: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    setSeen(null);
    void api.getDeliveryPrices(branchId).then((result) => {
      if (live && result.ok && Array.isArray(result.data.items)) setSeen({ count: questions(result.data.items).length, canAnswer: result.data.can_edit_tenant });
    });
    return () => {
      live = false;
    };
  }, [api, branchId]);
  if (seen === null || seen.count === 0) return null;
  const one = seen.count === 1;
  const text = seen.canAnswer ? (one ? t('dp.line_ask_one') : t('dp.line_ask')) : one ? t('dp.line_differ_one') : t('dp.line_differ');
  return (
    <a className="ov-note ov-note--warn dp-link" href="#/delivery-prices" data-delivery-prices onClick={onOpen}>
      <b>{fill(text, { n: iso(String(seen.count)) })}</b>
      <span>
        {t('dp.look')} {language() === 'ur' ? '←' : '→'}
      </span>
    </a>
  );
}
