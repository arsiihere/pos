import type { InventoryDayResponse } from '@pos/events';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import type { StaffApi } from '../../staff/api';
import { ShellContext, type Shell } from '../../staff/shell/hooks';
import type { InventoryApi } from '../api';
import { outcomeOf } from '../entry';
import { InventoryScreen } from '../InventoryScreen';
import { ALLOW, DAY_ID, dayView, fakeHub, isOrders, KEEPER, lost, MANAGER, NO_ORDERS, ok, refused, setValue, shellFor } from '../test-fixtures';
import { DAILY_SHEETS_PATH, dailySheetPath, type CloseApi } from './api';
import { CloseSection, recountQty, type ClosePage } from './CloseSection';
import { closeResult, fakeCloseHub, sheetDetail } from './test-fixtures';

// 08 v1.4 Part D §8.2, S13, S14, S18, tests #35 and #36, with the v1.0.1 patch (Dp-4 leftover = waste + recount on D in
// one action; Dp-7 no re-close, no note; Dp-9 the Close screen lists the last 14 sheets and opens one; Dp-10 / G-11 the
// unknown day; Dp-17 "Staff meal (voided)") and owner ruling G-16 (a) (test #36 re-pointed to the Close screen's list
// and detail). A component test over the shared wires (packages/events inventory/wire.ts) with fake hubs; the hub's
// numbers are shown as sent (G-7 / G-10).

let m: Mounted | null = null;
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  m?.unmount();
  m = null;
  setLanguage('en');
  window.localStorage.clear();
});

const IMRAN = () => shellFor(MANAGER, 'S-IMRAN');
const closedDay = (over: Partial<InventoryDayResponse> = {}) => dayView({ day_state: 'closed', ...over });

let sends = 0;
/** the Inventory screen's part for the section: which page shows. ⚠️ 08 v1.4.4 S1a-3: Close has a page of its own. */
function Host({ view, close, inventory, onChanged, onOpenDay }: { view: InventoryDayResponse; close: CloseApi; inventory: InventoryApi; onChanged: () => void; onOpenDay: (id: string) => void }) {
  const [page, setPage] = useState<ClosePage>(null);
  return (
    <CloseSection
      view={view}
      inventory={inventory}
      page={page}
      onPage={setPage}
      onHome={() => setPage(null)}
      onChanged={onChanged}
      onOpenDay={(id) => {
        onOpenDay(id);
        return Promise.resolve(true);
      }}
      onCount={null}
      api={close}
      closing={false}
      onClose={async (p) => outcomeOf(await close.close(p, `C${(sends += 1)}`))}
    />
  );
}

/** renders the section; a closed day without a sheet: its Close sheet page, opened from the card */
async function render(view: InventoryDayResponse, close: CloseApi, inventory: InventoryApi = fakeHub().api, shell: Shell = IMRAN(), onChanged: () => void = () => {}, onOpenDay: (id: string) => void = () => {}) {
  m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      <Host view={view} close={close} inventory={inventory} onChanged={onChanged} onOpenDay={onOpenDay} />
    </ShellContext.Provider>,
  );
  await flush();
  if (view.day_state === 'closed') m.click($('.inv__closeopen') ?? document.createElement('i'));
  await flush();
  return m;
}

/** S1a-6: the sheet's grams in kg from 100 up, zero as "0" */
const kg = (g: number) => (g === 0 ? '0' : `${(g / 1000).toLocaleString('en-US')} kg`);
const $ = (sel: string) => m!.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m!.container.querySelectorAll<HTMLElement>(sel)];
const has = (label: string) => m!.buttons().some((b) => (b.textContent ?? '').trim() === label);
const field = (name: string) => m!.container.querySelector<HTMLInputElement>(`[name="${name}"]`);
const sheetRow = (id: string) => $(`[data-sheet-item="${id}"]`);
const cell = (id: string, cls: string) => sheetRow(id)?.querySelector(`.${cls}`)?.textContent ?? null;
const textOf = (sel: string) => $(sel)?.textContent ?? null;
/** the sheet list, from the card on the Inventory page */
function openList() {
  if ($('.inv__showsheets') === null) press('Inventory', $('.inv-bar'));
  m!.click($('.inv__showsheets'));
}
/** presses the first button whose text contains `label` (within `within`): asserted present first */
function press(label: string, within?: ParentNode | null) {
  expect(within, `the place of "${label}"`).not.toBeNull();
  const scope = within ?? m!.container;
  const found = [...scope.querySelectorAll<HTMLElement>('button, [role="button"], a')].find((b) => (b.textContent ?? '').includes(label));
  expect(found, `button "${label}"`).toBeDefined();
  m!.click(found);
}

/** a staff api whose `query` answers the two sheet paths and whose `command` answers CloseDailySheet (the mount test) */
function staffApi(close = fakeCloseHub()) {
  const paths: string[] = [];
  const api = {
    query: (path: string) => {
      if (isOrders(path)) return NO_ORDERS; // 15 S-1: the row of the orders, not this screen's
      paths.push(path);
      if (path === DAILY_SHEETS_PATH) return close.api.sheets();
      return close.api.sheet(new URLSearchParams(path.split('?')[1]).get('business_day_id')!);
    },
    command: (type: string, p: never, o: { commandId: string }) => {
      paths.push(type);
      return close.api.close(p, o.commandId);
    },
  } as unknown as StaffApi;
  return { api, paths };
}

