import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import type { FixtureScenario } from './testing/desk-fake';
import { createFlowsFixture, type FlowsFixtureDesk, type FlowsScenario } from './testing/flows-fake';
import { money } from './format';
import { money as staffMoney } from '../staff/orders/money';
import { amountText, titleText } from '../alerts/labels';
import { DROP_CHIPS } from './flows/Petty';

// ⚠️ 05 v1.0.55 QA5 (docs/reviews/05-desk-qa5.md; lead triage binding): the lists, the drop and the outage on the
// desk's flows fixture — R5-19, R5-20, R5-21, R5-22, R5-35, R5-37, R5-38, R5-46.

const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT
const PKT = 5 * 3_600_000;

let m: Mounted;
let clock = NOW;
beforeEach(() => {
  m = mount();
  clock = NOW;
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

async function desk(o: { scenario?: FixtureScenario; flows?: FlowsScenario } = {}, over: Partial<DeskScreenProps> = {}): Promise<FlowsFixtureDesk> {
  const data = createFlowsFixture({ scenario: o.scenario ?? 'normal', now: clock, flows: o.flows ?? 'none' });
  m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" subscribeLive={() => () => undefined} {...over} />);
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
  clock += 700;
};
const tap = async (label: string, within = '') => {
  const b = $$(`${within} button`).find((x) => (x.textContent ?? '').includes(label));
  if (b === undefined) throw new Error(`no button "${label}"`);
  m.click(b);
  await flush(8);
};
const typeIn = async (el: HTMLInputElement | null, value: string) => {
  if (el === null) throw new Error('no input');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush(4);
};

describe('[05 v1.0.55 QA5-35 R5-35, QA5-37 R5-37] the drop in the rail; the dialog closes within 1 s of the yes', () => {
  it('QA: Cash to safe Rs 20,000 → the rail says "Cash to safe · Rs 20,000", never "Petty cash · Sana"; approved → the sheet goes at the next second', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
    try {
      const fx = await desk({ scenario: 'drop_prompt' });
      await tap('Cash drop', '.tk-banner');
      await tap('Rs 20,000', '.tk-sheet .dk-chips');
      await typeIn($$('.tk-sheet .dk-in input')[1] as HTMLInputElement, 'B-12');
      await tap('Drop Rs 20,000', '.tk-sheet__f');
      expect(txt('[data-mine]')).toContain('Cash to safe · Rs 20,000');
      expect(txt('[data-mine]')).not.toContain('Petty cash');
      expect($('.tk-sheet')).not.toBeNull();
      fx.approve();
      clock += 1_000;
      await act(async () => void vi.advanceTimersByTime(1_000));
      await flush(10);
      expect($('.tk-sheet')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('[05 v1.0.55 QA5-22 R5-22; ⚠️ 05 v1.0.57 P10 R6-13 lead ruling] the drop: fixed quick amounts (never the drawer); the approver sees the bag number', () => {
  it('quick amounts Rs 5,000 / 10,000 / 20,000, whatever the drawer (blind count: never capped to it)', () => {
    expect(DROP_CHIPS).toEqual([500_000, 1_000_000, 2_000_000]);
  });
  it('the approver\'s card: "Cash to safe · Rs 16,791 · drawer has Rs 16,791 · Bag B-12"', () => {
    const card = { kind_label_key: 'alert.petty_cash.card', table_code: null, point_code: null, requester_name: 'Sana', device_name: null, details: { amount: 1_679_100, reason: 'drop', expected_minor: 1_679_100, identifier: 'B-12' } };
    const row = { alert_id: 'A', kind: 'petty_cash', family: 'action', step: 0, escalation: false, set: 'recipient', for_staff_id: null, lock: { ...card, details: undefined }, card, raised_at: NOW } as never;
    expect(titleText(row)).toContain('Bag B-12');
  });
});

describe('[05 v1.0.55 QA5-46 R5-46] one way to write negative money', () => {
  it('"−Rs 2,969" from the desk, the staff screens and the alert cards — never "Rs -2,969" or "-Rs 2,969"', () => {
    expect(money(-296_900)).toBe('−Rs 2,969');
    expect(staffMoney(-296_900)).toBe('−Rs 2,969');
    expect(amountText(-296_900)).toBe('−Rs 2,969');
    expect(amountText(296_900)).toBe('Rs 2,969');
  });
});

describe('[05 v1.0.55 QA5-19 R5-19, QA5-20 R5-20, QA5-21 R5-21] the lists and the search', () => {
  it('QA: "Family 2" on the Paid tab finds the open bill under "To pay" (never "Nothing matches")', async () => {
    await desk({ flows: 'paid_today' });
    await tap('Paid · my shift', '.dk-seg');
    await typeIn($('.dk-rail input[data-q]') as HTMLInputElement, 'Family 2');
    await flush(10);
    expect(txt('.dk-list')).not.toContain('Nothing matches');
    expect(txt('.dk-list')).toContain('To pay');
    expect(txt('.dk-list')).toContain('Family 2');
  });
  it('the Paid list header is the tab\'s name', async () => {
    await desk({ flows: 'paid_today' });
    await tap('Paid · my shift', '.dk-seg');
    expect(txt('.dk-list .tk-sec')).toMatch(/^Paid · my shift/);
  });
  it('Enter opens the top hit and the cursor leaves the search ("/5000" never goes into it)', async () => {
    await desk();
    const box = $('.dk-rail input[data-q]') as HTMLInputElement;
    box.focus();
    await typeIn(box, 'T7');
    act(() => void box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await flush(10);
    expect(document.activeElement).not.toBe(box);
    expect(txt('.dk-bh .dk-id')).toBe('T7');
  });
});

describe('[05 v1.0.55 QA5-38 R5-38] during an outage: "Hub offline", never "To pay Rs 0"', () => {
  it('the cash panel open, the hub goes → the amount reads Hub offline', async () => {
    const fx = await desk();
    await open('T7');
    await press('/');
    m.render(<DeskScreen data={fx} flows={fx} online={false} dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" subscribeLive={() => () => undefined} />);
    await flush(8);
    expect($('[data-due-offline]')).not.toBeNull();
    expect(txt('.dk-pay')).not.toMatch(/To pay\s*Rs 0\b/);
    expect(txt('.dk-pay')).toContain('Hub offline');
    // ⚠️ 05 v1.0.76 QA17 NIT 26: once, never "Hub offline ⌁ Hub offline"
    expect(txt('[data-due-offline]').match(/Hub offline/g)).toHaveLength(1);
    expect(txt('[data-due-offline]')).toContain('To pay');
  });
});
