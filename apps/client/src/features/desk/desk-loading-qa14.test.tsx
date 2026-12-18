import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { DeskScreen } from './DeskScreen';
import { PhoneToVerify } from './devices/PhoneToVerify';
import { createFixtureDesk } from './testing/desk-fake';
import { createVerifyFake } from './testing/devices-fake';

// ⚠️ 00 v1.16 §8.7 CR-9 (QA14-16): a figure not read yet shows "—", never "Rs 0" or "0".

const NOW = Date.UTC(2026, 11, 8, 7, 0);
const PKT = 5 * 3_600_000;
let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});
const $ = (sel: string) => document.querySelector<HTMLElement>(sel);

describe('[00 v1.16 CR-9; QA14-16] loading shows "—"', () => {
  it('the desk rail: "Still to pay" is "—" while the bills are loading, the hub\'s sum once they are read', async () => {
    const data = createFixtureDesk({ scenario: 'normal', now: NOW });
    const real = data.openBills.bind(data);
    let release: () => void = () => undefined;
    data.openBills = () => new Promise((resolve) => (release = () => void real().then(resolve)));
    m = mount();
    m.render(<DeskScreen data={data} online dayOpen now={() => NOW} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    const due = () => [...document.querySelectorAll<HTMLElement>('.dk-take > div')].at(-1)!.textContent ?? '';
    expect(due()).toBe('Still to pay—');
    release();
    await flush(8);
    expect(due()).toMatch(/^Still to payRs [1-9]/);
  });

  it('the phone To verify: the header says "—" while the list is loading, never "0 to verify · Rs 0"', async () => {
    const api = createVerifyFake();
    const real = api.toVerify.bind(api);
    let release: () => void = () => undefined;
    api.toVerify = (o) => new Promise((resolve) => (release = () => void real(o).then(resolve)));
    m = mount();
    m.render(<PhoneToVerify api={api} online utcOffsetMs={PKT} onInbox={() => undefined} toast={() => undefined} />);
    await flush(6);
    expect($('.ph-top2 small')!.textContent).toBe('—');
    release();
    await flush(6);
    expect($('.ph-top2 small')!.textContent).toBe('3 to verify · Rs 8,420');
  });
});
