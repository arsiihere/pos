import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { latestRead } from './latest-read';
import { useShell } from '../staff/shell/hooks';
import { BILL_LIST_FRAMES } from '../billing/frames';
import type { BillRef } from '../billing/contracts';
import type { HubError } from '../../api/hub-admin';
import type { BillingTransport } from '../billing/api';
import type { LiveBus } from '../staff/shell/live';
import { DeskScreen } from './DeskScreen';
import { DeskRiders } from '../staff/orders/delivery/cash/DeskRiders';
import type { OwnSettle } from '../staff/orders/delivery/cash/DoorSettle';
import { DeskSuppliers } from '../suppliers/DeskSuppliers';
import { ridersOnDesk } from '../staff/orders/delivery/cash/model';
import { useRiderApp } from '../staff/orders/delivery/shared/rider-app';
import { liveDesk } from './data/live';
import { liveFlows } from './data/flows-live';
import type { DeskData, PaymentModeRow } from './data/types';
import { createDeskDisplay, withDisplay, type DeskDisplay } from './devices/display';
import { discountRight } from '../billing/discount-right';
import { QrImage } from './devices/QrImage';
import { language } from '../../i18n';
import type { FlowsData } from './data/flows-types';
import { deskBadgeCount, groupRows } from './model';
import { publishToPay, setDeskToPay } from '../alerts/DeskStrip';
import { dt } from './i18n';
import { SendingCtx } from './sending';
import { useGuestsNow } from '../staff/shell/guests-now';
import { deskSubOf, shiftSubOf } from './shell-ctx';
import { VoidSheet } from '../voids/VoidSheet';
import type { SeatingLine } from '../staff/orders/contracts';
import type { LineOrder } from '../staff/orders/view/LineActions';
import { chargeItemName } from '../billing/delivery-charge';

// 05 v1.0.43 DU-1 / 02b v1.0.37 SH-1, SH-3: the Cash desk route (`#/bills`) inside the staff shell — the desk over the
// shell's one transport (lane-05/desk-build's billing api, data/live.ts), its context slot "Cash desk · Shift since {t}
// · drawer", and live re-reads on every bill frame.

const noSubscribe = () => () => undefined;

/** live bill frames → the callback (BILL_LIST_FRAMES, as OpenBills; ⚠️ 05 v1.0.50 S2: and a bill's hold change) */
function subscribeBills(live: LiveBus) {
  return (onChange: () => void) =>
    live.subscribe((msg) => {
      if (msg.kind === 'reconnect' || msg.kind === 'bill_hold' || msg.kind === 'print_job' || (msg.kind === 'event' && BILL_LIST_FRAMES.has(msg.event.event_type))) onChange();
    });
}

