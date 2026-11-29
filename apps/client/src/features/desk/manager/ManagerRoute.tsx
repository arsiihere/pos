import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { RequestView } from '../../alerts/RequestsToAnswer';
import { alertText, reasonText } from '../../alerts/labels';
import { activeModes } from '../../billing/BillScreen';
import type { BillingTransport } from '../../billing/api';
import { useShell } from '../../staff/shell/hooks';
import { dt } from '../i18n';
import { createManagerFixture, FIXTURE_REQUESTS } from '../data/manager-fixture';
import { hybridManager } from '../data/manager-hybrid';
import type { ManagerData, ManagerRequest } from '../data/manager-types';
import { ClosedDays } from './ClosedDays';
import { DayClose, type DayCloseExits } from './DayClose';
import { ManagerHome, type ManagerCan } from './ManagerHome';
import { MoneyTrail } from './MoneyTrail';
import { TodaySoFar } from './TodaySoFar';
import { ToVerify } from './ToVerify';
import { u3Fixture } from './fixture-switch';
import { dayLabel } from './parts';

// 05 v1.0.43 DU-21 – DU-24 / 02b v1.0.37 SH-3: the Manager tools routes inside the staff shell — `#/manager` (home),
// `#/reports` (Today so far), `#/days` (Closed days), `#/trail` (Money trail), `#/to-verify` (To verify),
// `#/day-close` (Close the day) — over the shell's one transport (hybrid adapter: today's hub + the PHASE 1 FIXTURE
// for the 05 v1.0.41 reads), with the context slot "Manager tools · Day {d} · open". The 05a permission gates stay
// in StaffApp (`gated`); this file only draws.

export type ManagerScreenName = 'home' | 'today' | 'days' | 'trail' | 'verify' | 'day-close';

export interface ManagerRouteProps {
  screen: ManagerScreenName;
  onNavigate: (path: string) => void;
  /** home */
  can?: ManagerCan;
  dayOpen?: 'open' | 'closed' | 'unknown';
  requests?: readonly RequestView[];
  startDay?: ReactNode;
  /** day close */
  exits?: DayCloseExits;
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
  const fx = u3Fixture();
  const fxStart = useRef(Date.now());
  const now = useCallback(() => (fx === undefined ? shell.clock.nowMs() : fx.now + (Date.now() - fxStart.current)), [fx, shell.clock]);
  const data: ManagerData = useMemo(
    () =>
      fx !== undefined
        ? createManagerFixture({ scenario: fx.scenario === 'offline' ? 'normal' : fx.scenario })
        : hybridManager({ transport: shell.api as unknown as BillingTransport, modes: () => activeModes(shell.config.snapshot()).map((m) => ({ name: m.name, kind: m.kind })) }),
    [fx, shell.api, shell.config],
  );
  const online = fx !== undefined ? fx.scenario !== 'offline' : shell.online;
  const offset = fx !== undefined ? 5 * 3_600_000 : shell.clock.utcOffsetMs;
  const toast = useCallback((m: { text: string; tone: 'ok' | 'warn' }) => shell.toasts.show(m), [shell.toasts]);

  // SH-3: "Manager tools · Day {d} · open"
  const [day, setDay] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void data.today().then((r) => live && r.ok && setDay(dayLabel(r.data.business_date)));
    return () => void (live = false);
  }, [data]);
  useEffect(() => {
    const slot = shell.contextSlot;
    if (slot === undefined) return;
    slot.set({ label: dt('shell.ctx.manager'), token: null, name: null, sub: day === null || p.dayOpen === 'closed' ? '' : dt('shell.ctx.manager_sub', { d: day }), screen: 'manager' });
    return () => slot.set(null);
  }, [shell.contextSlot, day, p.dayOpen]);

  const common = { data, online, now, utcOffsetMs: offset, onNavigate: p.onNavigate, toast };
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
      return <DayClose {...common} meName={shell.me?.name ?? null} exits={p.exits ?? { closeShift: false, ownShift: false, bill: false, requests: false, reports: false }} />;
    default:
      return (
        <ManagerHome
          {...common}
          requests={fx !== undefined ? FIXTURE_REQUESTS : (p.requests ?? []).filter((v) => v.state === 'open' && v.can_answer).map(requestOf)}
          can={p.can ?? { today: false, trail: false, shifts: false, days: false, verify: false, audit: false, devices: false, test: false, close: false }}
          dayOpen={p.dayOpen ?? 'unknown'}
          {...(p.startDay === undefined ? {} : { startDay: p.startDay })}
        />
      );
  }
}
