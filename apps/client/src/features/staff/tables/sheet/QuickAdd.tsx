import { useEffect, useRef, useState } from 'react';
import type { BranchConfig, ConfigItem } from '@pos/events';
import { newUlid } from '../../../../app/ulid';
import { t, type MessageKey } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { CloseX, Ico } from '../../../alerts/ui';
import type { SeatingOrder } from '../../orders/contracts';
import { money, MONEY_DIR } from '../../orders/money';
import { cartCount, cartTotal, configUnits, type Cart, type UnitOf } from '../../orders/order-screen/cart';
import { freezeSubmit, refusalText, sendOrder } from '../../orders/send/send';
import { useShell } from '../../shell/hooks';
import type { SeatingRef } from '../contracts';

// ⚠️ 02a v1.1.15 DN-22 §8 "Quick add" (frame QuickAdd P/L; test #116); 02b v1.0.42 DN-B14 / DN-G8 (§6.18c): "aur 4
// naan". Rows: this table's items already ordered (the sheet's `seating-orders` read, most units first), then the
// branch's top dine-in items (`top-items?order_type=dine_in&minutes=60`) not already listed; never a deal. Each row has
// the chips ×1 · ×2 · ×4 (a tapped chip is the row's quantity; the same chip again clears it); a sum line and the
// total; Full menu opens the order screen; Send sends ONE new round — 02b SubmitOrder for the seating, built by the
// order screen's own freezeSubmit (the same ids, money and bill as any round) and queued as any round (sendOrder).
// The spec names no choice step here: an item with modifier groups, a weighed or non-piece item is left out — the
// full menu's sheet handles it (as the order screen's tile tap opens a sheet for it).

export interface QuickAddProps {
  code: string;
  floorName: string | null;
  guests: number | null;
  billAsked: boolean;
  seating: SeatingRef;
  /** the sheet's own seating-orders read */
  orders: SeatingOrder[];
  /** the round number this send makes (2 = "2nd order") */
  nextRound: number;
  onClose(): void;
  onFullMenu(): void;
  onSent(): void;
}

export type QuickQty = 1 | 2 | 4;
const CHIPS: readonly QuickQty[] = [1, 2, 4];

export interface QuickRow {
  item_id: string;
  name: string;
  price_minor: number;
  /** live units of this item on the table; null = a top item not ordered here */
  on_table: number | null;
}

/** A plain piece item a tap can add as it is (the order screen's tile rule): no choices, no weight, sold by the piece. */
function plainItem(item: ConfigItem | undefined): item is ConfigItem {
  return item !== undefined && item.modifier_group_ids.length === 0 && !item.requires_weighing && item.sale_unit === 'piece';
}

/**
 * DN-B14: the seating's `item` lines (not cancelled orders; no deal headers or parts, option children or return lines —
 * the top-items rule, §6.18c) summed by item, most live units first (ties: first ordered first); then the top items
 * not already listed. Only plain items of the current menu; ids no longer on it are skipped.
 */
export function quickAddRows(config: BranchConfig, orders: readonly SeatingOrder[], top: readonly string[]): QuickRow[] {
  const byId = new Map(config.items.map((i) => [i.item_id, i]));
  const units = new Map<string, number>();
  for (const o of orders) {
    if (o.cancelled) continue;
    for (const l of o.lines) {
      if (l.line_kind !== 'item' || l.item_id === null || l.return_of !== null) continue;
      units.set(l.item_id, (units.get(l.item_id) ?? 0) + l.live_units);
    }
  }
  const rows: QuickRow[] = [];
  const row = (item: ConfigItem, on_table: number | null): QuickRow => ({ item_id: item.item_id, name: item.name, price_minor: item.price_minor, on_table });
  for (const [item_id, n] of [...units.entries()].filter(([, n]) => n > 0).sort(([, a], [, b]) => b - a)) {
    const item = byId.get(item_id);
    if (plainItem(item)) rows.push(row(item, n));
  }
  for (const item_id of top) {
    const item = byId.get(item_id);
    if (plainItem(item) && !rows.some((r) => r.item_id === item_id)) rows.push(row(item, null));
  }
  return rows;
}

/** "2nd" (en); the Urdu text carries the bare number ("آرڈر 2"). */
export function ordinalText(n: number): string {
  const tens = n % 100;
  const suffix: MessageKey = tens >= 11 && tens <= 13 ? 'dn.qa.nth_th' : n % 10 === 1 ? 'dn.qa.nth_st' : n % 10 === 2 ? 'dn.qa.nth_nd' : n % 10 === 3 ? 'dn.qa.nth_rd' : 'dn.qa.nth_th';
  return fill(t(suffix), { n: String(n) });
}

