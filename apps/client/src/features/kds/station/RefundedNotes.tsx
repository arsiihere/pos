import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import type { RefundedNote } from '../store';
import { identifierText } from './Identifier';

// ⚠️ 03b v1.0.29 KQ14-1 (QA14-14 MAJOR, lead ruling 2026-12-08): the lines of a bill returned in full that this screen
// held — "Refunded · don't cook · T7 · 1 × Malai Boti" — one notice, until the cook taps OK. The rows themselves are
// gone (the return closed them); the notice says why. Also used by the Pass.

export function refundedText(n: RefundedNote): string {
  const what = [n.identifier === null ? null : identifierText(n.identifier), n.item_name === null ? null : n.units !== null ? `${n.units} × ${n.item_name}` : n.item_name];
  return what.filter((x): x is string => x !== null && x !== '').join(' · ');
}

export function RefundedNotes({ notes, onOk }: { notes: readonly RefundedNote[]; onOk(): void }) {
  return (
    <div className="kbn c-danger" role="alert" data-refunded="">
      <b>{t('kds.refunded')}</b>
      <span>{fill(t('kds.refunded_lines'), { lines: notes.map(refundedText).join(', ') })}</span>
      <button type="button" className="btn" onClick={onOk}>
        {t('kds.refunded_ok')}
      </button>
    </div>
  );
}
