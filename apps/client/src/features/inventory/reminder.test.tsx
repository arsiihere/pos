import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import type { BusinessDayView, InventoryCountView } from '../billing/contracts';
import { DayClose } from '../desk/manager/DayClose';
import { ManagerHome } from '../desk/manager/ManagerHome';
import { checkRows, blockers } from '../desk/manager/day-check';
import { createManagerFixture, FIXTURE_TODAY, type ManagerFixture } from '../desk/testing/manager-fake';
import { ShellBanners } from '../staff/shell/ShellBanners';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { INVENTORY_SAVED, type InventoryApi } from './api';
import { InventoryScreen } from './InventoryScreen';
import { REMIND_MS, sheetLeft, useSheetLeft, type InventoryReminder } from './reminder';
import { DAY_ID, dayView, fakeHub, KEEPER, lost, MANAGER, ok, refused, setValue, shellFor } from './test-fixtures';

// 08 v1.4.7 §8.6, test #69 (08e S-4): the count reminders. They remind only: the day always closes and starts.

let m: Mounted;
beforeEach(() => {
  m = mount();
  window.localStorage.clear();
  window.location.hash = '';
});
afterEach(() => {
  m.unmount();
  vi.useRealTimers();
  setLanguage('en');
  window.localStorage.clear();
  window.location.hash = '';
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const plain = (s: string | null | undefined) => (s ?? '').replace(/[\u2066-\u2069]/g, '');
const say = (sel: string) => plain($(sel)?.textContent);

type Sheet = NonNullable<BusinessDayView['inventory_sheet']>;
const day = (over: Partial<NonNullable<BusinessDayView['day']>> = {}): NonNullable<BusinessDayView['day']> => ({ business_date: '2026-10-20', opened_at: 1, closed_at: 2, prev_closed_at: null, z_no: 7, prev_business_date: '2026-10-19', prev_z_no: 6, ...over });
const view = (s: Partial<Record<'not_counted' | 'needed' | 'z_no', number | null>> | null, over: Partial<NonNullable<BusinessDayView['day']>> = {}): BusinessDayView => ({
  day: day(over),
  ...(s === null ? {} : { inventory_sheet: { business_day_id: 'D20', business_date: '2026-10-20', not_counted: 3, needed: 3, ...s } as Sheet }),
});
const OPEN = { business_date: '2026-10-21', closed_at: null, z_no: null, prev_business_date: '2026-10-20', prev_z_no: 7 };
const remind = (v: BusinessDayView, over: Partial<InventoryReminder> = {}): InventoryReminder => ({ sheet: sheetLeft(v), device: true, sees: true, mayCount: true, mayClose: true, ...over });

const NOW = Date.UTC(2026, 10, 28, 9, 4);
const EXITS = { closeShift: true, ownShift: true, bill: true, requests: true, reports: true };
const props = (data: ManagerFixture) => ({ data, online: true, now: () => NOW, utcOffsetMs: 5 * 3_600_000, onNavigate: (path: string) => void (window.location.hash = path), toast: () => undefined });
async function dayClose(data: ManagerFixture, inventory?: InventoryReminder) {
  m.render(<DayClose {...props(data)} meName="Imran" exits={EXITS} {...(inventory === undefined ? {} : { inventory })} />);
  await flush(8);
}
/** a day ready to close, with this count */
function ready(count: InventoryCountView | undefined) {
  const data = createManagerFixture({ scenario: 'ready' });
  const base = data.dayCheck.bind(data);
  const now = { count };
  data.dayCheck = async () => {
    const r = await base();
    return r.ok ? ok({ ...r.data, ...(now.count === undefined ? {} : { inventory: now.count }) }) : r;
  };
  const reads = vi.fn(async () => ok(now.count));
  data.inventoryCount = reads;
  return { data, now, reads };
}
const THREE: InventoryCountView = { not_counted: 5, needed: 3, names: ['Beef mince', 'Chicken whole', 'Eggs'], total: 6 };
const ROW = '[data-check-row="inventory"]';

describe('[08 #69; E4-6] the checklist row', () => {
  it('each state; last; never in "to fix"', async () => {
    const r = await createManagerFixture({ scenario: 'ready' }).dayCheck();
    if (!r.ok) throw new Error('no check');
    const last = (inventory: InventoryCountView) => checkRows({ ...r.data, inventory }).at(-1)!;
    expect(last(THREE)).toMatchObject({ id: 'inventory', state: 'warn', text: 'inventory.remind.row_warn' });
    expect(last({ ...THREE, not_counted: 0, needed: 0, names: [] })).toMatchObject({ state: 'ok', n: 6 });
    expect(last({ unreadable: true })).toMatchObject({ state: 'warn' });
    expect(checkRows(r.data).some((x) => x.id === 'inventory')).toBe(false);
    for (const v of [THREE, { unreadable: true } as const]) expect(blockers({ ...r.data, inventory: v })).toBe(blockers(r.data));
  });

  it('its words, the Count button, and Close stays pressable', async () => {
    const { data } = ready(THREE);
    await dayClose(data, remind(view(null)));
    expect(say(`${ROW} b`)).toBe('Inventory count');
    expect(say(`${ROW} small`)).toBe('5 items not counted: Beef mince, Chicken whole, Eggs +2. Without a count, tonight and tomorrow have no shortage check.');
    expect($('#dk-close-word')).not.toBeNull();
    m.click(m.button('Count', $(ROW)!));
    expect(window.location.hash).toBe('#/inventory?page=count');
  });

  it('only a count-only item left: no shortage words; one item reads as one; not read; all counted', async () => {
    const { data, now } = ready({ not_counted: 1, needed: 0, names: ['Green sauce'], total: 4 });
    await dayClose(data, remind(view(null)));
    expect(say(`${ROW} small`)).toBe('1 item not counted: Green sauce.');
    const again = async (c: InventoryCountView) => {
      now.count = c;
      act(() => void window.dispatchEvent(new Event('focus')));
      await flush(4);
      return say(`${ROW} small`);
    };
    expect(await again({ unreadable: true })).toBe('The count could not be checked. Look in Inventory.');
    expect(await again({ not_counted: 0, needed: 0, names: [], total: 4 })).toBe('All 4 items are counted');
    expect($(`${ROW} button`)).toBeNull();
  });

  it('no button without the screen or with "Never allow"; an older hub has no row', async () => {
    for (const over of [{ device: false, sees: false }, { sees: false }, { mayCount: false }]) {
      await dayClose(ready(THREE).data, remind(view(null), over));
      expect($(ROW)).not.toBeNull();
      expect($(`${ROW} button`)).toBeNull();
      m.unmount();
      m = mount();
    }
    await dayClose(ready(undefined).data, remind(view(null)));
    expect($(ROW)).toBeNull();
  });

  it('Urdu', async () => {
    setLanguage('ur');
    await dayClose(ready(THREE).data, remind(view(null)));
    expect(say(`${ROW} small`)).toBe('5 چیزیں نہیں گنی گئیں: Beef mince، Chicken whole، Eggs +2۔ گنتی کے بغیر آج اور کل کی کمی کا حساب نہیں بنے گا۔');
  });
});

describe('[08 #69; E4-7] read again', () => {
  const type = (text: string) => setValue($('#dk-close-word') as HTMLInputElement, text);
  it('every 60 s while amber, not once it is green', async () => {
    vi.useFakeTimers();
    const { data, now, reads } = ready(THREE);
    await act(async () => {
      m.render(<DayClose {...props(data)} meName="Imran" exits={EXITS} inventory={remind(view(null))} />);
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(reads).toHaveBeenCalledTimes(0);
    now.count = { not_counted: 0, needed: 0, names: [], total: 6 };
    await act(() => vi.advanceTimersByTimeAsync(REMIND_MS));
    expect(reads).toHaveBeenCalledTimes(1);
    expect(say(`${ROW} small`)).toBe('All 6 items are counted');
    await act(() => vi.advanceTimersByTimeAsync(3 * REMIND_MS));
    expect(reads).toHaveBeenCalledTimes(1);
  });

  it('beside the close, which does not wait for it; a refusal stays on the screen when it answers late', async () => {
    const { data, reads } = ready(THREE);
    let answer: () => void = () => undefined;
    reads.mockImplementation(() => new Promise((r) => (answer = () => r(ok(THREE)))));
    const close = vi.fn(async () => ({ ok: false as const, error: { kind: 'api' as const, status: 409, code: 'DAY_CLOSE_BLOCKED', details: { reason: 'something_new' } } }));
    data.closeDay = close;
    await dayClose(data, remind(view(null)));
    type('CLOSE');
    m.click($('.dk-zone .tk-btn--danger'));
    await flush(4);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    const said = $('[role="alert"]')!.textContent;
    act(answer);
    await flush(4);
    expect($('[role="alert"]')!.textContent).toBe(said);
  });
});

describe('[08 #69; E4-8] the card after the close', () => {
  const CARD = '[data-inventory-reminder="card"]';
  const closed = (inventory: InventoryReminder) => {
    const data = createManagerFixture();
    data.today = async () => ok({ ...FIXTURE_TODAY, business_date: '2026-10-20', closed: { business_date: '2026-10-20', z_no: 7 } });
    data.dayCheck = async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'BUSINESS_DAY_NOT_OPEN', details: {} } });
    return dayClose(data, inventory);
  };
  it.each([
    ['not counted', {}, '3 items not counted for 20 OctCount before the next day is started. After that, the count is only an estimate.Count', 'day=D20&page=count'],
    ['counted', { not_counted: 0, needed: 0 }, 'The sheet of 20 Oct is not closed yetEverything is counted. Close the sheet to see what is short.Close sheet', 'day=D20&page=close'],
    ['a count-only item left', { not_counted: 2, needed: 0 }, 'The sheet of 20 Oct is not closed yet2 items not counted, the sheet can still close. Close the sheet to see what is short.Close sheet', 'day=D20&page=close'],
    ['not read', { not_counted: null }, 'The sheet of 20 Oct is not closed yetThe count could not be checked.Count', 'day=D20&page=count'],
  ])('%s', async (_, s, text, to) => {
    await closed(remind(view(s)));
    expect(say(CARD)).toBe(text);
    m.click($(`${CARD} button`));
    expect(window.location.hash).toBe(`#/inventory?${to}`);
  });

  it('QA P4-04: the day closed on another device while the checklist stands here: the closed day and its card, by itself', async () => {
    const { data } = ready(THREE);
    let reconnect = () => undefined as void;
    const stable = { ...props(data), live: (again: () => void) => ((reconnect = again), () => undefined) };
    const at = (dayOpen: 'open' | 'closed', v: BusinessDayView) => m.render(<DayClose {...stable} meName="Imran" exits={EXITS} dayOpen={dayOpen} inventory={remind(v)} />);
    at('open', view(null, OPEN));
    await flush(8);
    setValue($('#dk-close-word') as HTMLInputElement, 'CLO');
    data.today = async () => ({ ok: false, error: { kind: 'network' } });
    data.dayCheck = async () => ({ ok: false, error: { kind: 'network' } });
    at('closed', view({}));
    await flush(8);
    expect($('[data-day-closed-view]'), 'the read is lost').toBeNull();
    data.today = async () => ok({ ...FIXTURE_TODAY, business_date: '2026-10-20', closed: { business_date: '2026-10-20', z_no: 7 } });
    data.dayCheck = async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'BUSINESS_DAY_NOT_OPEN', details: {} } });
    act(() => reconnect());
    await flush(8);
    expect($('[data-day-closed-view]')).not.toBeNull();
    expect($('#dk-close-word')).toBeNull();
    expect(say(`${CARD} b`)).toBe('3 items not counted for 20 Oct');
  });

  it('QA P4-04: the day closed from here: the live news may come before the answer, and the done screen still follows', async () => {
    const { data } = ready(THREE);
    const stable = props(data);
    const at = (dayOpen: 'open' | 'closed') => m.render(<DayClose {...stable} meName="Imran" exits={EXITS} dayOpen={dayOpen} inventory={remind(view({}))} />);
    at('open');
    await flush(8);
    const close = data.closeDay.bind(data);
    let answer = () => undefined as void;
    data.closeDay = () => new Promise((done) => (answer = () => void close().then(done)));
    const check = vi.spyOn(data, 'dayCheck');
    setValue($('#dk-close-word') as HTMLInputElement, 'CLOSE');
    m.click($('.dk-zone .tk-btn--danger'));
    at('closed');
    await flush(4);
    expect($('.dk-zone'), 'the page waits for its own close').not.toBeNull();
    act(answer);
    await flush(8);
    expect($('[data-day-closed-view]')).toBeNull();
    expect(say('.tk-empty b')).toContain('28 Nov');
    expect(check).not.toHaveBeenCalled();
  });

  it('on the done screen too, once the reader has the day just closed', async () => {
    const { data } = ready(THREE);
    await dayClose(data, remind(view({}, OPEN))); // still the day before
    setValue($('#dk-close-word') as HTMLInputElement, 'CLOSE');
    m.click($('.dk-zone .tk-btn--danger'));
    await flush(8);
    expect($(CARD), 'an older day is not named as the one just closed').toBeNull();
    m.render(<DayClose {...props(data)} meName="Imran" exits={EXITS} inventory={remind(view({}))} />);
    await flush(4);
    expect(say(`${CARD} b`)).toBe('3 items not counted for 20 Oct');
  });

  it('another device says where; "Never allow" leaves the text without a button; two days on one date are told apart', async () => {
    await closed(remind(view({}), { device: false, sees: false }));
    expect(say(CARD)).toContain('Open Inventory on the tablet that has it.');
    expect($(`${CARD} button`)).toBeNull();
    await closed(remind(view({}), { mayCount: false }));
    expect(say(CARD)).not.toContain('Open Inventory');
    expect($(`${CARD} button`)).toBeNull();
    await closed(remind(view({ not_counted: 0, needed: 0 }), { mayClose: false }));
    expect($(`${CARD} button`)).toBeNull();
    await closed(remind(view({ z_no: 7 })));
    expect(say(`${CARD} b`)).toBe('3 items not counted for 20 Oct · DR-0007');
    expect(say(`${CARD} b .inv-remind__day`), 'QA P4-02: the date and its report number stay in one piece').toBe('20 Oct · DR-0007');
    await closed(remind(view({ z_no: 7, not_counted: 0, needed: 0 })));
    expect(say(`${CARD} b .inv-remind__day`)).toBe('20 Oct · DR-0007');
    await closed(remind(view(null)));
    expect($(CARD)).toBeNull();
  });
});

