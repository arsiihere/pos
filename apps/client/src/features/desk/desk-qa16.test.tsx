import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';
import { createFlowsFixture } from './testing/flows-fake';

// ⚠️ 05 v1.0.74 QA16 (lead 2026-12-08, docs/reviews/00-qa16.md, owner = DESK): the desk rows.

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

async function desk(over: Partial<DeskScreenProps> = {}) {
  const data = createFixtureDesk({ now: NOW });
  m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" {...over} />);
  await flush(8);
  return data;
}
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
const ali = (at: number) => ({ device_id: 'dev-counter2', device_name: 'Counter 2', staff_name: 'Ali', since: at, last_seen: at });
type Fixture = ReturnType<typeof createFixtureDesk>;
const rowsOf = (data: Fixture) => [...data.internals().bills.values()].map((b) => ({ bill_id: b.bill_id, id: data.internals().rowOf(b).identifier }));

/** pays T7 in cash with change due (the done screen waits for Enter) */
async function payT7() {
  await open('T7');
  await press('/');
  for (const k of '10000') await press(k);
  await press('Enter');
  await flush(10);
  expect($('.dk-done__hero')).not.toBeNull();
}

// QA16-6 MAJOR (owner clarification): the AUTOMATIC pick skips a bill another counter is paying; by hand it still opens
describe('[05 v1.0.74 QA16-6] Next bill never lands on a bill another counter is paying', () => {
  it('T4+T5 is being paid at Counter 2 → Next bill skips it, Enter opens a free bill; by hand T4+T5 still opens with the notice', async () => {
    const data = await desk();
    data.setHold(rowsOf(data).find((r) => r.id === 'T4+T5')!.bill_id, ali(NOW));
    await payT7();
    expect($('[data-next]')!.textContent).toContain('Next bill:');
    expect($('[data-next]')!.textContent).not.toContain('T4+T5');
    await press('Enter');
    await flush(10);
    expect($('.dk-done')).toBeNull();
    expect($('.dk-bill')).not.toBeNull();
    expect($('.dk-bill[data-frozen]'), 'never the bill Counter 2 is paying').toBeNull();
    // opening it by hand still works, with "Counter 2 (Ali) is taking payment"
    await open('T4+T5');
    expect($('[data-hold="other"]')!.textContent).toContain('Counter 2 (Ali) is taking payment');
  });

  it('every waiting bill is being paid elsewhere → "All waiting bills are open at another counter", no Next bill; Enter opens nothing', async () => {
    const data = await desk();
    for (const r of rowsOf(data)) if (r.id !== 'T7') data.setHold(r.bill_id, ali(NOW));
    await payT7();
    expect($('[data-next]')).toBeNull();
    expect($('[data-next-none]')!.textContent).toBe('All waiting bills are open at another counter');
    await press('Enter');
    await flush(10);
    expect($('.dk-bill[data-frozen]')).toBeNull();
    expect(m.container.textContent).toContain('All waiting bills are open at another counter');
  });

  it('[NIT] a token reads "Next bill: Token N", never "#N"', async () => {
    const data = createFixtureDesk({ now: NOW });
    // Token 50 asked to pay (as the hub lists a token waiting at the counter); every other waiting bill held elsewhere
    for (const b of data.internals().bills.values()) {
      const id = data.internals().rowOf(b).identifier;
      // as the hub names a token: "#50"
      if (id === '50') Object.assign(b, { asked_at: NOW - 60_000, seed: { ...b.seed, id: '#50' } });
      else if (id !== 'T7') data.setHold(b.bill_id, ali(NOW));
    }
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await payT7();
    const label = $('[data-next]')?.textContent ?? '';
    expect(label).toMatch(/Next bill: Token \d+/);
    expect(label).not.toContain('#');
  });
});

