import { useEffect, useRef } from 'react';
import { PERMIT_POLL_MS } from '../intake/use-intake';

/** ⚠️ 12r v0.12 PH-2 (QA R-58, R-79): a picture comes without a message of its own: read again while one is on its way. */
export function usePictureDue(due: boolean, again: () => void): void {
  const latest = useRef(again);
  latest.current = again;
  useEffect(() => {
    if (!due) return;
    const timer = setInterval(() => latest.current(), PERMIT_POLL_MS);
    return () => clearInterval(timer);
  }, [due]);
}

export const pictureDue = (x: { has_photo: boolean; photo_due?: boolean | undefined } | null | undefined): boolean => x?.photo_due === true && !x.has_photo;
