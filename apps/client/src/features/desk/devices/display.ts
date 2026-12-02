import type { Language } from '../../../i18n';
import { idleDisplay, isDisplayHello, openDisplayChannel, payQrDisplay, type DisplayMessage, type PayQrDisplayMessage } from '../../staff/orders/customer-display/channel';
import type { DeskData, PaymentModeRow } from '../data/types';
import type { DisplaySumRow } from '../../staff/orders/customer-display/channel';

// ⚠️ 05a v1.0.10 CD-1, v1.0.11 CD-2, CD-3 (lane U4; frames CustomerDisplayQR, CustomerDisplayThanks): the desk's QR /
// wallet hint (`DeskData.showPayQr`) on the kiosk's customer display channel (02b-TK `pos-customer-display`, the channel
// the display already listens on). `pay_qr` carries the mode's name and its QR image path from the payment modes the
// desk read (DB-1 `GET /queries/payment-modes`), the amount is the hub's due at that mode as the desk got it; a bill that
// closes while the QR shows sends `paid` with that amount ("Shukriya ✓"); a clear (cancel, another method) sends `idle`.

export interface DeskDisplay {
  payQr(p: Parameters<DeskData['showPayQr']>[0]): void;
  /** ⚠️ 05 v1.0.48 QB-8 (R2-16): cash / card — the bill's lines and the due at that method (null clears) */
  payAmount(p: { lines: Array<{ name: string; qty: number; line_minor: number | null }>; total_minor: number; rows?: DisplaySumRow[]; ready_by_ms?: number | null } | null): void;
  /** the bill closed (CloseSplit answered `bill_state: 'closed'`) */
  closed(): void;
  /** ⚠️ 05 v1.0.48 QB-8 (R2-9): back to idle now (sign-out, shift close) */
  clear(): void;
  /** ⚠️ 05 v1.0.48 QB-8: desk activity — the display clears after IDLE_CLEAR_MS without any */
  touch(): void;
  /** the desk left (sign-out, another route): the display is cleared first, then the channel closes */
  close(): void;
}

/** ⚠️ 05 v1.0.48 QB-8 (R2-9): a QR / amount never stays up this long with no desk activity */
export const IDLE_CLEAR_MS = 120_000;

export function createDeskDisplay(o: { modes: () => readonly PaymentModeRow[]; lang: () => Language }): DeskDisplay {
  const channel = openDisplayChannel();
  let shown: PayQrDisplayMessage | DisplayMessage | null = null;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    clearTimeout(idle);
    idle = shown === null ? undefined : setTimeout(clear, IDLE_CLEAR_MS);
  };
  const send = (m: PayQrDisplayMessage | DisplayMessage) => channel?.postMessage(m);
  // BUG-11's hello: a display that opens late gets the QR it should show
  channel?.addEventListener('message', (e: MessageEvent<unknown>) => {
    if (isDisplayHello(e.data) && shown !== null) send(shown);
  });
  function clear() {
    clearTimeout(idle);
    idle = undefined;
    if (shown === null) return;
    shown = null;
    send(idleDisplay(o.lang()));
  }
  return {
    payQr(p) {
      const mode = p === null ? undefined : o.modes().find((m) => m.mode_id === p.mode_id);
      if (p === null || mode === undefined) return clear();
      // 05a v1.0.10 CD-1 (desk-build's builder): a mode with no uploaded QR puts nothing on the display
      const msg = payQrDisplay(p.bill_ref, { mode_id: mode.mode_id, name: mode.name, qr: mode.qr }, p.amount_minor, o.lang());
      if (msg === null) return clear();
      shown = msg;
      send(shown);
      arm();
    },
    payAmount(p) {
      if (p === null) return shown?.kind === 'cart' ? clear() : undefined;
      // ⚠️ 05 v1.0.58 QA6-27 (R6-27): a token's ready time and the bill's summary rows, as the desk got them from the hub
      shown = { v: 1, kind: 'cart', lines: p.lines, total_minor: p.total_minor, ready_by_ms: p.ready_by_ms ?? null, ...(p.rows !== undefined && p.rows.length > 0 ? { rows: p.rows } : {}), lang: o.lang() };
      send(shown);
      arm();
    },
    closed() {
      if (shown === null) return;
      const amount = shown.kind === 'pay_qr' ? shown.amount_minor : shown.total_minor;
      shown = null;
      clearTimeout(idle);
      send({ v: 1, kind: 'paid', lines: [], total_minor: amount, ready_by_ms: null, lang: o.lang() });
    },
    clear,
    touch: arm,
    close() {
      clear();
      channel?.close();
    },
  };
}

/** the desk's data with its QR hints and bill closes reported to the customer display */
export function withDisplay(data: DeskData, display: DeskDisplay): DeskData {
  return {
    ...data,
    showPayQr(p) {
      data.showPayQr(p);
      display.payQr(p);
    },
    showPayAmount(p) {
      data.showPayAmount?.(p);
      display.payAmount(p === null ? null : { lines: p.lines, total_minor: p.total_minor, ...(p.rows !== undefined ? { rows: p.rows } : {}), ...(p.ready_by_ms !== undefined ? { ready_by_ms: p.ready_by_ms } : {}) });
    },
    async closeSplit(p) {
      const r = await data.closeSplit(p);
      if (r.ok && r.data.bill_state === 'closed') display.closed();
      return r;
    },
  };
}