export function DeskRoute({ dayOpen, openRef, onTool }: { dayOpen: boolean | null; openRef?: BillRef | null; onTool?: (tool: 'drawer' | 'petty' | 'shift') => void }) {
  const shell = useShell();
  const now = shell.clock.nowMs;
  // the desk and its flows (split, discount, paid today, reopen, return, petty, drawer, drop) on the same transport
  const [data, flows]: [DeskData, FlowsData] = useMemo(() => {
    const transport = shell.api as unknown as BillingTransport;
    return [
      liveDesk({ transport, now: () => shell.clock.nowMs() }),
      liveFlows({
        transport,
        me: () => (shell.me ? { staff_id: shell.me.staff_id, name: shell.me.name } : null),
        roster: () => shell.api.roster(),
        settings: () => (shell.config.snapshot() as { billing?: { petty_categories?: unknown; discount_reasons?: unknown } } | null)?.billing ?? null,
      }),
    ];
  }, [shell.api, shell.clock, shell.me, shell.config]);
  const guests = useGuestsNow(shell.live);
  const sending = useMemo(() => new Set(guests.flatMap((g) => (g.sending && g.seating_id !== null ? [g.seating_id] : []))), [guests]);
  const offset = shell.clock.utcOffsetMs;

  // ⚠️ 05a v1.0.10 CD-1 / v1.0.11 CD-2, CD-3 (lane U4): the QR / wallet hint and a closed bill go to the customer display
  // channel (02b-TK `pos-customer-display`) with the mode's name and QR image from the modes the desk read (DB-1)
  const seenModes = useRef<PaymentModeRow[]>([]);
  useEffect(() => {
    let live = true;
    void data.paymentModes().then((r) => live && r.ok && void (seenModes.current = r.data));
    return () => void (live = false);
  }, [data]);
  const displayRef = useRef<DeskDisplay | null>(null);
  useEffect(() => {
    const d = createDeskDisplay({ modes: () => seenModes.current, lang: language });
    displayRef.current = d;
    // ⚠️ 05 v1.0.48 QB-8 (R2-9): the display clears after 2 minutes with no desk activity (a key, a tap)
    const touch = () => d.touch();
    window.addEventListener('keydown', touch, true);
    window.addEventListener('pointerdown', touch, true);
    return () => {
      window.removeEventListener('keydown', touch, true);
      window.removeEventListener('pointerdown', touch, true);
      // leaving the desk (sign-out, shift close, another tab) clears it first — a QR never stays up without a cashier
      d.close();
      displayRef.current = null;
    };
  }, []);
  // ⚠️ 05 v1.0.48 QB-8 (R2-9): a sign-out (or another person signing in) with the desk still mounted clears the display
  const meId = shell.me?.staff_id ?? null;
  useEffect(() => {
    displayRef.current?.clear();
  }, [meId]);
  const shown = useMemo(
    () =>
      withDisplay(data, {
        show: (q) => displayRef.current?.show(q),
        clear: () => displayRef.current?.clear(),
        touch: () => displayRef.current?.touch(),
        close: () => undefined,
      }),
    [data],
  );

  // SH-3: the context slot reads the own shift; offline the last known line stays (A-13, shell-ctx.ts)
  const [shiftSub, setShiftSub] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void data.shift().then((r) => live && setShiftSub((prev) => shiftSubOf(prev, r, offset)));
    return () => void (live = false);
  }, [data, offset]);
  const onShiftRead = useCallback((r: Parameters<typeof shiftSubOf>[1]) => setShiftSub((prev) => shiftSubOf(prev, r, offset)), [offset]);
  // ⚠️ 05 v1.0.76 QA17-8: the day and its DR before the shift line ("Day 9 Dec · DR-0002 · Shift since …")
  const [day, setDay] = useState<{ business_date: string; dr: string } | null>(null);
  const onDay = useCallback((d: { business_date: string; dr: string } | null) => setDay((prev) => (prev?.dr === d?.dr && prev?.business_date === d?.business_date ? prev : d)), []);
  useEffect(() => {
    const slot = shell.contextSlot;
    if (slot === undefined) return;
    slot.set({ label: dt('shell.ctx.desk'), token: null, name: null, sub: deskSubOf(day, shiftSub), screen: 'cashier' });
    return () => slot.set(null);
  }, [shell.contextSlot, shiftSub, day]);

  // ⚠️ 05 v1.0.48 QB-13 (R2-34): "Void them (manager)" — the existing void request sheet for a line not sent yet (read
  // from the order view, as the order screens open it)
  const [voidOf, setVoidOf] = useState<{ line: SeatingLine; order: LineOrder } | null>(null);
  const onVoid = async (lines: Array<{ order_id: string; order_item_id: string }>, identifier: string) => {
    const first = lines[0];
    if (first === undefined) return;
    const r = await shell.orders.orderView(first.order_id);
    if (!r.ok || r.data.kind !== 'order') return;
    const o = r.data.order;
    const line = o.lines.find((l) => l.order_item_id === first.order_item_id);
    if (line === undefined) return;
    setVoidOf({ line, order: { order_id: o.order_id, order_type: o.order_type, ident: identifier, billed: o.billed, lines: o.lines, ...(o.seating_id !== null ? { seating_id: o.seating_id } : {}) } });
  };

  // ⚠️ 05 v1.0.72 QA14-12 (owner ruling A): "Remove from bill" — 02b RemoveItems (the existing unsent-line removal, no new
  // money path) of every live line of each held round, read from its order view; null = removed, else the refusal's text
  // ⚠️ 05 v1.0.72 QA14-12 (lead Option 1): at pay — `at_pay: { bill_id }`, the hold's holder only, held lines only (hub)
  const onRemoveHeld = async (order_ids: string[], bill_id: string): Promise<HubError | null> => {
    for (const id of order_ids) {
      const r = await shell.orders.orderView(id);
      if (!r.ok) return r.error;
      if (r.data.kind !== 'order') continue; // no longer an order of this bill: nothing held to remove
      const o = r.data.order;
      const lines = o.lines.filter((l) => l.parent_order_item_id === null && l.live_units > 0).map((l) => ({ order_item_id: l.order_item_id }));
      if (lines.length === 0) continue;
      const a = await shell.api.command('RemoveItems', { order_id: o.order_id, ...(o.seating_id !== null ? { seating_id: o.seating_id } : {}), at_pay: { bill_id }, lines });
      if (!a.ok) return a.error;
    }
    return null;
  };

  // 12r QA R-57: the rider settle sent from this counter (the bill open behind it is not "paid elsewhere")
  const [ownSettle, setOwnSettle] = useState<OwnSettle | null>(null);
  const riderApp = useRiderApp(); // ⚠️ 12r v0.12 SW-3 (QA R-92): off, the pane is `main`'s: no own settle
  const rush = useSyncExternalStore(shell.rush?.subscribe ?? noSubscribe, () => shell.rush?.get()?.on === true);
  const subscribe = useMemo(() => subscribeBills(shell.live), [shell.live]);

  return (
    <>
      <SendingCtx.Provider value={sending}>
      <DeskScreen
        onVoid={(l, id) => void onVoid(l, id)}
        onRemoveHeld={onRemoveHeld}
        data={shown}
        flows={flows}
        online={shell.online}
        dayOpen={dayOpen}
        now={now}
        utcOffsetMs={offset}
        // ⚠️ 05 v1.0.47 QA-9 (F9): the device's name is not on the client (02b-TK build-shots PersonMenu note) — the desk
        // takes it from the hub's shift read, never a made-up "Counter 1"
        drawerName={null}
        // ⚠️ 05 v1.0.48 QB-1: a card lock is this device's by its id (the pairing's), never by name
        deviceId={shell.device.id}
        rush={rush}
        openRef={openRef ?? null}
        subscribeLive={subscribe}
        // ⚠️ 05 v1.0.73 QA15-8: the header's shift line follows the desk's own shift reads (Open shift, a PIN switch)
        onShiftRead={onShiftRead}
        onDay={onDay}
        tablet={shell.device.type === 'tablet'}
        // ⚠️ 05 v1.0.67 SM-5: the one discount rule (desk = phone)
        discountRight={discountRight(shell.permissions)}
        // ⚠️ 12 v1.5 §8 desk Riders (task 11b): Q2 `rider-cash` — delivery on and settle-rider-cash
        {...(ridersOnDesk(shell.config.snapshot(), (k) => shell.permissions.allowed(k)) ? { riders: <DeskRiders doorPayments onOwnSettle={setOwnSettle} />, ownSettle: riderApp ? ownSettle : null } : {})}
        // ⚠️ 14 v0.3 P-21: the bills to pay at the counter, for whoever may record petty cash (asking counts)
        {...(shell.permissions.allowed('record-petty-cash') || shell.permissions.requiresApproval('record-petty-cash') ? { suppliers: (seg) => <DeskSuppliers key={seg} part={seg} /> } : {})}
        // ⚠️ 12 v1.6 note D-15 (owner D-15): the bill column's "Delivery charge" row finds the charge line by this name
        chargeName={chargeItemName(shell.config.snapshot())}
        // DB-1: the owner's uploaded QR of the picked wallet (the hub's asset route, fetched with this device's token)
        qrImage={(m) => (m.qr === null ? null : <QrImage url={m.qr.url} alt={m.name} />)}
        {...(onTool ? { onTool } : {})}
      />
      </SendingCtx.Provider>
      {voidOf !== null && (
        <VoidSheet line={voidOf.line} order={voidOf.order} onClose={() => setVoidOf(null)} onDone={() => setVoidOf(null)} onChanged={() => undefined} />
      )}
    </>
  );
}

