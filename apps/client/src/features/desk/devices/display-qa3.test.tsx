import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { CustomerDisplay } from '../../staff/orders/customer-display/CustomerDisplay';
import type { DisplayMessage } from '../../staff/orders/customer-display/channel';

// 05 v1.0.50 QD-13 (R3-33): the customer display — "Ready by" only with a time; no token-slip line on a dine-in bill or idle.

class Channel extends EventTarget {
  static channels: Channel[] = [];
  constructor(readonly name: string) {
    super();
    Channel.channels.push(this);
  }
  postMessage(data: unknown) {
    for (const peer of Channel.channels) if (peer !== this && peer.name === this.name) peer.dispatchEvent(new MessageEvent('message', { data }));
  }
  close() {
    Channel.channels = Channel.channels.filter((peer) => peer !== this);
  }
}

const PKT = 5 * 3_600_000;
let view: Mounted;
beforeEach(() => {
  Channel.channels = [];
  vi.stubGlobal('BroadcastChannel', Channel);
  view = mount();
});
afterEach(() => {
  view.unmount();
  vi.unstubAllGlobals();
});
const deliver = (data: DisplayMessage) => {
  const c = new Channel('pos-customer-display');
  act(() => c.postMessage(data));
  c.close();
};
const $ = (sel: string) => view.container.querySelector<HTMLElement>(sel);

describe('[05 v1.0.50 QD-13, R3-33] the customer display: "Ready by" only with a time; no token-slip line on dine-in or idle', () => {
  it('a dine-in bill from the desk (no ready time): its amount, no "Ready by —", no token line', async () => {
    view.render(<CustomerDisplay utcOffsetMs={PKT} />);
    deliver({ v: 1, kind: 'cart', lines: [{ name: 'Paye', qty: 1, line_minor: 145_000 }], total_minor: 145_000, ready_by_ms: null, lang: 'en' });
    await flush(10);
    expect(view.text()).toContain('Rs 1,450');
    expect(view.text()).not.toContain('Ready by');
    expect($('.cd-footer')).toBeNull();
  });

  it('idle: Welcome, no token line; a takeaway cart with a time keeps "Ready by 2:30 PM" and its slip line', async () => {
    view.render(<CustomerDisplay utcOffsetMs={PKT} />);
    deliver({ v: 1, kind: 'idle', lines: [], total_minor: 0, ready_by_ms: null, lang: 'en' });
    await flush(10);
    expect(view.text()).toContain('Welcome');
    expect($('.cd-footer')).toBeNull();
    deliver({ v: 1, kind: 'cart', lines: [{ name: 'Tikka', qty: 1, line_minor: 90_000 }], total_minor: 90_000, ready_by_ms: Date.UTC(2026, 10, 28, 9, 30), lang: 'en' });
    await flush(10);
    expect(view.text()).toContain('Ready by');
    expect(view.text()).toContain('2:30 PM');
    expect($('.cd-footer')).not.toBeNull();
  });
});
