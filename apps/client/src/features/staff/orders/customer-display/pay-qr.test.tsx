import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../../../../../test/dom';
import { CustomerDisplay, THANKS_MS } from './CustomerDisplay';
import { readPayQr, type DisplayMessage, type PayQrMessage } from './channel';

// 05a v1.0.10 CD-1, v1.0.11 CD-2 (frame CustomerDisplayQR), CD-3 (frame CustomerDisplayThanks): the kiosk's customer
// display channel carries `pay_qr { bill_ref, mode_id, mode_name, amount_minor, qr_url, lang }`; the display shows that
// mode's QR big, its name, "Scan and pay" and the exact amount; the next `paid` shows "Shukriya ✓" with the paid
// amount for a few seconds, then idle; `idle` (cancel / another method) clears it.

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

const qr: PayQrMessage = {
  v: 1,
  kind: 'pay_qr',
  bill_ref: { seating_id: 'seat-T7' },
  mode_id: 'easypaisa',
  mode_name: 'Easypaisa',
  amount_minor: 599_600,
  qr_url: '/assets/payment-qr/easypaisa?v=1',
  lang: 'en',
};
const paid: DisplayMessage = { v: 1, kind: 'paid', lines: [], total_minor: 599_600, ready_by_ms: null, lang: 'en' };
const idle: DisplayMessage = { v: 1, kind: 'idle', lines: [], total_minor: 0, ready_by_ms: null, lang: 'en' };

describe('[05a v1.0.10 CD-1] the pay_qr message', () => {
  it('reads a well-formed message; a same-origin image path or none', () => {
    expect(readPayQr(qr)).toEqual(qr);
    expect(readPayQr({ ...qr, qr_url: null })).toEqual({ ...qr, qr_url: null });
    expect(readPayQr({ ...qr, bill_ref: { bill_id: 'b1' } })).not.toBeNull();
  });

  it('refuses anything else: other keys, a foreign image, a bad amount, a bad ref', () => {
    expect(readPayQr({ ...qr, v: 2 })).toBeNull();
    expect(readPayQr({ ...qr, kind: 'cart' })).toBeNull();
    expect(readPayQr({ ...qr, phone: '03001234567' })).toBeNull();
    expect(readPayQr({ ...qr, qr_url: 'https://evil.example/qr.png' })).toBeNull();
    expect(readPayQr({ ...qr, qr_url: '//evil.example/qr.png' })).toBeNull();
    expect(readPayQr({ ...qr, qr_url: 'javascript:alert(1)' })).toBeNull();
    expect(readPayQr({ ...qr, amount_minor: -1 })).toBeNull();
    expect(readPayQr({ ...qr, amount_minor: 1.5 })).toBeNull();
    expect(readPayQr({ ...qr, bill_ref: {} })).toBeNull();
    expect(readPayQr({ ...qr, bill_ref: { seating_id: 'a', bill_id: 'b' } })).toBeNull();
    expect(readPayQr({ ...qr, mode_name: 'x'.repeat(81) })).toBeNull();
    expect(readPayQr({ ...qr, lang: 'fr' })).toBeNull();
  });
});

