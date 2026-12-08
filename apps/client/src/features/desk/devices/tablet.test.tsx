import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { DeskScreen } from '../DeskScreen';
import { createFixtureDesk, type FixtureScenario } from '../testing/desk-fake';

// 05 v1.0.43 DU-26 (frames TabletDesk, TabletPayAtTable; CHANGES D-17): the tablet desk — rail 430 px + bill, no pay
// column, no dock / takings strip; "How are they paying? · cash / card" under the bill; paying at the table is the
// bill + a full pay column (no rail), keypad hidden: "Customer gave" is a number field, so the tablet keyboard pops.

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

async function tablet(scenario: FixtureScenario = 'normal') {
  const data = createFixtureDesk({ scenario, now: NOW });
  m.render(<DeskScreen data={data} online={scenario !== 'offline'} dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" tablet />);
  await flush(8);
  return data;
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(6);
  clock += 700;
};
const gave = async (text: string) => {
  const input = $('.tk-tendered input')!;
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush(4);
};

describe('[05 v1.0.43 DU-26] TabletDesk: rail + bill, pay as a bar', () => {
  it('the tablet root, the rail, no pay column before a bill', async () => {
    await tablet();
    expect($('.dk-root--tablet')).not.toBeNull();
    expect($('.dk-rail')).not.toBeNull();
    expect($('.dk-idle')).not.toBeNull();
    expect($('.dk-pay')).toBeNull();
  });

  it('a picked bill: bill with its actions and the bar "How are they paying? · Rs 6,624 / Rs 5,996"', async () => {
    await tablet();
    await open('T7');
    expect($('.dk-rail')).not.toBeNull();
    expect($('.dk-pay')).toBeNull();
    expect($$('.dk-bill .dk-acts button').length).toBe(4);
    const bar = $('.dk-bill .dk-u4-bar .tk-btn--ok')!;
    expect(bar.textContent).toBe('How are they paying? · Rs 6,624 / Rs 5,996');
    expect(bar.classList.contains('tk-btn--xl')).toBe(true);
    expect(bar.classList.contains('tk-btn--block')).toBe(true);
  });

  it('offline: the bar is off (money actions off, nothing queued)', async () => {
    await tablet('offline');
    await open('T7');
    expect($('.dk-u4-bar .tk-btn--ok')!.getAttribute('aria-disabled')).toBe('true');
    m.click($('.dk-u4-bar .tk-btn--ok'));
    await flush(4);
    expect($('.dk-pay')).toBeNull();
  });
});

describe('[05 v1.0.43 DU-26] TabletPayAtTable: bill + a full pay column, keypad hidden', () => {
  it('the bar opens the pay column in place of the rail; Back returns to the rail', async () => {
    await tablet();
    await open('T7');
    m.click($('.dk-u4-bar .tk-btn--ok'));
    await flush(4);
    expect($('.dk-rail')).toBeNull();
    expect($('.dk-pay')).not.toBeNull();
    expect($$('.dk-method').length).toBe(3);
    m.click(m.button('Back', $('.dk-bill')!));
    await flush(4);
    expect($('.dk-rail')).not.toBeNull();
    expect($('.dk-pay')).toBeNull();
  });

  it('cash at the table: no keypad, "Customer gave" is a number field; 10,000 → change Rs 3,376; Paid', async () => {
    await tablet();
    await open('T7');
    m.click($('.dk-u4-bar .tk-btn--ok'));
    await flush(4);
    m.click($$('.dk-method')[0]);
    await flush(4);
    expect($('.dk-rail')).toBeNull();
    expect($('.tk-keypad')).toBeNull();
    const input = $('.tk-tendered input') as HTMLInputElement;
    expect(input.inputMode).toBe('numeric');
    expect(input.getAttribute('dir')).toBe('ltr');
    await gave('10000');
    expect(input.value).toBe('Rs 10,000');
    expect($('.tk-change .money')!.textContent).toBe('Rs 3,376');
    m.click($('.dk-paid'));
    await flush(10);
    expect($('.dk-done__hero')!.textContent).toContain('Paid · Rs 6,624 · Cash');
    expect($('.dk-done__change .money')!.textContent).toBe('Rs 3,376');
    expect($('.dk-rail')).toBeNull();
  });

  it('typing in the field stays in the field (the desk keys do not take it)', async () => {
    await tablet();
    await open('T7');
    m.click($('.dk-u4-bar .tk-btn--ok'));
    await flush(4);
    m.click($$('.dk-method')[0]);
    await flush(4);
    const input = $('.tk-tendered input')!;
    const ev = new KeyboardEvent('keydown', { key: '5', bubbles: true, cancelable: true });
    act(() => void input.dispatchEvent(ev));
    await flush(2);
    expect(ev.defaultPrevented).toBe(false);
  });

  it('Urdu: the bar and the field in Urdu, money left-to-right', async () => {
    setLanguage('ur');
    await tablet();
    await open('T7');
    expect($('.dk-u4-bar .tk-btn--ok')!.textContent).toContain('گاہک کیسے ادا کر رہا ہے؟');
    m.click($('.dk-u4-bar .tk-btn--ok'));
    await flush(4);
    m.click($$('.dk-method')[0]);
    await flush(4);
    expect($('.tk-tendered')!.textContent).toContain('گاہک نے دیے');
  });
});
