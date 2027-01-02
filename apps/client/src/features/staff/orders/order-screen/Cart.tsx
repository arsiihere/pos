import type { BranchConfig } from '@pos/events';
import { useCallback, useState, type ReactNode } from 'react';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { Ico, Ring } from '../../../alerts/ui';
import { timeText } from '../../../alerts/labels';
import { MONEY_DIR, money } from '../money';
import type { CartGroup, UnitOf } from './cart';
import { CartLineRow, type LineActions, type LineView } from './CartLine';
import { ServeSwitch } from './ServeSwitch';
import { TypePrices } from './TypePrices';
import type { ServeMode } from '../contracts';
import { LOW_QUERY, useMedia } from '../../shell/layout';

// 02-S05 cart (400 px; handoff Order, OrderEmpty, OrderProblem, OrderOffline): head with the round and count, the
// problem message, groups with their promise ("From the counter · Now", "Food together · 8:27 PM"), the footer with
// "All ready by", the total, Order note · Hold and the one primary button. Send stays on offline (it queues, 26d);
// it is off with an empty cart, a line problem ("Fix n item first") or a lock that does not let this person send.

export interface CartProps {
  config: BranchConfig;
  unitOf: UnitOf;
  utcOffsetMs: number;
  round: number | null;
  /** ⚠️ 02b v1.0.62 DN-B86 (QA25T-18, lead ruling): the seating's bill is paid — this round starts a new bill ("New bill · Round n") */
  newBill?: boolean;
  count: number;
  groups: Array<{ group: CartGroup; lines: LineView[] }>;
  /** 20 §5: "Delivery prices", when the type has prices of its own here */
  typePrices?: string | null;
  /** null when a line's money is not known (menu data missing): "—" */
  total_minor: number | null;
  ready_by: number | null;
  /** ⚠️ 02b-TK L-CLIENT-5 item 1 (02b v1.0.25 §8 R4; frame PickupLater): the cart has a pickup — "Kitchen times it for" */
  readyLater?: boolean;
  /** ⚠️ 02b v1.0.26 §8 (owner 2026-11-28, QA BUG-5): the preview's Ready by is after the asked pickup */
  pickupLate?: { can_ms: number; asked_ms: number } | null;
  /** ⚠️ 02b v1.0.33 QR3-5 (QA-R3): the cart's pickup is invalid (Send waits): no time reads "Fix the pickup time…" */
  pickupBad?: boolean;
  problems: number;
  canSend: boolean;
  /** why Send is off besides problems (dine-in seating not found), or null */
  blocked: string | null;
  /** ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-5): the blocked message's way out ("Back to the floor", "Open T1's order") */
  blockedActs?: ReactNode;
  /** #36 day not started: replaces the footer's actions (02b-B11); the ready line says "Times show after Start day" */
  day: ReactNode;
  /** 02b-TK C1-2: the takeaway customer row (name / phone) over the lines, or absent */
  customer?: ReactNode;
  /** an info line over the cart (E-7 CompItCart: "…After Send you'll be asked to comp it") */
  info: string | null;
  actions: LineActions;
  onNote(): void;
  onHold(): void;
  /** ⚠️ 12 v1.4 §8: no Hold on a delivery (Hold is a PROPOSED frame, not specified); ⚠️ 12 v1.5 §8 adds F4 Hold —
   *  kept for a caller that still needs it */
  noHold?: boolean;
  /** ⚠️ 12 v1.5 §8 (frames Main, OrderRush): a delivery cart reads Items · Delivery · the total (null charge = no area yet) */
  deliveryLine?: { charge_minor: number | null; /** 12 DR-3: the cash due with tax; null = a price is unknown */ due: { due_minor: number; tax_minor: number | null } | null } | undefined;
  onSend(): void;
  /** 02b v1.0.21 §8 (STAB-5): the order's serve switch */
  serve?: { state: ServeMode | 'mixed'; onSet(mode: ServeMode): void } | undefined;
  /** 02b-TK A2 item 5b (frame ServeChoice): the takeaway's plain serve question, in place of the switch */
  serveChoice?: ReactNode;
  /** phone / portrait: the list only (the sticky bar carries Send) */
  bare?: boolean;
  /** 02b-TK C2-3 (frame TokenAddItems): the primary's words in place of Send ("Add to token 53") */
  primary?: string | undefined;
  /**
   * 02b-TK C3-1 (frames HomeKiosk, HomeOffline): a takeaway cart of a take-payment holder — "Send · pay later" (F9, the
   * Send above) and the primary "Send & pay" (F8); offline only pay later, with "Payment needs the hub…".
   */
  /** ⚠️ 12 v1.6 (QA) R3-07 (3): `payOnly` = a blacklisted delivery that must pay first — no Send · pay later */
  pay?: { online: boolean; onSendPay(): void; payOnly?: boolean } | undefined;
  /** 02b-TK C3-1: the pay panel over the cart */
  overlay?: ReactNode;
  /** 02b-TK C3-2 (R6): Print check bill of the sent token this cart adds to (an unsent cart has none) */
  checkBill?: ReactNode;
  /**
   * ⚠️ 02b-TK L-CLIENT-4 item 3 (02b v1.0.25 §8; 05 v1.0.35 §6.3a, §8): a takeaway cart labels its own line sum "Items"
   * (it is not computeBill: no tax, service charge or rounding)
   */
  itemsLabel?: boolean;
  /** 02b-TK A2 item 2 (frame KeyboardMode "Hold F4"): the kiosk's keyboard: Hold shows its key */
  holdKey?: boolean;
  /** 02b-TK A2 item 3 (frame HomeRush): the open line's ×2 ×4 ×6 ×8 chips (takeaway) */
  qchips?: boolean;
  /** L-CLIENT-6a item 5 (frame HomeOffline): the hub is away — "Times show when the hub is back" */
  offline?: boolean;
  /** L-CLIENT-6a item 8 (frame CartNote): the order note, shown in a takeaway cart with Edit */
  note?: string | undefined;
  /** ⚠️ 02b v1.0.42 DN-G7 (frame OrderNaanAfter): the cart has After-karahi lines — the naan note under the promise */
  afterNote?: boolean;
  /** ⚠️ 02b v1.0.42 DN-G7 (§3.12): a refused chained held round's lines are back — Discard / Hold again / Send now */
  notSent?: NotSentActions | undefined;
}

