import type { Permission } from '@pos/domain';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { navigate } from '../../../../../app/router';
import { newUlid } from '../../../../../app/ulid';
import type { HubError } from '../../../../../api/hub-admin';
import { t, type MessageKey } from '../../../../../i18n';
import { errorKey, fill } from '../../../../../i18n/en';
import { carriedTag } from '../../../../../i18n/token-label';
import { TokTag } from '../shared/TokTag';
import { timeText } from '../../../../alerts/labels';
import { waitingForText } from '../../../../alerts/waiting-for';
import type { CustomerCardAddress } from '@pos/domain';
import { Dialog, Ico } from '../../../../alerts/ui';
import { billingApi } from '../../../../billing/api';
import { useShell } from '../../../shell/hooks';
import type { Shell } from '../../../shell/hooks';
import type { OrderViewBody, SeatingLine } from '../../contracts';
import { useLiveRefetch } from '../../lists/OpenOrders';
import { MONEY_DIR, money } from '../../money';
import { groupParts } from '../../view/parts';
import { isServed } from '../../view/stage';
import { orderErrorKey, type LineOrder } from '../../view/LineActions';
import { billFact, readyNow } from '../../takeaway/TokenView';
import { TkRemove } from '../../takeaway/TkRemove';
import { VoidSheet } from '../../../../voids/VoidSheet';
import { TkIco } from '../../takeaway/icons';
import { ltr } from '../../sheets/TkSheetParts';
import '../../takeaway/styles';
import { useCashPermit, useDeliveryCard } from '../intake/use-intake';
import type { CartDelivery } from '../shared/intake-model';
import { OrderRiderLine } from '../map/RiderLine';
import { riderCashApi } from '../cash/api';
import { riderAppOn, useRiderApp } from '../shared/rider-app';
import { deliveryDetailApi } from './api';
import { PaidCancel } from './PaidCancel';
import type { BillView } from '../../../../billing/contracts';
import { actionsOf, addressPreview, CAME_BACK_REASONS, changeOf, chargePresets, contactOf, riderNoteOf, stateOf, type BoardDelivery, type CameBackReason, type Offer, type WhyNot } from './model';

// 12 v1.4 §8, §11 task 11 (design round, owner 2026-12-20; frames DeliveryReady 1920 / 800, DeliveryOut, DeliveryNotPaid,
// CameBack, CameBackWhy, ChangeAddress, CancelDelivery, DeliveryCharge): one delivery, opened from the board — the takeaway
// drawer's shape (`tk-drawer`, the token view's facts and item rows) with the delivery's own facts and actions.
// Data: its Q1 `delivery-board` row (state, area, pay plan, paid, cash due, promise, late, readiness, rider, trip),
// the root's `order-view`, the root's bill (05). Actions: #3 Delivered, #4 Came back (+ blacklist for a holder of
// `blacklist-customer`), #5 address, #6 charge (manager), cancel through the takeaway Remove dialog (D-5; a paid key: PaidCancel, one
// return per receipt, D-6), Add items (02b `adds_to_order_id`) through the order screen. What the hub would refuse is greyed with why
// (G-B22); the hub's refusal stays the guard.
// ⚠️ 12 v1.5 §8 (task 11b): on a Delivery-screen device Q1 adds the customer's name, phone, address, landmark and who took
// it (DR-1) and the tender with the change to bring (DR-3); #13 Print slip again (DR-6), #14 Collect at the door instead
// (DR-7, a blacklisted number through the cash-once permit #7), the delivery's additions (open-orders on its bill key),
// the customer's saved addresses in the address sheet (13 Q1 card), the address refusals (`DELIVERY_AREA_PAUSED`, DR-10
// `not_printable`) told in the sheet. DR-16: a caller without `blacklist-customer` gets "Ask a manager to blacklist" (#4 `ask_blacklist`).

export interface DeliveryDrawerProps {
  order_id: string;
  onClose(): void;
  /** the board's Send (a Ready or came-back delivery); absent = not offered here */
  onSend?: ((row: BoardDelivery) => void) | undefined;
  /** the order screen's Add items for this delivery; absent = Add items not offered */
  onAddItems?: ((row: BoardDelivery) => void) | undefined;
  /** ⚠️ 12 v1.6 (QA, owner D-24, R3-26): Needs a look's Cancel opens the drawer on its Cancel (D-5, a paid key D-6) */
  start?: 'cancel' | undefined;
  /** 12r v0.10 GL-2: the board's map with this delivery's rider; absent = the line without the button */
  onShowMap?: ((trip_id: string) => void) | undefined;
}

/** what a dish costs now: a free one costs nothing (12r QA R-55) */
const lineCost = (l: SeatingLine, app: boolean): number => (l.line_total_minor === null || l.units === 0 ? 0 : Math.round((l.line_total_minor * Math.max(0, l.live_units - (app ? l.comped_units : 0))) / l.units));

/** A hub refusal's words: the delivery codes' own text, else the order screens' (02b) mapping. */
export function deliveryErrorKey(error: HubError): MessageKey {
  // ⚠️ 12r RC-8 (QA R-55): the bill waits for the bag, no rider is out
  if (error.kind === 'api' && error.code === 'DELIVERY_BILL_FROZEN' && error.details['state'] === 'came_back') return 'errors.bag_not_checked';
  // ⚠️ 12r RC-9 (QA R-53): not another device: a request for it waits
  if (error.kind === 'api' && error.code === 'DELIVERY_STATE_CHANGED' && error.details['reason'] === 'request_open') return 'errors.DELIVERY_STATE_CHANGED.request_open';
  if (error.kind === 'api' && error.code.startsWith('DELIVERY_')) return errorKey(error.code);
  return orderErrorKey(error);
}

