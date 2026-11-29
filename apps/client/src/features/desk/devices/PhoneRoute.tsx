import { useCallback, useMemo } from 'react';
import type { AnswerSender, HubLink } from '../../alerts/answer';
import type { RequestView } from '../../alerts/RequestsToAnswer';
import type { BillingTransport } from '../../billing/api';
import { useShell } from '../../staff/shell/hooks';
import { phoneRequests, phoneVerifyApi } from '../data/devices-live';
import { PhoneApprovals } from './PhoneApprovals';
import { PhoneToVerify } from './PhoneToVerify';

// 05 v1.0.43 DU-25 (PHASE 2): the approver's phone routes inside the staff shell — `#/approve` (the 01d requests this
// person can answer, redrawn as the phone cards; answers through the shell's own AnswerRequest sender and hub socket)
// and, on a phone, `#/to-verify` (To verify as cards, 05 v1.0.41 DB-4 through desk-build's billing api on the shell's
// transport). Data: the hub only (data/devices-live.ts).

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
  const requests = useMemo(() => phoneRequests(p.rows), [p.rows]);
  const toast = useCallback((m: { text: string; tone: 'ok' | 'warn' }) => shell.toasts.show(m), [shell.toasts]);
  const verifyApi = useMemo(() => phoneVerifyApi(shell.api as unknown as BillingTransport), [shell.api]);

  if (p.screen === 'verify') return <PhoneToVerify api={verifyApi} online={shell.online} utcOffsetMs={shell.clock.utcOffsetMs} onInbox={() => p.onNavigate('/inbox')} toast={toast} />;
  return (
    <PhoneApprovals
      requests={requests}
      sender={p.sender}
      link={p.link}
      meName={p.meName}
      utcOffsetMs={shell.clock.utcOffsetMs}
      inboxCount={p.inboxCount}
      onBack={() => p.onNavigate('/requests')}
      onInbox={() => p.onNavigate('/inbox')}
    />
  );
}
