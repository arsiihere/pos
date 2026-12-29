import type { OwnerShortage } from '@pos/domain';
import type { StockShortageData, StockShortageDay } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matchOwnerRoute } from '../../../app/router';
import { setLanguage } from '../../../i18n';
import { en } from '../../../i18n/en';
import { ur } from '../../../i18n/ur';
import { BranchNames } from '../branch';
import { GuardProvider } from '../guard';
import { click, fail, fakeApi, mount, ok, type Mounted } from '../test-api';
import { StockShortage, StockShortageLine } from './StockShortage';

// 16 v0.2 K-2 to K-5b, K-8; tests K-T1 to K-T5, K-T7, K-T8 (the owner app's half), over a fake cloud. Pictures 65, 66.
let m: Mounted;
beforeEach(() => {
  sessionStorage.setItem('owner_access_token', 'A1');
  m = mount();
});
afterEach(() => {
  m.unmount();
  sessionStorage.clear();
  setLanguage('en');
});

const NAMES = { A: 'Chicken', B: 'Beef', C: 'Cheese', D: 'Rice', E: 'Onion', O: 'Cooking oil' };
const top = (stock_item_id: string, qty: number, value_minor: number, more: Partial<OwnerShortage['top'][number]> = {}): OwnerShortage['top'][number] => ({ stock_item_id, qty, stock_unit: 'g', value_minor, ...more });
const sheet = (more: Partial<OwnerShortage> = {}): OwnerShortage => ({ closed_at: 1, items: 11, limits: { pct_bp: 300, value_minor: 50_000 }, value_minor: 0, count: 0, top: [], unreliable: [], under: 0, ...more });
const SEVEN = sheet({
  value_minor: 1_005_000, count: 7, at_least: true, under: 1,
  top: [top('A', 2_400, 336_000), top('B', 1_500, 210_000, { at_least: true }), top('C', 1_100, 165_000), top('D', 2_800, 98_000), top('E', 6_000, 72_000)],
  unreliable: [{ stock_item_id: 'O', reason: 'sales_after_count' }],
});
const day = (business_date: string, state: StockShortageDay['state'], shortage: OwnerShortage | null = null, session_no: number | null = null): StockShortageDay => ({ business_day_id: `${business_date}/${session_no}`, business_date, session_no, state, shortage });
const answer = (days: StockShortageDay[], more: Partial<StockShortageData> = {}): StockShortageData => ({ branch_id: 'B1', has_items: true, not_live_since: null, utc_offset_ms: 18_000_000, days, names: NAMES, ...more });
/** 28 Dec 2026, 23:50 in the branch */
const AT = Date.UTC(2026, 11, 28, 18, 50);

