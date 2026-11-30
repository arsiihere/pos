import { act } from 'react';
import { flush } from '../../../../../test/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../../../../../test/dom';
import { CustomerDisplay, THANKS_MS } from './CustomerDisplay';
import type { DisplayMessage, PayQrDisplayMessage } from './channel';

// (the CD-1 reader itself is desk-build's: pay-qr.test.ts) 05a v1.0.10 CD-1, v1.0.11 CD-2 (frame CustomerDisplayQR), CD-3 (frame CustomerDisplayThanks): the kiosk's customer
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

const qr: PayQrDisplayMessage = {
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

describe('[05a v1.0.11 CD-2, CD-3] the customer display (CustomerDisplayQR, CustomerDisplayThanks)', () => {
  let view: Mounted;
  const fetched: string[] = [];
  beforeEach(() => {
    Channel.channels = [];
    fetched.length = 0;
    vi.stubGlobal('BroadcastChannel', Channel);
    // CD-2: the display fetches the mode's image with this device's token and shows it from a blob URL
    vi.stubGlobal('fetch', async (url: string) => (fetched.push(url), new Response('png', { status: 200 })));
    URL.createObjectURL = (() => 'blob:qr') as typeof URL.createObjectURL;
    URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL;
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

  it('CD-2: the mode’s QR big, its name, "Scan and pay", the exact amount large', async () => {
    view.render(<CustomerDisplay utcOffsetMs={18_000_000} />);
    deliver(qr);
    await flush(20);
    const r = $('.cd-r')!;
    expect(r.classList.contains('cd-centered')).toBe(true);
    expect($('.cd-u4-mode')!.textContent).toBe('Easypaisa · ایزی پیسہ');
    expect($('.cd-u4-mode svg')).not.toBeNull();
    expect($('.cd-u4-scan')!.textContent).toBe('Scan karein · Scan to pay');
    expect(fetched).toEqual(['/assets/payment-qr/easypaisa?v=1']);
    expect($('.cd-u4-qr img')!.getAttribute('src')).toBe('blob:qr');
    expect($('.cd-u4-qr')!.classList.contains('tk-qr-img')).toBe(true);
    const big = $('.cd-u4-big')!;
    expect(big.textContent).toBe('Rs 5,996');
    expect(big.getAttribute('dir')).toBe('ltr');
    expect($('.cd-u4-exact')!.textContent).toBe('Pay exactly this amount · بالکل یہی رقم ادا کریں');
    expect($('.cd-u4-any')!.textContent).toBe('Open Easypaisa and scan · ایزی پیسہ کھولیں اور اسکین کریں');
    expect($('.cd-footer')).toBeNull();
    expect(view.text()).not.toContain('Welcome');
  });

  it('CD-2: another wallet — its own name and image; the Easypaisa-only line is not shown', async () => {
    view.render(<CustomerDisplay utcOffsetMs={18_000_000} />);
    deliver({ ...qr, mode_id: 'jazzcash', mode_name: 'JazzCash', qr_url: '/assets/payment-qr/jazzcash?v=1' });
    await flush(20);
    expect($('.cd-u4-mode')!.textContent).toBe('JazzCash · جاز کیش');
    expect(fetched).toEqual(['/assets/payment-qr/jazzcash?v=1']);
    expect($('.cd-u4-qr img')!.getAttribute('src')).toBe('blob:qr');
    // ⚠️ 05 v1.0.48 QB-11 (R2-32): JazzCash shows its own "Open … and scan" line, as Easypaisa does (was: none)
    expect($('.cd-u4-any')!.textContent).toBe('Open JazzCash and scan · جاز کیش کھولیں اور اسکین کریں');
  });

  it('[05 v1.0.48 QB-11, R2-32] the JazzCash QR shows its "Open JazzCash and scan" line like Easypaisa; an owner-named mode none', async () => {
    view.render(<CustomerDisplay utcOffsetMs={18_000_000} />);
    deliver({ ...qr, mode_id: 'jazzcash', mode_name: 'JazzCash', qr_url: '/assets/payment-qr/jazzcash?v=1' });
    await flush(20);
    expect($('.cd-u4-any')!.textContent).toBe('Open JazzCash and scan · جاز کیش کھولیں اور اسکین کریں');
    deliver({ ...qr, mode_name: 'Meezan Raast' });
    await flush(4);
    expect($('.cd-u4-any')).toBeNull();
  });

  it('CD-2: an owner-named mode stays as named; while its image loads the amount already shows', () => {
    view.render(<CustomerDisplay utcOffsetMs={18_000_000} />);
    deliver({ ...qr, mode_name: 'Meezan Raast' });
    expect($('.cd-u4-mode')!.textContent).toBe('Meezan Raast');
    expect($('.cd-u4-qr img')).toBeNull();
    expect($('.cd-u4-big')!.textContent).toBe('Rs 5,996');
  });

  it('CD-2: a QR replaces the cart on the display (05a v1.0.10 CD-1 carries no bill lines)', () => {
    view.render(<CustomerDisplay utcOffsetMs={18_000_000} />);
    deliver({ v: 1, kind: 'cart', lines: [{ name: 'Naan', qty: 6, line_minor: 36_000 }], total_minor: 36_000, ready_by_ms: null, lang: 'en' });
    deliver(qr);
    expect($('.cd-l')).toBeNull();
    expect($('.cd-r')!.classList.contains('cd-centered')).toBe(true);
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
