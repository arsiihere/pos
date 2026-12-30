import { useState } from 'react';
import type { OwnerItemStatus, OwnerNames, OwnerSalesView } from '@pos/domain';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { dt } from '../desk/i18n';
import type { OwnerApi } from './api';
import { coverageNumber, dateLabel, datesBetween, hourLabel, money, openHour, pct, usualDates, weekdayName } from './format';
import { rateText } from '../billing/money';
import { staffName } from './labels';
import type { OwnerRange } from './OwnerView';
import { Amt, Bar, BuildingCard, Card, dimsOpen, Kv, Ltr, Missing, NoDataCard, NotLiveBanner, Rs, SalesHelp, Tx } from './parts';
import { RangeChips } from './RangeChips';
import { spanLabel, type RangeHead } from './rangeLabel';
import { useHead, useRead } from './useRead';

// 07 v0.9.3 §8 Sales tab; frames CF-Sales, CF-SalesWeek, CF-SalesCustom: range chips (≤ 31 dates); hours (one date) or
// dates (a range; by-hour across a range is deferred) against the usual; order type; payment methods; payments taken
// by staff (name order, never ranked); tax by class as the day report shows it; item sales (by order day, before tax)
// with the §3.3 help text; categories (deals under "Deals", G-5).

export function Sales({
  api,
  range,
  today,
  yesterday,
  onRange,
  branchName,
  onHead,
}: {
  api: OwnerApi;
  range: OwnerRange;
  today: string;
  /** v0.9.6 §20: the business date before today */
  yesterday: string;
  onRange: (r: OwnerRange) => void;
  branchName: string;
  onHead?: (head: RangeHead | null) => void;
}) {
  const [state, retry] = useRead(`${range.from}..${range.to}`, () => api.sales(range.from, range.to));
  useHead(state, onHead);
  return (
    <div className="ov-sales">
      <RangeChips range={range} today={today} yesterday={yesterday} onRange={onRange} refused={state.status === 'error' && state.error.kind === 'range'} />
      {state.status === 'loading' && <p className="ov-loading">{t('owner_view.loading')}</p>}
      {state.status === 'error' && state.error.kind === 'no_data' && <NoDataCard />}
      {state.status === 'ok' && state.data.building && <BuildingCard left={state.data.left} />}
      {state.status === 'error' && state.error.kind !== 'range' && state.error.kind !== 'no_data' && (
        <section className="ov-card ov-error" role="alert" data-state="error">
          <h2>{t('owner_view.error.title')}</h2>
          <p>{t(api.where === 'cloud' ? 'owner_view.error.body_cloud' : 'owner_view.error.body_hub')}</p>
          <button type="button" className="pos-btn pos-btn--primary" onClick={retry}>
            {t('owner_view.retry')}
          </button>
        </section>
      )}
      {state.status === 'ok' && !state.data.building && <SalesBody view={state.data.view} stale={state.stale} range={range} today={today} branchName={branchName} />}
    </div>
  );
}

