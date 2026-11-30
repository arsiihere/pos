import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DISPLAY_CHANNEL, DISPLAY_HELLO } from '../../staff/orders/customer-display/channel';
import { createFixtureDesk, FIXTURE_MODES } from '../testing/desk-fake';
import { createDeskDisplay, withDisplay } from './display';

// 05a v1.0.10 CD-1, v1.0.11 CD-2, CD-3: the desk's QR / wallet hint (DeskData.showPayQr) goes to the kiosk's customer
// display channel as `pay_qr { bill_ref, mode_id, mode_name, amount_minor, qr_url, lang }`; a bill closed while the QR
// shows sends `paid` (the display's "Shukriya ✓"); cancel / another method sends `idle`.

class Channel extends EventTarget {
  static channels: Channel[] = [];
  constructor(readonly name: string) {
    super();
    Channel.channels.push(this);
  }
  postMessage(data: unknown) {
    for (const peer of Channel.channels) {
      if (peer !== this && peer.name === this.name) peer.dispatchEvent(new MessageEvent('message', { data }));
    }
  }
  close() {
    Channel.channels = Channel.channels.filter((peer) => peer !== this);
  }
}

let seen: unknown[] = [];
let screen: Channel;
beforeEach(() => {
  Channel.channels = [];
  vi.stubGlobal('BroadcastChannel', Channel);
  seen = [];
  screen = new Channel(DISPLAY_CHANNEL);
  screen.addEventListener('message', (e) => seen.push((e as MessageEvent).data));
});
afterEach(() => vi.unstubAllGlobals());

const ref = { seating_id: 'seat-T7' };

describe('[05a v1.0.10 CD-1] the desk → customer display bridge', () => {
  it('pay_qr carries the mode’s name and QR image path, the hub’s amount, the language', () => {
    const d = createDeskDisplay({ modes: () => FIXTURE_MODES, lang: () => 'ur' });
    d.payQr({ bill_ref: ref, mode_id: 'easypaisa', amount_minor: 599_600 });
    expect(seen).toEqual([
      { v: 1, kind: 'pay_qr', bill_ref: ref, mode_id: 'easypaisa', mode_name: 'Easypaisa', amount_minor: 599_600, qr_url: '/assets/payment-qr/easypaisa?v=fixture', lang: 'ur' },
    ]);
    d.close();
  });

  // 05a v1.0.10 CD-1 (desk-build's `payQrDisplay`: "a mode with no image builds none"): no `pay_qr` without an image
  it('a mode without an uploaded image: no pay_qr (a shown QR is cleared to idle); a mode the desk does not know: nothing sent', () => {
    const d = createDeskDisplay({ modes: () => [FIXTURE_MODES[2]!, { ...FIXTURE_MODES[3]!, qr: null }], lang: () => 'en' });
    d.payQr({ bill_ref: ref, mode_id: 'jazzcash', amount_minor: 100 });
    expect(seen).toEqual([]);
    d.payQr({ bill_ref: ref, mode_id: 'easypaisa', amount_minor: 100 });
    expect((seen[0] as { kind: string }).kind).toBe('pay_qr');
    d.payQr({ bill_ref: ref, mode_id: 'jazzcash', amount_minor: 100 });
    expect(seen).toHaveLength(2);
    expect((seen[1] as { kind: string }).kind).toBe('idle');
    d.payQr({ bill_ref: ref, mode_id: 'unknown', amount_minor: 100 });
    expect(seen).toHaveLength(2);
    d.close();
  });

  it('clearing a shown QR sends idle once; clearing with nothing shown sends nothing', () => {
    const d = createDeskDisplay({ modes: () => FIXTURE_MODES, lang: () => 'en' });
    d.payQr(null);
    expect(seen).toEqual([]);
    d.payQr({ bill_ref: ref, mode_id: 'jazzcash', amount_minor: 599_600 });
    d.payQr(null);
    d.payQr(null);
    expect(seen.map((m) => (m as { kind: string }).kind)).toEqual(['pay_qr', 'idle']);
    expect(seen[1]).toEqual({ v: 1, kind: 'idle', lines: [], total_minor: 0, ready_by_ms: null, lang: 'en' });
    d.close();
  });

  it('a display that opens late says hello and gets the QR it should show', () => {
    const d = createDeskDisplay({ modes: () => FIXTURE_MODES, lang: () => 'en' });
    d.payQr({ bill_ref: ref, mode_id: 'easypaisa', amount_minor: 599_600 });
    seen = [];
    screen.postMessage(DISPLAY_HELLO);
    expect(seen.map((m) => (m as { kind: string }).kind)).toEqual(['pay_qr']);
    d.close();
  });
});