// QA16-22 MINOR: takeaway tokens were listed under "STILL EATING · NO BILL ASKED"
describe('[05 v1.0.74 QA16-22] a takeaway token not asked yet is never under "Still eating · no bill asked"', () => {
  // ⚠️ 05 v1.0.90 QA25-10 (lead ruling): the token is To pay ("Waiting to pay", marked "Pay later · being made") — never
  // under "Still eating"; the "Takeaway · being made" heading is gone
  it('the token sits under "Waiting to pay", marked "Pay later · being made"; the tables still eating under "Still eating"', async () => {
    const data = createFixtureDesk({ now: NOW });
    for (const b of data.internals().bills.values()) if (data.internals().rowOf(b).identifier === '50') b.asked_at = null;
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    // the rail in reading order: each row under the heading before it
    const under = new Map<string, string>();
    let head = '';
    for (const el of $$('.tk-sec, .dk-row')) {
      if (el.classList.contains('tk-sec')) head = el.textContent ?? '';
      else under.set(el.querySelector('.dk-id')?.textContent ?? '', head);
    }
    expect(under.get('50')).toMatch(/^Waiting to pay/);
    expect($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === '50')!.textContent).toContain('Pay later · being made');
    for (const [id, h] of under) if (/Still eating/.test(h)) expect(id, `${id} under Still eating`).toMatch(/^(T|F)/);
  });
});

// QA16-10 MAJOR (QA12-14): T13's free Gulab Jamun — More › "Undo a free item" was disabled with no reason
describe('[05 v1.0.74 QA16-10] Undo a free item works (or says exactly why not)', () => {
  const withFree = () => {
    const data = createFlowsFixture({ scenario: 'normal', now: NOW, flows: 'none' });
    const t7 = [...data.internals().bills.values()].find((b) => data.internals().rowOf(b).identifier === 'T7')!;
    t7.lines[3] = [2, 'Raita', 240, 'comp'];
    return { data, line: `${t7.bill_id}-l3` };
  };
  const more = async () => {
    m.click(m.button('More', $('.dk-acts')!));
    await flush(4);
  };
  const pick = (text: string) => m.click([...m.container.querySelectorAll<HTMLElement>('[data-comp-undo] button')].find((b) => b.textContent === text));

  it('a manager: More › Undo a free item → the line, a reason → Charge it again → RemoveComp sent, the line charged again, a toast', async () => {
    const { data, line } = withFree();
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    await more();
    const btn = $('[data-more-comp]')!;
    expect(btn.getAttribute('aria-disabled')).toBeNull();
    m.click(btn);
    await flush(4);
    expect($('[data-comp-undo] [data-comp-line]')!.textContent).toBe('2 × Raita');
    pick('Comped by mistake');
    await flush(2);
    pick('Charge it again');
    await flush(10);
    expect(data.sent().filter((x) => x.type === 'RemoveComp')).toEqual([{ type: 'RemoveComp', payload: { order_item_id: line, reason_code: 'comped_by_mistake' } }]);
    expect($('[data-comp-undo]')).toBeNull();
    expect(m.container.textContent).toContain('Raita is charged again');
    expect($('.dk-bill')!.textContent).not.toContain('Free');
  });

  it('the hub says no → the sheet says why, in words (never a silent nothing)', async () => {
    const { data } = withFree();
    data.removeComp = async () => ({ ok: false, error: { kind: 'api', status: 403, code: 'PERMISSION_DENIED', details: { permission: 'remove-comp' } } }) as never;
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    await more();
    m.click($('[data-more-comp]'));
    await flush(4);
    pick('Wrong line');
    await flush(2);
    pick('Charge it again');
    await flush(10);
    expect($('[data-comp-undo] [data-comp-err]')!.textContent).not.toBe('');
  });
});

// QA16-12 MINOR: "Your requests waiting" read "— · Discount · Sana" — the discount request never named its bill
describe('[05 v1.0.74 QA16-12] a discount request names its bill in my waiting requests', () => {
  it('T7: Discount Rs 300 asked → "T7 · Discount · Sana"', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: NOW, flows: 'none' });
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    m.click(m.button('Discount', $('.dk-acts')!));
    await flush(4);
    const input = $('.tk-sheet .dk-in input') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '300');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush(4);
    m.click(m.button('Regular customer', $('.tk-sheet .dk-reasons')!));
    await flush(2);
    m.click($('[data-disc-ask]')!);
    await flush(12);
    expect($('[data-mine]')!.textContent).toMatch(/(T7|Table 7) · Discount · /);
  });
});

