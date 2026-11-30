import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { createManagerFixture } from '../testing/manager-fake';
import type { ManagerData } from '../data/manager-types';
import { ManagerHome } from './ManagerHome';

// 05 v1.0.50 (DESK QA round 3, docs/reviews/05-desk-qa3.md): the manager phone and Manager tools — each test replays
// QA's steps (rows QD-1, QD-8, QD-9, QD-10, QD-12, QD-13; rulings R3-Q1, R3-Q4, R3-Q5).

const PKT = 5 * 3_600_000;
const NOW = Date.UTC(2026, 10, 30, 17, 21); // 10:21 PM PKT
const ALL = { today: true, trail: true, shifts: true, days: true, verify: true, audit: true, devices: false, test: false, close: true };

let m: Mounted;
beforeEach(() => {
  m = mount();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
export function typeInto(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('[05 v1.0.50 QD-1, R3-1, R3-Q1 (1)] Manager tools → Card machines → Release asks to confirm with a reason', () => {
  const held = { bill_ref: { bill_id: 'B-T7' }, identifier: 'T7', device_name: 'Counter 2', by_staff_name: 'Ali', since: NOW - 3 * 60_000 };
  function managerData() {
    const data: ManagerData & { calls: unknown[] } = createManagerFixture();
    let lock: typeof held | null = held;
    const released: unknown[] = [];
    data.cardMachines = async () => ({ ok: true, data: [{ machine_id: 'm-c2', name: 'Counter 2 machine', held: lock }] });
    data.releaseCardMachine = vi.fn(async (ref, why) => {
      released.push({ ref, why });
      lock = null;
      return { ok: true as const, data: {} };
    });
    return { data, released };
  }
  async function home(data: ManagerData) {
    m.render(<ManagerHome data={data} online now={() => NOW} utcOffsetMs={PKT} requests={[]} can={ALL} dayOpen="open" onNavigate={() => undefined} release />);
    await flush(10);
  }

  it('C2 puts T7 on its machine → phone taps Release: nothing is sent yet; a confirm asks why (counter dead / customer left / wrong machine / other)', async () => {
    const { data, released } = managerData();
    await home(data);
    m.click(m.button('Release', $('[data-machine="m-c2"]')!));
    await flush(4);
    expect(released).toEqual([]); // one tap never releases (QA: one tap, no confirm)
    const dlg = $('[data-release]')!;
    expect(dlg).not.toBeNull();
    expect(dlg.querySelector('h2')!.textContent).toBe('Release Counter 2 machine?');
    expect(dlg.textContent).toContain('T7 · Counter 2 · Ali');
    expect($$('[data-release] .dk-reasons button').map((b) => b.textContent)).toEqual(['The counter is dead', 'The customer left', 'Wrong machine picked', 'Other']);
    // no reason → the Release button is off
    const go = m.button('Release', dlg);
    expect(go.getAttribute('aria-disabled')).toBe('true');
    m.click(go);
    await flush(2);
    expect(released).toEqual([]);
    m.click(m.button('The counter is dead', dlg));
    m.click(m.button('Release', dlg));
    await flush(10);
    expect(released).toEqual([{ ref: { bill_id: 'B-T7' }, why: { reason_code: 'counter_dead' } }]);
    expect($('[data-release]')).toBeNull();
    expect($('[data-machine="m-c2"]')!.textContent).toContain('Free');
  });

  it('"Other" needs a note; the note is sent with the reason; Cancel sends nothing', async () => {
    const { data, released } = managerData();
    await home(data);
    m.click(m.button('Release', $('[data-machine="m-c2"]')!));
    await flush(4);
    m.click(m.button('Cancel', $('[data-release]')!));
    await flush(2);
    expect($('[data-release]')).toBeNull();
    expect(released).toEqual([]);
    m.click(m.button('Release', $('[data-machine="m-c2"]')!));
    await flush(4);
    const dlg = $('[data-release]')!;
    m.click(m.button('Other', dlg));
    expect(m.button('Write why first', dlg).getAttribute('aria-disabled')).toBe('true');
    typeInto(dlg.querySelector('input')!, 'card reader froze');
    m.click(m.button('Release', dlg));
    await flush(10);
    expect(released).toEqual([{ ref: { bill_id: 'B-T7' }, why: { reason_code: 'other', note: 'card reader froze' } }]);
  });
});
