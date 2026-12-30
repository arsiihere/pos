import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { RequestView } from '../../alerts/RequestsToAnswer';
import { alertText, billChip, reasonText } from '../../alerts/labels';
import { activeModes } from '../../billing/BillScreen';
import { billingApi, type BillingTransport } from '../../billing/api';
import { BILL_LIST_FRAMES, SHIFT_FRAMES } from '../../billing/frames';
import { useShell } from '../../staff/shell/hooks';
import { ClosingFormsRow, FormsCard } from '../../forms/FormsCard';
import { t } from '../../../i18n';
import { dt } from '../i18n';
import { liveManager } from '../data/manager-live';
import type { ManagerData, ManagerRequest } from '../data/manager-types';
import { ClosedDays } from './ClosedDays';
import { DayClose, type DayCloseExits } from './DayClose';
import { ManagerHome, type ManagerCan } from './ManagerHome';
import { MoneyTrail } from './MoneyTrail';
import { TodaySoFar } from './TodaySoFar';
import { ToVerify } from './ToVerify';
import { RidersMap } from '../../staff/orders/delivery/map/RidersMap';
import { useRiderTripsShown } from '../../staff/orders/delivery/map/use-riders';
import { dayHeader } from './parts';

// 05 v1.0.43 DU-21 – DU-24 / 02b v1.0.37 SH-3: the Manager tools routes inside the staff shell — `#/manager` (home),
// `#/reports` (Today so far), `#/days` (Closed days), `#/trail` (Money trail), `#/to-verify` (To verify),
// `#/day-close` (Close the day) — over the shell's one transport (data/manager-live.ts: desk-build's billing api,
// 05 v1.0.41; the Money trail from the 04 audit log when the person holds `view-audit-log`), with the context slot
// "Manager tools · Day {d} · open". The 05a permission gates stay in StaffApp (`gated`); this file only draws.

export type ManagerScreenName = 'home' | 'today' | 'days' | 'trail' | 'verify' | 'day-close' | 'riders';

export interface ManagerRouteProps {
  screen: ManagerScreenName;
  onNavigate: (path: string) => void;
  /** home */
  can?: ManagerCan;
  dayOpen?: 'open' | 'closed' | 'unknown';
  requests?: readonly RequestView[];
  startDay?: ReactNode;
  /** ⚠️ 05 v1.0.47 QA-28 (F25): this device is shared (05a access `everyone`); else the requests open at `answerPath` */
  shared?: boolean;
  answerPath?: string;
  /** day close */
  exits?: DayCloseExits;
}

/** a 01d request as Manager home lists it (the alert's own texts; the amount from its details) */
export function requestOf(v: RequestView): ManagerRequest {
  // ⚠️ 05 v1.0.76 QA17 NIT 23: the bill leads when the alert's own words do not name it ("T12 · Void request")
  const text = alertText(v);
  const bill = billChip(v.card ?? v.lock);
  return {
    alert_id: v.alert_id,
    title: bill !== null && !text.includes(bill) ? `${bill} · ${text}` : text,
    reason: reasonText(v.card?.details?.reason ?? null, v.card ?? null),
    pct: null, // 01d v1.3.13 card total / % is not on today's request row
    who: v.card?.requester_name ?? v.lock.requester_name ?? null,
    at: v.raised_at,
    amount_minor: v.card?.details?.amount ?? null,
    kind: v.kind,
    card_key: v.card?.kind_label_key ?? null,
  };
}