function SalesBody({ view, stale, range, today, branchName }: { view: OwnerSalesView; stale: boolean; range: OwnerRange; today: string; branchName: string }) {
  const m = view.money;
  const n = datesBetween(range.from, range.to);
  return (
    <div className={stale || dimsOpen(view) ? 'is-stale' : undefined} data-branch={branchName}>
      <NotLiveBanner head={view} />
      <Card name="sales-total">
        <p className="ov-kpi__l">
          {dt('today.net')} · <Ltr>{spanLabel(range)}</Ltr>
        </p>
        <p className="ov-big" data-sales>
          {m === null ? <Missing reason={t('owner_view.missing_old')} /> : <Rs minor={m.sales_minor} />}
        </p>
        {m !== null && (
          <div className="ov-pair">
            <Kv label={dt('today.bills')}>
              <Ltr>{String(m.bills)}</Ltr>
            </Kv>
            <Kv label={`${dt('today.avg')} · ${t('owner_view.avg_note')}`}>
              {/* Q07-81 (v0.9.8 §22): no bills → "—" with its reason, never Rs 0 (0 ÷ 0) */}
              {m.bills === 0 ? <Missing reason={t('owner_view.avg_none')} /> : <Rs minor={m.bills_average_minor} />}
            </Kv>
          </div>
        )}
        {m !== null && (
          <p className="ov-card__p">
            <SalesHelp tax={m.sale_tax_minor} sc={m.sale_service_charge_minor} />
          </p>
        )}
      </Card>

      {view.by_hour !== null ? <ByHour byHour={view.by_hour} label={range.from === today ? t('owner_view.chart.today') : dateLabel(range.from)} open={openHour(view.sessions, view.utc_offset_ms)} live={view.sessions.some((s) => !s.closed)} /> : <ByDate view={view} n={n} />}

      {m !== null && (
        <>
          {/* Q07-81 (v0.9.8 §22): an empty split card is hidden */}
          {Object.values(m.order_type).some((x) => x.sales_minor !== 0) && (
            <Card name="order-type" title={t('owner_view.order_type')}>
              <OrderType money_={m} />
              {view.qr !== null && view.qr !== undefined && (
                <p className="ov-card__p" data-qr="">
                  <Tx k="owner_view.qr" v={{ n: <Ltr>{String(view.qr.rounds)}</Ltr>, rs: <Rs minor={view.qr.sales_minor} /> }} />
                </p>
              )}
              {(view.qr?.suggestions?.length ?? 0) > 0 && (
                <div data-suggestions="">
                  <p className="ov-card__p">{t('owner_view.offered')}</p>
                  <ul>
                    {view.qr!.suggestions!.slice(0, 5).map((s) => (
                      <li key={`${s.from_item_id} ${s.item_id}`}>
                        <Tx k="owner_view.offered_row" v={{ from: <bdi>{view.names.items[s.from_item_id] ?? '…'}</bdi>, item: <bdi>{view.names.items[s.item_id] ?? '…'}</bdi>, shown: <Ltr>{String(s.shown)}</Ltr>, n: <Ltr>{String(s.units)}</Ltr>, rs: <Rs minor={s.sales_minor} /> }} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          )}
          {m.by_mode.some((x) => x.net_minor !== 0) && (
            <Card name="by-mode" title={dt('today.by_how')}>
              <ModeBars money_={m} />
            </Card>
          )}
          {m.takings.length > 0 && (
            <Card name="takings" title={t('owner_view.takings')}>
              <p className="ov-card__p">{t('owner_view.takings_note')}</p>
              <ul className="ov-rows">
                {[...m.takings]
                  .sort((a, b) => staffName(view.names, a.staff_id).localeCompare(staffName(view.names, b.staff_id)))
                  .map((row) => (
                    <li key={row.staff_id} className="ov-row">
                      <Ltr>{staffName(view.names, row.staff_id)}</Ltr>
                      <Rs minor={row.net_minor} />
                    </li>
                  ))}
              </ul>
            </Card>
          )}
          {m.taxes.length > 0 && (
            <Card name="tax" title={t('owner_view.tax')} aside={t('owner_view.tax_note')}>
              <ul className="ov-rows">
                {m.taxes.map((x) => (
                  <li key={`${x.payment_class}|${x.tax_code}|${x.tax_profile_id}|${x.rate_bp}`} className="ov-row">
                    {/* Q07-40: named as the desk report names its line (label · rate · class), R-83 (2) */}
                    <Ltr>{`${x.label} · ${rateText(x.rate_bp)} · ${t(x.payment_class === 'cash' ? 'billing.report.class_cash' : 'billing.report.class_digital')}`}</Ltr>
                    <Rs minor={x.tax_minor} />
                  </li>
                ))}
                <li className="ov-row ov-row--total">
                  <b>{t('owner_view.tax_total')}</b>
                  <Rs minor={m.taxes.reduce((a, x) => a + x.tax_minor, 0)} />
                </li>
              </ul>
            </Card>
          )}
        </>
      )}

      <Items view={view} />
    </div>
  );
}

/** `label`: the shown date's bars in the legend: "Today", or the past date it is (QA1 MINOR past-day wording). */
/** `live` (Q07-33): an open session is in the date; a closed date says "Busiest hour", never "so far". */
function ByHour({ byHour, label, open, live }: { byHour: NonNullable<OwnerSalesView['by_hour']>; label: string; open: number | null; live: boolean }) {
  const hours = byHour.hours;
  const usual = byHour.usual_hours ?? [];
  const busiest = hours.reduce((best, h, i) => (h.sales_minor > (hours[best]?.sales_minor ?? -1) ? i : best), 0);
  // the axis starts at the hour the session opened, or the first sale if earlier
  const firstSale = hours.findIndex((h) => h.sales_minor > 0);
  const starts = [firstSale, open ?? -1].filter((i) => i >= 0);
  const firstIdx = starts.length === 0 ? 0 : Math.min(...starts);
  const last = Math.max(hours.length, usual.length);
  const top = Math.max(1, ...hours.map((h) => h.sales_minor), ...usual);
  const wd = weekdayName(byHour.baseline.weekday);
  // Q07-84 (v0.9.8 §22): at most ~6 hour labels, so each has room (the unlabelled columns beside it)
  const every = Math.max(1, Math.ceil((last - firstIdx) / 6));
  return (
    <Card name="by-hour" title={t('owner_view.by_hour')}>
      {/* Q07-96 (v0.9.9 §23): "yet" only while a session is open */}
      {!hours.some((h) => h.sales_minor > 0) && <p className="ov-card__p">{t(live ? 'owner_view.no_sales' : 'owner_view.no_sales_day')}</p>}
      {hours[busiest] !== undefined && hours[busiest]!.sales_minor > 0 && (
        <p className="ov-card__p">
          <Tx
            k={live ? 'owner_view.take.busiest' : 'owner_view.take.busiest_closed'}
            v={{
              h: <Ltr>{`${hourLabel(busiest)}–${hourLabel(busiest + 1)}`}</Ltr>,
              rs: <Rs minor={hours[busiest]!.sales_minor} />,
              // Q-11 (v0.9.7 §21): with ≥ 2 usual dates, an hour with no usual sales is a usual of Rs 0, not "—"
              u: byHour.baseline.n >= 2 ? <Rs minor={usual[busiest] ?? 0} /> : '—',
            }}
          />
        </p>
      )}
      <ol className="ov-bars" dir="ltr" aria-label={t('owner_view.by_hour')}>
        {Array.from({ length: Math.max(0, last - firstIdx) }, (_, k) => {
          const i = firstIdx + k;
          const v = hours[i]?.sales_minor ?? 0;
          const u = usual[i];
          return (
            <li key={i} className="ov-bars__col" data-hour={i} title={`${hourLabel(i)}: ${money(v)}`}>
              <Bar share={v / top} />
              {u !== undefined && <Bar share={u / top} tone="muted" />}
              <span className="ov-bars__x">{k % every === 0 ? hourLabel(i) : ''}</span>
            </li>
          );
        })}
      </ol>
      {byHour.h_over.sales_minor > 0 && (
        <p className="ov-card__p">
          + <Rs minor={byHour.h_over.sales_minor} />
        </p>
      )}
      <p className="ov-legend">
        <span>{label}</span> ·{' '}
        {/* Q07-88 (v0.9.8 §22): one run, so the flex legend never puts a gap inside the parentheses */}
        <span data-legend-usual>
          {fill(t('owner_view.chart.usual'), { wd })}
          {byHour.baseline.n >= 2 ? (
            <>
              {' '}
              (<Ltr>{usualDates(byHour.baseline.dates)}</Ltr>)
            </>
          ) : (
            <> · {t('owner_view.no_history')}</>
          )}
        </span>
      </p>
    </Card>
  );
}

function ByDate({ view, n }: { view: OwnerSalesView; n: number }) {
  const rows = view.by_date;
  const total = rows.reduce((a, r) => a + r.sales_minor, 0);
  const best = rows.reduce<(typeof rows)[number] | null>((b, r) => (b === null || r.sales_minor > b.sales_minor ? r : b), null);
  const top = Math.max(1, ...rows.map((r) => Math.max(r.sales_minor, r.usual_minor ?? 0)));
  return (
    <Card name="by-day" title={t('owner_view.by_day')}>
      {best !== null && (
        <p className="ov-card__p">
          <Tx k="owner_view.take.range" v={{ n: <Ltr>{String(n)}</Ltr>, rs: <Rs minor={total} />, d: <Ltr>{dateLabel(best.business_date)}</Ltr>, b: <Rs minor={best.sales_minor} /> }} />
        </p>
      )}
      <ul className="ov-rows">
        {rows.map((r) => (
          <li key={r.business_date} className="ov-row ov-row--bar" data-date={r.business_date}>
            <Ltr>{dateLabel(r.business_date)}</Ltr>
            <Rs minor={r.sales_minor} />
            <Bar share={r.sales_minor / top} />
            {r.usual_minor !== null ? <Bar share={r.usual_minor / top} tone="muted" /> : <span className="ov-card__p">{t('owner_view.no_history')}</span>}
          </li>
        ))}
      </ul>
      <p className="ov-legend">{t('owner_view.usual_mark')}</p>
    </Card>
  );
}

function OrderType({ money_ }: { money_: NonNullable<OwnerSalesView['money']> }) {
  const ot = money_.order_type;
  const total = ot.dine_in.sales_minor + ot.takeaway.sales_minor + ot.parking.sales_minor + (ot.delivery?.sales_minor ?? 0);
  const types = [
    { key: 'dine_in', label: dt('shell.tab.dine_in'), v: ot.dine_in },
    { key: 'takeaway', label: dt('shell.tab.takeaway'), v: ot.takeaway },
    { key: 'parking', label: dt('shell.tab.parking'), v: ot.parking },
    { key: 'delivery', label: t('order.delivery'), v: ot.delivery ?? { sales_minor: 0, bills: 0 } }, // ⚠️ 12 v1.6 (owner 2026-12-21, D-2)
  ].filter((x) => x.v.sales_minor !== 0); // Q07-73: a type with Rs 0 over the whole range is hidden
  return (
    <>
      {ot.dine_in.sales_minor > 0 && <p className="ov-card__p">{fill(t('owner_view.order_type_take'), { p: String(pct(ot.dine_in.sales_minor, total)) })}</p>}
      <ul className="ov-split">
        {types.map((x) => (
          <li key={x.key} data-type={x.key}>
            <span className="ov-split__l">
              {x.label} · <Ltr>{`${pct(x.v.sales_minor, total)}%`}</Ltr>
            </span>
            <Rs minor={x.v.sales_minor} />
            <Bar share={total === 0 ? 0 : x.v.sales_minor / total} tone="accent" />
          </li>
        ))}
      </ul>
    </>
  );
}

function ModeBars({ money_ }: { money_: NonNullable<OwnerSalesView['money']> }) {
  const taken = money_.by_mode.reduce((a, m) => a + Math.max(0, m.net_minor), 0);
  return (
    <ul className="ov-split">
      {money_.by_mode.filter((m) => m.net_minor !== 0).map((m) => (
        <li key={m.mode_name}>
          <span className="ov-split__l">
            <Ltr>{m.mode_name}</Ltr> · <Ltr>{`${pct(m.net_minor, taken)}%`}</Ltr>
          </span>
          <Rs minor={m.net_minor} />
          <Bar share={taken === 0 ? 0 : m.net_minor / taken} />
        </li>
      ))}
    </ul>
  );
}

type ItemRow = NonNullable<OwnerSalesView['items']>[number];

/** G-5: a row is an item or a deal (Food cost's key); a deal has no category. */
function itemName(names: OwnerNames, row: ItemRow): string {
  const id = row.line_kind === 'deal' ? row.deal_id : row.item_id;
  return names.items[id] ?? `…${id.slice(-4)}`;
}

type MarginRow = { sales_minor: number; cost_minor: number; uncosted_units: number; status: OwnerItemStatus };

function marginText(row: MarginRow): string | null {
  if (row.status !== 'costed' || row.sales_minor === 0) return null;
  return `${pct(row.sales_minor - row.cost_minor, row.sales_minor)}%`;
}

/** Q07-1 (v0.9.6 §20): a margin only where Food cost shows one (status "costed"); else "—" with why, never a %. */
function Margin({ row }: { row: MarginRow }) {
  const margin = marginText(row);
  const why =
    row.status === 'no_recipe' ? t('food_cost.status.no_recipe') : row.status === 'partial' && row.uncosted_units > 0 ? fill(t('owner_view.items.no_cost'), { n: String(row.uncosted_units) }) : row.status === 'partial' ? t('food_cost.status.partial') : '';
  return <span data-margin>{margin !== null ? <Ltr>{margin}</Ltr> : <Missing reason={why} />}</span>;
}

const SHOWN = 5;

function Items({ view }: { view: OwnerSalesView }) {
  const [all, setAll] = useState(false);
  const items = view.items === null ? null : [...view.items].sort((a, b) => b.sales_minor - a.sales_minor);
  const total = items?.reduce((a, r) => a + r.sales_minor, 0) ?? 0;
  const cat = (id: string | null) => (id === null ? t('owner_view.cat.deals') : (view.names.categories[id] ?? t('owner_view.cat.none')));
  return (
    <>
      <Card name="items" title={t('owner_view.items')}>
        <p className="ov-help">{t('owner_view.items_help')}</p>
        {/* Q07-1: Food cost's recipe coverage for the range (null: an older doc has none → no note) */}
        {view.items_coverage?.unreliable === true && (
          <p className="ov-note ov-note--warn" role="note" data-coverage>
            {fill(t('food_cost.unreliable'), { pct: coverageNumber(view.items_coverage.coverage_bp) })}
          </p>
        )}
        {/* Q07-9: units on bills still open are counted, as Food cost counts them, and said so */}
        {(view.items_open_units ?? 0) > 0 && (
          <p className="ov-card__p" data-open-units>
            {fill(t('owner_view.items_open_units'), { n: String(view.items_open_units) })}
          </p>
        )}
        {items === null ? (
          <Missing reason={t('owner_view.missing_old')} />
        ) : items.length === 0 ? (
          <p className="ov-card__p">{t('owner_view.items_none')}</p>
        ) : (
          <>
            <table className="ov-table">
              <thead>
                <tr>
                  <th scope="col">{t('owner_view.items.col.item')}</th>
                  <th scope="col">{t('owner_view.items.col.sales')}</th>
                  <th scope="col">{t('owner_view.items.col.margin')}</th>
                </tr>
              </thead>
              <tbody>
                {(all ? items : items.slice(0, SHOWN)).map((row, i) => {
                  return (
                    <tr key={i} data-item={itemName(view.names, row)}>
                      <th scope="row">
                        <Ltr className="ov-wrap">{itemName(view.names, row)}</Ltr>{' '}
                        {/* Q07-86 (v0.9.8 §22): the category on its own line, never run into the name */}
                        <small className="ov-item__cat">
                          <Ltr>{cat(row.category_id)}</Ltr> ·{' '}
                          {/* Q07-23 (v0.9.5 §19): a weighed item's count is orders, never units (kg deferred, §12.3) */}
                          {'weighed' in row && row.weighed === true ? (
                            <Tx k="owner_view.items.orders_n" v={{ n: <Ltr>{String(row.units)}</Ltr> }} />
                          ) : (
                            <>
                              {t('owner_view.items.col.units')} <Ltr>{String(row.units)}</Ltr>
                            </>
                          )}
                        </small>
                      </th>
                      <td>
                        <Amt minor={row.sales_minor} />
                      </td>
                      <td>
                        <Margin row={row} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!all && items.length > SHOWN && (
              <button type="button" className="ov-more" onClick={() => setAll(true)}>
                <span>{fill(t('owner_view.items.all'), { n: String(items.length) })}</span>
                <Rs minor={total} />
              </button>
            )}
          </>
        )}
      </Card>
      {view.categories !== null && view.categories.length > 0 && (
        <Card name="categories" title={t('owner_view.categories')}>
          <ul className="ov-rows">
            {view.categories.map((c) => (
              <li key={c.category_id ?? 'deals'} className="ov-row" data-category={c.category_id ?? 'deals'}>
                <span>
                  <Ltr>{cat(c.category_id)}</Ltr> · <Ltr>{String(c.units)}</Ltr>
                </span>
                <span>
                  <Amt minor={c.sales_minor} />
                  {' · '}
                  <Margin row={c} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

