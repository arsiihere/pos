import { VOID_DISPOSITIONS, type VoidDisposition } from '@pos/domain';
import { useState } from 'react';
import type { HubError } from '../../../../../api/hub-admin';
import { t } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { Dialog } from '../../../../alerts/ui';
import { billingApi } from '../../../../billing/api';
import type { BillView } from '../../../../billing/contracts';
import { billingErrorKey } from '../../../../billing/errors';
import { useShell } from '../../../shell/hooks';
import { ltr } from '../../sheets/TkSheetParts';
import { deliveryErrorKey } from './DeliveryDrawer';

// ⚠️ 12 v1.6 D-6 (05 v1.0.99 BL-3; owner 12-Q27, 12-Q31): the Cancel of a PAID delivery (WAITING or CAME_BACK). One
// `ReturnFromInvoice { invoice_id, lines: 'all', reason_code, disposition }` per live sale invoice of the key (a split bill
// has several), raised together, one manager approval each (D3-M4). The money stays owed until it leaves at the desk
// (RecordReturnRefund, the billing return flow) — told, never paid here. ⚠️ 05 v1.0.103 D-10 (owner D-10, 2026-12-21;
// QA R3-08): by the mode the cashier picks there (cash, card, wallet), no longer always cash from the drawer.
// The desk ReturnSheet picks units of ONE receipt with the desk reasons; a delivery cancel is always every unit of every
// receipt with a delivery reason, so this sheet asks for the one thing left to choose: what happens to the food.

/** the receipts with something still to return: closed splits whose invoice has a unit not yet returned */
export function liveInvoices(b: BillView | null): Array<{ invoice_id: string; invoice_ref: string }> {
  if (b === null) return [];
  return b.splits.flatMap((s) => {
    const inv = s.state === 'closed' ? s.invoice : null;
    if (inv == null) return [];
    const left = inv.lines === undefined || inv.lines.some((l) => l.units > l.returned_units);
    return left ? [{ invoice_id: inv.invoice_id, invoice_ref: inv.invoice_ref }] : [];
  });
}

const errText = (e: HubError) => t(e.kind === 'api' && e.code.startsWith('RETURN_') ? billingErrorKey(e.code, e.details ?? {}) : deliveryErrorKey(e));

export function PaidCancel(p: { d: string; cameBack: boolean; bill: BillView | null; onClose: () => void; onAsked: () => void }) {
  const s = useShell();
  const receipts = liveInvoices(p.bill);
  const may = s.permissions.allowed('take-payment') || s.permissions.requiresApproval('take-payment');
  const [disposition, setDisposition] = useState<VoidDisposition>('wastage');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [asked, setAsked] = useState<string[]>([]);
  const left = receipts.filter((r) => !asked.includes(r.invoice_id));
  const ready = may && left.length > 0 && !busy;
  const ask = async () => {
    if (!ready) return;
    setBusy(true);
    setErr(null);
    const api = billingApi(s.api);
    const done: string[] = [];
    for (const r of left) {
      const answer = await api.returnFromInvoice({ invoice_id: r.invoice_id, lines: 'all', reason_code: p.cameBack ? 'delivery_came_back' : 'delivery_cancelled', disposition });
      if (!answer.ok) {
        setErr(errText(answer.error));
        break;
      }
      done.push(r.invoice_id);
    }
    setAsked((a) => [...a, ...done]);
    setBusy(false);
    if (done.length > 0) p.onAsked();
  };
  const allAsked = receipts.length > 0 && left.length === 0;
  return (
    <Dialog sheet={false} labelledBy="dd-pc-t" onClose={p.onClose} className="dlg--w tk-dlg dd-sheet dd-sheet--paid-cancel">
      <div data-paid-cancel="">
        <h2 id="dd-pc-t" className="tk-dlg__t">
          {fill(t('ds.pc.title'), { d: ltr(p.d) })}
        </h2>
        <p className="muted">{t('ds.pc.how')}</p>
        <div className="row wrap" aria-label={t('ds.pc.receipts')}>
          {receipts.length === 0 ? (
            <span>{t('ds.pc.none')}</span>
          ) : (
            receipts.map((r) => (
              <span key={r.invoice_id} className="tk-chip" data-pc-receipt="" dir="ltr">
                {r.invoice_ref}
              </span>
            ))
          )}
        </div>
        <div className="row wrap" role="group" aria-label={t('ds.pc.food')}>
          <b>{t('ds.pc.food')}</b>
          {VOID_DISPOSITIONS.map((d) => (
            <button key={d} type="button" className="tk-chip" aria-pressed={disposition === d} data-pc-disp={d} disabled={asked.length > 0} onClick={() => setDisposition(d)}>
              {t(`void.disposition.${d}`)}
            </button>
          ))}
        </div>
        {!may && <div className="tk-hint">{t('ds.pc.no_perm')}</div>}
        {err !== null && (
          <div className="tk-hint dk-u4-err" role="alert" data-pc-err="">
            {err}
          </div>
        )}
        {asked.length > 0 && (
          <div className="tk-hint" role="status" data-pc-asked="">
            {fill(t('ds.pc.asked'), { n: String(asked.length) })}
          </div>
        )}
        <div className="tk-dlg__acts">
          <button type="button" className="tk-btn" onClick={p.onClose}>
            {allAsked ? t('ds.close') : t('dd.keep_order') /* ⚠️ 12 v1.6 QA R3-26 minors: it only closes the sheet */}
          </button>
          {!allAsked && (
            <button type="button" className="tk-btn tk-btn--primary" disabled={!ready} data-pc-ask="" onClick={() => void ask()}>
              {t('ds.pc.ask')}
            </button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