describe('[08 #69; E4-9, E4-10] the lines', () => {
  const banners = (inventory: InventoryReminder | null, dayState: 'open' | 'closed' = 'closed') =>
    m.render(<ShellBanners day={dayState} startDay={null} place={null} shift={null} onOpenShift={null} inventory={inventory} />);
  const LINE = '[data-inventory-reminder="start"]';
  it('under "Day not started": the count, the sheet, the day by name when two share a date; never while a day is open', () => {
    banners(remind(view({})));
    expect(say(LINE)).toBe('Last night: 3 items not counted. Count before you start the day. After that, the count is only an estimate.Count');
    expect($('.tk-banners')!.firstElementChild!.textContent).toContain('Day not started');
    m.click($(`${LINE} button`));
    expect(window.location.hash).toBe('#/inventory?day=D20&page=count');
    for (const s of [{ not_counted: 0, needed: 0 }, { not_counted: null }]) {
      banners(remind(view(s)));
      expect(say(`${LINE} > span`)).toBe('Last night’s sheet is not closed yet.');
    }
    banners(remind(view({ z_no: 7 })));
    expect(say(LINE)).toMatch(/^20 Oct · DR-0007: 3 items not counted\./);
    expect(say(`${LINE} .inv-remind__day`), 'QA P4-02').toBe('20 Oct · DR-0007');
    banners(remind(view({}, OPEN)));
    expect($(LINE)).toBeNull();
    banners(null);
    expect($(LINE)).toBeNull();
    banners(remind(view({})), 'open');
    expect($(LINE)).toBeNull();
  });

  it('the tools home while the next day is open', async () => {
    const home = async (inventory: InventoryReminder, dayOpen: 'open' | 'closed') => {
      m.render(<ManagerHome {...props(createManagerFixture())} requests={[]} can={{ today: true, trail: true, shifts: true, days: true, verify: true, audit: true, devices: false, test: false, close: true }} dayOpen={dayOpen} inventory={inventory} />);
      await flush(6);
      return say('[data-inventory-reminder="home"]');
    };
    expect(await home(remind(view({}, OPEN)), 'open')).toBe('The sheet of 20 Oct is not closed. Close it before today’s, or both days have no shortage check. 3 items not counted. A count made now is an estimate.Count');
    expect(await home(remind(view({ not_counted: 0, needed: 0 }, OPEN)), 'open')).toBe('The sheet of 20 Oct is not closed. Close it before today’s, or both days have no shortage check.Close sheet');
    expect(await home(remind(view({ z_no: 7 }, OPEN)), 'open')).toContain('The sheet of 20 Oct · DR-0007 is not closed.');
    expect(say('[data-inventory-reminder="home"] .inv-remind__day'), 'QA P4-02').toBe('20 Oct · DR-0007');
    expect(await home(remind(view({})), 'closed')).toBe('');
  });
});