export interface NotSentActions {
  /** Hold again is offered only while the seating has an open bill */
  canHold: boolean;
  onDiscard(): void;
  onHold(): void;
  onSendNow(): void;
}

/** ⚠️ 02b v1.0.42 DN-G7 (§3.12, [H-4]): never automatic — Send now asks first ("Naan goes to the kitchen now"). */
function NotSentBar({ a }: { a: NotSentActions }) {
  const [asking, setAsking] = useState(false);
  return (
    <li className="dn-ns" data-naan-not-sent="" role="group">
      {asking && <span className="dn-ns__q">{t('dn.c.ns_confirm')}</span>}
      <button type="button" className="btn" onClick={() => (asking ? setAsking(false) : a.onDiscard())}>
        {t(asking ? 'common.cancel' : 'dn.c.ns_discard')}
      </button>
      {!asking && a.canHold && (
        <button type="button" className="btn" onClick={a.onHold}>
          {t('dn.c.ns_hold')}
        </button>
      )}
      <button type="button" className={asking ? 'btn btn--primary' : 'btn'} onClick={() => (asking ? (setAsking(false), a.onSendNow()) : setAsking(true))}>
        {t('dn.c.ns_send')}
      </button>
    </li>
  );
}

/** ⚠️ 02b v1.0.49 DN-B57 (QA15 NIT): a dine-in kitchen group that holds a counter line (a drink served with the food)
 *  is "All together", never "Food together" */
export const togetherKey = (takeaway: boolean, withCounter: boolean): 'c.kitchen' | 'cart.all_together' | 'cart.food_together' => (takeaway ? 'c.kitchen' : withCounter ? 'cart.all_together' : 'cart.food_together');

/** ⚠️ 02b v1.0.51 DN-B60 (QA16 NIT 6): the group head's words — none for "All together" while the cart's own "Drinks first?"
 *  question shows it (its "All together <time>" choice): the label once; the head keeps its time */
export const groupWords = (takeaway: boolean, withCounter: boolean, asked: boolean): string | null => {
  const key = togetherKey(takeaway, withCounter);
  return asked && key === 'cart.all_together' ? null : t(key);
};

