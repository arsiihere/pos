import { useEffect, useRef, useState } from 'react';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import type { HubError } from '../../../../api/hub-admin';
import { timeText } from '../../../alerts/labels';
import { Ico } from '../../../alerts/ui';
import type { SeatingOrder } from '../../orders/contracts';
import { currentBillOrders, paidStillCooking } from '../../orders/table-view/current-bill';
import { money } from '../../orders/money';
import { useShell } from '../../shell/hooks';
import type { MapTile, SeatingRef, TableMapBody } from '../contracts';
import { MiniTile, freeTilesByFloor, partyFloorId } from './MovePick';
import { DialogFrame } from './TableBusy';

// 02a §3.12, §6.11 (02-D11 Split): `SplitSeating { from_table_id, seating_id, to_table_id, order_ids }`. Step 1 the
// target: a joined table of this party (not the primary) or a FREE table. Step 2 tick whole live orders from 02b's
// `seating-orders` (placer, total); at least one goes and one stays (SPLIT_INVALID). A joined target can instead
// be freed with no orders (`order_ids: []`, detach). Splitting a bill is the cashier's (05).
// ⚠️ 02a v1.1.16 §8 Split back (DN-30, D1-4, TQ1-6): `seating-orders` is read on open; the targets are the joined tables
// (not the primary), then the seatings its `split_off` names (02b v1.0.44 DN-B37: "T1 · split off · 1 order"; the hub
// decides, TQ1-6) — `SplitSeating` to that seating's primary table — then the FREE tables.

export interface SplitProps {
  code: string;
  seating: SeatingRef;
  body: TableMapBody | null;
  onClose(): void;
  onSplit(result: { to: MapTile; moved: number }): void;
  onFailed(error: HubError): void;
}

/** Σ billed_minor of the order's lines (= the hub's seatingTotals per order, deal parts 0). */
const orderTotal = (o: SeatingOrder) => o.lines.reduce((n, l) => n + l.billed_minor, 0);
const itemCount = (o: SeatingOrder) => o.lines.filter((l) => l.parent_order_item_id === null).length;

