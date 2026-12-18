import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import type { HubResult } from '../../api/hub-admin';
import { DeskScreen } from './DeskScreen';
import type { DeskBill } from './data/types';
import { createFixtureDesk } from './testing/desk-fake';
import { burstOver } from './testing/live-burst';

// ⚠️ 00 v1.16 §8.7 CR-5 (QA14-2 BLOCKER): a reply for a bill that is no longer the one asked for never opens it — the
// desk never changes the open bill by itself.

const NOW = Date.UTC(2026, 11, 8, 7, 0);
let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});
const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
let clock = NOW;
let live: () => void = () => undefined;
const ids = () => $$('.dk-row .dk-id').map((x) => x.textContent ?? '');
const openId = () => $('.dk-row.is-sel .dk-id')?.textContent ?? $('.dk-row[aria-current] .dk-id')?.textContent ?? '';
const tapRow = (id: string) => m!.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));

async function desk() {
  clock = NOW;
  const data = createFixtureDesk({ scenario: 'normal', now: NOW });
  m = mount();
  const subscribeLive = (fn: () => void) => {
    live = fn;
    return () => undefined;
  };
  m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" subscribeLive={subscribeLive} />);
  await flush(8);
  return data;
}

/** the next bill read of `data` waits until released (a slow Wi-Fi); every later read answers at once */
function slowNext(data: Awaited<ReturnType<typeof desk>>) {
  const real = data.bill.bind(data);
  let release: () => void = () => undefined;
  let slow = true;
  data.bill = ((ref, o) => {
    if (!slow) return real(ref, o);
    slow = false;
    return new Promise<HubResult<DeskBill>>((resolve) => {
      release = () => void real(ref).then(resolve);
    });
  }) as typeof data.bill;
  return { release: () => release() };
}

describe('[00 v1.16 CR-5; QA14-2] the open bill never changes by itself', () => {
  it('a slow bill read, then a quick switch to another bill: the switched bill stays when the slow reply lands', async () => {
    const data = await desk();
    const [slowOne, quick] = ids().filter((x) => /^T\d+$/.test(x)) as [string, string];
    const s = slowNext(data);
    tapRow(slowOne);
    await flush(4);
    tapRow(quick);
    await flush(8);
    expect(openId()).toBe(quick);
    s.release();
    await flush(10);
    expect(openId()).toBe(quick);
  });

  it('the slower read is aborted when the cashier switches', async () => {
    const data = await desk();
    const [slowOne, quick] = ids().filter((x) => /^T\d+$/.test(x)) as [string, string];
    const signals: AbortSignal[] = [];
    const real = data.bill.bind(data);
    data.bill = ((ref, o) => {
      if (o?.signal !== undefined) signals.push(o.signal);
      return signals.length === 1 ? new Promise(() => undefined) : real(ref, o);
    }) as typeof data.bill;
    tapRow(slowOne);
    await flush(4);
    tapRow(quick);
    await flush(8);
    expect(signals[0]?.aborted).toBe(true);
    expect(openId()).toBe(quick);
  });

  it('a read of the open bill that lands after a switch never puts the earlier bill back', async () => {
    const data = await desk();
    const [first, second] = ids().filter((x) => /^T\d+$/.test(x)) as [string, string];
    tapRow(first);
    await flush(8);
    clock += 2_000;
    expect(openId()).toBe(first);
    // the next read (a live re-read of the open bill, as a frame triggers) is slow; then the cashier opens another bill
    const s = slowNext(data);
    live();
    await burstOver();
    await flush(4);
    tapRow(second);
    await flush(8);
    expect(openId()).toBe(second);
    s.release();
    await flush(10);
    expect(openId()).toBe(second);
    expect($('.dk-bh .dk-id')?.textContent).toBe(second);
  });
});