/**
 * ⚠️ 02b v1.0.52 DN-B64 (QA17-21): each group head's words, or 'skip' — a dine-in group of counter lines only (served as
 * ready: the kit's drinks and sweets, each its own group) heads "From the counter", once for the run of them; a
 * takeaway and every other group keep `groupWords`.
 */
export function groupHeads(config: BranchConfig, groups: ReadonlyArray<{ group: CartGroup; lines: readonly LineView[] }>, takeaway: boolean, asked: boolean): Array<string | null> {
  // ⚠️ 02b v1.0.54 DN-B65 (QA18-18): a takeaway too — the counter's takeaway cart headed Chai (Counter station) "From the
  // kitchen" while the tablet said "From the counter"
  const counterOnly = (x: { group: CartGroup; lines: readonly LineView[] }) => x.group.kind === 'promise' && x.lines.length > 0 && x.lines.every((v) => counterLine(config, v));
  return groups.map((x, i) => (counterOnly(x) ? (i > 0 && counterOnly(groups[i - 1]!) ? 'skip' : t(takeaway ? 'c.counter' : 'cart.from_counter')) : groupWords(takeaway, x.lines.some((v) => counterLine(config, v)), asked)));
}

/** a cart line of an item made at the counter station (Ready at once: drinks, sweets) */
export function counterLine(config: BranchConfig, v: LineView): boolean {
  const item = config.items.find((i) => i.item_id === v.line.item_id);
  return item !== undefined && config.stations.some((s) => s.station_id === item.station_id && (s as { is_counter?: boolean }).is_counter === true);
}

function GroupHead({ group, utcOffsetMs, takeaway, words }: { group: CartGroup; utcOffsetMs: number; takeaway: boolean; words: string | null }) {
  // ⚠️ 02b v1.0.42 DN-G7 (frame OrderNaanAfter): "After karahi · hot" — no promise of its own (you send it)
  if (group.kind === 'after')
    return (
      <li className="grp grp--after" data-group-after="">
        <Ico name="clock" />
        {t('dn.c.grp_after')}
      </li>
    );
  if (group.kind === 'counter')
    return (
      <li className="grp">
        <Ico name="tray" />
        {t(takeaway ? 'c.counter' : 'cart.from_counter')}
        <span className="end">
          <b className="num">{t('cart.now')}</b>
        </span>
      </li>
    );
  // L-CLIENT-6a item 5 (frame HomeKiosk): a takeaway's kitchen group reads "From the kitchen · 1:42 PM"
  if (group.kind === 'promise')
    return (
      <li className="grp">
        <Ico name={takeaway ? 'pot' : 'clock'} />
        {words}
        <span className="end" dir="ltr">
          <b className="num">{timeText(group.promise_ms, utcOffsetMs)}</b>
        </span>
      </li>
    );
  return (
    <li className="grp">
      <Ico name={takeaway ? 'pot' : 'clock'} />
      {words}
    </li>
  );
}

export function sendLabel(p: { problems: number; primary?: string | undefined }): string {
  return p.problems > 0 ? fill(t('cart.fix_first'), { n: String(p.problems) }) : (p.primary ?? t('cart.send'));
}

export function CartList(p: Pick<CartProps, 'config' | 'unitOf' | 'utcOffsetMs' | 'groups' | 'actions' | 'qchips' | 'notSent'> & { phoneTakeaway?: boolean; takeaway?: boolean; asked?: boolean; tail?: ReactNode }) {
  // L-CLIENT-6a item 5 (frames HomeKiosk, CartTimeDelta): every takeaway line carries its − n + stepper
  const takeaway = p.takeaway === true || p.phoneTakeaway === true;
  const heads = groupHeads(p.config, p.groups, takeaway, p.asked === true); // ⚠️ 02b v1.0.52 DN-B64
  return (
    <ul className="lines">
      {p.groups.length === 0 && (
        <li className="empty">
          <Ring size={80} pct={null} tone="mute">
            <Ico name="tray" />
          </Ring>
          <b>{t('cart.empty')}</b>
        </li>
      )}
      {p.groups.map(({ group, lines }, i) => [
        heads[i] === 'skip' ? null : <GroupHead key={`g${i}`} group={group} utcOffsetMs={p.utcOffsetMs} takeaway={takeaway} words={heads[i] ?? null} />,
        ...lines.map((v) => <CartLineRow key={v.line.key} view={v} config={p.config} unitOf={p.unitOf} utcOffsetMs={p.utcOffsetMs} actions={p.actions} qchips={p.qchips === true} alwaysStepper={takeaway} />),
        ...(group.kind === 'after' && p.notSent !== undefined && lines.some((v) => v.line.not_sent !== undefined) ? [<NotSentBar key="ns" a={p.notSent} />] : []),
      ])}
      {p.tail != null && <li className="lines__ask">{p.tail}</li>}
    </ul>
  );
}

