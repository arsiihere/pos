import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../app/ui-kit-rider';
import type { RiderNative } from './native';
import { RiderApp } from './RiderApp';

const FIRST_RUN = 'rider-first-run';

/** What both entries draw. localStorage holds one flag, never anything of an order or a person. */
export function renderRider(native: RiderNative): void {
  const container = document.getElementById('root');
  if (!container) throw new Error('#root missing');
  createRoot(container).render(
    <StrictMode>
      <RiderApp native={native} now={now} firstRun={{ done: () => localStorage.getItem(FIRST_RUN) !== null, close: () => localStorage.setItem(FIRST_RUN, '1') }} />
    </StrictMode>,
  );
}

export const now = (): number => new Date().getTime();
