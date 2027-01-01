import { waiterLate } from '@pos/domain';
import { useEffect, useState, type ReactNode } from 'react';
import type { BranchConfig } from '@pos/events';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { timeText } from '../../../alerts/labels';
import { AllergyNote } from '../../../../components/AllergyNote';
import { Ico } from '../../../alerts/ui';
import type { SeatingLine, SeatingOrder, SubmitOrderPayload } from '../contracts';
import { lateNowOf, lateText } from '../late/late-now';
import { MONEY_DIR, money } from '../money';
import { cartLineMoney, configUnits, type CartLine } from '../order-screen/cart';
import { useIsAllergy } from '../view/LineNotes';
import { LineRow } from '../view/LineRow';
import { isReady, isServed, roundInFlight, roundServedCounts, type LinePlace } from '../view/stage';
import { isPaidSent } from './held-paid';
import { qtyText } from '../../../../i18n/line-qty';

// 02b v1.0.11 §8 Table view (02-S06 TableView, TableViewOffline; E2-ADD AC4; #36): one round = one order, headed by
// its number, time and person, the order note (Q-7; none until H2) and its promise as a clock time ("Food at 8:29
// PM"). A round whose lines are all served folds to "Served · n items" (tap to open). A round still in the device
// queue is drawn dashed with "Waiting to send" (§3.12; the cart is frozen, its lines from the queued payload).

export interface RoundProps {
  order: SeatingOrder;
  n: number;
  utcOffsetMs: number;
  /** ⚠️ 05 v1.0.55 QA5-23 (R5-23): the hub clock now — a "Food at" time already past is never shown */
  nowMs?: number;
  selected: string | null;
  onSelect(order_item_id: string): void;
  /** the selected line's controls */
  controls(line: SeatingLine): ReactNode;
  /** always under a line (the comp waiting card) */
  below(line: SeatingLine): ReactNode;
  /** 02b v1.0.15 §8 (01d v1.3 §3.13.2 rule 2, m6): a deep link to this round or one of its lines opens a folded
   *  (all served) round; the person can still fold it again. Each change to true opens it once. */
  forceOpen?: boolean;
  /** ⚠️ 02b v1.0.38 S6b: Send on a held round (its lines go to the kitchen now) */
  onSendHeld?: (order_id: string) => void;
  /** ⚠️ 02b v1.0.56 DN-B74 (QA21-13): an earlier paid round listed beside a new bill while its food is still to come */
  paidEarlier?: boolean;
  /** ⚠️ 02b v1.0.56 DN-B77 (QA21-30): the seating was refunded in full — a round its return closed reads "Refunded" */
  refunded?: boolean;
  /** ⚠️ 02a v1.1.33 DN-103 (QA25T-16): a line's place (handed over, the counter's, at the Pass); absent = the stage alone */
  placeOf?: (line: SeatingLine) => LinePlace;
}

/** Parents first, each followed by its option children / deal parts, in the hub's order. */
export function linesInOrder(lines: readonly SeatingLine[]): SeatingLine[] {
  const out: SeatingLine[] = [];
  const children = (id: string) => lines.filter((l) => l.parent_order_item_id === id);
  for (const top of lines.filter((l) => l.parent_order_item_id === null)) out.push(top, ...children(top.order_item_id));
  // a child whose parent is not in the list still shows
  for (const l of lines) if (!out.includes(l)) out.push(l);
  return out;
}

export const allServed = (order: SeatingOrder): boolean => {
  const counted = order.lines.filter((l) => l.line_kind !== 'deal' && l.live_units > 0);
  return counted.length > 0 && counted.every((l) => isServed(l));
};

/**
 * ⚠️ 05 v1.0.58 QA6-29 (R6-29): a round whose food is out of the kitchen (every counted line ready or served) or that
 * is paid shows no ready time at all — never "Food is late" on a Ready or paid round.
 */
export const noEta = (order: SeatingOrder): boolean => {
  if (order.billed) return true;
  // ⚠️ 02a v1.1.15 §6.17: a held round is not in the kitchen (next_promise_ms skips it; its unfired lines are never late)
  if (order.held === true) return true;
  const counted = order.lines.filter((l) => l.line_kind !== 'deal' && l.live_units > 0);
  return counted.length > 0 && counted.every((l) => isServed(l) || isReady(l));
};

/** ⚠️ 02b v1.0.49 DN-B56 (QA15-4): a held round the counter removed at pay (05 QA14-12): nothing of it is left */
export const removedHeld = (order: SeatingOrder): boolean => (order.held_removed ?? 0) > 0 && !order.lines.some((l) => l.live_units > 0);