export function ManagerRoute(p: ManagerRouteProps) {
  const shell = useShell();
  const now = useCallback(() => shell.clock.nowMs(), [shell.clock]);
  const data: ManagerData = useMemo(
    () =>
      liveManager({
        transport: shell.api as unknown as BillingTransport,
        modes: () => activeModes(shell.config.snapshot()).map((m) => ({ name: m.name, kind: m.kind })),
        // G-4: the 04 audit log; without view-audit-log the trail stays empty (never a made-up row)
        trail: {
          log: (q, c, l) => shell.api.auditLog(q, c, l),
          allowed: () => shell.permissions.allowed('view-audit-log'),
          now: () => shell.clock.nowMs(),
          utcOffsetMs: () => shell.clock.utcOffsetMs,
          staff: () => shell.api.auditStaff(), // ⚠️ 05 v1.0.50 R3-21: an advance's recipient
        },
      }),
    [shell.api, shell.config, shell.permissions, shell.clock],
  );
  const ridersTile = useRiderTripsShown(p.can?.riders === true); // 12r v0.10 GH-1
  const online = shell.online;
  const offset = shell.clock.utcOffsetMs;
  const toast = useCallback((m: { text: string; tone: 'ok' | 'warn' }) => shell.toasts.show(m), [shell.toasts]);

  // SH-3: "Manager tools · Day {d} · open"
  const [day, setDay] = useState<string | null>(null);
  // ⚠️ 05 v1.0.50 QD-13 (R3-25): the day closed on this screen — the header no longer says "open"
  const [closedHere, setClosedHere] = useState(false);
  useEffect(() => {
    let live = true;
    // ⚠️ 05 v1.0.72 QA14-21 (MINOR): the X itself (1 read; its `prev_day`) — a same-date Day 2 reads "8 Dec · DR-0002"
    void billingApi(shell.api as unknown as BillingTransport)
      .xReport()
      .then((r) => live && r.ok && setDay(dayHeader(r.data.report.business_date, r.data.prev_day)));
    return () => void (live = false);
  }, [shell.api, p.dayOpen]); // ⚠️ 05 v1.0.74 QA16-15: read again when the day starts (a same-date Day 2 → DR-0002)
  useEffect(() => {
    const slot = shell.contextSlot;
    if (slot === undefined) return;
    slot.set({ label: p.screen === 'riders' ? t('dl.trips.title') : dt('shell.ctx.manager'), token: null, name: null, sub: day === null || p.dayOpen === 'closed' || closedHere ? '' : dt('shell.ctx.manager_sub', { d: day }), screen: 'manager', ...(p.screen === 'home' ? {} : { home: '/manager' }) }); // ⚠️ 05 v1.0.86 QA23-11
    return () => slot.set(null);
  }, [shell.contextSlot, day, p.dayOpen, closedHere, p.screen]);

  // ⚠️ 05 v1.0.47 QA-29 (F12): the screens read the hub again on the live bill frames (a payment, a removal, a To
  // verify answer) and on reconnect, as the Cash desk does
  const liveBus = shell.live;
  const live = useCallback(
    (onChange: () => void) =>
      liveBus.subscribe((msg) => {
        // ⚠️ 05 v1.0.50 QD-12 (F39, R3-14): the shift frames too — a shift closed or opened elsewhere moves the day close
        if (msg.kind === 'reconnect' || (msg.kind === 'event' && (BILL_LIST_FRAMES.has(msg.event.event_type) || SHIFT_FRAMES.has(msg.event.event_type)))) onChange();
      }),
    [liveBus],
  );
  const inventory = shell.inventory === undefined ? {} : { inventory: shell.inventory }; // ⚠️ 08 v1.4.7 §8.6
  const common = { data, online, now, utcOffsetMs: offset, onNavigate: p.onNavigate, toast, live, jobs: liveBus }; // ⚠️ 05 v1.0.71 QA13-13: + jobs
  // ⚠️ 05 v1.0.65 QA10-6 (R10-6): a screen read while no day was open reads again once the day starts (Start day on this
  // phone or elsewhere) — never "Bills didn't load" until a manual reload
  const dayKey = p.dayOpen ?? 'unknown';
  // ⚠️ 05 v1.0.70 QA12-16: a day STARTED (closed → open, here or elsewhere) leaves the "Day closed · printing" screen —
  // the day close is mounted afresh for the new day (never keyed on every change: the close itself turns the day closed)
  const starts = useDayStarts(dayKey, () => {
    setClosedHere(false);
    afterDayStart(p.screen, p.onNavigate);
  });
  switch (p.screen) {
    case 'today':
      return <TodaySoFar key={dayKey} {...common} />;
    case 'days':
      return <ClosedDays key={dayKey} {...common} />;
    case 'trail':
      return <MoneyTrail key={dayKey} {...common} />;
    case 'verify':
      return <ToVerify key={dayKey} {...common} />;
    case 'riders':
      return (
        // 12r v0.10 §8.3 (12-Q69): the board's Trips, for a manager on any staff device
        <div className="osc dl">
          <RidersMap at="manager" />
        </div>
      );
    case 'day-close':
      return (
        <DayClose
          key={`dc${starts}`}
          {...common}
          meName={shell.me?.name ?? null}
          exits={p.exits ?? { closeShift: false, ownShift: false, bill: false, requests: false, reports: false }}
          onClosed={() => setClosedHere(true)}
          dayOpen={dayKey}
          minGapHours={shell.config.snapshot()?.day_min_gap_hours ?? null}
          {...inventory}
          // 17 v0.4 C-25, C-26
          forms={{ card: <FormsCard from="day-close" />, row: <ClosingFormsRow /> }}
        />
      );
    default:
      return (
        <ManagerHome
          key={dayKey}
          {...common}
          requests={(p.requests ?? []).filter((v) => v.state === 'open' && v.can_answer).map(requestOf)}
          can={p.can !== undefined ? { ...p.can, riders: ridersTile } : { today: false, trail: false, shifts: false, days: false, verify: false, audit: false, devices: false, test: false, close: false }}
          dayOpen={p.dayOpen ?? 'unknown'}
          {...inventory}
          forms={<FormsCard from="manager" />}
          {...(p.startDay === undefined ? {} : { startDay: p.startDay })}
          {...(p.shared === undefined ? {} : { shared: p.shared })}
          {...(p.answerPath === undefined ? {} : { answerPath: p.answerPath })}
        />
      );
  }
}

/**
 * ⚠️ 05 v1.0.86 QA23-11: a day started (here or elsewhere) while Close the day is on screen — the closed day's page, or
 * its "closed · printing" — lands on Manager tools: nothing is left to close on a day that has just begun.
 */
export function afterDayStart(screen: string | undefined, onNavigate: (path: string) => void): void {
  if (screen === 'day-close') onNavigate('/manager');
}

/** ⚠️ 05 v1.0.70 QA12-16: how many times a day STARTED while this screen was up (closed → open) — the day close's key */
export function useDayStarts(dayKey: string, onStart: () => void): number {
  const [starts, setStarts] = useState(0);
  const dayWas = useRef(dayKey);
  useEffect(() => {
    const was = dayWas.current;
    dayWas.current = dayKey;
    if (was === 'closed' && dayKey === 'open') {
      setStarts((n) => n + 1);
      onStart();
    }
  }, [dayKey]);
  return starts;
}
