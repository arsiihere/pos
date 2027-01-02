import { compReasonText } from '../../staff/orders/actions/comp-reasons';
import { seedName } from '../../../i18n/seed-names';
import { useEffect, useState, type ReactNode } from 'react';
import { usePhone } from '../../../app/phone';
import { AppBar } from '../../../components/AppBar';
import { Banner } from '../../../components/Banner';
import { Chip } from '../../../components/Chip';
import { t, type MessageKey } from '../../../i18n';
import { fill } from '../../../i18n/en';
import type { HubError } from '../kitchen-screens/api';
import { AdminSignIn, errorText } from '../kitchen-screens/KitchenScreens';
import type { FoodCostApi } from './api';
import { compsByCategory, coverageText, dispositionLabel, kindLabel, moneyText, pctText, returnReasonLabel, shareBp, uncoveredText, unreliableText, voidsByDisposition } from './format';
import type { FoodCostDay, FoodCostDayRef, FoodCostItemRow } from './types';

// 08 v1.4 Part C §6.5, §6.6 (client bullets), §8 item 4, C17, C18; 00 row H-1: the hub admin "Food cost" page at
// /admin/food-cost/ (admin session, `view-reports`; the hub refuses without it, the page shows that refusal). A list
// of business days (newest first, closed / open), then one day's detail. Every money figure is labelled "Menu cost"
// (I12); sales are "Sales (by order day)" with the C18 note. Existing kit parts only. Q-54: each view reads once when
// it opens; nothing polls.
export function FoodCostApp({ api }: { api: FoodCostApi }) {
  const [signedIn, setSignedIn] = useState(() => api.hasSession());
  if (!signedIn) {
    return <AdminSignIn api={api} title={t('food_cost.title')} chip="food_cost.sign_in" noAdmins="food_cost.no_admins" onLoggedIn={() => setSignedIn(true)} />;
  }
  // 00 M89 / row H-1: an admin whose sign-in says no `view-reports` (or a sign-in from before H-1, without the key)
  // sees why, and the page reads nothing; the hub's 403 stays the authority.
  if (!api.canViewReports()) return <NoReports />;
  return <FoodCost api={api} />;
}

function NoReports() {
  const phone = usePhone();
  return (
    <div className="pos-page pos-page--fit">
      <AppBar title={t('food_cost.title')} phone={phone} />
      <main className="pos-content pos-admin__content">
        <Banner tone="warn" text={t('food_cost.no_permission')} detail={t('food_cost.no_permission_detail')} />
      </main>
    </div>
  );
}

