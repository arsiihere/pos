import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AnswerSender, HubLink } from '../../alerts/answer';
import { againIn } from '../../alerts/request-facts';
import type { RequestView } from '../../alerts/RequestsToAnswer';
import type { BillingTransport } from '../../billing/api';
import { useShell } from '../../staff/shell/hooks';
import { phoneRequests, phoneVerifyApi, withRequestFacts } from '../data/devices-live';
import type { PhoneRequest } from '../data/devices-types';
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
  const rowCards = useMemo(() => phoneRequests(p.rows), [p.rows]);
  // ⚠️ 05 v1.0.46 DU-44 (DB-44 (3)): a cash-difference card gets its reason and note from the hub once read
  const [requests, setRequests] = useState<PhoneRequest[]>(rowCards);
  useEffect(() => {
    setRequests(rowCards);
    let live = true;
    // ⚠️ 05 v1.0.56 L3 (R5-45): every other manager card gets the cashier's reason and note too
    const transport = shell.api as unknown as BillingTransport;
    // ⚠️ 05 v1.0.65 QA10-3 / QA10-4: one read, the facts the desk and the inbox show (alerts/request-facts)
    // 12r QA R-88: a read that got no answer is asked again while the page is open
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = (n: number): void => {
      let missed = false;
      void withRequestFacts(transport, rowCards, () => (missed = true)).then((r) => {
        if (!live) return;
        setRequests(r);
        if (missed) timer = setTimeout(() => read(n + 1), againIn(n));
      });
    };
    read(0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [rowCards, shell.api]);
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
