import { lineQtyText } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { timeText } from '../../../alerts/labels';
import { Dialog, Ico, Ring } from '../../../alerts/ui';
import type { CarType, SubmitResult } from '../contracts';
import type { Cart, CartLine } from '../order-screen/cart';

// 02-D07 (handoff Sending, Sent, SentToken, SentParking, SentQueued, SentZoneEmpty; 02b §8 Ordering screen, Types,
// Queue, §10 #35 / #36): "Sending to the kitchen…" until the hub's 2xx — never "Sent" before it; then the final
// times with "Time updated: Karahi 8:29 PM", or the big token (takeaway) / the plate (parking); a zone line the
// zone could not serve "Zone empty — Raita sent to the kitchen" (once, with this result); offline "Not sent yet"
// (the token comes after sending). An already-accepted send (own pending id, no result) is shown as Sent.

export type SendView =
  | { kind: 'sending'; sub: string }
  | {
      kind: 'sent';
      result: SubmitResult | undefined;
      cart: Cart;
      updated: { name: string; eta_ms: number } | null;
      zone_empty: string[];
      /** ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-32): lines held on the bill with this Send (`after`: the naan-after-karahi round) */
      held?: { lines: CartLine[]; after: boolean };
    }
  /** `logged`: it went straight to the queue log (IR-12) — "Send again" there, not when the hub is back */
  | { kind: 'queued'; logged?: true }
  /** ⚠️ 02b v1.0.47 DN-B51 (QA13-2): no answer yet — "Not sure it was sent · Checking…" (the hub is asked by the same id) */
  | { kind: 'checking'; sub: string }
  /** ⚠️ 02b v1.0.47 DN-B51 (QA13-2): sent, re-checked, still no answer — "Not sent · Send again" (the cart is kept with
   *  its ids; Send again sends exactly them). Its Send again is this dialog's own button: nothing covers it */
  | { kind: 'not_sent'; sub: string };

export interface SendDialogProps {
  view: SendView;
  config: BranchConfig;
  order_type: 'dine_in' | 'takeaway' | 'parking';
  utcOffsetMs: number;
  /** the identity line ("F4 + F5 · Round 2") */
  title: string | null;
  sheet: boolean;
  onDone(): void;
  onNew(): void;
  /** ⚠️ 02b v1.0.47 DN-B51: "Send again" of the not_sent view (the same command id) */
  onSendAgain?(): void;
  /** ⚠️ 02b v1.0.47 DN-B51: close the not_sent view, the cart stays (with Send again on the screen) */
  onKeep?(): void;
}

const CAR: Record<CarType, 'order.parking.small' | 'order.parking.sedan' | 'order.parking.large'> = { mini: 'order.parking.small', sedan: 'order.parking.sedan', large: 'order.parking.large' };

export function nameOf(config: BranchConfig, cart: Cart, key: string): { q: string; name: string; held: string } {
  const line = cart.lines.find((l) => l.key === key);
  if (line === undefined) return { q: '', name: '', held: '' };
  const name = line.deal_id !== undefined ? (config.deals.find((d) => d.deal_id === line.deal_id)?.name ?? '') : (config.items.find((i) => i.item_id === line.item_id)?.name ?? '');
  // ⚠️ 02b v1.0.64 DN-B91 (07 QA4: a 0.7 kg line read "700×"): the one quantity text — "2×", "0.7 kg"
  const sale_unit = line.deal_id !== undefined ? 'piece' : (config.items.find((i) => i.item_id === line.item_id)?.sale_unit ?? 'piece');
  const q = line.quantity === null && sale_unit === 'piece' ? '' : (lineQtyText({ sale_unit, quantity: line.quantity, units: line.quantity ?? 1 }, { kg: t('quantity.kg'), l: t('line.unit_l') }) ?? '');
  return { q, name, held: sale_unit === 'piece' ? (line.quantity === null ? '' : String(line.quantity)) : q };
}

