import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../test/dom';
import { createDeskDisplay } from '../../../desk/devices/display';
import { CustomerDisplay } from './CustomerDisplay';
import { readDisplayMessage, THANKS_MS, type DisplayMessage } from './channel';

// ⚠️ 05 v1.0.60 QA7-2 (R7-2, lead ruling "simplify the customer display"): ONE thing on the display — the bill the
// counter is paying (its total at the method picked, the method, a wallet's QR), else idle; "Thank you · Rs X" for 5 s
// after Paid, then idle. No lines, no rows, no ready time. Replaces the CD-1/CD-2/CD-3, QB-8, QA4-26, QA6-27 tests.

class Channel extends EventTarget {
  static channels: Channel[] = [];
  static sent: unknown[] = [];
  constructor(readonly name: string) {
    super();
    Channel.channels.push(this);
  }
  postMessage(data: unknown) {
    Channel.sent.push(data);
    for (const peer of Channel.channels) {
      if (peer !== this && peer.name === this.name) peer.dispatchEvent(new MessageEvent('message', { data }));
    }
  }
  close() {
    Channel.channels = Channel.channels.filter((peer) => peer !== this);
  }
}

const cash: DisplayMessage = { v: 1, kind: 'pay', mode_name: 'Cash', amount_minor: 153_500, qr_url: null, lang: 'en' };
const wallet: DisplayMessage = { v: 1, kind: 'pay', mode_name: 'Easypaisa', amount_minor: 125_500, qr_url: '/assets/payment-qr/easypaisa?v=1', lang: 'en' };

describe('[05 v1.0.60 QA7-2 R7-2] the channel carries only idle / pay / paid', () => {
  it('reads the three messages, exactly their keys', () => {
    expect(readDisplayMessage(cash)).toEqual(cash);
    expect(readDisplayMessage(wallet)).toEqual(wallet);
    expect(readDisplayMessage({ v: 1, kind: 'paid', amount_minor: 90_700, lang: 'en' })).toEqual({ v: 1, kind: 'paid', amount_minor: 90_700, lang: 'en' });
    expect(readDisplayMessage({ v: 1, kind: 'idle', lang: 'ur' })).toEqual({ v: 1, kind: 'idle', lang: 'ur' });
  });
  it('refuses the old cart (lines, ready time), a foreign QR, extra or missing keys', () => {
    expect(readDisplayMessage({ v: 1, kind: 'cart', lines: [{ name: 'Naan', qty: 1, line_minor: 6_000 }], total_minor: 6_000, ready_by_ms: null, lang: 'en' })).toBeNull();
    expect(readDisplayMessage({ ...wallet, qr_url: 'https://evil.example/qr.png' })).toBeNull();
    expect(readDisplayMessage({ ...cash, lines: [] })).toBeNull();
    expect(readDisplayMessage({ v: 1, kind: 'paid', amount_minor: 100, total_minor: 100, lang: 'en' })).toBeNull();
    expect(readDisplayMessage({ v: 1, kind: 'pay', mode_name: 'Cash', amount_minor: 100, lang: 'en' })).toBeNull();
  });
});

