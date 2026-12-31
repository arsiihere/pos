import type { CustomerCard } from '@pos/domain';
import type { SnapshotDelivery } from '@pos/events';
import { t, type MessageKey } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { carriedTag } from '../../../../../i18n/token-label';
import { Ico } from '../../../../alerts/ui';
import { waitingForText } from '../../../../alerts/waiting-for';
import { MONEY_DIR, money } from '../../money';
import { phoneBad } from '../../order-screen/contact';
import { DELIVERY_SLOW_KITCHEN_MS_DEFAULT } from '@pos/events';
import { useEffect, useState } from 'react';
import '../../../../../../../../packages/ui-kit/components/staff-12-delivery-intake.css';
import { ADDRESS_MAX, areaMatches, changeToBring, chargeOf, deliveryMissing, LANDMARK_MAX, longerThanUsual, minOrderShortOf, NOTE_MAX, notPrintable, openDeliveryAction, payFirstOf, readBackOf, tenderPresets, tenderProblem, type CartAddress, type CartDelivery } from '../shared/intake-model';

// ⚠️ 12 v1.4 §8 "Delivery — New order" (task 11; frames OrderNew, OrderRegular, OrderNewCustomer, OrderPayFirst,
// OrderPermitWait, OrderMasked; docs/design/handoff/12/GAPS-call.md rows marked exists / client-only): the delivery part
// of the generic order screen's cart — phone → 13 card (masked on the hub below `branch`), saved-address picker or New
// (area, address, landmark, Save for next time), COD pre-selected / Pay first, a blacklisted number pays first unless a
// manager allows cash once (#7 permit), note, the charge preview (CR rules) and the area's minimum. No data of its own:
// the screen passes the card and the permit actions (useDeliveryIntake).
// ⚠️ 12 v1.5 §8 (task 11b): the order count and the open-delivery banner (DR-11; Add only while WAITING), "They'll give"
// with the change to bring (DR-3), area search by nickname (DR-4), English letters only (DR-10), "Longer than usual"
// (DR-14) and the read-back line. Repeat an old order (DR-12) is the order screen's PastOrders, under this panel.

/** ⚠️ 12 v1.5 DR-11 (13 v1.2 Q1): the card's order count and the caller's open deliveries (≤ 3). */
export interface OpenDelivery {
  order_id: string;
  token_label: string;
  state: string;
  rider_name?: string | undefined;
  dispatched_at?: number | undefined;
  promised_at: number;
}
export type DeliveryCard = CustomerCard & { orders_count?: number; open_deliveries?: OpenDelivery[] };

export type CardState = { kind: 'none' } | { kind: 'looking' } | { kind: 'failed' } | { kind: 'new' } | { kind: 'card'; card: DeliveryCard };

export interface DeliveryPanelProps {
  /** ⚠️ 12 DR-3 (02q QA P1-18): the cash due with tax (cart.ts `deliveryDue`); absent = items + charge */
  due_minor?: number | undefined;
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
  /** ⚠️ 12 v1.5 DR-11: add this order's items to the caller's waiting delivery (#1 `adds_to_order_id`) */
  onAddTo?: ((order_id: string) => void) | undefined;
  /** ⚠️ 12 v1.5 DR-14 + read-back: the promise's parts (kitchen from eta-preview, the area's ride, the door time) */
  promise?: { kitchen_ms: number | null; ride_ms: number; door_ms: number | null } | null | undefined;
  /** the order screen's rush (the Delivery screen's override) */
  rush?: boolean | undefined;
  timeText?: ((ms: number) => string) | undefined;
  /** ⚠️ 12 v1.6 §8 (QA, owner 2026-12-20; frames OrderRegular, OrderReadBack): on the kiosk the address part (Deliver
   *  to, the area, the house) is its own column beside the menu and the order part (caller, pay, read-back) sits in
   *  the cart; elsewhere both in the cart ('all') */
  part?: 'all' | 'address' | 'order' | undefined;
  /** ⚠️ 12 v1.6 §8 (QA item 8; DR-5 Q1 `paused_areas`): area id → paused until (ms); such an area can't be picked */
  paused?: ReadonlyMap<string, number> | undefined;
  /** ⚠️ 12 v1.6 §8 (QA item 2): the cart's lines for the read-back ("2× Naan") */
  lines?: ReadonlyArray<{ qty: number; name: string }> | undefined;
}

