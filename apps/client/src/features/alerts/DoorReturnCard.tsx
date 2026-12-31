import { seedName } from '../../i18n/seed-names';
import { useContext, useEffect, useState } from 'react';
import type { DoorReturnNow } from '@pos/events';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { withShortDate } from '../../i18n/token-label';
import { MoreThanOrder, wholeAmounts } from '../staff/orders/delivery/cash/DoorSheets';
import { DoorPicture } from '../staff/orders/delivery/cash/DoorPicture';
import { ShellContext } from '../staff/shell/hooks';
import { amountText } from './labels';

// 12r v0.10 §3.7a "The manager sees what he approves" (12r-plan 4.6; frame DoorReturnCard): the number and the amount to find in the
// account, the picture, the order, what the rider tapped, who gets the cash and how much. When the cash could be the rider's
// own or the customer's, he answers whose it was: both amounts are shown and nothing is chosen for him.

export const DOOR_RETURN = 'door_payment_return';
/** the request's identifier "D7 2026-12-28 · Owais" → its order, "D7 · 28 Dec" */
export const doorOrder = (identifier: string): string => withShortDate(identifier.split(' · ')[0]!);
export type CashWhose = 'customer' | 'rider';

/** the request's facts: on its row, or read now (a row that came from the socket does not carry them); null = not known yet */
export function useDoorReturn(row: { kind: string; alert_id: string; door_return?: DoorReturnNow | undefined }): DoorReturnNow | null {
  const api = useContext(ShellContext)?.api;
  const [read, setRead] = useState<{ id: string; now: DoorReturnNow } | null>(null);
  const missing = row.kind === DOOR_RETURN && row.door_return === undefined;
  useEffect(() => {
    if (!missing || api === undefined) return;
    let live = true;
    void api.requests().then((r) => {
      const now = r.ok ? r.data.requests.find((x) => x.alert_id === row.alert_id)?.door_return : undefined;
      if (live && now !== undefined) setRead({ id: row.alert_id, now });
    });
    return () => {
      live = false;
    };
  }, [missing, api, row.alert_id]);
  return row.door_return ?? (read?.id === row.alert_id ? read.now : null);
}

/** Approve is possible once the facts are here and, when it is asked, he has said whose the cash was */
export const mayApprove = (r: DoorReturnNow | null, whose: CashWhose | null): boolean => r !== null && (!r.ask_whose || whose !== null);
export const whoseValues = (r: DoorReturnNow | null, whose: CashWhose | null) => (r?.ask_whose === true && whose !== null ? { cash_whose: whose } : undefined);

export function DoorReturnFacts(p: { r: DoorReturnNow | null; order: string; whose: CashWhose | null; onWhose(w: CashWhose): void; locked: boolean }) {
  const modes = useContext(ShellContext)?.config.snapshot()?.billing?.payment_modes ?? [];
  const { r } = p;
  if (r === null) return <div data-door-return="loading">{t('dpay.card.loading')}</div>;
  const modeName = (id: string) => seedName(modes.find((x) => x.mode_id === id)?.name ?? id);
  const customer = r.customer_name ?? t('dpay.customer');
  const rider = r.rider_name ?? t('answer.short_rider');
  const mode = r.mode_id === null ? null : modeName(r.mode_id);
  // QA R-37: what he said about the money is his word only on the order's last trip; the last rider's "cash" is always told
  const said = r.last_trip ? r.rider_said : null;
  const tappedCash = r.trip_rider_name !== null && r.shown_mode_id === null && said === 'cash';
  const tapped = r.trip_rider_name === null ? null : r.shown_mode_id !== null ? modeName(r.shown_mode_id) : tappedCash ? t('billing.dues.cash_k') : said === 'already_paid' ? t('ds.door.said_paid') : t('dpay.card.not_tapped');
  const kv = (k: string, v: string, ltr = false) => (
    <div className="dl-kv">
      <span>{k}</span>
      <b {...(ltr ? { dir: 'ltr' } : {})}>{wholeAmounts(v)}</b>
    </div>
  );
  const choice = (w: CashWhose, title: string, name: string, minor: number) => (
    <button type="button" data-cash-whose={w} className={p.whose === w ? 'is-sel' : ''} aria-pressed={p.whose === w} disabled={p.locked} onClick={() => p.onWhose(w)}>
      <span>
        <b>{title}</b>
        <small>{wholeAmounts(fill(t('dpay.card.gets'), { name, amount: amountText(minor) }))}</small>
      </span>
      <b className="money dl-whole" dir="ltr">
        {amountText(minor)}
      </b>
    </button>
  );
  return (
    <div className="dl-ret" data-door-return="">
      <div className="dl-ret__top">
        {r.door_payment_id !== null && <DoorPicture id={r.door_payment_id} has={r.photo_at !== null} due={r.photo_due} />}
        <div className="dl-ret__kv">
          {mode !== null && r.reference !== null && kv(fill(t('dpay.card.number'), { mode }), r.reference, true)}
          {r.seen_minor !== null && kv(t('dpay.card.seen'), amountText(r.seen_minor), true)}
          {r.seen_minor !== null && r.shown_minor !== null && r.shown_minor !== r.seen_minor && kv(t('dpay.card.phone'), amountText(r.shown_minor), true)}
          {r.seen_minor !== null && <MoreThanOrder seen_minor={r.seen_minor} price_minor={r.shown_minor ?? r.price_minor ?? null} />}
          {kv(t('dpay.card.order'), r.customer_name === null ? p.order : `${p.order}, ${r.customer_name}`)}
          {r.paid_by.map((x, i) => (
            <div key={i} className="dl-kv" data-door-paid-by="">
              <span>{t('dpay.card.paid_by')}</span>
              <b>
                {modeName(x.mode_id)} <bdi dir="ltr">{x.reference ?? ''}</bdi>, <bdi dir="ltr">{wholeAmounts(amountText(x.amount_minor))}</bdi>
              </b>
            </div>
          ))}
          {tapped !== null && r.door_payment_id !== null && kv(fill(t('dpay.card.tapped'), { name: r.trip_rider_name! }), tapped)}
          {r.rider_said === 'cash' && !(tappedCash && r.door_payment_id !== null) && kv(t('dpay.card.last_said'), t('dpay.card.cash'))}
          {mode !== null && r.reference !== null && <p>{fill(t('dpay.card.find'), { mode })}</p>}
        </div>
      </div>
      {r.ask_whose ? (
        <>
          <b className="dl-ret__q">{wholeAmounts(fill(t('dpay.card.whose'), { amount: amountText(r.order_cash_minor) }))}</b>
          <div className="dl-extra">
            {choice('rider', fill(t('dpay.card.rider_own'), { name: rider }), rider, r.rider_minor)}
            {choice('customer', fill(t('dpay.card.customers'), { name: customer }), customer, r.customer_minor)}
          </div>
        </>
      ) : (
        <b className="dl-ret__q" data-door-gets="">
          {r.cash_minor === 0 ? fill(t('dpay.card.gets_none'), { name: r.to === 'customer' ? customer : rider }) : wholeAmounts(fill(t('dpay.card.gets'), { name: r.to === 'customer' ? customer : rider, amount: amountText(r.cash_minor) }))}
        </b>
      )}
    </div>
  );
}
