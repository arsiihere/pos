import type { OwnerLoweredData, OwnerStatementData, OwnerSupplierRow, OwnerSuppliersData, SupplierLineWire } from '@pos/events';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CloudAdmin, CloudResult } from '../../../api/cloud-admin';
import { Banner } from '../../../components/Banner';
import { Skeleton } from '../../../components/Skeleton';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { cadenceText, day, named, rs } from '../../suppliers/format';
import { PeriodPick, usePeriod } from '../../suppliers/PeriodPick';
import { Balance, LineDetail, pairOf, StatementTable } from '../../suppliers/Statement';
import '../../suppliers/styles';
import { useCloudDown } from '../cloud';
import { errorText } from '../form';
import { Page } from '../Shell';
import { asOfText, BranchPick, Freshness, weOwe } from './parts';
import { SupplierDialog } from './SupplierDialog';

// 14 v0.3 P-31 – P-33 (pictures 45, 46): the owner app's suppliers of one branch: whom we owe, a supplier's page (read
// only) and what lowered a debt without cash from the drawer. Every figure is the cloud's.

interface Props {
  api: CloudAdmin;
  branchId: string;
  branchIds: readonly string[];
  onBranch: (branchId: string) => void;
}

/** the newest read wins; a failed one keeps what stands and says so. `fresh`: it is what is asked for now, not the period or branch before */
function useRead<T>(api: CloudAdmin, read: () => Promise<CloudResult<T>>): { data: T | null; error: string | null; fresh: boolean; reload: () => void } {
  const [state, setState] = useState<{ data: T | null; of: unknown; error: string | null }>({ data: null, of: null, error: null });
  const latest = useRef(0);
  const reload = useCallback(() => {
    const mine = ++latest.current;
    void read().then((r) => {
      if (mine === latest.current) setState((s) => (r.ok ? { data: r.data, of: read, error: null } : { ...s, error: errorText(r.error) }));
    });
  }, [read]);
  useEffect(() => {
    reload();
    return () => {
      latest.current++;
    };
  }, [reload]);
  // P7-21: the internet is back: what could not be read is read again, nobody has to leave the page for it
  const down = useCloudDown(api);
  const missed = useRef(false);
  useEffect(() => {
    if (down) missed.current = true;
    else if (missed.current) {
      missed.current = false;
      reload();
    }
  }, [down, reload]);
  return { data: state.data, error: state.error, fresh: state.of === read, reload };
}

const clock = (ms: number): string => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(ms);
/** before the first answer the cloud's day is not known: this device's */
const localToday = (): string => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const rank = (s: OwnerSupplierRow): number => (s.active || s.balance_minor !== 0 ? 0 : 1);
const listed = (rows: readonly OwnerSupplierRow[]): OwnerSupplierRow[] => [...rows].sort((a, b) => rank(a) - rank(b) || b.balance_minor - a.balance_minor || a.name.localeCompare(b.name));