// QA16-19 MINOR: Token 1 clicked, then "/" 1500 Enter at once — nothing happened (the keys came before the bill loaded)
describe('[05 v1.0.74 QA16-19] keys typed right after opening a bill are kept', () => {
  it('T7 clicked; "/" 10000 Enter typed while it loads → once it is open the keys run in order: paid, the change shown', async () => {
    const data = createFixtureDesk({ now: NOW });
    const real = data.bill.bind(data);
    let release: () => void = () => undefined;
    let slow = true;
    data.bill = (ref, o) => (slow ? ((slow = false), new Promise((res) => (release = () => void real(ref, o).then(res)))) : real(ref, o));
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7'));
    await flush(2);
    for (const k of ['/', '1', '0', '0', '0', '0', 'Enter']) await press(k);
    expect($('.dk-done__hero')).toBeNull();
    release();
    await flush(8);
    clock += 700; // the 600 ms lock passes
    await new Promise((r) => setTimeout(r, 650));
    await flush(30);
    expect($('.dk-done__hero'), 'the kept keys paid the bill').not.toBeNull();
    expect(data.sent().filter((x) => x.type === 'AddPayment')).toHaveLength(1);
  });

  it('an aborted open frees the keys again (Esc / close never leaves the keyboard dead)', async () => {
    const data = createFixtureDesk({ now: NOW });
    const real = data.bill.bind(data);
    let calls = 0;
    data.bill = (ref, o) => (++calls === 1 ? new Promise(() => undefined) : real(ref, o));
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7'));
    await flush(2);
    await open('T4+T5'); // a newer open wins; its keys are free once it loads and the lock passes
    await press('/');
    expect($('.dk-pay')?.textContent ?? '').toContain('Customer gave');
  });
});

// QA16-20 MINOR: Counter 1's Open shift button shows an "Enter" hint, but Enter did nothing
describe('[05 v1.0.74 QA16-20] Enter opens the shift', () => {
  it('no shift: Enter (also with a chip just tapped) → OpenShift with the starting cash shown', async () => {
    const data = createFixtureDesk({ scenario: 'no_shift', now: NOW });
    const opens: number[] = [];
    data.openShift = async (x) => (opens.push(x.float_minor), { ok: true, data: { shift_id: 's', opened_at: NOW } });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    const chip = m.button('Rs 10,000', $('.dk-chips')!);
    m.click(chip);
    chip.focus();
    await flush(2);
    await press('Enter');
    await flush(8);
    expect(opens).toEqual([1_000_000]);
  });
});

// QA16 NIT: the own-PIN field rendered as a grey bar — you couldn't see how many digits were typed
describe('[05 v1.0.74 QA16 NIT] the own-PIN field shows one dot per digit', () => {
  it('give with own PIN: 4 digits typed → "●●●●"; the PIN itself is never shown', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: NOW, flows: 'none' });
    m.render(<DeskScreen data={data} flows={data} discountRight="give_pin" online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    m.click(m.button('Discount', $('.dk-acts')!));
    await flush(4);
    const pin = $('[data-disc-pin]') as HTMLInputElement;
    expect(pin.type).toBe('password');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(pin, '4821');
      pin.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush(2);
    expect($('[data-pin-dots]')!.textContent).toBe('●●●●');
    expect(m.container.textContent).not.toContain('4821');
  });
});

// QA16-16 MINOR (QA14-24): "Family" + Enter with Family 1 and Family 2 waiting — the lead ruling: only a single match
// opens; two → nothing opens, the list shows both, the text stays
describe('[05 v1.0.74 QA16-16] two matches + Enter → nothing opens, the list shows both', () => {
  it('"Family" with Family 1 and Family 2 → no bill opens; both rows listed', async () => {
    const data = createFixtureDesk({ now: NOW });
    const bills = [...data.internals().bills.values()];
    bills[0]!.seed = { ...bills[0]!.seed, id: 'Family 1' };
    bills[1]!.seed = { ...bills[1]!.seed, id: 'Family 2' };
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    for (const k of 'Family') await press(k);
    await press('Enter');
    await flush(8);
    expect($('.dk-row.is-sel'), 'no bill opens').toBeNull();
    expect(($('[data-q]') as HTMLInputElement).value).toBe('Family');
    expect($$('.dk-list .dk-row .dk-id').map((x) => x.textContent)).toEqual(expect.arrayContaining(['Family 1', 'Family 2']));
  });
});
