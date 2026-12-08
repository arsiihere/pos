import { useEffect, useRef, useState } from 'react';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import type { HubError } from '../../../../api/hub-admin';
import { useShell } from '../../shell/hooks';
import type { SeatingRef } from '../contracts';
import { DialogFrame } from './TableBusy';
import { CleanWarn, notYoursText, type Unserved } from './CleanWarn';

// 02a §3.13, §6.13, §8 Offline (02-D13 Clean, CleanWhileLocked, CleanOpenOrders): `CleanTable { table_id,
// seating_id }` through the one Enqueue (Q-3). Someone else's lock → "Clean anyway?" (client-side: his order stays
// on his screen as a draft; the fold ends his lock). `409 TABLE_HAS_OPEN_ORDERS { order_count }` → "The bill must be
// paid first" with OK. Other refusals → the sheet's error handling.
// ⚠️ 02a v1.1.18 DN-49 (QA12-1 (4)): CleanWarn's "Clean anyway" sends CleanTable again with `unserved_ok: true`.
// ⚠️ 02a v1.1.16 §8 CleanWarn (DN-27; review H-7, H-11): nothing is checked on the device first. `409 TABLE_HAS_UNSERVED
// { count, lines }` → the CleanWarn sheet from the refusal's details; `409 TABLE_NOT_YOURS { holder_staff_id,
// locked_by_staff_id }` → a plain message picked by the refusal's ids, with OK. A queued Clean refused on replay goes to
// the queue log (Q-2, H-19), never here.

export interface CleanProps {
  code: string;
  /** the seating the dialog opened on (T18) */
  seating: SeatingRef;
  /** someone else is taking an order here */
  lockedBy: string | null;
  /** the seating's holder ("Owais"), CleanWarn's sub-line */
  holderName: string;
  /**
   * ⚠️ 02a v1.1.19 DN-53 (QA13-14 MINOR): the tile says food is still coming (paidState "coming"): the dialog asks the
   * hub at once (plain CleanTable, no `unserved_ok`), so the only warning is the hub's CleanWarn — never a generic
   * "Mark clean?" first. Still drawn only from the refusal (DN-27).
   */
  unserved?: boolean;
  /** a staff name from the map (holder, assignee or lock of any tile) */
  nameOf(staff_id: string): string;
  onClose(): void;
  onCleaned(): void;
  onFailed(error: HubError): void;
}

