import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import type { RefundedNote } from '../store';
import { identifierText } from './Identifier';

// ⚠️ 03b v1.0.29 KQ14-1 (QA14-14 MAJOR, lead ruling 2026-12-08): the lines of a bill returned in full that this screen
// held — "Refunded · don't cook · T7 · 1 × Malai Boti" — one notice, until the cook taps OK. The rows themselves are
// gone (the return closed them); the notice says why. Also used by the Pass.
// ⚠️ 03b v1.0.40 KQ23-5 (QA23-5): the notice is docked (the Pass's bottom dock, the KDS dock over Next) and never pushes
// the cards; its words follow the line's stage at the refund, by ONE function for both screens (`refundedGroups`): not
// done → "Refunded · don't cook"; Done → "Refunded · don't serve · set aside" (03c's paper agrees: REFUNDED - DON'T COOK
// only for a line not done).

export function refundedText(n: Omit<RefundedNote, 'done'>): string {
  const what = [n.identifier === null ? null : identifierText(n.identifier), n.item_name === null ? null : n.units !== null ? `${n.units} × ${n.item_name}` : n.item_name];
  return what.filter((x): x is string => x !== null && x !== '').join(' · ');
}

export interface RefundedGroup {
  kind: 'dont_cook' | 'set_aside';
  heading: string;
  lines: string;
}

/** ⚠️ KQ23-5: the notice's rows — the lines not done ("don't cook") first, then the done ones ("set aside") */
export function refundedGroups(notes: readonly RefundedNote[]): RefundedGroup[] {
  const groups: RefundedGroup[] = [];
  const cook = notes.filter((n) => !n.done);
  const aside = notes.filter((n) => n.done);
  if (cook.length > 0) groups.push({ kind: 'dont_cook', heading: t('kds.refunded'), lines: fill(t('kds.refunded_lines'), { lines: cook.map(refundedText).join(', ') }) });
  if (aside.length > 0) groups.push({ kind: 'set_aside', heading: t('kds.refunded_set_aside'), lines: fill(t('kds.refunded_lines'), { lines: aside.map(refundedText).join(', ') }) });
  return groups;
}

export function RefundedNotes({ notes, onOk }: { notes: readonly RefundedNote[]; onOk(): void }) {
  return (
    <div className="kbn c-danger rfn" role="alert" data-refunded="">
      <div className="rfn__g">
        {refundedGroups(notes).map((g) => (
          <div key={g.kind} className="rfn__r" data-kind={g.kind}>
            <b>{g.heading}</b>
            <span>{g.lines}</span>
          </div>
        ))}
      </div>
      <button type="button" className="btn" onClick={onOk}>
        {t('kds.refunded_ok')}
      </button>
    </div>
  );
}
