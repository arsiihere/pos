import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';

// ⚠️ 05 v1.0.79 QA18 (docs/reviews/00-qa18.md, lead rulings 10 Dec 2026), the desk rows.
// QA18-2 (MAJOR): the ≥ 10 s outage rule never depends on timers firing during the outage (a background tab throttles
// them): the outage is measured by wall clock (the page clock: the time since this counter's last heartbeat the hub
// took). 10 s or more → the panel closes, its draft stays, and the hold is taken again before Paid is possible — the
// bill still free → back with "check it"; another counter has it → "<name> is paying this · if you charged a card,
// cancel that charge". A heartbeat the hub answers only after the outage never makes the old panel live again.
// QA18-3 (MINOR): the 3 min "Still taking payment?" is measured by wall clock from the last input and checked when the
// page is shown again (visibility change) and on every tick, whatever the heartbeat is doing.

const NOW = Date.UTC(2026, 10, 28, 9, 4);
const PKT = 5 * 3_600_000;
const T7 = 'bill-seat-T7';

let m: Mounted;
let clock = NOW;
let hidden = false;
beforeEach(() => {
  m = mount();
  clock = NOW;
  hidden = false;
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
  m.unmount();
  setLanguage('en');
  Reflect.deleteProperty(document, 'visibilityState');
});

const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await flush(6);
};
/** a visible page: the desk's 1 s tick fires every second */
const tickFor = async (ms: number) => {
  for (let t = 0; t < ms; t += 1_000) {
    clock += 1_000;
    await act(async () => void vi.advanceTimersByTime(1_000));
    await flush(3);
  }
};
/** a hidden (throttled) page: the wall clock moves, no timer fires */
const sleepHidden = (ms: number) => {
  hidden = true;
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  clock += ms;
};
const show = async () => {
  hidden = false;
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  await flush(8);
};
type Data = ReturnType<typeof createFixtureDesk>;
const types = (data: Data) => data.sent().map((x) => x.type);
const cardOpen = () => $('.dk-method.is-sel[data-method="card"]');
const CHECK_IT = 'The code typed before the hub came back is shown — check it, or type the code again.';

/** the desk on T7, Card picked, "QA1234" typed */
async function cardOnT7(over: Partial<DeskScreenProps> = {}) {
  const data = createFixtureDesk({ now: NOW });
  const props = { data, online: true, dayOpen: true, now: () => clock, utcOffsetMs: PKT, drawerName: 'Counter 1', ...over } as DeskScreenProps;
  m.render(<DeskScreen {...props} />);
  await flush(8);
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7'));
  await flush(6);
  clock += 700;
  await press('*');
  for (const k of 'QA1234') await press(k);
  expect($('[data-code]')!.textContent).toBe('QA1234');
  const real = { startPaying: data.startPaying.bind(data), bill: data.bill.bind(data), openBills: data.openBills.bind(data) };
  const net = () => Promise.resolve({ ok: false as const, error: { kind: 'network' as const } });
  /** the hub gone: every read and command fails with no answer */
  const cut = () => {
    data.startPaying = net;
    data.bill = net;
    data.openBills = net;
  };
  /** the hub gone while a heartbeat is on the wire: the heartbeat hangs and the hub answers it only when it is back */
  let wire: Array<() => void> = [];
  const hang = () => {
    cut();
    data.startPaying = (p) =>
      new Promise((res) => {
        wire.push(() => void real.startPaying(p).then(res));
      });
  };
  const back = () => {
    Object.assign(data, real);
    const w = wire;
    wire = [];
    for (const f of w) f();
  };
  const online = (on: boolean) => m.render(<DeskScreen {...props} online={on} />);
  return { data, cut, hang, back, online };
}