/** the words without the isolates, with plain spaces */
const words = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/[\u2060\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
async function show(data: StockShortageData | Response) {
  const { api, calls } = fakeApi(() => (data instanceof Response ? data : ok(data)));
  await m.render(
    <BranchNames.Provider value={new Map([['B1', 'Gulberg'], ['B2', 'Johar Town']])}>
      <GuardProvider>
        <StockShortage api={api} branchId="B1" branchIds={['B1', 'B2']} onBranch={() => {}} />
      </GuardProvider>
    </BranchNames.Provider>,
  );
  return calls;
}
const cards = () => [...m.container.querySelectorAll('[data-day]')].map(words);
const one = async (s: OwnerShortage, more: Partial<StockShortageData> = {}) => {
  await show(answer([day('2026-12-28', 'sheet', s)], more));
  return cards()[0];
};

describe('16 v0.2 K-8 the page', () => {
  it('is a menu page of one branch and reads only that branch', async () => {
    expect(matchOwnerRoute('/stock-shortage')).toEqual({ name: 'stock_shortage' });
    const calls = await show(answer([]));
    expect(calls.map((c) => [c.method, c.url])).toEqual([['GET', '/v1/admin/stock-shortage?branch_id=B1']]);
    expect(words(m.container)).toContain('No days from this branch yet.');
  });

  it('[K-T1, K-T3] picture 65: the sum, the limits, five items, the rest as one line, less used, not reliable', async () => {
    expect(await one(SEVEN)).toBe(
      'Monday 28 DecRs 10,050At least this much more was used than the recipes say.Above your limits: 3 % and Rs 500' +
        'Chicken2.4 kg moreRs 3,360Beefat least 1.5 kg moreRs 2,100Cheese1.1 kg moreRs 1,650Rice2.8 kg moreRs 980Onion6 kg moreRs 720' +
        '2 more items: at least Rs 1,240' +
        '1 item: less used than the recipes say' +
        'Not reliable (1), not in the sumCooking oil: some was used after the count',
    );
  });

  it('[K-T8] to the paisa; small amounts, pieces, a limit that is not a whole percent; one more item', async () => {
    const text = await one(sheet({ value_minor: 60_207, count: 3, limits: { pct_bp: 250, value_minor: 50_050 }, top: [top('A', 90, 60_001), { ...top('B', 1, 105), stock_unit: 'piece' }] }));
    expect(text).toContain('Rs 602.07This much more was used than the recipes say.Above your limits: 2.5 % and Rs 500.50');
    expect(text).toContain('Chicken90 g moreRs 600.01Beef1 piece moreRs 1.05');
    expect(text).toContain('1 more item: Rs 1.01');
  });

  it("[K-T7] the sheet's two warnings stand on their row", async () => {
    expect(await one(sheet({ value_minor: 1, count: 1, top: [top('A', 1_000, 1, { unpriced: true, maybe_left_out: true })] }))).toContain(
      'Chicken1 kg moreSome had no bill amount: the rupees may be wrong.Part of it may be from items that are not in this calculation.Rs 0.01',
    );
  });

  it('[K-T1, K-T2] nothing above the limits; in 1 of 40; all not reliable, with one reason or with several; one item; a sheet without items', async () => {
    const doubt = (ids: string[], reason: OwnerShortage['unreliable'][number]['reason']) => ids.map((stock_item_id) => ({ stock_item_id, reason }));
    expect(await one(sheet())).toBe('Monday 28 Dec✓ Nothing above your limits');
    const many = await one(sheet({ items: 40, unreliable: doubt(Array.from({ length: 39 }, (_, n) => `X${n}`), 'baseline') }));
    expect(many).toContain('Monday 28 DecNothing above your limits in 1 of 40 items; 39 not reliableNot reliable (39)');
    expect(await one(sheet({ items: 2, unreliable: doubt(['A', 'B'], 'no_cost') }))).toBe('Monday 28 DecNot reliable: all 2 itemsNo cost is set.');
    expect(await one(sheet({ items: 2, unreliable: doubt(['A', 'B'], 'baseline') }))).toBe('Monday 28 DecNot reliable: all 2 itemsFirst sheet: there was no count the night before.');
    expect(await one(sheet({ items: 2, unreliable: [...doubt(['A'], 'no_cost'), ...doubt(['O'], 'opening_used_after')] }))).toBe(
      'Monday 28 DecNot reliable: all 2 itemsChicken: no cost is setCooking oil: some was used after the count of the day before',
    );
    expect(await one(sheet({ items: 1, unreliable: doubt(['A'], 'no_cost') }))).toBe('Monday 28 DecNot reliable (1)Chicken: no cost is set');
    expect(await one(sheet({ items: 0 }))).toBe('Monday 28 DecThe sheet has no items.');
  });

  // PS8-04: "no count" is only said where there was no day before; a day that was counted but whose sheet was not closed
  // is not a day nobody counted. The words of the first sheet: picture 65.
  it('no opening: "First sheet" only when no sheet stands before it; a sheet before it that was not closed is said so', async () => {
    const none = sheet({ items: 2, unreliable: [{ stock_item_id: 'A', reason: 'baseline' }, { stock_item_id: 'B', reason: 'baseline' }] });
    for (const before of [day('2026-12-26', 'sheet', sheet()), day('2026-12-26', 'unknown')]) {
      await show(answer([day('2026-12-28', 'sheet', none), day('2026-12-27', 'no_sheet_late'), before]));
      expect(cards()[0]).toBe('Monday 28 DecNot reliable: all 2 itemsThe sheet before this one was not closed, so there was no opening count.');
    }
    await show(answer([day('2026-12-28', 'sheet', none), day('2026-12-27', 'no_sheet_late')]));
    expect(cards()[0]).toBe('Monday 28 DecNot reliable: all 2 itemsFirst sheet: there was no opening count.');
    await show(answer([day('2026-12-28', 'sheet', none), day('2026-12-27', 'unknown')]));
    expect(cards()[0]).toBe('Monday 28 DecNot reliable: all 2 itemsThere was no opening count.');
    // an item new on the list: its own line, on a day whose other items have one
    await show(answer([day('2026-12-28', 'sheet', sheet({ items: 2, unreliable: [{ stock_item_id: 'A', reason: 'baseline' }] })), day('2026-12-27', 'sheet', sheet())]));
    expect(cards()[0]).toContain('Chicken: there was no opening count');
  });

  it('[K-T4, K-T5] the days without a sheet, each in its own words; two sessions on one date', async () => {
    await show(answer([day('2026-12-29', 'open'), day('2026-12-28', 'no_sheet', null, 2), day('2026-12-28', 'no_sheet_late', null, 1), day('2026-12-27', 'unknown')]));
    expect(cards()).toEqual([
      'Tuesday 29 DecThe day is still open.',
      'Monday 28 Dec (2)Sheet not closedSo the shortage of this day is not known.',
      'Monday 28 Dec (1)Sheet was not closedSo the shortage of this day is not known.',
      'Sunday 27 DecNot knownThe branch did not send it for this day.',
    ]);
  });

  it('[K-T7] offline: what was so when the branch last reported; a day that can not be closed any more stays so', async () => {
    await show(answer([day('2026-12-28', 'open'), day('2026-12-27', 'no_sheet'), day('2026-12-26', 'no_sheet_late')], { not_live_since: AT }));
    expect(cards()).toEqual([
      'Monday 28 DecNot closed when the branch last reported, 11:50 PM',
      'Sunday 27 DecNot closed when the branch last reported, 28 Dec, 11:50 PM',
      'Saturday 26 DecSheet was not closedSo the shortage of this day is not known.',
    ]);
  });

  it('[K-T7] no items to count every day: the page says so, and shows no day; a failed read says so', async () => {
    await show(answer([day('2026-12-28', 'no_sheet')], { has_items: false }));
    expect(cards()).toEqual([]);
    // K-5b, PS8-03: and where to set it, by the name the switch has there
    expect(words(m.container)).toContain(`This branch has no items to count every day. Turn on "${en['stock_inv.a_item']}" for each item to count every day.`);
    const link = m.container.querySelector('.ss a');
    expect([words(link), link?.getAttribute('href')]).toEqual(['Stock items', '#/stock-items']);
    m.unmount(); m = mount();
    await show(fail(404, 'BRANCH_NOT_FOUND'));
    expect(m.container.querySelector('.pos-banner--danger')).not.toBeNull();
  });

  it('[K-T8] Urdu: the words of the pictures, each amount, date and quantity in one piece', async () => {
    setLanguage('ur');
    expect(await one(SEVEN)).toContain('پیر 28 دسمبرRs 10,050ریسیپی سے کم سے کم اتنا زیادہ مال لگا۔آپ کی حد سے اوپر: 3 % اور Rs 500Chicken2.4 کلو زیادہRs 3,360Beefکم سے کم 1.5 کلو زیادہ');
    const raw = m.container.textContent!;
    for (const piece of ['Rs\u00a010,050', '3\u00a0%', 'Rs\u00a0500', '28\u00a0دسمبر', '2.4\u00a0کلو', 'Rs\u00a01,240']) expect(raw).toContain(`\u2068${piece}\u2069`);
  });

  it('[K-T8] small amounts have their unit in Urdu too, PS8-05', async () => {
    setLanguage('ur');
    const text = await one(sheet({ count: 3, value_minor: 600, top: [top('A', 1, 300, { stock_unit: 'piece' }), top('B', 5, 200), top('C', 5, 100, { stock_unit: 'ml' })] }));
    for (const qty of ['1 عدد', '5 گرام', '5 ملی لیٹر']) expect(text).toContain(`${qty} زیادہ`);
  });
});

describe('16 v0.2 K-8 the home row (picture 66)', () => {
  const row = async (data: StockShortageData | Response, onOpen = () => {}) => {
    m.unmount(); m = mount();
    const { api } = fakeApi(() => (data instanceof Response ? data : ok(data)));
    await m.render(<StockShortageLine api={api} branchId="B1" onOpen={onOpen} />);
    return m.container.querySelector<HTMLAnchorElement>('[data-stock-shortage]');
  };

  it('the newest closed day, opening the page', async () => {
    const onOpen = vi.fn();
    const a = await row(answer([day('2026-12-29', 'open'), day('2026-12-28', 'sheet', SEVEN), day('2026-12-27', 'no_sheet_late')]), onOpen);
    expect(words(a)).toBe('Stock shortage, 28 DecAt least. 7 items, most: Chicken. 1 not reliable.Rs 10,050');
    expect(a!.getAttribute('href')).toBe('#/stock-shortage');
    await click(a!);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('every other state of that day', async () => {
    const text = async (d: StockShortageDay, more: Partial<StockShortageData> = {}) => words(await row(answer([d], more)));
    expect(await text(day('2026-12-27', 'no_sheet'))).toBe('Stock shortage, 27 Dec: sheet not closed');
    expect(await text(day('2026-12-28', 'no_sheet', null, 2), { not_live_since: AT })).toBe('Stock shortage, 28 Dec (2): not closed when the branch last reported, 11:50 PM');
    expect(await text(day('2026-12-27', 'unknown'))).toBe('Stock shortage, 27 Dec: not known');
    expect(await text(day('2026-12-27', 'sheet', sheet()))).toBe('Stock shortage, 27 DecNothing above your limits');
    expect(await text(day('2026-12-27', 'sheet', sheet({ items: 0 })))).toBe('Stock shortage, 27 DecThe sheet has no items.');
    expect(await text(day('2026-12-27', 'sheet', sheet({ items: 2, unreliable: [{ stock_item_id: 'A', reason: 'baseline' }] })))).toBe('Stock shortage, 27 DecNothing above your limits in 1 of 2 items; 1 not reliable');
    expect(await text(day('2026-12-27', 'sheet', sheet({ items: 1, unreliable: [{ stock_item_id: 'A', reason: 'baseline' }] })))).toBe('Stock shortage, 27 DecNot reliable (1)');
    expect(await text(day('2026-12-27', 'sheet', sheet({ count: 1, value_minor: 100, top: [top('A', 1, 100)] })))).toBe('Stock shortage, 27 Dec1 item: Chicken.Rs 1');
  });

  it('[K-T7] no row: no items to count, no closed day, a failed read', async () => {
    expect(await row(answer([day('2026-12-27', 'no_sheet')], { has_items: false }))).toBeNull();
    expect(await row(answer([day('2026-12-29', 'open')]))).toBeNull();
    expect(await row(fail(503, 'INTERNAL'))).toBeNull();
  });
});

describe('[16 v0.2 K-6] an open page and an open home follow the branch', () => {
  // PS8-01: both read once, so a sheet closed late stayed "not closed" beside live figures
  const before = answer([day('2026-12-28', 'no_sheet')]);
  const after = answer([day('2026-12-28', 'sheet', SEVEN)]);
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }));
  afterEach(() => void vi.useRealTimers());
  const minute = () => act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
  const open = async (what: 'page' | 'row') => {
    const now: { answer: StockShortageData | Response } = { answer: before };
    const { api, calls } = fakeApi(() => (now.answer instanceof Response ? now.answer : ok(now.answer)));
    await m.render(
      what === 'row' ? (
        <StockShortageLine api={api} branchId="B1" onOpen={() => {}} />
      ) : (
        <GuardProvider>
          <StockShortage api={api} branchId="B1" branchIds={['B1']} onBranch={() => {}} />
        </GuardProvider>
      ),
    );
    return { now, calls };
  };

  it.each(['page', 'row'] as const)('the %s: a sheet closed late shows within a minute', async (what) => {
    const { now } = await open(what);
    expect(words(m.container)).toMatch(/sheet not closed/i);
    now.answer = after;
    await minute();
    expect(words(m.container)).toContain('Rs 10,050');
    expect(words(m.container)).not.toMatch(/sheet not closed/i);
  });

  it.each(['page', 'row'] as const)('the %s: it is read again at once when the phone shows it again, never while hidden', async (what) => {
    const { now, calls } = await open(what);
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await minute();
    expect(calls).toHaveLength(1);
    hidden.mockRestore();
    now.answer = after;
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    expect(words(m.container)).toContain('Rs 10,050');
  });

  it('a later read that fails keeps the days and says so; the next good one takes the message away', async () => {
    const { now } = await open('page');
    now.answer = fail(503, 'INTERNAL');
    await minute();
    expect(cards()).toHaveLength(1);
    expect(m.container.querySelector('[role="alert"]')).not.toBeNull();
    now.answer = after;
    await minute();
    expect(m.container.querySelector('[role="alert"]')).toBeNull();
    expect(words(m.container)).toContain('Rs 10,050');
  });

  it('a later read that fails keeps the home row', async () => {
    const { now } = await open('row');
    now.answer = fail(503, 'INTERNAL');
    await minute();
    expect(words(m.container)).toContain('sheet not closed');
  });

  it('an access taken away takes the days away', async () => {
    const { now } = await open('page');
    now.answer = fail(403, 'PERMISSION_DENIED');
    await minute();
    expect(cards()).toHaveLength(0);
  });

  it('a closed page reads no more', async () => {
    const { calls } = await open('page');
    await m.render(<></>);
    await minute();
    expect(calls).toHaveLength(1);
  });
});

describe('[16 §1] the words', () => {
  // PS8-04: a night that was counted is never said to be uncounted, or half counted, for another reason
  it('no reason says that the count itself was missing or not complete', () => {
    for (const why of ['baseline', 'opening_incomplete'] as const) expect(en[`ss.why.${why}`]).not.toMatch(/no count|the count .*not complete/);
    expect(en['ss.why.cooked_excluded']).toMatch(/prepared item or its recipe/);
  });

  it('no theft, no loss, no role, no "no shortage"', () => {
    const own = (texts: Record<string, string>) => Object.entries(texts).filter(([k]) => k.startsWith('ss.')).map(([, v]) => v).join('\n');
    expect(own(en)).not.toMatch(/theft|stol|steal|\bloss\b|\blost\b|missing|manager|keeper|cashier|staff|no shortage/i);
    expect(own(ur)).not.toMatch(/چور|نقصان|غائب|مینیجر|کیشیئر|اسٹور کیپر|عملہ/);
  });
});
