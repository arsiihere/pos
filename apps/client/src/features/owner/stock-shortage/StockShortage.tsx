import type { OwnerShortage } from '@pos/domain';
import type { StockShortageData, StockShortageDay } from '@pos/events';
import { useEffect, useState } from 'react';
import type { CloudAdmin } from '../../../api/cloud-admin';
import { Banner } from '../../../components/Banner';
import { Icon } from '../../../components/Icon';
import { Skeleton } from '../../../components/Skeleton';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { useBranchName } from '../branch';
import { iso } from '../delivery-prices/prices';
import { errorText } from '../form';
import { Page } from '../Shell';
import { dateText, dayText, limitsText, notLiveText, qtyText, quietText, reasonText, rs, sentence } from './texts';

/** K-8: the business dates the page reads */
const DATES = 14;
/** as the home's own figures (07 §8, 00 §8.7) */
const READ_EVERY_MS = 60_000;

/** K-6: a sheet closed late shows on an open page and an open home. Read again every minute while the page is seen, and at
 *  once when it is seen again. The newest answer wins; a later read that fails keeps the days, a refusal takes them away. */
function useShortage(api: CloudAdmin, branchId: string): { data: StockShortageData | null; error: string | null } {
  const [state, setState] = useState<{ data: StockShortageData | null; error: string | null }>({ data: null, error: null });
  useEffect(() => {
    let live = true;
    let [asked, answered] = [0, 0];
    const read = () => {
      if (document.visibilityState !== 'visible') return;
      const no = ++asked;
      void api.getStockShortage(branchId).then((result) => {
        if (!live || no < answered) return;
        answered = no;
        if (result.ok) return setState({ data: result.data, error: null });
        const { error } = result;
        setState((prev) => ({ data: error.kind === 'permission_denied' ? null : prev.data, error: errorText(error) }));
      });
    };
    setState({ data: null, error: null });
    read();
    const timer = setInterval(read, READ_EVERY_MS);
    document.addEventListener('visibilitychange', read);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', read);
    };
  }, [api, branchId]);
  return state;
}

// 16 v0.2 K-8 (picture 65): #/stock-shortage, one branch, the last 14 business dates, the newest first. Read only.
export function StockShortage({ api, branchId, branchIds, onBranch }: { api: CloudAdmin; branchId: string; branchIds: readonly string[]; onBranch: (branchId: string) => void }) {
  const { data, error } = useShortage(api, branchId);
  const branchName = useBranchName();
  return (
    <Page api={api} title={t('ss.title')}>
      {error !== null && <Banner tone="danger" text={error} />}
      <div className="ss">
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
        {data === null ? (
          error === null && <Skeleton lines={6} />
        ) : !data.has_items ? (
          <>
            <p className="pos-note">
              {t('ss.not_set_up')} {fill(t('ss.set_up'), { mark: iso(t('stock_inv.a_item')) })}
            </p>
            <p className="pos-linkline">
              <a href="#/stock-items">
                {t('owner.nav.stock_items')}
                <Icon name="forward" flip />
              </a>
            </p>
          </>
        ) : data.days.length === 0 ? (
          <p className="pos-note">{t('ss.no_days')}</p>
        ) : (
          <div className="ss-days">
            {data.days.map((d, i) => (
              <Day key={d.business_day_id} day={d} data={data} noOpening={noOpeningText(data, i)} />
            ))}
          </div>
        )}
      </div>
    </Page>
  );
}

/** Why a sheet had no opening for any item. "No count" is only sure of the branch's first day; else the opening is
 *  missing because the sheet before was not closed, however well that night was counted. The branch's first sheet: only
 *  when the page holds every day of the branch and no older one may have a sheet. */
function noOpeningText(data: StockShortageData, i: number): string {
  const older = data.days.slice(i + 1);
  const noSheet = (d: StockShortageDay | undefined) => d?.state === 'no_sheet' || d?.state === 'no_sheet_late';
  if (new Set(data.days.map((d) => d.business_date)).size < DATES && older.every(noSheet)) return t(older.length === 0 ? 'ss.first_sheet' : 'ss.first_sheet_later');
  return noSheet(older[0]) ? t('ss.sheet_before') : sentence(reasonText('baseline'));
}

function Day({ day, data, noOpening }: { day: StockShortageDay; data: StockShortageData; noOpening: string }) {
  const s = day.shortage;
  const notLive = notLiveText(day, data);
  return (
    <article className="pos-card ss-day" data-day={day.business_day_id} data-state={day.state}>
      <div className="ss-top">
        <h2>{dayText(day)}</h2>
        {s !== null && s.count > 0 && <b className="ss-sum">{rs(s.value_minor)}</b>}
      </div>
      {s !== null ? (
        <Sheet s={s} names={data.names} noOpening={noOpening} />
      ) : notLive !== null ? (
        <Box title={notLive} />
      ) : day.state === 'open' ? (
        <p className="ss-sub">{t('ss.open')}</p>
      ) : day.state === 'unknown' ? (
        <Box title={t('ss.unknown')}>{t('ss.unknown_why')}</Box>
      ) : (
        <Box title={t(day.state === 'no_sheet_late' ? 'ss.no_sheet_late' : 'ss.no_sheet')}>{t('ss.no_sheet_so')}</Box>
      )}
    </article>
  );
}

