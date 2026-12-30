import { useCallback, useEffect, useState } from 'react';

const SLEEP_MS = 1_000;

let still: ReturnType<typeof setTimeout> | undefined;
/** A sheet closed under a tap: the second of a double tap must not fall on what lay under it (QA P8B-38). */
export function holdTaps(ms = 700): void {
  clearTimeout(still);
  document.body.style.pointerEvents = 'none';
  still = setTimeout(() => (document.body.style.pointerEvents = ''), ms);
}

/**
 * A second tap at the same place must not answer for the line that has just moved there (QA P8A-27): for a second after
 * `lines` changed, or after `moved()`, the buttons are off. null = not read yet: the first lines there are have not moved.
 */
export function useMoved(lines: string | null): [asleep: boolean, moved: () => void] {
  const [s, set] = useState({ lines, at: 0 });
  // in the same drawing as the new lines: there is no moment in which they can be tapped
  if (s.lines !== lines) set({ lines, at: s.lines === null || lines === null ? s.at : s.at + 1 });
  const [awake, setAwake] = useState(0);
  useEffect(() => {
    if (s.at === 0) return;
    const timer = setTimeout(() => setAwake(s.at), SLEEP_MS);
    return () => clearTimeout(timer);
  }, [s.at]);
  const moved = useCallback(() => set((x) => ({ ...x, at: x.at + 1 })), []);
  return [s.at !== awake, moved];
}