describe('[08 #69; E4-11] one reader', () => {
  type Msg = { kind: 'reconnect' } | { kind: 'event'; event: { event_type: string } };
  const bus = () => {
    const to = new Set<(x: Msg) => void>();
    return { live: { subscribe: (f: (x: Msg) => void) => (to.add(f), () => to.delete(f)) } as unknown as Shell['live'], send: (x: Msg) => act(() => to.forEach((f) => f(x))) };
  };
  it('reads at sign-in, on the day events, a reconnect, a page seen again, a route, a save here, every 60 s while shown; a failed read keeps it', async () => {
    vi.useFakeTimers();
    let answer = ok(view({})) as Awaited<ReturnType<Parameters<typeof useSheetLeft>[0]['read']>>;
    const read = vi.fn(async () => answer);
    const b = bus();
    let shown = true;
    function Probe({ who, route }: { who: string | null; route: string }) {
      const s = useSheetLeft({ read, live: b.live, who, route, shown: () => shown });
      return <i>{s === null ? 'none' : String(s.not_counted)}</i>;
    }
    const at = async (who: string | null, route: string) => {
      m.render(<Probe who={who} route={route} />);
      await act(() => vi.advanceTimersByTimeAsync(1));
    };
    await at(null, '/a');
    expect(read).toHaveBeenCalledTimes(0);
    await at('S1', '/a');
    expect(read).toHaveBeenCalledTimes(1);
    expect(m.text()).toBe('3');
    const steps: Array<() => unknown> = [
      () => b.send({ kind: 'event', event: { event_type: 'BusinessDayClosed' } }),
      () => b.send({ kind: 'event', event: { event_type: 'BusinessDayOpened' } }),
      () => b.send({ kind: 'reconnect' }),
      () => act(() => void document.dispatchEvent(new Event('visibilitychange'))),
      () => act(() => void window.dispatchEvent(new Event(INVENTORY_SAVED))),
      () => at('S1', '/b'),
      () => act(() => vi.advanceTimersByTimeAsync(REMIND_MS)),
    ];
    for (const [i, step] of steps.entries()) {
      await step();
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(read, `step ${i}`).toHaveBeenCalledTimes(i + 2);
    }
    b.send({ kind: 'event', event: { event_type: 'OrderPlaced' } });
    expect(read).toHaveBeenCalledTimes(8);
    answer = lost as typeof answer;
    b.send({ kind: 'reconnect' });
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(m.text(), 'a failed read keeps what was shown').toBe('3');
    shown = false;
    await at('S1', '/b');
    await act(() => vi.advanceTimersByTimeAsync(3 * REMIND_MS));
    expect(read).toHaveBeenCalledTimes(9);
    await at('S2', '/b');
    expect(m.text(), 'another person starts from nothing').toBe('none');
  });
});