describe('[05 v1.0.79 QA18-2] the ≥ 10 s outage on the pay panel, by wall clock', () => {
  it('a visible page: a 12 s outage closes the panel by 10 s (not 30 s); back → the hold is taken again and the panel returns with "check it"', async () => {
    const { data, cut, back } = await cardOnT7();
    cut();
    await tickFor(7_000);
    expect(cardOpen(), 'under 10 s the panel stays').not.toBeNull();
    await tickFor(4_000);
    expect(cardOpen(), '10 s with no heartbeat: the panel is closed').toBeNull();
    const before = types(data).filter((x) => x === 'StartPaying').length;
    back();
    await tickFor(2_000);
    expect(types(data).filter((x) => x === 'StartPaying').length, 'the hold is taken again').toBeGreaterThan(before);
    expect(cardOpen(), 'the bill still free: the panel is back').not.toBeNull();
    expect($('[data-code]')!.textContent).toBe('QA1234');
    expect($('.dk-pay')!.textContent).toContain(CHECK_IT);
  });

  it('a hidden page (no timer fires in the outage), the heartbeat on the wire answered after 30 s: the old panel never goes live again — it closes, the hold is taken again (StopPaying, then StartPaying), back with "check it"', async () => {
    const { data, hang, back, online } = await cardOnT7();
    await tickFor(3_000); // one heartbeat taken
    hang();
    await tickFor(1_000); // the next heartbeat leaves and hangs
    sleepHidden(30_000);
    online(false);
    const n = data.sent().length;
    back(); // the hub answers the hanging heartbeat: OK
    online(true);
    await show();
    await tickFor(1_000);
    await flush(8);
    const after = types(data).slice(n);
    expect(after, 'the old hold is given up, then taken again').toEqual(expect.arrayContaining(['StopPaying', 'StartPaying']));
    expect(after.lastIndexOf('StartPaying'), 'taken again after the stop').toBeGreaterThan(after.indexOf('StopPaying'));
    expect(cardOpen(), 'the bill still free: the panel is back').not.toBeNull();
    expect($('.dk-pay')!.textContent).toContain(CHECK_IT);
  });

  it('a hidden page: Paid at the moment the hub is back (before any tick) takes no money — the hold is taken again first', async () => {
    const { data, hang, back, online } = await cardOnT7();
    await tickFor(3_000);
    hang();
    sleepHidden(30_000);
    online(false);
    online(true);
    await show();
    const n = data.sent().length;
    const paid = $('[data-paid]');
    if (paid !== null) m.click(paid);
    await flush(6);
    expect(types(data).slice(n), 'no payment before the hold is taken again').not.toContain('AddPayment');
    expect(cardOpen(), 'the panel is closed until the hub answers').toBeNull();
    back();
    await tickFor(2_000);
    expect(cardOpen(), 'the bill still free: back').not.toBeNull();
    expect($('.dk-pay')!.textContent).toContain(CHECK_IT);
  });

  it('a hidden page: another counter took the bill in the outage — nothing comes back, "Ali is paying this · if you charged a card, cancel that charge"', async () => {
    const { data, hang, back, online } = await cardOnT7();
    await tickFor(3_000);
    hang();
    sleepHidden(40_000);
    online(false);
    data.setNow(clock);
    data.setHold(T7, { device_id: 'dev-counter2', device_name: 'Counter 2', staff_name: 'Ali', since: clock - 5_000, last_seen: clock });
    back();
    online(true);
    await show();
    await tickFor(3_000);
    expect(cardOpen()).toBeNull();
    expect($('[data-code]')).toBeNull();
    expect($('[data-hold="other"]')!.textContent).toContain('Ali is paying this · if you charged a card, cancel that charge');
  });
});

/** a hidden, throttled page: the wall clock moves 1 s at a time, the desk's timers fire only every `every` ms (the
 *  heartbeat still keeps the hold: under 10 s between beats) */
const throttled = async (ms: number, every = 5_000) => {
  hidden = true;
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  for (let t = 0; t < ms; t += 1_000) {
    clock += 1_000;
    if ((t + 1_000) % every === 0) {
      await act(async () => void vi.advanceTimersByTime(every));
      await flush(3);
    }
  }
};

describe('[05 v1.0.79 QA18-3] "Still taking payment?" at 3 min by wall clock', () => {
  it('a hidden, throttled page: 3 min with no input — asked the moment the page shows again, not at the next slow tick', async () => {
    await cardOnT7();
    await tickFor(2_000);
    await throttled(179_000);
    expect($('[data-still-paying]'), 'not before 3 min').toBeNull();
    await throttled(2_000);
    await show();
    expect($('[data-still-paying]'), 'asked on the visibility change').not.toBeNull();
    expect(cardOpen(), 'the panel stays while asking').not.toBeNull();
  });

  it('a hidden, throttled page past the 30 s answer time: shown again → let go at once ("Payment let go · nothing was charged here")', async () => {
    const { data } = await cardOnT7();
    await tickFor(2_000);
    await throttled(181_000);
    await show();
    expect($('[data-still-paying]')).not.toBeNull();
    await throttled(31_000, 40_000);
    await show();
    expect(cardOpen()).toBeNull();
    expect(types(data)).toContain('StopPaying');
    expect($('[data-let-go]')!.textContent).toContain('Payment let go · nothing was charged here');
  });
});

// QA18-11 (MINOR): Enter acts on the list as it is when pressed — a bill that reached the hub in the same moment (its
// frame not read yet; the rail still empty) opens, never a dropped Enter
describe('[05 v1.0.79 QA18-11] Enter with nothing open, a bill arriving in the same moment', () => {
  it('the rail read empty, T1 asked a moment ago (the hub has it, the desk has not read it yet): the first Enter opens it', async () => {
    const data = createFixtureDesk({ now: NOW });
    const real = data.openBills.bind(data);
    let arrived = false;
    data.openBills = () => (arrived ? real() : real().then((r) => (r.ok ? { ...r, data: { ...r.data, bills: [] } } : r)));
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    expect($$('.dk-row'), 'the rail is empty').toHaveLength(0);
    arrived = true; // the bills reach the hub; no frame read yet
    await press('Enter');
    await flush(8);
    expect($('.dk-bh .dk-id'), 'the first Enter opened the bill waiting longest').not.toBeNull();
  });
});