const LABELS = ['home', 'office', 'other'] as const;
/** 13 v1.2 DR-11: the card carries at most 3 open deliveries */
const OPEN_CAP = 3;
const MISSING_KEY: Record<NonNullable<ReturnType<typeof deliveryMissing>>, MessageKey> = { phone: 'dl.missing.phone', area: 'dl.missing.area', address: 'dl.missing.address' };

/** ⚠️ 12 v1.6 (QA) R3-12 (4), R3-07 (6): the area a saved address set goes when that address goes. */
function withoutSavedArea(rest: CartDelivery, was: CartDelivery): CartDelivery {
  if (was.address?.kind !== 'saved') return rest;
  const { area_id: _a, ...noArea } = rest;
  void _a;
  return noArea;
}


/** ⚠️ 12 v1.6 (QA R3-11 (3)): a left-to-right island inside a sentence of either direction (Unicode LRI … PDI) */
const ltr = (s: string) => `\u2066${s}\u2069`;
/** ⚠️ 12 v1.8 RB-1 (QA line B, M-5): each `ltr` piece of a read-back text in a span of its own, which never breaks over two rows */
const oneRow = (text: string) => text.split(/(\u2066[^\u2069]*\u2069)/).map((x, i) => (i % 2 === 1 ? <span key={i} className="tk-readback__one">{x}</span> : x));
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
  const [areaQ, setAreaQ] = useState('');
  const found = areaMatches(p.cfg.areas, areaQ);
  const due = p.due_minor ?? p.items_minor + (charge ?? 0);
  const tender = tenderProblem(d, due);
  const change = changeToBring(d.pays_with_minor, due);
  const badText = notPrintable(d);
  const timeOf = p.timeText ?? ((ms: number) => String(ms));
  const slow = longerThanUsual(p.promise?.kitchen_ms ?? null, p.cfg.slow_kitchen_ms ?? DELIVERY_SLOW_KITCHEN_MS_DEFAULT, p.rush === true);
  const saved = d.address?.kind === 'saved' ? (card?.addresses.find((a) => a.address_id === (d.address as { address_id: string }).address_id) ?? null) : null;
  const readBack =
    missing !== null
      ? null
      : readBackOf({
          name: card?.name ?? d.customer_name ?? null,
          area: areaName(d.area_id) ?? '',
          address: d.address?.kind === 'new' ? d.address.text : (saved?.address_text ?? null),
          landmark: d.address?.kind === 'new' ? (d.address.landmark ?? null) : (saved?.landmark ?? null),
          pay_plan: payFirst ? 'prepaid' : d.pay_plan,
          total_minor: due,
          door_ms: p.promise?.door_ms ?? null,
          note: d.note,
          lines: p.lines,
          charge_minor: charge,
          change_minor: tender === null ? change : null,
        });
  const NotPrintable = ({ field }: { field: NonNullable<typeof badText> }) =>
    badText !== field ? null : (
      <span className="fld__e" role="alert" data-not-printable={field}>
        <Ico name="warn" />
        {t('dl.v15.english_only')}
      </span>
    );
  const typing = d.address?.kind === 'new' ? d.address : null;
  const setAddress = (a: CartAddress | undefined) => {
    const { address: _drop, ...rest } = d;
    void _drop;
    // ⚠️ 12 v1.6 (QA) R3-07 (6): leaving a saved address for a new one leaves its area too (the cashier chooses)
    const base = a?.kind === 'new' ? withoutSavedArea(rest, d) : rest;
    p.onChange(a === undefined ? base : { ...base, address: a });
  };
  const pausedUntil = (area_id: string | null | undefined) => (area_id == null ? undefined : p.paused?.get(area_id));
  const pickSaved = (address_id: string, area_id: string | null) => {
    // the saved address's area, when it is still on the list and not paused (else the cashier chooses one)
    const area = pausedUntil(area_id) === undefined ? areas.find((a) => a.area_id === area_id)?.area_id : undefined;
    const { area_id: _a, ...rest } = d;
    void _a;
    p.onChange({ ...rest, address: { kind: 'saved', address_id }, ...(area === undefined ? {} : { area_id: area }) });
  };
  // ⚠️ 12 v1.6 §8 (QA item 3, owner 2026-12-20; 12 §8 "saved address or a new one": the saved address is picked and
  // the area comes from it): a known caller with saved addresses and none chosen yet gets the last used one picked
  const part0 = p.part ?? 'all';
  const firstSaved = card === null || d.address !== undefined ? null : ([...card.addresses].sort((a, b) => b.last_used_at - a.last_used_at)[0] ?? null);
  useEffect(() => {
    if (part0 === 'order' || firstSaved === null || p.disabled) return;
    pickSaved(firstSaved.address_id, firstSaved.area_id);
  }, [firstSaved?.address_id, part0]); // once per caller's card (the address it picks)
  const blacklistWhy = card === null ? '' : card.blacklist.entries.map((e) => `${t(`dl.reason.${e.reason}` as MessageKey)} ${p.dateText(e.at)}`).join(' · ');
  const part = part0;
  const showO = part !== 'address';
  const showA = part !== 'order';
  return (
    <div className={`dl-intake dl-intake--${part}`} data-delivery-panel={part === 'address' ? 'address' : ''}>
      {showO && <>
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
              const { phone: _p, permit: _x, address: _ad, ...kept } = d;
              void _p;
              void _x;
              void _ad;
              // a new number is a new caller: their permit and saved address go with the old one — ⚠️ 12 v1.6 (QA)
              // R3-12 (4): and the saved address's area (its charge line), never left behind
              const rest = withoutSavedArea(kept, d);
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
            <NotPrintable field="customer_name" />
          </label>
        )}
      </div>
      {p.card.kind === 'looking' && <p className="muted">{t('dl.looking')}</p>}
      {p.card.kind === 'failed' && <p className="muted">{t('dl.lookup_failed')}</p>}
      {p.card.kind === 'new' && <p className="muted" data-new-number="">{t('dl.new_customer')}</p>}
      {card?.orders_count !== undefined && card.orders_count > 0 && (
        <span className="tk-chip" data-orders-count="">
          {fill(t('dl.v15.orders_count'), { n: String(card.orders_count) })}
        </span>
      )}
      {/* ⚠️ 12 v1.6 (QA R3-14 (1)): the open deliveries scroll in their own box, so 3 banners never push the cart's lines
          out of the column */}
      {(card?.open_deliveries ?? []).length > 0 && (
        <div className="dl-open-list" data-open-list="">
          {(card?.open_deliveries ?? []).map((od) => (
        <div key={od.order_id} className="tk-banner tk-banner--info" role="status" data-open-delivery={od.order_id}>
          <b dir="ltr">{carriedTag(od.token_label) /* ⚠️ 12 v1.6 D-28 (R3-15) */}</b> {t('dl.v15.already_open')}
          <span>
            {od.rider_name !== undefined ? fill(t('dl.v15.with_rider'), { rider: od.rider_name }) : ''}
            {od.dispatched_at !== undefined ? ` · ${fill(t('dl.v15.left_at'), { time: timeOf(od.dispatched_at) })}` : ''}
            {` · ${fill(t('dl.v15.door_by'), { time: timeOf(od.promised_at) })}`}
          </span>
          {openDeliveryAction(od) === 'add' && p.onAddTo !== undefined && (
            <button type="button" className="btn" data-add-to={od.order_id} disabled={p.disabled} onClick={() => p.onAddTo?.(od.order_id)}>
              {fill(t('dl.v15.add_to'), { token: carriedTag(od.token_label) })}
            </button>
          )}
        </div>
          ))}
        </div>
      )}
      {/* ⚠️ 12 v1.6 §8 (QA item 9; 13 v1.2 DR-11 caps the card at 3): at the cap the cashier is told there may be more */}
      {(card?.open_deliveries?.length ?? 0) >= OPEN_CAP && (
        <small className="muted" data-open-more="">
          {t('dl.qa.open_more')}
        </small>
      )}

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
      </>}

      {showA && <>
      <fieldset className="fld" data-deliver-to="">
        <legend className="fld__l">{t('dl.deliver_to')}</legend>
        {card !== null &&
          card.addresses.map((a) => (
            <label key={a.address_id} className="tk-opt">
              <input type="radio" name="delivery_address" checked={d.address?.kind === 'saved' && d.address.address_id === a.address_id} disabled={p.disabled} onChange={() => pickSaved(a.address_id, a.area_id)} />
              <span>
                <b dir="auto">{a.area_name ?? areaName(a.area_id) ?? ''}</b> <span dir="auto">{a.address_text}</span>
                {/* ⚠️ 12 v1.6 §8 (QA bug 7): the saved line shows its landmark too */}
                {a.landmark != null && a.landmark !== '' && (
                  <span dir="auto" data-saved-landmark="">
                    {' · '}
                    {a.landmark}
                  </span>
                )}
                <small className="muted"> · {fill(t('dl.last_used'), { date: p.dateText(a.last_used_at) })}</small>
                {pausedUntil(a.area_id) !== undefined && <small className="dl-paused" data-area-paused={a.area_id ?? ''}>{` · ${fill(t('dl.qa.paused_until'), { t: timeOf(pausedUntil(a.area_id)!) })}`}</small>}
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
          <span className="fld__l">{t('dl.v15.area_search')}</span>
          <input className="inp" name="delivery_area_search" dir="ltr" autoComplete="off" placeholder={t('dl.v15.area_search_ph')} value={areaQ} disabled={p.disabled} onChange={(e) => setAreaQ(e.target.value)} />
        </label>
      )}
      {/* ⚠️ 12 v1.6 §8 (QA item 7): the matches show as the cashier types — a tap picks one; nothing found says so */}
      {(typing !== null || (d.address?.kind === 'saved' && d.area_id === undefined)) && areaQ.trim() !== '' && (
        found.length === 0 ? (
          <small className="muted" role="status" data-area-none="">
            {t('dl.qa.area_none')}
          </small>
        ) : (
          <ul className="dl-found" data-area-found="">
            {found.map((a) => {
              const until = pausedUntil(a.area_id);
              return (
                <li key={a.area_id}>
                  <button type="button" className="btn" data-area-pick={a.area_id} aria-pressed={d.area_id === a.area_id} disabled={p.disabled || until !== undefined} onClick={() => set({ area_id: a.area_id })}>
                    {a.name}
                    {until !== undefined && <small className="dl-paused" data-area-paused={a.area_id}>{` · ${fill(t('dl.qa.paused_until'), { t: timeOf(until) })}`}</small>}
                  </button>
                </li>
              );
            })}
          </ul>
        )
      )}
      {(typing !== null || (d.address?.kind === 'saved' && d.area_id === undefined)) && (
        <label className="fld">
          <span className="fld__l">{t('dl.area')}</span>
          <select className="inp" name="delivery_area" value={d.area_id ?? ''} disabled={p.disabled} onChange={(e) => set({ area_id: e.target.value })}>
            <option value="" disabled>
              {t('dl.area_pick')}
            </option>
            {found.map((a) => {
              const until = pausedUntil(a.area_id);
              // ⚠️ 12 v1.6 §8 (QA item 8, DR-5): a paused area says until when and can't be picked (the hub still refuses)
              return (
                <option key={a.area_id} value={a.area_id} disabled={until !== undefined} data-paused={until === undefined ? undefined : ''}>
                  {until === undefined ? a.name : `${a.name} · ${fill(t('dl.qa.paused_until'), { t: timeOf(until) })}`}
                </option>
              );
            })}
          </select>
        </label>
      )}
      {pausedUntil(d.area_id) !== undefined && (
        <span className="fld__e" role="alert" data-chosen-paused="">
          <Ico name="warn" />
          {fill(t('dl.qa.area_paused'), { area: areaName(d.area_id) ?? '', t: timeOf(pausedUntil(d.area_id)!) })}
        </span>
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
            <NotPrintable field="address" />
          </label>
          <label className="fld">
            <span className="fld__l">{t('dl.landmark')}</span>
            <input className="inp" name="delivery_landmark" dir="ltr" autoComplete="off" maxLength={LANDMARK_MAX} value={typing.landmark ?? ''} disabled={p.disabled} onChange={(e) => setAddress({ ...typing, landmark: e.target.value })} />
            <NotPrintable field="landmark" />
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
      </>}

      {showO && <>
      <div className="seg" role="group" aria-label={t('dl.pay')} data-pay-plan="">
        <button type="button" className="btn" aria-pressed={d.pay_plan === 'cod' && !payFirst} disabled={p.disabled || payFirst} onClick={() => set({ pay_plan: 'cod' })}>
          {t('dl.cod')}
        </button>
        <button type="button" className="btn" aria-pressed={d.pay_plan === 'prepaid' || payFirst} disabled={p.disabled} onClick={() => set({ pay_plan: 'prepaid' })}>
          {t('dl.prepaid')}
        </button>
      </div>

      {d.pay_plan === 'cod' && !payFirst && (
        <div className="fld" data-tender="">
          <span className="fld__l">{t('dl.v15.they_give')}</span>
          <div className="bchips">
            <button type="button" className="bchip" data-tender-exact="" aria-pressed={d.pays_with_minor === due} disabled={p.disabled || due <= 0} onClick={() => set({ pays_with_minor: due })}>
              {t('dl.v15.exact')}
            </button>
            {tenderPresets(due).map((x) => (
              <button key={x} type="button" className="bchip num" dir={MONEY_DIR} data-tender-preset="" aria-pressed={d.pays_with_minor === x} disabled={p.disabled} onClick={() => set({ pays_with_minor: x })}>
                {money(x)}
              </button>
            ))}
            {d.pays_with_minor !== undefined && (
              <button
                type="button"
                className="bchip"
                disabled={p.disabled}
                onClick={() => {
                  const { pays_with_minor: _x, ...rest } = d;
                  void _x;
                  p.onChange(rest);
                }}
              >
                {t('dl.v15.tender_clear')}
              </button>
            )}
          </div>
          {change !== null && tender === null && (
            <div className="tk-row" data-change="">
              <span>{t('dl.v15.bring_change')}</span>
              <b className="num" dir={MONEY_DIR}>
                {money(change)}
              </b>
            </div>
          )}
          {tender !== null && (
            <span className="fld__e" role="alert" data-tender-problem={tender}>
              <Ico name="warn" />
              {t(tender === 'below_due' ? 'dl.v15.below_due' : 'dl.v15.cod_only')}
            </span>
          )}
        </div>
      )}

      <label className="fld">
        <span className="fld__l">{t('dl.note')}</span>
        <input className="inp" name="delivery_note" dir="auto" autoComplete="off" maxLength={NOTE_MAX} value={d.note ?? ''} disabled={p.disabled} onChange={(e) => set({ note: e.target.value })} />
        <NotPrintable field="note" />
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
      {p.promise != null && slow && (
        <div className="tk-banner tk-banner--warn" role="status" data-longer="">
          <b>{t('dl.v15.longer')}</b>
        </div>
      )}
      {readBack !== null && (
        <div className="tk-readback" data-read-back="">
          <b>{t('dl.v15.read_back')}</b>
          <span>
            {readBack.who !== null && (
              <>
                <bdi>{readBack.who}</bdi>,{' '}
              </>
            )}
            <bdi>{readBack.where}</bdi>.{' '}
            {/* ⚠️ 12 v1.6 §8 (QA items 2, 6): the whole order — the lines, the charge, the change to bring */}
            {readBack.items !== undefined && readBack.items !== '' && <span data-read-back-items="">{`${readBack.items}. `}</span>}
            {/* ⚠️ 12 v1.6 (QA R3-11 (3)): each amount and the time is a left-to-right island (LRI … PDI), so an Urdu read-back
                keeps "Rs 150." and "Rs 870" apart and in order */}
            {readBack.charge_minor !== undefined && <span data-read-back-charge="">{oneRow(`${t('dl.v15.delivery_line')} ${readBack.charge_minor === 0 ? t('dl.charge_free') : ltr(money(readBack.charge_minor))}. `)}</span>}
            <span data-read-back-total="">{oneRow(ltr(money(readBack.total_minor)))}</span> {t(readBack.how === 'cash' ? 'dl.v15.cash' : 'dl.v15.paid_first')}
            {readBack.change_minor !== undefined && <span data-read-back-change="">{oneRow(`, ${fill(t('dl.qa.bring_change'), { amount: ltr(money(readBack.change_minor)) })}`)}</span>}
            {readBack.door_ms === null ? '' : oneRow(`, ${fill(t('dl.v15.door_by'), { time: ltr(timeOf(readBack.door_ms)) })}`)}.
            {/* ⚠️ 12 v1.6 (owner D-6): the rider note too */}
            {readBack.note !== undefined && <span data-read-back-note="">{` ${fill(t('dl.rider_note_shown'), { note: readBack.note })}`}</span>}
          </span>
          {p.promise != null && p.promise.kitchen_ms !== null && (
            <small className="muted" data-promise-parts="">
              {fill(t('dl.v15.kitchen_ride'), { kitchen: String(Math.ceil(p.promise.kitchen_ms / 60_000)), ride: String(Math.ceil(p.promise.ride_ms / 60_000)) })}
            </small>
          )}
        </div>
      )}
      {missing !== null && (
        <small className="muted" data-delivery-missing={missing}>
          {t(MISSING_KEY[missing])}
        </small>
      )}
      </>}
    </div>
  );
}
