import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, OUTAGE_CLOSE_MS, type DeskScreenProps } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';

// ⚠️ 05 v1.0.76 QA17 (docs/reviews/00-qa17.md, lead rulings 9 Dec 2026), the desk rows.
// QA17-1 (MAJOR): the pay hold lives while this counter's pay panel is open and connected (the heartbeat). Being idle in
// the panel never drops it silently: after 3 min with no input the panel asks "Still taking payment? · Yes / Let go";
// no answer in 30 s → the hold is let go and the panel closes with "Payment let go · nothing was charged here". The hub
// lets a hold go 30 s after its last heartbeat (the device went silent).

const NOW = Date.UTC(2026, 10, 28, 9, 4);
const PKT = 5 * 3_600_000;
const T7 = 'bill-seat-T7';

let m: Mounted;
let clock = NOW;
/** lane-05 flaky-01: set when a test ends, so a test that timed out cannot keep ticking the next test's clock */
let ended = false;
beforeEach(() => {
  m = mount();
  clock = NOW;
  ended = false;
  vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
});
afterEach(() => {
  ended = true;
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
/** Moves the page clock and its timers on by `ms`, `step` at a time (one render of the desk per step). */
const tickFor = async (ms: number, step = 1_000) => {
  for (let t = 0; t < ms; t += step) {
    if (ended) throw new Error('tickFor after the test ended');
    const d = Math.min(step, ms - t);
    clock += d;
    await act(async () => void vi.advanceTimersByTime(d));
    await flush(3);
  }
};
/** lane-05 flaky-01: minutes of an untouched pay panel. The desk reads its hold by wall clock, never by counting ticks
 *  (QA18-2 / QA18-3: a hidden tab's timers are throttled), so the long waits go in 6 s steps: a heartbeat goes at a step
 *  once 3 s have passed, so two steps in a row (a short one with no heartbeat, then 6 s) stay under the 10 s outage line.
 *  A 3 min wait is ~30 renders of the desk, not 180 (the test was CPU-bound: 1.3 s idle, past 5 s under load). */
const IDLE_STEP = 6_000;
const idleFor = (ms: number) => tickFor(ms, IDLE_STEP);
if (IDLE_STEP + 3_000 >= OUTAGE_CLOSE_MS) throw new Error('IDLE_STEP must keep two steps under the outage line');
async function desk(over: Partial<DeskScreenProps> = {}) {
  const data = createFixtureDesk({ now: NOW });
  m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" {...over} />);
  await flush(8);
  return data;
}
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(6);
  clock += 700;
};
const types = (data: ReturnType<typeof createFixtureDesk>) => data.sent().map((x) => x.type);
const cashOpen = () => $('.dk-method.is-sel[data-method="cash"]');

describe('[05 v1.0.76 QA17-1] the pay hold lives while the pay panel is open', () => {
  it('the tester\'s case: Cash picked, untouched for over a minute (and up to 3 min) — the panel and the hold stay, the heartbeat goes on', async () => {
    const data = await desk();
    await open('T7');
    await press('/');
    expect(cashOpen()).not.toBeNull();
    await idleFor(179_000);
    expect(cashOpen(), 'Cash still picked after 2:59 untouched').not.toBeNull();
    expect(types(data), 'never let go silently').not.toContain('StopPaying');
    expect($('[data-still-paying]'), 'not asked before 3 min').toBeNull();
    expect(types(data).filter((x) => x === 'StartPaying').length, 'a heartbeat at every look').toBeGreaterThanOrEqual(Math.floor(179_000 / IDLE_STEP));
  });

  // lane-05 flaky-01: the 3 s heartbeat, read at the desk's own 1 s tick (was the last line of the 3 min case above:
  // 55 of 179 s; the same rate here over 30 s)
  it('the heartbeat every 3 s while the pay panel is open', async () => {
    const data = await desk();
    await open('T7');
    await press('/');
    await tickFor(30_000);
    expect(types(data).filter((x) => x === 'StartPaying').length, 'the heartbeat every 3 s').toBeGreaterThanOrEqual(10);
  });

  it('3 min with no input → "Still taking payment? · Yes / Let go"; Yes keeps the panel and the hold', async () => {
    const data = await desk();
    await open('T7');
    await press('/');
    await idleFor(181_000);
    const ask = $('[data-still-paying]');
    expect(ask, 'asked at 3 min').not.toBeNull();
    expect(ask!.textContent).toContain('Still taking payment?');
    expect(cashOpen(), 'the panel stays while asking').not.toBeNull();
    const beats = types(data).filter((x) => x === 'StartPaying').length;
    await tickFor(10_000);
    expect(types(data).filter((x) => x === 'StartPaying').length, 'the heartbeat goes on while asking').toBeGreaterThan(beats);
    m.click($('[data-still-yes]'));
    await flush(4);
    expect($('[data-still-paying]')).toBeNull();
    await idleFor(60_000);
    expect(cashOpen(), 'Yes: still paying').not.toBeNull();
    expect(types(data)).not.toContain('StopPaying');
  });

  it('no answer in 30 s → the hold is let go and the panel closes with "Payment let go · nothing was charged here"', async () => {
    const data = await desk();
    await open('T7');
    await press('/');
    await idleFor(181_000);
    expect($('[data-still-paying]')).not.toBeNull();
    await idleFor(25_000);
    expect(cashOpen(), 'within the 30 s answer time').not.toBeNull();
    await tickFor(6_000);
    expect(cashOpen(), 'let go').toBeNull();
    expect($('[data-still-paying]')).toBeNull();
    expect(data.sent().filter((x) => x.type === 'StopPaying').map((x) => x.payload)).toEqual([{ bill_id: T7 }]);
    expect($('[data-let-go]')!.textContent).toContain('Payment let go · nothing was charged here');
  });

  it('Let go → the hold ends at once (StopPaying) and the panel closes', async () => {
    const data = await desk();
    await open('T7');
    await press('/');
    await idleFor(181_000);
    m.click($('[data-still-letgo]'));
    await flush(6);
    expect(cashOpen()).toBeNull();
    expect(types(data)).toContain('StopPaying');
  });

  it('a key in the panel before 3 min starts the 3 min again (any input = still paying)', async () => {
    await desk();
    await open('T7');
    await press('/');
    await idleFor(150_000);
    await press('5');
    await idleFor(150_000);
    expect($('[data-still-paying]'), '2:30 after the last key').toBeNull();
    expect(cashOpen()).not.toBeNull();
  });

  // ⚠️ 05 v1.0.79 QA18-2 (lead ruling): this counter's panel closes 10 s after its last heartbeat the hub took (QA6-33's
  // line, measured by wall clock); the hub still lets the hold go only after 30 s silent (QA17-1, the test below)
  it('[⚠️ 05 v1.0.79 QA18-2: 10 s] no heartbeat answered for 10 s (the device went silent): the panel closes here; at 8 s it is still open', async () => {
    const data = await desk();
    await open('T7');
    await press('/');
    data.startPaying = () => new Promise(() => {});
    await tickFor(8_000);
    expect(cashOpen(), 'within 10 s: still open').not.toBeNull();
    await tickFor(3_000);
    expect(cashOpen(), '10 s with no heartbeat: closed').toBeNull();
  });

  it('the other counter sees "taking payment" while the holder beats — a last heartbeat 25 s ago still holds (30 s TTL)', async () => {
    const data = await desk();
    data.setHold(T7, { device_id: 'dev-counter2', device_name: 'Counter 2', staff_name: 'Ali', since: NOW - 200_000, last_seen: NOW - 25_000 });
    await open('T7');
    expect($('[data-hold="other"]')!.textContent).toContain('Counter 2 (Ali) is taking payment');
  });
});

// QA17-2 (MAJOR, regression): the idle screen says "The bill waiting longest is at the top. Enter opens it." — Enter with
// nothing open (focus on the page, an empty search box, after Esc) opens the longest-waiting bill, never nothing
describe('[05 v1.0.76 QA17-2] Enter with nothing open opens the longest-waiting bill', () => {
  const topId = () => $('.dk-row .dk-id')!.textContent;
  it('nothing open, focus on the page: Enter opens the top row (Waiting to pay · longest first)', async () => {
    await desk();
    expect($('.dk-bh .dk-id')).toBeNull();
    const top = topId();
    await press('Enter');
    expect($('.dk-bh .dk-id')?.textContent, 'the longest-waiting bill opened').toBe(top);
  });
  it('after Esc (an empty search): Enter still opens the top row', async () => {
    await desk();
    await press('Escape');
    await press('Enter');
    expect($('.dk-bh .dk-id')?.textContent).toBe(topId());
  });
  it('in the empty search box: Enter opens the top row', async () => {
    await desk();
    const box = $('.dk-rail input')!;
    box.focus();
    act(() => void box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    await flush(6);
    expect($('.dk-bh .dk-id')?.textContent).toBe(topId());
  });
  it('the top row is held by another counter: Enter opens the next free one (the QA16-6 rule), never the held bill', async () => {
    const data = await desk();
    const ids = $$('.dk-row .dk-id').map((x) => x.textContent);
    data.setHold(`bill-seat-${ids[0]!.replace(/\W+/g, '')}`, { device_id: 'dev-counter2', device_name: 'Counter 2', staff_name: 'Ali', since: NOW - 10_000, last_seen: NOW });
    await tickFor(15_000);
    await press('Enter');
    expect($('.dk-bh .dk-id')).not.toBeNull();
    expect($('.dk-bh .dk-id')!.textContent).not.toBe(ids[0]);
  });
});

// ⚠️ 05 v1.0.76 QA17-16 (MINOR, lead ruling): the done panel's Next bill is computed live with the QA16-6 rule — after
// Token 7 was paid it said "Next bill: T2" while Counter 2 held T2 (taken while T7 was being paid); and "All waiting bills
// are open at another counter" never sits next to "opens in 2 s"
describe('[05 v1.0.76 QA17-16] the done panel\'s Next bill is live', () => {
  const ali = (at: number) => ({ device_id: 'dev-counter2', device_name: 'Counter 2', staff_name: 'Ali', since: at, last_seen: at });
  const billsOf = (data: ReturnType<typeof createFixtureDesk>) => [...data.internals().bills.values()].map((b) => ({ bill_id: b.bill_id, id: data.internals().rowOf(b).identifier }));
  async function payT7(during: () => void) {
    await open('T7');
    await press('/');
    during();
    for (const k of '10000') await press(k);
    await press('Enter');
    await flush(10);
    expect($('.dk-done__hero')).not.toBeNull();
  }
  it('Counter 2 takes the next bill while T7 is being paid → Next bill names another bill (never the held one)', async () => {
    const data = await desk();
    const first = $$('.dk-rail .dk-row .dk-id').map((x) => x.textContent!).filter((id) => id !== 'T7')[0]!;
    await payT7(() => data.setHold(billsOf(data).find((r) => r.id === first)!.bill_id, ali(clock)));
    await flush(10);
    expect($('[data-next]')!.textContent).not.toContain(first);
  });

  it('nothing free → "All waiting bills are open at another counter" and no "opens in …"', async () => {
    const data = await desk();
    await payT7(() => {
      for (const r of billsOf(data)) if (r.id !== 'T7') data.setHold(r.bill_id, ali(clock));
    });
    await flush(10);
    expect($('[data-next-none]')!.textContent).toBe('All waiting bills are open at another counter');
    expect($('.dk-done')!.textContent).not.toMatch(/opens in|press Enter/i);
  });
});

describe('[05 v1.0.76 QA17-20] the "Card" word is translated where the kind is not known', () => {
  afterEach(() => setLanguage('en'));
  it('a mode named "Card · HBL" read without its kind (split people, Paid list, Today so far) → "کارڈ · HBL"', async () => {
    const { methodName } = await import('./PayCol');
    setLanguage('ur');
    expect(methodName({ mode_id: 'card_hbl', name: 'Card · HBL' })).toBe('کارڈ · HBL');
    expect(methodName({ mode_id: 'card_hbl', name: 'Card · HBL', kind: 'card' })).toBe('کارڈ · HBL');
    expect(methodName({ mode_id: 'ep', name: 'Easypaisa' })).toBe('Easypaisa');
    setLanguage('en');
    expect(methodName({ mode_id: 'card_hbl', name: 'Card · HBL' })).toBe('Card · HBL');
  });
});
