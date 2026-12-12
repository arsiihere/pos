import { useId } from 'react';
import { t } from '../../../i18n';
import { Dialog } from '../../alerts/ui';
import { CardLayer } from '../../kds/card-layer';

// ⚠️ 03b v1.0.32 KQ17-1 / KQ17-2 (QA17-3, QA17-10; lead rulings 9 Dec): the Pass's confirm in the staff page's own dialog
// (`.dlg` in a `.scrim`, pulse-staff), never the kit's `.pos-dialog`, which the /staff/ page does not load (QA17-10: the
// "Hand over 1 of 2" confirm showed as plain text, its buttons run together). Cancel first and focused (the default);
// Escape and the scrim close it as Cancel. The confirm button names the act.
// ⚠️ 03b v1.0.42 KQ24-2 (QA24-2): drawn in the page layer (CardLayer), never inside the card or its line's action box —
// every caller (a line's "Due … · Start now?" and "Not printed yet", the bag's hand-over confirms) at once.
export function PassConfirm({
  title,
  body,
  confirmLabel,
  tone = 'primary',
  onConfirm,
  onCancel,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  tone?: 'primary' | 'plain';
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const id = useId();
  return (
    <CardLayer>
      <Dialog sheet={false} labelledBy={id} onClose={onCancel} className="pass-confirm">
        <div className="dlg__h">
          <div className="dlg__t">
            <h2 id={id}>{title}</h2>
          </div>
        </div>
        <p className="dlg__sub">{body}</p>
        <div className="acts acts--eq">
          <button type="button" className="btn" data-confirm="cancel" onClick={onCancel}>
            {t('common.cancel')}
          </button>
          <button type="button" className={tone === 'plain' ? 'btn' : 'btn btn--primary'} data-confirm="ok" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </Dialog>
    </CardLayer>
  );
}
