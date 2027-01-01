import { useEffect, useState } from 'react';
import type { HubError, HubResult } from '../../../api/hub-admin';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { withShortDate } from '../../../i18n/token-label';
import type { DoorToVerify, VerifyCharge } from '../../billing/contracts';
import { needOf, type DoorPayment } from '../../staff/orders/delivery/cash/door-list-model';
import { isMuch, MoreThanOrder, selectsAll } from '../../staff/orders/delivery/cash/DoorSheets';
import { DoorPicture } from '../../staff/orders/delivery/cash/DoorPicture';
import type { ToVerifyRow } from '../data/types';
import { minorOf, money } from '../format';
import { dt } from '../i18n';
import { Ico, Money, off } from '../parts';
import { idName } from '../Rail';
import { errText } from './parts';
import { pictureDue, usePictureDue } from '../../staff/orders/delivery/cash/use-picture-due';
import type { DoorVerifyPayload } from './verify-answer';

// 12r v0.10 §3.7 DP-12, DP-12b (12r-plan 4.6; frame DoorVerify): the manager's answer on a payment made at the door. Received ·
// Received under another number (this order's other payment, or a number typed) · Not received, and then who carries it: the
// rider (the order's cash price), the cashier (short on her shift) or the restaurant (a loss). Any answer can be corrected.

type Said = 'verified' | 'other' | 'not_received';
/** a safety stop on the pages read for the order's other payment */
const MAX_PAGES = 5;

