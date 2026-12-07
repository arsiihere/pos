import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { DeskScreen } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';

// ⚠️ 05 v1.0.71 (QA round 13, docs/reviews/00-qa13.md "Lead rulings (binding)", desk lane): the desk's QA13 rules.

const NOW = Date.UTC(2026, 11, 8, 7, 0);
let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});
const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
let clock = NOW;
async function desk() {
  clock = NOW;
  const data = createFixtureDesk({ scenario: 'normal', now: NOW });
  m = mount();
  m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" />);
  await flush(8);
  return data;
}
const ids = () => $$('.dk-row .dk-id').map((x) => x.textContent ?? '');
async function openRow(id: string) {
  m!.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(8);
  clock += 2_000; // past the 600 ms key lock (D-6)
}
async function typeSearch(text: string) {
  const input = $('input[data-q]') as HTMLInputElement;
  act(() => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush(4);
  return input;
}
/** the open bill's row on the rail (the selected one) */
const openId = () => $('.dk-row.is-sel .dk-id')?.textContent ?? $('.dk-row[aria-current] .dk-id')?.textContent ?? '';

describe('[05 v1.0.71 QA13-10 MAJOR] Enter opens the exact match even while another bill is open', () => {
  it('a bill open, an exact table search + Enter → that bill opens (the open one\'s hold ends as with any switch)', async () => {
    await desk();
    const [first, second] = ids().filter((x) => /^T\d+$/.test(x)) as [string, string];
    await openRow(first);
    expect(openId()).toBe(first);
    const input = await typeSearch(second);
    m!.key(input, 'Enter');
    await flush(10);
    expect(openId()).toBe(second);
  });

  it('the open never ends in silence: a bill read that fails says "Could not open T… · check the connection"', async () => {
    const data = await desk();
    const [first, second] = ids().filter((x) => /^T\d+$/.test(x)) as [string, string];
    await openRow(first);
    const real = data.bill.bind(data);
    data.bill = async (ref) => (JSON.stringify(ref).length > 0 ? { ok: false, error: { kind: 'network' } } : real(ref)) as Awaited<ReturnType<typeof real>>;
    const input = await typeSearch(second);
    m!.key(input, 'Enter');
    await flush(10);
    expect(document.body.textContent).toContain(`Could not open ${second} · check the connection and press Enter again`);
  });

  it('…also with Cash picked on the open bill', async () => {
    await desk();
    const [first, second] = ids().filter((x) => /^T\d+$/.test(x)) as [string, string];
    await openRow(first);
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true })));
    await flush(6);
    const input = await typeSearch(second);
    m!.key(input, 'Enter');
    await flush(10);
    expect(openId()).toBe(second);
  });
});
