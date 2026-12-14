import { t } from '../../../i18n';
import { errorKey, fill } from '../../../i18n/en';
import type { RowMessage } from './actions';

// 03b §3.2 (K3; frames 03b-B02, 03b-B05): the one inline line on a row after a refused tap. The Done-early confirm
// (B01) is not a line: it replaces the Done button (DoneEarly).

export function InlineError({ msg }: { msg: RowMessage | null }) {
  // ⚠️ 03b v1.0.43 KQ25-7: "Not started yet" is a dialog (NotStartedAsk, in RowActions), not a line
  if (msg === null || msg.kind === 'confirm' || msg.kind === 'not_started') return null;
  switch (msg.kind) {
    case 'line':
      return (
        <div className={`kl__msg c-${msg.tone}`} role="status">
          {t(msg.key)}
        </div>
      );
    case 'changed':
      return (
        <div className="kl__msg c-mute" role="status">
          {fill(t('kds.changed'), { stage: t(`kds.changed.${msg.stage}`) })}
        </div>
      );
    case 'code':
      return (
        <div className="kl__msg c-danger" role="status">
          {t(errorKey(msg.code))}
        </div>
      );
  }
}