describe('[08 #69; E4-8a] the way there', () => {
  const screen = async (api: InventoryApi, permissions = MANAGER) => {
    m.render(
      <ShellContext.Provider value={shellFor(permissions)}>
        <InventoryScreen api={api} />
      </ShellContext.Provider>,
    );
    await flush(6);
  };
  const NIGHT = '01JDAY0000000000000000000N';
  const night = dayView({ business_day_id: NIGHT, business_date: '2026-12-08', day_state: 'closed' });
  const hub = (first: unknown[]) => {
    const h = fakeHub();
    const answers = [...first];
    const plainDay = h.api.day;
    h.api.day = (id) => {
      const p = plainDay(id);
      const next = answers.shift();
      return next === undefined ? p : p.then(() => next as never);
    };
    return h;
  };
  it('that day by its id; then the address is the plain one', async () => {
    window.location.hash = `#/inventory?day=${NIGHT}&page=count`;
    const h = hub([ok(night)]);
    await screen(h.api);
    expect(h.sent('day')).toEqual([NIGHT]);
    expect(say('.inv__day')).toContain('8 Dec');
    expect(window.location.hash).toBe('#/inventory');
  });

  it('the Close sheet page; without that right the count', async () => {
    window.location.hash = `#/inventory?day=${NIGHT}&page=close`;
    await screen(hub([ok(night)]).api);
    expect($('.inv__count')).toBeNull();
    m.unmount();
    m = mount();
    window.location.hash = `#/inventory?day=${NIGHT}&page=close`;
    await screen(hub([ok(night)]).api, KEEPER);
    expect($('.inv__count')).not.toBeNull();
  });

  it('a lost read, "Try again" and focus ask for the same id, never the default', async () => {
    window.location.hash = `#/inventory?day=${NIGHT}&page=count`;
    const h = hub([lost, lost, ok(night)]);
    await screen(h.api);
    expect(window.location.hash).toContain(NIGHT);
    act(() => void window.dispatchEvent(new Event('focus')));
    await flush(4);
    m.click(m.button('Try again'));
    await flush(6);
    expect(h.sent('day')).toEqual([NIGHT, NIGHT, NIGHT]);
    expect(say('.inv__day')).toContain('8 Dec');
  });

  it('a refused id, or a day with a sheet by now, opens the default day', async () => {
    for (const first of [refused(404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: NIGHT }), ok({ ...night, sheet: { closed_at: 1, closed_by_name: 'Bilal' } })]) {
      window.location.hash = `#/inventory?day=${NIGHT}&page=close`;
      const h = hub([first]);
      await screen(h.api);
      expect(h.sent('day')).toEqual([NIGHT, null]);
      expect(say('.inv__day')).toContain('9 Dec');
      expect(window.location.hash).toBe('#/inventory');
      m.unmount();
      m = mount();
    }
  });

  it('a refused id is not asked for again when the default is lost too', async () => {
    window.location.hash = `#/inventory?day=${NIGHT}&page=count`;
    const h = hub([refused(404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: NIGHT }), lost]);
    await screen(h.api);
    m.click(m.button('Try again'));
    await flush(6);
    expect(h.sent('day')).toEqual([NIGHT, null, null]);
    expect(say('.inv__day')).toContain('9 Dec');
  });

  it('an Undo left open does not cover the count either', async () => {
    const h = fakeHub();
    await screen(h.api, MANAGER);
    m.click(m.button('Undo'));
    expect($('.inv-dlg')).not.toBeNull();
    m.unmount();
    m = mount();
    window.location.hash = `#/inventory?day=${DAY_ID}&page=count`;
    await screen(h.api, MANAGER);
    expect(document.querySelector('.inv-dlg')).toBeNull();
    expect($('.inv__count')).not.toBeNull();
  });

  it('a waste form left open does not cover the count, and what was typed is kept', async () => {
    const h = fakeHub();
    await screen(h.api);
    m.click(m.button('Waste'));
    await flush();
    act(() => m.container.querySelector<HTMLInputElement>('[name="search.0"]')!.focus());
    m.click($('[data-picker="0"] [data-pick="BEEF"]'));
    setValue(m.container.querySelector<HTMLInputElement>('[name="qty.0"]'), '7');
    m.unmount();
    m = mount();
    window.location.hash = `#/inventory?day=${DAY_ID}&page=count`;
    await screen(h.api);
    expect($('.inv__count')).not.toBeNull();
    m.click(m.button('Waste'));
    await flush();
    expect(m.container.querySelector<HTMLInputElement>('[name="qty.0"]')!.value).toBe('7');
  });
});