function FoodCost({ api }: { api: FoodCostApi }) {
  const phone = usePhone();
  const [days, setDays] = useState<FoodCostDayRef[] | null>(null);
  const [loadError, setLoadError] = useState<HubError | null>(null);
  const [open, setOpen] = useState<FoodCostDayRef | null>(null);

  useEffect(() => {
    let live = true;
    void api.days().then((answer) => {
      if (!live) return;
      if (answer.ok) setDays(answer.data.days);
      else setLoadError(answer.error);
    });
    return () => {
      live = false;
    };
  }, [api]);

  if (open !== null) return <DayDetail api={api} day={open} phone={phone} onBack={() => setOpen(null)} />;

  return (
    <div className="pos-page pos-page--fit">
      <AppBar title={t('food_cost.title')} phone={phone} />
      <main className="pos-content pos-admin__content">
        <section className="ad-stack">
          <div className="ad-sec__h">
            <div>
              <h2>{t('food_cost.days_title')}</h2>
              <p>{t('food_cost.days_help')}</p>
            </div>
          </div>
          {loadError !== null && <LoadError error={loadError} />}
          {days !== null && days.length === 0 && <p>{t('food_cost.days_none')}</p>}
          {days !== null && days.length > 0 && (
            <div className="pos-list pos-list--out">
              {days.map((d) => (
                <button key={d.business_day_id} type="button" className="pos-list__row" data-day={d.business_day_id} onClick={() => setOpen(d)}>
                  <span className="pos-list__name">
                    <strong className="pos-ltr">{d.business_date}</strong>
                  </span>
                  {d.closed ? <Chip tone="ok">{t('food_cost.closed')}</Chip> : <Chip tone="warn">{t('food_cost.open')}</Chip>}
                </button>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function LoadError({ error }: { error: HubError }) {
  return (
    <p className="pos-field__error" role="alert">
      {t('food_cost.load_failed')} {errorText(error)}
    </p>
  );
}

function DayDetail({ api, day, phone, onBack }: { api: FoodCostApi; day: FoodCostDayRef; phone: boolean; onBack: () => void }) {
  const [data, setData] = useState<FoodCostDay | null>(null);
  const [loadError, setLoadError] = useState<HubError | null>(null);

  useEffect(() => {
    let live = true;
    void api.day(day.business_day_id).then((answer) => {
      if (!live) return;
      if (answer.ok) setData(answer.data);
      else setLoadError(answer.error);
    });
    return () => {
      live = false;
    };
  }, [api, day.business_day_id]);

  const back = (
    <button type="button" className="pos-btn pos-btn--ghost" onClick={onBack}>
      {t('food_cost.back')}
    </button>
  );
  return (
    <div className="pos-page pos-page--fit">
      <AppBar title={`${t('food_cost.title')} · \u2066${day.business_date}\u2069`} phone={phone} start={back} />
      <main className="pos-content pos-admin__content">
        {loadError !== null && <LoadError error={loadError} />}
        {data !== null && <DayBody data={data} />}
      </main>
    </div>
  );
}

function DayBody({ data }: { data: FoodCostDay }) {
  const { totals } = data;
  return (
    <div className="ad-stack">
      {!data.closed && <Banner tone="warn" text={t('food_cost.day_open')} />}
      {totals.unreliable && <Banner tone="danger" text={unreliableText(totals.coverage_bp)} />}
      {data.uncovered_top.length > 0 && (
        <Section name="why" title="food_cost.why_title">
          <ul className="pos-banner__list">
            {data.uncovered_top.map((row, i) => (
              <li key={i}>{uncoveredText(row)}</li>
            ))}
          </ul>
        </Section>
      )}

      <Section name="totals" title="food_cost.totals_title">
        <div className="pos-list pos-list--out">
          <Total name="sales" label="food_cost.sales" value={moneyText(totals.revenue_minor)} note={t('food_cost.sales_note')} />
          <Total name="sold" label="food_cost.menu_cost_sold" value={moneyText(totals.sold_cost_minor)} />
          <Total name="comps" label="food_cost.menu_cost_comps" value={moneyText(totals.comp_cost_minor)} />
          <Total name="void_waste" label="food_cost.menu_cost_void_waste" value={moneyText(totals.void_waste_cost_minor)} />
          <Total name="fc" label="food_cost.fc" value={pctText(totals.fc_bp)} />
          <Total name="fc_all" label="food_cost.fc_all" value={pctText(totals.fc_all_bp)} />
          <Total name="coverage" label="food_cost.coverage" value={coverageText(totals.coverage_bp)} />
          <Total name="uncosted" label="food_cost.uncosted_lines" value={String(totals.uncosted_lines)} />
        </div>
      </Section>

      {/* run 1 m-4: the two staff-meal cells side by side */}
      <section className="pos-tiles" data-section="staff_meals">
        <MealTile name="staff_meals_voided" label="food_cost.staff_meals_voided" value={moneyText(totals.staff_meal_voided_cost_minor)} />
        <MealTile name="staff_meals_comped" label="food_cost.staff_meals_comped" value={moneyText(totals.comp_by_category.staff_meal ?? 0)} />
      </section>

      <Section name="items" title="food_cost.items_title">
        {data.items.length === 0 ? (
          <p>{t('food_cost.none')}</p>
        ) : (
          <div className="pos-list pos-list--out">
            <div className="pos-list__head">
              <span>{t('food_cost.col.item')}</span>
              <span>{t('food_cost.col.units')}</span>
              <span>{t('food_cost.col.sales')}</span>
              <span>{t('food_cost.col.menu_cost')}</span>
              <span>{t('food_cost.col.fc')}</span>
            </div>
            {data.items.map((row) => (
              <ItemRow key={row.item_id ?? row.deal_id} row={row} />
            ))}
          </div>
        )}
      </Section>

      <Section name="comps" title="food_cost.comps_title">
        {compsByCategory(data.comps, data.totals.comp_by_category).length === 0 ? (
          <p>{t('food_cost.none')}</p>
        ) : (
          compsByCategory(data.comps, data.totals.comp_by_category).map((group) => (
            <div key={group.category} className="pos-list pos-list--out" data-kind={group.category}>
              <div className="pos-list__head">
                <span>{kindLabel(group.category)}</span>
                <span className="pos-money">{moneyText(data.totals.comp_by_category[group.category] ?? null)}</span>
              </div>
              {group.rows.map((c) => (
                <div key={c.order_item_id} className="pos-list__row">
                  <span className="pos-list__name">
                    <strong>{seedName(c.name)}</strong>
                    <span>{fill(t('food_cost.units'), { n: String(c.units) })}</span>
                  </span>
                  <span>{c.reason_code === null ? null : compReasonText(c.reason_code)}</span>
                  <span>{c.consumed_by_name ?? ''}</span>
                  <span className="pos-money">{moneyText(c.cost_minor)}</span>
                </div>
              ))}
            </div>
          ))
        )}
      </Section>

      <Section name="voids" title="food_cost.voids_title">
        {data.voids.length === 0 ? (
          <p>{t('food_cost.none')}</p>
        ) : (
          voidsByDisposition(data.voids).map((group) => (
            <div key={group.disposition ?? 'none'} className="pos-list pos-list--out" data-disposition={group.disposition ?? 'none'}>
              <div className="pos-list__head">
                <span>{dispositionLabel(group.disposition)}</span>
              </div>
              {group.rows.map((v, i) => (
                <div key={i} className="pos-list__row">
                  <span className="pos-list__name">
                    <strong>{seedName(v.name)}</strong>
                    <span>{fill(t('food_cost.units'), { n: String(v.units) })}</span>
                  </span>
                  <span className="pos-money">{moneyText(v.cost_minor)}</span>
                </div>
              ))}
            </div>
          ))
        )}
      </Section>

      <Section name="returned" title="food_cost.returned_title">
        {data.returned.length === 0 ? (
          <p>{t('food_cost.none')}</p>
        ) : (
          <div className="pos-list pos-list--out">
            {data.returned.map((r, i) => (
              <div key={i} className="pos-list__row">
                <span className="pos-list__name">
                  <strong>{seedName(r.name)}</strong>
                  <span>{fill(t('food_cost.units'), { n: String(r.units) })}</span>
                </span>
                <span>{returnReasonLabel(r.reason_code)}</span>
                <span className="pos-money">{moneyText(r.cost_minor)}</span>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

function Section({ name, title, children }: { name: string; title: MessageKey; children: ReactNode }) {
  return (
    <section className="ad-stack" data-section={name}>
      <div className="ad-sec__h">
        <h2>{t(title)}</h2>
      </div>
      {children}
    </section>
  );
}

function Total({ name, label, value, note }: { name: string; label: MessageKey; value: string; note?: string }) {
  return (
    <div className="pos-list__row" data-total={name}>
      <span className="pos-list__name">
        <strong>{t(label)}</strong>
        {note !== undefined && <span>{note}</span>}
      </span>
      <span className="pos-money">{value}</span>
    </div>
  );
}

function MealTile({ name, label, value }: { name: string; label: MessageKey; value: string }) {
  return (
    <div className="pos-tile" data-total={name}>
      <small>{t(label)}</small>
      <span className="pos-money">{value}</span>
    </div>
  );
}

function ItemRow({ row }: { row: FoodCostItemRow }) {
  const [open, setOpen] = useState(false);
  const types = row.by_type ?? [];
  const cells = (
    <>
      <span className="pos-list__num">{row.units_sold}</span>
      <span className="pos-money">{moneyText(row.revenue_minor)}</span>
      <span className="pos-money">{moneyText(row.cost_minor)}</span>
      <span>{pctText(row.fc_bp)}</span>
    </>
  );
  const name = (
    <span className="pos-list__name">
      <strong>{seedName(row.name)}</strong>
      {row.status !== 'costed' && <Chip tone="warn">{t(row.status === 'partial' ? 'food_cost.status.partial' : 'food_cost.status.no_recipe')}</Chip>}
      {types.length > 0 && <span>{t(open ? 'food_cost.by_type_hide' : 'food_cost.by_type_show')}</span>}
    </span>
  );
  const id = row.item_id ?? row.deal_id;
  if (types.length === 0) {
    return (
      <div className="pos-list__row" data-item={id}>
        {name}
        {cells}
      </div>
    );
  }
  // 20 P-16: Rs 1,320 on delivery and Rs 1,200 at the table are different margins
  return (
    <>
      <button type="button" className="pos-list__row" data-item={id} aria-expanded={open} onClick={() => setOpen(!open)}>
        {name}
        {cells}
      </button>
      {open &&
        types.map((x) => (
          <div key={x.order_type} className="pos-list__row" data-by-type={x.order_type}>
            <span className="pos-list__name">
              <span>{t(`tp.type.${x.order_type}`)}</span>
            </span>
            <span className="pos-list__num">{x.sold}</span>
            <span className="pos-money">{moneyText(x.sales_minor)}</span>
            <span className="pos-money">{moneyText(x.cost_minor)}</span>
            <span>{pctText(shareBp(x))}</span>
          </div>
        ))}
    </>
  );
}
