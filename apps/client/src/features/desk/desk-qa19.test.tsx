import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';

// ⚠️ 05 v1.0.80 QA19 (docs/reviews/00-qa19.md, lead rulings 10 Dec 2026), the counter's desk rows.

const NOW = Date.UTC(2026, 10, 28, 9, 4);
const PKT = 5 * 3_600_000;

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

// QA19-24 (NIT): Counter 1, after the last bill — the done panel said "opens in 1 s, or press Enter" with no bill to open.
describe('[05 v1.0.80 QA19-24] the last bill paid: nothing says a next bill opens', () => {
  for (const lang of ['en', 'ur'] as const)
    it(`no "opens in … s, or press Enter" / "Enter for the next one" and no Next bill when none is waiting (${lang})`, async () => {
      setLanguage(lang);
      const data = await desk();
      await open('T7');
      // the last bill on the counter: every other one was paid meanwhile
      const bills = data.internals().bills;
      for (const [k, b] of [...bills.entries()]) if (data.internals().rowOf(b).identifier !== 'T7') bills.delete(k);
      await press('/');
      for (const k of '6624') await press(k); // the exact amount: no change to wait for
      await press('Enter');
      await flush(10);
      expect($('.dk-done__hero'), 'paid').not.toBeNull();
      expect($('[data-next]'), 'no Next bill').toBeNull();
      const text = $('.dk-done')!.textContent ?? '';
      expect(text).not.toMatch(/opens in|press Enter|Enter for the next|سیکنڈ میں کھلے گا|Enter دبائیں|اگلے کے لیے/);
    });
});
