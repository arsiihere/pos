import { UNCLAIMED_HOLDER } from '@pos/domain';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { SheetFrame } from '../sheet/SheetFrame';

// ⚠️ 02a v1.1.16 §8 CleanWarn (DN-27, frame CleanWarn; review H-7, H-11): drawn only from the hub's refusal.
// ⚠️ 02a v1.1.18 DN-49 (QA12-1 (4)): `409 TABLE_HAS_UNSERVED { count, lines }` → "Clean G7?", the holder's name; the red
// box "{n} dishes not served yet. Clean anyway?" with the refusal's lines ("Chicken karahi, 4 naan"); "They stay on the
// Pass as G7 · table cleared: pack or hand over."; Cancel (sends nothing) · Clean anyway (CleanTable again with
// `unserved_ok: true`, one tap in flight). Was: "Ask a manager to clean G7" with OK only.

export interface Unserved {
  count: number;
  lines: Array<{ name: string; units: number }>;
}

/** "Chicken karahi, 4 naan": the name, units above 1 in front */
export const unservedLines = (lines: Unserved['lines']): string => lines.map((l) => (l.units > 1 ? `${l.units} ${l.name}` : l.name)).join(t('ph.list_sep'));

/**
 * `409 TABLE_NOT_YOURS`, by the refusal's ids (names from the map): the holder is not me → "G3 is Bilal's table — only
 * Bilal or a manager can free it."; else (my table under another's lock) → "Ali is ordering at G3 — ask Ali or a manager."
 */
export function notYoursText(code: string, ids: { holder: string | null; locker: string | null }, me: string | null, nameOf: (staff_id: string) => string): string {
  if (ids.holder !== null && ids.holder !== UNCLAIMED_HOLDER && ids.holder !== me) return fill(t('dn.cw.not_yours'), { c: code, name: nameOf(ids.holder) });
  return fill(t('dn.cw.locked'), { c: code, name: ids.locker === null ? '' : nameOf(ids.locker) });
}

export function CleanWarn({ code, holderName, unserved, busy, onClose, onCleanAnyway }: { code: string; holderName: string; unserved: Unserved; busy: boolean; onClose(): void; onCleanAnyway(): void }) {
  return (
    <SheetFrame
      frame="CleanWarn"
      code={code}
      title={fill(t('dn.cw.title'), { c: code })}
      sub={holderName}
      onClose={onClose}
      foot={
        <>
          <button type="button" className="tk-btn tk-btn--xl tk-btn--block" disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="tk-btn tk-btn--danger tk-btn--xl tk-btn--block" disabled={busy} onClick={onCleanAnyway}>
            {t('clean.anyway')}
          </button>
        </>
      }
    >
      <div className="dn-lock dn-lock--danger" role="alert">
        <div>
          <b>{fill(t('dn.cw.t2'), { n: String(unserved.count) })}</b>
          {unserved.lines.length > 0 && <small>{unservedLines(unserved.lines)}</small>}
        </div>
      </div>
      <div className="tk-hint" data-clean-stay="">
        {fill(t('dn.cw.stay'), { c: code })}
      </div>
    </SheetFrame>
  );
}