export function OwnerSuppliers({ api, branchId, branchIds, onBranch }: Props) {
  const read = useCallback(() => api.getSuppliers(branchId), [api, branchId]);
  const { data: got, error, fresh, reload } = useRead<OwnerSuppliersData>(api, read);
  const data = fresh ? got : null;
  const [editing, setEditing] = useState<OwnerSupplierRow | 'new' | null>(null);
  const down = useCloudDown(api);
  const rows = data === null ? [] : listed(data.suppliers);
  return (
    <Page api={api} title={t('kh.title')}>
      {error !== null && <Banner tone="danger" text={error} />}
      <div className="kh">
        <BranchPick branchId={branchId} branchIds={branchIds} onBranch={onBranch} />
        {data === null ? (
          error === null && <Skeleton lines={5} />
        ) : (
          <>
            <Freshness data={data} />
            <section className="kh-card" data-part="total">
              <p className="kh-sub">{weOwe(data.as_of)}</p>
              <div className="kh-big">{rs(data.total_owed_minor)}</div>
              {data.to_follow > 0 && <p className="kh-sub">{data.to_follow === 1 ? t('kh.to_follow_one') : fill(t('kh.to_follow'), { n: String(data.to_follow) })}</p>}
              {data.total_advance_minor > 0 && <p className="kh-grn">{fill(t('kh.they_have'), { amount: rs(data.total_advance_minor) })}</p>}
            </section>
            <section className="kh-card" data-part="list">
              <div className="kh-row">
                <h2>{t('kh.title')}</h2>
                <button type="button" className="pos-btn pos-btn--primary" disabled={down} onClick={() => setEditing('new')}>
                  + {t('kh.new_supplier')}
                </button>
              </div>
              {rows.length === 0 && <p className="kh-sub">{t('kh.owner.none')}</p>}
              {rows.map((s) => (
                <div key={s.supplier_id} className={`kh-li${s.active ? '' : ' is-off'}`} data-supplier={s.supplier_id}>
                  <span>
                    <b>
                      <bdi>{s.name}</bdi>
                    </b>
                    <br />
                    {s.cadence !== null && <span className="kh-sub">{cadenceText(s)}</span>} {s.late_bills > 0 && <span className="kh-red kh-own">{t('kh.late')}</span>}
                    {s.same_name && <small className="kh-wrn"> {t('kh.owner.same_name')}</small>}
                    {!s.active && <small className="kh-sub kh-under">{t('kh.owner.off')}</small>}
                  </span>
                  <span className="kh-li__e">
                    <Balance minor={s.balance_minor} strong />
                    <a className="pos-btn" href={`#/suppliers/${encodeURIComponent(s.supplier_id)}`} aria-label={fill(t('kh.owner.open_name'), { name: s.name })}>
                      {t('kh.open')}
                    </a>
                  </span>
                </div>
              ))}
              {rows
                .filter((s) => s.cadence === null && s.active)
                .map((s) => (
                  <div key={s.supplier_id} className="kh-note" data-incomplete={s.supplier_id}>
                    <p>
                      <b>
                        <bdi>{s.name}</bdi>
                      </b>
                      {t('kh.owner.at_door')}
                    </p>
                    <div className="kh-btns">
                      <button type="button" className="pos-btn" disabled={down} onClick={() => setEditing(s)}>
                        {t('kh.owner.complete')}
                      </button>
                    </div>
                  </div>
                ))}
            </section>
            <a className="kh-card kh-row kh-link" href="#/suppliers/lowered">
              <b>{t('kh.lowered.title')}</b>
              <span className="pos-btn">{t('kh.open')}</span>
            </a>
          </>
        )}
      </div>
      {editing !== null && (
        <SupplierDialog
          api={api}
          branchId={branchId}
          supplier={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </Page>
  );
}

export function OwnerStatement({ api, branchId, supplierId }: Pick<Props, 'api' | 'branchId'> & { supplierId: string }) {
  const [today, setToday] = useState<string>();
  const [period, setPeriod] = usePeriod(localToday(), today);
  const { from, to } = period;
  const read = useCallback(() => api.getSupplierStatement({ branch_id: branchId, supplier_id: supplierId, from, to }), [api, branchId, supplierId, from, to]);
  const { data: got, error, fresh, reload } = useRead<OwnerStatementData>(api, read);
  const data = got?.supplier.supplier_id === supplierId ? got : null;
  useEffect(() => setToday(got?.today), [got?.today]);
  const [line, setLine] = useState<SupplierLineWire | null>(null);
  const [editing, setEditing] = useState(false);
  const down = useCloudDown(api);
  const pair = data === null || line === null ? undefined : pairOf(data.rows, line);
  const oldest = data?.bills.find((b) => b.open_minor > 0) ?? null;
  return (
    <Page api={api} title={data === null ? t('kh.title') : named(data.supplier.name)}>
      {error !== null && <Banner tone="danger" text={error} />}
      <div className="kh">
        <div className="kh-btns">
          {line === null ? (
            <a className="pos-btn" href="#/suppliers">
              {t('kh.all')}
            </a>
          ) : (
            <button type="button" className="pos-btn" onClick={() => setLine(null)}>
              {t('kh.back_to_page')}
            </button>
          )}
        </div>
        {data === null ? (
          error === null && <Skeleton lines={6} />
        ) : line !== null ? (
          <LineDetail line={line} pair={pair} at={clock}>
            {pair !== undefined && (
              <div className="kh-btns is-fill">
                <button type="button" className="pos-btn" onClick={() => setLine(pair)}>
                  {t(line.undone ? 'kh.open_undo' : 'kh.open_undone')}
                </button>
              </div>
            )}
          </LineDetail>
        ) : (
          <>
            <Freshness data={data} />
            <section className="kh-card">
              <div className="kh-row">
                <div>
                  <p className="kh-sub">{weOwe(data.as_of, data.balance_minor < 0)}</p>
                  <div className="kh-big">
                    <Balance minor={data.balance_minor} strong />
                  </div>
                  <p className="kh-sub">{cadenceText(data.supplier)}</p>
                  {oldest !== null && <p className="kh-sub">{fill(t('kh.oldest'), { day: day(oldest.date) })}</p>}
                </div>
                <button type="button" className="pos-btn" disabled={down} onClick={() => setEditing(true)}>
                  {t('owner.common.edit')}
                </button>
              </div>
            </section>
            <section className="kh-card">
              <PeriodPick value={period} today={data.today} onChange={setPeriod} />
              {!fresh ? error === null && <Skeleton lines={4} /> : <StatementTable data={data} onOpen={setLine} />}
              {fresh && data.rows.length === 0 && <p className="kh-sub">{t('kh.no_rows')}</p>}
            </section>
          </>
        )}
      </div>
      {editing && data !== null && (
        <SupplierDialog
          api={api}
          branchId={branchId}
          supplier={data.supplier}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
        />
      )}
    </Page>
  );
}

export function OwnerLowered({ api, branchId, branchIds, onBranch }: Props) {
  const [today, setToday] = useState<string>();
  const [period, setPeriod] = usePeriod(localToday(), today);
  const { from, to } = period;
  const read = useCallback(() => api.getSuppliersLowered({ branch_id: branchId, from, to }), [api, branchId, from, to]);
  const { data, error, fresh } = useRead<OwnerLoweredData>(api, read);
  useEffect(() => setToday(data?.today), [data?.today]);
  return (
    <Page api={api} title={t('kh.lowered.title')}>
      {error !== null && <Banner tone="danger" text={error} />}
      <div className="kh">
        <div className="kh-btns">
          <a className="pos-btn" href="#/suppliers">
            {t('kh.all')}
          </a>
        </div>
        <BranchPick branchId={branchId} branchIds={branchIds} onBranch={onBranch} />
        {data === null ? (
          error === null && <Skeleton lines={5} />
        ) : (
          <>
            <Freshness data={data} />
            <section className="kh-card">
              <PeriodPick value={period} today={data.today} onChange={setPeriod} />
              {!fresh && error === null && <Skeleton lines={4} />}
              {fresh && data.as_of !== null && <p className="kh-sub">{fill(t('kh.owner.as_of'), { t: asOfText(data.as_of) })}</p>}
              {fresh && data.rows.length === 0 && <p className="kh-sub">{t('kh.no_rows')}</p>}
              {(fresh ? data.rows : []).map((r) => (
                <div key={r.line_id} className="kh-li" data-lowered={r.what}>
                  <span>
                    <b>{t(`kh.lowered.${r.what}`)}</b> · <bdi>{r.supplier_name}</bdi>
                    {r.undone && <b className="kh-wrn"> ({t('kh.undone')})</b>}
                    <br />
                    <span className="kh-sub">
                      {day(r.written_on)}
                      {r.by_name !== null && `${t('kh.comma')}${named(r.by_name)}`}
                      {r.note !== null && `: ${named(r.note)}`}
                      {r.date !== r.written_on && ` (${fill(t('kh.lowered.about'), { day: day(r.date) })})`}
                    </span>
                  </span>
                  <b className="kh-nw">{rs(r.amount_minor)}</b>
                </div>
              ))}
            </section>
          </>
        )}
      </div>
    </Page>
  );
}
