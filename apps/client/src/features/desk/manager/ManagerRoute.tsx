import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { RequestView } from '../../alerts/RequestsToAnswer';
import { alertText, reasonText } from '../../alerts/labels';
import { activeModes } from '../../billing/BillScreen';
import type { BillingTransport } from '../../billing/api';
import { BILL_LIST_FRAMES, SHIFT_FRAMES } from '../../billing/frames';
import { useShell } from '../../staff/shell/hooks';
import { dt } from '../i18n';
import { liveManager } from '../data/manager-live';
import type { ManagerData, ManagerRequest } from '../data/manager-types';
import { ClosedDays } from './ClosedDays';
import { DayClose, type DayCloseExits } from './DayClose';
import { ManagerHome, type ManagerCan } from './ManagerHome';
import { MoneyTrail } from './MoneyTrail';
import { TodaySoFar } from './TodaySoFar';
import { ToVerify } from './ToVerify';
import { dayLabel } from './parts';

// 05 v1.0.43 DU-21 – DU-24 / 02b v1.0.37 SH-3: the Manager tools routes inside the staff shell — `#/manager` (home),
// `#/reports` (Today so far), `#/days` (Closed days), `#/trail` (Money trail), `#/to-verify` (To verify),
// `#/day-close` (Close the day) — over the shell's one transport (data/manager-live.ts: desk-build's billing api,
// 05 v1.0.41; the Money trail from the 04 audit log when the person holds `view-audit-log`), with the context slot
// "Manager tools · Day {d} · open". The 05a permission gates stay in StaffApp (`gated`); this file only draws.

export type ManagerScreenName = 'home' | 'today' | 'days' | 'trail' | 'verify' | 'day-close';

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
  /** ⚠️ 05 v1.0.49 QC-3: the person may release a card machine (close-shift-for-others) */
  release?: boolean;
  /** day close */
  exits?: DayCloseExits;
  /** ⚠️ 05 v1.0.50 QD-8: day close's "Mark refunded" (the 01d AnswerRequest accept, as the signed-in person) */
  answer?: (alert_id: string) => Promise<string | null>;
}

/** a 01d request as Manager home lists it (the alert's own texts; the amount from its details) */
function requestOf(v: RequestView): ManagerRequest {
  return {
    alert_id: v.alert_id,
    title: alertText(v),
    reason: reasonText(v.card?.details?.reason ?? null, v.card ?? null),
    pct: null, // 01d v1.3.13 card total / % is not on today's request row
    who: v.card?.requester_name ?? v.lock.requester_name ?? null,
    at: v.raised_at,
    amount_minor: v.card?.details?.amount ?? null,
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
  const online = shell.online;
  const offset = shell.clock.utcOffsetMs;
  const toast = useCallback((m: { text: string; tone: 'ok' | 'warn' }) => shell.toasts.show(m), [shell.toasts]);

  // SH-3: "Manager tools · Day {d} · open"
  const [day, setDay] = useState<string | null>(null);
  // ⚠️ 05 v1.0.50 QD-13 (R3-25): the day closed on this screen — the header no longer says "open"
  const [closedHere, setClosedHere] = useState(false);
  useEffect(() => {
    let live = true;
    void data.today().then((r) => live && r.ok && setDay(dayLabel(r.data.business_date)));
    return () => void (live = false);
  }, [data]);
  useEffect(() => {
    const slot = shell.contextSlot;
    if (slot === undefined) return;
    slot.set({ label: dt('shell.ctx.manager'), token: null, name: null, sub: day === null || p.dayOpen === 'closed' || closedHere ? '' : dt('shell.ctx.manager_sub', { d: day }), screen: 'manager' });
    return () => slot.set(null);
  }, [shell.contextSlot, day, p.dayOpen, closedHere]);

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
  const common = { data, online, now, utcOffsetMs: offset, onNavigate: p.onNavigate, toast, live };
  switch (p.screen) {
    case 'today':
      return <TodaySoFar {...common} />;
    case 'days':
      return <ClosedDays {...common} />;
    case 'trail':
      return <MoneyTrail {...common} />;
    case 'verify':
      return <ToVerify {...common} />;
    case 'day-close':
      return (
        <DayClose
          {...common}
          meName={shell.me?.name ?? null}
          exits={p.exits ?? { closeShift: false, ownShift: false, bill: false, requests: false, reports: false }}
          {...(p.answer === undefined ? {} : { answer: p.answer })}
          onClosed={() => setClosedHere(true)}
        />
      );
    default:
      return (
        <ManagerHome
          {...common}
          requests={(p.requests ?? []).filter((v) => v.state === 'open' && v.can_answer).map(requestOf)}
          can={p.can ?? { today: false, trail: false, shifts: false, days: false, verify: false, audit: false, devices: false, test: false, close: false }}
          dayOpen={p.dayOpen ?? 'unknown'}
          {...(p.startDay === undefined ? {} : { startDay: p.startDay })}
          {...(p.shared === undefined ? {} : { shared: p.shared })}
          {...(p.answerPath === undefined ? {} : { answerPath: p.answerPath })}
          release={p.release === true}
        />
      );
  }
}
