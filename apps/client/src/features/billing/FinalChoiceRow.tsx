// ⚠️ 05 v1.0.101 FB-8 / v1.0.103 FB-12: the "Final with {AUTHORITY}" / "Final bill" choice above Paid (desk PayCol,
// BillScreen, RiderSettle). One button (not available, an older hub) → nothing shown: the close sends no `fiscalize`.
import type { ReactNode } from 'react';
import { t } from '../../i18n';
import type { FinalButton } from './final-choice';

export function FinalChoiceRow({ buttons, chosen, onPick }: { buttons: readonly FinalButton[]; chosen: FinalButton | null; onPick: (fiscalize: boolean) => void }) {
  if (buttons.length < 2 && buttons[0]?.fiscalize === undefined) return null;
  return (
    <div className="tk-final-row" role="radiogroup" data-final-choice="">
      {buttons.map((b) => {
        const sel = chosen !== null && chosen.fiscalize === b.fiscalize;
        const off = b.disabled_reason !== null;
        return (
          <button
            key={String(b.fiscalize)}
            type="button"
            role="radio"
            aria-checked={sel}
            aria-disabled={off}
            className={`bchip${sel ? ' is-sel' : ''}`}
            data-final={b.fiscalize === true ? 'authority' : 'bill'}
            title={b.disabled_reason ?? undefined}
            onClick={() => !off && b.fiscalize !== undefined && onPick(b.fiscalize)}
          >
            {b.label}
            {off && <small className="tk-final__why">{b.disabled_reason}</small>}
          </button>
        );
      })}
    </div>
  );
}

/** ⚠️ 05 FB-8 (owner D-12 2026-12-21; QA R3-16): a close button's words with no tax adapter — "Final bill", the old words
 *  ("print receipt", "Settle · 2 orders") small after it. `main` lets a caller name it before the small part. */
export function FinalBillLabel({ sub, main }: { sub: string; main?: ReactNode }) {
  return (
    <>
      <span data-final-bill="">{main ?? t('billing.final.bill')}</span> <small className="tk-final__sub" data-final-sub="">{sub}</small>
    </>
  );
}