export function Split({ code, seating, body, onClose, onSplit, onFailed }: SplitProps) {
  const { tables, orders, me, clock } = useShell();
  const [to, setTo] = useState<MapTile | null>(null);
  /** the rounds that can go, with their number on the table's sheet */
  const [live, setLive] = useState<Array<SeatingOrder & { n: number }> | null>(null);
  const [splitOff, setSplitOff] = useState<Array<{ seating_id: string; table_id: string }>>([]);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [justFree, setJustFree] = useState(false);
  const [busy, setBusy] = useState(false);
  /** one send at a time (a ref: two taps before the re-render cannot both send) */
  const inflight = useRef(false);

  const all = (body?.floors ?? []).flatMap((f) => f.zones.flatMap((z) => z.tables));
  const party = all.filter((x) => x.seating_id === seating.seating_id);
  const primary = party.find((x) => x.table_id === x.primary_table_id) ?? party[0] ?? null;
  const joined = party.filter((x) => x.table_id !== x.primary_table_id);
  // ⚠️ 02a v1.1.17 DN-39 (QA2 D2-24): the FREE targets are on the primary table's floor only (the hub still takes another
  // floor — a manager tool; the tablet never offers it)
  const free = freeTilesByFloor(body, partyFloorId(body, seating)).flatMap((g) => g.tiles);
  const toJoined = to !== null && joined.some((x) => x.table_id === to.table_id);

  // DN-30: one seating-orders read on open — the orders to tick and the split-off seatings
  const failedRef = useRef(onFailed);
  failedRef.current = onFailed;
  useEffect(() => {
    let alive = true;
    void orders.seatingOrders(seating.seating_id).then((answer) => {
      if (!alive) return;
      if (answer.ok) {
        // ⚠️ 02a v1.1.38 LF-1 (QA P1-24, P1-35): a paid round stays with its bill
        setLive(
          [...currentBillOrders(answer.data.orders), ...paidStillCooking(answer.data.orders)] // the sheet's rounds
            .sort((a, b) => a.placed_at - b.placed_at)
            .map((o, i) => ({ ...o, n: i + 1 }))
            .filter((o) => !o.cancelled && !o.billed),
        );
        setSplitOff(answer.data.split_off ?? []);
      } else failedRef.current(answer.error);
    });
    return () => {
      alive = false;
    };
  }, [orders, seating.seating_id]);
  /** the split-off seatings' primary tiles, as the map shows them now (a seating no longer on that table is not offered) */
  const backTo = splitOff.flatMap((s) => all.filter((x) => x.table_id === s.table_id && x.seating_id === s.seating_id));

  function pickTarget(x: MapTile): void {
    setTo(x);
    setTicked(new Set());
    setJustFree(false);
  }

  const toggle = (order_id: string) => {
    setJustFree(false);
    setTicked((cur) => {
      const next = new Set(cur);
      if (next.has(order_id)) next.delete(order_id);
      else next.add(order_id);
      return next;
    });
  };

  const count = live?.length ?? 0;
  const canSplit = to !== null && !busy && (justFree ? toJoined : ticked.size > 0 && ticked.size < count);

  async function split(): Promise<void> {
    if (!canSplit || to === null || inflight.current) return;
    inflight.current = true;
    setBusy(true);
    const order_ids = justFree ? [] : (live ?? []).filter((o) => ticked.has(o.order_id)).map((o) => o.order_id);
    const answer = await tables.splitSeating({ from_table_id: seating.table_id, seating_id: seating.seating_id, to_table_id: to.table_id, order_ids });
    inflight.current = false;
    setBusy(false);
    if (answer.ok) onSplit({ to, moved: order_ids.length });
    else onFailed(answer.error);
  }

  const back = () => {
    setTo(null);
    setLive(null);
  };

  return (
    <DialogFrame code={code} title={fill(t('split.title'), { table: code })} sub={t('split.sub')} wide onClose={onClose}>
      {to === null ? (
        <>
          <div className="stepn">
            <span className="sdot">1</span>
            {t('split.step_target')}
          </div>
          <div className="mts">
            {joined.map((x) => (
              <MiniTile key={x.table_id} tile={x} me={me?.staff_id ?? null} pressed={false} onPick={() => pickTarget(x)} />
            ))}
            {backTo.map((x) => (
              <button key={x.table_id} type="button" className="mt party" data-split-off="" aria-pressed={false} onClick={() => pickTarget(x)}>
                <b dir="ltr">{x.name}</b>
                <small>{fill(t('dn.sp.split_off'), { n: String(x.live_order_count) })}</small>
              </button>
            ))}
            {free.map((x) => (
              <MiniTile key={x.table_id} tile={x} me={me?.staff_id ?? null} pressed={false} onPick={() => pickTarget(x)} />
            ))}
          </div>
          <div className="acts">
            <button type="button" className="btn" onClick={onClose}>
              {t('common.cancel')}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="stepn">
            <span className="sdot sdot--ok">
              <Ico name="check" />
            </span>
            {t('split.step_target')} · <span className="num">{to.name}</span>
            {toJoined && <span> {t('split.joined')}</span>}
          </div>
          <div className="stepn">
            <span className="sdot">2</span>
            {fill(t('split.step_orders'), { table: to.name })}
          </div>
          {live === null ? (
            <p className="dlg__line">{t('common.loading')}</p>
          ) : (
            <div className="pick">
              {live.map((o) => (
                <button key={o.order_id} type="button" className="ckr" role="checkbox" aria-checked={ticked.has(o.order_id)} onClick={() => toggle(o.order_id)}>
                  <span className="chk">
                    <Ico name="check" />
                  </span>
                  <span>
                    <b>{fill(t('split.round'), { n: String(o.n) })}</b>
                    <small>
                      <span className="num">{timeText(o.placed_at, clock.utcOffsetMs)}</span>
                      {/* 02q §3.5: a guest's round has no name */}
                      {o.placed_by.name !== null && ` · ${o.placed_by.name}`} · {fill(t('split.items'), { n: String(itemCount(o)) })}
                    </small>
                  </span>
                  <span className="amt num" dir="ltr">
                    {money(orderTotal(o))}
                  </span>
                </button>
              ))}
            </div>
          )}
          {toJoined && (
            <button
              type="button"
              className="ckr"
              role="checkbox"
              aria-checked={justFree}
              onClick={() => {
                setJustFree((v) => !v);
                setTicked(new Set());
              }}
            >
              <span className="chk">
                <Ico name="check" />
              </span>
              <span>
                <b>{fill(t('split.just_free'), { table: to.name })}</b>
              </span>
              <span />
            </button>
          )}
          {live !== null && !justFree && (
            <div className="sumline">{fill(t('split.summary'), { n: String(ticked.size), to: to.name, m: String(count - ticked.size), from: primary?.name ?? code })}</div>
          )}
          <div className="acts">
            <button type="button" className="btn" onClick={back}>
              {t('tables.back')}
            </button>
            <button type="button" className="btn btn--primary" disabled={!canSplit} onClick={() => void split()}>
              {t('split.go')}
            </button>
          </div>
        </>
      )}
    </DialogFrame>
  );
}