export function QuickAdd({ code, floorName, guests, billAsked, seating, orders, nextRound, onClose, onFullMenu, onSent }: QuickAddProps) {
  const shell = useShell();
  const shellRef = useRef(shell);
  shellRef.current = shell;
  const [top, setTop] = useState<string[]>([]);
  const [chosen, setChosen] = useState<ReadonlyMap<string, QuickQty>>(new Map());
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  // DN-G8: branch-wide top dine-in items of the last hour; an older hub (no route) or a failed read → the seating's rows only
  useEffect(() => {
    let live = true;
    const read = shellRef.current.orders.topItems;
    if (read === undefined) return;
    void read({ order_type: 'dine_in', minutes: 60 })
      .then((r) => {
        if (live && r.ok) setTop(r.data.items.map((i) => i.item_id));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const config = shell.config.snapshot();
  const rows = config === null ? [] : quickAddRows(config, orders, top);
  const lines = rows.flatMap((r) => {
    const q = chosen.get(r.item_id);
    return q === undefined ? [] : [{ item_id: r.item_id, quantity: q }];
  });
  const cartOf = (key: () => string): Cart => ({ lines: lines.map((l) => ({ key: key(), item_id: l.item_id, quantity: l.quantity, options: [] })) });
  const shown = cartOf(() => '');
  const units: UnitOf = config === null ? () => null : configUnits(config);
  const total = config === null ? null : cartTotal(config, shown, units);
  const count = cartCount(shown, units);

  const tap = (item_id: string, q: QuickQty) => {
    if (sending.current) return;
    setChosen((prev) => {
      const next = new Map(prev);
      if (next.get(item_id) === q) next.delete(item_id);
      else next.set(item_id, q);
      return next;
    });
  };

  const send = async () => {
    if (sending.current || config === null || lines.length === 0) return;
    sending.current = true;
    setBusy(true);
    // S6b-5 (05 v1.0.54 R5-1): the round is for the open bill this table has (as the order screen's Send)
    const open = orders.find((o) => !o.cancelled && !o.billed);
    const payload = freezeSubmit(cartOf(newUlid), { order_type: 'dine_in', table_id: seating.table_id, seating_id: seating.seating_id }, newUlid(), open === undefined ? {} : { bill_order_id: open.order_id });
    const s = shellRef.current;
    const outcome = await sendOrder(s.enqueue, payload, fill(t('send.label_table'), { table: code })).catch(() => null);
    sending.current = false;
    setBusy(false);
    if (outcome === null) return s.toasts.show({ text: t('send.failed'), tone: 'warn' });
    switch (outcome.kind) {
      case 'sent':
        s.toasts.show({ text: fill(t('dn.qa.sent'), { c: code }), tone: 'ok' });
        return onSent();
      case 'queued':
        s.toasts.show(outcome.logged === true ? { text: t('queue.in_log'), tone: 'warn' } : { text: t('tables.toast.queued'), tone: 'info' });
        return onSent();
      case 'day_not_open':
        return s.toasts.show({ text: t('billing.shift.day_not_open'), tone: 'warn' });
      default:
        // refused / needs_hub: the sheet and the choices stay; the reason by its code (the order screen's words)
        return s.toasts.show({ text: refusalText(config, outcome, s.clock.utcOffsetMs), tone: 'warn' });
    }
  };

  const title = fill(t('dn.qa.title'), { c: code });
  const sub = [floorName, guests === null ? null : fill(t('dn.seat.guests'), { g: String(guests) }), t(billAsked ? 'dn.qa.bill_asked' : 'dn.qa.bill_no')].filter((x) => x !== null && x !== '').join(' · ');
  const scrim = shell.phone || shell.portrait ? 'scrim scrim--sheet scrim--route' : 'scrim scrim--side scrim--route';

  return (
    <div className={scrim}>
      <section
        className="tv dn-sh dn-qadd"
        role="dialog"
        aria-modal="true"
        data-route-sheet=""
        data-quick-add=""
        aria-label={title}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !sending.current) onClose();
        }}
      >
        <div className="dn-sh__h">
          <span className="dn-code" dir="ltr">
            {code}
          </span>
          <div className="dn-sh__t">
            <b>{title}</b>
            <small>{sub}</small>
          </div>
          <CloseX onClose={onClose} />
        </div>
        <div className="dn-sh__b">
          <p className="dn-qadd__lead">{t('dn.qa.lead')}</p>
          {rows.length === 0 ? (
            <p className="dn-qadd__lead">{t('dn.qa.empty')}</p>
          ) : (
            <div className="dn-qa">
              {rows.map((r) => {
                const q = chosen.get(r.item_id);
                const price = money(r.price_minor);
                return (
                  <div key={r.item_id} className={`dn-qar${q === undefined ? '' : ' is-sel'}`}>
                    <div className="dn-qar__n">
                      <b>{r.name}</b>
                      <small>{r.on_table === null ? price : fill(t('dn.qa.on_table'), { m: price, n: String(r.on_table) })}</small>
                    </div>
                    <div className="dn-qx" role="group" aria-label={r.name} dir="ltr">
                      {CHIPS.map((n) => (
                        <button key={n} type="button" className={`num${q === n ? ' is-sel' : ''}`} aria-pressed={q === n} disabled={busy} onClick={() => tap(r.item_id, n)}>
                          ×{n}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <button type="button" className="tk-btn tk-btn--lg tk-btn--block" disabled={busy} onClick={onFullMenu}>
            <Ico name="note" />
            {t('dn.qa.menu')}
          </button>
        </div>
        <div className="dn-sh__f">
          {lines.length > 0 && (
            <div className="tk-total">
              <span>{fill(t('cart.items'), { n: String(count) })}</span>
              {total !== null && (
                <span className="money" dir={MONEY_DIR}>
                  {money(total)}
                </span>
              )}
            </div>
          )}
          <button type="button" className="tk-btn tk-btn--primary tk-btn--xl tk-btn--block" disabled={busy || lines.length === 0} onClick={() => void send()}>
            <Ico name="send" />
            {fill(t('dn.qa.send'), { c: code, nth: ordinalText(nextRound) })}
          </button>
        </div>
      </section>
    </div>
  );
}