/**
 * ⚠️ 02b v1.0.62 DN-B84 (QA25T-24): on a short screen the cart column scrolls as one box under its foot (Send stays in
 * view, staff-qa25t-tablet.css); the column keeps the foot's height as its scroll padding, so a line or a pickup chip
 * brought into view lands above the foot, never under it.
 */
function useFootRoom(): (foot: HTMLDivElement | null) => (() => void) | undefined {
  return useCallback((foot: HTMLDivElement | null) => {
    if (foot === null || typeof ResizeObserver === 'undefined') return undefined;
    const column = foot.parentElement;
    if (column === null) return undefined;
    const set = () => column.style.setProperty('--cart-foot-h', `${Math.round(foot.getBoundingClientRect().height)}px`);
    set();
    const watch = new ResizeObserver(set);
    watch.observe(foot);
    return () => watch.disconnect();
  }, []);
}

export function Cart(p: CartProps) {
  const empty = p.count === 0;
  const footRoom = useFootRoom();
  // ⚠️ 02b v1.0.73 LF-5 (QA S-4): on a low tablet "Drinks first?" scrolls with the dishes, so the foot keeps Send in view
  const askInList = useMedia(LOW_QUERY) && p.itemsLabel !== true && p.day === null && !empty;
  return (
    <aside className="cart">
      <div className="cart__head">
        <h2>
          {/* ⚠️ 02b v1.0.62 DN-B86 (QA25T-18): "Start a new bill" keeps the seating's round numbering; the header says so */}
          {t(p.newBill === true ? 'cart.title_new_bill' : 'cart.title')}
          {p.round !== null && <span className="rnd2">· {fill(t('order.round'), { n: String(p.round) })}</span>}
        </h2>
        {p.itemsLabel !== true && <TypePrices text={p.typePrices} />}
        <span>{fill(t('cart.items'), { n: String(p.count) })}</span>
      </div>
      {/* the takeaway and delivery cart has no head of its own (02b-TK) */}
      {p.itemsLabel === true && p.typePrices != null && (
        <div className="cart__types">
          <TypePrices text={p.typePrices} />
        </div>
      )}
      {p.customer}
      {p.info !== null && (
        <div className="msg cart__msg c-info" role="status">
          <Ico name="info" />
          <span>{p.info}</span>
        </div>
      )}
      {p.blocked !== null && (
        <div className="msg cart__msg c-warn" role="alert">
          <Ico name="warn" />
          <span>{p.blocked}</span>
          {p.blockedActs}
        </div>
      )}
      {p.problems > 0 && (
        <div className="msg cart__msg c-danger" role="alert">
          <Ico name="warn" />
          <span>{fill(t('cart.cant_send'), { n: String(p.problems) })}</span>
        </div>
      )}
      {p.pickupLate != null && (
        <div className="msg cart__msg c-warn" role="status" data-pickup-late="">
          <Ico name="clock" />
          <span>{fill(t('c.pick_late'), { can: timeText(p.pickupLate.can_ms, p.utcOffsetMs), asked: timeText(p.pickupLate.asked_ms, p.utcOffsetMs) })}</span>
        </div>
      )}
      <CartList config={p.config} unitOf={p.unitOf} utcOffsetMs={p.utcOffsetMs} groups={p.groups} actions={p.actions} qchips={p.qchips === true} takeaway={p.itemsLabel === true} notSent={p.notSent} asked={p.serveChoice != null} tail={askInList ? p.serveChoice : null} />
      <div className="cart__foot" ref={footRoom}>
        {p.itemsLabel === true ? (
          // an empty takeaway cart has no time to tell (L-CLIENT-6a item 11): only the line sum
          <ReadyPanel {...p} hideTime={empty && p.day === null} />
        ) : (
        <div className="total">
          <div className={p.readyLater === true ? 'total__ready total__ready--later' : 'total__ready'}>
            <Ring size={56} pct={null} tone={p.ready_by === null ? 'mute' : p.readyLater === true ? 'info' : 'ok'}>
              <Ico name="clock" />
            </Ring>
            {p.ready_by === null ? (
              // 02b-TK C1-1: no day open → "Times show after Start day", not "set when sent"
              <div>{p.day !== null ? t('c.times_day') : p.pickupBad === true ? t('c.times_pickup_bad') : t('cart.times_later')}</div>
            ) : (
              <div>
                {t(p.readyLater === true ? 'c.ready_later' : 'cart.all_ready')}
                <b dir="ltr">{timeText(p.ready_by, p.utcOffsetMs)}</b>
              </div>
            )}
          </div>
          {p.deliveryLine === undefined ? (
            <strong dir={MONEY_DIR}>{p.total_minor === null ? '—' : money(p.total_minor)}</strong>
          ) : (
            <div className="dl-tot">
              <div className="tk-row" data-delivery-items="">
                <span>{t('cart.items_label')}</span>
                <span className="money" dir={MONEY_DIR}>
                  {p.total_minor === null ? '—' : money(p.total_minor)}
                </span>
              </div>
              {p.deliveryLine.charge_minor !== null && (
                <div className="tk-row" data-delivery-line="">
                  <span>{t('dl.v15.delivery_line')}</span>
                  <span className="money" dir={MONEY_DIR}>
                    {p.deliveryLine.charge_minor === 0 ? t('dl.charge_free') : money(p.deliveryLine.charge_minor)}
                  </span>
                </div>
              )}
              {p.deliveryLine.due !== null && p.deliveryLine.due.tax_minor !== null && (
                <div className="tk-row" data-delivery-tax="">
                  <span>{t('dl.v15.tax_line')}</span>
                  <span className="money" dir={MONEY_DIR}>
                    {money(p.deliveryLine.due.tax_minor)}
                  </span>
                </div>
              )}
              <strong dir={MONEY_DIR} data-delivery-total="">
                {p.deliveryLine.due === null ? '—' : money(p.deliveryLine.due.due_minor)}
              </strong>
            </div>
          )}
        </div>
        )}
        {/* ⚠️ 02b v1.0.42 DN-G7 (frame OrderNaanAfter): the promise is the round's; the naan waits for Send naan */}
        {p.afterNote === true && (
          <div className="dn-naan-note" data-naan-note="">
            {t('dn.c.naan_note')}
          </div>
        )}
        {p.day !== null ? (
          p.day
        ) : (
          <>
            {p.serve !== undefined && !empty && <ServeSwitch state={p.serve.state} onSet={p.serve.onSet} />}
            {!empty && !askInList && p.serveChoice}
            {/* L-CLIENT-6a item 8 (frame CartNote): a saved order note shows in the takeaway cart; its button edits it.
                ⚠️ 02a-DINE U2 (QA D1-18, 02a v1.1.14 §8 DN-7): and in the dine-in cart before Send */}
            {p.note !== undefined && (
              <div className="tk-note tk-note--set" data-note="">
                <Ico name="note" />
                <span className="tk-note__t" dir="auto">
                  {p.note}
                </span>
              </div>
            )}
            <div className="duo">
              <button type="button" className="btn" onClick={p.onNote}>
                {p.itemsLabel === true ? (
                  <>
                    <Ico name="note" />
                    {t(p.note === undefined ? 'c.note_add' : 'c.note_edit')}
                  </>
                ) : (
                  t(p.note === undefined ? 'cart.note' : 'c.note_edit')
                )}
              </button>
              {p.noHold !== true && <button type="button" className="btn" disabled={empty} onClick={p.onHold}>
                {t('cart.hold')}
                {p.holdKey === true && (
                  <>
                    {' '}
                    <span className="tk-kbd" dir="ltr">
                      F4
                    </span>
                  </>
                )}
              </button>}
              {/* L-CLIENT-6a item 5: Print check bill sits in the Note · Hold row, so Send keeps its room */}
              {p.itemsLabel === true && p.checkBill}
            </div>
            {p.itemsLabel !== true && p.checkBill}
            {p.pay !== undefined && p.problems === 0 ? (
              <PayActions pay={p.pay} off={empty || !p.canSend} onSend={p.onSend} />
            ) : (
              <button type="button" className="btn btn--primary btn--lg btn--block" disabled={empty || p.problems > 0 || !p.canSend} onClick={p.onSend}>
                <Ico name="send" />
                {sendLabel(p)}
              </button>
            )}
          </>
        )}
      </div>
      {p.overlay}
    </aside>
  );
}

