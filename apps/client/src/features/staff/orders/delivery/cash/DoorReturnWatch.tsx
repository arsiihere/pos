import { useEffect, useMemo, useRef, useState } from 'react';
import { MyRequestRow } from '@pos/events';
import { t } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { withShortDate } from '../../../../../i18n/token-label';
import { onRequestClosed } from '../../../../alerts/request-closes';
import { Ico } from '../../../../desk/parts';
import { useShell } from '../../../shell/hooks';
import { money } from '../../money';
import { PERMIT_POLL_MS } from '../intake/use-intake';
import { doorAsks, useDoorAsks, type Said } from './door-asks';
import { doorError, doorListApi, type DoorTransport } from './door-list-model';

// 12r v0.12 §3.7a second round (QA R-25): the desk that asked hears the manager's answer on any screen, also after a reload or at
// her next sign-in on this device. At a yes it prints the slip once and says who gets how much, until she taps OK. my-requests is
// read when something starts to wait, every 15 s, on a reconnect and at once on the request's close.

export function DoorReturnWatch() {
  const shell = useShell();
  const api = useMemo(() => doorListApi(shell.api as unknown as DoorTransport), [shell.api]);
  const view = useDoorAsks();
  const staff_id = shell.me?.staff_id ?? null;
  const live = shell.live;
  const kept = staff_id === null ? '' : doorAsks.of(staff_id).join(); // a new ask is read at once
  const some = staff_id !== null && (view.lists > 0 || kept !== '');

  useEffect(() => {
    const other = (e: StorageEvent) => {
      if (e.key === doorAsks.KEY) doorAsks.changed();
    };
    const bye = () => doorAsks.release();
    window.addEventListener('storage', other);
    window.addEventListener('pagehide', bye);
    return () => {
      window.removeEventListener('storage', other);
      window.removeEventListener('pagehide', bye);
    };
  }, []);

  useEffect(() => {
    if (!some || staff_id === null) return;
    let on = true;
    const read = async () => {
      const mine = doorAsks.of(staff_id); // before the read: an ask made meanwhile is not in its answer
      const isSaid = (id: string) => doorAsks.view().said.some((x) => x.alert_id === id);
      for (const id of mine) if (isSaid(id)) doorAsks.claim(id); // still this page's
      const res = await shell.api.query<{ requests?: unknown }>('/queries/my-requests').catch(() => null);
      if (!on || res === null || !res.ok) return;
      const rows = (Array.isArray(res.data?.requests) ? res.data.requests : []).flatMap((r) => {
        const p = MyRequestRow.safeParse(r);
        return p.success && p.data.kind === 'door_payment_return' ? [p.data] : [];
      });
      const label = (code: string | null | undefined) => (code == null ? '' : withShortDate(code));
      doorAsks.waits(staff_id, rows.filter((r) => r.state === 'pending').map((r) => ({ alert_id: r.alert_id, staff_id, label: label(r.lock.table_code), waiting_for: r.waiting_for ?? [] })));
      for (const alert_id of mine) {
        const row = rows.find((r) => r.alert_id === alert_id);
        if (row?.state === 'pending' || isSaid(alert_id) || doorAsks.busy.has(alert_id) || !doorAsks.claim(alert_id)) continue;
        doorAsks.busy.add(alert_id);
        const answer = await answerOf(alert_id, row === undefined ? null : row.state, label(row?.lock.table_code));
        doorAsks.busy.delete(alert_id);
        if (answer === null) doorAsks.release(alert_id);
        else doorAsks.say({ alert_id, staff_id, ...answer });
      }
    };
    /** null = the hub did not answer: once more at the next read. `state` null = answered on an earlier day: the hub's slip knows */
    const answerOf = async (alert_id: string, state: string | null, d: string): Promise<Pick<Said, 'tone' | 'text' | 'slip'> | null> => {
      if (state !== null && state !== 'approved') return { tone: 'warn', text: fill(t(state === 'rejected' ? 'dpay.rejected' : 'dpay.gone'), { d }), slip: null };
      const r = await api.slip(alert_id).catch(() => null);
      if (r === null || (!r.ok && r.error.kind !== 'api')) return null;
      if (r.ok) {
        const s = r.data;
        const name = s.to === 'rider' ? (s.name ?? '') : (doorAsks.about(alert_id)?.customer ?? t('dpay.customer'));
        return { tone: 'ok', text: fill(t('dpay.approved'), { d: withShortDate(s.token_label), name, amount: money(s.cash_minor) }), slip: s.printed ? 'printed' : 'none' };
      }
      // Rs 0 has no slip (§6.4a): his debt is closed and nothing is handed over
      if (r.error.kind === 'api' && r.error.code === 'DOOR_PAYMENT_NOT_FOUND') return state === null ? { tone: 'warn', text: t('dpay.over'), slip: null } : { tone: 'ok', text: fill(t('dpay.approved_none'), { d }), slip: null };
      return { tone: 'warn', text: doorError(r.error, d), slip: 'none' };
    };
    void read();
    const timer = setInterval(() => void read(), PERMIT_POLL_MS);
    const off = live.subscribe((m) => {
      if (m.kind === 'reconnect') void read();
    });
    const offClosed = onRequestClosed((id) => {
      if (doorAsks.of(staff_id).includes(id)) void read();
    });
    return () => {
      on = false;
      clearInterval(timer);
      off();
      offClosed();
    };
  }, [some, kept, staff_id, shell.api, live, api]);

  // an open list shows them itself
  return view.lists > 0 ? null : <DoorAnswers />;
}

