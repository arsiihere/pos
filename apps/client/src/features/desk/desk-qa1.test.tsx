import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import { createFixtureDesk, type FixtureOptions, type FixtureScenario } from './testing/desk-fake';
import { createFlowsFixture, type FlowsScenario } from './testing/flows-fake';

// 05 v1.0.47 QA-20 – QA-29 (desk part): the hostile Chrome QA round 1 findings on the cash desk
// (docs/reviews/05-desk-qa1.md), each test the report's steps on the PHASE 1 fixture adapter.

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
  act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
  await flush(6);
};
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(6);
  clock += 700; // past the 600 ms key lock
};
const adds = (data: ReturnType<typeof createFixtureDesk>) => data.sent().filter((x) => x.type === 'AddPayment').map((x) => x.payload as Record<string, unknown>);

describe('[05 v1.0.47 QA-20, F1] a card payment sends the device’s card machine', () => {
  it('one machine on the branch: AddPayment carries its card_machine_id, no picker', async () => {
    const data = await desk('normal', {}, { cardMachines: [{ machine_id: 'm-c1', name: 'Counter 1 machine' }] });
    await open('T7');
    await press('*');
    expect($('.dk-machines')).toBeNull();
    for (const k of 'QA1234') await press(k);
    await press('Enter');
    await flush(10);
    expect(adds(data)).toHaveLength(1);
    expect(adds(data)[0]).toMatchObject({ mode_id: 'card', card_machine_id: 'm-c1', reference: 'QA1234' });
    expect($('.dk-done')).not.toBeNull();
  });

  it('more than one machine: the picker is on screen before Paid; Paid waits for a pick; the pick is sent and kept for this device', async () => {
    const machines = [
      { machine_id: 'm-c1', name: 'Counter 1 machine' },
      { machine_id: 'm-c2', name: 'Counter 2 machine' },
    ];
    const data = await desk('normal', {}, { cardMachines: machines });
    await open('T7');
    await press('*');
    expect($$('.dk-machines button').map((b) => b.textContent)).toEqual(['Counter 1 machine', 'Counter 2 machine']);
    expect($('.dk-machines')!.textContent).toContain('Pick the card machine');
    for (const k of 'QA1234') await press(k);
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    await press('Enter');
    expect(adds(data)).toHaveLength(0);
    m.click($$('.dk-machines button')[1]);
    await flush(4);
    expect($('.dk-machines button.is-sel')!.textContent).toBe('Counter 2 machine');
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBeNull();
    await press('Enter');
    await flush(10);
    expect(adds(data)[0]).toMatchObject({ card_machine_id: 'm-c2' });
    // the next card bill on this device: the machine it picked is already picked
    clock += 700;
    await press('Enter');
    await flush(8);
    await open('T9');
    await press('*');
    expect($('.dk-machines button.is-sel')!.textContent).toBe('Counter 2 machine');
  });

  it('a hub refusal "pick the card machine" never names a picker that is not on screen: the desk reads the machines again and shows it', async () => {
    const machines = [
      { machine_id: 'm-c1', name: 'Counter 1 machine' },
      { machine_id: 'm-c2', name: 'Counter 2 machine' },
    ];
    const data = createFixtureDesk({ now: NOW, cardMachines: machines });
    // the desk read the list before the owner set up the machines: none known, so it sends none
    let reads = 0;
    const real = data.cardMachines.bind(data);
    data.cardMachines = async () => (reads++ === 0 ? { ok: true, data: [] } : real());
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    await press('*');
    for (const k of 'QA1234') await press(k);
    await press('Enter');
    await flush(10);
    expect(adds(data)[0]!['card_machine_id']).toBeUndefined();
    expect($('.dk-machines')).not.toBeNull();
    expect($('.dk-pay')!.textContent).toContain('Pick the card machine');
    m.click($$('.dk-machines button')[0]);
    await flush(4);
    await press('Enter');
    await flush(10);
    expect(adds(data)[1]).toMatchObject({ card_machine_id: 'm-c1' });
    expect($('.dk-done')).not.toBeNull();
  });
});

async function flowsDesk(flows: FlowsScenario, over: Partial<DeskScreenProps> = {}) {
  const data = createFlowsFixture({ scenario: 'normal', now: clock, flows });
  m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" {...over} />);
  await flush(8);
  return data;
}

describe('[05 v1.0.47 QA-2, F37] a reopened bill whose due is Rs 0 closes with CloseSplit', () => {
  it('return given back → reopen → due Rs 0 → Cash → Exact → Paid closes it; no AddPayment of 0', async () => {
    const data = await flowsDesk('returned_reopened');
    await open('T7');
    expect($('.dk-bh__m')!.textContent).toContain('Reopened');
    await press('/');
    expect($('.dk-due .money')!.textContent).toBe('Rs 0');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    m.click($('.dk-paid'));
    await flush(12);
    expect(data.sent().filter((x) => x.type === 'AddPayment')).toEqual([]);
    expect(data.sent().filter((x) => x.type === 'CloseSplit').map((x) => x.payload)).toEqual([{ bill_ref: { bill_id: 'bill-seat-T7' }, split_no: 1, expected_total_minor: 494_200 }]);
    expect($('.dk-pay .tk-banner--danger')).toBeNull();
    expect($('.dk-done__hero')!.textContent).toContain('Paid · Rs 0');
    expect($$('.dk-row .dk-id').map((x) => x.textContent)).not.toContain('T7');
  });
});
