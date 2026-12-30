import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';

// ⚠️ 05 v1.0.76 QA17-1: the hold TTL is 30 s (was 10 s), so the outage thresholds below read 30 s.
// ⚠️ 05 v1.0.74 QA6-33 (lead ruling): a hub outage while the card panel is open. Under 10 s the panel and the typed code
// stay (the hold renews when the hub answers). 10 s or more: the hold lapsed, so the panel closes (another counter may
// take the bill — never a double charge), but this device keeps the method + code; when the hub answers again the bill
// still free → the hold is taken again and the panel comes back with the code; another counter has it or paid it →
// nothing comes back and the desk says "<name> is paying this · if you charged a card, cancel that charge".

const NOW = Date.UTC(2026, 10, 28, 9, 4);
const PKT = 5 * 3_600_000;
const T7 = 'bill-seat-T7';

let m: Mounted;
let clock = NOW;
beforeEach(() => {
  m = mount();
  clock = NOW;
  vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
  m.unmount();
  setLanguage('en');
});

const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await flush(6);
};
const tickFor = async (ms: number) => {
  for (let t = 0; t < ms; t += 1_000) {
    clock += 1_000;
    await act(async () => void vi.advanceTimersByTime(1_000));
    await flush(3);
  }
};

/** the desk on T7, Card picked, "QA1234" typed; `cut()` takes the hub away (no answer to anything), `back()` returns it */
async function cardOnT7(over: Partial<DeskScreenProps> = {}) {
  const data = createFixtureDesk({ now: NOW });
  m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" {...over} />);
  await flush(8);
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7'));
  await flush(6);
  clock += 700;
  await press('*');
  for (const k of 'QA1234') await press(k);
  expect($('[data-code]')!.textContent).toBe('QA1234');
  const real = { startPaying: data.startPaying.bind(data), bill: data.bill.bind(data), openBills: data.openBills.bind(data) };
  const cut = () => {
    data.startPaying = () => Promise.resolve({ ok: false, error: { kind: 'network' } });
    data.bill = () => Promise.resolve({ ok: false, error: { kind: 'network' } });
    data.openBills = () => Promise.resolve({ ok: false, error: { kind: 'network' } });
  };
  const back = () => Object.assign(data, real);
  return { data, cut, back };
}
const starts = (data: ReturnType<typeof createFixtureDesk>) => data.sent().filter((x) => x.type === 'StartPaying').length;

describe('[05 v1.0.74 QA6-33] a hub outage with the card code typed', () => {
  it('[⚠️ 05 v1.0.76 QA17-1: the TTL is 30 s] under 30 s: the panel and the typed code stay; the heartbeat renews the hold when the hub is back', async () => {
    const { data, cut, back } = await cardOnT7();
    cut();
    for (let s = 0; s < 7; s++) {
      await tickFor(1_000);
      expect($('.dk-method.is-sel[data-method="card"]'), `the card panel stays (${s + 1} s)`).not.toBeNull();
    }
    back();
    const before = starts(data);
    for (let s = 0; s < 6; s++) {
      await tickFor(1_000);
      expect($('.dk-method.is-sel[data-method="card"]'), `the card panel stays (back, ${s + 1} s)`).not.toBeNull();
    }
    expect($('[data-code]')!.textContent).toBe('QA1234');
    expect(starts(data), 'the hold renewed').toBeGreaterThan(before);
  });

  it('[⚠️ 05 v1.0.76 QA17-1: the TTL is 30 s] 30 s or more, the bill still free: the panel closes, then comes back with the code and the hold taken again', async () => {
    const { data, cut, back } = await cardOnT7();
    cut();
    await tickFor(32_000);
    expect($('.dk-method.is-sel'), 'the hold lapsed: the panel is closed').toBeNull();
    const before = starts(data);
    back();
    await tickFor(3_000);
    expect(starts(data), 'the hold is taken again').toBeGreaterThan(before);
    expect(data.sent().filter((x) => x.type === 'StartPaying').at(-1)!.payload).toEqual({ bill_ref: { bill_id: T7 } });
    expect($('.dk-method.is-sel[data-method="card"]'), 'the card panel is back').not.toBeNull();
    expect($('[data-code]')!.textContent, 'the code typed is back').toBe('QA1234');
  });

  it('[05 v1.0.110 PC-10] 30 s or more, and the bill changed meanwhile: the panel comes back without the code and says the two amounts', async () => {
    const { data, cut, back } = await cardOnT7();
    cut();
    await tickFor(32_000);
    data.internals().find({ seating_id: 'seat-T7' })!.lines.push([1, 'Kheer', 500]);
    back();
    await tickFor(6_000);
    expect($('.dk-method.is-sel[data-method="card"]'), 'the card panel is back').not.toBeNull();
    expect(m.container.textContent).not.toContain('QA1234');
    expect($('.dk-pay')!.textContent).toMatch(/The bill changed: Rs 5,996 → Rs 6,521/);
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('[⚠️ 05 v1.0.76 QA17-1: the TTL is 30 s] 30 s or more, another counter took the bill meanwhile: nothing comes back — "Ali is paying this · if you charged a card, cancel that charge"', async () => {
    const { data, cut, back } = await cardOnT7();
    cut();
    await tickFor(32_000);
    data.setNow(clock);
    data.setHold(T7, { device_id: 'dev-counter2', device_name: 'Counter 2', staff_name: 'Ali', since: clock - 1_000, last_seen: clock });
    back();
    await tickFor(3_000);
    expect($('.dk-method.is-sel')).toBeNull();
    expect($('[data-code]')).toBeNull();
    expect($('[data-hold="other"]')!.textContent).toContain('Ali is paying this · if you charged a card, cancel that charge');
  });

  it('[⚠️ 05 v1.0.76 QA17-1: the TTL is 30 s] 30 s or more, paid at another counter meanwhile: nothing comes back — the paid text and "if you charged a card, cancel that charge"', async () => {
    const { data, cut, back } = await cardOnT7();
    cut();
    await tickFor(32_000);
    const t7 = data.internals().find({ seating_id: 'seat-T7' })!;
    t7.closed = true;
    back();
    await tickFor(3_000);
    expect($('.dk-method.is-sel')).toBeNull();
    expect($('[data-paid-elsewhere]')!.textContent).toContain('if you charged a card, cancel that charge');
  });
});
