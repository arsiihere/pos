import { configForType, type BranchConfig } from '@pos/events';
import { useEffect, useMemo, useState } from 'react';
import { navigate } from '../../../../app/router';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { timeText } from '../../../alerts/labels';
import { useShell } from '../../shell/hooks';
import { orderHref } from '../../shell/routes';
import { floorHref } from '../../tables/map/filters';
import type { Draft } from '../contracts';
import { MONEY_DIR, money } from '../money';
import { cartCount, cartTotal } from './cart';
import { useDrafts } from './OrderScreen';
import { toCart } from '../send/send';
import { createStockMirror } from '../live/stock-mirror';
import { newUlid } from '../../../../app/ulid';
import { heldDineHref, heldOnDevice } from './held-list';
import { hideName, hidePhone } from '../takeaway/mask';
import { TakeawayHome } from '../takeaway/TakeawayHome';
import { TkIco } from '../takeaway/icons';
import { Ico } from '../../../alerts/ui';
import { Sheet } from '../view/LineActions';
import type { Cart } from './cart';
import { RefusedRound, useRefusedRounds } from '../queue/QueuedPaidNotice';
import { chargeOf } from '../delivery/shared/intake-model';

/**
 * ⚠️ 12 v1.6 §8 (QA item 5, owner 2026-12-20; v1.5 Hold row "held drafts keep the delivery block"): a held delivery
 * reads as a delivery — "Delivery · name (or phone) · area" — and its amount is the items plus the area's charge.
 */
export function heldDeliveryOf(config: BranchConfig | null, cart: Cart | null, items_minor: number | null, seesContact: boolean): { what: string; total_minor: number | null } | null {
  const d = cart?.delivery;
  if (d === undefined) return null;
  const area = config?.delivery?.areas.find((a) => a.area_id === d.area_id)?.name ?? null;
  const typed = d.customer_name?.trim() ?? '';
  const who = typed !== '' ? (seesContact ? typed : hideName(typed)) : d.phone === undefined ? null : seesContact ? d.phone : hidePhone(d.phone);
  const charge = config?.delivery == null || items_minor === null ? null : chargeOf(config.delivery, d.area_id, items_minor);
  return { what: [t('order.delivery'), who, area].filter((x): x is string => x !== null && x !== '').join(' · '), total_minor: items_minor === null ? null : items_minor + (charge ?? 0) };
}

// 02-S08 Held (02b §8 Ordering screen "Hold (device draft)"; CHANGES Q11): the orders held on this screen, newest
// first; Resume opens it again (no longer held), Discard drops it. A held draft does not keep the table locked (the
// lock is released when the screen is left).
// 02b-TK C2-5 (02b-tk CHANGES §3 Held, frame HeldDrawer; ruling R3): a counter is shared — everyone signed in on
// this device sees its held takeaway / parking drafts, with who held it and when (held-list.ts); Resume makes the
// draft the resumer's. The customer's name and phone are masked ("U•••", "••• 4567") for anyone without
// view-customer-contact. A held dine-in draft stays with the person who held it.

/** "held 8:02 PM" with the time kept LTR inside an Urdu sentence. */
function heldAt(time: string) {
  const [before, after] = t('held.at').split('{time}');
  return (
    <>
      {before}
      <span dir="ltr" className="num">
        {time}
      </span>
      {after}
    </>
  );
}

