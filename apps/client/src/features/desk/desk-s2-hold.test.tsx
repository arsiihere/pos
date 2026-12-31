import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage, t } from '../../i18n';
import { DeskScreen, LIVE_BURST_MS, type DeskScreenProps } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';
import { burstOver } from './testing/live-burst';

// ⚠️ 05 v1.0.50 S2 (owner 2026-11-30, DESK simplify: one bill, one counter) and S3 on the desk's test fakes: the
// hold starts when the cashier starts paying (never on a view), beats every 20 s, ends on leaving; another counter's
// hold freezes the bill here with "I'll take it"; a take-over freezes the old counter live; the paid / changed bill
// follows the hub live; Esc keeps the Paid screen.

const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT
const PKT = 5 * 3_600_000;
const T7 = 'bill-seat-T7';

let m: Mounted;
let clock = NOW;
beforeEach(() => {
  m = mount();
  clock = NOW;
});
afterEach(() => {
  vi.useRealTimers();
  m.unmount();
  setLanguage('en');
});

async function desk(over: Partial<DeskScreenProps> = {}) {
  const data = createFixtureDesk({ now: NOW });
  m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" {...over} />);
  await flush(8);
  return data;
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await flush(6);
};
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(6);
  clock += 700; // past the 600 ms key lock
};
const types = (data: ReturnType<typeof createFixtureDesk>) => data.sent().map((x) => x.type);
// ⚠️ 05 v1.0.61 QA8-11: a hold lives 10 s after its last heartbeat — a long-held bill has a recent `last_seen`
const ali = (since: number, last_seen = since) => ({ device_id: 'dev-counter2', device_name: 'Counter 2', staff_name: 'Ali', since, last_seen });

describe('[05 v1.0.50 S2] the desk starts, beats and ends the hold', () => {
  it('[05 v1.0.50 S2] view-only never holds: opening and reading a bill sends no StartPaying', async () => {
    const data = await desk();
    await open('T7');
    await open('T9');
    expect(types(data)).toEqual([]);
  });

  it('[05 v1.0.50 S2] Cash starts paying (StartPaying with the bill ref); leaving for another bill ends it (StopPaying)', async () => {
    const data = await desk();
    await open('T7');
    await press('/');
    expect(data.sent()[0]).toEqual({ type: 'StartPaying', payload: { bill_ref: { bill_id: T7 } } });
    await open('T9');
    expect(data.sent().filter((x) => x.type === 'StopPaying').map((x) => x.payload)).toEqual([{ bill_id: T7 }]);
  });

  // ⚠️ 05 v1.0.58 QA6-28 (R6-28): the heartbeat every 3 s (was 20 s), on the page clock
  it('[05 v1.0.58 QA6-28] the heartbeat: StartPaying again every 3 s while the pay panel is open', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
    const data = await desk();
    await open('T7');
    await press('/');
    expect(types(data).filter((x) => x === 'StartPaying')).toHaveLength(1);
    clock += 3_000;
    await act(async () => void vi.advanceTimersByTime(1_000));
    await flush(6);
    expect(data.sent().filter((x) => x.type === 'StartPaying').at(-1)!.payload).toEqual({ bill_ref: { bill_id: T7 } });
    expect(types(data).filter((x) => x === 'StartPaying')).toHaveLength(2);
  });
});