const WHY: Record<Exclude<WhyNot, null>, MessageKey> = {
  out: 'dd.why.out',
  delivered: 'dd.why.delivered',
  came_back: 'dd.why.came_back',
  paid: 'dd.why.paid',
  manager: 'dd.why.manager',
};

const STATE: Record<ReturnType<typeof stateOf>['key'], MessageKey> = {
  kitchen: 'dd.state.kitchen',
  ready: 'dd.state.ready',
  out: 'dd.state.out',
  came_back: 'dd.state.came_back',
  delivered: 'dd.state.delivered',
};

function OfferButton({ offer, label, icon, onClick, data }: { offer: Offer; label: MessageKey; icon?: 'plus' | 'trash' | 'cash' | 'note'; onClick(): void; data: string }) {
  if (!offer.show) return null;
  const off = offer.why !== null;
  return (
    <button type="button" className="tk-btn" aria-disabled={off} data-dd={data} onClick={() => !off && onClick()}>
      {icon !== undefined && <TkIco name={icon} />}
      <span className="col">
        <span>{t(label)}</span>
        {off && <small data-why={offer.why}>{t(WHY[offer.why!])}</small>}
      </span>
    </button>
  );
}

function lineChip(l: SeatingLine): MessageKey {
  if (isServed(l)) return 'v.given';
  if (readyNow(l)) return 'v.ready';
  if (l.stage === 'cooking') return l.not_cooked === true ? 'pass.r4.not_served' : 'v.cooking'; // ⚠️ 03b v1.0.55 KR4-3 (QA KR-6)
  return 'v.waiting';
}