describe('[08d #35] Close (D§8.2, same screen as Inventory)', () => {
  it('[08d #35; Dp-9] mounted on the Inventory screen: Close for close-daily-sheet holders on a closed day without a sheet; the sheet list for close-daily-sheet or view-reports', async () => {
    const run = async (perms: Parameters<typeof shellFor>[0], view: InventoryDayResponse) => {
      const s = staffApi();
      m = mount();
      m.render(
        <ShellContext.Provider value={{ ...shellFor(perms, 'S-IMRAN'), api: s.api } as Shell}>
          <InventoryScreen api={fakeHub({ day: [ok(view)] }).api} />
        </ShellContext.Provider>,
      );
      await flush();
      const out = { close: $('.inv__closeopen') !== null, list: $('.inv__showsheets') !== null, paths: s.paths };
      m.unmount();
      m = null;
      return out;
    };
    expect(await run(KEEPER, closedDay())).toMatchObject({ close: false, list: false });
    expect(await run(MANAGER, closedDay())).toMatchObject({ close: true, list: true });
    expect(await run(MANAGER, dayView())).toMatchObject({ close: false, list: true }); // the open day: not closable
    expect(await run(MANAGER, closedDay({ sheet: { event_id: 'EV-S', flag_summary: { over: 0, under: 0, unreliable: 0, ok: 3 }, out_of_date: false } }))).toMatchObject({ close: false, list: true });
    expect(await run({ 'count-inventory': ALLOW, 'view-reports': ALLOW }, closedDay())).toMatchObject({ close: false, list: true });
    expect(await run({ 'count-inventory': ALLOW, 'view-reports': { grant: 'requires_approval', approver_role_ids: [], scope: 'branch' } }, closedDay())).toMatchObject({ close: false, list: true });

    // the routes: the device queries and the command, through the shell's api
    const s = staffApi();
    m = mount();
    m.render(
      <ShellContext.Provider value={{ ...IMRAN(), api: s.api } as Shell}>
        <InventoryScreen api={fakeHub({ day: [ok(closedDay())] }).api} />
      </ShellContext.Provider>,
    );
    await flush();
    openList();
    await flush();
    press('8 Dec');
    await flush();
    press('Daily sheets', $('.inv-bar'));
    press('Inventory', $('.inv-bar'));
    m!.click($('.inv__closeopen'));
    await flush();
    press('Close sheet');
    await flush();
    expect(s.paths).toEqual([DAILY_SHEETS_PATH, dailySheetPath('BD-2026-12-08'), 'CloseDailySheet']);
  });

  it('[08d #35; S14] missing raw and cooked counts listed; "after count — recount?" rows; Close sends only the day (no note, no supersedes)', async () => {
    const close = fakeCloseHub();
    const view = closedDay({ cooked_items: [{ ...dayView().cooked_items[0]!, count: null }] });
    await render(view, close.api);
    expect(textOf('.inv__missingnames')).toBe('Not counted yet: Paye, TP-1, PAYE-COOKED.');
    expect($$('.inv__afterrow').map((e) => e.textContent)).toEqual(['Beef']);
    expect(m!.text()).toContain('Entered after the count');
    expect(field('close-note')).toBeNull(); // Dp-7
    press('Close sheet');
    await flush();
    expect(close.sent('close')).toEqual([{ business_day_id: DAY_ID }]);
  });

  it('[08d #35; S14] moves after count: "Close without a recount" sends confirm_moves_after_count; the refusal names the items', async () => {
    const close = fakeCloseHub({ close: [refused(409, 'INVENTORY_MOVES_AFTER_COUNT', { stock_item_ids: ['BEEF'] }), ok(closeResult())] });
    await render(closedDay(), close.api);
    press('Close sheet');
    await flush();
    expect(textOf('.inv__closemsg')).toBe('Entered after the count: Beef — recount, or close without a recount');
    press('Close without a recount');
    press('Close sheet');
    await flush();
    expect(close.sent('close')).toEqual([{ business_day_id: DAY_ID }, { business_day_id: DAY_ID, confirm_moves_after_count: true }]);
    expect(close.ids('close')[0]).not.toBe(close.ids('close')[1]); // a new payload is a new command
  });

  it('[08e #38; S1a-8; Dp-4; QA P1-25] a refusal over a prepared item offers the recount only, names what is left, and goes with its fault', async () => {
    const close = fakeCloseHub({ close: [refused(409, 'INVENTORY_MOVES_AFTER_COUNT', { stock_item_ids: ['PAYE-COOKED'] }), refused(409, 'INVENTORY_MOVES_AFTER_COUNT', { stock_item_ids: ['BEEF', 'PAYE-COOKED'] })] });
    const inv = fakeHub().api;
    const shell = IMRAN();
    const cooked = dayView().cooked_items[0]!;
    const show = async (beef: boolean, paye: boolean) => {
      const view = closedDay({ a_items: closedDay().a_items.map((a) => ({ ...a, moves_after_count: a.stock_item_id === 'BEEF' && beef })), cooked_items: [{ ...cooked, moves_after_count: paye }] });
      if (m === null) return void (await render(view, close.api, inv, shell));
      m.render(
        <ShellContext.Provider value={shell}>
          <Host view={view} close={close.api} inventory={inv} onChanged={() => {}} onOpenDay={() => {}} />
        </ShellContext.Provider>,
      );
      await flush();
    };
    await show(false, true);
    press('Close sheet');
    await flush();
    expect(textOf('.inv__closemsg')).toBe('Entered after the count: PAYE-COOKED — recount');
    await show(true, true);
    press('Close sheet');
    await flush();
    expect(textOf('.inv__closemsg')).toBe('Entered after the count: Beef, PAYE-COOKED — recount, or close without a recount');
    // one of the two counted again: only the other is named; then the line goes
    await show(false, true);
    expect(textOf('.inv__closemsg')).toBe('Entered after the count: PAYE-COOKED — recount');
    await show(false, false);
    expect(textOf('.inv__closemsg')).toBeNull();
    expect(m!.text()).not.toContain('Entered after the count');
  });

  it('[08d #35; S14] refusals: counts missing by name; day not closed; has a sheet; a later sheet; G-11 no day', async () => {
    const close = fakeCloseHub({
      close: [
        refused(409, 'INVENTORY_COUNT_MISSING', { stock_item_ids: ['PAYE', 'PAYE-COOKED'] }),
        refused(409, 'INVENTORY_DAY_NOT_ALLOWED', { business_day_id: DAY_ID, reason: 'not_closed' }),
        refused(409, 'INVENTORY_DAY_NOT_ALLOWED', { business_day_id: DAY_ID, reason: 'has_sheet' }),
        refused(409, 'INVENTORY_DAY_NOT_ALLOWED', { business_day_id: DAY_ID, reason: 'later_sheet' }),
        refused(404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: null }),
      ],
    });
    await render(closedDay(), close.api);
    const texts: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      press('Close sheet');
      await flush();
      texts.push(textOf('.inv__closemsg') ?? '');
    }
    expect(texts).toEqual([
      'Count these first: Paye, PAYE-COOKED',
      'Close the business day first',
      'This day already has a sheet',
      'A later day already has a sheet',
      'No business day to close — start and close a day first',
    ]);
  });

  // ⚠️ Changed by 08 v1.4.5 S1b-6, S1b-8: the screen keeps the unanswered close; the card's "Try again" sends it again
  it('[08d #35; §6; 08 #47] a lost close: the card, after a remount too, sends the same command_id and opens the sheet; its last answer decides', async () => {
    const calls: string[] = [];
    let answer: unknown = lost;
    const staffApi = (view: InventoryDayResponse) => ({ query: (path: string) => isOrders(path) ? NO_ORDERS : Promise.resolve(ok(path.startsWith('/queries/receipts') ? { total: 0, receipts: [], next_cursor: null } : view)), command: (type: string, p: object, o: { commandId: string }) => (calls.push(`${type} ${JSON.stringify(p)} ${o.commandId}`), Promise.resolve(answer)) }) as unknown as StaffApi;
    const show = async () => {
      m = mount();
      m.render(
        <ShellContext.Provider value={{ ...IMRAN(), api: staffApi(closedDay()) }}>
          <InventoryScreen />
        </ShellContext.Provider>,
      );
      await flush();
    };
    await show();
    m!.click($('.inv__closeopen'));
    await flush();
    press('Close sheet');
    await flush();
    expect($('[data-entry]')!.textContent).toContain('Close sheet · 9 Dec · Imran');
    expect($('.inv__closemsg')).toBeNull();
    expect(($('.inv__closebtn') as HTMLButtonElement).disabled).toBe(true);
    m!.unmount();
    await show();
    answer = refused(409, 'INVENTORY_COUNT_MISSING', { stock_item_ids: ['PAYE'] });
    press('Try again');
    await flush();
    expect($('.inv__closemsg')!.textContent).toContain('Count these first: Paye');
    answer = lost;
    press('Close sheet');
    await flush();
    answer = ok(closeResult());
    press('Try again');
    await flush();
    await flush();
    expect($('.inv__closed')).not.toBeNull();
    expect($('[data-entry]')).toBeNull();
    const ids = calls.map((c) => c.split(' ').at(-1));
    expect(ids).toHaveLength(4);
    expect([ids[1] === ids[0], ids[2] === ids[0], ids[3] === ids[2]]).toEqual([true, false, true]);
  });

  it('[08d #35; S13; S18; Dp-17] the closed sheet: per item variance_flag beside the reasons, the sales_after_count text, the "Staff meal (voided)" column, each value labelled by unit_cost_source', async () => {
    let changed = 0;
    await render(closedDay(), fakeCloseHub().api, fakeHub().api, IMRAN(), () => (changed += 1));
    press('Close sheet');
    await flush();
    expect(changed).toBe(1); // the screen reads the day again
    expect(textOf('.inv__closed')).toContain('Sheet closed');
    expect($$('[data-sheet-item]').map((e) => e.getAttribute('data-sheet-item'))).toEqual(['PAYE', 'BEEF', 'TP1']);
    expect(cell('PAYE', 'inv__vflag')).toBe('By the numbersOver');
    expect(cell('PAYE', 'inv__staffmeal')).toBe('Staff meal (voided)0.25 kg');
    expect(cell('PAYE', 'inv__variance')).toBe('Difference+0.85 kg · +4.76%');
    expect(cell('PAYE', 'inv__value')).toBe("Rs 1,530 at today's cost");
    expect(cell('TP1', 'inv__value')).toBe('−Rs 900 at menu cost');
    expect(cell('TP1', 'inv__vflag')).toBe('By the numbersUnder');
    expect(cell('TP1', 'inv__flag')).toBe('Unreliable');
    expect(cell('BEEF', 'inv__value')).toBe('No cost');
    expect(cell('BEEF', 'inv__vflag')).toBe('By the numbersNo flag');
    expect(cell('BEEF', 'inv__opening')).toBe('Opening—');
    expect(cell('BEEF', 'inv__flag')).toBe('Unreliable');
    expect([...sheetRow('BEEF')!.querySelectorAll('.inv__reason')].map((e) => e.textContent)).toEqual([
      'No opening count yet', // S1a-15 D-7
      'No cost',
      '1.2 kg was used after the count.',
    ]);
    expect(cell('PAYE', 'inv__received')).toBe('Received18.5 kg');
    expect(cell('PAYE', 'inv__theoretical')).toBe('Recipes say17.85 kg');
    // ⚠️ 08 v1.4.4 S1a-10: the difference in words, the value without a sign
    expect(cell('PAYE', 'inv__words')).toBe('0.85 kg more used than the recipes say, Rs 1,530');
    expect(cell('TP1', 'inv__words')).toBe('0.3 kg less used than the recipes say, Rs 900');
    expect(cell('BEEF', 'inv__words')).toBe('No difference yet');
    expect(has('Close sheet')).toBe(false); // Dp-7: no second close, no note
  });

  it('[08d #35; Dp-7] a sheeted day: no Close, no "close again" form; an out-of-date mark only from the wire', async () => {
    const close = fakeCloseHub();
    await render(closedDay({ sheet: { event_id: 'EV-S', flag_summary: { over: 0, under: 0, unreliable: 0, ok: 3 }, out_of_date: true } }), close.api);
    expect(has('Close sheet')).toBe(false);
    expect(m!.text()).not.toMatch(/close again/i);
    expect(field('close-note')).toBeNull();
    openList();
    await flush();
    const rows = $$('.inv__sheet');
    expect(rows[0]!.querySelector('.inv__outofdate')).toBeNull();
    expect(rows[1]!.querySelector('.inv__outofdate')!.textContent).toBe('Out of date');
  });
});

