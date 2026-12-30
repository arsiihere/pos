import type { StockMoneyData, StockMoneyRow } from '@pos/events';
import { useState, type ReactNode } from 'react';
import type { CloudAdmin } from '../../../api/cloud-admin';
import { Banner } from '../../../components/Banner';
import { Skeleton } from '../../../components/Skeleton';
import { language, t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { clock, localDate } from '../../owner-view/format';
import { iso } from '../delivery-prices/prices';
import { Page } from '../Shell';
import { rs, whole } from '../stock-shortage/texts';
import { BranchPick } from '../suppliers/parts';
import { useMinuteRead } from '../useMinuteRead';
import { amount, count, counted, dayText, Rated } from './texts';

/** picture 74: as many without a limit are shown, the rest with one tap */
const NO_LIMIT_SHOWN = 2;

/** "4:00 PM", on another day "26 Dec, 4:00 PM"; the Urdu sentence says "بجے" in place of AM / PM (picture 74) */
function timeText(at: number, offset: number, inUrduSentence = false): string {
  const time = clock(at, offset);
  const date = localDate(at, offset);
  const words = inUrduSentence && language() === 'ur' ? time.replace(/ [AP]M$/, '') : time;
  return date === localDate(Date.now(), offset) ? whole(words) : `${dayText(date)}${t('kh.comma')}${whole(words)}`;
}

// 15 v0.4 O-45 to O-47, S-14 (pictures 74, 75): #/stock-money, one branch: what stands in stock above the owner's limits,
// what has no limit, and what is not known. Read only; the figures are the cloud's.
export function StockMoney({ api, branchId, branchIds, onBranch }: { api: CloudAdmin; branchId: string; branchIds: readonly string[]; onBranch: (branchId: string) => void }) {
  const { data, error } = useMinuteRead(() => api.getStockMoney(branchId), [api, branchId]);
  return (
    <Page api={api} title={t('sm.title')}>
      {error !== null && <Banner tone="danger" text={error} />}
      <div className="sm">
        <BranchPick branchId={branchId} branchIds={branchIds} onBranch={onBranch} />
        {data === null ? (
          error === null && <Skeleton lines={6} />
        ) : (
          <>
            {data.not_live_since !== null && (
              <Banner tone="warn" text={data.utc_offset_ms === null ? t('owner_view.not_live.short') : fill(t('owner_view.all.not_live_since'), { t: timeText(data.not_live_since, data.utc_offset_ms) })} />
            )}
            {data.at === null ? <p className="pos-note">{t('bs.not_sent')}</p> : <Figures data={data} at={data.at} />}
          </>
        )}
      </div>
    </Page>
  );
}

function Figures({ data, at }: { data: StockMoneyData; at: number }) {
  const [all, setAll] = useState(false);
  const [why, setWhy] = useState(false);
  const { above, no_limit, not_known, dishes_left_out } = data;
  const more = no_limit.length - NO_LIMIT_SHOWN;
  const asOf = data.utc_offset_ms !== null && <p className="sm-sub">{fill(t('sm.at'), { t: timeText(at, data.utc_offset_ms, true) })}</p>;
  return (
    <div className="sm-cols">
      <section className="pos-card sm-card" data-part="above">
        {above.length > 0 ? (
          <>
            <b className="sm-sum">{data.sum_minor === null ? '—' : rs(data.sum_minor)}</b>
            <p>{t('sm.sum')}</p>
            {data.sum_unpriced > 0 && <p className="sm-sub">{counted(data.sum_unpriced, 'sm.sum_unpriced', 'sm.sum_unpriced_one')}</p>}
            {data.sum_maybe_less_minor > 0 && <p className="sm-sub">{fill(t('sm.sum_maybe_less'), { amount: rs(data.sum_maybe_less_minor) })}</p>}
          </>
        ) : (
          data.limited > 0 && <p className="ss-box ss-box--ok sm-ok">✓ {counted(data.limited, 'sm.nothing', 'sm.nothing_one')}</p>
        )}
        {asOf}
        {above.length > 0 && (
          <ul className="sm-list">
            {above.map((r) => (
              <Row key={r.stock_item_id} r={r} minor={r.too_much_minor}>
                <p className="sm-strong">
                  {fill(t('sm.too_much'), { qty: amount(r.too_much, r.stock_unit) })} {limitText(r)}
                </p>
                <p className="sm-sub">{r.use === 'known' && r.days !== null ? `${daysText(r)}${language() === 'ur' ? '۔' : '.'} ${useText(r)}` : `${thereText(r)} ${useText(r)}`}</p>
                {r.more_used && <p className="sm-sub">{t('sm.more_used')}</p>}
                {r.rate !== null && (
                  <p className="sm-sub">
                    <Rated text="sm.rate" rate={r.rate.rate_minor} unit={r.stock_unit} date={r.rate.business_date} />
                  </p>
                )}
              </Row>
            ))}
          </ul>
        )}
      </section>
      <div className="sm-side">
        {no_limit.length > 0 && (
          <section className="pos-card sm-card" data-part="no_limit">
            <h2>{fill(t('sm.no_limit'), { n: count(no_limit.length) })}</h2>
            <ul className="sm-list">
              {(all ? no_limit : no_limit.slice(0, NO_LIMIT_SHOWN)).map((r) => (
                <Row key={r.stock_item_id} r={r} minor={r.all_minor}>
                  <p>{r.use === 'known' && r.days !== null ? daysText(r) : thereText(r)}</p>
                  <p className="sm-sub">{useText(r)}</p>
                  {r.more_used && <p className="sm-sub">{t('sm.more_used')}</p>}
                  <a
                    className="pos-btn"
                    href={`#/stock-items/${encodeURIComponent(r.stock_item_id)}?limit=${r.use === 'not_known' ? 'max' : 'days'}`}
                    aria-label={fill(t('sm.set_named'), { name: iso(r.name) })}
                  >
                    {t('sm.set')}
                  </a>
                </Row>
              ))}
            </ul>
            {!all && more > 0 && (
              <button type="button" className="sm-more" onClick={() => setAll(true)}>
                {fill(t('sm.more'), { n: count(more) })}
              </button>
            )}
          </section>
        )}
        {(not_known.length > 0 || dishes_left_out > 0) && (
          <section className="pos-card sm-card" data-part="not_known">
            {not_known.length > 0 && (
              <div className="sm-top">
                <h2>{fill(t('sm.not_known'), { n: count(not_known.length) })}</h2>
                <button type="button" className="pos-btn" aria-expanded={why} onClick={() => setWhy(!why)}>
                  {t('dp.look')}
                </button>
              </div>
            )}
            {why && (
              <ul className="sm-why">
                {not_known.map((i) => (
                  <li key={i.stock_item_id}>
                    <strong>
                      <bdi>{i.name}</bdi>
                    </strong>
                    <span className="sm-sub">{t(`sm.why.${i.why}`)}</span>
                  </li>
                ))}
              </ul>
            )}
            {dishes_left_out > 0 && <p className="sm-sub">{counted(dishes_left_out, 'sm.dishes', 'sm.dishes_one')}</p>}
          </section>
        )}
      </div>
    </div>
  );
}

function Row({ r, minor, children }: { r: StockMoneyRow; minor: number | null; children: ReactNode }) {
  return (
    <li data-item={r.stock_item_id}>
      <div className="sm-top">
        <strong>
          <bdi>{r.name}</bdi>
        </strong>
        {minor === null ? <span className="sm-sub">{t('po.item.no_rate')}</span> : <b>{rs(minor)}</b>}
      </div>
      {children}
    </li>
  );
}

const thereOf = (r: StockMoneyRow) => amount(r.there, r.stock_unit);
function daysText(r: StockMoneyRow): string {
  const days = r.days ?? 0;
  return fill(t(days === 0 ? 'sm.days_none' : days === 1 ? 'sm.days_one' : 'sm.days'), { n: count(days), qty: thereOf(r) });
}
/** what is there, when it makes no days: by the count alone, or only the quantity */
const thereText = (r: StockMoneyRow): string => (r.use === 'not_known' && r.counted !== null ? fill(t('sm.count_only'), { qty: thereOf(r), date: dayText(r.counted) }) : `${thereOf(r)}${language() === 'ur' ? '۔' : '.'}`);
function useText(r: StockMoneyRow): string {
  if (r.use !== 'known') return t(r.use === 'few_days' ? 'sm.few_days' : 'sm.use_unknown');
  if (r.days === null) return t('sm.not_used');
  return fill(t('sm.used'), { qty: amount(r.per_day ?? 0, r.stock_unit) });
}
function limitText(r: StockMoneyRow): string {
  if (r.limit === null) return '';
  return 'max' in r.limit ? fill(t('sm.limit_max'), { max: amount(r.limit.max, r.stock_unit) }) : counted(r.limit.days, 'sm.limit_days', 'sm.limit_days_one');
}