describe('[05a v1.0.11 CD-2, CD-3] the customer display (CustomerDisplayQR, CustomerDisplayThanks)', () => {
  let view: Mounted;
  beforeEach(() => {
    Channel.channels = [];
    vi.stubGlobal('BroadcastChannel', Channel);
    view = mount();
  });
  afterEach(() => {
    view.unmount();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  function deliver(data: unknown) {
    const channel = new Channel('pos-customer-display');
    act(() => channel.postMessage(data));
    channel.close();
  }
  const $ = (sel: string) => view.container.querySelector<HTMLElement>(sel);

  it('CD-2: the mode’s QR big, its name, "Scan and pay", the exact amount large', () => {
    view.render(<CustomerDisplay utcOffsetMs={18_000_000} />);
    deliver(qr);
    const r = $('.cd-r')!;
    expect(r.classList.contains('cd-centered')).toBe(true);
    expect($('.cd-u4-mode')!.textContent).toBe('Easypaisa · ایزی پیسہ');
    expect($('.cd-u4-mode svg')).not.toBeNull();
    expect($('.cd-u4-scan')!.textContent).toBe('Scan karein · Scan to pay');
    expect($('.cd-u4-qr img')!.getAttribute('src')).toBe('/assets/payment-qr/easypaisa?v=1');
    expect($('.cd-u4-qr')!.classList.contains('tk-qr-img')).toBe(true);
    const big = $('.cd-u4-big')!;
    expect(big.textContent).toBe('Rs 5,996');
    expect(big.getAttribute('dir')).toBe('ltr');
    expect($('.cd-u4-exact')!.textContent).toBe('Pay exactly this amount · بالکل یہی رقم ادا کریں');
    expect($('.cd-u4-any')!.textContent).toBe('Open Easypaisa and scan · ایزی پیسہ کھولیں اور اسکین کریں');
    expect($('.cd-footer')).toBeNull();
    expect(view.text()).not.toContain('Welcome');
  });

  it('CD-2: another wallet — its own name and image; the Easypaisa-only line is not shown', () => {
    view.render(<CustomerDisplay utcOffsetMs={18_000_000} />);
    deliver({ ...qr, mode_id: 'jazzcash', mode_name: 'JazzCash', qr_url: '/assets/payment-qr/jazzcash?v=1' });
    expect($('.cd-u4-mode')!.textContent).toBe('JazzCash · جاز کیش');
    expect($('.cd-u4-qr img')!.getAttribute('src')).toBe('/assets/payment-qr/jazzcash?v=1');
    expect($('.cd-u4-any')).toBeNull();
  });

  it('CD-2: an owner-named mode stays as named; no image uploaded → no image, the amount still shows', () => {
    view.render(<CustomerDisplay utcOffsetMs={18_000_000} />);
    deliver({ ...qr, mode_name: 'Meezan Raast', qr_url: null });
    expect($('.cd-u4-mode')!.textContent).toBe('Meezan Raast');
    expect($('.cd-u4-qr img')).toBeNull();
    expect($('.cd-u4-big')!.textContent).toBe('Rs 5,996');
  });

  it('CD-2: the cart already on the display stays on the left', () => {
    view.render(<CustomerDisplay utcOffsetMs={18_000_000} />);
    deliver({ v: 1, kind: 'cart', lines: [{ name: 'Naan', qty: 6, line_minor: 36_000 }], total_minor: 36_000, ready_by_ms: null, lang: 'en' });
    deliver(qr);
    expect($('.cd-l')!.textContent).toContain('Naan');
    expect($('.cd-r')!.classList.contains('cd-centered')).toBe(false);
    expect($('.cd-u4-big')!.textContent).toBe('Rs 5,996');
  });

  it('CD-3: Paid after the QR → "Shukriya ✓" with the paid amount, then idle after a few seconds', () => {
    vi.useFakeTimers();
    view.render(<CustomerDisplay utcOffsetMs={18_000_000} />);
    deliver(qr);
    deliver(paid);
    expect($('.cd-u4-ok svg')).not.toBeNull();
    expect($('.cd-u4-thanks')!.textContent).toBe('Shukriya!');
    expect($('.cd-u4-ur')!.textContent).toBe('شکریہ!');
    expect($('.cd-u4-ur')!.getAttribute('lang')).toBe('ur');
    expect($('.cd-u4-sub')!.textContent).toBe('Payment received · Your receipt is printing');
    expect($('.cd-u4-paid')!.textContent).toBe('Rs 5,996');
    expect($('.cd-u4-qr')).toBeNull();
    act(() => void vi.advanceTimersByTime(THANKS_MS - 1));
    expect($('.cd-u4-thanks')).not.toBeNull();
    act(() => void vi.advanceTimersByTime(1));
    expect($('.cd-u4-thanks')).toBeNull();
    expect(view.text()).toContain('Welcome');
  });

  it('CD-1: idle (cancel, another method) clears the QR at once; a paid without a QR is today’s Paid', () => {
    view.render(<CustomerDisplay utcOffsetMs={18_000_000} />);
    deliver(qr);
    deliver(idle);
    expect($('.cd-u4-qr')).toBeNull();
    expect(view.text()).toContain('Welcome');
    deliver(paid);
    expect($('.cd-u4-thanks')).toBeNull();
    expect(view.text()).toMatch(/Paid · ادا ہو گیا/);
  });

  it('a malformed pay_qr changes nothing', () => {
    view.render(<CustomerDisplay utcOffsetMs={18_000_000} />);
    deliver({ ...qr, qr_url: 'https://evil.example/x.png' });
    expect($('.cd-u4-qr')).toBeNull();
    expect(view.text()).toContain('Welcome');
  });
});