describe('[08d #35] review fixes: last night\'s sheet (G-18 (a)), a reopened day (G-19 (a)), refusals', () => {
  const LAST = { business_day_id: 'DAY-PREV', business_date: '2026-12-08' };

  it('[08d #35; G-18 (a)] an open day with closable_day: "Close last night\'s sheet (<date>)" reads that day by id and its Close closes it', async () => {
    const s = staffApi();
    const hub = fakeHub({ day: [ok(dayView({ closable_day: LAST })), ok(closedDay({ business_day_id: 'DAY-PREV', business_date: '2026-12-08' }))] });
    m = mount();
    m.render(
      <ShellContext.Provider value={{ ...IMRAN(), api: s.api } as Shell}>
        <InventoryScreen api={hub.api} />
      </ShellContext.Provider>,
    );
    await flush();
    expect(has('Close sheet')).toBe(false); // the open day itself is not closable
    press('Close sheet 8 Dec');
    await flush();
    expect(hub.sent('day')).toEqual([null, 'DAY-PREV']);
    expect(textOf('.inv-bar h1')).toBe('Close sheet · 8 Dec');
    expect(has('Close sheet 8 Dec')).toBe(false);
    press('Close sheet');
    await flush();
    expect(s.paths).toEqual(['CloseDailySheet']);
  });

  it('[08d #35; G-18 (a)] "Close last night\'s sheet" only for close-daily-sheet holders, only on an open day with closable_day', async () => {
    const opened: string[] = [];
    await render(dayView({ closable_day: LAST }), fakeCloseHub().api, fakeHub().api, IMRAN(), () => {}, (id) => opened.push(id));
    press('Close sheet 8 Dec');
    expect(opened).toEqual(['DAY-PREV']);
    m!.unmount();
    await render(dayView({ closable_day: LAST }), fakeCloseHub().api, fakeHub().api, shellFor({ 'count-inventory': ALLOW, 'view-reports': ALLOW }, 'S-IMRAN'));
    expect(m!.text()).not.toContain('Close sheet 8 Dec');
    m!.unmount();
    await render(dayView(), fakeCloseHub().api);
    expect(m!.text()).not.toContain('Close sheet 8 Dec');
    m!.unmount();
    await render(closedDay({ closable_day: LAST }), fakeCloseHub().api);
    press('Inventory', $('.inv-bar'));
    expect(m!.text()).not.toContain('Close sheet 8 Dec');
  });

  it('[08d #35; G-19 (a); Dp-5] the static line "If the day was reopened, count again before closing" for close-daily-sheet holders', async () => {
    const line = 'If the day was reopened, count again before closing';
    await render(closedDay(), fakeCloseHub().api);
    expect(m!.text()).toContain(line);
    m!.unmount();
    await render(dayView(), fakeCloseHub().api);
    expect(m!.text()).toContain(line);
    m!.unmount();
    await render(closedDay(), fakeCloseHub().api, fakeHub().api, shellFor({ 'count-inventory': ALLOW, 'view-reports': ALLOW }, 'S-IMRAN'));
    expect(m!.text()).not.toContain(line);
  });

  it('[08d #35; Dp-7] a has_sheet or later_sheet refusal reads the day again; other refusals do not', async () => {
    let changed = 0;
    const close = fakeCloseHub({
      close: [
        refused(409, 'INVENTORY_COUNT_MISSING', { stock_item_ids: ['PAYE'] }),
        refused(409, 'INVENTORY_DAY_NOT_ALLOWED', { business_day_id: DAY_ID, reason: 'has_sheet' }),
        refused(409, 'INVENTORY_DAY_NOT_ALLOWED', { business_day_id: DAY_ID, reason: 'later_sheet' }),
      ],
    });
    await render(closedDay(), close.api, fakeHub().api, IMRAN(), () => (changed += 1));
    const seen: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      press('Close sheet');
      await flush();
      seen.push(changed);
    }
    expect(seen).toEqual([0, 1, 2]);
  });

  it('[08d #35; Dp-4; S14] "Close without a recount" is not offered when only cooked items were entered after the count; kept for a raw one', async () => {
    const onlyCooked = closedDay({
      a_items: dayView().a_items.map((a) => ({ ...a, moves_after_count: false })),
      cooked_items: [{ ...dayView().cooked_items[0]!, moves_after_count: true }],
    });
    const close = fakeCloseHub({ close: [refused(409, 'INVENTORY_MOVES_AFTER_COUNT', { stock_item_ids: ['PAYE-COOKED'] })] });
    await render(onlyCooked, close.api);
    expect($$('.inv__afterrow').map((e) => e.textContent)).toEqual(['PAYE-COOKED']);
    expect(m!.text()).toContain('Entered after the count');
    expect(m!.text()).not.toContain('Close without a recount');
    press('Close sheet');
    await flush();
    expect(textOf('.inv__closemsg')).toContain('PAYE-COOKED');
    expect(m!.text()).not.toContain('Close without a recount (');
    m!.unmount();
    await render(closedDay(), fakeCloseHub().api); // BEEF (raw) after the count
    expect(m!.text()).toContain('Close without a recount (');
  });
});

