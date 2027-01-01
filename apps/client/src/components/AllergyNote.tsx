import { t } from '../i18n';

// 03b v1.0.55 KR4-9: THE allergy note — the kitchen screen, the Pass and the waiter's sheet draw this one (large, purple
// ground, white text, a sign and the word; kitchen-round.css). Whether a note is one: `@pos/domain` isAllergyNote.

/** the texts of the branch's allergy chips (02q §3.9) from the config snapshot, for isAllergyNote */
export function allergyChips(snapshot: unknown): string[] {
  const chips = (snapshot as { table_qr?: { note_chips?: Array<{ en: string; ur: string; allergy: boolean }> } } | null | undefined)?.table_qr?.note_chips ?? [];
  return chips.filter((c) => c.allergy).flatMap((c) => [c.en, c.ur]);
}

export function AllergyNote({ note }: { note: string }) {
  return (
    <span className="allergy" data-allergy="">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3.5 2.5 20.5h19z" />
        <path d="M12 10v4.5" />
        <path d="M12 17.4v.1" />
      </svg>
      <span>
        <b>{t('allergy.word')}</b> <bdi>{note}</bdi>
      </span>
    </span>
  );
}