export function DeliveryDrawer({ order_id, onClose, onSend, onAddItems, start, onShowMap }: DeliveryDrawerProps) {
  const shell = useShell();
  const app = useRiderApp(); // ⚠️ 12r v0.12 SW-3: off, the panel is 12 v1.7's
  const shellRef = useRef(shell);
  shellRef.current = shell;
  const offset = shell.clock.utcOffsetMs;
  const [row, setRow] = useState<BoardDelivery | null>(null);
  const [gone, setGone] = useState(false);
  const [order, setOrder] = useState<OrderViewBody | null>(null);
  const [adds, setAdds] = useState<OrderViewBody[]>([]);
  const [permitNeeded, setPermitNeeded] = useState(false);
  const [cash, setCash] = useState<CartDelivery>({ pay_plan: 'prepaid' });
  const [addrError, setAddrError] = useState<string | null>(null);
  const [bill, setBill] = useState<ReturnType<typeof billFact> | null>(null);
  // ⚠️ 12 v1.6 D-6: the bill itself — a paid cancel returns every live receipt of it
  const [billView, setBillView] = useState<BillView | null>(null);
  const [sheet, setSheet] = useState<'came_back' | 'after_all' | 'address' | 'charge' | 'cancel' | 'paid_cancel' | null>(null);
  // ⚠️ 12 v1.5 D-5 (test 18): a cooked line of the root or an addition is voided through 04's Void sheet (approval for a requester), as on a takeaway token
  const [voiding, setVoiding] = useState<{ line: SeatingLine; order: LineOrder } | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  // ⚠️ 12r QA R-12 (12r v0.10 RC-8): no cancel of an unpaid Came back while its bag is not answered. Who may read the riders'
  // cash (Q2) is told before the window; anyone else by the hub's refusal (`orderErrorKey`)
  const openCancel = useCallback(async (r: BoardDelivery, paid: boolean) => {
    if (!paid && r.state === 'came_back' && shellRef.current.permissions.allowed('settle-rider-cash')) {
      const cash = await riderCashApi(shellRef.current.api).riders();
      if (cash.ok && cash.data.riders.some((x) => x.came_back.some((c) => c.order_id === r.order_id && c.bag === 'waiting'))) {
        shellRef.current.toasts.show({ text: t('errors.bag_not_checked'), tone: 'warn' });
        return;
      }
    }
    setSheet(paid ? 'paid_cancel' : 'cancel');
  }, []);
  // ⚠️ 12 v1.6 (D-24): once the delivery and its bill are read, open the Cancel the drawer's own button opens (once)
  const started = useRef(false);
  useEffect(() => {
    if (start !== 'cancel' || started.current || row === null || order === null) return;
    started.current = true;
    if (row.state === 'out' || row.state === 'delivered' || !shellRef.current.permissions.allowed('take-order')) return; // actionsOf's cancel rule
    void openCancel(row, bill?.paid === true);
  }, [start, row, order, bill, openCancel]);
  const load = useCallback(async () => {
    const mine = ++request.current;
    const s = shellRef.current;
    const [board, view, b] = await Promise.all([deliveryDetailApi(s.api).board(), s.orders.orderView(order_id), billingApi(s.api).bill({ order_id })]);
    if (mine !== request.current) return;
    const found = board.ok ? (board.data.deliveries.find((d) => d.order_id === order_id) ?? null) : null;
    if (board.ok) {
      setRow(found);
      setGone(found === null);
    }
    setOrder(view.ok && view.data.kind === 'order' ? view.data.order : null);
    setBill(b.ok ? billFact(b.data) : null);
    setBillView(b.ok ? b.data : null);
    // ⚠️ 12 v1.5 §8: the additions — the open delivery orders on this delivery's bill key (02b `adds_to_order_id`)
    if (found === null) return;
    const open = await deliveryDetailApi(s.api).openDeliveries();
    // ⚠️ 12 v1.6 (QA) R3-17: a paid key's orders are billed, so not in open-orders — its additions come from the bill's lines too
    const fromBill = b.ok ? (b.data.lines ?? []).map((l) => l.order_id) : [];
    const ids = [...new Set([...(open.ok ? open.data.orders.filter((o) => o.table_key === found.bill_key).map((o) => o.order_id) : []), ...fromBill])].filter((id) => id !== order_id);
    const views = await Promise.all(ids.map((id) => s.orders.orderView(id)));
    if (mine !== request.current) return;
    setAdds(views.flatMap((v) => (v.ok && v.data.kind === 'order' ? [v.data.order] : [])));
  }, [order_id]);
  useEffect(() => {
    void load();
  }, [load]);
  useLiveRefetch(shell.live, () => void load());
  // 12 delivery QA ui (bug 26 / directive 5): Escape closes the drawer — not while one of its sheets is open (the sheet's
  // own Escape closes the sheet first)
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (sheet !== null || voiding !== null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      onCloseRef.current();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [sheet, voiding]);
  // ⚠️ 12 v1.5 §8: the customer (13 Q1 by the delivery's phone) for the saved addresses and the cash-once permit
  const card = useDeliveryCard(shell, row?.phone ?? undefined);
  const customer = card.kind === 'card' ? card.card : null;
  // ⚠️ 12 v1.6 #7 (owner 12-Q51): the card names this delivery (the hub adds its D-number and cash due)
  const permit = useCashPermit(shell, cash, customer?.customer_id ?? null, setCash, () => ({ order_id }));

  const snapshot = (shell.config as typeof shell.config | undefined)?.snapshot() ?? null;
  const delivery = snapshot?.delivery ?? null;
  const chargeItemId = delivery?.charge_item?.item_id ?? null;
  const lines = useMemo(
    () => [order, ...adds].flatMap((o) => groupParts(o?.lines ?? [])).filter((l) => l.line_kind !== 'deal' && l.line_kind !== 'option_child' && l.live_units > 0),
    [order, adds],
  );
  const chargeLine = lines.find((l) => l.item_id !== null && l.item_id === chargeItemId) ?? null;
  const food = lines.filter((l) => l !== chargeLine);

  const fail = (error: HubError) => {
    shellRef.current.toasts.show({ text: t(deliveryErrorKey(error)), tone: 'warn' });
    if (error.kind === 'api') void load();
  };
  // QA 2026-12-20 bug 16 (12 v1.5 #13 `printed`): `done` may read the answer, so a reprint with no slip printer says so
  const run = async <T,>(go: () => Promise<{ ok: true; data?: T } | { ok: false; error: HubError }>, done: string | ((data: T | undefined) => { text: string; tone: 'ok' | 'warn' } | Promise<{ text: string; tone: 'ok' | 'warn' }>)) => {
    if (busy) return false;
    setBusy(true);
    try {
      const answer = await go();
      if (!answer.ok) {
        fail(answer.error);
        return false;
      }
      shellRef.current.toasts.show(typeof done === 'string' ? { text: done, tone: 'ok' } : await done(answer.data));
      void load();
      return true;
    } finally {
      setBusy(false);
    }
  };

  if (row === null) {
    return (
      <>
        <button type="button" className="tk-scrim--fixed" aria-label={t('common.close')} onClick={onClose} />
        <section className="tk-drawer" role="dialog" aria-modal="true" aria-label={t('dd.charge')}>
          <div className="tk-drawer__h">
            <button type="button" className="tk-x" aria-label={t('common.close')} onClick={onClose}>
              <Ico name="x" />
            </button>
          </div>
          <div className="tk-drawer__b">{gone && <p className="tk-msg" role="status">{t('dd.gone')}</p>}</div>
        </section>
      </>
    );
  }

  const st = stateOf(row);
  const since = (!app ? null : row.state === 'delivered' ? row.delivered_at : row.state === 'came_back' ? row.came_back_at : null) ?? null; // ⚠️ 12r v0.12 RC-2 (QA R-14)
  const acts = actionsOf(row, (p) => shell.permissions.allowed(p as Permission));
  const d = carriedTag(row.token_label); // ⚠️ 12 v1.6 D-28 (R3-15): "D16 · Carried · 21 Dec" on the head and every sheet
  const api = deliveryDetailApi(shell.api);
  const chargeLocked = bill?.paid === true || (chargeLine !== null && chargeLine.comped_units > 0);
  // the remove / void sheets only branch on dine-in (a seating); a delivery is a counter order there, as takeaway (the
  // client OrderType gains 'delivery' with the order screen's delivery arm)
  // ⚠️ 12 v1.6 (QA) bug 12 (CH-2, D-5): the Cancel sheet never lists the charge line — the charge changes through the
  // manager's Delivery charge only, and the hub takes it along with the last food line (the order is then cancelled)
  const noCharge = <L extends { item_id: string | null }>(ls: readonly L[]): L[] => ls.filter((l) => chargeItemId === null || l.item_id !== chargeItemId);
  const lineOrder: LineOrder | null = order === null ? null : { order_id: order.order_id, order_type: 'delivery', ident: d, billed: order.billed, lines: groupParts(noCharge(order.lines)) };
  // ⚠️ 12 v1.5 D-5 / §8, test 18 (review F-6): one Cancel covers the root and every live addition — the sheet lists both
  // orders' lines, one RemoveItems / void request per order (TkRemove keeps one command_id each)
  const voidGrant = shell.permissions.resolution('void-item').grant;
  const cancelOrders: LineOrder[] =
    lineOrder === null ? [] : [lineOrder, ...adds.filter((a) => !a.cancelled).map((a): LineOrder => ({ order_id: a.order_id, order_type: 'delivery', ident: d, billed: a.billed, lines: groupParts(a.lines) }))];
  const amountMinor = food.reduce((n, l) => n + lineCost(l, app), 0);
  const fullScreen = shell.phone || shell.portrait;
  const contact = contactOf(row);
  const change = changeOf(row);
  const payPlan = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const allowed = cash.permit?.state === 'approved' ? cash.permit.alert_id : undefined;
      const answer = await api.payPlan({ order_id: row.order_id, pay_plan: 'cod', ...(allowed === undefined ? {} : { permit_alert_id: allowed }) });
      if (!answer.ok) {
        if (answer.error.kind === 'api' && answer.error.code === 'DELIVERY_PREPAID_ONLY') return setPermitNeeded(true);
        return fail(answer.error);
      }
      setPermitNeeded(false);
      shellRef.current.toasts.show({ text: fill(t('dd.pp.done'), { d }), tone: 'ok' });
      void load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {!fullScreen && <button type="button" className="tk-scrim--fixed" aria-label={t('common.close')} onClick={onClose} />}
      <section className={fullScreen ? 'tk-drawer tk-drawer--phone' : 'tk-drawer'} role="dialog" aria-modal="true" aria-label={d} data-delivery={row.order_id} data-state={row.state}>
        <div className="tk-drawer__h">
          <span className="tk-tv__tok" dir="ltr">
            <TokTag label={row.token_label} />
          </span>
          <div className="tk-tv__who">
            <b dir="auto">{contact?.name ?? row.area_name}</b>
            {row.placed_by_name !== undefined && row.placed_at !== undefined ? (
              <small>{fill(t('dd.taken_by'), { who: row.placed_by_name, t: timeText(row.placed_at, offset) })}</small>
            ) : (
              order !== null && <small>{fill(t('v.placed'), { t: timeText(order.placed_at, offset), who: order.placed_by.name ?? '—' })}</small>
            )}
          </div>
          <button type="button" className="tk-x" aria-label={t('common.close')} onClick={onClose}>
            <Ico name="x" />
          </button>
        </div>
        <div className="tk-drawer__b">
          <div className="tk-facts">
            <div className="tk-fact" data-fact="state">
              <b>{st.key === 'kitchen' && st.ready !== null ? fill(t('dd.state.kitchen_n'), { n: String(st.ready.n), m: String(st.ready.m) }) : t(STATE[st.key])}{since !== null && <> <bdi dir="ltr">{timeText(since, offset)}</bdi></>}</b>
            </div>
            <div className={row.late ? 'tk-fact tk-fact--late' : 'tk-fact'} data-fact="door">
              <small>
                {t('dd.door_by')}
                {row.late && <span className="tk-chip tk-chip--danger">{t('dd.late')}</span>}
              </small>
              <b dir="ltr">{timeText(row.promised_at, offset)}</b>
            </div>
            <div className={`tk-fact ${row.paid ? 'tk-fact--paid' : 'tk-fact--due'}`} data-fact="money">
              <small>{row.pay_plan === 'cod' && !row.paid ? t('dd.collect') : t('dd.total')}</small>
              <b>
                {row.paid ? (
                  t('dd.paid')
                ) : row.pay_plan === 'cod' ? (
                  <span dir={MONEY_DIR}>{money(row.cash_due_minor)}</span>
                ) : (
                  // 12 delivery QA ui (bug 22): an unpaid pay-first delivery shows what is to pay, then Not paid
                  <>
                    {bill !== null && !bill.paid && <span dir={MONEY_DIR}>{money(bill.amount_minor)} </span>}
                    <span className="tk-chip tk-chip--danger">{t('dd.not_paid')}</span>
                  </>
                )}
              </b>
            </div>
            <div className="tk-fact" data-fact="rider">
              <small>{t('dd.rider')}</small>
              <b dir="auto">{row.rider?.name ?? '—'}</b>
            </div>
          </div>
          {row.state === 'out' && <OrderRiderLine order_id={row.order_id} onShowMap={onShowMap} />}
          {contact !== null && (
            <div className="tk-fact" data-dd-contact="">
              <small dir="auto">{row.area_name}</small>
              {contact.address_text !== null && <b dir="auto">{contact.address_text}</b>}
              {contact.landmark !== null && <span dir="auto">{contact.landmark}</span>}
              {/* ⚠️ 12 v1.6 (owner D-6, R3-04): the rider note on the screen too (the slip keeps it) */}
              {riderNoteOf(row) !== null && (
                <span dir="auto" data-dd-rider-note="">
                  {fill(t('dl.rider_note_shown'), { note: riderNoteOf(row)! })}
                </span>
              )}
              {contact.phone !== null && (
                <span className="num" dir="ltr">
                  {contact.phone}
                </span>
              )}
            </div>
          )}
          {order?.order_note != null && order.order_note.trim() !== '' && (
            // 12 delivery QA ui (bug 22): the order note (02b Q-7 OrderView.order_note) is shown with the delivery
            <p className="tk-hint" data-dd-order-note="" dir="auto">
              {fill(t('dd.order_note'), { note: order.order_note })}
            </p>
          )}
          {change !== null && (
            <p className="tk-hint" data-dd-change="">
              {fill(t('dd.pays_with'), { x: money(change.pays_with_minor), y: money(change.change_minor) })}
            </p>
          )}
          {permitNeeded && (
            <div className="tk-banner tk-banner--warn" role="status" data-dd-permit="">
              <b>{t('dl.pay_first')}</b>
              {cash.permit === undefined || cash.permit.state === 'gone' ? (
                permit.ask !== undefined && (
                  <button type="button" className="tk-btn" disabled={busy} data-dd-permit-ask="" onClick={() => void permit.ask?.()}>
                    {t('dl.ask_cash')}
                  </button>
                )
              ) : cash.permit.state === 'pending' ? (
                <span data-permit="pending">
                  <b>{fill(t('dl.waiting'), { who: waitingForText(cash.permit.waiting_for) })}</b>
                  {permit.takeBack !== undefined && (
                    <button type="button" className="tk-btn" disabled={busy} onClick={() => void permit.takeBack?.()}>
                      {t('dl.take_back')}
                    </button>
                  )}
                </span>
              ) : cash.permit.state === 'approved' ? (
                <span data-permit="approved">{t('dl.cash_allowed')}</span>
              ) : (
                <span data-permit="rejected">{t('dl.cash_refused')}</span>
              )}
            </div>
          )}
          {row.state === 'came_back' && row.came_back_reason !== undefined && (
            <div className="tk-banner tk-banner--warn" role="status" data-came-back={row.came_back_reason}>
              <span>{(CAME_BACK_REASONS as readonly string[]).includes(row.came_back_reason) ? t(`dd.reason.${row.came_back_reason as CameBackReason}`) : row.came_back_reason}</span>
              {app && row.bag_lost === true && <b data-bag-lost="">{t('ds.bag.is_lost')}</b>}
              {/* 12 delivery QA ui (bug 35; v1.6 Q1 came_back_note): the note typed with Came back is shown with it */}
              {row.came_back_note != null && row.came_back_note.trim() !== '' && (
                <span className="dd-cb-note" data-came-back-note="" dir="auto">
                  {row.came_back_note}
                </span>
              )}
            </div>
          )}
          <div className="col">
            {food.map((l) => (
              <div key={l.order_item_id} className={isServed(l) ? 'tk-il tk-il--done' : 'tk-il'} data-line={l.order_item_id}>
                <span className="tk-il__q num" dir="ltr">
                  {l.live_units}
                </span>
                <div className="tk-il__n">
                  <b>
                    <bdi>{l.name}</bdi>
                  </b>
                </div>
                <span className="tk-chip">{t(lineChip(l))}</span>
                {app && l.comped_units > 0 && (
                  <span className="tk-chip" data-line-free="">
                    {fill(t('stage.badge.comped'), { n: String(l.comped_units) })}
                  </span>
                )}
                {l.line_total_minor !== null && (
                  <span className="num" dir={MONEY_DIR}>
                    {money(lineCost(l, app))}
                  </span>
                )}
              </div>
            ))}
            {chargeLine !== null && (
              <div className="tk-il" data-line="charge">
                <span className="tk-il__q" />
                <div className="tk-il__n">
                  {/* QA 2026-12-20 bug 26: the screen label in the screen's language; the owner's "Name on the bill" stays for the bill and slips */}
                  <b>{t('dd.charge')}</b>
                </div>
                <span className="num" dir={MONEY_DIR}>
                  {money(chargeLine.line_total_minor ?? 0)}
                </span>
              </div>
            )}
          </div>
        </div>
        <div className="tk-drawer__f">
          {acts.delivered.show && (
            <div className="tk-grid2">
              <button type="button" className="tk-btn tk-btn--lg" data-dd="came_back" disabled={busy} onClick={() => setSheet('came_back')}>
                {t('dd.came_back')}
              </button>
              <button
                type="button"
                className="tk-btn tk-btn--xl tk-btn--ok"
                data-dd="delivered"
                disabled={busy}
                onClick={() => void run(() => api.delivered({ order_id: row.order_id, trip_id: row.trip_id! }), fill(t('dd.done.delivered'), { d }))}
              >
                <TkIco name="check" />
                {t('dd.delivered')}
              </button>
            </div>
          )}
          {onSend !== undefined && (st.key === 'ready' || st.key === 'came_back') && shell.permissions.allowed('dispatch-delivery') && (
            <button type="button" className="tk-btn tk-btn--xl tk-btn--primary" data-dd="send" onClick={() => onSend(row)}>
              {t('dd.state.out')}
            </button>
          )}
          {app && acts.afterAll.show && (
            <button type="button" className="tk-btn tk-btn--lg" data-dd="after_all" disabled={busy} onClick={() => setSheet('after_all')}>
              <TkIco name="check" />
              {t('dd.after_all')}
            </button>
          )}
          <div className="tk-grid3">
            {onAddItems !== undefined && <OfferButton offer={acts.add} label="dd.add" icon="plus" data="add" onClick={() => onAddItems(row)} />}
            <OfferButton offer={acts.address} label="dd.address" icon="note" data="address" onClick={() => setSheet('address')} />
            {delivery !== null && <OfferButton offer={acts.charge} label="dd.charge" icon="cash" data="charge" onClick={() => setSheet('charge')} />}
            <OfferButton offer={acts.cancel} label="dd.cancel" icon="trash" data="cancel" onClick={() => void openCancel(row, bill?.paid === true)} />
            <OfferButton
              offer={acts.reprint}
              label="dd.reprint"
              icon="note"
              data="reprint"
              onClick={() =>
                void run(
                  () => api.reprint({ order_id: row.order_id, reprint_id: newUlid(shellRef.current.clock.nowMs()) }),
                  (data) => (data?.printed === false ? { text: t('dd.reprint.no_printer'), tone: 'warn' } : { text: fill(t('dd.reprint.done'), { d }), tone: 'ok' }),
                )
              }
            />
            <OfferButton offer={acts.payPlan} label="dd.pay_plan" icon="cash" data="pay_plan" onClick={() => void payPlan()} />
          </div>
        </div>
      </section>
      {sheet === 'came_back' && (
        <CameBackSheet
          d={d}
          canBlacklist={shell.permissions.allowed('blacklist-customer')}
          busy={busy}
          onClose={() => setSheet(null)}
          onGo={async (reason, note, blacklist) => {
            // ⚠️ 12 v1.5 DR-16 (QA 2026-12-20 round 2 bug 34): the tick is a blacklist for its holder, an ask for everyone else
            const holder = shell.permissions.allowed('blacklist-customer');
            const ok = await run(
              () =>
                api.cameBack({
                  order_id: row.order_id,
                  trip_id: row.trip_id!,
                  came_back_id: newUlid(shellRef.current.clock.nowMs()),
                  reason,
                  ...(note === '' ? {} : { note }),
                  ...(blacklist ? (holder ? { blacklist: true } : { ask_blacklist: true }) : {}),
                }),
              async (data) => {
                const asked = data?.blacklist_request;
                if (asked === undefined || !app) return { text: fill(t(asked === undefined ? 'dd.cb.done' : 'dd.cb.done_asked'), { d }), tone: 'ok' };
                // 12r QA R-59: who it waits for, as other requests say it; nobody signed in who may answer: "a manager"
                const mine = await shell.api.query<{ requests?: Array<{ alert_id: string; waiting_for?: string[] }> }>('/queries/my-requests').catch(() => null);
                const names = (mine?.ok === true ? mine.data.requests?.find((x) => x.alert_id === asked.alert_id)?.waiting_for : undefined) ?? [];
                return { text: `${fill(t('dd.cb.done_asked'), { d })}. ${names.length > 0 ? fill(t('ds.waiting'), { names: names.join(', ') }) : t('ds.waiting_any')}`, tone: 'ok' };
              },
            );
            if (ok) setSheet(null);
          }}
        />
      )}
      {sheet === 'after_all' && (
        // ⚠️ 12r v0.10 RC-9: asked once, as it cannot be taken back (12 D-3)
        <Dialog sheet={false} labelledBy="dd-aa-t" onClose={() => setSheet(null)} className="dlg--w tk-dlg dd-sheet dd-sheet--after_all">
          <h2 id="dd-aa-t" className="tk-dlg__t">
            {fill(t('dd.after_all.q'), { d: ltr(d) })}
          </h2>
          <p className="tk-hint">{fill(t('dd.after_all.help'), { name: row.rider?.name ?? t('dd.rider') })}</p>
          <div className="tk-dlg__acts">
            <button type="button" className="tk-btn" onClick={() => setSheet(null)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="tk-btn tk-btn--primary"
              disabled={busy}
              data-dd-go=""
              onClick={() => void run(() => api.delivered({ order_id: row.order_id, trip_id: row.trip_id!, after_came_back: true }), fill(t('dd.done.delivered'), { d })).then((ok) => ok && setSheet(null))}
            >
              {t('dd.after_all')}
            </button>
          </div>
        </Dialog>
      )}
      {sheet === 'address' && delivery !== null && (
        <AddressSheet
          shell={shell}
          d={d}
          row={row}
          amountMinor={amountMinor}
          chargeLocked={chargeLocked}
          busy={busy}
          saved={customer?.addresses ?? []}
          error={addrError}
          onClose={() => {
            setAddrError(null);
            setSheet(null);
          }}
          onGo={async (choice) => {
            if (busy) return;
            setBusy(true);
            try {
              const answer = await api.setAddress({ order_id: row.order_id, ...choice });
              if (!answer.ok) return setAddrError(addressRefusal(answer.error));
              setAddrError(null);
              shellRef.current.toasts.show({ text: fill(t('dd.addr.done'), { d }), tone: 'ok' });
              setSheet(null);
              void load();
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
      {sheet === 'charge' && delivery !== null && (
        <ChargeSheet
          d={d}
          presets={chargePresets(delivery.charge_rules, delivery.default_charge_minor)}
          current={chargeLine?.line_total_minor ?? null}
          busy={busy}
          onClose={() => setSheet(null)}
          onGo={async (amount_minor, reason) => {
            if (busy) return;
            setBusy(true);
            try {
              const answer = await api.setCharge({ order_id: row.order_id, note_id: newUlid(shellRef.current.clock.nowMs()), amount_minor, reason });
              if (!answer.ok) return fail(answer.error);
              shellRef.current.toasts.show({ text: answer.data.changed ? fill(t('dd.ch.done'), { d }) : t('dd.ch.same'), tone: 'ok' });
              setSheet(null);
              void load();
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
      {sheet === 'paid_cancel' && (
        <PaidCancel
          d={d}
          cameBack={row.state === 'came_back'}
          bill={billView}
          onClose={() => setSheet(null)}
          onAsked={() => void load()}
        />
      )}
      {sheet === 'cancel' && lineOrder !== null && (
        <TkRemove
          ident={d}
          keepLabel={t('dd.keep_order')}
          servedToo={row.state === 'came_back'}
          orders={cancelOrders}
          bill={bill === null ? null : { paid: bill.paid, amount_minor: bill.amount_minor }}
          onClose={() => setSheet(null)}
          onDone={() => {
            setSheet(null);
            void load();
          }}
          onChanged={() => void load()}
          onVoid={voidGrant === 'allowed' || voidGrant === 'requires_approval' ? (line, o) => { setSheet(null); setVoiding({ line, order: o }); } : undefined}
          onBill={() => navigate(`/bill?order_id=${encodeURIComponent(row.order_id)}`)}
        />
      )}
      {voiding !== null && (
        <VoidSheet
          line={voiding.line}
          order={voiding.order}
          onClose={() => setVoiding(null)}
          onDone={() => {
            setVoiding(null);
            void load();
          }}
          onChanged={() => void load()}
          onRemove={() => {
            setVoiding(null);
            setSheet('cancel');
          }}
        />
      )}
    </>
  );
}

/** 12 #4 D-4 (frame CameBackWhy): the reason, a note (needed for Other), and the blacklist for a holder of it (⚠️ DR-16: else the ask). */
export function CameBackSheet(p: { d: string; canBlacklist: boolean; busy: boolean; onClose(): void; onGo(reason: CameBackReason, note: string, blacklist: boolean): void }) {
  const [reason, setReason] = useState<CameBackReason | null>(null);
  const [note, setNote] = useState('');
  const [blacklist, setBlacklist] = useState(false);
  const trimmed = note.trim();
  const ready = reason !== null && (reason !== 'other' || trimmed !== '') && !p.busy;
  return (
    <Dialog sheet={false} labelledBy="dd-cb-t" onClose={p.onClose} className="dlg--w tk-dlg dd-sheet dd-sheet--came_back">
      <h2 id="dd-cb-t" className="tk-dlg__t">
        {fill(t('dd.cb.title'), { d: ltr(p.d) })}
      </h2>
      <div className="row wrap" role="group" aria-labelledby="dd-cb-t">
        {CAME_BACK_REASONS.map((r) => (
          <button key={r} type="button" className="tk-chip" aria-pressed={reason === r} data-reason={r} onClick={() => setReason(r)}>
            {t(`dd.reason.${r}`)}
          </button>
        ))}
      </div>
      <label className="col">
        <span>{t('dd.cb.note')}</span>
        <input type="text" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} data-dd-note="" />
      </label>
      {p.canBlacklist ? (
        <label className="row">
          <input type="checkbox" checked={blacklist} onChange={(e) => setBlacklist(e.target.checked)} data-dd-blacklist="" />
          <span>{t('dd.cb.blacklist')}</span>
        </label>
      ) : (
        <label className="row">
          <input type="checkbox" checked={blacklist} onChange={(e) => setBlacklist(e.target.checked)} data-dd-ask-blacklist="" />
          <span>{t('dd.cb.ask_blacklist')}</span>
        </label>
      )}
      <div className="tk-dlg__acts">
        <button type="button" className="tk-btn" onClick={p.onClose}>
          {t('common.cancel')}
        </button>
        <button type="button" className="tk-btn tk-btn--primary" aria-disabled={!ready} data-dd-go="" onClick={() => ready && p.onGo(reason!, trimmed, blacklist)}>
          {t('dd.cb.go')}
        </button>
      </div>
    </Dialog>
  );
}

/** ⚠️ 12 v1.5 DR-10 / DR-5: #5's refusal in the address sheet's own words (an unprintable text, a paused area, …). */
export function addressRefusal(error: HubError): string {
  if (error.kind === 'api' && error.code === 'VALIDATION_FAILED') {
    const issues = (error.details as { issues?: Array<{ message?: string }> } | undefined)?.issues ?? [];
    if (issues.some((i) => i.message === 'not_printable')) return t('dd.addr.english');
  }
  return t(deliveryErrorKey(error));
}

/** An address the slip printer can print: owner 12-Q40 (6) — English letters only (no Urdu / Arabic script). */
export const printable = (s: string): boolean => !/\p{Script=Arabic}/u.test(s);

/** 12 #5 D-7 (frame ChangeAddress): area, house and street, landmark; the new charge and door time before Save (G-B23). */
export type AddressChoice = { area_id: string; address_text: string; landmark: string | null } | { area_id: string; address_id: string };

export function AddressSheet(p: {
  shell: Shell;
  d: string;
  row: BoardDelivery;
  amountMinor: number;
  chargeLocked: boolean;
  busy: boolean;
  /** ⚠️ 12 v1.5 §8: the customer's saved addresses (13 Q1 card) */
  saved?: readonly CustomerCardAddress[];
  /** ⚠️ 12 v1.5: the hub's last refusal, told in the sheet */
  error?: string | null;
  onClose(): void;
  onGo(choice: AddressChoice): void;
}) {
  const delivery = (p.shell.config as typeof p.shell.config | undefined)?.snapshot()?.delivery ?? null;
  const areas = (delivery?.areas ?? []).filter((a) => a.is_active).sort((a, b) => a.sort - b.sort);
  const current = areas.find((a) => a.name === p.row.area_name)?.area_id ?? '';
  const [area, setArea] = useState(current);
  const [text, setText] = useState('');
  const [landmark, setLandmark] = useState('');
  const [savedId, setSavedId] = useState<string | null>(null);
  const offset = p.shell.clock.utcOffsetMs;
  const pick = (a: CustomerCardAddress) => {
    setSavedId(a.address_id);
    if (a.area_id !== null && areas.some((x) => x.area_id === a.area_id)) setArea(a.area_id);
  };
  const preview =
    delivery === null || area === ''
      ? null
      : addressPreview({ delivery, from_area_name: p.row.area_name, to_area_id: area, amount_minor: p.amountMinor, promised_at: p.row.promised_at, came_back: p.row.state === 'came_back', now: p.shell.clock.nowMs(), charge_locked: p.chargeLocked || (riderAppOn(p.shell.config.snapshot()) && area === current) /* ⚠️ 12 v1.11 CH-5 (QA R-55): the same area never re-prices */ });
  const english = printable(text) && printable(landmark);
  const ready = area !== '' && (savedId !== null || (text.trim() !== '' && english)) && !p.busy;
  return (
    <Dialog sheet={false} labelledBy="dd-addr-t" onClose={p.onClose} className="dlg--w tk-dlg dd-sheet dd-sheet--address">
      <h2 id="dd-addr-t" className="tk-dlg__t">
        {fill(t('dd.addr.title'), { d: ltr(p.d) })}
      </h2>
      <label className="col">
        <span>{t('dd.addr.area')}</span>
        <select value={area} onChange={(e) => setArea(e.target.value)} data-dd-area="">
          {areas.map((a) => (
            <option key={a.area_id} value={a.area_id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      {(p.saved ?? []).length > 0 && (
        <div className="row wrap" role="group" aria-label={t('dd.addr.saved')}>
          {(p.saved ?? []).map((a) => (
            <button key={a.address_id} type="button" className="tk-chip" aria-pressed={savedId === a.address_id} data-dd-saved={a.address_id} onClick={() => pick(a)}>
              <bdi>{a.address_text}</bdi>
            </button>
          ))}
        </div>
      )}
      <label className="col">
        <span>{t('dd.addr.text')}</span>
        <input
          type="text"
          maxLength={200}
          value={text}
          onChange={(e) => {
            setSavedId(null);
            setText(e.target.value);
          }}
          data-dd-text=""
        />
      </label>
      <label className="col">
        <span>{t('dd.addr.landmark')}</span>
        <input type="text" maxLength={100} value={landmark} onChange={(e) => setLandmark(e.target.value)} data-dd-landmark="" />
      </label>
      {!english && (
        <p className="tk-hint" role="alert" data-dd-english="">
          {t('dd.addr.english')}
        </p>
      )}
      {p.error !== undefined && p.error !== null && (
        <p className="tk-hint" role="alert" data-dd-addr-error="">
          {p.error}
        </p>
      )}
      {preview !== null && (
        <div className="tk-facts" data-dd-preview="">
          <div className="tk-fact">
            <small>{t('dd.addr.new_charge')}</small>
            <b dir={MONEY_DIR}>{preview.charge_minor === null ? t('dd.addr.charge_kept') : money(preview.charge_minor)}</b>
          </div>
          <div className="tk-fact">
            <small>{t('dd.addr.door_by')}</small>
            <b dir="ltr">{timeText(preview.door_at, offset)}</b>
          </div>
        </div>
      )}
      <div className="tk-dlg__acts">
        <button type="button" className="tk-btn" onClick={p.onClose}>
          {t('common.cancel')}
        </button>
        <button type="button" className="tk-btn tk-btn--primary" aria-disabled={!ready} data-dd-go="" onClick={() => ready && p.onGo(savedId !== null ? { area_id: area, address_id: savedId } : { area_id: area, address_text: text.trim(), landmark: landmark.trim() === '' ? null : landmark.trim() })}>
          {t('dd.addr.save')}
        </button>
      </div>
    </Dialog>
  );
}

/** Rupees typed → minor units; null when not a whole, non-negative amount. */
export function rupeesToMinor(s: string): number | null {
  const v = s.trim().replace(/,/g, '');
  if (!/^\d{1,7}$/.test(v)) return null;
  return Number(v) * 100;
}

/** 12 #6 CH-2 (frame DeliveryCharge): Free / a preset from the rules / an amount, and why (1–100 chars). */
export function ChargeSheet(p: { d: string; presets: number[]; current: number | null; busy: boolean; onClose(): void; onGo(amount_minor: number, reason: string): void }) {
  // 12 delivery QA ui (bug 18): a preset fills Amount (so the manager sees what will be saved) and the chip matching
  // Amount is marked; the delivery's charge now says "No change" and Save stays off
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const value = typed.trim() === '' ? null : rupeesToMinor(typed);
  const same = value !== null && value === p.current;
  const ready = value !== null && !same && reason.trim() !== '' && !p.busy;
  return (
    <Dialog sheet={false} labelledBy="dd-ch-t" onClose={p.onClose} className="dlg--w tk-dlg dd-sheet dd-sheet--charge">
      <h2 id="dd-ch-t" className="tk-dlg__t">
        {fill(t('dd.ch.title'), { d: ltr(p.d) })}
      </h2>
      <div className="row wrap" role="group" aria-labelledby="dd-ch-t">
        {p.presets.map((m) => (
          <button
            key={m}
            type="button"
            className="tk-chip"
            aria-pressed={value === m}
            data-preset={m}
            onClick={() => setTyped(String(m / 100))}
          >
            {m === 0 ? t('dd.ch.free') : <span dir={MONEY_DIR}>{money(m)}</span>}
          </button>
        ))}
      </div>
      <label className="col">
        <span>{t('dd.ch.amount')}</span>
        <input type="text" inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} data-dd-amount="" dir="ltr" />
      </label>
      {same && (
        <p className="tk-hint" role="status" data-dd-same="">
          {fill(t('dd.ch.no_change'), { x: money(p.current!) })}
        </p>
      )}
      <label className="col">
        <span>{t('dd.ch.why')}</span>
        <input type="text" maxLength={100} value={reason} onChange={(e) => setReason(e.target.value)} data-dd-reason="" />
      </label>
      <div className="tk-dlg__acts">
        <button type="button" className="tk-btn" onClick={p.onClose}>
          {t('common.cancel')}
        </button>
        <button type="button" className="tk-btn tk-btn--primary" aria-disabled={!ready} data-dd-go="" onClick={() => ready && p.onGo(value!, reason.trim())}>
          {t('dd.ch.save')}
        </button>
      </div>
    </Dialog>
  );
}
