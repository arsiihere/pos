import type { CustomerCard } from '@pos/domain';
import type { SnapshotDelivery } from '@pos/events';
import { t, type MessageKey } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { Ico } from '../../../../alerts/ui';
import { waitingForText } from '../../../../alerts/waiting-for';
import { MONEY_DIR, money } from '../../money';
import { phoneBad } from '../../order-screen/contact';
import { ADDRESS_MAX, chargeOf, deliveryMissing, LANDMARK_MAX, minOrderShortOf, NOTE_MAX, payFirstOf, type CartAddress, type CartDelivery } from '../shared/intake-model';

// ⚠️ 12 v1.4 §8 "Delivery — New order" (task 11; frames OrderNew, OrderRegular, OrderNewCustomer, OrderPayFirst,
// OrderPermitWait, OrderMasked; docs/design/handoff/12/GAPS-call.md rows marked exists / client-only): the delivery part
// of the generic order screen's cart — phone → 13 card (masked on the hub below `branch`), saved-address picker or New
// (area, address, landmark, Save for next time), COD pre-selected / Pay first, a blacklisted number pays first unless a
// manager allows cash once (#7 permit), note, the charge preview (CR rules) and the area's minimum. No data of its own:
// the screen passes the card and the permit actions (useDeliveryIntake). Left out until 12 v1.5 rules them (GAPS-call):
// the orders count, the read-back line, "they'll give", area nicknames, "longer than usual", the open-delivery banner.

export type CardState = { kind: 'none' } | { kind: 'looking' } | { kind: 'failed' } | { kind: 'new' } | { kind: 'card'; card: CustomerCard };

export interface DeliveryPanelProps {
  value: CartDelivery;
  cfg: SnapshotDelivery;
  card: CardState;
  /** the items' total (the charge is over the other lines, CR-6) */
  items_minor: number;
  utcOffsetMs: number;
  dateText(ms: number): string;
  disabled: boolean;
  /** the cashier may not see the address texts (V-1): a saved one can still be picked */
  onChange(next: CartDelivery): void;
  /** #7: ask a manager to allow cash for this customer (absent: no take-order / offline) */
  onAskCash?: (() => void) | undefined;
  /** 01d WithdrawRequest of my pending permit */
  onTakeBack?: (() => void) | undefined;
}

const LABELS = ['home', 'office', 'other'] as const;
const MISSING_KEY: Record<NonNullable<ReturnType<typeof deliveryMissing>>, MessageKey> = { phone: 'dl.missing.phone', area: 'dl.missing.area', address: 'dl.missing.address' };

