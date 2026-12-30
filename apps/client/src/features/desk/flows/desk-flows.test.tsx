import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { DeskScreen, type DeskScreenProps } from '../DeskScreen';
import type { FixtureScenario } from '../testing/desk-fake';
import { createFlowsFixture, type FlowsFixtureDesk, type FlowsScenario } from '../testing/flows-fake';

// lane U2 — 05 v1.0.43 DU-4, DU-15 – DU-19, DU-27 – DU-29: every state the flows frames draw (CHANGES §4 rows Split,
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

describe('[05 v1.0.43 DU-15] split (SplitSheet, SplitItems, SplitPay, SplitUrdu)', () => {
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
    // ⚠️ 05 v1.0.77 QA17-F4 (NIT 38 label): no method picked → the cash figure, no method named
    expect(txt('.dk-pay__f .dk-u2-between > span')).toMatch(/^3 people left · Rs [0-9,]+$/);
    await press('/');
    await tap('Exact', '.tk-notes');
    // a method picked (cash) → named
    expect(txt('.dk-pay__f .dk-u2-between > span')).toMatch(/^3 people left · Rs [0-9,]+ by cash$/);
    expect(txt('.dk-paid')).toBe('Final bill · Person 1 print receipt Enter'); // ⚠️ owner D-12 (R3-16): was 'Paid · print receipt · Person 1 Enter'
    await press('Enter');
    await flush(10);
    expect($$('.dk-pay .dk-person').map((p) => p.querySelector('small')!.textContent)).toEqual(['paid · Cash', 'paying now', 'waiting']);
    expect($('.dk-pay .dk-person--done .money')!.textContent).toBe('Rs 2,208');
    expect(txt('.dk-bh__m')).toContain('Part paid');
    await press('*');
    expect($('.dk-pay .dk-person.is-sel .money')!.textContent).toBe('Rs 1,998');
    // ⚠️ 05 v1.0.55 QA5-33 (R5-33): one method's figures; ⚠️ 05 v1.0.57 P3 (R6-26): the footer's method — the card is
    // picked, so the people left read the card figure, the same as the footer's "Left: card"
    // ⚠️ 05 v1.0.77 QA17-F4 (NIT 38 label): a method picked → the footer names it
    expect(txt('.dk-pay__f .dk-u2-between')).toBe('2 people left · Rs 3,998 by card');
    // ⚠️ 05 v1.0.76 QA17 NIT 38: the people still to pay read the same method's figure, so their amounts add up to
    // "2 people left" (was: the waiting person at cash — "2 people left · Rs 3,341" read as wrong beside 2,878 + 512)
    const stillOpen = $$('.dk-pay .dk-person:not(.dk-person--done) .money').map((x) => Number(x.textContent!.replace(/\D/g, '')));
    expect(stillOpen.reduce((a, x) => a + x, 0)).toBe(3_998);
    expect($$('.dk-tot__r').map((r) => r.textContent ?? '').at(-1)).toBe('Left: cardRs 3,998');
    // ⚠️ 05 v1.0.54 QA5-3 (R5-3): the footer is the hub's summary of the WHOLE bill — Person 1's cash part taxed at cash,
    // the rest at card; "Total" (mixed), Already paid, Left by card; its rows add up (never a desk-summed "Total by card")
    expect($$('.dk-tot__r').map((r) => r.textContent)).toEqual(['ItemsRs 5,710', 'Sales tax · cash 16%Rs 304', 'Sales tax · card 5%Rs 191', 'Rounding+Rs 1', 'TotalRs 6,206', 'Already paid−Rs 2,208', 'Left: cardRs 3,998']);
    for (const k of '73Q06A') await press(k);
    expect(txt('.dk-paid')).toBe('Final bill · Person 2 print receipt Enter'); // ⚠️ owner D-12 (R3-16)
    await press('Enter');
    await flush(10);
    await press('/');
    await tap('Exact', '.tk-notes');
    await press('Enter');
    await flush(10);
    expect(txt('.dk-done__hero')).toContain('Paid');
  });

  // ⚠️ 05 v1.0.73 QA15-13 (MINOR): a split person's cash change was only a 6 s toast — it stays on the pay screen with the
  // person's number until the next payment (or another bill)
  it('[QA15-13] Person 1 pays Rs 2,500 cash for Rs 2,208 → "Person 1 · Change Rs 292" stays on the screen; the next payment clears it', async () => {
    await desk();
    await open('T7');
    await press('S');
    await tap('3', '.dk-chips');
    m.click($('[data-split-go]'));
    await flush(10);
    await press('/');
    for (const k of '2500') await press(k);
    await press('Enter');
    await flush(10);
    // ⚠️ 05 v1.0.79 QA18-2: 9 s (was 10 s) — no 1 s tick runs here, so 10 s by the clock with no heartbeat is an outage
    // that closes the pay panel (the wall-clock rule); the change line must still stay
    clock += 9_000;
    await flush(4);
    expect(txt('[data-part-change]')).toBe('Person 1 · Give changeRs 292');
    await press('*');
    expect(txt('[data-part-change]')).toBe('Person 1 · Give changeRs 292');
    for (const k of '73Q06A') await press(k);
    await press('Enter');
    await flush(10);
    expect($('[data-part-change]')).toBeNull();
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
    // ⚠️ 05 v1.0.77 QA17-F4: the picked method named in Urdu too
    expect(txt('.dk-pay__f .dk-u2-between > span')).not.toContain('سے');
    await press('*');
    expect(txt('.dk-pay__f .dk-u2-between > span')).toMatch(/^2 افراد باقی · کارڈ سے Rs [0-9,]+$/);
  });
});

