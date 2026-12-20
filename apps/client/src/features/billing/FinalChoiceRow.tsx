// ⚠️ 05 v1.0.101 FB-8 / v1.0.103 FB-12: the "Final with {AUTHORITY}" / "Final bill" choice above Paid (desk PayCol,
// BillScreen, RiderSettle). One button (not available, an older hub) → nothing shown: the close sends no `fiscalize`.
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
