import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { SheetFrame } from '../sheet/SheetFrame';

// ⚠️ 02a v1.1.16 §8 CleanWarn (DN-27, frame CleanWarn; D1-2, D1-8; review H-7, H-11): drawn only from the hub's refusal.
// `409 TABLE_HAS_UNSERVED { count, lines }` → "Clean G7?", the holder's name; the red box "2 items still in the kitchen"
// with the refusal's lines ("Chicken karahi, 4 naan") and "If you clean now the next party could get them."; "A manager
// must approve on their own phone."; the instruction "Ask a manager to clean G7"; one button OK (closes, sends nothing —
// there is no command that asks a manager to clean: the open item for the owner). The party label is post-pilot.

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
  if (ids.holder !== null && ids.holder !== me) return fill(t('dn.cw.not_yours'), { c: code, name: nameOf(ids.holder) });
  return fill(t('dn.cw.locked'), { c: code, name: ids.locker === null ? '' : nameOf(ids.locker) });
}

export function CleanWarn({ code, holderName, unserved, onClose }: { code: string; holderName: string; unserved: Unserved; onClose(): void }) {
  return (
    <SheetFrame
      frame="CleanWarn"
      code={code}
      title={fill(t('dn.cw.title'), { c: code })}
      sub={holderName}
      onClose={onClose}
      foot={
        <button type="button" className="tk-btn tk-btn--primary tk-btn--xl tk-btn--block" onClick={onClose}>
          {t('tables.ok')}
        </button>
      }
    >
      <div className="dn-lock dn-lock--danger" role="alert">
        <div>
          <b>{fill(t('dn.cw.t'), { n: String(unserved.count) })}</b>
          <small>
            {unserved.lines.length > 0 ? `${unservedLines(unserved.lines)}. ` : ''}
            {t('dn.cw.s')}
          </small>
        </div>
      </div>
      <div className="tk-hint">{t('dn.cw.mgr')}</div>
      <p className="dn-cw__ask">
        <b>{fill(t('dn.cw.ask'), { c: code })}</b>
      </p>
    </SheetFrame>
  );
}