/**
 * L-CLIENT-6a item 5 (frames HomeKiosk, CartTimeDelta, PickupLater, HomeOffline): the takeaway cart's Ready by — a green
 * panel "Ready by · Tell the customer 1:42 PM" with the reason line (what comes from the counter now), blue "Kitchen
 * times it for" with a pickup; without a time it says why (offline, day not started, not previewed yet). Under it the
 * line sum, labelled "Items" (02b v1.0.25 §8; 05 v1.0.35 §6.3a: not computeBill).
 */
function ReadyPanel(p: CartProps & { hideTime?: boolean }) {
  const later = p.readyLater === true;
  const counter = p.groups.find((g) => g.group.kind === 'counter');
  const kitchen = p.groups.some((g) => g.group.kind !== 'counter');
  const reason = counter !== undefined && kitchen && p.ready_by !== null && !later ? `${counter.lines.map((v) => nameOfLine(p.config, v)).join(' + ')}: ${t('cart.now')}` : null;
  const none = p.ready_by === null;
  const cls = ['tk-readyby', none ? 'tk-readyby--none' : later ? 'tk-readyby--later' : null].filter((c) => c !== null).join(' ');
  return (
    <>
      {p.hideTime !== true && (
      <div className={cls} data-ready="">
        <span className="tk-readyby__ic">
          <Ico name={later ? 'phone' : 'clock'} />
        </span>
        <div className="tk-readyby__t">
          {none ? (
            <b>{p.offline === true ? t('c.times_none') : p.day !== null ? t('c.times_day') : p.pickupBad === true ? t('c.times_pickup_bad') : t('cart.times_later')}</b>
          ) : (
            <>
              <small>{later ? t('c.ready_later') : `${t('c.ready_by')} · ${t('c.ready_by_sub')}`}</small>
              <b dir="ltr">{timeText(p.ready_by!, p.utcOffsetMs)}</b>
              {reason !== null && <span className="sub">{reason}</span>}
            </>
          )}
        </div>
      </div>
      )}
      {p.deliveryLine === undefined ? (
        <div className="tk-total">
          <span data-items-label="">{t('cart.items_label')}</span>
          <strong className="money" dir={MONEY_DIR}>
            {p.total_minor === null ? '—' : money(p.total_minor)}
          </strong>
        </div>
      ) : (
        // ⚠️ 12 v1.6 §8 (QA, owner 2026-12-20: delivery = the takeaway screen): Items, Delivery and the total due
        <div className="tk-total tk-total--dl" data-dl-tot="">
          <div className="tk-row" data-delivery-items="">
            <span data-items-label="">{t('cart.items_label')}</span>
            <span className="money" dir={MONEY_DIR}>
              {p.total_minor === null ? '—' : money(p.total_minor)}
            </span>
          </div>
          {p.deliveryLine.charge_minor !== null && (
            <div className="tk-row" data-delivery-line="">
              <span>{t('dl.v15.delivery_line')}</span>
              <span className="money" dir={MONEY_DIR}>
                {p.deliveryLine.charge_minor === 0 ? t('dl.charge_free') : money(p.deliveryLine.charge_minor)}
              </span>
            </div>
          )}
          {p.deliveryLine.due !== null && p.deliveryLine.due.tax_minor !== null && (
            <div className="tk-row" data-delivery-tax="">
              <span>{t('dl.v15.tax_line')}</span>
              <span className="money" dir={MONEY_DIR}>
                {money(p.deliveryLine.due.tax_minor)}
              </span>
            </div>
          )}
          <div className="tk-row tk-total__due">
            <span>{t('dl.qa.total')}</span>
            <strong className="money" dir={MONEY_DIR} data-delivery-total="">
              {p.deliveryLine.due === null ? '—' : money(p.deliveryLine.due.due_minor)}
            </strong>
          </div>
        </div>
      )}
    </>
  );
}

