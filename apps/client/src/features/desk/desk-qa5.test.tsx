import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import type { FixtureScenario } from './testing/desk-fake';
import { createFlowsFixture, type FlowsFixtureDesk, type FlowsScenario } from './testing/flows-fake';
import { createDeskKeys } from './keymap';
import { burstOver } from './testing/live-burst';

// ⚠️ 05 v1.0.55 QA5 (docs/reviews/05-desk-qa5.md; lead triage binding): the desk side of QA round 5 on the flows
// fixture, each test replaying QA's steps. The two-counter steps run on the real hub too (e2e 05-desk-qa5-*).

const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT
const PKT = 5 * 3_600_000;

let m: Mounted;
let clock = NOW;
let live: (() => void) | null = null;
beforeEach(() => {
  m = mount();
  clock = NOW;
  live = null;
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

async function desk(o: { scenario?: FixtureScenario; flows?: FlowsScenario } = {}, over: Partial<DeskScreenProps> = {}): Promise<FlowsFixtureDesk> {
  const data = createFlowsFixture({ scenario: o.scenario ?? 'normal', now: clock, flows: o.flows ?? 'none' });
  m.render(
    <DeskScreen
      data={data}
      flows={data}
      online
      dayOpen
      now={() => clock}
      utcOffsetMs={PKT}
      drawerName="Counter 1"
      subscribeLive={(cb) => {
        live = cb;
        return () => undefined;
      }}
      {...over}
    />,
  );
  await flush(8);
  return data;
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const txt = (sel: string) => $(sel)?.textContent ?? '';
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
  await flush(6);
};
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(6);
  clock += 700; // past the 600 ms key lock
};
const tap = async (label: string, within = '') => {
  const b = $$(`${within} button`).find((x) => (x.textContent ?? '').includes(label));
  if (b === undefined) throw new Error(`no button "${label}"`);
  m.click(b);
  await flush(8);
};
const ALI = (at: number) => ({ device_id: 'dev-counter2', device_name: 'Counter 2', staff_name: 'Ali', since: at, last_seen: at });

describe('[05 v1.0.55 QA5-5 R5-5, QA5-31 R5-31] the take-over state ends with the hold; no Paid on a frozen counter', () => {
  it('QA T7: taken over by Ali, Ali\'s hold idles out (no heartbeat 60 s, no frame) → this counter un-freezes by the clock, not on a pay screen', async () => {
    const fx = await desk();
    await open('T7');
    await press('/');
    fx.setHold('bill-seat-T7', ALI(clock));
    act(() => live?.());
    await burstOver();
    await flush(10);
    expect($('[data-hold="taken"]')).not.toBeNull();
    // R5-31: no Paid at all while frozen
    expect($('.dk-paid')).toBeNull();
    expect($('[data-paid]')).toBeNull();
    // the hold idles out: 61 s later nobody refreshed it (the hub reads it as gone; no frame comes)
    clock += 61_000;
    m.render(<DeskScreen data={fx} flows={fx} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" subscribeLive={(cb) => ((live = cb), () => undefined)} />);
    await flush(8);
    expect($('[data-hold]')).toBeNull();
    expect($('.dk-bill[data-frozen]')).toBeNull();
    expect($('.tk-notes')).toBeNull();
    expect($('.dk-pay .dk-method')).not.toBeNull();
  });

  it('a stale take-over never comes back: Ali lets go, later Sana on Counter 3 takes payment → "Counter 3 (Sana) is taking payment", never "Taken over by Ali"', async () => {
    const fx = await desk();
    await open('T7');
    await press('/');
    fx.setHold('bill-seat-T7', ALI(clock));
    act(() => live?.());
    await burstOver();
    await flush(10);
    fx.setHold('bill-seat-T7', null);
    act(() => live?.());
    await burstOver();
    await flush(10);
    fx.setHold('bill-seat-T7', { device_id: 'dev-counter3', device_name: 'Counter 3', staff_name: 'Sana', since: clock, last_seen: clock });
    act(() => live?.());
    await burstOver();
    await flush(10);
    expect($('[data-hold="taken"]')).toBeNull();
    expect(txt('[data-hold="other"]')).toContain('Counter 3 (Sana) is taking payment');
  });
});

describe('[05 v1.0.55 QA5-6 R5-6] a split is ONE hold until Paid or the holder leaves', () => {
  it('T7 split 3: Person 1 paid → no StopPaying, the hold keeps its heartbeat between the people; leaving the bill ends it', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
    try {
      const fx = await desk();
      await open('T7');
      await press('S');
      await tap('3', '.dk-chips');
      m.click($('[data-split-go]'));
      await flush(10);
      await press('/');
      await tap('Exact', '.tk-notes');
      await press('Enter');
      await flush(12);
      expect($$('.dk-pay .dk-person').map((p) => p.querySelector('small')!.textContent)[0]).toBe('paid · Cash');
      expect(fx.sent().filter((x) => x.type === 'StopPaying')).toEqual([]);
      // 20 s later (a key now and then: the cashier is there) the heartbeat still goes
      const beats = () => fx.sent().filter((x) => x.type === 'StartPaying').length;
      const before = beats();
      for (let i = 0; i < 21; i += 1) {
        clock += 1_000;
        if (i % 10 === 0) await press('Shift');
        await act(async () => void vi.advanceTimersByTime(1_000));
      }
      expect(beats()).toBeGreaterThan(before);
      expect(fx.sent().filter((x) => x.type === 'StopPaying')).toEqual([]);
      // the holder leaves the bill → the hold ends
      await open('T9');
      expect(fx.sent().filter((x) => x.type === 'StopPaying').map((x) => x.payload)).toEqual([{ bill_id: 'bill-seat-T7' }]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('[05 v1.0.55 QA5-8 R5-8] a discount / void waiting: no payment starts; the reason shows before any amount', () => {
  it('QA Family 2 (discount waiting): the methods and "Part cash, part card" are off, the reason is on the screen; "/" opens no amount entry', async () => {
    const fx = await desk();
    await open('F2');
    expect(txt('.dk-pay')).toContain('Can’t close yet: discount waiting for a manager');
    expect($$('.dk-pay .dk-method').every((b) => b.getAttribute('aria-disabled') === 'true' || (b as HTMLButtonElement).disabled)).toBe(true);
    const mixed = $$('.dk-pay button').find((b) => (b.textContent ?? '').includes('Part cash, part card'))!;
    expect(mixed.getAttribute('aria-disabled') === 'true' || (mixed as HTMLButtonElement).disabled).toBe(true);
    for (const k of ['/', '*', '-']) await press(k);
    expect($('.tk-notes')).toBeNull();
    expect($('.dk-ref')).toBeNull();
    expect(fx.sent().filter((x) => x.type === 'StartPaying' || x.type === 'AddPayment')).toEqual([]);
  });
});

describe('[05 v1.0.55 QA5-11 R5-11, QA5-32 R5-32] nothing moves under the finger; no "Pick the bank" before any action', () => {
  it('the pay panel\'s message slot is there with and without a message (the keypad never moves)', async () => {
    await desk();
    await open('T7');
    await press('*');
    expect($$('[data-msgslot]')).toHaveLength(1);
    expect($('[data-msgslot] .tk-banner')).toBeNull();
    await press('Enter'); // no code yet: Paid refuses with a message in the same slot
    expect($$('[data-msgslot]')).toHaveLength(1);
  });
});

describe('[05 v1.0.55 QA5-34 R5-34] Esc leaves the pay screen', () => {
  it('card → Esc → "How are they paying?"; StopPaying ends the hold', async () => {
    const fx = await desk();
    await open('T7');
    await press('*');
    expect($('.dk-ref')).not.toBeNull();
    await press('Escape');
    expect($('.dk-ref')).toBeNull();
    expect(txt('.dk-q')).toBe('How are they paying?');
    expect(fx.sent().filter((x) => x.type === 'StopPaying').map((x) => x.payload)).toEqual([{ bill_id: 'bill-seat-T7' }]);
  });
  it('the keys: Esc on cash / card / wallet is "pay_back"', () => {
    const keys = createDeskKeys();
    for (const phase of ['cash', 'card', 'qr'] as const) expect(keys.feed('Escape', 10_000, { phase, billOpenedAt: null, search: false } as never)).toEqual([{ kind: 'pay_back' }]);
  });
});

describe('[05 v1.0.55 QA5-41 R5-41] code / reference boxes refuse anything outside letters and digits — never trimmed silently', () => {
  it('QA: scanner junk ]C1POSB<>&"\';9x into the card code → "Only letters and digits", the code is never C1POSB, Paid waits; Backspace to empty clears it', async () => {
    const fx = await desk();
    await open('T7');
    await press('*');
    for (const k of ']C1POSB<>&"\';9x') await press(k);
    expect(txt('.dk-pay')).toContain('Only letters and digits');
    expect(txt('[data-code]')).not.toBe('C1POSB');
    await press('Enter');
    expect(fx.sent().filter((x) => x.type === 'AddPayment')).toEqual([]);
    expect($('[data-paid]')!.getAttribute('aria-disabled')).toBe('true');
    for (let i = 0; i < 4; i += 1) await press('Backspace');
    expect(txt('.dk-pay')).not.toContain('Only letters and digits');
    for (const k of 'QA1234') await press(k);
    expect(txt('[data-code]')).toBe('QA1234');
  });
  it('the wallet reference refuses a dash or a space the same way', () => {
    const keys = createDeskKeys();
    expect(keys.feed('-', 10_000, { phase: 'qr', billOpenedAt: null, search: false } as never)).toEqual([{ kind: 'ref_junk' }]);
    expect(keys.feed(' ', 10_000, { phase: 'qr', billOpenedAt: null, search: false } as never)).toEqual([{ kind: 'ref_junk' }]);
    expect(keys.feed('&', 10_000, { phase: 'qr', billOpenedAt: null, search: false } as never)).toEqual([{ kind: 'ref_junk' }]);
    expect(keys.feed('a', 10_000, { phase: 'qr', billOpenedAt: null, search: false } as never)).toEqual([{ kind: 'ref_char', ch: 'a' }]);
  });
});
