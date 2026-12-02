import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen } from './DeskScreen';
import { createFlowsFixture } from './testing/flows-fake';

// ⚠️ 05 v1.0.58 QA6 screens lane (docs/reviews/05-desk-qa6.md; lead triage binding): the desk side of QA round 6 on the
// flows fixture. The two-counter steps run on the real hub (e2e 05-desk-qa6-screens).

const NOW = Date.UTC(2026, 10, 28, 9, 4);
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

async function desk(): Promise<void> {
  const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
  m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
  await flush(8);
}
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const txt = (sel: string) => m.container.querySelector<HTMLElement>(sel)?.textContent ?? '';
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
  await flush(6);
};
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(6);
  clock += 700; // past the 600 ms key lock
};

describe('[05 v1.0.58 QA6-33 R6-33] a typed card code survives the desk being mounted again', () => {
  it('typed QA1234 on T7, the desk mounts again (the hub restarted) → Card on T7 shows QA1234 and says to check it', async () => {
    await desk();
    await open('T7');
    await press('*');
    for (const k of 'QA1234') await press(k);
    expect(txt('[data-code]')).toBe('QA1234');
    m.unmount();
    m = mount();
    await desk();
    await open('T7');
    await press('*');
    expect(txt('[data-code]')).toBe('QA1234');
    expect(txt('.dk-pay')).toContain('type the code again');
  });
});
