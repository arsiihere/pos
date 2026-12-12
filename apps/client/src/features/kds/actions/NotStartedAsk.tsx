import { t } from '../../../i18n';
import { PassConfirm } from '../../pass/actions/PassConfirm';

/**
 * ⚠️ 03b v1.0.43 KQ25-7 (QA25-7): Done tapped on a line that is not started — "Not started yet" · Start and mark done /
 * Cancel (Cancel first, the default). One dialog for the Pass line, the Pass takeover row and the KDS row (the page layer,
 * KQ24-2; the KDS page loads the staff dialog styles too). Never "Start now?" from a Done tap, never a silent no-op.
 */
export function NotStartedAsk({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  return <PassConfirm title={t('kds.not_started.title')} body={t('kds.not_started.body')} confirmLabel={t('kds.not_started.ok')} onConfirm={onConfirm} onCancel={onCancel} />;
}
