import { ChangeDeliverySupplierPayload, JoinPettyCashPayload, PettyJoinsResponse, SupplierStatementResponse, UnjoinPettyCashPayload, type PettyJoin } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { lost, ok, refused, setValue } from '../inventory/test-fixtures';
import { ShellContext } from '../staff/shell/hooks';
import { SuppliersScreen } from './SuppliersScreen';
import { bill, came, fakeHub, line, page, pettyView, supplierShell, TODAY, type FakeHub } from './test-fixtures';

// 15 v0.3 §8 S-11, to the pictures 60 and 61: petty cash joined to deliveries on the Suppliers screen.

let m: Mounted;
let hub: FakeHub;
beforeEach(() => {
  m = mount();
  window.location.hash = '#/suppliers';
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
  document.querySelectorAll('.dlg, .scrim').forEach((x) => x.remove());
});
const plain = (s: string | null | undefined): string => (s ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');
const $ = (sel: string): HTMLElement | null => document.querySelector<HTMLElement>(sel);
const say = (sel = 'body'): string => plain($(sel)?.textContent);
const button = (text: string, within = 'body'): HTMLButtonElement => {
  const b = [...document.querySelectorAll<HTMLButtonElement>(`${within} button`)].filter((x) => plain(x.textContent).trim() === text).at(-1);
  if (b === undefined) throw new Error(`no button "${text}" in: ${say(within).slice(0, 600)}`);
  return b;
};
const click = async (el: Element | null): Promise<void> => {
  if (el === null) throw new Error('nothing to tap');
  await act(async () => (el as HTMLElement).click());
  await flush(6);
};
const tap = (text: string, within?: string) => click(button(text, within));
const box = (name: string) => $(`[name="${name}"]`) as HTMLInputElement;
const last = () => hub.sent.at(-1)!;

async function open(h: Partial<FakeHub> = {}) {
  hub = fakeHub({ petty: pettyView(), ...h });
  PettyJoinsResponse.parse(hub.petty); // the fixtures are the hub's own shape
  for (const p of Object.values(hub.pages)) SupplierStatementResponse.parse(p);
  m.render(
    <ShellContext.Provider value={supplierShell(hub)}>
      <SuppliersScreen inventory />
    </ShellContext.Provider>,
  );
  await flush(6);
}
const lists = async (h: Partial<FakeHub> = {}) => {
  await open(h);
  await click($('[data-petty-open]'));
};
const joinForm = async (h: Partial<FakeHub> = {}) => {
  await lists(h);
  await tap('Join', '[data-entry="P1"]');
};
const JOIN: PettyJoin = {
  join_id: 'J1', entry: { entry_id: 'P1', kind: 'advance', category_name: 'Goods', person_name: 'Sana', date: TODAY, given_minor: 300_000, spent_minor: 260_000 }, at: Date.UTC(2026, 11, 28, 6, 0), by_name: 'Hamza',
  parts: [{ bill_id: 'T', date: TODAY, supplier_id: 'KT', supplier_name: 'Karim Traders', items: [{ name: 'Tomatoes', unit_name: 'kg', qty_num: 5, qty_den: 1 }], order_no: 43, made_afterwards: true, amount_minor: 100_000, gone: false }],
  rest_other_minor: 0, undone: null,
};

describe('the two lists (picture 60)', () => {
  it('what is left of each entry, and the deliveries whose payment is not known', async () => {
    await lists();
    expect(say('h1')).toBe('Petty cash and goods');
    expect(say('[data-petty="entries"] h2')).toBe('Petty cash for goods, not joined (2)');
    expect([...document.querySelectorAll('[data-entry]')].map((x) => plain(x.textContent))).toEqual(['Sana, 28 Decgiven Rs 3,000, spent Rs 2,600Rs 2,600Join', 'Ice, 27 DecRs 100 of 600 leftRs 100Join']);
    expect(say('[data-petty="deliveries"] h2')).toBe('Deliveries, payment not known (3)');
    expect([...document.querySelectorAll('[data-delivery]')].map((x) => plain(x.textContent))).toEqual(['Tomatoes 5 kg28 Dec, order 43, made afterwardsRs 1,000', 'Garlic 4 kg28 Dec, order 44, made afterwardsRs 1,600', 'Coriander 1 kg26 Dec, order 36Rs 300']);
    expect(say()).toContain('Joining is not a must.');
    expect($('[data-petty="joins"]')).toBeNull();
  });

  it('no category ticked is said; a delivery of a known payment is not in the list; in Urdu', async () => {
    await lists({ petty: pettyView({ goods_chosen: false, entries: [], deliveries: [came('K', 'Beef', 2, 900, null, { not_known: false }), came('F', 'Beef', 2, null, null)] }) });
    expect(say('[data-petty="entries"]')).toContain('Choose in the owner app which petty cash is for goods.');
    expect(say('[data-petty="deliveries"]')).toBe('Deliveries, payment not known (1)Beef 2 kg28 DecNo amount yetJoining is not a must.');
    m.unmount();
    m = mount();
    setLanguage('ur');
    await lists();
    expect(say('[data-entry="P1"]')).toContain('دیے Rs 3,000، خرچ Rs 2,600');
    expect(say('[data-entry="P2"]')).toContain('Rs 600 میں سے 100 باقی');
    // "Rs" and its figure are one run, else Urdu turns them round
    expect($('[data-entry="P2"]')!.textContent).toContain('\u2066Rs\u00a0600\u2069');
  });
});

describe('the join (picture 61)', () => {
  it('ticked, each takes what is left of the money; nothing left; sent once', async () => {
    await joinForm();
    expect(say('h1')).toBe('What was bought with Rs 2,600?');
    await click(box('part.T'));
    expect(box('amount.T').value).toBe('1,000');
    expect(say('[data-left]')).toContain('Rs 1,600 is left.');
    await click(box('part.G'));
    expect(say('[data-left]')).toBe('Nothing left to join.');
    expect(say()).toContain('The drawer does not change. This money went out already.');
    await tap('Join');
    expect(last()).toMatchObject({ name: 'JoinPettyCash', payload: { entry_id: 'P1', seen_left_minor: 260_000, parts: [{ bill_id: 'T', amount_minor: 100_000 }, { bill_id: 'G', amount_minor: 160_000 }], rest_other: false } });
    JoinPettyCashPayload.parse(last().payload);
    expect(say('[role="status"]')).toContain('Joined.');
    expect(say('h1')).toBe('Petty cash and goods');
  });

  it('too much is stopped before it is sent; "The rest is not goods" alone is enough; nothing at all is not', async () => {
    await joinForm();
    await tap('Join');
    expect(say('[role="alert"]')).toContain('Tick a delivery');
    await click(box('part.C'));
    setValue(box('amount.C'), '400');
    await tap('Join');
    expect(say('[role="alert"]')).toContain('Only Rs 300 of this delivery is not joined yet.');
    setValue(box('amount.C'), '');
    await tap('Join');
    expect(say('[role="alert"]')).toContain('Write the amount.');
    await click(box('part.C'));
    await click(box('rest_other'));
    expect(hub.sent).toEqual([]);
    await tap('Join');
    expect(last().payload).toMatchObject({ parts: [], rest_other: true });
    JoinPettyCashPayload.parse(last().payload);
  });

  it('a delivery to follow says what comes first; the others stand behind one tap', async () => {
    await joinForm({ petty: pettyView({ deliveries: [came('F', 'Beef', 2, null, null), came('K', 'Rice', 9, 900, null, { not_known: false, supplier_name: 'Karim Traders' })] }) });
    expect(box('part.F').disabled).toBe(true);
    expect(say('[data-pick-delivery="F"]')).toContain('Write the amount of the delivery first.');
    expect($('[data-pick-delivery="K"]')).toBeNull();
    await tap('Other deliveries (1)');
    expect(say('[data-pick-delivery="K"]')).toContain('Karim Traders');
  });

  it('somebody was faster: who and when, and the form goes on with what is left', async () => {
    await joinForm({ answers: { JoinPettyCash: [refused(409, 'PETTY_CASH_CHANGED', { left_minor: 160_000, by: 'Hamza', at: Date.UTC(2026, 11, 28, 6, 20) })] } });
    await click(box('part.T'));
    hub.petty = pettyView({ entries: [{ ...pettyView().entries[0]!, left_minor: 160_000 }] });
    await tap('Join');
    expect(say('[role="alert"]')).toMatch(/^Hamza joined this at \d{1,2}:20/);
    expect(say('h1')).toBe('What was bought with Rs 1,600?');
    await tap('Join');
    expect(last().payload).toMatchObject({ seen_left_minor: 160_000, parts: [{ bill_id: 'T', amount_minor: 100_000 }] });
  });

  it('paid by other money already: asked once more; a lost answer sends the same join again', async () => {
    await joinForm({ answers: { JoinPettyCash: [refused(409, 'SUPPLIER_OVERPAID', { advance_minor: 100_000 }), lost, ok({ join_id: 'J', left_minor: 0 })] } });
    await click(box('part.T'));
    await tap('Join');
    expect(say('.inv-dlg')).toContain('Rs 1,000 of this is already paid.If you join it too, that money counts for their other bills, or stays with them as an advance.');
    await tap('Yes, join');
    const [, second] = hub.sent;
    expect(second!.payload).toMatchObject({ confirm_advance: true });
    await click(document.querySelector('.inv-dlg .btn--primary'));
    expect(last().id).toBe(second!.id);
    expect(last().payload).toEqual(second!.payload);
  });
});

describe('the goods in words (QA P8B-14; pictures 60, 61)', () => {
  const items = [{ name: 'Lemons', unit_name: 'piece', qty_num: 50, qty_den: 1 }, { name: 'Oil', unit_name: 'l', qty_num: 10, qty_den: 1 }, { name: 'Cola', unit_name: 'carton', qty_num: 5, qty_den: 1 }];
  const J = { ...JOIN, parts: [{ ...JOIN.parts[0]!, items }] };
  it('English: pieces and L; a unit the owner named stays', async () => {
    await lists({ petty: pettyView({ joins: [J] }) });
    expect(say('[data-join="J1"]')).toContain('Lemons 50 pieces, Oil 10 L, Cola 5 carton');
  });
  it('Urdu: Urdu units', async () => {
    setLanguage('ur');
    await lists({ petty: pettyView({ joins: [{ ...JOIN, parts: [{ ...JOIN.parts[0]!, items: [...items.slice(0, 2), { name: 'Tomatoes', unit_name: 'kg', qty_num: 5, qty_den: 1 }] }] }] }) });
    expect(say('[data-join="J1"]')).toContain('Lemons 50 عدد، Oil 10 لیٹر، Tomatoes 5 کلو');
  });
});

it('[O-21; QA P8B-34] a delivery that came for two orders names both', async () => {
  await lists({ petty: pettyView({ deliveries: [came('T', 'Tomatoes', 5, 1_000, 37, { order_nos: [37, 38] })] }) });
  expect(say()).toContain('orders 37 and 38');
  await tap('Join', '[data-entry="P1"]');
  expect(say('[data-pick-delivery="T"]')).toContain('orders 37 and 38');
});
it('[QA P8B-27] what was written with an entry stands with it: in both lists, while it is joined, and on the join', async () => {
  const [p1, p2] = pettyView().entries;
  await lists({ petty: pettyView({ entries: [{ ...p1!, words: 'eggs, corner shop' }, p2!], joins: [{ ...JOIN, entry: { ...JOIN.entry, words: 'ice' } }] }) });
  expect(say('[data-entry="P1"]')).toContain('eggs, corner shop');
  expect($('[data-entry="P2"] [data-words]')).toBeNull();
  expect(say('[data-join="J1"] [data-words]')).toBe('ice');
  await tap('Open', '[data-join="J1"]');
  expect(say('[data-join-detail] [data-words]')).toBe('ice');
  await click($('.inv-bar__back'));
  await tap('Join', '[data-entry="P1"]');
  expect(say('[data-form="join"] [data-words]')).toBe('eggs, corner shop');
});

describe('a join of a delivery that was undone (QA P8B-20)', () => {
  const part = JOIN.parts[0]!;
  it('the row says so, is grey, and what is free again is not in its sum', async () => {
    const all = { ...JOIN, parts: [{ ...part, gone: true }], rest_other_minor: 0 };
    const some = { ...JOIN, join_id: 'J2', parts: [{ ...part, gone: true }, { ...part, bill_id: 'G', amount_minor: 30_000, items: [{ name: 'Garlic', unit_name: 'kg', qty_num: 2, qty_den: 1 }] }], rest_other_minor: 0 };
    await lists({ petty: pettyView({ joins: [all, some] }) });
    expect($('[data-join="J1"]')!.className).toContain('is-off');
    expect(say('[data-join="J1"]')).toContain('Tomatoes 5 kg (this delivery was undone)');
    expect($('[data-join="J2"]')!.className).not.toContain('is-off');
    expect(say('[data-join="J2"]')).toContain('Tomatoes 5 kg (this delivery was undone), Garlic 2 kg');
    expect(say('[data-join="J2"] .kh-nw')).toBe('Rs 300');
  });
});

describe('a join opened and undone (O-33)', () => {
  it('from the list: what it was, why it goes, and that it stays in the record', async () => {
    const gone: PettyJoin = { ...JOIN, join_id: 'J2', undone: { by_name: 'Hamza', at: Date.UTC(2026, 11, 28, 20, 0), note: 'wrong delivery' } };
    await lists({ petty: pettyView({ joins: [JOIN, gone] }) });
    expect(say('[data-petty="joins"] summary')).toBe('Joined in the last 60 days (2)');
    await tap('Open', '[data-join="J1"]');
    expect(say('[data-join-detail]')).toContain('Tomatoes 5 kg, order 43');
    await tap('Undo this join');
    await tap('Undo this join');
    expect(say('[role="alert"]')).toContain('Write the reason.');
    setValue(box('note'), 'wrong delivery');
    await tap('Undo this join');
    expect(last()).toMatchObject({ name: 'UnjoinPettyCash', payload: { join_id: 'J1', note: 'wrong delivery' } });
    UnjoinPettyCashPayload.parse(last().payload);
    await tap('Open', '[data-join="J2"]');
    expect(say('[data-undone]')).toMatch(/^Undone joins stay in the record: Hamza, 2[89] Dec, wrong delivery$/);
  });

  const LINES = [line('d', TODAY, 'delivery', 10_000, { bill_id: 'B', amount_minor: 1_000_000, settle: 'later', receipt_event_id: 'R-B' }), line('p', TODAY, 'petty', -4_000, { entry_id: 'J1', bill_id: 'B', bill_date: TODAY, amount_minor: 600_000 })];
  const onPage = async (over = {}) => {
    await open({ pages: { KT: page(LINES, { bills: [bill('B', TODAY, 6_000, { petty_minor: 400_000, first_amount_minor: 1_000_000, ...over })] }) } });
    await click($('[data-supplier="KT"]'));
  };

  it('from the supplier\'s page: Rs 6,000 owed, "Paid from petty cash", its undo; the bill says both amounts', async () => {
    await onPage();
    expect(say('[data-balance]')).toContain('Rs 6,000');
    expect(say('[data-line="p"]')).toContain('Paid from petty cash');
    await click($('[data-line="d"] button'));
    expect(say('[data-bill-petty]')).toBe('Bill Rs 10,000, Rs 4,000 from petty cash');
    await click($('.inv-bar__back'));
    await click($('[data-line="p"] button'));
    await tap('Undo this join');
    setValue(box('note'), 'wrong delivery');
    await tap('Undo this join');
    expect(last()).toMatchObject({ name: 'UnjoinPettyCash', payload: { join_id: 'J1' } });
  });

  it('corrected below the joined part: how much more; a reduction does not call the join a correction', async () => {
    await onPage({ amount_minor: 0, open_minor: 0, petty_over_minor: 20_000 });
    await click($('[data-line="d"] button'));
    expect(say()).toContain('Bill Rs 3,800, Rs 4,000 from petty cash');
    expect(say()).toContain('Rs 200 more joined than the bill');
    m.unmount();
    m = mount();
    await onPage();
    await click($('[data-line="d"] button'));
    await tap('Reduce the bill');
    expect(say()).not.toContain('already corrected');
  });
});

it('[O-34] "already paid" by mistake: the same supplier, paid later, with a reason', async () => {
  const d = line('d', TODAY, 'delivery', 0, { bill_id: 'B', amount_minor: 1_000_000, settle: 'petty_cash', receipt_event_id: 'R-B' });
  await open({ pages: { KT: page([d], { bills: [bill('B', TODAY, 10_000, { settle: 'petty_cash', open_minor: 0, state: 'paid' })] }) } });
  await click($('[data-supplier="KT"]'));
  await click($('[data-line="d"] button'));
  await tap('Not paid from petty cash: pay later');
  setValue(box('note'), 'not this one');
  await tap('Save');
  expect(last()).toMatchObject({ name: 'ChangeDeliverySupplier', payload: { receipt_event_id: 'R-B', supplier_id: 'KT', settle: 'later', note: 'not this one' } });
  ChangeDeliverySupplierPayload.parse(last().payload);
});

it('[O-31; QA P8B-26] a part of an "already paid" bill: the line and its page name the part', async () => {
  const p = line('p', TODAY, 'petty', 0, { bill_id: 'B', bill_date: TODAY, amount_minor: 60_000, joined_minor: 40_000, settle: 'petty_cash', receipt_event_id: 'R-B', items: [{ name: 'Eggs', unit_name: 'piece', qty_num: 60, qty_den: 1 }], petty: { category_name: 'Supplies', person_name: null, date: TODAY, words: 'corner shop', bill_minor: 60_000 } });
  await open({ pages: { KT: page([p], { bills: [bill('B', TODAY, 600, { settle: 'petty_cash', open_minor: 0, state: 'paid' })] }) } });
  await click($('[data-supplier="KT"]'));
  expect(say('[data-line="p"]')).toContain('400 of the bill of 600');
  await click($('[data-line="p"] button'));
  expect(say('[data-line-detail]')).toMatch(/Eggs 60.*Bill28 Dec: Rs 600.*From petty cashRs 400.*Petty cashSupplies, 28 Dec, corner shop/);
});
