import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';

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
  it('T4 + T5 (part paid by card): "Left: Rs … cash or Rs … card", before and after a method is picked; no minus row', async () => {
    const data = createFixtureDesk({ now: NOW });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T4+T5');
    const bill = await data.bill({ seating_id: 'seat-T4T5' });
    if (!bill.ok) throw new Error('bill');
    const at = (mode: string) => bill.data.totals_by_mode.find((x) => x.mode_id === mode)!.total_minor!;
    const want = `Left: ${rs(at('cash'))} cash or ${rs(at('card'))} card`;
    expect(at('cash')).not.toBe(at('card'));
    const left = () => $('[data-left]')?.textContent ?? null;
    expect(left()).toBe(want);
    for (const key of ['/', '*']) {
      await press(key);
      expect(left(), key).toBe(want);
      // the paid part is told, never subtracted from a total at another rate
      expect($('.dk-tot__r--minus'), key).toBeNull();
    }
  });

  it('an unpaid bill shows no "Left" line', async () => {
    const data = createFixtureDesk({ now: NOW });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    await press('/');
    expect($('[data-left]')).toBeNull();
  });
});
