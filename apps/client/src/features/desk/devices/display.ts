import type { Language } from '../../../i18n';
import { idleDisplay, isDisplayHello, openDisplayChannel, payQrDisplay, type DisplayMessage, type PayQrDisplayMessage } from '../../staff/orders/customer-display/channel';
import type { DeskData, PaymentModeRow } from '../data/types';

// ⚠️ 05a v1.0.10 CD-1, v1.0.11 CD-2, CD-3 (lane U4; frames CustomerDisplayQR, CustomerDisplayThanks): the desk's QR /
// wallet hint (`DeskData.showPayQr`) on the kiosk's customer display channel (02b-TK `pos-customer-display`, the channel
// the display already listens on). `pay_qr` carries the mode's name and its QR image path from the payment modes the
// desk read (DB-1 `GET /queries/payment-modes`), the amount is the hub's due at that mode as the desk got it; a bill that
// closes while the QR shows sends `paid` with that amount ("Shukriya ✓"); a clear (cancel, another method) sends `idle`.

export interface DeskDisplay {
  payQr(p: Parameters<DeskData['showPayQr']>[0]): void;
  /** the bill closed (CloseSplit answered `bill_state: 'closed'`) */
  closed(): void;
  close(): void;
}

export function createDeskDisplay(o: { modes: () => readonly PaymentModeRow[]; lang: () => Language }): DeskDisplay {
  const channel = openDisplayChannel();
  let shown: PayQrDisplayMessage | null = null;
  const send = (m: PayQrDisplayMessage | DisplayMessage) => channel?.postMessage(m);
  // BUG-11's hello: a display that opens late gets the QR it should show
  channel?.addEventListener('message', (e: MessageEvent<unknown>) => {
    if (isDisplayHello(e.data) && shown !== null) send(shown);
  });
  const clear = () => {
    if (shown === null) return;
    shown = null;
    send(idleDisplay(o.lang()));
  };
  return {
    payQr(p) {
      const mode = p === null ? undefined : o.modes().find((m) => m.mode_id === p.mode_id);
      if (p === null || mode === undefined) return clear();
      // 05a v1.0.10 CD-1 (desk-build's builder): a mode with no uploaded QR puts nothing on the display
      const msg = payQrDisplay(p.bill_ref, { mode_id: mode.mode_id, name: mode.name, qr: mode.qr }, p.amount_minor, o.lang());
      if (msg === null) return clear();
      shown = msg;
      send(shown);
    },
    closed() {
      if (shown === null) return;
      const amount = shown.amount_minor;
      shown = null;
      send({ v: 1, kind: 'paid', lines: [], total_minor: amount, ready_by_ms: null, lang: o.lang() });
    },
    close: () => channel?.close(),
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
    async closeSplit(p) {
      const r = await data.closeSplit(p);
      if (r.ok && r.data.bill_state === 'closed') display.closed();
      return r;
    },
  };
}
