// ⚠️ 02b v1.0.64 DN-B90 (05 v1.0.93 D7F-4; 07 QA4: removing a takeaway's only line asked nothing): a removal that takes
// an order's last live line cancels the order — the Remove dialogs ask why, with 04's reason chips (as the Void and
// Cancel order sheets), and RemoveItems carries it (`reason`, copied onto each ItemRemoved and the audit row). One rule
// (`takesLastLine`) and one block for every Remove dialog (TkRemove, RemoveSheet); Cancel order / table sends its own
// sheet's reason.
import type { VoidReasonCode } from '@pos/domain';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import type { SeatingLine } from '../staff/orders/contracts';
import { useShell } from '../staff/shell/hooks';
import { reasonChips, REASON_KEY, VOID_NOTE_MAX } from './model';

/** true when removing `units` (top-level line → units) leaves the order with no live line (the order is cancelled). Pure. */
export function takesLastLine(lines: readonly Pick<SeatingLine, 'order_item_id' | 'parent_order_item_id' | 'live_units'>[], units: ReadonlyMap<string, number>): boolean {
  const live = lines.filter((l) => l.parent_order_item_id === null && l.live_units > 0);
  return live.length > 0 && live.every((l) => (units.get(l.order_item_id) ?? 0) >= l.live_units);
}

export interface RemoveReasonState {
  reason: VoidReasonCode | null;
  note: string;
}

/** the reason is complete (a chip; `other` with a note) */
export function reasonReady(s: RemoveReasonState): boolean {
  return s.reason !== null && (s.reason !== 'other' || s.note.trim() !== '');
}

/** RemoveItems' `reason` from the dialog's state (null: not complete) */
export function reasonPayload(s: RemoveReasonState): { reason_code: VoidReasonCode; note?: string } | null {
  if (!reasonReady(s)) return null;
  return s.reason === 'other' ? { reason_code: 'other', note: s.note.trim().slice(0, VOID_NOTE_MAX) } : { reason_code: s.reason! };
}

export function RemoveReason({ state, onChange, disabled = false }: { state: RemoveReasonState; onChange(s: RemoveReasonState): void; disabled?: boolean }) {
  const shell = useShell();
  return (
    <div className="fld" data-remove-reason="">
      <span className="vlab">
        {t('comp.reason')}
        <small>{t('remove.reason_sub')}</small>
      </span>
      <div className="chips--r">
        {reasonChips(shell.config.snapshot()).map((code) => (
          <button key={code} type="button" className="chip" aria-pressed={state.reason === code} disabled={disabled} onClick={() => onChange({ ...state, reason: code })}>
            {t(REASON_KEY[code])}
          </button>
        ))}
      </div>
      {state.reason === 'other' && (
        <label className="vnote">
          <span className="lbl">
            {t('void.note.label')} <span className="cnt">{fill(t('void.note.count'), { n: String(state.note.length) })}</span>
          </span>
          <input
            className={state.note.trim() === '' ? 'inp err' : 'inp'}
            dir="auto"
            maxLength={VOID_NOTE_MAX}
            placeholder={t('void.note.placeholder')}
            value={state.note}
            readOnly={disabled}
            onChange={(e) => onChange({ ...state, note: e.target.value })}
          />
        </label>
      )}
    </div>
  );
}