// ⚠️ 00 v1.16 §8.7 CR-3 / CR-8 (QA14-11 MAJOR): the cashier who took the cash sees the done screen and the change to
// give from the pay's own answer — never "paid this at" for their own pay.
describe('[00 v1.16 CR-3, CR-8; QA14-11] the pay answer drives the done screen', () => {
  /** the hub applies the close but its answer is lost; the same command resent gets the stored answer (M19) */
  function loseCloseAnswer(data: Awaited<ReturnType<typeof desk>>) {
    const real = data.closeSplit.bind(data);
    const sent: unknown[] = [];
    let stored: Awaited<ReturnType<typeof real>> | null = null;
    data.closeSplit = (async (x) => {
      sent.push(x);
      if (stored !== null) return stored;
      stored = await real(x);
      return { ok: false, error: { kind: 'network' } };
    }) as typeof data.closeSplit;
    return sent;
  }
  async function payCashWithChange(id: string) {
    tapRow(id);
    await flush(8);
    clock += 700; // past the 600 ms key lock
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true })));
    await flush(6);
    m!.click($$('.tk-notes button')[1]!);
    await flush(4);
    m!.click($('.dk-paid'));
    await flush(12);
  }

  it('the close answer is lost: Try again → the done screen with the change, the same close once more, one payment', async () => {
    const data = await desk();
    const sent = loseCloseAnswer(data);
    const [id] = ids().filter((x) => /^T\d+$/.test(x)) as [string];
    await payCashWithChange(id);
    expect($('.dk-done')).toBeNull();
    expect(document.body.textContent).toContain('Try again');
    m!.click($('.dk-paid'));
    await flush(12);
    expect($('.dk-done')).not.toBeNull();
    expect($('.dk-done__change')).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/paid this at/);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(data.sent().filter((x) => x.type === 'AddPayment')).toHaveLength(1);
  });

  it('the close answer is lost, then a live read says the bill is paid: the done screen with the change, never "paid this at"', async () => {
    const data = await desk();
    loseCloseAnswer(data);
    const [id] = ids().filter((x) => /^T\d+$/.test(x)) as [string];
    await payCashWithChange(id);
    clock += 5_000;
    live();
    await burstOver();
    await flush(14);
    expect(document.body.textContent).not.toMatch(/paid this at/);
    expect($('.dk-done')).not.toBeNull();
    expect($('.dk-done__change')).not.toBeNull();
    expect(data.sent().filter((x) => x.type === 'AddPayment')).toHaveLength(1);
  });
});

// ⚠️ 00 v1.16 §8.7 CR-3 / CR-8 (lane-05 net-flake): one commit's frames come as a burst (a close: three frames within
// ~2 ms) — the open bill is read ONCE per burst, so a lost pay is finished with ONE resent close, never one per frame.
describe('[00 v1.16 CR-3, CR-8] one re-read of the open bill per burst of live frames', () => {
  function countReads(data: Awaited<ReturnType<typeof desk>>) {
    const real = data.bill.bind(data);
    const reads: unknown[] = [];
    data.bill = ((ref, o) => {
      reads.push(ref);
      return real(ref, o);
    }) as typeof data.bill;
    return reads;
  }

  it('three frames in a burst: one bill read', async () => {
    const data = await desk();
    const [id] = ids().filter((x) => /^T\d+$/.test(x)) as [string];
    tapRow(id);
    await flush(8);
    const reads = countReads(data);
    live();
    live();
    live();
    await burstOver();
    await flush(8);
    expect(reads).toHaveLength(1);
    expect(openId()).toBe(id);
  });

  it('a frame after the burst is read again', async () => {
    const data = await desk();
    const [id] = ids().filter((x) => /^T\d+$/.test(x)) as [string];
    tapRow(id);
    await flush(8);
    const reads = countReads(data);
    live();
    live();
    await burstOver();
    await flush(8);
    live();
    await burstOver();
    await flush(8);
    expect(reads).toHaveLength(2);
  });

  it('a burst landing after a switch never puts the earlier bill back', async () => {
    await desk();
    const [first, second] = ids().filter((x) => /^T\d+$/.test(x)) as [string, string];
    tapRow(first);
    await flush(8);
    live();
    live();
    tapRow(second);
    await flush(8);
    await burstOver();
    await flush(8);
    expect(openId()).toBe(second);
    expect($('.dk-bh .dk-id')?.textContent).toBe(second);
  });

  it("a lost close answer, then the close's three frames: the close is resent once", async () => {
    const data = await desk();
    const real = data.closeSplit.bind(data);
    const sent: unknown[] = [];
    let stored: Awaited<ReturnType<typeof real>> | null = null;
    data.closeSplit = (async (x) => {
      sent.push(x);
      if (stored !== null) return stored;
      stored = await real(x);
      return { ok: false, error: { kind: 'network' } };
    }) as typeof data.closeSplit;
    const [id] = ids().filter((x) => /^T\d+$/.test(x)) as [string];
    tapRow(id);
    await flush(8);
    clock += 700; // past the 600 ms key lock
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true })));
    await flush(6);
    m!.click($$('.tk-notes button')[1]!);
    await flush(4);
    m!.click($('.dk-paid'));
    await flush(12);
    expect(document.body.textContent).toContain('Try again');
    clock += 5_000;
    live();
    live();
    live();
    await burstOver();
    await flush(14);
    expect($('.dk-done')).not.toBeNull();
    expect($('.dk-done__change')).not.toBeNull();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(data.sent().filter((x) => x.type === 'AddPayment')).toHaveLength(1);
  });
});