export function Round({ order, n, utcOffsetMs, selected, onSelect, controls, below, forceOpen = false, onSendHeld, nowMs, paidEarlier = false, refunded = false, placeOf }: RoundProps) {
  // ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7 / D2-8): the hub's held_after says this held round is the naan chained after a karahi
  // round — "Held · after karahi" / Send naan; any other held round reads "Held" / Send now (the 60 s guess is gone)
  const afterKarahi = order.held_after === 'karahi';
  const done = allServed(order);
  // ⚠️ 02b v1.0.56 DN-B77 (QA21-30): on a refunded seating a round whose every counted line the system closed (the
  // return's ItemServed estimated, 03b KQ14-1; never tapped served) was never served: "Refunded", never "Served"
  // ⚠️ 02a v1.1.31 DN-95 (QA23-9): a round whose every dish was refunded line by line (02b DN-B78) reads "Refunded" too
  const counts = roundServedCounts(order.lines);
  const refundClosed = done && ((refunded && order.lines.filter((l) => l.line_kind !== 'deal' && l.live_units > 0).every((l) => l.served_source === 'estimated')) || (counts.refunded > 0 && counts.served === 0));
  const [open, setOpen] = useState(forceOpen);
  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);
  const folded = done && !open;
  // ⚠️ 02a v1.1.31 DN-95 (QA23-9): "Served · n items" counts only what was served; a refunded dish is "· 1 refunded"
  const items = refundClosed ? counts.served + counts.refunded : counts.served;
  const note = order.order_note ?? null;
  const isAllergy = useIsAllergy(); // ⚠️ 03b v1.0.55 KR4-9
  const late = nowMs === undefined ? undefined : lateNowOf([order], nowMs);
  return (
    <div className={order.cancelled ? 'rnd cx' : 'rnd'} data-order={order.order_id}>
      <div className="rnd__h" {...(done ? { role: 'button', tabIndex: 0, 'aria-expanded': open, onClick: () => setOpen(!open) } : {})}>
        <b>{fill(t('order.round'), { n: String(n) })}</b>
        <span className="m">
          <span className="num">{timeText(order.placed_at, utcOffsetMs)}</span>
          {order.guest_name !== undefined && (
            <span data-round-qr="">
              {' · '}
              <b>
                QR · <bdi>{order.guest_name}</bdi>
              </b>
            </span>
          )}
          {order.placed_by.name !== null && (
            <>
              {' · '}
              <b>{order.placed_by.name}</b>
            </>
          )}
        </span>
        {note !== null && note !== '' && isAllergy(note) && <AllergyNote note={note} />}
        {note !== null && note !== '' && !isAllergy(note) && (
          // ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-26): the note is an isolated run, the quotes outside it; no dir on the wrapper
          <span className="m" data-round-note="">
            “<bdi>{note}</bdi>”
          </span>
        )}
        <span className="end">
          {paidEarlier && (
            <span className="stg c-ok" data-round-paid={order.order_id}>
              <Ico name="check" />
              {t('dn.st.paid')}
            </span>
          )}
          {/* ⚠️ 02b v1.0.38 S6b: a held round is on the bill, not in the kitchen — "Held" and Send */}
          {/* ⚠️ 02b v1.0.46 DN-B49 (QA12-6): Paid fired this held round — "Sent", never "Held", no Send */}
          {isPaidSent(order) && (
            <span className="stg c-mute" data-held-sent={order.order_id}>
              <Ico name="send" />
              {t('dn.held.sent')}
            </span>
          )}
          {/* ⚠️ 02b v1.0.49 DN-B56 (QA15-4 MAJOR): the counter removed this held round at pay — "Removed at the counter",
              never "Held" / Send now */}
          {removedHeld(order) && (
            <span className="stg c-mute" data-round-removed={order.order_id}>
              <Ico name="x" />
              {t('dn.held.round_removed')}
            </span>
          )}
          {order.held === true && !order.billed && !removedHeld(order) && (
            <>
              <span className="stg c-warn" data-held-round={order.order_id} {...(afterKarahi ? { 'data-held-after': '' } : {})}>
                <Ico name={afterKarahi ? 'bread' : 'clock'} />
                {afterKarahi ? t('dn.held.after') : t('held.tag')}
              </span>
              {onSendHeld !== undefined && (
                <button type="button" className="btn btn--send-held" onClick={(e) => (e.stopPropagation(), onSendHeld(order.order_id))} data-send-held={order.order_id}>
                  <Ico name={afterKarahi ? 'bread' : 'send'} />
                  {afterKarahi ? t('dn.held.send_naan') : t('dn.held.send_now')}
                </button>
              )}
            </>
          )}
          {done ? (
            <>
              {refundClosed ? (
                <span className="stg c-mute" data-round-refunded={order.order_id}>
                  <Ico name="undo" />
                  {t('dn.st.refunded')}
                </span>
              ) : (
                <span className="stg c-mute">
                  <Ico name="check" />
                  {t('orders.served')}
                </span>
              )}
              <span className="m" data-round-count={order.order_id}>
                {fill(t('dn.n.dishes'), { n: String(items) })}
                {!refundClosed && counts.refunded > 0 && ` · ${fill(t('dn.rd.refunded_n'), { n: String(counts.refunded) })}`}
              </span>
              <Ico name={open ? 'down' : 'chev'} />
            </>
          ) : (
            // ⚠️ 03b v1.0.55 KR4-2: late is each dish by its own time, and names it: "Karahi 8 min late", before any promise
            !noEta(order) &&
            (late != null ? (
              <span className="eta c-warn" data-food-late="">
                <Ico name="clock" />
                {lateText(late)}
              </span>
            ) : order.promise_ms !== null && !(late === null && nowMs !== undefined && order.promise_ms < nowMs) &&
            // ⚠️ 05 v1.0.55 QA5-23 (R5-23): never a time in the past ("Food at 7:23 PM" at 7:40).
            // ⚠️ 03a v1.2.18 LN-1 / LN-6 (QA2 D2-1): "Food is late" only by @pos/domain waiterLate (food in flight and
            // now past P), as the tile and the sheet; past P with nothing in flight (at the Pass, not fired) → no line.
            (nowMs !== undefined && order.promise_ms < nowMs ? (
              waiterLate({ in_flight: roundInFlight(order), promise_ms: order.promise_ms, now_ms: nowMs }) !== null && (
                <span className="eta c-warn" data-food-late="">
                  <Ico name="clock" />
                  {t('tv.food_late')}
                </span>
              )
            ) : (
              <span className="eta">
                <Ico name="clock" />
                {fill(t('tv.food_at'), { time: timeText(order.promise_ms, utcOffsetMs) })}
              </span>
            )))
          )}
        </span>
      </div>
      {!folded &&
        linesInOrder(order.lines).map((line) => (
          <LineRow
            key={line.order_item_id}
            line={line}
            mode="stages"
            utcOffsetMs={utcOffsetMs}
            nowMs={nowMs}
            selected={selected === line.order_item_id}
            onSelect={onSelect}
            below={below(line)}
            held={order.held === true && !order.billed && !removedHeld(order) ? (afterKarahi ? 'after' : 'held') : null}
            place={placeOf?.(line) ?? null}
          >
            {controls(line)}
          </LineRow>
        ))}
    </div>
  );
}

