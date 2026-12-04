import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';
import { createManagerFixture } from './testing/manager-fake';
import { ManagerHome } from './manager/ManagerHome';

// 05 v1.0.49 QC-1 – QC-5 (desk part): the DESK QA round 2 follow-up (owner 2026-11-30, after #585)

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
const rs = (minor: number) => `Rs ${Math.round(minor / 100).toLocaleString('en-US')}`;

describe('[05 v1.0.49 QC-1, R2-15] a part-paid bill says what is left by each method, labelled — never a bare sum', () => {
  it('T4 + T5 (part paid by card): "Left: Rs … cash or Rs … card" before a method is picked; after it, the hub summary for that method', async () => {
    const data = createFixtureDesk({ now: NOW });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T4+T5');
    const bill = await data.bill({ seating_id: 'seat-T4T5' });
    if (!bill.ok) throw new Error('bill');
    const at = (mode: string) => bill.data.totals_by_mode.find((x) => x.mode_id === mode)!.total_minor!;
    expect(at('cash')).not.toBe(at('card'));
    // ⚠️ 05 v1.0.57 P3 (R6-5, R6-26; supersedes QC-1's per-method list): before a method is picked, Left in ONE method —
    // cash, the summary's — and "Already paid" with its minus
    expect($('[data-left]')).toBeNull();
    const before = $$('.dk-tot__r').map((r) => r.textContent ?? '');
    expect(before.at(-1)).toBe(`Left: cash${rs(at('cash'))}`);
    expect(before.find((r) => r.startsWith('Already paid'))).toMatch(/^Already paid−Rs /);
    // ⚠️ 05 v1.0.54 QA5-3 (R5-3, QA5 T4 + T5 "Left: card Rs 1,763; lines = 1,668, the cash tax line missing"): once a
    // method is picked the footer is the hub's summary for it — the paid part at its own rate, the rest at the picked
    // one; Total (its rows add up) − Already paid = Left by that method, the hub's due at it
    const amount = (t: string) => {
      const x = /(−)?Rs ([\d,]+)$/.exec(t);
      return x === null ? 0 : (x[1] === '−' ? -1 : 1) * Number(x[2]!.replace(/,/g, ''));
    };
    for (const [key, mode, word] of [['/', 'cash', 'cash'], ['*', 'card', 'card']] as const) {
      // ⚠️ 05 v1.0.61 QA8-7 (R8-7): "Customer gave" has the keys in cash — Esc leaves it before another method's key
      if (key === '*') await press('Escape');
      await press(key);
      expect($('[data-left]'), key).toBeNull();
      const rows = $$('.dk-tot__r').map((r) => r.textContent ?? '');
      const ti = rows.findIndex((r) => r.startsWith('Total'));
      expect(rows.slice(0, ti).reduce((a, r) => a + amount(r), 0), key).toBe(amount(rows[ti]!));
      expect(rows.at(-1), key).toBe(`Left: ${word}${rs(at(mode))}`);
      expect(amount(rows[ti]!) + amount(rows[ti + 1]!), key).toBe(amount(rows.at(-1)!));
    }
  });

  it('an unpaid bill shows no "Left" line (QC-1)', async () => {
    const data = createFixtureDesk({ now: NOW });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    await press('/');
    expect($('[data-left]')).toBeNull();
  });
});

// ⚠️ 05 v1.0.50 S1 (replaces QC-3 "Manager tools → Card machines: Release a stuck machine"): card machines are not a
// product concept — Manager tools has no Card machines card and no Release.
describe('[05 v1.0.50 S1] Manager tools: no Card machines card, no Release', () => {
  const ALL = { today: true, trail: true, shifts: true, days: true, verify: true, audit: true, devices: false, test: false, close: true };
  it('[05 v1.0.50 S1] Manager home lists no card machine and offers no Release', async () => {
    const data = createManagerFixture();
    m.render(<ManagerHome data={data} online now={() => NOW} utcOffsetMs={PKT} requests={[]} can={ALL} dayOpen="open" onNavigate={() => undefined} />);
    await flush(10);
    expect($('[data-machines]')).toBeNull();
    expect($('[data-machine]')).toBeNull();
    expect(m.container.textContent).not.toContain('Card machines');
    expect($$('button').some((x) => x.textContent === 'Release')).toBe(false);
  });
});