export function DoorVerify(p: {
  row: ToVerifyRow & { door: DoorToVerify };
  wallet: string;
  online: boolean;
  doorPayments?: (cursor: string | null) => Promise<HubResult<{ data: { payments: DoorPayment[] }; next_cursor: string | null }>>;
  /** 12r QA R-79: its picture is still on the rider's phone: read the row again */
  onAgain(): void;
  onCancel(): void;
  /** null = saved */
  onSave(payload: DoorVerifyPayload): Promise<HubError | null>;
}) {
  const { row } = p;
  const { door } = row;
  usePictureDue(pictureDue(door), p.onAgain);
  const [said, setSaid] = useState<Said>('not_received');
  const [charge, setCharge] = useState<VerifyCharge | null>(row.state === 'not_received' ? door.charge : null);
  const [others, setOthers] = useState<DoorPayment[]>([]);
  const [pick, setPick] = useState<string | null>(null);
  const [number, setNumber] = useState('');
  const [amount, setAmount] = useState('');
  const [picture, setPicture] = useState(false);
  /** the money is of another trip: did this trip's rider take cash? */
  const [cash, setCash] = useState<'ask' | 'no' | 'yes' | null>(null);
  /** 12r QA R-76: more than double the price is asked once, as at the settle and at the return */
  const [much, setMuch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { doorPayments } = p;
  const looking = said === 'other';
  useEffect(() => {
    if (!looking || doorPayments === undefined) return;
    let live = true;
    void (async () => {
      const all: DoorPayment[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < MAX_PAGES; i++) {
        const r = await doorPayments(cursor);
        if (!live || !r.ok) break;
        all.push(...r.data.data.payments);
        cursor = r.data.next_cursor;
        if (cursor === null) break;
      }
      if (live) setOthers(all.filter((x) => x.order_id === door.order_id && x.door_payment_id !== door.door_payment_id && needOf(x) === 'return'));
    })();
    return () => {
      live = false;
    };
    // `doorPayments` is a new wrapper on every render; the order is what is read
  }, [looking, door.order_id, door.door_payment_id]);

  const back = door.given_back_minor;
  // 12-Q70: all that is gone, with its two parts
  const gone = row.amount_minor + back;
  const loss = (label: string) => (back > 0 ? `${label}. ${fill(t('dpay.ver.loss_parts'), { amount: money(row.amount_minor), back: money(back) })}` : label);
  const rider = door.rider_name ?? t('answer.short_rider');
  const seen_minor = minorOf(Number(amount === '' ? 0 : amount));
  const same = row.state === said || (row.state === 'not_received' && said === 'not_received' && charge === door.charge);
  const complete = said === 'verified' ? !same : said === 'other' ? number.trim() !== '' && seen_minor > 0 && cash !== 'ask' && cash !== 'yes' && !much : charge !== null && !(row.state === 'not_received' && charge === door.charge);
  const can = complete && !busy && p.online;
  const save = async (took?: 'no' | 'much') => {
    if (busy || !p.online || (took === undefined && !can)) return;
    if (took === undefined && cash === null && said === 'other' && isMuch(seen_minor, row.amount_minor)) return setMuch(true);
    setMuch(false);
    setBusy(true);
    setErr(null);
    const noCash = took === 'no' || cash === 'no';
    const e = await p.onSave(
      said === 'verified'
        ? { payment_id: row.payment_id, outcome: 'verified' }
        : said === 'other'
          ? { payment_id: row.payment_id, outcome: 'verified', found: { reference: number.trim(), seen_minor, ...(pick === null ? {} : { door_payment_id: pick }), ...(noCash ? { rider_took_cash: false as const } : {}) } }
          : { payment_id: row.payment_id, outcome: 'not_received', reason_code: 'not_in_account', charge: charge! },
    );
    if (e === null) return;
    setBusy(false);
    const d = e.kind === 'api' ? e.details : {};
    if (e.kind === 'api' && e.code === 'PAYMENT_NOT_VERIFIABLE' && d['reason'] === 'rider_said_cash' && !noCash) return setCash('ask');
    if (e.kind === 'api' && e.code === 'PAYMENT_NOT_VERIFIABLE' && d['reason'] === 'number_used' && typeof d['identifier'] === 'string') return setErr(fill(t('dpay.err.used'), { d: withShortDate(d['identifier']) }));
    setErr(e.kind === 'api' && d['reason'] === 'own_payment' ? t('errors.PERMISSION_DENIED.own_payment') : errText(e));
  };
  const tab = (id: Said, icon: 'check' | 'search' | 'x', text: string) => (
    <button type="button" className={`tk-btn${said === id ? ' tk-btn--primary' : ''}`} data-door-say={id} aria-pressed={said === id} onClick={() => (setSaid(id), setErr(null), setCash(null), setMuch(false))}>
      <Ico n={icon} />
      {text}
    </button>
  );
  const carry = (id: VerifyCharge, icon: 'bike' | 'cash' | 'shield', name: string, sub: string, minor: number | null) => (
    <button type="button" className={charge === id ? 'is-sel' : ''} data-door-charge={id} aria-pressed={charge === id} onClick={() => setCharge(id)}>
      <Ico n={icon} />
      <span>
        <b>{name}</b>
        <small>{sub}</small>
      </span>
      {minor !== null && <Money m={minor} />}
    </button>
  );
  const choose = (x: DoorPayment) => {
    setPick(pick === x.door_payment_id ? null : x.door_payment_id);
    setNumber(x.reference ?? '');
    setAmount(String((x.seen_minor ?? x.shown_minor) / minorOf(1)));
    setCash(null);
    setMuch(false);
  };
  return (
    <>
      <div className="tk-scrim" onClick={p.onCancel} />
      <div className="tk-dlg dk-u3-dlg680 dl-ver" role="dialog" aria-modal="true" aria-labelledby="dl-ver-t" data-door-verify={row.payment_id}>
        <div>
          <h2 id="dl-ver-t">{fill(t('dpay.ver.t'), { d: idName(row.identifier), mode: p.wallet, amount: money(row.amount_minor) })}</h2>
          <p>
            {fill(t('dpay.ver.by'), { name: row.taken_by_name ?? '—', rider })}
            {row.reference !== null && (
              <>
                {' '}
                <bdi dir="ltr">{row.reference}</bdi>
              </>
            )}
          </p>
        </div>
        {door.has_photo && (
          <button type="button" className="tk-btn" data-door-act="picture" aria-expanded={picture} onClick={() => setPicture((x) => !x)}>
            {t('ds.door.see')}
          </button>
        )}
        {door.photo_due === true && <small data-door-picture-due="">{t('ds.pic.due')}</small>}
        {picture && <DoorPicture id={door.door_payment_id} has />}
        <div className="dl-ask">
          {tab('verified', 'check', t('dpay.ver.received'))}
          {tab('other', 'search', t('dpay.ver.other'))}
          {tab('not_received', 'x', t('dpay.ver.not'))}
        </div>
        {said === 'not_received' && (
          <>
            {back > 0 && <p data-door-given-back="">{fill(t('dpay.ver.given_back'), { amount: money(back), customer: door.customer_name ?? t('dpay.customer') })}</p>}
            <b>{t('dpay.ver.who')}</b>
            <div className="dl-extra">
              {carry('rider', 'bike', rider, back > 0 && door.rider_owes_minor !== null ? fill(t('dpay.ver.rider_owes_back'), { price: money(door.rider_owes_minor - back), amount: money(back) }) : t('dpay.ver.rider_owes'), door.rider_owes_minor)}
              {carry('cashier', 'cash', row.taken_by_name ?? t('dpay.ver.cashier'), loss(t(row.shift_closed === true ? 'dpay.ver.cashier_after' : 'dpay.ver.cashier_short')), gone)}
              {carry('restaurant', 'shield', t('dpay.ver.restaurant'), loss(t('dpay.ver.loss')), gone)}
            </div>
          </>
        )}
        {said === 'other' && (
          <>
            {others.length > 0 && (
              <div className="dl-extra">
                {others.map((x) => (
                  <button key={x.door_payment_id} type="button" className={pick === x.door_payment_id ? 'is-sel' : ''} aria-pressed={pick === x.door_payment_id} data-door-other={x.door_payment_id} onClick={() => choose(x)}>
                    <Ico n="phone" />
                    <span>
                      <b>{t('dpay.ver.other_payment')}</b>
                      <small>{fill(t('dpay.ver.rider'), { name: x.rider.name })}</small>
                    </span>
                    <Money m={x.seen_minor ?? x.shown_minor} />
                  </button>
                ))}
              </div>
            )}
            <label className="tk-field">
              <span>{t('ds.chk.number')}</span>
              <input className="tk-input" dir="ltr" maxLength={40} data-door-ref="" value={number} onChange={(e) => (setNumber(e.currentTarget.value), setCash(null))} />
            </label>
            <label className="tk-field">
              <span>{t('ds.chk.amount')}</span>
              <input className="tk-input" dir="ltr" inputMode="decimal" data-door-seen="" value={amount} {...selectsAll} onChange={(e) => (setAmount(/^\d{0,7}(\.\d{0,2})?/.exec(e.currentTarget.value.replace(/[^0-9.]/g, ''))![0]), setMuch(false))} />
            </label>
            <MoreThanOrder seen_minor={seen_minor} price_minor={row.amount_minor} />
            {much && (
              <div className="dl-ask" data-door-much="">
                <b>{fill(t('dpay.much'), { seen: money(seen_minor), price: money(row.amount_minor) })}</b>
                <button type="button" className="tk-btn" data-door-much-fix="" onClick={() => setMuch(false)}>
                  {t('dpay.much.fix')}
                </button>
                <button type="button" className="tk-btn" data-door-much-yes="" onClick={() => void save('much')}>
                  {t('dpay.much.yes')}
                </button>
              </div>
            )}
            {cash !== null && cash !== 'no' && (
              <div className="dl-ask" data-door-cash="">
                <b>{fill(t('ds.door.cash_q'), { name: rider, d: idName(row.identifier) })}</b>
                <button type="button" className="tk-btn" data-door-cash-no="" onClick={() => (setCash('no'), void save('no'))}>
                  {t('ds.door.cash_no')}
                </button>
                <button type="button" className="tk-btn" data-door-cash-yes="" aria-pressed={cash === 'yes'} onClick={() => setCash('yes')}>
                  {t('ds.door.cash_yes')}
                </button>
                {cash === 'yes' && <small>{fill(t('dpay.ver.took_cash'), { name: rider })}</small>}
              </div>
            )}
          </>
        )}
        {err !== null && (
          <div className="tk-banner tk-banner--warn" role="alert">
            {err}
          </div>
        )}
        <p>{t('dpay.ver.later')}</p>
        <div className="tk-dlg__acts">
          <button type="button" className="tk-btn tk-btn--lg" onClick={p.onCancel}>
            {dt('common.back')}
          </button>
          <button type="button" className="tk-btn tk-btn--lg tk-btn--ok" data-door-save="" {...off(!can)} onClick={() => void save()}>
            <Ico n="check" />
            {t('ds.ex.save')}
          </button>
        </div>
      </div>
    </>
  );
}