describe('[08d #35; Dp-4] the cooked-leftover prompt: waste + recount on D, one action', () => {
  it('[08d #35; Dp-4] recount = count − wasted (computed, never typed)', () => {
    expect(recountQty(14, { qty_num: 4, qty_den: 1 })).toEqual({ qty_num: 10, qty_den: 1 });
    expect(recountQty(14, { qty_num: 25, qty_den: 10 })).toEqual({ qty_num: 115, qty_den: 10 });
    expect(recountQty(14, { qty_num: 14, qty_den: 1 })).toEqual({ qty_num: 0, qty_den: 1 });
    expect(recountQty(14, { qty_num: 15, qty_den: 1 })).toBeNull(); // more than the count
  });

  it('[08e #38; S1a-8; QA P1-04, P1-06] a bad leftover number names the item and marks its box; the line goes when the box, or the reason, changes', async () => {
    await render(closedDay(), fakeCloseHub().api, fakeHub().api, IMRAN(), () => {});
    press('Leftover thrown away', $('[data-leftover="PAYE-COOKED"]'));
    const foot = () => textOf('.inv-dlg__f');
    for (const [typed, text] of [['abc', 'PAYE-COOKED: enter a number'], ['0', 'PAYE-COOKED: quantity must be more than 0']] as const) {
      setValue(field('leftover-qty'), typed);
      press('Save waste and recount');
      expect(foot()).toContain(text);
      expect(field('leftover-qty')!.getAttribute('aria-invalid')).toBe('true');
      setValue(field('leftover-qty'), '4');
      expect(foot()).not.toContain(text);
      expect(field('leftover-qty')!.getAttribute('aria-invalid')).toBeNull();
    }
    press('Save waste and recount');
    expect(foot()).toContain('Pick a reason');
    press('Spoiled');
    expect(foot()).not.toContain('Pick a reason');
  });

  it('[08d #35; Dp-4] RecordWaste { stage: cooked, business_day_id: D } then RecordCount { business_day_id: D, qty = count − wasted }; no recount field', async () => {
    const inv = fakeHub();
    let changed = 0;
    await render(closedDay(), fakeCloseHub().api, inv.api, IMRAN(), () => (changed += 1));
    press('Leftover thrown away', $('[data-leftover="PAYE-COOKED"]'));
    expect(m!.container.querySelectorAll('[name^="recount"]').length).toBe(0);
    setValue(field('leftover-qty'), '4');
    expect(textOf('.inv__recount')).toBe('Count becomes 10 pieces');
    press('Spoiled');
    press('Save waste and recount');
    await flush();
    expect(inv.calls.filter((c) => c.m !== 'day').map((c) => [c.m, c.arg])).toEqual([
      ['waste', { stage: 'cooked', business_day_id: DAY_ID, stock_item_id: 'PAYE-COOKED', unit_name: 'piece', qty_num: 4, qty_den: 1, reason: 'spoiled' }],
      ['count', { business_day_id: DAY_ID, entries: [{ stock_item_id: 'PAYE-COOKED', qty: { unit_name: 'piece', qty_num: 10, qty_den: 1 }, is_estimated: false }] }],
    ]);
    expect(changed).toBe(1);
    expect(field('leftover-qty')).toBeNull();
    // S1a-8 (QA P1-25): the pair is stored → "Saved", until the next action
    expect(textOf('.inv__leftsaved')).toBe('Saved');
    // S1a-8 (QA P2-01): it speaks of what was just done: the page left and opened again says nothing
    press('Inventory', $('.inv-bar'));
    m!.click($('.inv__closeopen'));
    await flush();
    expect($('.inv__closebtn')).not.toBeNull();
    expect(textOf('.inv__leftsaved')).toBeNull();
  });

  it('[08d #35; S1a-8] "Saved" of a leftover goes with the next action on the page', async () => {
    await render(closedDay(), fakeCloseHub().api, fakeHub().api);
    press('Leftover thrown away', $('[data-leftover="PAYE-COOKED"]'));
    setValue(field('leftover-qty'), '4');
    press('Spoiled');
    press('Save waste and recount');
    await flush();
    expect(textOf('.inv__leftsaved')).toBe('Saved');
    press('Leftover thrown away', $('[data-leftover="PAYE-COOKED"]'));
    expect(textOf('.inv__leftsaved')).toBeNull();
  });

  it('[08d #35; Dp-4; §6] the recount\'s reply lost: the retry re-sends the same waste and count (same ids, the frozen recount), even after the day shows the new count', async () => {
    const inv = fakeHub({ count: [lost, ok({ business_day_id: DAY_ID, counts: [] })] });
    await render(closedDay(), fakeCloseHub().api, inv.api);
    press('Leftover thrown away', $('[data-leftover="PAYE-COOKED"]'));
    setValue(field('leftover-qty'), '4');
    press('Spoiled');
    press('Save waste and recount');
    await flush();
    expect(textOf('[role="dialog"] .inv__msg')).toContain('trying again is safe');
    // the hub stored the recount: the day now shows 10; the retry must not recount 10 − 4
    m!.unmount();
    const after = closedDay({ cooked_items: [{ ...dayView().cooked_items[0]!, count: { qty_stock_units: 10, is_estimated: false, counted_by_name: 'Imran', counted_at: 0 } }] });
    await render(after, fakeCloseHub().api, inv.api);
    press('Save waste and recount');
    await flush();
    expect(inv.ids('waste')).toHaveLength(2);
    expect(inv.ids('waste')[1]).toBe(inv.ids('waste')[0]);
    expect(inv.ids('count')[1]).toBe(inv.ids('count')[0]);
    expect(inv.sent('count')[1]).toEqual(inv.sent('count')[0]);
    expect((inv.sent('count')[1] as { entries: { qty: { qty_num: number } }[] }).entries[0]!.qty.qty_num).toBe(10);
  });

  it('[08d #35; S19] a large leftover: "sure?" then the waste again with confirm_large (a new command)', async () => {
    const inv = fakeHub({ waste: [refused(422, 'INVENTORY_LARGE_QUANTITY', { stock_item_id: 'PAYE-COOKED', qty_stock_units: 12, max_seen: 2 }), ok({ waste_id: 'W1', qty_stock_units: 12, unit_cost: null })] });
    await render(closedDay(), fakeCloseHub().api, inv.api);
    press('Leftover thrown away', $('[data-leftover="PAYE-COOKED"]'));
    setValue(field('leftover-qty'), '12');
    press('Burnt');
    press('Save waste and recount');
    await flush();
    expect(m!.text()).toContain('Large quantity — sure?');
    press('Yes, save it');
    await flush();
    const wastes = inv.sent('waste') as { confirm_large?: boolean }[];
    expect(wastes.map((w) => w.confirm_large)).toEqual([undefined, true]);
    expect(inv.ids('waste')[1]).not.toBe(inv.ids('waste')[0]);
    expect(inv.sent('count')).toHaveLength(1);
  });

  it('[08d #35; Dp-4] more than the count: refused on the screen, nothing sent', async () => {
    const inv = fakeHub();
    await render(closedDay(), fakeCloseHub().api, inv.api);
    press('Leftover thrown away', $('[data-leftover="PAYE-COOKED"]'));
    setValue(field('leftover-qty'), '15');
    press('Spoiled');
    press('Save waste and recount');
    await flush();
    expect(textOf('[role="dialog"] .inv__msg')).toBe('More than the count (14 pieces)');
    expect(inv.calls.filter((c) => c.m !== 'day')).toEqual([]);
  });
});

