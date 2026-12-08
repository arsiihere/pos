import type { Language } from '../../../i18n';
import { createDisplayPublisher, idleDisplay, paidDisplay, payDisplay } from '../../staff/orders/customer-display/channel';
import type { DeskData, DeskShow, PaymentModeRow } from '../data/types';

// ⚠️ 05 v1.0.60 QA7-2 (R7-2, lead ruling "simplify the customer display"; replaces 05a CD-1's pay_qr hint, QB-8's
// cash / card cart and QA6-27's rows + ready time): the kiosk's customer display shows ONE thing — the bill this counter
// is paying now (the method picked, the hub's due at it, the QR for a wallet), else the idle welcome. The desk derives
// it from its live hold on every bill read (`DeskData.showOnDisplay`); "Thank you · Rs X" after Paid (the display
// goes idle by itself after 5 s); idle on sign-out, shift close, leaving the desk, or 2 minutes with no desk activity.

export interface DeskDisplay {
  /** the desk's current state for the display (null = idle) */
  show(p: DeskShow | null): void;
  /** ⚠️ 05 v1.0.48 QB-8 (R2-9): back to idle now (sign-out, shift close) */
  clear(): void;
  /** ⚠️ 05 v1.0.48 QB-8: desk activity — the display clears after IDLE_CLEAR_MS without any */
  touch(): void;
  /** the desk left (sign-out, another route): the display is cleared first, then the channel closes */
  close(): void;
}

/** ⚠️ 05 v1.0.48 QB-8 (R2-9): an amount never stays up this long with no desk activity */
export const IDLE_CLEAR_MS = 120_000;

export function createDeskDisplay(o: { modes: () => readonly PaymentModeRow[]; lang: () => Language }): DeskDisplay {
  const feed = createDisplayPublisher(o.lang());
  let showing = false;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    clearTimeout(idle);
    idle = showing ? setTimeout(clear, IDLE_CLEAR_MS) : undefined;
  };
  function clear() {
    clearTimeout(idle);
    idle = undefined;
    showing = false;
    feed.publish(idleDisplay(o.lang()));
  }
  return {
    show(p) {
      if (p === null) return clear();
      if (p.kind === 'paid') {
        showing = false;
        clearTimeout(idle);
        // ⚠️ 05 v1.0.73 QA15-9: the method with the amount
        feed.publish(paidDisplay(p.amount_minor, o.lang(), p.mode_id === undefined ? null : (o.modes().find((m) => m.mode_id === p.mode_id)?.name ?? null)));
        return;
      }
      const mode = o.modes().find((m) => m.mode_id === p.mode_id);
      if (mode === undefined) return clear();
      showing = true;
      feed.publish(payDisplay(mode, p.amount_minor, o.lang()));
      arm();
    },
    clear,
    touch: arm,
    close() {
      clearTimeout(idle);
      feed.close();
    },
  };
}

/** the desk's data with what it shows reported to the customer display */
export function withDisplay(data: DeskData, display: DeskDisplay): DeskData {
  return {
    ...data,
    showOnDisplay(p) {
      data.showOnDisplay(p);
      display.show(p);
    },
  };
}