describe('[05 v1.0.60 QA7-2 R7-2] the customer display screen', () => {
  let view: Mounted;
  beforeEach(() => {
    Channel.channels = [];
    Channel.sent = [];
    vi.stubGlobal('BroadcastChannel', Channel);
    vi.stubGlobal('fetch', async () => new Response('png', { status: 200 }));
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

  it('cash: the method, "To pay" and the amount — no lines, no ready time, no QR', async () => {
    view.render(<CustomerDisplay />);
    deliver(cash);
    await flush(10);
    expect($('[data-cd-pay]')!.textContent).toContain('Cash');
    expect($('.cd-u4-big')!.textContent).toBe('Rs 1,535');
    expect(view.text()).toContain('To pay');
    expect($('.cd-row')).toBeNull();
    expect($('.tk-readyby')).toBeNull();
    expect($('.cd-u4-qr')).toBeNull();
    expect(view.text()).not.toContain('Welcome');
  });

  it('a wallet: its QR, its name and the exact amount', async () => {
    view.render(<CustomerDisplay />);
    deliver(wallet);
    await flush(20);
    expect($('.cd-u4-mode')!.textContent).toBe('Easypaisa · ایزی پیسہ');
    expect($('.cd-u4-qr img')!.getAttribute('src')).toBe('blob:qr');
    expect($('.cd-u4-big')!.textContent).toBe('Rs 1,255');
  });

  it('Paid: "Thank you · Rs X" for 5 s, then idle — every method, never a paid screen that stays', async () => {
    vi.useFakeTimers();
    view.render(<CustomerDisplay />);
    deliver(cash);
    deliver({ v: 1, kind: 'paid', amount_minor: 153_500, lang: 'en' });
    await act(async () => void vi.advanceTimersByTime(10));
    expect($('[data-cd-thanks]')!.textContent).toContain('Thank you');
    expect($('[data-cd-thanks]')!.textContent).toContain('Rs 1,535');
    await act(async () => void vi.advanceTimersByTime(THANKS_MS - 20));
    expect($('[data-cd-thanks]')).not.toBeNull();
    await act(async () => void vi.advanceTimersByTime(20));
    expect($('[data-cd-thanks]')).toBeNull();
    expect(view.text()).toContain('Welcome');
  });

  // ⚠️ 05 v1.0.73 QA15-9 (MINOR): the display showed only "Thank you · Rs 329" — the method goes with the amount
  it('[QA15-9] Paid by one method: "Thank you · Cash · Rs 329"; the reader takes the optional name, refuses an empty one', async () => {
    expect(readDisplayMessage({ v: 1, kind: 'paid', amount_minor: 32_900, mode_name: 'Cash', lang: 'en' })).toEqual({ v: 1, kind: 'paid', amount_minor: 32_900, mode_name: 'Cash', lang: 'en' });
    expect(readDisplayMessage({ v: 1, kind: 'paid', amount_minor: 32_900, mode_name: '', lang: 'en' })).toBeNull();
    view.render(<CustomerDisplay />);
    deliver({ v: 1, kind: 'paid', amount_minor: 61_700, mode_name: 'Card · HBL', lang: 'en' });
    await flush(5);
    expect($('[data-cd-method]')!.textContent).toBe('Card · HBL · ');
    expect($('[data-cd-thanks]')!.textContent).toContain('Rs 617');
  });

  it('a new pay replaces the thanks at once (the next bill, never the last one)', async () => {
    view.render(<CustomerDisplay />);
    deliver({ v: 1, kind: 'paid', amount_minor: 125_500, lang: 'en' });
    deliver(cash);
    await flush(5);
    expect($('[data-cd-thanks]')).toBeNull();
    expect($('.cd-u4-big')!.textContent).toBe('Rs 1,535');
  });
});

describe('[05 v1.0.60 QA7-2 R7-2] the desk\'s sender', () => {
  beforeEach(() => {
    Channel.channels = [];
    Channel.sent = [];
    vi.stubGlobal('BroadcastChannel', Channel);
  });
  afterEach(() => vi.unstubAllGlobals());
  const modes = [
    { mode_id: 'cash', name: 'Cash', kind: 'cash', qr: null },
    { mode_id: 'easypaisa', name: 'Easypaisa', kind: 'static_qr', qr: { url: '/assets/payment-qr/easypaisa?v=1', sha256: 'x' } },
  ] as never[];

  it('[QA15-9] paid with its method → the thanks names it', () => {
    const d = createDeskDisplay({ modes: () => modes, lang: () => 'en' });
    d.show({ kind: 'paid', amount_minor: 32_900, mode_id: 'cash' });
    d.close();
    expect(Channel.sent[0]).toEqual({ v: 1, kind: 'paid', amount_minor: 32_900, mode_name: 'Cash', lang: 'en' });
  });

  it('pay → the mode and amount; paid → thanks; null → idle; clear / close → idle', () => {
    const d = createDeskDisplay({ modes: () => modes, lang: () => 'en' });
    d.show({ kind: 'pay', mode_id: 'cash', amount_minor: 153_500 });
    d.show({ kind: 'pay', mode_id: 'easypaisa', amount_minor: 125_500 });
    d.show({ kind: 'paid', amount_minor: 125_500 });
    d.show(null);
    d.show({ kind: 'pay', mode_id: 'cash', amount_minor: 1_000 });
    d.close();
    expect(Channel.sent).toEqual([
      { v: 1, kind: 'pay', mode_name: 'Cash', amount_minor: 153_500, qr_url: null, lang: 'en' },
      { v: 1, kind: 'pay', mode_name: 'Easypaisa', amount_minor: 125_500, qr_url: '/assets/payment-qr/easypaisa?v=1', lang: 'en' },
      { v: 1, kind: 'paid', amount_minor: 125_500, lang: 'en' },
      { v: 1, kind: 'idle', lang: 'en' },
      { v: 1, kind: 'pay', mode_name: 'Cash', amount_minor: 1_000, qr_url: null, lang: 'en' },
      { v: 1, kind: 'idle', lang: 'en' },
    ]);
  });
});
