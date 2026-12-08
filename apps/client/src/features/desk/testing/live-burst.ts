import { act } from 'react';
import { LIVE_BURST_MS } from '../DeskScreen';

/** ⚠️ 00 v1.16 CR-3 / CR-8: the desk reads the open bill once per burst of live frames, LIVE_BURST_MS after the first —
 *  a test that fires a frame waits this out (real timers) before it looks at the re-read bill */
export const burstOver = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, LIVE_BURST_MS + 20)));
