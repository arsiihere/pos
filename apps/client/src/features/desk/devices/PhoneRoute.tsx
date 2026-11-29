import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { AnswerSender, HubLink } from '../../alerts/answer';
import type { RequestView } from '../../alerts/RequestsToAnswer';
import { activeModes } from '../../billing/BillScreen';
import type { BillingTransport } from '../../billing/api';
import { useShell } from '../../staff/shell/hooks';
import { createPhoneFixture } from '../data/devices-fixture';
import { phoneRequests } from '../data/devices-hybrid';
import { createManagerFixture } from '../data/manager-fixture';
import { hybridManager } from '../data/manager-hybrid';
import type { PhoneRequest } from '../data/devices-types';
import { PhoneApprovals } from './PhoneApprovals';
import { PhoneToVerify } from './PhoneToVerify';

// 05 v1.0.42 DU-25 (lane U4): the approver's phone routes inside the staff shell — `#/approve` (the 01d requests this
// person can answer, redrawn as the phone cards; answers through the shell's own AnswerRequest sender and hub socket)
// and, on a phone, `#/to-verify` (To verify as cards). Data: today's 01d request rows (hybrid) + the PHASE 1 FIXTURE.
//
// PHASE 1 ONLY: a build-shot run sets `window.__POS_DESK_U4_FIXTURE__` (Playwright addInitScript) to draw the frames'
// data (data/devices-fixture.ts, data/manager-fixture.ts); nothing else reads it, and PHASE 2 deletes it.

declare global {
  interface Window {
    __POS_DESK_U4_FIXTURE__?: { now: number; offline?: boolean };
  }
}

const NONE: readonly PhoneRequest[] = [];
const noSubscribe = () => () => undefined;

export interface PhoneRouteProps {
  screen: 'approve' | 'verify';
  rows: readonly RequestView[];
  sender: AnswerSender;
  link: HubLink;
  meName: string;
  inboxCount: number;
  onNavigate: (path: string) => void;
}

export function PhoneRoute(p: PhoneRouteProps) {
  const shell = useShell();
  const fx = typeof window === 'undefined' ? undefined : window.__POS_DESK_U4_FIXTURE__;
  const phoneFx = useMemo(() => (fx === undefined ? null : createPhoneFixture({ now: fx.now })), [fx]);
  const fxRows = useSyncExternalStore(phoneFx?.subscribe ?? noSubscribe, () => phoneFx?.requests() ?? NONE);
  const hubRows = useMemo(() => phoneRequests(p.rows), [p.rows]);
  const offset = fx !== undefined ? 5 * 3_600_000 : shell.clock.utcOffsetMs;
  const toast = useCallback((m: { text: string; tone: 'ok' | 'warn' }) => shell.toasts.show(m), [shell.toasts]);
  const verifyData = useMemo(
    () =>
      fx !== undefined
        ? createManagerFixture()
        : hybridManager({ transport: shell.api as unknown as BillingTransport, modes: () => activeModes(shell.config.snapshot()).map((m) => ({ name: m.name, kind: m.kind })) }),
    [fx, shell.api, shell.config],
  );

  if (p.screen === 'verify')
    return <PhoneToVerify data={verifyData} online={fx !== undefined ? fx.offline !== true : shell.online} utcOffsetMs={offset} onInbox={() => p.onNavigate('/inbox')} toast={toast} />;
  return (
    <PhoneApprovals
      requests={phoneFx !== null ? fxRows : hubRows}
      sender={phoneFx?.sender ?? p.sender}
      link={phoneFx?.link ?? p.link}
      meName={p.meName}
      utcOffsetMs={offset}
      inboxCount={phoneFx?.inboxCount() ?? p.inboxCount}
      onBack={() => p.onNavigate('/requests')}
      onInbox={() => p.onNavigate('/inbox')}
    />
  );
}