// ⚠️ 05 v1.0.61 QA8-11 (lead 2026-12-04 check): the 10 s TTL means "no heartbeat for 10 s" (tab closed, network gone);
// the 60 s idle rule (no key or tap while the page is open) is separate — a cashier counting notes keeps the hold
describe('[05 v1.0.61 QA8-11] a cashier counting cash without touching keeps the hold', () => {
  const tickFor = async (ms: number) => {
    for (let t = 0; t < ms; t += 1_000) {
      clock += 1_000;
      await act(async () => void vi.advanceTimersByTime(1_000));
      await flush(3);
    }
  };
  // ⚠️ 05 v1.0.76 QA17-1: no idle close at 60 s — the panel asks at 3 min (desk-qa17.test.tsx)
  it('[⚠️ 05 v1.0.76 QA17-1] 30 s with no key or tap: the heartbeat keeps going every 3 s, the pay panel stays open, no StopPaying; still open at 61 s', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
    const data = await desk();
    await open('T7');
    await press('/');
    expect($('.dk-method.is-sel')).not.toBeNull();
    await tickFor(30_000);
    expect($('.dk-method.is-sel'), 'still paying after 30 s untouched').not.toBeNull();
    expect(types(data)).not.toContain('StopPaying');
    expect(types(data).filter((x) => x === 'StartPaying').length, 'a heartbeat every 3 s').toBeGreaterThanOrEqual(10);
    await tickFor(31_000);
    expect($('.dk-method.is-sel'), 'no silent idle close at 60 s').not.toBeNull();
    expect(types(data)).not.toContain('StopPaying');
  });

  // ⚠️ 05 v1.0.79 QA18-2: the panel closes 10 s after the last heartbeat the hub took (the hub's TTL stays 30 s)
  it('[⚠️ 05 v1.0.79 QA18-2: 10 s] no heartbeat answered for 10 s (network gone): the panel closes here', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
    const data = await desk();
    await open('T7');
    await press('/');
    const real = data.startPaying.bind(data);
    data.startPaying = () => new Promise(() => {}); // the network is gone: no heartbeat comes back
    await tickFor(8_000);
    expect($('.dk-method.is-sel'), 'under 10 s: still open').not.toBeNull();
    await tickFor(3_000);
    expect($('.dk-method.is-sel'), '10 s with no heartbeat: closed').toBeNull();
    data.startPaying = real;
  });
});

describe('[05 v1.0.50 S2] another counter is taking payment', () => {
  it('[05 v1.0.50 S2] C1 starts → C2 frozen + banner: dimmed bill, no pay panel or keypad, "Counter 2 (Ali) is taking payment · 0:42"; I\'ll take it → the confirm → TakeOverBill → paying here', async () => {
    const data = await desk();
    data.setHold(T7, ali(NOW - 42_000, NOW - 2_000));
    await open('T7');
    expect($('.dk-bill[data-frozen]')).not.toBeNull();
    expect($('[data-hold="other"]')!.textContent).toContain('Counter 2 (Ali) is taking payment · 0:4');
    expect($('.dk-method')).toBeNull();
    expect($('.tk-pad, .dk-pad')).toBeNull();
    // ⚠️ 05 v1.0.55 QA5-31 (R5-31): no Paid button at all on a frozen counter
    expect($('.dk-paid')).toBeNull();
    // the keys take no money either
    await press('/');
    expect(types(data)).toEqual([]);
    m.click($('[data-take-over]'));
    await flush(4);
    expect($('[data-takeover-dlg] p')!.textContent).toBe("Ali's counter has this bill open. If they already took money or a card, ask them first.");
    m.click($('[data-take-confirm]'));
    await flush(10);
    expect(data.sent().map((x) => [x.type, x.payload])).toEqual([['TakeOverBill', { bill_id: T7 }]]);
    expect($('.dk-bill[data-frozen]')).toBeNull();
    expect($('.dk-method')).not.toBeNull();
  });

  it('[05 v1.0.50 S2 · ⚠️ 05 v1.0.76 QA17-1] the hold expires 30 s after its last heartbeat (QA8-11 had 10 s): the bill unfreezes', async () => {
    const data = await desk();
    data.setHold(T7, ali(NOW - 30_000, NOW - 25_000));
    await open('T7');
    expect($('[data-hold]')).not.toBeNull();
    clock = NOW + 5_001;
    data.setNow(clock);
    await press('Escape');
    await open('T9');
    await open('T7');
    expect($('[data-hold]')).toBeNull();
    expect($('.dk-method')).not.toBeNull();
  });

  it('[05 v1.0.50 S2] C2 takes over → C1 frozen live: "Taken over by Ali at 2:04 PM. Don\'t take money for this bill.", keypad and Paid gone at once, the customer display cleared', async () => {
    let live: (() => void) | null = null;
    const data = await desk({ subscribeLive: (cb) => ((live = cb), () => undefined) });
    await open('T7');
    await press('/');
    expect(data.lastShown()).toMatchObject({ kind: 'pay' });
    data.setHold(T7, ali(NOW + 700));
    act(() => live?.());
    await burstOver();
    await flush(10);
    expect($('[data-hold="taken"]')!.textContent).toContain("Taken over by Ali at 2:04 PM. Don't take money for this bill.");
    expect($('.tk-notes')).toBeNull();
    expect($('.dk-paid')).toBeNull(); // QA5-31
    expect(data.lastShown()).toBeNull();
    await press('Enter');
    expect(types(data)).not.toContain('AddPayment');
  });

  it('[05 v1.0.50 S2 (5)] a 409 BILL_HELD_ELSEWHERE on Paid takes nothing and says who', async () => {
    const data = await desk();
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    data.setHold(T7, ali(NOW));
    m.click($('.dk-paid'));
    await flush(10);
    expect(types(data)).not.toContain('CloseSplit');
    expect(data.internals().find({ seating_id: 'seat-T7' })!.payments).toEqual([]);
    // the refusal's re-read freezes the bill here: this counter's hold went to Counter 2
    expect($('[data-hold]')!.textContent).toContain('Ali');
    expect($('.tk-notes')).toBeNull();
  });

  it('[05 v1.0.50 S2] Urdu: the banner and the take-over button', async () => {
    setLanguage('ur');
    const data = await desk();
    data.setHold(T7, ali(NOW - 5_000));
    await open('T7');
    expect($('[data-hold="other"]')!.textContent).toContain('ادائیگی لے رہا ہے');
    expect($('[data-take-over]')!.textContent).toBe('میں لے لوں گا');
  });
});