export function DeliveryPanel(p: DeliveryPanelProps) {
  const d = p.value;
  const set = (patch: Partial<CartDelivery>) => p.onChange({ ...d, ...patch });
  const card = p.card.kind === 'card' ? p.card.card : null;
  const blacklisted = card?.blacklist.blacklisted === true;
  const payFirst = payFirstOf(d, blacklisted);
  const areas = p.cfg.areas.filter((a) => a.is_active).sort((a, b) => a.sort - b.sort);
  const areaName = (id: string | null | undefined) => p.cfg.areas.find((a) => a.area_id === id)?.name ?? null;
  const charge = chargeOf(p.cfg, d.area_id, p.items_minor);
  const short = minOrderShortOf(p.cfg, d.area_id, p.items_minor);
  const missing = deliveryMissing(d);
  const typing = d.address?.kind === 'new' ? d.address : null;
  const setAddress = (a: CartAddress | undefined) => {
    const { address: _drop, ...rest } = d;
    void _drop;
    p.onChange(a === undefined ? rest : { ...rest, address: a });
  };
  const pickSaved = (address_id: string, area_id: string | null) => {
    // the saved address's area, when it is still on the list (else the cashier chooses one)
    const area = areas.find((a) => a.area_id === area_id)?.area_id;
    const { area_id: _a, ...rest } = d;
    void _a;
    p.onChange({ ...rest, address: { kind: 'saved', address_id }, ...(area === undefined ? {} : { area_id: area }) });
  };
  const blacklistWhy = card === null ? '' : card.blacklist.entries.map((e) => `${t(`dl.reason.${e.reason}` as MessageKey)} ${p.dateText(e.at)}`).join(' · ');
  return (
    <div className="dl-intake" data-delivery-panel="">
      {d.phone === undefined && <p className="muted">{t('dl.ask_who')}</p>}
      <div className="cust duo">
        <label className="fld">
          <span className="fld__l">{t('dl.phone')}</span>
          <input
            className={phoneBad(d.phone) ? 'inp err num' : 'inp num'}
            name="delivery_phone"
            dir="ltr"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            placeholder="+92 3xx xxxxxxx"
            value={d.phone ?? ''}
            disabled={p.disabled}
            aria-invalid={phoneBad(d.phone)}
            onChange={(e) => {
              const { phone: _p, permit: _x, address: _ad, ...rest } = d;
              void _p;
              void _x;
              void _ad;
              // a new number is a new caller: their permit and saved address go with the old one
              p.onChange(e.target.value === '' ? rest : { ...rest, phone: e.target.value });
            }}
          />
          {phoneBad(d.phone) && (
            <span className="fld__e" role="alert">
              <Ico name="warn" />
              {t('c.phone_err')}
            </span>
          )}
        </label>
        {card?.name !== null && card?.name !== undefined ? (
          <div className="fld" data-customer-name="">
            <span className="fld__l">{t('c.name')}</span>
            <b dir="auto">{card.name}</b>
          </div>
        ) : (
          <label className="fld">
            <span className="fld__l">{t('dl.name')}</span>
            <input className="inp" name="delivery_name" dir="auto" autoComplete="off" maxLength={40} value={d.customer_name ?? ''} disabled={p.disabled} onChange={(e) => set({ customer_name: e.target.value })} />
          </label>
        )}
      </div>
      {p.card.kind === 'looking' && <p className="muted">{t('dl.looking')}</p>}
      {p.card.kind === 'failed' && <p className="muted">{t('dl.lookup_failed')}</p>}
      {p.card.kind === 'new' && <p className="muted" data-new-number="">{t('dl.new_customer')}</p>}

      {blacklisted && (
        <div className="tk-banner tk-banner--warn" role="status" data-pay-first="">
          <b>{t('dl.pay_first')}</b>
          <span dir="auto">{fill(t('dl.pay_first_why'), { reasons: blacklistWhy })}</span>
          {d.permit === undefined || d.permit.state === 'gone' ? (
            p.onAskCash !== undefined && (
              <button type="button" className="btn" disabled={p.disabled} onClick={p.onAskCash}>
                {t('dl.ask_cash')}
              </button>
            )
          ) : d.permit.state === 'pending' ? (
            <div data-permit="pending">
              <b>{fill(t('dl.waiting'), { who: waitingForText(d.permit.waiting_for) })}</b>
              <small>{t('dl.keep_taking')}</small>
              {p.onTakeBack !== undefined && (
                <button type="button" className="btn" disabled={p.disabled} onClick={p.onTakeBack}>
                  {t('dl.take_back')}
                </button>
              )}
            </div>
          ) : d.permit.state === 'approved' ? (
            <span data-permit="approved">{t('dl.cash_allowed')}</span>
          ) : (
            <span data-permit="rejected">{t('dl.cash_refused')}</span>
          )}
        </div>
      )}

      <fieldset className="fld" data-deliver-to="">
        <legend className="fld__l">{t('dl.deliver_to')}</legend>
        {card !== null &&
          card.addresses.map((a) => (
            <label key={a.address_id} className="tk-opt">
              <input type="radio" name="delivery_address" checked={d.address?.kind === 'saved' && d.address.address_id === a.address_id} disabled={p.disabled} onChange={() => pickSaved(a.address_id, a.area_id)} />
              <span>
                <b dir="auto">{a.area_name ?? areaName(a.area_id) ?? ''}</b> <span dir="auto">{a.address_text}</span>
                <small className="muted"> · {fill(t('dl.last_used'), { date: p.dateText(a.last_used_at) })}</small>
              </span>
            </label>
          ))}
        {card !== null && card.addresses.length > 0 && !card.contact_visible && <small className="muted">{t('dl.masked_hint')}</small>}
        <label className="tk-opt">
          <input type="radio" name="delivery_address" checked={typing !== null} disabled={p.disabled} onChange={() => setAddress({ kind: 'new', text: '', save: true })} />
          <span>{t('dl.new_address')}</span>
        </label>
      </fieldset>

      {(typing !== null || (d.address?.kind === 'saved' && d.area_id === undefined)) && (
        <label className="fld">
          <span className="fld__l">{t('dl.area')}</span>
          <select className="inp" name="delivery_area" value={d.area_id ?? ''} disabled={p.disabled} onChange={(e) => set({ area_id: e.target.value })}>
            <option value="" disabled>
              {t('dl.area_pick')}
            </option>
            {areas.map((a) => (
              <option key={a.area_id} value={a.area_id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {typing !== null && (
        <>
          <label className="fld">
            <span className="fld__l">{t('dl.address')}</span>
            <input
              className="inp"
              name="delivery_address_text"
              dir="ltr"
              autoComplete="off"
              maxLength={ADDRESS_MAX}
              placeholder={t('dl.address_ph')}
              value={typing.text}
              disabled={p.disabled}
              onChange={(e) => setAddress({ ...typing, text: e.target.value })}
            />
          </label>
          <label className="fld">
            <span className="fld__l">{t('dl.landmark')}</span>
            <input className="inp" name="delivery_landmark" dir="ltr" autoComplete="off" maxLength={LANDMARK_MAX} value={typing.landmark ?? ''} disabled={p.disabled} onChange={(e) => setAddress({ ...typing, landmark: e.target.value })} />
          </label>
          <div className="seg" role="group" aria-label={t('dl.address')}>
            {LABELS.map((l) => (
              <button key={l} type="button" className="btn" aria-pressed={(typing.label ?? 'home') === l} disabled={p.disabled} onClick={() => setAddress({ ...typing, label: l })}>
                {t(`dl.label.${l}`)}
              </button>
            ))}
          </div>
          <label className="tk-opt">
            <input type="checkbox" name="delivery_save" checked={typing.save} disabled={p.disabled} onChange={(e) => setAddress({ ...typing, save: e.target.checked })} />
            <span>{t('dl.save_address')}</span>
          </label>
        </>
      )}

      <div className="seg" role="group" aria-label={t('dl.pay')} data-pay-plan="">
        <button type="button" className="btn" aria-pressed={d.pay_plan === 'cod' && !payFirst} disabled={p.disabled || payFirst} onClick={() => set({ pay_plan: 'cod' })}>
          {t('dl.cod')}
        </button>
        <button type="button" className="btn" aria-pressed={d.pay_plan === 'prepaid' || payFirst} disabled={p.disabled} onClick={() => set({ pay_plan: 'prepaid' })}>
          {t('dl.prepaid')}
        </button>
      </div>

      <label className="fld">
        <span className="fld__l">{t('dl.note')}</span>
        <input className="inp" name="delivery_note" dir="auto" autoComplete="off" maxLength={NOTE_MAX} value={d.note ?? ''} disabled={p.disabled} onChange={(e) => set({ note: e.target.value })} />
      </label>

      {charge !== null && (
        <div className="tk-row" data-delivery-charge="">
          <span>{t('dl.charge')}</span>
          <b className="num" dir={MONEY_DIR}>
            {charge === 0 ? t('dl.charge_free') : money(charge)}
          </b>
        </div>
      )}
      {short !== null && (
        <span className="fld__e" role="status" data-min-order="">
          <Ico name="warn" />
          {fill(t('dl.min_order'), { area: areaName(d.area_id) ?? '', min: money(short + p.items_minor), short: money(short) })}
        </span>
      )}
      {missing !== null && (
        <small className="muted" data-delivery-missing={missing}>
          {t(MISSING_KEY[missing])}
        </small>
      )}
    </div>
  );
}