describe('[08d #35; Dp-4] the cooked-leftover prompt: review fixes', () => {
  it('[08d #35; Dp-4] whole stock units only: a fraction is refused with a clear line, nothing sent; "4.0" is 4', async () => {
    const inv = fakeHub();
    await render(closedDay(), fakeCloseHub().api, inv.api);
    press('Leftover thrown away', $('[data-leftover="PAYE-COOKED"]'));
    setValue(field('leftover-qty'), '2.5');
    expect(textOf('.inv__recount')).toBeNull();
    press('Spoiled');
    press('Save waste and recount');
    await flush();
    expect(textOf('[role="dialog"] .inv__msg')).toBe('PAYE-COOKED: whole pieces only'); // S1a-15 D-6: the same words in every form
    expect(inv.calls.filter((c) => c.m !== 'day')).toEqual([]);
    setValue(field('leftover-qty'), '4.0');
    expect(textOf('.inv__recount')).toBe('Count becomes 10 pieces');
    press('Save waste and recount');
    await flush();
    expect(inv.sent('waste')).toMatchObject([{ qty_num: 4, qty_den: 1 }]);
    expect(inv.sent('count')).toMatchObject([{ entries: [{ qty: { qty_num: 10, qty_den: 1 } }] }]);
  });

  it('[08e #44; S1a-15 D-3] the leftover for "Other" needs a note: none or only spaces is refused at its box, nothing sent', async () => {
    const inv = fakeHub();
    await render(closedDay(), fakeCloseHub().api, inv.api);
    press('Leftover thrown away', $('[data-leftover="PAYE-COOKED"]'));
    setValue(field('leftover-qty'), '4');
    press('Other');
    for (const note of ['', '  ']) {
      setValue(field('leftover-note'), note);
      press('Save waste and recount');
      await flush();
      expect(textOf('[role="dialog"] .inv__msg')).toBe('Write why');
      expect(field('leftover-note')!.getAttribute('aria-invalid')).toBe('true');
    }
    press('Spoiled');
    expect(textOf('[role="dialog"] .inv__msg')).toBeNull();
    press('Other');
    setValue(field('leftover-note'), 'fell down');
    press('Save waste and recount');
    await flush();
    expect(inv.sent('waste')).toMatchObject([{ reason: 'other', note: 'fell down' }]);
  });

  it('[08d #35; Dp-4] the recount keeps the count\'s is_estimated', async () => {
    const inv = fakeHub();
    const est = closedDay({ cooked_items: [{ ...dayView().cooked_items[0]!, count: { qty_stock_units: 14, is_estimated: true, counted_by_name: 'Bilal', counted_at: 0 } }] });
    await render(est, fakeCloseHub().api, inv.api);
    press('Leftover thrown away', $('[data-leftover="PAYE-COOKED"]'));
    setValue(field('leftover-qty'), '3');
    press('Spoiled');
    press('Save waste and recount');
    await flush();
    expect(inv.sent('count')).toEqual([{ business_day_id: DAY_ID, entries: [{ stock_item_id: 'PAYE-COOKED', qty: { unit_name: 'piece', qty_num: 11, qty_den: 1 }, is_estimated: true }] }]);
  });

  it('[08d #35; Dp-4] the leftover needs close-daily-sheet, record-waste and count-inventory', async () => {
    const C = { 'close-daily-sheet': ALLOW };
    const shown = async (perms: Parameters<typeof shellFor>[0]) => {
      await render(closedDay(), fakeCloseHub().api, fakeHub().api, shellFor(perms, 'S-IMRAN'));
      const out = $('[data-leftover="PAYE-COOKED"]') !== null;
      m!.unmount();
      m = null;
      return out;
    };
    expect(await shown({ ...C, 'record-waste': ALLOW })).toBe(false);
    expect(await shown({ ...C, 'count-inventory': ALLOW })).toBe(false);
    expect(await shown({ 'record-waste': ALLOW, 'count-inventory': ALLOW, 'view-reports': ALLOW })).toBe(false);
    expect(await shown({ ...C, 'record-waste': ALLOW, 'count-inventory': ALLOW })).toBe(true);
  });

  it('[08d #35; Dp-4] Cancel after the waste was stored: warns the waste is saved and a recount is needed; "Retry the recount" re-sends it (same ids)', async () => {
    const inv = fakeHub({ count: [lost, ok({ business_day_id: DAY_ID, counts: [] })] });
    let changed = 0;
    await render(closedDay(), fakeCloseHub().api, inv.api, IMRAN(), () => (changed += 1));
    press('Leftover thrown away', $('[data-leftover="PAYE-COOKED"]'));
    setValue(field('leftover-qty'), '4');
    press('Spoiled');
    press('Save waste and recount');
    await flush();
    press('Cancel', $('[role="dialog"]'));
    expect(m!.text()).toContain('The waste is saved');
    expect(m!.text()).toContain('The count still needs the recount');
    press('Retry the recount');
    await flush();
    expect(inv.ids('count')).toHaveLength(2);
    expect(inv.ids('count')[1]).toBe(inv.ids('count')[0]);
    expect(inv.sent('count')[1]).toEqual(inv.sent('count')[0]);
    expect(changed).toBe(1);
    expect(m!.text()).not.toContain('The waste is saved');
    expect(field('leftover-qty')).toBeNull();
  });

  it('[08d #35; Dp-4] Cancel after the waste was stored, then "Close anyway": the prompt closes; a waste never stored closes at once', async () => {
    const inv = fakeHub({ count: [lost] });
    await render(closedDay(), fakeCloseHub().api, inv.api);
    press('Leftover thrown away', $('[data-leftover="PAYE-COOKED"]'));
    setValue(field('leftover-qty'), '4');
    press('Spoiled');
    press('Save waste and recount');
    await flush();
    press('Cancel', $('[role="dialog"]'));
    press('Close anyway');
    expect(field('leftover-qty')).toBeNull();
    expect(m!.text()).not.toContain('The waste is saved');
    // nothing sent yet: Cancel closes without a warning
    press('Leftover thrown away', $('[data-leftover="PAYE-COOKED"]'));
    press('Cancel', $('[role="dialog"]'));
    expect(field('leftover-qty')).toBeNull();
    expect(m!.text()).not.toContain('The waste is saved');
  });
});