function Box({ title, tone = 'warn', children }: { title: string; tone?: 'warn' | 'ok'; children?: React.ReactNode }) {
  return (
    <div className={`ss-box ss-box--${tone}`}>
      <b>{title}</b>
      {children}
    </div>
  );
}

function Sheet({ s, names, noOpening }: { s: OwnerShortage; names: Record<string, string>; noOpening: string }) {
  const name = (id: string) => <bdi>{names[id] ?? id}</bdi>;
  const under = s.under > 0 && <p className="ss-sub">{s.under === 1 ? t('ss.under_one') : fill(t('ss.under'), { n: iso(String(s.under)) })}</p>;
  const reasons = s.unreliable.map((i) => (
    <span key={i.stock_item_id}>
      {name(i.stock_item_id)}: {reasonText(i.reason)}
    </span>
  ));
  if (s.count === 0) {
    const { text, clear } = quietText(s);
    const all = s.unreliable.length === s.items;
    const shared = all && s.items > 1 && s.unreliable.every((i) => i.reason === s.unreliable[0]!.reason) ? s.unreliable[0]!.reason : null;
    if (s.items === 0) return <p className="ss-sub">{text}</p>;
    return (
      <>
        {clear ? <Box tone="ok" title={`✓ ${text}`} /> : all ? <Box title={text}>{shared === null ? reasons : <span>{shared === 'baseline' ? noOpening : sentence(reasonText(shared))}</span>}</Box> : <p className="ss-part">{text}</p>}
        {under}
        {!clear && !all && <Box title={fill(t('ss.doubted'), { n: iso(String(s.unreliable.length)) })}>{reasons}</Box>}
      </>
    );
  }
  const rest = s.count - s.top.length;
  const restMinor = s.value_minor - s.top.reduce((sum, i) => sum + i.value_minor, 0);
  return (
    <>
      <p className="ss-sub">
        {t(s.at_least ? 'ss.sum_at_least' : 'ss.sum')}
        <br />
        {limitsText(s)}
      </p>
      <ul className="ss-list">
        {s.top.map((i) => (
          <li key={i.stock_item_id} data-item={i.stock_item_id}>
            <div>
              <strong>{name(i.stock_item_id)}</strong>
              <span>{fill(t(i.at_least ? 'ss.more_at_least' : 'ss.more'), { qty: qtyText(i.qty, i.stock_unit) })}</span>
              {i.unpriced && <span>{t('ss.unpriced')}</span>}
              {i.maybe_left_out && <span>{t('ss.maybe_left_out')}</span>}
            </div>
            <b>{rs(i.value_minor)}</b>
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <p className="ss-sub">
          {rest === 1 ? t('ss.rest_one') : fill(t('ss.rest'), { n: iso(String(rest)) })} <b>{s.at_least ? fill(t('ss.at_least'), { amount: rs(restMinor) }) : rs(restMinor)}</b>
        </p>
      )}
      {under}
      {s.unreliable.length > 0 && <Box title={fill(t('ss.doubted_sum'), { n: iso(String(s.unreliable.length)) })}>{reasons}</Box>}
    </>
  );
}

/** K-8 (picture 66): the row of the newest closed day on one branch's home; its own read, no row when the first one fails. */
export function StockShortageLine({ api, branchId, onOpen }: { api: CloudAdmin; branchId: string; onOpen: () => void }) {
  const { data } = useShortage(api, branchId);
  if (data === null || !data.has_items) return null;
  const day = data.days.find((d) => d.state !== 'open');
  if (day === undefined) return null;
  const title = fill(t('ss.home'), { date: dateText(day) });
  const s = day.shortage;
  const link = { href: '#/stock-shortage', 'data-stock-shortage': true, onClick: onOpen };
  if (s === null) {
    const what = notLiveText(day, data) ?? t(day.state === 'unknown' ? 'ss.unknown' : day.state === 'no_sheet_late' ? 'ss.no_sheet_late' : 'ss.no_sheet');
    return (
      <a className="ss-box ss-box--warn ss-home" {...link}>
        <b>
          {title}: {what.charAt(0).toLowerCase() + what.slice(1)}
        </b>
      </a>
    );
  }
  const most = { n: iso(String(s.count)), name: iso(names(data, s.top[0]?.stock_item_id)) };
  const parts =
    s.count === 0
      ? [quietText(s).text]
      : [
          ...(s.at_least ? [t('ss.home_at_least')] : []),
          fill(t(s.count === 1 ? 'ss.home_one' : 'ss.home_items'), most),
          ...(s.unreliable.length > 0 ? [fill(t('ss.home_doubted'), { n: iso(String(s.unreliable.length)) })] : []),
        ];
  return (
    <a className="ov-card ss-home ss-home--sheet" {...link}>
      <span>
        <b>{title}</b>
        <small>{parts.join(' ')}</small>
      </span>
      {s.count > 0 && <b className="ss-sum">{rs(s.value_minor)}</b>}
    </a>
  );
}

const names = (data: StockShortageData, id: string | undefined): string => (id === undefined ? '' : (data.names[id] ?? id));