export function SendDialog(p: SendDialogProps) {
  const noop = () => {};
  if (p.view.kind === 'sending')
    return (
      <Dialog sheet={p.sheet} labelledBy="send-t" onClose={noop}>
        <div className="done" aria-live="polite">
          <Ring size={110} pct={null} tone="brand">
            <Ico name="send" />
          </Ring>
          <strong id="send-t">{t('send.sending')}</strong>
          <span>{p.view.sub}</span>
        </div>
      </Dialog>
    );
  // ⚠️ 02b v1.0.47 DN-B51 (QA13-2 MAJOR): never "Sending…" forever, never lost
  if (p.view.kind === 'checking')
    return (
      <Dialog sheet={p.sheet} labelledBy="send-t" onClose={noop}>
        <div className="done" aria-live="polite" data-send="checking">
          <Ring size={110} pct={null} tone="warn">
            <Ico name="send" />
          </Ring>
          <strong id="send-t">{t('send.unsure')}</strong>
          <span>{t('send.checking')}</span>
          <span>{p.view.sub}</span>
        </div>
      </Dialog>
    );
  if (p.view.kind === 'not_sent')
    return (
      <Dialog sheet={p.sheet} labelledBy="send-t" onClose={p.onKeep ?? noop}>
        <div className="done" role="alert" data-send="not_sent">
          <Ring size={110} pct={null} tone="warn">
            <Ico name="wifioff" />
          </Ring>
          <strong id="send-t">{t('send.not_sent')}</strong>
          <span>{t('send.not_sent_sub')}</span>
          <span>{p.view.sub}</span>
        </div>
        <div className="acts">
          <button type="button" className="btn" onClick={p.onKeep}>
            {t('send.keep')}
          </button>
          <button type="button" className="btn btn--primary" onClick={p.onSendAgain}>
            {t('dn.send.retry')}
          </button>
        </div>
      </Dialog>
    );
  if (p.view.kind === 'queued')
    return (
      <Dialog sheet={p.sheet} labelledBy="send-t" onClose={p.onDone}>
        <div className="done">
          <Ring size={110} pct={null} tone="warn">
            <Ico name="wifioff" />
          </Ring>
          <strong id="send-t">{t(p.view.logged === true ? 'queue.title' : 'send.not_yet')}</strong>
          {/* ⚠️ 05 v1.0.58 QA6 NIT: "Token after sending." never on a dine-in order (takeaway and parking keep it) */}
          <span>{t(p.view.logged === true ? 'queue.in_log' : p.order_type !== 'dine_in' ? 'send.not_yet_sub' : 'send.not_yet_sub_no_token')}</span>
        </div>
        {/* ⚠️ 02b v1.0.47 DN-B51 (QA13-2): a dine-in order waiting to send offers Send again (the same command id) */}
        {p.view.logged !== true && p.order_type === 'dine_in' && p.onSendAgain !== undefined ? (
          <div className="acts">
            <button type="button" className="btn" onClick={p.onDone}>
              {t('draft.ok')}
            </button>
            <button type="button" className="btn btn--primary" onClick={p.onSendAgain}>
              {t('dn.send.retry')}
            </button>
          </div>
        ) : (
          <div className="acts acts--1">
            <button type="button" className="btn btn--primary" onClick={p.onDone}>
              {t('draft.ok')}
            </button>
          </div>
        )}
      </Dialog>
    );

  const { result, cart, updated, zone_empty, held } = p.view;
  // ⚠️ 02b v1.0.52 DN-B64 (QA17-21): a group made only of counter-station lines (served as ready: the kit's drinks,
  // sweets) is not the food's — its lines are listed under "From the counter" with their own time, and the header's
  // "Food together at" is the latest promise of the groups holding food (all groups' when there is none)
  const counterItem = (key: string) => {
    const line = cart.lines.find((l) => l.key === key.replace(/-p\d+$/, ''));
    const item = line === undefined ? undefined : p.config.items.find((i) => i.item_id === line.item_id);
    return item !== undefined && p.config.stations.some((s) => s.station_id === item.station_id && (s as { is_counter?: boolean }).is_counter === true);
  };
  const counterGroup = (g: { order_item_ids: string[] }) => g.order_item_ids.length > 0 && g.order_item_ids.every(counterItem);
  const foodGroups = result?.groups.filter((g) => !counterGroup(g)) ?? [];
  const promise = result === undefined || result.groups.length === 0 ? null : Math.max(...(foodGroups.length > 0 ? foodGroups : result.groups).map((g) => g.promise_ms));
  const atCounter = (id: string) => foodGroups.length > 0 && result?.groups.some((g) => counterGroup(g) && g.order_item_ids.includes(id)) === true;
  // ⚠️ 02b v1.0.51 DN-B59 (QA16-18 MINOR): a line of a served-together group shows its group's promise — the time in the
  // header ("Food together at 11:38 PM"), never the kitchen's own ready time (11:35 PM) beside it
  const lineAt = (l: { order_item_id: string; eta_ms: number | null }): number => result?.groups.find((g) => g.order_item_ids.includes(l.order_item_id))?.promise_ms ?? (l.eta_ms as number);
  const done = (
    <button type="button" className="btn btn--primary" onClick={p.onDone}>
      <Ico name="check" />
      {t('send.done')}
    </button>
  );
  if (p.order_type !== 'dine_in' && result !== undefined) {
    const by = promise === null ? '' : ` · ${fill(t('send.ready_by'), { time: timeText(promise, p.utcOffsetMs) })}`;
    return (
      <Dialog sheet={p.sheet} labelledBy="send-t" onClose={p.onDone}>
        <div className="token">
          {p.order_type === 'takeaway' ? (
            <>
              <small id="send-t">{t('send.token')}</small>
              <b className="num">{result.token}</b>
              <span dir="auto">
                {t('order.takeaway')}
                {cart.takeaway?.customer_name === undefined ? '' : ` · ${cart.takeaway.customer_name}`}
                {by}
              </span>
            </>
          ) : (
            <>
              <small id="send-t">{t('order.parking')}</small>
              <span className="plate" dir="ltr">
                {cart.parking?.car_number}
              </span>
              <span>
                {cart.parking === undefined ? '' : t(CAR[cart.parking.car_type])}
                {by}
              </span>
            </>
          )}
        </div>
        <div className="acts">
          <button type="button" className="btn" onClick={p.onNew}>
            {t(p.order_type === 'takeaway' ? 'send.new_takeaway' : 'send.new_parking')}
          </button>
          {done}
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog sheet={p.sheet} labelledBy="send-t" onClose={p.onDone}>
      <div className="dlg__h">
        {p.title !== null && <span className="tcode j">{p.title}</span>}
        <div className="dlg__t">
          <h2 id="send-t">{t('send.sent')}</h2>
          {promise !== null && (
            <div className="ac__who">
              {t('send.food_together_at')} <b className="num">{timeText(promise, p.utcOffsetMs)}</b>
            </div>
          )}
        </div>
      </div>
      {zone_empty.length > 0 && (
        <div className="msg c-warn" role="alert">
          <Ico name="warn" />
          <span>{fill(t('send.zone_empty'), { item: zone_empty.join(', ') })}</span>
        </div>
      )}
      {updated !== null && (
        <div className="msg c-info" role="alert">
          <Ico name="info" />
          <span>{fill(t('send.time_updated'), { item: updated.name, time: timeText(updated.eta_ms, p.utcOffsetMs) })}</span>
        </div>
      )}
      {result !== undefined && (
        <div className="slines">
          {(() => {
            const shown = result.lines.filter((l) => cart.lines.some((c) => c.key === l.order_item_id));
            const row = (l: (typeof shown)[number]) => {
              const n = nameOf(p.config, cart, l.order_item_id);
              const moved = updated !== null && n.name === updated.name;
              return (
                <div key={l.order_item_id} className={moved ? 'sl hl' : 'sl'}>
                  <span className="q num">{n.q}</span>
                  <b>{n.name}</b>
                  <span className={moved ? 'eta moved' : 'eta'} dir="ltr">
                    <Ico name="clock" />
                    <span className="num">{l.eta_ms === null || l.zone_served ? t('cart.now') : timeText(lineAt(l), p.utcOffsetMs)}</span>
                  </span>
                </div>
              );
            };
            const counter = shown.filter((l) => atCounter(l.order_item_id));
            return [
              ...shown.filter((l) => !atCounter(l.order_item_id)).map(row),
              ...(counter.length === 0
                ? []
                : [
                    <div key="counter-h" className="sl sl--h" data-counter-head="">
                      <b>{t('cart.from_counter')}</b>
                    </div>,
                    ...counter.map(row),
                  ]),
            ];
          })()}
        </div>
      )}
      {/* ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-32): what this Send held on the bill — "4 Naan held · after karahi" / "2 Kheer held" */}
      {held !== undefined && held.lines.length > 0 && (
        <div className="slines" data-held-lines="">
          {held.lines.map((l) => {
            const n = nameOf(p.config, { lines: held.lines }, l.key);
            return (
              <div key={l.key} className="sl">
                <b>{fill(t(held.after ? 'send.held_after' : 'send.held'), { n: n.held, name: n.name }).trim()}</b>
              </div>
            );
          })}
        </div>
      )}
      <div className="acts acts--1">{done}</div>
    </Dialog>
  );
}
