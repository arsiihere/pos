import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { DeskScreen, type DeskScreenProps } from '../DeskScreen';
import type { FixtureScenario } from '../data/fixture';
import { createFlowsFixture, type FlowsFixtureDesk, type FlowsScenario } from '../data/flows-fixture';

// lane U2 — 05 v1.0.42 DU-4, DU-15 – DU-19, DU-27 – DU-29: every state the flows frames draw (CHANGES §4 rows Split,
// Discount + approval, Paid today / reopen / give back, Mixed / card code, Petty / drawer, Return, Advances), on the
// PHASE 1 flows fixture (frames' data: 2:04 PM, Sana on the drawer, T7 Bilal Rs 6,624 / 5,996), English and Urdu.

const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT
const PKT = 5 * 3_600_000;

let m: Mounted;
let clock = NOW;
let live: (() => void) | null = null;
beforeEach(() => {
  m = mount();
  clock = NOW;
  live = null;
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

async function desk(o: { scenario?: FixtureScenario; flows?: FlowsScenario; now?: number } = {}, over: Partial<DeskScreenProps> = {}): Promise<FlowsFixtureDesk> {
  if (o.now !== undefined) clock = o.now;
  const data = createFlowsFixture({ scenario: o.scenario ?? 'normal', now: clock, flows: o.flows ?? 'none' });
  m.render(
    <DeskScreen
      data={data}
      flows={data}
      online
      dayOpen
      now={() => clock}
      utcOffsetMs={PKT}
      drawerName="Counter 1"
      subscribeLive={(cb) => {
        live = cb;
        return () => undefined;
      }}
      {...over}
    />,
  );
  await flush(8);
  return data;
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const txt = (sel: string) => $(sel)?.textContent ?? '';
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
  await flush(6);
};
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(6);
  clock += 700; // past the 600 ms key lock
};
const btn = (label: string, within = '') => {
  const b = $$(`${within} button`).find((x) => (x.textContent ?? '').includes(label));
  if (b === undefined) throw new Error(`no button "${label}"`);
  return b;
};
const tap = async (label: string, within = '') => {
  m.click(btn(label, within));
  await flush(8);
};
const type = async (el: HTMLInputElement | null, value: string) => {
  if (el === null) throw new Error('no input');
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush(4);
};
/** a live bill frame (the manager answered on their phone) */
const frame = async () => {
  act(() => live?.());
  await flush(10);
};

describe('[05 v1.0.42 DU-15] split (SplitSheet, SplitItems, SplitPay, SplitUrdu)', () => {
  it('S opens the sheet: Equal shares, one tap per count, each person cash · card from the bill (SplitSheet)', async () => {
    await desk();
    await open('T7');
    await press('S');
    expect(txt('.tk-sheet__h h2')).toBe('Split the bill');
    expect(txt('.tk-sheet__h small')).toBe('Table 7 · Bilal');
    expect($$('.tk-sheet .dk-seg button').map((b) => b.textContent)).toEqual(['Equal shares', 'By items', 'By amount']);
    expect(txt('.tk-sheet .dk-seg .is-sel')).toBe('Equal shares');
    await tap('3', '.dk-chips');
    expect($$('.tk-sheet .dk-person').map((p) => p.textContent)).toEqual([
      '1Person 1Cash Rs 2,208 · Card Rs 1,998Rs 2,208',
      '2Person 2Cash Rs 2,208 · Card Rs 1,998Rs 2,208',
      '3Person 3Cash Rs 2,208 · Card Rs 2,000Rs 2,208',
    ]);
    expect(txt('.tk-sheet .tk-hint')).toBe('Rs 6,624 total in cash. Each person can pay cash or card.');
    expect($$('.tk-sheet__f button').map((b) => b.textContent)).toEqual(['Cancel', 'Split into 3 Enter']);
  });

  it('By items: a person number per line; unplaced lines stop the split (SplitItems, DG-10)', async () => {
    await desk();
    await open('T7');
    m.click(btn('Split', '.dk-acts'));
    await flush(6);
    await tap('3', '.dk-chips');
    await tap('By items', '.tk-sheet .dk-seg');
    expect(txt('.tk-sheet .tk-hint')).toBe('Tap items to put them on a person');
    const rows = $$('.tk-sheet .dk-ln');
    expect(rows.map((r) => r.querySelector('.n')!.textContent)).toEqual(['Chicken Karahi · Full', 'Seekh Kabab ×6', 'Naan ×2', 'Naan ×2', 'Naan ×2', 'Raita', 'Raita', 'Paye', 'Soft drink ×2', 'Soft drink ×2']);
    expect(rows.every((r) => r.classList.contains('dk-u2-unplaced'))).toBe(true);
    expect(txt('.tk-sheet .dk-why')).toBe('10 items not placed yet');
    expect($('[data-split-go]')!.getAttribute('aria-disabled')).toBe('true');
    expect(txt('[data-split-go]')).toBe('Place all items first');
    rows.forEach((r, i) => m.click(r.querySelectorAll('button')[i % 3]!));
    await flush(4);
    expect($('.tk-sheet .dk-why')).toBeNull();
    m.click($('[data-split-go]'));
    await flush(10);
    expect($('.tk-sheet')).toBeNull();
    expect($$('.dk-pay .dk-person').length).toBe(3);
  });

  it('person cards in turn, own method each; the last closes the bill (SplitPay)', async () => {
    await desk();
    await open('T7');
    await press('S');
    await tap('3', '.dk-chips');
    m.click($('[data-split-go]'));
    await flush(10);
    expect($$('.dk-pay .dk-person').map((p) => p.querySelector('small')!.textContent)).toEqual(['paying now', 'waiting', 'waiting']);
    await press('/');
    await tap('Exact', '.tk-notes');
    expect(txt('.dk-paid')).toBe('Paid · print receipt · Person 1 Enter');
    await press('Enter');
    await flush(10);
    expect($$('.dk-pay .dk-person').map((p) => p.querySelector('small')!.textContent)).toEqual(['paid · Cash', 'paying now', 'waiting']);
    expect($('.dk-pay .dk-person--done .money')!.textContent).toBe('Rs 2,208');
    expect(txt('.dk-bh__m')).toContain('Part paid');
    await press('*');
    expect($('.dk-pay .dk-person.is-sel .money')!.textContent).toBe('Rs 1,998');
    expect(txt('.dk-pay__f .dk-u2-between')).toBe('2 people left · Rs 4,206');
    expect(txt('.dk-tot__r--big')).toBe('Total by cardRs 5,996');
    for (const k of '73Q06A') await press(k);
    expect(txt('.dk-paid')).toBe('Paid · print receipt · Person 2 Enter');
    await press('Enter');
    await flush(10);
    await press('/');
    await tap('Exact', '.tk-notes');
    await press('Enter');
    await flush(10);
    expect(txt('.dk-done__hero')).toContain('Paid');
  });

  it('Urdu: the split sheet and the people from the Urdu table, money LTR (SplitUrdu)', async () => {
    setLanguage('ur');
    await desk();
    await open('T7');
    await press('S');
    expect(txt('.tk-sheet__h h2')).toBe('بل تقسیم کریں');
    m.click($('[data-split-go]'));
    await flush(10);
    expect(txt('.dk-pay .dk-person.is-sel small')).toBe('ابھی ادا کر رہا ہے');
    expect($('.dk-pay .dk-person .money')!.getAttribute('dir')).toBe('ltr');
  });
});

describe('[05 v1.0.42 DU-16] discount + approval (DiscountSheet, DiscountWaiting, DiscountApproved, DiscountUrdu; OA-7)', () => {
  const ask10 = async () => {
    await tap('Discount', '.dk-acts');
    await tap('Percent', '.tk-sheet .dk-seg');
    await type($('.tk-sheet .dk-in input') as HTMLInputElement, '10');
    await tap('Regular customer', '.tk-sheet .dk-reasons');
  };

  it('round-off preset on top, then amount / percent, reason chips, new total; every discount asks a manager (DiscountSheet)', async () => {
    await desk();
    await open('T7');
    await tap('Discount', '.dk-acts');
    expect(txt('.tk-sheet__h h2')).toBe('Discount');
    expect(txt('.tk-sheet__h small')).toBe('Table 7 · Bilal · Total in cash Rs 6,624');
    expect(txt('.dk-round b')).toBe('Round down to Rs 6,600');
    expect(txt('.dk-round small')).toBe('Rs 24 off · a manager approves every discount');
    expect(txt('.dk-round button')).toBe('Ask R');
    expect(txt('.tk-sheet .tk-sec')).toBe('or a bigger discount');
    await tap('Percent', '.tk-sheet .dk-seg');
    await type($('.tk-sheet .dk-in input') as HTMLInputElement, '10');
    expect(txt('.tk-sheet .dk-in .muted')).toBe('− Rs 571');
    expect($$('.tk-sheet .dk-reasons button').map((b) => b.textContent)).toEqual(['Regular customer', 'Staff', 'Owner guest', 'Complaint', 'Round off', 'Other']);
    expect($('[data-disc-ask]')!.getAttribute('aria-disabled')).toBe('true');
    await tap('Regular customer', '.tk-sheet .dk-reasons');
    expect(txt('.tk-sheet .dk-kv--b')).toBe('New total in cashRs 5,961');
    expect(txt('.tk-sheet__f')).toBe('A manager approves on their own phone. You can take other bills meanwhile.Ask a manager');
    expect($('[data-disc-ask]')!.getAttribute('aria-disabled')).toBeNull();
  });

  it('asked: the bill steps aside into "Waiting for a manager", the next bill opens, a toast offers it back (DiscountWaiting)', async () => {
    const fx = await desk();
    await open('T7');
    await ask10();
    m.click($('[data-disc-ask]'));
    await flush(12);
    expect($('.tk-sheet')).toBeNull();
    expect(fx.openRequests().map((r) => r.kind)).toEqual(['discount']);
    expect(txt('.dk-bh h1')).toBe('Table 4 + 5');
    expect(txt('.tk-toast')).toBe(' T7 moved to “Waiting for a manager”. Next bill opened.Open');
    const t7 = $$('.dk-row--wait').find((r) => (r.textContent ?? '').includes('Table 7'));
    expect(t7!.textContent).toContain('Waiting for manager · 0′');
    await tap('Open', '.tk-toast');
    expect(txt('.dk-bh h1')).toBe('Table 7');
  });

  it('approved on the manager’s phone: back on top with "Approved", the new total and a toast (DiscountApproved)', async () => {
    const fx = await desk();
    await open('T7');
    await ask10();
    m.click($('[data-disc-ask]'));
    await flush(12);
    fx.approve();
    await frame();
    expect($$('.dk-row .dk-id')[0]!.textContent).toBe('T7');
    expect($$('.dk-row')[0]!.textContent).toContain('Approved');
    expect($$('.dk-row')[0]!.querySelector('.dk-row__r .money')!.textContent).toBe('Rs 5,961');
    expect(txt('.tk-toast')).toBe(' Imran approved Rs 571 off on T7 — it’s back at the top');
    await open('T7');
    expect(txt('.dk-bh__m')).toContain('Approved');
    expect(txt('.dk-tot__r--minus')).toBe('Discount · Regular customer−Rs 571');
    expect($$('.dk-method')[0]!.querySelector('.money')!.textContent).toBe('Rs 5,961');
  });

  it('R asks the round-off preset in one tap', async () => {
    const fx = await desk();
    await open('T7');
    await press('R');
    expect(txt('.tk-sheet__h h2')).toBe('Discount');
    await press('R');
    expect(fx.openRequests().map((r) => r.kind)).toEqual(['discount']);
    expect($('.tk-sheet')).toBeNull();
  });

  it('Urdu (DiscountUrdu)', async () => {
    setLanguage('ur');
    await desk();
    await open('T7');
    await tap('رعایت', '.dk-acts');
    expect(txt('.tk-sheet__h h2')).toBe('رعایت');
    expect(txt('.tk-sheet .tk-sec')).toBe('یا بڑی رعایت');
    expect($('.dk-round b .num')!.getAttribute('dir')).toBe('ltr');
  });
});