describe('[08d #36] the Close screen\'s last-14 list and sheet detail (G-16 (a); Dp-9)', () => {
  it('[08d #36] the list shows the last 14 sheets: the 15th (older) is not in it; each row has its flag summary', async () => {
    const close = fakeCloseHub();
    await render(closedDay(), close.api);
    expect(close.calls).toEqual([]); // read when opened
    openList();
    await flush();
    const rows = $$('.inv__sheet');
    expect(rows).toHaveLength(14);
    expect(rows.map((r) => r.getAttribute('data-day'))[0]).toBe('BD-2026-12-08');
    expect(rows.map((r) => r.getAttribute('data-day'))).toContain('BD-2026-11-25');
    expect(rows.map((r) => r.getAttribute('data-day'))).not.toContain('BD-2026-11-24');
    expect(rows[0]!.querySelector('.inv__summary')!.textContent).toBe('Over 1 · Under 0 · Unreliable 2 · OK 0');
  });

  it('[08d #36; S18] the detail\'s values equal the sheet\'s; each cost value labelled by unit_cost_source', async () => {
    const close = fakeCloseHub();
    await render(closedDay(), close.api);
    openList();
    await flush();
    press('8 Dec');
    await flush();
    expect(close.sent('sheet')).toEqual(['BD-2026-12-08']);
    const d = sheetDetail();
    expect(textOf('.inv__sheetday')).toBe('closed by Imran at 9:00 AM');
    expect(textOf('.inv-bar h1')).toBe('Sheet · 8 Dec');
    for (const it of d.sheet.items) {
      const r = sheetRow(it.stock_item_id)!;
      expect(r.querySelector('.inv__closing')!.textContent).toBe(`Closing${kg(it.closing)}`);
      expect(r.querySelector('.inv__sold')!.textContent).toBe(`Sold${kg(it.sold)}`);
      expect(r.querySelector('.inv__staffmeal')!.textContent).toBe(`Staff meal (voided)${kg(it.staff_meal)}`);
    }
    expect(cell('PAYE', 'inv__value')).toBe("Rs 1,530 at today's cost");
    expect(cell('TP1', 'inv__value')).toBe('−Rs 900 at menu cost');
    expect(cell('BEEF', 'inv__value')).toBe('No cost');
    expect(m!.text()).not.toContain('costs from the first close'); // 08d-3 (G-16 (a))
    press('Daily sheets', $('.inv-bar'));
    expect($$('.inv__sheet')).toHaveLength(14);
  });

  it('[08e #39; S1a-9; QA P1-11] the hub away: a read says so, never "the save may not have gone through"; it reads again on `reconnect`, only while its page shows', async () => {
    const listeners = new Set<(x: { kind: string }) => void>();
    const live = { subscribe: (f: (x: { kind: string }) => void) => (listeners.add(f), () => listeners.delete(f)) };
    const reconnect = async () => {
      listeners.forEach((f) => f({ kind: 'reconnect' }));
      await flush();
    };
    const good = fakeCloseHub();
    const [sheets, sheet] = [await good.api.sheets(), await good.api.sheet('BD-2026-12-08')];
    const close = fakeCloseHub({ sheets: [lost, sheets as never, lost, sheets as never], sheet: [lost, sheet as never] });
    await render(closedDay(), close.api, fakeHub().api, { ...IMRAN(), live } as unknown as Shell);
    openList();
    await flush();
    expect(textOf('.inv__sheetsmsg')).toBe("Can't reach the hub — what you typed stays on this device");
    await reconnect();
    expect($('.inv__sheetsmsg')).toBeNull();
    expect($$('.inv__sheet')).toHaveLength(14);
    press('8 Dec');
    await flush();
    expect(textOf('.inv__sheetsmsg')).toBe("Can't reach the hub — what you typed stays on this device");
    await reconnect();
    expect(textOf('.inv-bar h1')).toBe('Sheet · 8 Dec');
    await reconnect(); // nothing is waiting: no more reads
    expect([close.sent('sheets').length, close.sent('sheet').length]).toEqual([2, 2]);
    // left before the hub is back: the page stays closed
    m!.click($('.inv-bar__back'));
    m!.click($('.inv-bar__back'));
    openList();
    await flush();
    m!.click($('.inv-bar__back'));
    await reconnect();
    expect(close.sent('sheets')).toHaveLength(3);
    expect($('.inv-bar')).toBeNull();
  });

  it('[08d #36; Dp-10] a detail refusal: no sheet for the day, an unknown day', async () => {
    const close = fakeCloseHub({ sheet: [refused(404, 'INVENTORY_SHEET_NOT_FOUND', { business_day_id: 'BD-2026-12-08' }), refused(404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: 'BD-2026-12-07' })] });
    await render(closedDay(), close.api);
    openList();
    await flush();
    press('8 Dec');
    await flush();
    expect(textOf('.inv__sheetsmsg')).toBe('No sheet for this day');
    press('7 Dec');
    await flush();
    expect(textOf('.inv__sheetsmsg')).toBe('This business day was not found');
  });
});