/**
 * A queued round's lines: names from the branch menu, amounts from the order screen's cart money
 * (`cartLineMoney`, @pos/domain integer minor units, as the hub's buildSubmit prices them — frame TableViewOffline
 * "Rs 40"); a line the menu no longer knows, or a weight still to enter, shows "—".
 */
function queuedLines(config: BranchConfig | null, payload: SubmitOrderPayload): Array<{ key: string; name: string; quantity: number | null; minor: number | null; qty: string }> {
  return payload.lines.map((l) => {
    const item = l.item_id === undefined ? undefined : config?.items.find((i) => i.item_id === l.item_id);
    const deal = l.deal_id === undefined ? undefined : config?.deals.find((d) => d.deal_id === l.deal_id);
    const piece = item === undefined || item.sale_unit === 'piece';
    const cartLine: CartLine = {
      key: l.order_item_id,
      ...(l.item_id === undefined ? {} : { item_id: l.item_id }),
      ...(l.deal_id === undefined ? {} : { deal_id: l.deal_id }),
      quantity: l.quantity ?? (piece ? 1 : null),
      options: (l.options ?? []).map((o) => ({ option_id: o.option_id, quantity: o.quantity, ...(o.order_item_id === undefined ? {} : { order_item_id: o.order_item_id }) })),
      ...(l.deal_choices === undefined ? {} : { deal_choices: l.deal_choices }),
    };
    const m = config === null ? null : cartLineMoney(config, cartLine, configUnits(config));
    // ⚠️ 05 v1.0.94 D7G-1: a weighed line its weight ("1.25 kg"; was "1×"), "—" while none is entered
    const qty = qtyText({ units: piece ? (l.quantity ?? 1) : 1, sale_unit: piece ? 'piece' : (item?.sale_unit ?? 'piece'), quantity: piece ? (l.quantity ?? 1) : (l.quantity ?? null) }) ?? '—';
    return { key: l.order_item_id, name: item?.name ?? deal?.name ?? '—', quantity: piece ? (l.quantity ?? 1) : null, minor: m !== null && m.kind === 'ok' ? m.minor : null, qty };
  });
}

export function QueuedRound({ payload, queuedAt, by, config, utcOffsetMs }: { payload: SubmitOrderPayload; queuedAt: number; by: string | null; config: BranchConfig | null; utcOffsetMs: number }) {
  return (
    <div className="rnd q" data-queued={payload.order_id}>
      <div className="rnd__h">
        {/* ⚠️ 02a v1.1.16 DN-29 (review H-13): no round number before the hub accepts it (another round may land
            first) — "Waiting to send", its queued time and person */}
        <b>{payload.hold === true ? t('held.queued') : t('tables.flag.waiting_to_send')}</b>
        <span className="m">
          <span className="num">{timeText(queuedAt, utcOffsetMs)}</span>
          {by !== null && (
            <>
              {' · '}
              <b>{by}</b>
            </>
          )}
        </span>
        <span className="end">
          <span className="stg c-warn">
            <Ico name="send" />
          </span>
        </span>
      </div>
      {queuedLines(config, payload).map((l) => (
        <div key={l.key} className="ol">
          <span className="ol__q num">{l.qty}</span>
          <span className="ol__n">
            <b>{l.name}</b>
          </span>
          <span className="ol__e">
            <span className="ol__p" dir={MONEY_DIR}>
              {l.minor === null ? '—' : money(l.minor)}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}