export function Clean({ code, seating, lockedBy, holderName, unserved: coming = false, nameOf, onClose, onCleaned, onFailed }: CleanProps) {
  const { enqueue, toasts, localFlags, me } = useShell();
  const [busy, setBusy] = useState(false);
  const [openOrders, setOpenOrders] = useState<number | null>(null);
  const [unserved, setUnserved] = useState<Unserved | null>(null);
  const [notYours, setNotYours] = useState<string | null>(null);
  const inflight = useRef(false);
  const asked = useRef(false);
  const [asking, setAsking] = useState(coming && lockedBy === null);
  useEffect(() => {
    if (!asking || asked.current) return;
    asked.current = true;
    void clean().finally(() => setAsking(false));
  }, []);

  /** Cancel / Close do nothing while the send is in flight */
  const close = () => {
    if (!inflight.current) onClose();
  };

  /** ⚠️ 02a v1.1.18 DN-49: `unservedOk` = "Clean anyway" on CleanWarn (the unserved food stays on the Pass) */
  async function clean(unservedOk = false): Promise<void> {
    if (inflight.current) return;
    inflight.current = true;
    setBusy(true);
    const payload = unservedOk ? { table_id: seating.table_id, seating_id: seating.seating_id, unserved_ok: true as const } : { table_id: seating.table_id, seating_id: seating.seating_id };
    const r = await enqueue<{ reason: 'cleaned' | 'left_without_order' }>('CleanTable', payload, {
      table_id: seating.table_id,
      seating_id: seating.seating_id,
      label: `${t('clean.label')} · ${code}`,
    });
    inflight.current = false;
    setBusy(false);
    if (r.status === 'refused') {
      if (r.error.code === 'TABLE_HAS_OPEN_ORDERS') {
        const n = r.error.details['order_count'];
        setOpenOrders(typeof n === 'number' ? n : 0);
        return;
      }
      if (r.error.code === 'TABLE_HAS_UNSERVED') {
        const d = r.error.details;
        const lines = Array.isArray(d['lines']) ? (d['lines'] as Array<{ name?: unknown; units?: unknown }>) : [];
        setUnserved({
          count: typeof d['count'] === 'number' ? d['count'] : 0,
          lines: lines.map((l) => ({ name: typeof l.name === 'string' ? l.name : '', units: typeof l.units === 'number' ? l.units : 1 })),
        });
        return;
      }
      if (r.error.code === 'TABLE_NOT_YOURS') {
        const d = r.error.details;
        const id = (v: unknown) => (typeof v === 'string' ? v : null);
        setNotYours(notYoursText(code, { holder: id(d['holder_staff_id']), locker: id(d['locked_by_staff_id']) }, me?.staff_id ?? null, nameOf));
        return;
      }
      onFailed(r.error);
      return;
    }
    if (r.status === 'queued') toasts.show(r.logged === true ? { text: t('queue.in_log'), tone: 'warn' } : { text: t('tables.toast.queued'), tone: 'info' });
    else if (r.status === 'needs_hub') toasts.show({ text: t('tables.toast.needs_hub'), tone: 'warn' });
    else {
      // the party left: this device's "Call sent" (Q-16, keyed by table) must not stick to the next party
      localFlags.clearCallSent(seating.table_id);
      toasts.show({ text: fill(t('tables.toast.free'), { table: code }), tone: 'ok' });
    }
    onCleaned();
  }

  if (unserved !== null) return <CleanWarn code={code} holderName={holderName} unserved={unserved} busy={busy} onClose={close} onCleanAnyway={() => void clean(true)} />;
  if (asking) {
    return (
      <DialogFrame code={code} title={code} onClose={close}>
        <p className="dlg__line" role="status" data-clean-asking="">
          {t('send.checking')}
        </p>
      </DialogFrame>
    );
  }
  if (notYours !== null) {
    return (
      <DialogFrame code={code} title={fill(t('clean.title'), { table: code })} onClose={close}>
        <div className="msg c-danger" role="alert" data-not-yours="">
          <span>{notYours}</span>
        </div>
        <div className="acts acts--1">
          <button type="button" className="btn" onClick={onClose}>
            {t('tables.ok')}
          </button>
        </div>
      </DialogFrame>
    );
  }
  if (openOrders !== null) {
    return (
      <DialogFrame code={code} title={fill(t('clean.title'), { table: code })} onClose={close}>
        <div className="msg c-danger" role="alert">
          <span>{fill(t('clean.open_orders'), { table: code, n: String(openOrders) })}</span>
        </div>
        <div className="acts acts--1">
          <button type="button" className="btn" onClick={onClose}>
            {t('tables.ok')}
          </button>
        </div>
      </DialogFrame>
    );
  }
  if (lockedBy !== null) {
    return (
      <DialogFrame code={code} title={fill(t('busy.title'), { name: lockedBy })} onClose={close}>
        <p className="dlg__line">{fill(t('clean.anyway_body'), { table: code })}</p>
        <div className="acts">
          <button type="button" className="btn" disabled={busy} onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void clean()}>
            {t('clean.anyway')}
          </button>
        </div>
      </DialogFrame>
    );
  }
  return (
    <DialogFrame code={code} title={fill(t('clean.title'), { table: code })} onClose={close}>
      <p className="dlg__line">{t('clean.body')}</p>
      <div className="acts">
        <button type="button" className="btn" disabled={busy} onClick={close}>
          {t('common.cancel')}
        </button>
        <button type="button" className="btn btn--primary" disabled={busy} onClick={() => void clean()}>
          {t('sheet.mark_clean')}
        </button>
      </div>
    </DialogFrame>
  );
}
