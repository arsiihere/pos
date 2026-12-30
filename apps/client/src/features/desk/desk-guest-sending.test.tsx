import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { DeskScreen } from './DeskScreen';
import { addedSince, SendingCtx } from './sending';
import { createFixtureDesk } from './testing/desk-fake';

// 02q S-1a, T-27: the cashier is about to charge a card while a guest's order waits for its five seconds.

const NOW = Date.UTC(2026, 11, 29, 9, 4);
let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => m.unmount());
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);

describe('02q S-1a: the bill that is open at the desk', () => {
  it('says that an order is on its way, then what came; another table’s bill says neither', async () => {
    const data = createFixtureDesk({ now: NOW });
    const live = new Set<() => void>();
    const subscribe = (on: () => void) => (live.add(on), () => void live.delete(on));
    const show = async (sending: string[]) => {
      m.render(
        <SendingCtx.Provider value={new Set(sending)}>
          <DeskScreen data={data} online dayOpen now={() => NOW} utcOffsetMs={0} drawerName="Counter 1" subscribeLive={subscribe} />
        </SendingCtx.Provider>,
      );
      await flush(8);
    };
    const pick = async (id: string) => {
      m.click([...m.container.querySelectorAll<HTMLElement>('.dk-row')].find((r) => r.querySelector('.dk-id')?.textContent === id));
      await flush(8);
    };
    await show([]);
    await pick('T7');
    expect($('[data-guest-sending]')).toBeNull();
    await show(['seat-T7']);
    expect($('[data-guest-sending]')!.textContent).toMatch(/T?7 is sending an order.*may change/);
    data.internals().find({ seating_id: 'seat-T7' })!.lines.push([4, 'Guest Naan', 45]);
    await show([]);
    await new Promise((r) => setTimeout(r, 300));
    for (const on of live) on();
    await new Promise((r) => setTimeout(r, 300));
    await flush(10);
    expect($('[data-guest-sending]')).toBeNull();
    expect($('[data-guest-added]')!.textContent).toContain('4 Guest Naan');
    await pick('T9');
    expect($('[data-guest-added]')).toBeNull();
  });

  it('what is new: by name, without paid options and what was there before', () => {
    const line = (order_item_id: string, name: string, units: number, parent_order_item_id: string | null = null) => ({ order_item_id, name, units, parent_order_item_id });
    const before = [line('1', 'Naan', 4)];
    expect(addedSince(before, before)).toBe('');
    expect(addedSince(before, [...before, line('2', 'Naan', 2), line('3', 'Naan', 1), line('4', 'Karahi', 1), line('5', 'Extra cheese', 1, '4')])).toBe('3 Naan, 1 Karahi');
  });
});