/** the answers she has not tapped away yet */
export function DoorAnswers() {
  const shell = useShell();
  const api = useMemo(() => doorListApi(shell.api as unknown as DoorTransport), [shell.api]);
  const { said } = useDoorAsks();
  const [printing, setPrinting] = useState(false);
  const mine = said.filter((x) => x.staff_id === shell.me?.staff_id);
  // 12r QA R-56: at the bottom of the page the notice lies over an open window: every window ends above it
  const box = useRef<HTMLDivElement>(null);
  const some = mine.length > 0;
  useEffect(() => {
    const el = box.current;
    if (!some || el === null) return;
    const root = document.documentElement;
    const fit = () => {
      const r = el.getBoundingClientRect();
      const atBottom = el.closest('.dl-dp') === null && r.height > 0 && r.bottom > window.innerHeight - 24;
      root.style.setProperty('--said-h', atBottom ? `${Math.ceil(window.innerHeight - r.top)}px` : '0px');
      root.toggleAttribute('data-said', atBottom);
    };
    fit();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    ro?.observe(el);
    window.addEventListener('resize', fit);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', fit);
      root.removeAttribute('data-said');
    };
  }, [some]);
  if (mine.length === 0) return null;
  const print = async (a: Said) => {
    if (printing) return;
    setPrinting(true);
    const r = await api.slip(a.alert_id).catch(() => null);
    setPrinting(false);
    if (r !== null && r.ok && r.data.printed) doorAsks.say({ ...a, slip: 'printed' });
    else shell.toasts.show({ text: t('dpay.slip.none'), tone: 'warn' });
  };
  return (
    <div className="dl-said" ref={box}>
      {mine.map((a) => (
        <div key={a.alert_id} className={`tk-banner tk-banner--${a.tone}`} role="status" data-door-answer={a.alert_id}>
          <span className="dl-said__t">
            <b>{a.text}</b>
            {a.slip !== null && <span>{t(a.slip === 'printed' ? 'dpay.slip.printed' : 'dpay.slip.none')}</span>}
          </span>
          {a.slip === 'none' && (
            <button type="button" className="tk-btn" data-door-answer-print="" aria-disabled={printing} onClick={() => void print(a)}>
              <Ico n="print" />
              {t('dpay.slip.again')}
            </button>
          )}
          <button type="button" className="tk-btn tk-btn--primary" data-door-answer-ok="" onClick={() => doorAsks.forget(a.alert_id)}>
            {t('dpay.ok')}
          </button>
        </div>
      ))}
    </div>
  );
}