/** 02b v1.0.37 SH-1: the Cash desk tab's count — bills waiting to pay + waiting for a manager — read by the shell on
 *  every tab (the same open-bills read and grouping as the desk's rail). null = not read / not a take-payment holder. */
export function useDeskCount(o: { enabled: boolean; transport: BillingTransport; live: LiveBus; nowMs: () => number }): number | null {
  const [n, setN] = useState<number | null>(null);
  const data = useMemo(() => liveDesk({ transport: o.transport, now: o.nowMs }), [o.transport, o.nowMs]);
  useEffect(() => {
    if (!o.enabled) {
      setDeskToPay(null); // ⚠️ 05 v1.0.61 QA8-13: no Cash desk tab, no to-pay list
      return setN(null);
    }
    const latest = latestRead(); // ⚠️ 05 v1.0.90 IQ25-2: an older read answering late never wins
    const read = () => {
      const ticket = latest.start();
      void data.openBills().then((r) => {
        if (!r.ok || !latest.fresh(ticket)) return;
        publishToPay(r.data.bills); // ⚠️ 05 v1.0.61 QA8-13: the to-pay list on every tab (the inbox's Ready cards)
        const g = groupRows(r.data.bills);
        setN(deskBadgeCount(g)); // ⚠️ 12 v1.6 (owner R-4, D-9): money the desk can take now
      });
    };
    read();
    return subscribeBills(o.live)(read);
  }, [o.enabled, o.live, data]);
  return n;
}