const nameOfLine = (config: BranchConfig, v: LineView) =>
  v.line.deal_id !== undefined ? (config.deals.find((d) => d.deal_id === v.line.deal_id)?.name ?? '') : (config.items.find((i) => i.item_id === v.line.item_id)?.name ?? '');

/** 02b-TK C3-1 (frames HomeKiosk, HomeOffline): Send · pay later (F9) and Send & pay (F8); offline pay later only. */
function PayActions({ pay, off, onSend }: { pay: NonNullable<CartProps['pay']>; off: boolean; onSend(): void }) {
  return (
    <>
      {!pay.online && <div className="tk-hint tk-hint--warn">{t('c.queued_pay')}</div>}
      <div className={pay.online && pay.payOnly !== true ? 'tk-acts' : 'tk-acts tk-acts--one'}>
        {pay.payOnly !== true && (
          <button type="button" className={pay.online ? 'tk-btn tk-btn--lg' : 'tk-btn tk-btn--xl tk-btn--primary'} disabled={off} onClick={onSend}>
            {t('c.send_later')} <span className="tk-kbd" dir="ltr">F9</span>
          </button>
        )}
        {pay.online && (
          <button type="button" className="tk-btn tk-btn--xl tk-btn--primary" disabled={off} onClick={pay.onSendPay}>
            {t('c.send_pay')} <span className="tk-kbd" dir="ltr">F8</span>
          </button>
        )}
      </div>
    </>
  );
}