describe('[05 v1.0.50 S2 (6)] a paid or changed bill follows the hub live; Esc keeps Paid', () => {
  it('paid on another counter while the panel is open: the panel closes with the paid-elsewhere text, never a pay panel', async () => {
    let live: (() => void) | null = null;
    const data = await desk({ subscribeLive: (cb) => ((live = cb), () => undefined) });
    await open('T7');
    await press('/');
    clock += 5_000;
    data.internals().find({ seating_id: 'seat-T7' })!.closed = true;
    act(() => live?.());
    await burstOver();
    await flush(10);
    expect($('[data-paid-elsewhere]')).not.toBeNull();
    expect($('.dk-method')).toBeNull();
    expect($('.tk-notes')).toBeNull();
  });

  it('[12r QA R-57] her own rider settle closed the open bill: never the red words; "Settled with Bilal" and the bill goes', async () => {
    let live: (() => void) | null = null;
    const over = { subscribeLive: (cb: () => void) => ((live = cb), () => undefined) };
    const data = await desk(over);
    const show = async (ownSettle: DeskScreenProps['ownSettle']) => {
      m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" {...over} {...(ownSettle === undefined ? {} : { ownSettle })} />);
      await flush(8);
    };
    await open('T7');
    const bill = await data.bill({ bill_id: T7 });
    const mine = { name: 'Bilal', order_ids: [bill.ok ? bill.data.lines[0]!.order_id : ''] };
    // sent, the answer not here yet: the hub's frame comes first
    await show({ ...mine, state: 'sent' });
    clock += 5_000;
    data.internals().find({ seating_id: 'seat-T7' })!.closed = true;
    act(() => live?.());
    await burstOver();
    await flush(10);
    expect($('[data-paid-elsewhere]')).toBeNull();
    expect($('[data-own-settle]')!.textContent).toBe(t('errors.BILL_NOT_OPEN'));
    await show({ ...mine, state: 'done' });
    expect($('[data-own-settle]')).toBeNull();
    expect($('[data-paid-elsewhere]')).toBeNull();
    expect(m.container.textContent).toContain('Settled with Bilal');
    expect($('.dk-row.is-sel')).toBeNull();
  });

  it('[12r QA R-57] a live read that starts just as the bill is let go does not bring it back', async () => {
    let live: (() => void) | null = null;
    const over = { subscribeLive: (cb: () => void) => ((live = cb), () => undefined) };
    const data = await desk(over);
    const show = async (ownSettle: DeskScreenProps['ownSettle']) => {
      m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" {...over} {...(ownSettle === undefined ? {} : { ownSettle })} />);
      await flush(8);
    };
    await open('T7');
    const bill = await data.bill({ bill_id: T7 });
    const mine = { name: 'Bilal', order_ids: [bill.ok ? bill.data.lines[0]!.order_id : ''] };
    await show({ ...mine, state: 'sent' });
    clock += 5_000;
    data.internals().find({ seating_id: 'seat-T7' })!.closed = true;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => live?.()); // the hub's news: the open bill is read again LIVE_BURST_MS later …
    const openBills = data.openBills.bind(data);
    let due = true;
    data.openBills = (...a) => {
      if (due) {
        due = false;
        vi.advanceTimersByTime(LIVE_BURST_MS); // … which is now: the bill was let go, the page is not drawn again yet
      }
      return openBills(...a);
    };
    await show({ ...mine, state: 'done' });
    expect(due).toBe(false);
    vi.useRealTimers();
    await flush(10);
    expect($('[data-paid-elsewhere]')).toBeNull();
    expect($('.dk-row.is-sel')).toBeNull();
    expect(m.container.textContent).toContain('Settled with Bilal');
  });

  it('[12r QA R-92] a bill of her last settle that is opened again later stays open: "Settled with" belongs to the moment of the settle', async () => {
    const data = await desk({});
    const show = async (ownSettle: DeskScreenProps['ownSettle']) => {
      m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" ownSettle={ownSettle ?? null} />);
      await flush(8);
    };
    const bill = await data.bill({ bill_id: T7 });
    const mine = { name: 'Bilal', order_ids: [bill.ok ? bill.data.lines[0]!.order_id : ''] };
    const isOpen = () => {
      expect($('.dk-row.is-sel')).not.toBeNull();
      expect(m.container.textContent).not.toContain('Settled with Bilal');
      expect($$('.dk-method').length).toBeGreaterThan(0);
    };
    // no bill was open at the settle
    await show({ ...mine, state: 'sent' });
    await show({ ...mine, state: 'done' });
    await open('T7');
    isOpen();
    // it was open and is let go, once
    await show({ ...mine, state: 'sent' });
    await show({ ...mine, state: 'done' });
    expect(m.container.textContent).toContain('Settled with Bilal');
    expect($('.dk-row.is-sel')).toBeNull();
    clock += 10_000;
    await act(async () => void (await new Promise((done) => setTimeout(done, 5_100)))); // its words go after 5 s
    await open('T7');
    isOpen();
  }, 15_000);

  it('[12r QA R-57] a settle of other orders, or a refused one: another counter closed it, the red words stay', async () => {
    for (const ownSettle of [{ name: 'Bilal', order_ids: ['OTHER'], state: 'done' as const }, null]) {
      let live: (() => void) | null = null;
      const data = await desk({ subscribeLive: (cb) => ((live = cb), () => undefined), ownSettle });
      await open('T7');
      clock += 5_000;
      data.internals().find({ seating_id: 'seat-T7' })!.closed = true;
      act(() => live?.());
      await burstOver();
      await flush(10);
      expect($('[data-paid-elsewhere]')).not.toBeNull();
      m.unmount();
      m = mount();
    }
  });

  it('Esc on the Paid screen stops the next-bill auto-open', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
    await desk();
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    m.click($('.dk-paid'));
    await flush(12);
    expect($('.dk-done')).not.toBeNull();
    await press('Escape');
    await act(async () => void vi.advanceTimersByTime(5_000));
    await flush(6);
    expect($('.dk-done')).not.toBeNull();
  });
});
