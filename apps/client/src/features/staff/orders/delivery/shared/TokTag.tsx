import { carriedParts } from '../../../../../i18n/token-label';

/** ⚠️ 12 v1.6 (QA R3-26 minor, owner D-28): a delivery's tag in the big number font — only "D2" is big; a carried
 *  key's "Carried · 21 Dec" is a small line under it (the long tag wrapped over 4 lines). The text reads as
 *  carriedTag's "D2 · Carried · 21 Dec" (the separator is hidden on screen). */
export function TokTag({ label }: { label: string }) {
  const p = carriedParts(label);
  if (p.carried === null) return <>{p.token}</>;
  return (
    <>
      {p.token}
      <small className="tok-carry">
        <span className="tok-sep"> · </span>
        {p.carried}
      </small>
    </>
  );
}
