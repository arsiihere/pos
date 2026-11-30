import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import { createFixtureDesk, type FixtureOptions, type FixtureScenario } from './testing/desk-fake';

// 05 v1.0.48 QB-1 – QB-17 (desk part): the hostile Chrome QA round 2 findings on the cash desk
// (docs/reviews/05-desk-qa2.md), each test the report's steps on the desk's test fakes.

const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT
const PKT = 5 * 3_600_000;

let m: Mounted;
let clock = NOW;
beforeEach(() => {
  m = mount();
  clock = NOW;
  try {
    localStorage.clear();
  } catch {
    /* no storage */
  }
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

async function desk(scenario: FixtureScenario = 'normal', over: Partial<DeskScreenProps> = {}, fx: FixtureOptions = {}) {
  const data = createFixtureDesk({ scenario, now: NOW, ...fx });
  m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" {...over} />);
  await flush(8);
  return data;
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const press = async (key: string, target: EventTarget = window) => {
  act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await flush(6);
};
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(6);
  clock += 700; // past the 600 ms key lock
};
/** a person typing into a real input: each key goes to the focused field (keydown on it, then its value changes) */
const typeInto = async (el: HTMLInputElement, text: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  for (const ch of text) {
    act(() => {
      const ev = new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true });
      el.dispatchEvent(ev);
      if (!ev.defaultPrevented) {
        set.call(el, el.value + ch);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await flush(2);
  }
};
const adds = (data: ReturnType<typeof createFixtureDesk>) => data.sent().filter((x) => x.type === 'AddPayment').map((x) => x.payload as Record<string, unknown>);

describe('[05 v1.0.48 QB-5, R2-4] the search box is a real focused input', () => {
  it('type 11 in search → T11, not "Customer gave Rs 11"; "/" typed in it is text', async () => {
    await desk();
    await open('T7');
    await press('/');
    expect($('.dk-method.is-sel')!.textContent).toContain('Cash');
    const box = $('input[data-q]') as HTMLInputElement;
    expect(box).not.toBeNull();
    m.click(box.closest('.tk-search'));
    expect(document.activeElement).toBe(box);
    await typeInto(box, '11');
    expect(box.value).toBe('11');
    expect($('.tk-tendered')!.textContent).toContain('Rs 0');
    expect($$('.dk-list .dk-row .dk-id').map((x) => x.textContent)).toEqual(['T11']);
    await typeInto(box, '/');
    expect(box.value).toBe('11/');
    expect($('.dk-method.is-sel')!.textContent).toContain('Cash');
    // Enter in the field opens the top hit
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      set.call(box, '11');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush(2);
    act(() => void box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await flush(8);
    expect($('.dk-bh h1')!.textContent).toBe('Table 11');
    expect(box.value).toBe('');
  });

  it('Esc in the field clears it and gives the keys back to the desk', async () => {
    await desk();
    const box = $('input[data-q]') as HTMLInputElement;
    box.focus();
    await typeInto(box, 'T9');
    act(() => void box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await flush(4);
    expect(box.value).toBe('');
    expect(document.activeElement).not.toBe(box);
  });
});