/** 02-S10 sticky Send bar: total, "6 items · 8:27 PM", Send. */
export function SendBar(p: Pick<CartProps, 'count' | 'total_minor' | 'ready_by' | 'utcOffsetMs' | 'problems' | 'canSend' | 'onSend' | 'primary' | 'pay'> & { phoneTakeaway?: boolean; onHold?: () => void }) {
  const sub = fill(t('cart.items'), { n: String(p.count) }) + (p.ready_by === null ? '' : ` · ${timeText(p.ready_by, p.utcOffsetMs)}`);
  return (
    <div className={p.phoneTakeaway ? "sbar ph-bar" : "sbar"}>
      <div className="sbar__t">
        {/* ⚠️ 02b-TK L-CLIENT-4 item 3 (02b v1.0.25 §8; 05 v1.0.35 §8): the phone takeaway's line sum is "Items" */}
        {p.phoneTakeaway === true && <span className="muted" data-items-label="">{t('cart.items_label')}</span>}
        <b dir={MONEY_DIR}>{p.total_minor === null ? '—' : money(p.total_minor)}</b>
        <small>
          {p.phoneTakeaway ? (
            <>{t('v.ready_at')} <bdi className="ph-bar__time" dir="ltr">{p.ready_by === null ? '—' : timeText(p.ready_by, p.utcOffsetMs)}</bdi></>
          ) : sub}
        </small>
      </div>
      {/* ⚠️ 02b v1.0.62 DN-B85 (QA25T-10): the phone / portrait cart holds as the landscape cart (the same onHold) */}
      {p.onHold !== undefined && (
        <button type="button" className="btn btn--lg" data-sbar-hold="" disabled={p.count === 0} onClick={p.onHold}>
          {t('cart.hold')}
        </button>
      )}
      {p.pay !== undefined && p.problems === 0 ? (
        <>
          {p.pay.payOnly !== true && (
            <button type="button" className={p.pay.online ? 'btn btn--lg' : 'btn btn--primary btn--lg'} disabled={p.count === 0 || !p.canSend} onClick={p.onSend}>
              {t(p.phoneTakeaway ? 'cart.send_short' : 'c.send_later')}
            </button>
          )}
          {p.pay.online && (
            <button type="button" className="btn btn--primary btn--lg" disabled={p.count === 0 || !p.canSend} onClick={p.pay.onSendPay}>
              {t(p.phoneTakeaway ? 'c.phone_pay' : 'c.send_pay')}
            </button>
          )}
        </>
      ) : (
        <button type="button" className="btn btn--primary btn--lg" disabled={p.count === 0 || p.problems > 0 || !p.canSend} onClick={p.onSend}>
          <Ico name="send" />
          {p.problems > 0 ? fill(t('cart.fix_first'), { n: String(p.problems) }) : (p.primary ?? t('cart.send_short'))}
        </button>
      )}
    </div>
  );
}