// ⚠️ 02b-TK L-CLIENT-6b item 2 (frame HeldDrawer, MAPPING TK-S04; 02b §8 Held, G-6): opened from the takeaway
// screen, Held is a right drawer OVER the order screen (queue, menu and cart stay behind the scrim), not a page.
// Where the route came from decides: the hash it left (HashChangeEvent.oldURL). Any other way in keeps the page.
let heldFrom: string | null = null;
if (typeof window !== 'undefined')
  window.addEventListener('hashchange', (e) => {
    const to = new URL(e.newURL).hash;
    if (to === '#/held') heldFrom = new URL(e.oldURL).hash.replace(/^#/, '');
  });

/** The route was left from the takeaway order screen (the Takeaway tab or a takeaway draft). */
export function heldOverTakeaway(from: string | null): boolean {
  return from !== null && (from === '/takeaway' || from.startsWith('/takeaway?') || from.startsWith('/order/takeaway/'));
}

export function HeldRoute() {
  // ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-25): the page has a Back — to where Held was opened from, else the floor
  if (!heldOverTakeaway(heldFrom)) return <Held {...(heldFrom === null || heldFrom === '/held' ? {} : { from: heldFrom })} />;
  const back = heldFrom!;
  return (
    <>
      <TakeawayHome />
      <Held drawer onClose={() => navigate(back)} />
    </>
  );
}

/** "Half karahi · 4 roghni naan · 2 paye": the held cart's lines as the queue row's summary (≤ 6). */
export function heldSummary(config: BranchConfig | null, cart: Cart | null): string {
  if (config === null || cart === null) return '';
  return cart.lines
    .slice(0, 6)
    .map((l) => {
      const name = l.item_id !== undefined ? (config.items.find((i) => i.item_id === l.item_id)?.name ?? '') : (config.deals.find((d) => d.deal_id === l.deal_id)?.name ?? '');
      return l.quantity !== null && l.quantity > 1 && (l.deal_id !== undefined || config.items.find((i) => i.item_id === l.item_id)?.sale_unit === 'piece') ? `${l.quantity}× ${name}` : name;
    })
    .filter((n) => n !== '')
    .join(' · ');
}

export function Held({ drawer = false, onClose, from }: { drawer?: boolean; onClose?: () => void; from?: string } = {}) {
  const shell = useShell();
  const drafts = useDrafts();
  const [list, setList] = useState<Draft[] | null>(null);
  const staffId = shell.me?.staff_id ?? null;
  const deviceId = shell.device.id;
  useEffect(() => {
    if (staffId === null) return;
    let live = true;
    heldOnDevice(drafts, deviceId, staffId)
      .then((all) => live && setList(all))
      .catch(() => live && setList([]));
    return () => {
      live = false;
    };
  }, [drafts, deviceId, staffId]);
  const config: BranchConfig | null = shell.config.snapshot();
  // 01c V20: counts and totals by the day-frozen sale unit, as the cart and the hub bill them (the stock mirror's)
  const mirror = useMemo(() => createStockMirror({ live: shell.live, snapshot: () => shell.config.snapshot(), hubNow: () => shell.clock.nowMs() }), [shell.live, shell.config, shell.clock]);
  useEffect(() => () => mirror.dispose(), [mirror]);
  const units = (id: string) => mirror.saleUnit(id);
  // the round each held dine-in order would be (02-S08 "F2 · Round 3"): the seating's orders + 1
  const [rounds, setRounds] = useState<Record<string, number>>({});
  useEffect(() => {
    let live = true;
    for (const d of list ?? []) {
      if (d.order_type !== 'dine_in' || d.seating_id === undefined) continue;
      const seating = d.seating_id;
      void shell.orders.seatingOrders(seating).then((a) => live && a.ok && setRounds((r) => ({ ...r, [seating]: a.data.orders.length + 1 })));
    }
    return () => {
      live = false;
    };
  }, [list, shell.orders]);
  // who held each one: this person, or a name from the staff roster (read once when another's draft is listed)
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const needNames = (list ?? []).some((d) => d.staff_id !== staffId);
  useEffect(() => {
    if (!needNames || names.size > 0) return;
    let live = true;
    // a failed or missing roster leaves the names out (the row still shows when it was held)
    void Promise.resolve()
      .then(() => shell.api.roster())
      .then((a) => live && a.ok && setNames(new Map(a.data.staff.map((p) => [p.staff_id, p.display_name]))))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [needNames, names.size, shell.api]);
  const heldBy = (d: Draft) => (d.staff_id === staffId ? (shell.me?.name ?? null) : (names.get(d.staff_id) ?? null));
  const seesContact = shell.permissions.allowed('view-customer-contact');
  const resume = async (d: Draft) => {
    if (staffId === null) return;
    // another person's held takeaway / parking draft becomes this person's (it is listed under their name now)
    if (d.staff_id !== staffId) {
      await drafts.put({ ...d, staff_id: staffId, held: false }).catch(() => undefined);
      return navigate(orderHref(d.order_type, d.draft_id));
    }
    // one open draft per seating: a dine-in order taken again since (or a comp-it round) gets the held lines added
    const all = await drafts.list(deviceId, staffId).catch(() => [] as Draft[]);
    // ⚠️ 02b v1.0.42 DN-2: a free-table draft (no seating yet) is matched by its table, and opens on the free route
    const open =
      d.order_type === 'dine_in'
        ? all.find((x) => !x.held && x.order_type === 'dine_in' && x.draft_id !== d.draft_id && (d.free_table === true ? x.free_table === true && x.table_id === d.table_id : x.seating_id === d.seating_id))
        : undefined;
    const held = toCart(d.cart, newUlid);
    const into = open === undefined ? null : toCart(open.cart, newUlid);
    if (open !== undefined && held !== null && into !== null) {
      const { food_minor: said, ...kin } = open;
      // 20 P-11: the sum the two carts said together
      await drafts.put({ ...kin, ...(said === undefined || d.food_minor === undefined ? {} : { food_minor: said + d.food_minor }), cart: { ...into, lines: [...into.lines, ...held.lines] }, updated_at: Math.floor(shell.clock.nowMs()) }).catch(() => undefined);
      await drafts.remove(d.draft_id).catch(() => undefined);
    } else await drafts.put({ ...d, held: false }).catch(() => undefined);
    // ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-5): the route carries the draft's table — a seating gone meanwhile offers the table's
    // current order or Back, never a dead end (⚠️ 02a v1.1.33 DN-102: `heldDineHref`, with Open orders)
    navigate(d.order_type === 'dine_in' ? heldDineHref(d) : orderHref(d.order_type, d.draft_id));
  };
  const discardNow = async (d: Draft) => {
    await drafts.remove(d.draft_id).catch(() => undefined);
    setList((l) => (l ?? []).filter((x) => x.draft_id !== d.draft_id));
  };
  // ⚠️ R-5 (owner ruling, QA R3-12): throwing a held order away asks first (it was never sent; there is no undo)
  const [asking, setAsking] = useState<Draft | null>(null);
  const discard = async (d: Draft) => setAsking(d);
  const ask =
    asking === null ? null : (
      // ⚠️ 12 v1.6 (QA R3-20): the staff screen's own dialog (scrim, box, buttons); the owner pages' ConfirmDialog had no
      // styles here and showed as bare words
      <div data-held-discard-ask={asking.draft_id}>
        <Sheet
          title={t('held.discard_ask.title')}
          onClose={() => setAsking(null)}
          actions={
            <>
              <button type="button" className="btn" onClick={() => setAsking(null)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn btn--danger"
                onClick={() => {
                  const d = asking;
                  setAsking(null);
                  void discardNow(d);
                }}
              >
                {t('h.discard')}
              </button>
            </>
          }
        >
          <p>{fill(t('held.discard_ask.body'), { items: heldSummary(config, config === null ? null : toCart(asking.cart, newUlid)) })}</p>
        </Sheet>
      </div>
    );
  const rows = list ?? [];
  // ⚠️ 02b QA19-33: a refused queued round waits here too (its card: Start a new bill / Seat again / Discard)
  const refused = useRefusedRounds();
  const tableName = (table_id: string | undefined): string | null => {
    const map = shell.live.part('tables') as { floors?: Array<{ zones: Array<{ tables: Array<{ table_id: string; name: string }> }> }> } | undefined;
    for (const f of map?.floors ?? []) for (const z of f.zones) for (const tb of z.tables) if (tb.table_id === table_id) return tb.name;
    return null;
  };
  if (drawer) {
    const takeaway = rows.filter((d) => d.order_type !== 'dine_in');
    return (
      <>
        <button type="button" className="tk-scrim--fixed" aria-label={t('common.close')} onClick={onClose} />
        <section className="tk-drawer tk-held" role="dialog" aria-modal="true" aria-labelledby="held-t">
          <div className="tk-drawer__h">
            <span className="tk-empty__ic tk-held__ic">
              <TkIco name="pause" />
            </span>
            <h2 id="held-t">
              {t('h.title')} · <span className="num" dir="ltr">{takeaway.length}</span>
            </h2>
            <button type="button" className="tk-x" aria-label={t('common.close')} onClick={onClose}>
              <Ico name="x" />
            </button>
          </div>
          <div className="tk-drawer__b">
            {takeaway.map((d) => {
              const cart = config === null ? null : toCart(d.cart, newUlid);
              const total = cart === null || config === null ? null : cartTotal(configForType(config, d.order_type), cart, units);
              const name = cart?.takeaway?.customer_name === undefined ? null : seesContact ? cart.takeaway.customer_name : hideName(cart.takeaway.customer_name);
              const dl = d.order_type === 'delivery' ? (heldDeliveryOf(config, cart, total, seesContact) ?? { what: t('order.delivery'), total_minor: total }) : null; // nothing of the caller yet: still a delivery
              const who = dl !== null ? dl.what : d.order_type === 'parking' ? `${t('order.parking')} · ${cart?.parking?.car_number ?? ''}` : (name ?? t('order.takeaway'));
              const due = dl !== null ? dl.total_minor : total;
              const by = heldBy(d);
              const time = timeText(d.updated_at, shell.clock.utcOffsetMs);
              const [before, after] = t('h.at').split('{time}');
              return (
                <div className="tk-il tk-held__row" key={d.draft_id} data-draft={d.draft_id}>
                  <span className="tk-tok tk-tok--q">
                    <TkIco name="pause" />
                  </span>
                  <div className="tk-il__n">
                    <b>
                      <bdi>{who}</bdi> · <span dir={MONEY_DIR}>{due === null ? '—' : money(due)}</span>
                    </b>
                    <small>{heldSummary(config, cart)}</small>
                    <small>
                      {before}
                      <span dir="ltr" className="num">
                        {time}
                      </span>
                      {after}
                      {by !== null && <> · {fill(t('h.by'), { name: by })}</>}
                    </small>
                  </div>
                  <button type="button" className="tk-btn tk-btn--primary" onClick={() => void resume(d)}>
                    {t('h.resume')}
                  </button>
                  <button type="button" className="tk-btn tk-btn--quiet tk-held__trash" aria-label={`${t('h.discard')} · ${who}`} onClick={() => void discard(d)}>
                    <TkIco name="trash" />
                  </button>
                </div>
              );
            })}
            {takeaway.length === 0 && list !== null && (
              <div className="tk-empty">
                <b>{t('h.empty')}</b>
              </div>
            )}
            <div className="tk-hint" role="note">
              <TkIco name="info" />
              {t('h.not_kitchen')}
            </div>
          </div>
        </section>
        {ask}
      </>
    );
  }
  // ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-25): "Everyone on this counter sees these" only on a counter (cashier kiosk)
  const shared = shell.device.type === 'cashier_kiosk';
  return (
    <section className="lcard">
      <div className="lcard__h">
        <button type="button" className="btn btn--quiet" data-held-back="" onClick={() => navigate(from ?? floorHref(null))}>
          <Ico name="back" />
          {t('shell.back')}
        </button>
        <h2>{t('held.title')}</h2>
        <span className="cnt num">{rows.length + refused.length}</span>
        <span className="end muted">{t(shared ? 'h.shared' : 'held.on_device')}</span>
      </div>
      <div className="lcard__b">
        {refused.map((r) => (
          <RefusedRound key={r.e.entry_id} e={r.e} kind={r.kind} tile={r.tile} drafts={drafts} />
        ))}
        {rows.map((d) => {
          const cart = config === null ? null : toCart(d.cart, newUlid);
          const total = cart === null || config === null ? null : cartTotal(configForType(config, d.order_type), cart, units);
          // R3: the name and phone as typed only for view-customer-contact holders
          const name = cart?.takeaway?.customer_name === undefined ? null : seesContact ? cart.takeaway.customer_name : hideName(cart.takeaway.customer_name);
          const phone = cart?.takeaway?.phone === undefined ? null : seesContact ? cart.takeaway.phone : hidePhone(cart.takeaway.phone);
          const by = heldBy(d);
          const dl = d.order_type === 'delivery' ? (heldDeliveryOf(config, cart, total, seesContact) ?? { what: t('order.delivery'), total_minor: total }) : null; // nothing of the caller yet: still a delivery
          const due = dl !== null ? dl.total_minor : total;
          const what = dl !== null ? dl.what : d.order_type === 'takeaway' ? [t('order.takeaway'), name].filter((x) => x !== null).join(' · ') : d.order_type === 'parking' ? `${t('order.parking')} · ${cart?.parking?.car_number ?? ''}` : [d.table_name ?? tableName(d.table_id) ?? t('held.dine_in'), d.seating_id === undefined || rounds[d.seating_id] === undefined ? null : fill(t('order.round'), { n: String(rounds[d.seating_id]) })].filter((x) => x !== null).join(' · ');
          return (
            <div className="ql" key={d.draft_id}>
              {/* ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-25): the grid's first (52 px) cell is the row's icon — the text never squashes into it */}
              <span className="ql__ic" aria-hidden="true">
                <Ico name="clock" />
              </span>
              <div>
                {/* ⚠️ 02b v1.0.30 QK-7 (BUG-24): the customer's name is its own isolated run, never mixed into the label */}
                <b dir="auto">{d.order_type === 'takeaway' && name !== null ? <>{t('order.takeaway')} · <bdi>{name}</bdi></> : what}</b>
                <small>
                  {fill(t('cart.items'), { n: String(cart === null ? 0 : cartCount(cart, units)) })} · <span dir={MONEY_DIR}>{due === null ? '—' : money(due)}</span>
                  {phone !== null && (
                    <>
                      {' · '}
                      <span dir="ltr" className="num">
                        {phone}
                      </span>
                    </>
                  )}
                </small>
                {by !== null && <small dir="auto">{fill(t('h.by'), { name: by })}</small>}
              </div>
              <span className="t">
                {heldAt(timeText(d.updated_at, shell.clock.utcOffsetMs))}
              </span>
              <div className="ql__b">
                <button type="button" className="btn" onClick={() => void resume(d)}>
                  {t('held.resume')}
                </button>
                <button type="button" className="btn btn--quiet" onClick={() => void discard(d)}>
                  {t('held.discard')}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {ask}
    </section>
  );
}
