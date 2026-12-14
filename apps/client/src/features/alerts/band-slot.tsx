import { createContext, useContext } from 'react';

/**
 * ⚠️ 01d v1.3.41 QA26-3 (integration, Manager tools × 05 QA26-7): a page that scrolls as one region gives the phone's
 * alert band a place at its top, inside that region — the band is part of the page layout: it scrolls with the page,
 * nothing slides under it, and its empty room leaves the screen as the page scrolls, never sitting where a control is.
 * The shell provides the setter while the band shows (`alertBandShown`); no setter → no slot, the band stays in the shell.
 */
export const AlertBandSlotContext = createContext<((el: HTMLDivElement | null) => void) | null>(null);

export function AlertBandSlot() {
  const set = useContext(AlertBandSlotContext);
  return set === null ? null : <div className="ph-band-slot" data-alert-band-slot="" ref={set} />;
}
