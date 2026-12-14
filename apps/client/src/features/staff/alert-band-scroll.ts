// ⚠️ 01d v1.3.41 QA26-3: the phone's alert band is a fixed room above the page, outside the page's own scroller — a
// finger (or the wheel) that starts a drag on it scrolls the page under it, as it would on the page itself, so the band
// is never a dead strip (Close the day: back to its header by touch, QA19-2).

/** the page's scroller under `band`: the first scrollable ancestor of what is just below it, else the document's */
export function pageScrollerBelow(band: HTMLElement): HTMLElement | null {
  const r = band.getBoundingClientRect();
  let el = document.elementFromPoint(r.left + r.width / 2, r.bottom + 4) as HTMLElement | null;
  for (; el !== null && el !== document.body; el = el.parentElement) {
    const oy = getComputedStyle(el).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) return el;
  }
  return (document.scrollingElement as HTMLElement | null) ?? null;
}

/** forwards a drag / wheel that starts on `band` to the page's scroller; returns the detach */
export function forwardBandScroll(band: HTMLElement): () => void {
  let lastY: number | null = null;
  let target: HTMLElement | null = null;
  const start = (e: TouchEvent) => {
    lastY = e.touches[0]?.clientY ?? null;
    target = pageScrollerBelow(band);
  };
  const move = (e: TouchEvent) => {
    const y = e.touches[0]?.clientY;
    if (y === undefined || lastY === null || target === null) return;
    target.scrollTop += lastY - y;
    lastY = y;
  };
  const end = () => {
    lastY = null;
    target = null;
  };
  const wheel = (e: WheelEvent) => {
    const s = pageScrollerBelow(band);
    if (s !== null) s.scrollTop += e.deltaY;
  };
  band.addEventListener('touchstart', start, { passive: true });
  band.addEventListener('touchmove', move, { passive: true });
  band.addEventListener('touchend', end, { passive: true });
  band.addEventListener('touchcancel', end, { passive: true });
  band.addEventListener('wheel', wheel, { passive: true });
  return () => {
    band.removeEventListener('touchstart', start);
    band.removeEventListener('touchmove', move);
    band.removeEventListener('touchend', end);
    band.removeEventListener('touchcancel', end);
    band.removeEventListener('wheel', wheel);
  };
}