describe('[05 v1.0.43 DU-16] discount + approval (DiscountSheet, DiscountWaiting, DiscountApproved, DiscountUrdu; OA-7)', () => {
  const ask10 = async () => {
    await tap('Discount', '.dk-acts');
    await tap('Percent', '.tk-sheet .dk-seg');
    await type($('.tk-sheet .dk-in input') as HTMLInputElement, '10');
    await tap('Regular customer', '.tk-sheet .dk-reasons');
  };

  // ⚠️ 05 v1.0.54 QA5-40 (R5-40, S4): no round-down helper ("Round down to Rs 12,300 · Rs 2 off" broke S4)
  it('amount / percent, reason chips, new total; no round-down helper; every discount asks a manager (DiscountSheet)', async () => {
    await desk();
    await open('T7');
    await tap('Discount', '.dk-acts');
    expect(txt('.tk-sheet__h h2')).toBe('Discount');
    expect(txt('.tk-sheet__h small')).toBe('Table 7 · Bilal · Total in cash Rs 6,624');
    expect($('.dk-round')).toBeNull();
    expect(txt('.tk-sheet')).not.toContain('Round down');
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

  // ⚠️ 05 v1.0.73 QA15-6 (MAJOR, lead): the desk never changes the open bill by itself — asking keeps the bill open (it
  // shows the wait), the row reads "Waiting for manager"; supersedes D-2's "the next bill opens"
  it('asked: the bill STAYS open, waiting for a manager; nothing else opens (DiscountWaiting, QA15-6)', async () => {
    const fx = await desk();
    await open('T7');
    await ask10();
    m.click($('[data-disc-ask]'));
    await flush(12);
    expect($('.tk-sheet')).toBeNull();
    expect(fx.openRequests().map((r) => r.kind)).toEqual(['discount']);
    expect(txt('.dk-bh h1')).toBe('Table 7');
    expect(txt('.tk-toast')).not.toContain('Next bill opened');
    const t7 = $$('.dk-row--wait').find((r) => (r.textContent ?? '').includes('Table 7'));
    expect(t7!.textContent).toContain('Waiting for manager · 0′');
  });

  it('[QA15-6, QA15-14] rejected on the manager’s phone: the same bill stays open; the notice names the bill', async () => {
    const fx = await desk();
    await open('T7');
    await ask10();
    m.click($('[data-disc-ask]'));
    await flush(12);
    fx.reject();
    await frame();
    await frame();
    expect(txt('.dk-bh h1')).toBe('Table 7');
    expect(txt('.tk-toast')).toContain('T7');
    expect(txt('.tk-toast')).toContain('Discount rejected');
  });

  // ⚠️ 05 v1.0.76 QA17-9: an approved bill keeps its place (was: back on top) — one order on every counter
  it('approved on the manager’s phone: in its place with "Back · approved", the new total and a toast (DiscountApproved)', async () => {
    const fx = await desk();
    await open('T7');
    const order = () => $$('.dk-row .dk-id').map((x) => x.textContent);
    const before = order();
    await ask10();
    m.click($('[data-disc-ask]'));
    await flush(12);
    fx.approve();
    await frame();
    expect(order(), 'QA17-9: no jump').toEqual(before);
    const t7 = $$('.dk-row').find((r) => r.querySelector('.dk-id')!.textContent === 'T7')!;
    expect(t7.textContent).toContain('Back · approved');
    expect(t7.querySelector('.dk-row__r .money')!.textContent).toBe('Rs 5,961');
    expect(txt('.tk-toast')).toBe(' Discount Rs 571 off on T7 approved — it is back, in its place');
    await open('T7');
    expect(txt('.dk-bh__m')).toContain('Approved');
    expect(txt('.dk-tot__r--minus')).toBe('Discount · Regular customer−Rs 571');
    expect($$('.dk-method')[0]!.querySelector('.money')!.textContent).toBe('Rs 5,961');
  });

  it('approved on the real hub (open-bills has no "approved"): the desk reads the 01d answer of its own request (A-14)', async () => {
    const fx = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
    // the hub's rows never carry `approved` (data/live.ts sets false): only the my-requests answer says yes
    const hubRows: typeof fx = { ...fx, openBills: async () => { const r = await fx.openBills(); return r.ok ? { ok: true, data: { ...r.data, bills: r.data.bills.map((b) => ({ ...b, approved: false })) } } : r; } };
    m.render(<DeskScreen data={hubRows} flows={hubRows} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" subscribeLive={(cb) => ((live = cb), () => undefined)} />);
    await flush(8);
    await open('T7');
    const order = () => $$('.dk-row .dk-id').map((x) => x.textContent);
    const before = order();
    await ask10();
    m.click($('[data-disc-ask]'));
    await flush(12);
    fx.approve();
    await frame();
    await flush(10);
    expect(order(), 'QA17-9: no jump').toEqual(before);
    expect($$('.dk-row').find((r) => r.querySelector('.dk-id')!.textContent === 'T7')!.textContent).toContain('Back · approved');
    expect(txt('.tk-toast')).toBe(' Discount Rs 571 off on T7 approved — it is back, in its place');
    await open('T7');
    expect(txt('.dk-bh__m')).toContain('Approved');
  });

  it('a discount refused on the phone is not "Approved" (A-14)', async () => {
    const fx = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
    const hubRows: typeof fx = { ...fx, openBills: async () => { const r = await fx.openBills(); return r.ok ? { ok: true, data: { ...r.data, bills: r.data.bills.map((b) => ({ ...b, approved: false })) } } : r; } };
    m.render(<DeskScreen data={hubRows} flows={hubRows} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" subscribeLive={(cb) => ((live = cb), () => undefined)} />);
    await flush(8);
    await open('T7');
    await ask10();
    m.click($('[data-disc-ask]'));
    await flush(12);
    fx.reject();
    await frame();
    await flush(10);
    expect($$('.dk-row').some((r) => (r.textContent ?? '').includes('Approved'))).toBe(false);
  });

  it('[05 v1.0.54 R5-40] R opens the Discount sheet; a second R asks nothing (no round-down preset)', async () => {
    const fx = await desk();
    await open('T7');
    await press('R');
    expect(txt('.tk-sheet__h h2')).toBe('Discount');
    await press('R');
    expect(fx.openRequests()).toEqual([]);
    expect($('.tk-sheet')).not.toBeNull();
  });

  it('[05 v1.0.54 QA5-40 R5-40] one discount per bill: with Rs 571 approved, the sheet says a new one replaces it (Family 2)', async () => {
    const fx = await desk();
    await open('T7');
    await ask10();
    m.click($('[data-disc-ask]'));
    await flush(12);
    fx.approve();
    await frame();
    await open('T7');
    await tap('Discount', '.dk-acts');
    expect(txt('[data-disc-replaces]')).toBe('This bill has Rs 571 off (Regular customer). A new discount replaces it — a manager approves.');
  });

  it('Urdu (DiscountUrdu)', async () => {
    setLanguage('ur');
    await desk();
    await open('T7');
    await tap('رعایت', '.dk-acts');
    expect(txt('.tk-sheet__h h2')).toBe('رعایت');
    expect($('.dk-round')).toBeNull();
  });
});

describe('[05 v1.0.43 DU-4] paid today (PaidToday, PaidTodaySearch; DB-11)', () => {
  const paidSeg = async () => {
    await tap('Paid · my shift', '.dk-seg');
    await flush(8);
  };

  it('the segment lists today’s paid bills: invoice no., time · who, amount, method (PaidToday)', async () => {
    await desk({ flows: 'paid_today' });
    await paidSeg();
    // ⚠️ 05 v1.0.52 QA4-17 (R4-17): the header counts what the tab counts (the shift's bills, 132 on the fixture)
    expect(txt('.dk-list .tk-sec')).toBe('Paid · my shift132'); // ⚠️ 05 v1.0.55 QA5-19 (R5-19): the header is the tab's name
    const rows = $$('.dk-list .dk-row');
    expect(rows.map((r) => r.querySelector('.dk-id')!.textContent)).toEqual(['T7', '48', 'T10', 'LEB 118', '47', 'T5', 'T1']);
    expect(rows[0]!.querySelector('.dk-row__m b')!.textContent).toBe('AC1-S000419');
    expect(rows[0]!.querySelector('.dk-row__m small')!.textContent).toBe('2:04 PM · Sana');
    expect(rows[0]!.querySelector('.dk-row__r')!.textContent).toBe('Rs 6,624Cash');
    expect(rows[1]!.querySelector('.dk-row__r')!.textContent).toBe('Rs 1,210Card');
    expect(rows[3]!.querySelector('.dk-id--plate')).not.toBeNull();
  });

  it('a picked paid bill: the paid bill and Print again · Return an item · Reopen · Show on customer screen', async () => {
    const fx = await desk({ flows: 'paid_today' });
    await paidSeg();
    m.click($$('.dk-list .dk-row')[0]);
    await flush(10);
    expect($$('.dk-list .dk-row')[0]!.classList.contains('is-sel')).toBe(true);
    expect(txt('.dk-bh h1')).toBe('Table 7');
    expect($('.dk-acts')).toBeNull();
    expect(txt('.dk-bh__m')).toContain('Paid · Rs 6,624');
    expect(txt('.dk-tot__r--big')).toBe('Total in cashRs 6,624');
    expect(txt('.dk-done__hero')).toBe('Paid · Rs 6,624');
    expect($$('.dk-pay .dk-facts dt').map((d) => d.textContent)).toEqual(['Bill no.', 'PRA invoice', 'Paid at', 'Taken by', 'Paid by', '']);
    expect(txt('.dk-pay .dk-facts')).toContain('Cash Rs 6,624 · Customer gave Rs 10,000 · Give change Rs 3,376');
    expect($$('.dk-pay__f button').map((b) => b.textContent)).toEqual(['Print again (DUPLICATE #1) P', 'Return an item', 'Reopen', 'Show bill on customer screen']);
    clock += 700; // past the 600 ms key lock
    await press('P');
    clock += 100; // past the scanner wait (a held P)
    await press('Shift');
    await flush(8);
    expect(txt('.dk-pay__f button')).toBe('Print again (DUPLICATE #2) P');
    await tap('Show bill on customer screen', '.dk-pay__f');
    expect(fx.lastScreen()).toBe('bill-seat-T7');
  });

  it('search in Paid today by bill no.: "419" finds one (PaidTodaySearch); ⚠️ 05 v1.0.68 QA11-1: Enter on a part opens nothing', async () => {
    await desk({ flows: 'paid_today' });
    await paidSeg();
    for (const k of '419') await press(k);
    await flush(8);
    expect(($('[data-q]') as HTMLInputElement).value).toBe('419');
    expect(txt('.dk-list .tk-sec')).toBe('1 found');
    expect($$('.dk-list .dk-row').map((r) => r.querySelector('.dk-id')!.textContent)).toEqual(['T7']);
    // ⚠️ 05 v1.0.68 QA11-1 (R11-1): "419" is a part of AC1-S000419 — Enter opens nothing; the text and the result stay
    await press('Enter');
    await flush(8);
    expect($('.dk-done__hero')).toBeNull();
    expect(($('[data-q]') as HTMLInputElement).value).toBe('419');
    expect(txt('.dk-list .tk-sec')).toBe('1 found');
  });
});

describe('[05 v1.0.43 DU-17] reopen and give back (ReopenSheet, ReopenGiveBack)', () => {
  it('reason → asks a manager; the waiting card with Take back (ReopenSheet)', async () => {
    const fx = await desk({ flows: 'paid_today' });
    await tap('Paid · my shift', '.dk-seg');
    m.click($$('.dk-list .dk-row')[0]);
    await flush(10);
    await tap('Reopen', '.dk-pay__f');
    expect(txt('.tk-sheet__h h2')).toBe('Reopen bill AC1-S000419');
    expect(txt('.tk-sheet__h small')).toBe('Table 7 · Bilal');
    expect(txt('.tk-sheet .dk-x-p17')).toBe('The paid bill is cancelled with a credit note. Payments stay on the bill — nothing is paid twice.');
    expect($$('.tk-sheet .dk-reasons button').map((b) => b.textContent)).toEqual(['Wrong item billed', 'Wrong cash / card', 'Customer returned an item', 'Price wrong', 'Other']);
    await tap('Customer returned an item', '.tk-sheet .dk-reasons');
    await type($('.tk-sheet .dk-in input') as HTMLInputElement, 'Paye returned — too cold');
    await tap('Ask a manager to reopen', '.tk-sheet__f');
    expect(fx.openRequests().map((r) => r.kind)).toEqual(['reopen']);
    expect(txt('.tk-sheet .dk-wait')).toBe('0′Sent to a manager · 0 minA manager approves on their own phone. You can take other bills meanwhile.Take back');
    expect($$('.tk-sheet__f button').map((b) => b.textContent)).toEqual(['Close', 'Waiting for manager']);
    await tap('Take back', '.tk-sheet .dk-wait');
    expect(fx.openRequests()).toEqual([]);
    expect($('.tk-sheet .dk-wait')).toBeNull();
  });

  it('approved: the reopened bill costs less — Give back in notes, credit note, who approved; Gave back closes it (ReopenGiveBack)', async () => {
    const fx = await desk({ flows: 'paid_today' });
    await tap('Paid · my shift', '.dk-seg');
    m.click($$('.dk-list .dk-row')[0]);
    await flush(10);
    await tap('Reopen', '.dk-pay__f');
    await tap('Customer returned an item', '.tk-sheet .dk-reasons');
    await tap('Ask a manager to reopen', '.tk-sheet__f');
    fx.approve();
    fx.removeLine('T7', 'Paye');
    clock += 5_000;
    await frame();
    expect($('.tk-sheet')).toBeNull();
    expect(txt('.dk-bh__m')).toContain('Reopened');
    expect($$('.dk-ln--off').map((l) => l.querySelector('.n')!.textContent)).toEqual(['Payereturned']); // ⚠️ 05 v1.0.90 QA25-9: all back → "returned"
    expect(txt('.dk-lines__h')).toContain('14 items');
    expect(txt('.dk-pay .tk-banner')).toBe('New total Rs 4,942 · already paid Rs 6,624');
    expect(txt('.dk-pay .tk-change--short')).toBe('Give backRs 1,682');
    // ⚠️ 05 v1.0.103 D-14 (owner D-14, 2026-12-21): no mode is picked by default — the cashier taps Cash
    m.click($('[data-refund-mode="cash"]'));
    await flush(4);
    expect(txt('.dk-pay .dk-give')).toBe('Give: 1 × 1,0001 × 5001 × 1001 × 501 × 201 × 101 × 2');
    expect(txt('.dk-pay .dk-facts')).toContain('AC1-C000031');
    expect(txt('.dk-pay .dk-facts')).toContain('Imran · Imran’s phone · 2:04 PM');
    expect($('.dk-list .dk-row.is-sel')!.textContent).toContain('Reopened');
    expect(txt('.dk-paid')).toBe('Gave back · print Enter');
    m.click($('.dk-paid'));
    await flush(12);
    expect(txt('.dk-done__hero')).toBe('Paid · Rs 4,942');
  });

  it('a reopened bill opened from To pay (the hub lists it open again): Give back the same way (ReopenGiveBack, A-15)', async () => {
    await desk({ flows: 'reopened' });
    await open('T7');
    expect(txt('.dk-bh__m')).toContain('Reopened');
    expect(txt('.dk-pay .tk-banner')).toBe('New total Rs 4,942 · already paid Rs 6,624');
    expect(txt('.dk-pay .tk-change--short')).toBe('Give backRs 1,682');
    expect(txt('.dk-paid')).toBe('Gave back · print Enter');
    // ⚠️ 05 v1.0.103 D-14 (owner D-14, 2026-12-21): no mode is picked by default — the cashier taps Cash
    m.click($('[data-refund-mode="cash"]'));
    await flush(4);
    m.click($('.dk-paid'));
    await flush(12);
    expect($$('.dk-row .dk-id').map((x) => x.textContent)).not.toContain('T7');
  });

  it('[05 v1.0.93 D7F-6] the money back closed the bill itself (AddPayment bill_closed): no CloseSplit, never a red "already closed"', async () => {
    const fx = await desk({ flows: 'reopened' });
    const add = fx.addPayment.bind(fx);
    let closes = 0;
    fx.addPayment = async (p) => {
      const r = await add(p);
      return r.ok ? { ...r, data: { ...r.data, bill_closed: true } } : r;
    };
    fx.closeSplit = async () => {
      closes += 1;
      return { ok: false, error: { kind: 'api', status: 409, code: 'BILL_NOT_OPEN', details: {} } } as Awaited<ReturnType<typeof fx.closeSplit>>;
    };
    await open('T7');
    // ⚠️ 05 v1.0.103 D-14 (owner D-14, 2026-12-21): no mode is picked by default — the cashier taps Cash
    m.click($('[data-refund-mode="cash"]'));
    await flush(4);
    m.click($('.dk-paid'));
    await flush(12);
    expect(closes).toBe(0);
    expect(m.container.textContent).not.toContain('already closed');
  });
});

describe('[05 v1.0.43 DU-17] return an item (ReturnItemSheet, ReturnGiveBack, ReturnGiveBackUrdu; DB-12)', () => {
  const returnPaye = async (fx: FlowsFixtureDesk) => {
    await tap('Paid · my shift', '.dk-seg');
    m.click($$('.dk-list .dk-row')[0]);
    await flush(10);
    await tap('Return an item', '.dk-pay__f');
    const paye = $$('.tk-sheet .dk-ln').find((l) => l.querySelector('.n')!.textContent === 'Paye')!;
    m.click(paye.querySelectorAll('button')[1]!);
    await flush(4);
    await tap('Cold / not fresh', '.tk-sheet .dk-reasons');
    await tap('Ask a manager', '.tk-sheet__f');
    return fx;
  };

  it('steppers per line start at 0, whole bill, reason chips, money back live, one approval (ReturnItemSheet)', async () => {
    const fx = await desk({ flows: 'paid_today' });
    await tap('Paid · my shift', '.dk-seg');
    m.click($$('.dk-list .dk-row')[0]);
    await flush(10);
    await tap('Return an item', '.dk-pay__f');
    expect(txt('.tk-sheet__h h2')).toBe('Return from bill AC1-S000419');
    expect(txt('.tk-sheet__h small')).toBe('Table 7 · Bilal · Cash Rs 6,624');
    expect(txt('.tk-sheet .dk-u2-head')).toBe('What came back?Whole bill (refund all)');
    const lines = $$('.tk-sheet .dk-ln');
    expect(lines.map((l) => l.querySelector('.dk-u2-n')!.textContent)).toEqual(['0', '0', '0', '0', '0', '0']);
    expect($('[data-ret-ask]')!.getAttribute('aria-disabled')).toBe('true');
    m.click(lines[4]!.querySelectorAll('button')[1]!);
    await flush(4);
    expect(lines[4]!.classList.contains('dk-u2-on')).toBe(true);
    expect(txt('.tk-sheet .dk-kv--b')).toBe('Money back · Money goes back in cashRs 1,682');
    expect($$('.tk-sheet .dk-reasons button').map((b) => b.textContent)).toEqual(['Cold / not fresh', 'Wrong item served', 'Taste / quality', 'Took too long', 'Other']);
    await tap('Cold / not fresh', '.tk-sheet .dk-reasons');
    await tap('Ask a manager', '.tk-sheet__f');
    expect(fx.openRequests().map((r) => r.kind)).toEqual(['return_items']);
    expect(txt('.tk-sheet .dk-wait b')).toBe('Sent to a manager · 0 min');
    expect($$('.tk-sheet__f button').map((b) => b.textContent)).toEqual(['Close', 'Waiting for manager']);
  });

  it('approved: the returned line struck, Give back Rs 1,682 in notes, credit note; Gave back prints it (ReturnGiveBack)', async () => {
    const fx = await desk({ flows: 'paid_today' });
    await returnPaye(fx);
    fx.approve();
    clock += 5_000;
    await frame();
    expect($('.tk-sheet')).toBeNull();
    expect(txt('.dk-bh__m')).toContain('Paid · Rs'); // ⚠️ 05 v1.0.59 QA7-10 (R7-10): the chip says the paid total
    expect($$('.dk-ln--off').map((l) => l.querySelector('.n')!.textContent)).toEqual(['Payereturned']); // ⚠️ 05 v1.0.90 QA25-9: all back → "returned"
    expect(txt('.dk-pay .dk-why')).toBe('Approved by Imran on their phone · 2:04 PM');
    // ⚠️ 05 v1.0.103 D-10 (owner D-10, 2026-12-21): the give-back says how the bill was paid
    expect($$('.dk-pay .dk-kv').map((k) => k.textContent)).toEqual(['Bill nowRs 4,942', 'Customer paidRs 6,624', 'Paid by Cash · Rs 6,624']);
    expect(txt('.dk-pay .tk-change--short')).toBe('Credit note issued · give backRs 1,682'); // ⚠️ 05 v1.0.48 QB-12
    expect(txt('.dk-pay .dk-facts')).toContain('Cold / not fresh · 1 × Paye');
    expect(txt('.dk-paid')).toBe('Gave back Rs 1,682 · print credit note Enter');
    m.click($('[data-refund-mode="cash"]')); // ⚠️ D-10: the refund mode is picked, no default
    await press('Enter');
    await flush(12);
    expect(txt('.dk-done__hero')).toBe('Paid · Rs 4,942');
  });

  it('[05 v1.0.47 QA-13, F42] a paid bill whose PRA status is not_required reads "Not needed", never "sending…"', async () => {
    const fx = await desk({ flows: 'paid_today' });
    const hubBill = fx.bill.bind(fx);
    fx.bill = async (ref) => {
      const r = await hubBill(ref);
      return r.ok
        ? { ok: true, data: { ...r.data, splits: r.data.splits.map((s) => (s.invoice ? { ...s, invoice: { ...s.invoice, fiscal_number: null, fiscal_state: 'not_required' } } : s)) } }
        : r;
    };
    const today = fx.billsToday.bind(fx);
    fx.billsToday = async (o) => {
      const r = await today(o);
      return r.ok ? { ok: true, data: { ...r.data, data: r.data.data.map((x) => ({ ...x, invoices: x.invoices.map((i) => ({ ...i, fiscal_number: null })) })) } } : r;
    };
    await tap('Paid · my shift', '.dk-seg');
    m.click($$('.dk-list .dk-row')[0]);
    await flush(10);
    expect(txt('.dk-pay .dk-facts')).toContain('Not needed');
    expect(txt('.dk-pay .dk-facts')).not.toContain('sending');
  });

  it('05 v1.0.46 DU-42 (DB-45): a desk that did not ask (or after a reload) reads why and who from the hub return', async () => {
    // asked and approved elsewhere: the hub return carries reason_code and the approver (device too), no lines
    const fx = await desk({ flows: 'returned' });
    const hubBill = fx.bill.bind(fx);
    fx.bill = async (ref) => {
      const r = await hubBill(ref);
      return r.ok ? { ok: true, data: { ...r.data, returns: r.data.returns.map((x) => ({ ...x, lines: undefined })) } } : r;
    };
    await tap('Paid · my shift', '.dk-seg');
    m.click($$('.dk-list .dk-row')[0]);
    await flush(10);
    expect(txt('.dk-pay .dk-why')).toContain('Approved by Imran on their phone');
    // R2-4: the approver's device; the why with what came back (the bill's returned units, one return)
    expect(txt('.dk-pay .dk-facts')).toMatch(/Imran · .+ · \d/);
    expect(txt('.dk-pay .dk-facts')).toContain('Cold / not fresh · 1 × Paye');
  });

  it('Urdu (ReturnGiveBackUrdu)', async () => {
    setLanguage('ur');
    const fx = await desk({ flows: 'returned' });
    void fx;
    await tap('ادا · میری شفٹ', '.dk-seg');
    m.click($$('.dk-list .dk-row')[0]);
    await flush(10);
    expect(txt('.dk-pay .tk-change--short span')).toBe('کریڈٹ نوٹ جاری · واپس دیں'); // ⚠️ 05 v1.0.48 QB-12
    expect($('.dk-pay .tk-change--short .money')!.getAttribute('dir')).toBe('ltr');
    expect(txt('.dk-paid')).toContain('کریڈٹ نوٹ پرنٹ');
  });
});

describe('[05 v1.0.43 DU-18] payments on a bill (MixedPay, FixCardCode; DG-5, DB-19)', () => {
  // ⚠️ 05 v1.0.50 S3 (was: own cash undoes for 2 min, "Undo · 1:22 left"): no timer — the holder's own part payment
  // goes with one tap ("Remove"); Ali's card (a wrong code) asks a manager to fix it
  it('[05 v1.0.50 S3] a part-paid bill lists its payments: own cash removes with one tap, another\'s card asks a manager (MixedPay)', async () => {
    await desk({ flows: 'mixed' });
    await open('T7');
    await press('/');
    expect(txt('.dk-pay .tk-sec')).toBe('Payments on this bill');
    const rows = $$('.dk-pay .dk-person--done');
    expect(rows.map((r) => r.querySelector('b')!.textContent)).toEqual(['Card · code 48K29', 'Cash']);
    expect(rows.map((r) => r.querySelector('small')!.textContent)).toEqual(['Ali · 2:02 PM', 'Sana · 2:03 PM']);
    expect(rows.map((r) => r.querySelector('.money')!.textContent)).toEqual(['Rs 3,000', 'Rs 1,000']);
    expect(rows.map((r) => r.querySelector('button')!.textContent)).toEqual(['Fix code', 'Remove']);
    expect(rows[0]!.querySelector('.tk-chip--warn')).not.toBeNull();
    expect(txt('.dk-pay .tk-hint')).toContain("Your own payment on this open bill is removed at once. Anyone else's needs a manager.");
    expect(txt('.dk-due .money')).toBe('Rs 2,310');
    await tap('Exact', '.tk-notes');
    await tap('Remove', '.dk-pay .dk-person--done'); // ⚠️ 05 v1.0.56 L4: one tap, no reason asked
    expect($$('.dk-pay .dk-person--done').length).toBe(1);
    expect(txt('.tk-tendered .money')).toBe('Rs 0');
  });

  // ⚠️ 05 v1.0.50 S3 (was: after 2 minutes the cash payment needs a manager too): no timer
  it('[05 v1.0.50 S3] ten minutes later the own cash payment still removes with one tap', async () => {
    await desk({ flows: 'mixed' });
    await open('T7');
    await press('/');
    clock += 10 * 60_000;
    await flush(4);
    m.click($$('.tk-notes button')[0]); // a render on the new clock
    await flush(4);
    expect($$('.dk-pay .dk-person--done')[1]!.querySelector('button')!.textContent).toBe('Remove');
  });

  it('Fix code: typed vs correct code, a manager says yes, the payment is taken again with the right code (FixCardCode)', async () => {
    const fx = await desk({ flows: 'mixed' });
    await open('T7');
    await press('/');
    await tap('Fix code', '.dk-pay');
    expect(txt('.tk-dlg h2')).toBe('Fix the card code');
    expect(txt('.tk-dlg p')).toBe('Changing a card payment of Rs 3,000 needs a manager. The payment stays on the bill until they say yes.');
    expect(txt('.tk-dlg .dk-ref--err b')).toBe('48K29');
    for (const k of '48k291') await press(k);
    expect(txt('.tk-dlg .dk-ref:not(.dk-ref--err) b')).toBe('48K291');
    expect(txt('.tk-dlg .dk-wait')).toContain('A manager approves on their own phone.');
    await tap('Ask a manager to change it', '.tk-dlg__acts');
    expect(fx.openRequests().map((r) => r.kind)).toEqual(['remove_payment']);
    expect(txt('.tk-dlg .dk-wait b')).toBe('Sent to a manager · 0 min');
    fx.approve();
    await frame();
    expect($('.tk-dlg')).toBeNull();
    const b = await fx.bill({ seating_id: 'seat-T7' });
    expect(b.ok && b.data.splits[0]!.payments.map((x) => x.reference)).toEqual([null, '48K291']);
  });
});

describe('[05 v1.0.43 DU-19] petty cash, advance, drawer, cash drop (PettySheet, PettyWaiting, PettyAdvance, AdvanceSettle, DrawerOpen, CashDropSheet)', () => {
  const petty = async () => {
    await tap('Petty cash', '.dk-dock');
    await flush(6);
  };
  const amount = () => $$('.tk-sheet .dk-fld').find((f) => f.querySelector('label')!.textContent === 'Amount')!.querySelector('input') as HTMLInputElement;

  it('ice in 3 taps; the limit is the branch setting (PettySheet, R2-7)', async () => {
    const fx = await desk();
    await petty();
    expect(txt('.tk-sheet__h h2')).toBe('Petty cash');
    expect(txt('.tk-sheet__h small')).toBe('Since 12:45 PM · Counter 1 drawer · started with Rs 5,000');
    expect($$('.tk-sheet .dk-seg button').map((b) => b.textContent)).toEqual(['Cash out', 'Cash in', 'Staff advance']);
    expect($$('.tk-sheet .dk-reasons button').map((b) => b.textContent)).toEqual(['Ice', 'Supplies', 'Gas cylinder', 'Rickshaw / fuel', 'Bills', 'Other']);
    await tap('Ice', '.tk-sheet .dk-reasons');
    await type(amount(), '400');
    expect(txt('.tk-sheet .dk-why')).toBe('Up to Rs 5,000 is recorded at once (branch setting)');
    expect($$('.tk-sheet__f button').map((b) => b.textContent)).toEqual(['Cancel', 'Take out Rs 400 · open drawer']);
    await tap('Take out', '.tk-sheet__f');
    expect($('.tk-sheet')).toBeNull();
    expect(fx.openRequests()).toEqual([]);
  });

  // ⚠️ 05 v1.0.76 QA17 NIT 34: petty cash out and in say they were written (a toast), as other desk actions do
  it('[05 v1.0.76 QA17 NIT 34] Cash out Rs 400 → "Petty cash out · Rs 400 written"; Cash in → "Petty cash in · …"', async () => {
    await desk();
    await petty();
    await tap('Ice', '.tk-sheet .dk-reasons');
    await type(amount(), '400');
    await tap('Take out', '.tk-sheet__f');
    await flush(6);
    expect(txt('.dk-x-toast').trim()).toBe('Petty cash out · Rs 400 written');
    await petty();
    await tap('Cash in', '.tk-sheet .dk-seg');
    await flush(2);
    m.click($$('.tk-sheet .dk-reasons button')[0]!);
    await type(amount(), '1000');
    m.click($$('.tk-sheet__f button').at(-1)!);
    await flush(6);
    expect(txt('.dk-x-toast').trim()).toBe('Petty cash in · Rs 1,000 written');
  });

  it('over the limit a manager approves; the waiting card (PettyWaiting)', async () => {
    const fx = await desk();
    await petty();
    await tap('Gas cylinder', '.tk-sheet .dk-reasons');
    await type(amount(), '6500');
    expect(txt('.tk-sheet .dk-why')).toBe('Over Rs 5,000 — a manager approves it');
    await tap('Ask a manager', '.tk-sheet__f'); // ⚠️ 05 v1.0.52 QA4-21: over the limit the button asks a manager (never "Take out · open drawer")
    expect(fx.openRequests().map((r) => r.kind)).toEqual(['petty_cash']);
    expect(txt('.tk-sheet .dk-wait b')).toBe('Sent to a manager · 0 min');
    expect($$('.tk-sheet__f button').map((b) => b.textContent)).toEqual(['Close', 'Waiting for manager']);
    fx.approve();
    clock += 5_000;
    m.click($$('.tk-sheet .dk-reasons button')[0]); // a render on the new clock
    await flush(4);
    await frame();
    expect($('.tk-sheet')).toBeNull();
  });

  it('staff advance: never to yourself, the cap line live, always a manager (PettyAdvance, DG-1 – DG-4)', async () => {
    const fx = await desk();
    await petty();
    await tap('Staff advance', '.tk-sheet .dk-seg');
    expect(txt('.tk-sheet .dk-fld label')).toBe('Give to');
    const people = $$('.tk-sheet .dk-reasons--5 button');
    expect(people.map((b) => b.textContent)).toEqual(['Ali', 'Nadia', 'Kamran', 'Usman', 'SanaNot to yourself']);
    expect(people[4]!.getAttribute('aria-disabled')).toBe('true');
    await tap('Ali', '.tk-sheet .dk-reasons--5');
    await type(amount(), '2000');
    expect(txt('.tk-sheet .dk-why')).toBe('Ali today: Rs 1,000 of Rs 5,000 · Rs 4,000 left');
    expect(txt('.tk-sheet .dk-wait')).toBe('Every advance needs a manager, on their own phone.Approve on your own phone — this kiosk is shared, so it can’t approve money.');
    expect($$('.tk-sheet__f button').map((b) => b.textContent)).toEqual(['Cancel', 'Ask a manager · Rs 2,000 to Ali']);
    await type(amount(), '4500');
    expect(txt('.tk-sheet .dk-why')).toBe('Over the daily limit: Ali can get Rs 4,000 more today');
    expect(btn('Ask a manager', '.tk-sheet__f').getAttribute('aria-disabled')).toBe('true');
    await type(amount(), '2000');
    await tap('Ask a manager', '.tk-sheet__f');
    expect(fx.openRequests().map((r) => r.kind)).toEqual(['petty_cash']);
    // ⚠️ 05 v1.0.48 QB-7 (R2-8): the raise's sent_to (the answerers other than Ali), was "Sent to Imran (manager)"
    expect(txt('.tk-sheet .dk-wait b')).toBe('Sent to Imran, Nadia · 0 min');
  });

  it('settle an advance: came back + spent, a manager says yes (AdvanceSettle, DG-3)', async () => {
    const fx = await desk();
    await petty();
    await tap('Staff advance', '.tk-sheet .dk-seg');
    await tap('Ali', '.tk-sheet .dk-reasons--5');
    await tap('Settle', '.tk-sheet');
    expect(txt('.tk-sheet__h h2')).toBe('Settle an advance');
    expect(txt('.tk-sheet__h small')).toBe('Open advances · Ali Rs 1,000');
    expect(txt('.tk-sheet .dk-x-p17')).toBe('Ali took Rs 1,000 at 1:10 PM. Write what came back and what was spent. A manager says yes.');
    const [back, spent] = $$('.tk-sheet .dk-grid2 input') as HTMLInputElement[];
    await type(back!, '300');
    expect(spent!.value).toBe('700');
    await tap('Ask a manager to settle', '.tk-sheet__f');
    expect(fx.openRequests().map((r) => r.kind)).toEqual(['petty_settle']);
    expect($$('.tk-sheet__f button').map((b) => b.textContent)).toEqual(['Close', 'Waiting for manager']);
  });

  it('open the drawer without a sale, with a reason (DrawerOpen)', async () => {
    const fx = await desk();
    await tap('Open drawer', '.dk-dock');
    expect(txt('.tk-dlg h2')).toBe('Open the drawer without a sale');
    expect(txt('.tk-dlg p')).toBe('Every opening is recorded with your name and the reason.');
    expect($$('.tk-dlg .dk-reasons button').map((b) => b.textContent)).toEqual(['Change for a note', 'Check the drawer', 'Other']);
    await tap('Change for a note', '.tk-dlg .dk-reasons');
    await tap('Open drawer', '.tk-dlg__acts');
    expect(fx.lastDrawer()).toEqual({ reason_code: 'change_for_customer' });
    expect($('.tk-dlg')).toBeNull();
  });

  it('cash drop: amount, bag no., a manager confirms (CashDropSheet, DB-9)', async () => {
    const fx = await desk({ scenario: 'drop_prompt' });
    await tap('Cash drop', '.tk-banner');
    expect(txt('.tk-sheet__h h2')).toBe('Cash drop to the safe');
    // ⚠️ 05 v1.0.57 P10 (R6-13, lead ruling, reverses R5-22): fixed quick amounts, no drawer figure anywhere (blind count)
    expect($$('.tk-sheet .dk-chips button').map((b) => b.textContent)).toEqual(['Rs 5,000', 'Rs 10,000', 'Rs 20,000']);
    expect($('[data-drop-drawer]')).toBeNull();
    expect(txt('.tk-sheet')).not.toContain('104,500');
    await tap('Rs 20,000', '.tk-sheet .dk-chips');
    expect((($$('.tk-sheet .dk-in input')[0]) as HTMLInputElement).value).toBe('20,000');
    await type($$('.tk-sheet .dk-in input')[0] as HTMLInputElement, '50,000');
    await type($$('.tk-sheet .dk-in input')[1] as HTMLInputElement, 'BAG-0412');
    expect(txt('.tk-sheet .dk-wait')).toBe('A manager approves on their own phone. You can take other bills meanwhile.');
    await tap('Drop Rs 50,000', '.tk-sheet__f');
    expect(fx.openRequests().map((r) => r.kind)).toEqual(['petty_cash']);
    // ⚠️ 05 v1.0.59 QA7-5 (R7-5): a drop goes to every manager — "Sent to a manager", never one name
    expect(txt('.tk-sheet .dk-wait b')).toBe('Sent to a manager · 0 min');
  });

  it('Urdu: petty cash from the Urdu table', async () => {
    setLanguage('ur');
    await desk();
    await tap('چھوٹا خرچ', '.dk-dock');
    expect(txt('.tk-sheet__h h2')).toBe('چھوٹا خرچ');
    expect($$('.tk-sheet .dk-seg button').map((b) => b.textContent)).toEqual(['کیش نکالا', 'کیش ڈالا', 'عملے کو ایڈوانس']);
  });
});

describe('[05 v1.0.43 DU-6] More on a bill (CHANGES §1: service charge, customer screen, CNIC / NTN, undo a free item)', () => {
  // ⚠️ 05 v1.0.50 S7: no "Service charge on / off" — Remove service charge (manager) only when the bill carries one
  it('[05 v1.0.50 S7] More lists the bill’s extra actions (no service charge on / off); the customer screen works from it', async () => {
    const fx = await desk();
    await open('T7');
    await tap('More', '.dk-acts');
    // ⚠️ 05 v1.0.70 QA12-14: T7 has no free item → no "Undo a free item"
    expect($$('.tk-dlg .tk-mi').map((b) => b.textContent)).toEqual(['Show bill on customer screen']); // ⚠️ 05 v1.0.114 BD-1: "Customer CNIC / NTN" only above the amount (desk-bd-buyer.test.tsx)
    await tap('Show bill on customer screen', '.tk-dlg');
    expect(fx.lastScreen()).toBe('bill-seat-T7');
    expect($('.tk-dlg')).toBeNull();
  });

  it('[05 v1.0.70 QA12-14] "Undo a free item" only on a bill that has a free item', async () => {
    const fx = await desk();
    const t7 = [...fx.internals().bills.values()].find((b) => b.seed.id === 'T7')!;
    t7.lines[0] = [t7.lines[0]![0], t7.lines[0]![1], t7.lines[0]![2], 'comp'];
    await open('T7');
    await tap('More', '.dk-acts');
    expect($$('.tk-dlg .tk-mi').map((b) => b.textContent)).toContain('Undo a free item');
  });

  it('offline: the flows’ money actions are off (DU-27)', async () => {
    await desk({}, { online: false });
    await tap('Petty cash', '.dk-dock');
    expect($('.tk-sheet')).toBeNull();
  });
});

describe('[05 v1.0.43 DU-3] phone search shows today’s paid bill too (DeskSearchPhone)', () => {
  it('"8812" finds the open bill and the paid one, masked', async () => {
    await desk({ scenario: 'search', flows: 'paid_today' });
    for (const k of '8812') await press(k);
    await flush(8);
    expect($$('.dk-list .tk-sec').map((x) => x.textContent)).toEqual(['Phone ending 88121', 'Paid today1']);
    // A-2: the paid bill is not "part paid" (its paid money is the whole bill)
    const paid = $$('.dk-list .dk-row').at(-1)!;
    expect(paid.textContent).not.toContain('Part paid');
    expect(paid.textContent).not.toContain('Already paid');
  });
});
