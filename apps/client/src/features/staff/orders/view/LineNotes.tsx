import { isAllergyNote } from '@pos/domain';
import { useContext } from 'react';
import type { MadeAgain } from '@pos/events';
import { allergyChips, AllergyNote } from '../../../../components/AllergyNote';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { timeText } from '../../../alerts/labels';
import { Ico } from '../../../alerts/ui';
import { ShellContext } from '../../shell/hooks';

// ⚠️ 03b v1.0.55 KR4-9, KR4-11: what the waiter's sheet says of a note and of a dish made again, as the kitchen and the
// Pass say it.

/** Whether a note names an allergy (its words, or one of the branch's allergy chips). */
export function useIsAllergy(): (note: string | null | undefined) => boolean {
  const config = useContext(ShellContext)?.config as { snapshot?: () => unknown } | undefined;
  const chips = allergyChips(config?.snapshot?.());
  return (note) => isAllergyNote(note, chips);
}

/** A note: large on purple when it names an allergy, else a plain one in quotes. */
export function LineNote({ note }: { note: string }) {
  return useIsAllergy()(note) ? (
    <AllergyNote note={note} />
  ) : (
    <span data-note="">
      “<bdi>{note}</bdi>”
    </span>
  );
}

/** "Made again · ready 8:41 PM · guest waits 9 min" */
export function MadeAgainNote({ made, ready, nowMs, utcOffsetMs }: { made: MadeAgain; /** the new one is done */ ready: boolean; nowMs?: number | undefined; utcOffsetMs: number }) {
  return (
    <span className="bdg c-warn" data-made-again="">
      <Ico name="undo" />
      {[
        t('pass.r4.made_again'),
        ready || made.ready_ms === null ? null : fill(t('pass.r4.made_again_ready'), { time: timeText(made.ready_ms, utcOffsetMs) }),
        nowMs === undefined ? null : fill(t('pass.r4.guest_waits'), { n: String(Math.max(0, Math.floor((nowMs - made.since_ms) / 60_000))) }),
      ]
        .filter((x) => x !== null)
        .join(' · ')}
    </span>
  );
}