describe('[05a v1.0.11 CD-3] the bill closes while the QR shows → paid ("Shukriya ✓")', () => {
  it('closeSplit closed → paid with the QR’s amount; the desk’s clear right after sends nothing more', async () => {
    const fx = createFixtureDesk({ now: Date.UTC(2026, 10, 28, 9, 4) });
    const d = createDeskDisplay({ modes: () => FIXTURE_MODES, lang: () => 'en' });
    const data = withDisplay(fx, d);
    const t7 = { seating_id: 'seat-T7' };
    const bill = await data.bill(t7);
    expect(bill.ok).toBe(true);
    data.showPayQr({ bill_ref: t7, mode_id: 'easypaisa', amount_minor: 599_600 });
    expect(fx.lastPayQr()).toEqual({ bill_ref: t7, mode_id: 'easypaisa', amount_minor: 599_600 });
    const add = await data.addPayment({ bill_ref: t7, split_no: 1, mode_id: 'easypaisa', amount_minor: 599_600, expected_due_minor: 599_600, reference: 'TID 7041 3392 18' } as never);
    expect(add.ok).toBe(true);
    const total = add.ok ? add.data.totals.as_paid.total_minor : 0;
    const close = await data.closeSplit({ bill_ref: t7, split_no: 1, expected_total_minor: total });
    expect(close.ok).toBe(true);
    data.showPayQr(null);
    expect(seen.map((m) => (m as { kind: string }).kind)).toEqual(['pay_qr', 'paid']);
    expect(seen[1]).toEqual({ v: 1, kind: 'paid', lines: [], total_minor: 599_600, ready_by_ms: null, lang: 'en' });
    d.close();
  });

  it('a bill closed with no QR on the display (cash, card) sends nothing', async () => {
    const fx = createFixtureDesk({ now: Date.UTC(2026, 10, 28, 9, 4) });
    const d = createDeskDisplay({ modes: () => FIXTURE_MODES, lang: () => 'en' });
    const data = withDisplay(fx, d);
    const t7 = { seating_id: 'seat-T7' };
    await data.bill(t7);
    const add = await data.addPayment({ bill_ref: t7, split_no: 1, mode_id: 'cash', amount_minor: 662_400, expected_due_minor: 662_400, tendered_minor: 662_400 } as never);
    const total = add.ok ? add.data.totals.as_paid.total_minor : 0;
    await data.closeSplit({ bill_ref: t7, split_no: 1, expected_total_minor: total });
    expect(seen).toEqual([]);
    d.close();
  });
});

describe('[05 v1.0.48 QB-8, R2-9 R2-16] the customer display never keeps a QR without a cashier', () => {
  it('sign-out / leaving the desk (close) clears the QR to idle', () => {
    const d = createDeskDisplay({ modes: () => FIXTURE_MODES, lang: () => 'en' });
    d.payQr({ bill_ref: ref, mode_id: 'jazzcash', amount_minor: 254_100 });
    d.close();
    expect((seen.at(-1) as { kind: string }).kind).toBe('idle');
  });

  it('clear() (sign-out with the desk still mounted, shift close) clears the QR to idle', () => {
    const d = createDeskDisplay({ modes: () => FIXTURE_MODES, lang: () => 'en' });
    d.payQr({ bill_ref: ref, mode_id: 'jazzcash', amount_minor: 254_100 });
    d.clear();
    expect(seen.map((x) => (x as { kind: string }).kind)).toEqual(['pay_qr', 'idle']);
    d.close();
  });

  it('2 min idle clears: no desk activity for 2 minutes → idle; activity keeps it up', () => {
    vi.useFakeTimers();
    try {
      const d = createDeskDisplay({ modes: () => FIXTURE_MODES, lang: () => 'en' });
      d.payQr({ bill_ref: ref, mode_id: 'easypaisa', amount_minor: 254_100 });
      vi.advanceTimersByTime(100_000);
      d.touch();
      vi.advanceTimersByTime(100_000);
      expect(seen.map((x) => (x as { kind: string }).kind)).toEqual(['pay_qr']);
      vi.advanceTimersByTime(20_001);
      expect(seen.map((x) => (x as { kind: string }).kind)).toEqual(['pay_qr', 'idle']);
      d.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('R2-16: cash and card show the amount too (the bill’s lines and the due at that method)', () => {
    const d = createDeskDisplay({ modes: () => FIXTURE_MODES, lang: () => 'en' });
    d.payAmount({ lines: [{ name: 'Chicken Karahi · Full', qty: 1, line_minor: 220_000 }], total_minor: 662_400 });
    expect(seen).toEqual([{ v: 1, kind: 'cart', lines: [{ name: 'Chicken Karahi · Full', qty: 1, line_minor: 220_000 }], total_minor: 662_400, ready_by_ms: null, lang: 'en' }]);
    d.payAmount(null);
    expect((seen.at(-1) as { kind: string }).kind).toBe('idle');
    d.close();
  });
});
