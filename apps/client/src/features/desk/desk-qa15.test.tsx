import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';
import { createDeskKeys } from './keymap';

// ⚠️ 05 v1.0.73 QA15 (lead 2026-12-08, docs/reviews/00-qa15.md, owner = DESK): the desk rows.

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
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const all = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const key = (k: string) => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })));

// QA15-1 BLOCKER: the done screen's auto "Next bill" never wins over the cashier
describe('[05 v1.0.73 QA15-1] the done screen: typing a search and Enter opens the search result, never Next bill', () => {
  it('keymap: on the done screen a letter / digit types into the search; Enter with text = open the search; Enter alone = next', () => {
    const k = createDeskKeys();
    const c = { phase: 'paid' as const, billOpenedAt: null };
    expect(k.feed('T', 0, c)).toEqual([{ kind: 'search_type', ch: 'T' }]);
    expect(k.feed('8', 10, c)).toEqual([{ kind: 'search_type', ch: '8' }]);
    expect(k.feed('Enter', 20, { ...c, search: true })).toEqual([{ kind: 'search_open' }]);
    expect(k.feed('Enter', 30, c)).toEqual([{ kind: 'next' }]);
    expect(k.feed('Escape', 40, c)).toEqual([{ kind: 'search_clear' }]);
    expect(k.feed('Backspace', 50, { ...c, search: true })).toEqual([{ kind: 'search_back' }]);
  });

  for (const esc of [true, false]) {
    it(`Paid T7 (exact cash) →${esc ? ' Esc →' : ''} "/" → "T3" → Enter → T3 opens (never the next bill), also after the 3 s`, async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
      try {
        const data = createFixtureDesk({ scenario: 'normal', now: clock });
        m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
        await flush(8);
        m.click(all('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7')!);
        await flush(6);
        clock += 700;
        key('/');
        await flush(6);
        m.click(all('.tk-notes button')[0]!);
        await flush(4);
        m.click($('.dk-paid')!);
        await flush(12);
        expect($('.dk-done')).not.toBeNull();
        const tick = async (ms: number) => {
          for (let i = 0; i < ms / 500; i += 1) {
            clock += 500;
            await act(async () => void vi.advanceTimersByTime(500));
          }
          await flush(4);
        };
        await tick(500);
        if (esc) key('Escape');
        for (const k of ['/', 'T', '3']) key(k);
        await flush(4);
        expect(($('.dk-rail input') as HTMLInputElement | null)?.value).toBe('T3');
        await tick(4_000);
        expect($('.dk-done')).not.toBeNull(); // the typing stopped the jump
        key('Enter');
        await flush(12);
        expect($('.dk-done')).toBeNull();
        expect($('.dk-bill h1')?.textContent).toBe('Table 3');
      } finally {
        vi.useRealTimers();
      }
    });
  }

  it('Paid T7; Enter with nothing typed still goes to the next bill', async () => {
    const data = createFixtureDesk({ scenario: 'normal', now: clock });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    m.click(all('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7')!);
    await flush(6);
    clock += 700;
    key('/');
    await flush(6);
    m.click(all('.tk-notes button')[0]!);
    await flush(4);
    m.click($('.dk-paid')!);
    await flush(12);
    expect($('.dk-done')).not.toBeNull();
    key('Enter');
    await flush(12);
    expect($('.dk-done')).toBeNull();
    expect($('.dk-bill h1')?.textContent).not.toBe('Table 7');
  });
});

// QA15-8 MINOR: the header's shift line follows a shift opened now (it said "No shift open" until another screen)
describe('[05 v1.0.73 QA15-8] the header follows a shift opened now', () => {
  it('no shift → Open shift → the desk reads the shift again and hands it to the header (onShiftRead), the open shift last', async () => {
    const data = createFixtureDesk({ scenario: 'no_shift', now: clock });
    const seen: string[] = [];
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" onShiftRead={(r) => seen.push(r.ok ? 'open' : 'none')} />);
    await flush(8);
    expect(seen.at(-1)).toBe('none');
    data.setScenario('normal');
    m.click(m.button('Open shift with'));
    await flush(10);
    expect(seen.at(-1)).toBe('open');
  });
});

// QA15-9 MINOR: the desk tells the display the method a part was paid by (one method only)
describe('[05 v1.0.73 QA15-9] the paid part\'s one method', () => {
  it('paidModeIn: one method in → its id; two methods or none → null', async () => {
    const { paidModeIn } = await import('./DeskScreen');
    const r = (payments: Array<{ mode_id: string; direction: 'in' | 'out' }>) => ({ ok: true as const, data: { splits: [{ split_no: 1, payments }] } }) as never;
    expect(paidModeIn(r([{ mode_id: 'cash', direction: 'in' }, { mode_id: 'cash', direction: 'in' }]), 1)).toBe('cash');
    expect(paidModeIn(r([{ mode_id: 'cash', direction: 'in' }, { mode_id: 'card', direction: 'in' }]), 1)).toBeNull();
    expect(paidModeIn(r([]), 1)).toBeNull();
  });
});
