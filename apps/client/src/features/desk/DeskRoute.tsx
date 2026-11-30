import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useShell } from '../staff/shell/hooks';
import { BILL_LIST_FRAMES } from '../billing/frames';
import type { BillRef } from '../billing/contracts';
import type { BillingTransport } from '../billing/api';
import type { LiveBus } from '../staff/shell/live';
import { DeskScreen } from './DeskScreen';
import { liveDesk } from './data/live';
import { liveFlows } from './data/flows-live';
import type { DeskData, PaymentModeRow } from './data/types';
import { createDeskDisplay, withDisplay, type DeskDisplay } from './devices/display';
import { QrImage } from './devices/QrImage';
import { language } from '../../i18n';
import type { FlowsData } from './data/flows-types';
import { groupRows } from './model';
import { dt } from './i18n';
import { shiftSubOf } from './shell-ctx';

// 05 v1.0.43 DU-1 / 02b v1.0.37 SH-1, SH-3: the Cash desk route (`#/bills`) inside the staff shell — the desk over the
// shell's one transport (lane-05/desk-build's billing api, data/live.ts), its context slot "Cash desk · Shift since {t}
// · drawer", and live re-reads on every bill frame.

const noSubscribe = () => () => undefined;

/** live bill frames → the callback (BILL_LIST_FRAMES, as OpenBills) */
function subscribeBills(live: LiveBus) {
  return (onChange: () => void) =>
    live.subscribe((msg) => {
      if (msg.kind === 'reconnect' || (msg.kind === 'event' && BILL_LIST_FRAMES.has(msg.event.event_type))) onChange();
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
        payQr: (q) => displayRef.current?.payQr(q),
        payAmount: (a) => displayRef.current?.payAmount(a),
        closed: () => displayRef.current?.closed(),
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
  useEffect(() => {
    const slot = shell.contextSlot;
    if (slot === undefined) return;
    slot.set({ label: dt('shell.ctx.desk'), token: null, name: null, sub: shiftSub, screen: 'cashier' });
    return () => slot.set(null);
  }, [shell.contextSlot, shiftSub]);

  const rush = useSyncExternalStore(shell.rush?.subscribe ?? noSubscribe, () => shell.rush?.get()?.on === true);
  const subscribe = useMemo(() => subscribeBills(shell.live), [shell.live]);

  return (
    <DeskScreen
      data={shown}
      flows={flows}
      online={shell.online}
      dayOpen={dayOpen}
      now={now}
      utcOffsetMs={offset}
      // ⚠️ 05 v1.0.47 QA-9 (F9): the device's name is not on the client (02b-TK build-shots PersonMenu note) — the desk
      // takes it from the hub's shift read, never a made-up "Counter 1"
      drawerName={null}
      rush={rush}
      openRef={openRef ?? null}
      subscribeLive={subscribe}
      tablet={shell.device.type === 'tablet'}
      // DB-1: the owner's uploaded QR of the picked wallet (the hub's asset route, fetched with this device's token)
      qrImage={(m) => (m.qr === null ? null : <QrImage url={m.qr.url} alt={m.name} />)}
      {...(onTool ? { onTool } : {})}
    />
  );
}

/** 02b v1.0.37 SH-1: the Cash desk tab's count — bills waiting to pay + waiting for a manager — read by the shell on
 *  every tab (the same open-bills read and grouping as the desk's rail). null = not read / not a take-payment holder. */
export function useDeskCount(o: { enabled: boolean; transport: BillingTransport; live: LiveBus; nowMs: () => number }): number | null {
  const [n, setN] = useState<number | null>(null);
  const data = useMemo(() => liveDesk({ transport: o.transport, now: o.nowMs }), [o.transport, o.nowMs]);
  useEffect(() => {
    if (!o.enabled) return setN(null);
    const read = () =>
      void data.openBills().then((r) => {
        if (!r.ok) return;
        const g = groupRows(r.data.bills);
        setN(g.asked.length + g.manager.length);
      });
    read();
    return subscribeBills(o.live)(read);
  }, [o.enabled, o.live, data]);
  return n;
}
