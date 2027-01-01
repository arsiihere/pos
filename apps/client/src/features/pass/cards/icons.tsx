import type { ReactNode } from 'react';

// ⚠️ 03b v1.0.45 KR3-2 (design `docs/design/pass-r3/src/Icons.dc.html`): the Pass's one icon set — 24-unit SVG, 2 px
// stroke, round caps, ~20 px; the paths are the design's.

export type PassIconName =
  | 'ring'
  | 'flame'
  | 'tick'
  | 'refunded'
  | 'not_printed'
  | 'clock'
  | 'late'
  | 'printer'
  | 'warn'
  | 'undo'
  | 'no_screen'
  | 'screen'
  | 'dine_in'
  | 'bag'
  | 'car'
  | 'hand'
  | 'shield'
  /** ⚠️ 03b v1.0.55 KR4-10: a ready dish standing at the Pass (a covered plate) */
  | 'plate';

const PATHS: Record<PassIconName, ReactNode> = {
  plate: (
    <>
      <path d="M3 18.5h18" />
      <path d="M5 15.5a7 7 0 0 1 14 0z" />
      <path d="M12 8.5V6" />
    </>
  ),
  ring: <circle cx="12" cy="12" r="7.5" />,
  flame: <path d="M12 21c-4 0-6.5-2.6-6.5-6.2 0-3.6 2.8-5.6 4-8.8 2.2 1.4 2.8 3.6 2.6 5.4 1.2-.4 2-1.6 2.2-3 2 1.8 2.2 4.2 2.2 6.4C16.5 18.4 15 21 12 21z" />,
  tick: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  refunded: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M6 6l12 12" />
    </>
  ),
  not_printed: (
    <>
      <path d="M7 9V3.5h10V9" />
      <path d="M7 17H5.5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2H9m4 0h5.5a2 2 0 0 1 2 2v4.5" />
      <path d="M7 14h7" />
      <path d="M7 14v6.5h10V17" />
      <path d="M3 3l18 18" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12.5" r="8.5" />
      <path d="M12 8v4.5l3 2" />
    </>
  ),
  late: (
    <>
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M12 9.5v4l2.5 1.5" />
      <path d="M9.5 2.5h5" />
      <path d="M12 2.5V6" />
      <path d="M18.5 6.5l1.5-1.5" />
    </>
  ),
  printer: (
    <>
      <path d="M7 9V3.5h10V9" />
      <rect x="3.5" y="9" width="17" height="8" rx="2" />
      <path d="M7 14h10v6.5H7z" />
    </>
  ),
  warn: (
    <>
      <path d="M12 3.5L2.5 20h19L12 3.5z" />
      <path d="M12 10v4.5" />
      <path d="M12 17.5v.01" />
    </>
  ),
  undo: (
    <>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </>
  ),
  no_screen: (
    <>
      <path d="M7 4h12a2 2 0 0 1 2 2v8a2 2 0 0 1-1.2 1.8" />
      <path d="M15 16H5a2 2 0 0 1-2-2V6a2 2 0 0 1 1.5-1.9" />
      <path d="M8 20h8" />
      <path d="M3 3l18 18" />
    </>
  ),
  screen: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8" />
      <path d="M12 16v4" />
    </>
  ),
  dine_in: (
    <>
      <path d="M3.5 9h17" />
      <path d="M6 9v10" />
      <path d="M18 9v10" />
      <path d="M5 5h14" />
    </>
  ),
  bag: (
    <>
      <path d="M5 8h14l-1 12.5H6z" />
      <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
    </>
  ),
  car: (
    <>
      <path d="M5 16.5V12l2-5h10l2 5v4.5" />
      <path d="M3.5 12h17v4.5h-17z" />
      <path d="M7 19v-2.5" />
      <path d="M17 19v-2.5" />
    </>
  ),
  hand: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 19.5a6.5 6.5 0 0 1 11.5-4" />
      <path d="M15 15.5h6.5" />
      <path d="M18.5 12.5l3 3-3 3" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l7.5 3v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6z" />
      <path d="M9 12l2 2 4-4" />
    </>
  ),
};

export function PassIcon({ name, className }: { name: PassIconName; className?: string }) {
  return (
    <svg className={className === undefined ? `pi pi--${name}` : `pi pi--${name} ${className}`} viewBox="0 0 24 24" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
