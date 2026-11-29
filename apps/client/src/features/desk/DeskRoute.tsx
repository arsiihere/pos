import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useShell } from '../staff/shell/hooks';
import { activeModes } from '../billing/BillScreen';
import { BILL_LIST_FRAMES } from '../billing/frames';
import type { BillRef } from '../billing/contracts';
import type { BillingTransport } from '../billing/api';
import type { LiveBus } from '../staff/shell/live';
import { DeskScreen } from './DeskScreen';
import { hybridDesk } from './data/hybrid';
import { type FixtureScenario } from './data/fixture';
import { createFlowsFixture, type FlowsScenario } from './data/flows-fixture';
import { hybridFlows } from './data/flows-hybrid';
import type { DeskData, PaymentModeRow } from './data/types';
import { createDeskDisplay, withDisplay, type DeskDisplay } from './devices/display';
import { language } from '../../i18n';
import type { FlowsData } from './data/flows-types';
import { groupRows } from './model';
import { clockText } from './format';
import { dt } from './i18n';

// 05 v1.0.43 DU-1 / 02b v1.0.37 SH-1, SH-3: the Cash desk route (`#/bills`) inside the staff shell — the desk over the
// shell's one transport (hybrid adapter: today's hub + the PHASE 1 fixture for the 05 v1.0.41 fields), its context
// slot "Cash desk · Shift since {t} · drawer", and live re-reads on every bill frame.
//
// PHASE 1 ONLY: a build-shot run sets `window.__POS_DESK_FIXTURE__` (Playwright addInitScript) to draw a frame's exact
// data from the full fixture; nothing else reads it, and PHASE 2 deletes it with the fixtures.

declare global {
  interface Window {
    __POS_DESK_FIXTURE__?: { scenario: FixtureScenario; now: number; open?: string; flows?: FlowsScenario };
    /** PHASE 1 build shots only (lane U2): the manager's phone of the flows fixture — say yes, then a live bill frame */
    __POS_DESK_FX__?: { approve(alert_id?: string): void };
  }
}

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
  const modes = useSyncExternalStore(shell.config.subscribe, () => activeModes(shell.config.snapshot()));
  const modesRef = useRef(modes);
  modesRef.current = modes;
  const fx = typeof window === 'undefined' ? undefined : window.__POS_DESK_FIXTURE__;
  const fxStart = useRef(Date.now());
  const now = useCallback(() => (fx === undefined ? shell.clock.nowMs() : fx.now + (Date.now() - fxStart.current)), [fx, shell.clock]);
  // lane U2: the flows (split, discount, paid today, reopen, return, petty, drawer, drop) on the same adapter
  const fxLive = useRef(new Set<() => void>());
  const [data, flows]: [DeskData, FlowsData] = useMemo(() => {
    if (fx !== undefined) {
      const f = createFlowsFixture({ scenario: fx.scenario, now: fx.now, ...(fx.flows ? { flows: fx.flows } : {}) });
      window.__POS_DESK_FX__ = {
        approve: (id) => {
          f.approve(id);
          for (const cb of fxLive.current) cb();
        },
      };
      return [f, f];
    }
    const transport = shell.api as unknown as BillingTransport;
    return [
      hybridDesk({ transport, modes: () => modesRef.current, now: () => shell.clock.nowMs() }),
      hybridFlows({
        transport,
        me: () => (shell.me ? { staff_id: shell.me.staff_id, name: shell.me.name } : null),
        roster: () => shell.api.roster(),
        settings: () => (shell.config.snapshot() as { billing?: { petty_categories?: unknown; discount_reasons?: unknown } } | null)?.billing ?? null,
      }),
    ];
  }, [fx, shell.api, shell.clock, shell.me, shell.config]);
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
    return () => {
      d.close();
      displayRef.current = null;
    };
  }, []);
  const shown = useMemo(
    () =>
      withDisplay(data, {
        payQr: (q) => displayRef.current?.payQr(q),
        closed: () => displayRef.current?.closed(),
        close: () => undefined,
      }),
    [data],
  );

  // SH-3: the context slot reads the own shift
  const [shiftSub, setShiftSub] = useState<string>(dt('shell.ctx.no_shift'));
  useEffect(() => {
    let live = true;
    void data.shift().then((r) => {
      if (!live) return;
      setShiftSub(r.ok ? dt('shell.ctx.shift', { t: clockText(r.data.opened_at, offset) }) : dt('shell.ctx.no_shift'));
    });
    return () => void (live = false);
  }, [data, offset]);
  useEffect(() => {
    const slot = shell.contextSlot;
    if (slot === undefined) return;
    slot.set({ label: dt('shell.ctx.desk'), token: null, name: null, sub: shiftSub, screen: 'cashier' });
    return () => slot.set(null);
  }, [shell.contextSlot, shiftSub]);

  const rush = useSyncExternalStore(shell.rush?.subscribe ?? noSubscribe, () => shell.rush?.get()?.on === true);
  const subscribe = useMemo(() => {
    const bills = subscribeBills(shell.live);
    return (cb: () => void) => {
      const off = bills(cb);
      fxLive.current.add(cb);
      return () => {
        off();
        fxLive.current.delete(cb);
      };
    };
  }, [shell.live]);

  return (
    <DeskScreen
      data={shown}
      flows={flows}
      online={fx !== undefined ? fx.scenario !== 'offline' : shell.online}
      dayOpen={dayOpen}
      now={now}
      utcOffsetMs={fx !== undefined ? 5 * 3_600_000 : offset}
      // the device's name is not on the client (02b-TK build-shots PersonMenu note): the frames' drawer name stands in
      drawerName="Counter 1"
      rush={rush}
      openRef={openRef ?? (fx?.open !== undefined ? { seating_id: `seat-${fx.open.replace(/\W+/g, '')}` } : null)}
      subscribeLive={subscribe}
      tablet={shell.device.type === 'tablet'}
      // DB-1: the owner's uploaded QR of the picked wallet (served by the hub's asset route); none → no image
      qrImage={(m) => (m.qr === null || fx !== undefined ? null : <img className="dk-qr-img" src={m.qr.url} alt="" />)}
      {...(onTool ? { onTool } : {})}
    />
  );
}

/** 02b v1.0.37 SH-1: the Cash desk tab's count — bills waiting to pay + waiting for a manager — read by the shell on
 *  every tab (the same open-bills read and grouping as the desk's rail). null = not read / not a take-payment holder. */
export function useDeskCount(o: { enabled: boolean; transport: BillingTransport; live: LiveBus; nowMs: () => number }): number | null {
  const [n, setN] = useState<number | null>(null);
  const data = useMemo(() => hybridDesk({ transport: o.transport, modes: () => [], now: o.nowMs }), [o.transport, o.nowMs]);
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
