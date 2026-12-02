import type { HubConfigStatus, HubStockAnswer, HubStockItem, HubStockItemMeta, HubStockRow, HubStockRowMeta } from '@pos/events';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHubAdmin } from '../../../api/hub-admin';
import { t } from '../../../i18n';
import { StockApp } from './StockApp';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  sessionStorage.clear();
  // S55: kept counts live in localStorage; each test starts without any.
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  sessionStorage.clear();
  vi.useRealTimers();
});

const HOUR = 3_600_000;
const OFFSET = 5 * HOUR;
// Hub wall time 2026-10-<day> hh:mm at +5 h.
const hubAt = (day: number, h: number, m = 0) => Date.UTC(2026, 9, day, h, m) - OFFSET;

function meta(itemId: string, o: Partial<HubStockItemMeta> = {}): HubStockItemMeta {
  return {
    item_id: itemId,
    name: `Item ${itemId}`,
    group_label: null,
    category_id: 'C1',
    category_name: 'Mains',
    is_stock_tracked: true,
    out_of_stock_behaviour: 'cook_fresh',
    stock_item_ids: [itemId],
    item_windows: [],
    category_windows: [],
    ...o,
  };
}

function item(itemId: string, o: Partial<HubStockItem> = {}): HubStockItem {
  return { item_id: itemId, stock_item_ids: [itemId], is_available: true, unavailable_since: null, ...o };
}

// 01c §6.21: a stock item with the item's id, drawn by that item (the V1 view's shape).
function stockMeta(stockItemId: string, o: Partial<HubStockRowMeta> = {}): HubStockRowMeta {
  return {
    stock_item_id: stockItemId,
    name: `Item ${stockItemId}`,
    stock_unit: 'piece',
    carries_over: false,
    station_id: 'ST1',
    low_stock_threshold: null,
    has_tracked_drawers: true,
    drawers: [{ item_id: stockItemId, name: `Item ${stockItemId}`, variant_name: null, sale_unit: 'piece', quantity_per_sale_unit: 1 }],
    ...o,
  };
}

function stock(stockItemId: string, o: Partial<HubStockRow> = {}): HubStockRow {
  return { stock_item_id: stockItemId, on_hand: 5, reserved: 0, unit: 'piece', available: 5, level: 'ok', set_at: hubAt(25, 9, 30), ...o };
}

const OPEN_DAY = { business_date: '2026-10-25', opened_at: hubAt(25, 9), closed_at: null };

function answer(o: Partial<HubStockAnswer> = {}): HubStockAnswer {
  return {
    unchanged: false,
    manage_stock_scope: 'branch',
    config_version: 42,
    meta_version: `42.${hubAt(25, 9)}`,
    stock_version: 7,
    hub_time: { now_ms: hubAt(26, 0), utc_offset_ms: OFFSET },
    hub_local_date: '2026-10-26',
    business_day: OPEN_DAY,
    business_day_started_at: hubAt(25, 9),
    day_stale: false,
    day_stale_after_hours: 16,
    day_min_gap_hours: 4,
    stock_items_meta: [stockMeta('I1'), stockMeta('I2', { stock_unit: 'g' }), stockMeta('I3', { carries_over: true })],
    stock: [stock('I1'), stock('I2', { on_hand: 2000, unit: 'g', available: 2000 }), stock('I3')],
    items_meta: [meta('I1'), meta('I2'), meta('I3')],
    items: [item('I1'), item('I2'), item('I3')],
    ...o,
  };
}

// No day open: the last one closed at 01:10; counts of non-carrying items read 0.
function closed(o: Partial<HubStockAnswer> = {}): HubStockAnswer {
  return answer({
    meta_version: '42.0',
    stock_version: 9,
    business_day: { ...OPEN_DAY, closed_at: hubAt(26, 1, 10) },
    business_day_started_at: null,
    stock: [
      stock('I1', { available: 0, level: 'not_counted' }),
      stock('I2', { on_hand: 2000, unit: 'g', available: 0, level: 'not_counted' }),
      stock('I3'),
    ],
    ...o,
  });
}

const STATUS: HubConfigStatus = {
  tenant_id: 'T1',
  branch_id: 'B1',
  config_version: 42,
  snapshot_schema_version: 1,
  applied_at: hubAt(25, 8),
  directory_version: 2,
  last_poll: { outcome: 'applied', at: hubAt(26, 0) },
  last_problem: null,
  stuck_alerts: 0,
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function ok(result: unknown): Response {
  return json(200, { data: { command_id: 'x', event_ids: [], result } });
}

const DAY_NOT_OPEN = () =>
  json(409, { error: { code: 'BUSINESS_DAY_NOT_OPEN', message: 'x', details: {}, request_id: 'R' } });

// 04 §9: `{ reason: 'void_pending', voids (≤ 40), count }`.
const dayCloseBlocked = (
  count: number,
  voids: { alert_id: string; identifier: string; item: string; requester_name: string }[],
) =>
  json(409, {
    error: { code: 'DAY_CLOSE_BLOCKED', message: 'x', details: { reason: 'void_pending', voids, count }, request_id: 'R' },
  });

interface Sent {
  url: string;
  body: Record<string, unknown> | undefined;
}

// Stock answers in order (the last repeats); `command` answers each command by path.
// ⚠️ 01a v2.7.1 §8.2 (05 row A-5, R-37): the admin sign-in `permissions` as /admin or the stock login stored them;
// `null` = no stored permissions. Default: a manager who may close the day.
const MAY_CLOSE = '{"manage-devices":true,"manage-staff":true,"manage-fiscal-settings":false,"close-business-day":true}';

function fakeHub(stock: HubStockAnswer[], command: (name: string, n: number) => Response, permissions: string | null = MAY_CLOSE) {
  const sent: Sent[] = [];
  let commands = 0;
  const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body === undefined ? undefined : (JSON.parse(String(init.body)) as Record<string, unknown>);
    sent.push({ url, body });
    if (url.startsWith('/admin/queries/config-status')) return json(200, { data: STATUS });
    if (url.startsWith('/admin/queries/stock')) return json(200, { data: stock.length > 1 ? stock.shift() : stock[0] });
    if (url.startsWith('/admin/commands/')) return command(url.slice('/admin/commands/'.length), commands++);
    throw new Error(`no route for ${url}`);
  });
  sessionStorage.setItem('admin_session_token', 'AS1');
  sessionStorage.setItem('admin_staff_id', 'S_MGR');
  if (permissions !== null) sessionStorage.setItem('admin_permissions', permissions);
  const api = createHubAdmin({ fetch: fetchFn, readDeviceToken: async () => 'DT1', readDeviceId: async () => 'D1', onSignedOut: () => {} });
  return { api, sent };
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
}

// 01c §8: the count, Add and level are on the stock item's row.
function rowOf(itemId: string): HTMLElement {
  const row = container.querySelector<HTMLElement>(`[data-stock-item-id="${itemId}"]`);
  if (row === null) throw new Error(`row ${itemId} missing`);
  return row;
}

function field(itemId: string, name: 'on_hand' | 'add'): HTMLInputElement | null {
  return rowOf(itemId).querySelector<HTMLInputElement>(`[data-field="${name}"] input`);
}

function typeInto(input: HTMLInputElement | null, text: string): void {
  if (!input) throw new Error('input missing');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function buttons(scope: ParentNode, text: string): HTMLButtonElement[] {
  return [...scope.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent === text);
}

function saveButton(): HTMLButtonElement {
  // v1.1 (S54): the label carries the count ("Save 2 counts"); the button is found by its hook.
  const found = container.querySelector<HTMLButtonElement>('[data-save] button');
  if (found === null) throw new Error('save button missing');
  return found;
}

function button(scope: ParentNode, text: string): HTMLButtonElement {
  const found = buttons(scope, text)[0];
  if (found === undefined) throw new Error(`button ${text} missing`);
  return found;
}

async function tap(target: HTMLButtonElement): Promise<void> {
  await act(async () => target.click());
  await flush();
}

// Pulse (01a hand-off CHANGES §2): the app bar's ⋯ More menu holds the menu status and Close day.
async function openMore(): Promise<void> {
  const more = container.querySelector<HTMLButtonElement>('.pos-appbar .pos-more');
  if (more === null) throw new Error('More button missing');
  await tap(more);
}

function commands(sent: Sent[]): Sent[] {
  return sent.filter((s) => s.url.startsWith('/admin/commands/'));
}

const OPENED = { business_date: '2026-10-26', opened_at: hubAt(26, 1, 15), changed: true, reason: 'opened' };
const CLOSED = { business_date: '2026-10-25', opened_at: hubAt(25, 9), closed_at: hubAt(26, 1), changed: true, reason: 'closed' };

describe('/admin/stock business day', () => {
  it('[01a §10 #133 page part] Start day with no day open keeps typed counts; a 409 save shows it and re-sends with the same command_id; Close day asks first', async () => {
    let refuse = true;
    const { api, sent } = fakeHub([closed(), answer()], (name) => {
      if (name === 'set-precooked-stock' && refuse) {
        refuse = false;
        return DAY_NOT_OPEN();
      }
      if (name === 'open-business-day') return ok(OPENED);
      if (name === 'close-business-day') return ok(CLOSED);
      return ok({ items: [] });
    });
    act(() => root.render(<StockApp api={api} />));
    await flush();

    // No day open: the large Start day sits above the rows; the closed line shows.
    const start = container.querySelector<HTMLElement>('[data-start-day]');
    expect(start).not.toBeNull();
    expect(start!.compareDocumentPosition(rowOf('I1')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.textContent).toContain('Day closed at 01:10');
    expect(rowOf('I1').textContent).toContain(t('admin_stock.badge.not_counted'));
    // Pulse (01a hand-off StockMore): Close day is a More menu item; with no day open it is not there.
    await openMore();
    expect(buttons(container, t('admin_stock.day.close'))).toHaveLength(0);
    await openMore();

    // A save while no day is open → 409 → the action next to the save; the tap opens the day and
    // re-sends the save with the same command_id; the typed count is kept until it is saved.
    typeInto(field('I1', 'on_hand'), '7');
    await tap(saveButton());
    expect(container.querySelector('[data-start-day="retry"]')).not.toBeNull();
    expect(field('I1', 'on_hand')?.value).toBe('7');
    await tap(button(container.querySelector('[data-start-day="retry"]')!, t('admin_stock.day.start_and_save')));

    const sentCommands = commands(sent);
    expect(sentCommands.map((c) => c.url)).toEqual([
      '/admin/commands/set-precooked-stock',
      '/admin/commands/open-business-day',
      '/admin/commands/set-precooked-stock',
    ]);
    expect(sentCommands[1]?.body?.['payload']).toEqual({});
    expect(sentCommands[2]?.body?.['command_id']).toBe(sentCommands[0]?.body?.['command_id']);
    expect(sentCommands[2]?.body?.['payload']).toEqual({ entries: [{ stock_item_id: 'I1', on_hand: 7 }] });
    expect(container.querySelector('[data-start-day]')).toBeNull();

    // Day open: the line and Close day; Close day asks first, then sends CloseBusinessDay.
    expect(container.textContent).toContain('Day open: Sun 25 Oct since 09:00 (15 h)');
    await openMore();
    await tap(button(container.querySelector('[role="menu"]')!, t('admin_stock.day.close')));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain(t('admin_stock.day.close_confirm'));
    expect(commands(sent)).toHaveLength(3);
    await tap(button(container.querySelector('[role="dialog"]')!, t('admin_stock.day.close')));
    expect(commands(sent).at(-1)?.url).toBe('/admin/commands/close-business-day');
    expect(commands(sent).at(-1)?.body?.['payload']).toEqual({});
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('[01a §10 #156 page part] the category filter shows names; opened_recently names day_min_gap_hours', async () => {
    const twoHours = { day_min_gap_hours: 2 };
    const { api } = fakeHub(
      [
        answer({
          ...twoHours,
          items_meta: [meta('I1'), meta('I2', { category_id: 'C2', category_name: 'Breads' })],
          items: [item('I1'), item('I2')],
        }),
        answer(twoHours),
      ],
      () => ok({ ...CLOSED, closed_at: null, changed: false, reason: 'opened_recently' }),
    );
    act(() => root.render(<StockApp api={api} />));
    await flush();
    const options = [...container.querySelectorAll<HTMLOptionElement>(`select[aria-label="${t('admin_stock.category')}"] option`)];
    expect(options.map((o) => [o.value, o.textContent])).toEqual([
      ['', t('admin_stock.all_categories')],
      ['C1', 'Mains'],
      ['C2', 'Breads'],
    ]);

    await openMore();
    await tap(button(container.querySelector('[role="menu"]')!, t('admin_stock.day.close')));
    await tap(button(container.querySelector('[role="dialog"]')!, t('admin_stock.day.close')));
    expect(container.textContent).toContain('This day was started less than 2 h ago; nothing changed.');
  });

  it('[01a §8.2, S33] one tap on Start day sends OpenBusinessDay {} and keeps the typed counts; opened_recently on close says nothing changed', async () => {
    const { api, sent } = fakeHub([closed(), answer()], (name) => {
      if (name === 'open-business-day') return ok(OPENED);
      return ok({ ...CLOSED, closed_at: null, changed: false, reason: 'opened_recently' });
    });
    act(() => root.render(<StockApp api={api} />));
    await flush();
    typeInto(field('I2', 'on_hand'), '2.5');
    await tap(button(container.querySelector('[data-start-day]')!, t('admin_stock.day.start')));
    expect(commands(sent).map((c) => [c.url, c.body?.['payload']])).toEqual([['/admin/commands/open-business-day', {}]]);
    expect(field('I2', 'on_hand')?.value).toBe('2.5');

    await openMore();
    await tap(button(container.querySelector('[role="menu"]')!, t('admin_stock.day.close')));
    await tap(button(container.querySelector('[role="dialog"]')!, t('admin_stock.day.close')));
    expect(container.textContent).toContain('This day was started less than 4 h ago; nothing changed.');
  });

  it('[01a §10 #146 page part] the stale prompt: Close and start new day sends Close then Open with two command_ids; Keep this day open hides it', async () => {
    const stale = answer({ day_stale: true, hub_time: { now_ms: hubAt(26, 1, 1), utc_offset_ms: OFFSET } });
    const { api, sent } = fakeHub([stale], (name) => (name === 'open-business-day' ? ok(OPENED) : ok(CLOSED)));
    act(() => root.render(<StockApp api={api} />));
    await flush();

    const prompt = container.querySelector<HTMLElement>('[data-stale-prompt]');
    expect(prompt?.textContent).toContain("Yesterday's day is still open since 09:00. Close it and start a new day?");
    expect(prompt!.compareDocumentPosition(rowOf('I1')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await tap(button(prompt!, t('admin_stock.stale.close_and_start')));
    const sentCommands = commands(sent);
    expect(sentCommands.map((c) => c.url)).toEqual(['/admin/commands/close-business-day', '/admin/commands/open-business-day']);
    expect(sentCommands[0]?.body?.['command_id']).not.toBe(sentCommands[1]?.body?.['command_id']);

    // Still stale on the next answer (the fake keeps it): Keep this day open hides it until a reload.
    expect(container.querySelector('[data-stale-prompt]')).not.toBeNull();
    await tap(button(container.querySelector('[data-stale-prompt]')!, t('admin_stock.stale.keep')));
    expect(container.querySelector('[data-stale-prompt]')).toBeNull();
    expect(commands(sent)).toHaveLength(2);
  });

  it('[01a §10 #198, 04 §4.5 A-1, G-21] a 409 DAY_CLOSE_BLOCKED on Close day shows the count text and one list row per void (identifier · item · requester)', async () => {
    const blocked = dayCloseBlocked(2, [
      { alert_id: 'A1', identifier: 'T4', item: 'Chicken Karahi', requester_name: 'Ali' },
      { alert_id: 'A2', identifier: '#12', item: 'Paye', requester_name: 'Sara' },
    ]);
    const { api, sent } = fakeHub([answer()], () => blocked);
    act(() => root.render(<StockApp api={api} />));
    await flush();

    await openMore();
    await tap(button(container.querySelector('[role="menu"]')!, t('admin_stock.day.close')));
    await tap(button(container.querySelector('[role="dialog"]')!, t('admin_stock.day.close')));
    const banner = [...container.querySelectorAll<HTMLElement>('.pos-banner')].find((b) =>
      b.textContent?.includes('2 void requests are still open — answer them first'),
    );
    expect(banner).toBeDefined();
    expect([...banner!.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'T4 · Chicken Karahi · Ali',
      '#12 · Paye · Sara',
    ]);
    expect(banner!.textContent).not.toContain('more');
    // 04 B03 (frame DayCloseBlocked): .pos-banner__list, the identifier an LTR island, no scroll for a short list
    const list = banner!.querySelector('ul.pos-banner__list')!;
    expect(list.classList.contains('pos-banner__list--scroll')).toBe(false);
    expect([...list.querySelectorAll('li .pos-ltr')].map((x) => x.textContent)).toEqual(['T4', '#12']);
    expect(commands(sent).map((c) => c.url)).toEqual(['/admin/commands/close-business-day']);
  });

  it('[01a §8.2, 04 §9, G-21] DAY_CLOSE_BLOCKED with count larger than the list (41 open, 40 listed) adds "and N more"', async () => {
    const voids = Array.from({ length: 40 }, (_, i) => ({
      alert_id: `A${i}`,
      identifier: `T${i + 1}`,
      item: 'Paye',
      requester_name: 'Ali',
    }));
    const { api } = fakeHub([answer()], () => dayCloseBlocked(41, voids));
    act(() => root.render(<StockApp api={api} />));
    await flush();

    await openMore();
    await tap(button(container.querySelector('[role="menu"]')!, t('admin_stock.day.close')));
    await tap(button(container.querySelector('[role="dialog"]')!, t('admin_stock.day.close')));
    const banner = [...container.querySelectorAll<HTMLElement>('.pos-banner')].find((b) =>
      b.textContent?.includes('41 void requests are still open — answer them first'),
    );
    expect(banner).toBeDefined();
    const rows = [...banner!.querySelectorAll('li')].map((li) => li.textContent);
    expect(rows).toHaveLength(41);
    expect(rows[0]).toBe('T1 · Paye · Ali');
    expect(rows[40]).toBe('and 1 more');
    // 04 B03 (frame DayCloseBlockedMore): the 40 rows scroll inside the banner; "and N more" stays under the list
    const lists = [...banner!.querySelectorAll('ul.pos-banner__list')];
    expect(lists).toHaveLength(2);
    expect(lists[0]!.classList.contains('pos-banner__list--scroll')).toBe(true);
    expect(lists[0]!.querySelectorAll('li')).toHaveLength(40);
    expect(lists[1]!.querySelector('li.more')?.textContent).toBe('and 1 more');
  });

  it.each([
    ['no details', {}],
    ['voids: [null]', { reason: 'void_pending', voids: [null], count: 1 }],
    ["count: 'x'", { reason: 'void_pending', voids: [], count: 'x' }],
  ])('[01a §8.2, 04 §9] DAY_CLOSE_BLOCKED with malformed details (%s) shows the generic error and no list', async (_, details) => {
    const blocked = json(409, { error: { code: 'DAY_CLOSE_BLOCKED', message: 'x', details, request_id: 'R' } });
    const { api } = fakeHub([answer()], () => blocked);
    act(() => root.render(<StockApp api={api} />));
    await flush();

    await openMore();
    await tap(button(container.querySelector('[role="menu"]')!, t('admin_stock.day.close')));
    await tap(button(container.querySelector('[role="dialog"]')!, t('admin_stock.day.close')));
    expect(container.textContent).toContain(t('errors.UNKNOWN'));
    expect(container.textContent).not.toContain('void requests are still open');
    expect(container.querySelectorAll('.pos-banner li')).toHaveLength(0);
  });

  // ⚠️ 01a v2.7 §8.2 (05 row A-5; 05 §3.13): 05's guard refuses with `shift_open` / `unbilled_orders`, listed like void_pending.
  const blockedWith = (details: Record<string, unknown>) =>
    json(409, { error: { code: 'DAY_CLOSE_BLOCKED', message: 'x', details, request_id: 'R' } });
  const closeDay = async () => {
    await openMore();
    await tap(button(container.querySelector('[role="menu"]')!, t('admin_stock.day.close')));
    await tap(button(container.querySelector('[role="dialog"]')!, t('admin_stock.day.close')));
  };
  const bannerWith = (text: string) => [...container.querySelectorAll<HTMLElement>('.pos-banner')].find((b) => b.textContent?.includes(text));

  it('[05 row A-5] [01a §8.2] DAY_CLOSE_BLOCKED shift_open lists one row per open shift (staff name, drawer); the singular for one', async () => {
    const shifts = [
      { shift_id: 'SH1', staff_name: 'Ali', opened_at: hubAt(25, 9), is_drawer: true },
      { shift_id: 'SH2', staff_name: 'Sara', opened_at: hubAt(25, 12), is_drawer: false },
    ];
    const answers = [blockedWith({ reason: 'shift_open', shifts, count: 2 }), blockedWith({ reason: 'shift_open', shifts: shifts.slice(0, 1), count: 1 })];
    const { api } = fakeHub([answer()], (_, n) => answers[n]!);
    act(() => root.render(<StockApp api={api} />));
    await flush();

    await closeDay();
    const banner = bannerWith('2 shifts are still open — close them first');
    expect(banner).toBeDefined();
    expect([...banner!.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Ali · drawer', 'Sara']);
    await closeDay();
    expect(container.textContent).toContain('1 shift is still open — close it first');
    expect([...container.querySelectorAll('.pos-banner li')].map((li) => li.textContent)).toEqual(['Ali · drawer']);
  });

  it('[05 row A-5] [01a §8.2] DAY_CLOSE_BLOCKED unbilled_orders lists one row per order (identifier LTR, open minutes) and "and N more"', async () => {
    const orders = [
      { order_id: 'O1', identifier: 'T4', total_minor: 125_000, placed_at: hubAt(25, 20), open_minutes: 95 },
      { order_id: 'O2', identifier: '#12', total_minor: 40_000, placed_at: hubAt(25, 21), open_minutes: 30 },
    ];
    const { api } = fakeHub([answer()], () => blockedWith({ reason: 'unbilled_orders', orders, count: 3 }));
    act(() => root.render(<StockApp api={api} />));
    await flush();

    await closeDay();
    const banner = bannerWith('3 orders are not billed yet — bill, cancel or carry them over first');
    expect(banner).toBeDefined();
    expect([...banner!.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['T4 · open 95 min', '#12 · open 30 min', 'and 1 more']);
    expect([...banner!.querySelectorAll('li .pos-ltr')].map((x) => x.textContent)).toEqual(['T4', '#12']);
  });

  it('[05 G-77, R-76] [01a §8.2] DAY_CLOSE_BLOCKED variance_pending lists one row per pending sign-off (staff name); the singular for one', async () => {
    const shifts = [
      { shift_id: 'SH1', staff_name: 'Ali', closed_at: hubAt(25, 21), alert_id: 'A1' },
      { shift_id: 'SH2', staff_name: 'Sara', closed_at: hubAt(25, 22), alert_id: 'A2' },
    ];
    const answers = [blockedWith({ reason: 'variance_pending', shifts, count: 2 }), blockedWith({ reason: 'variance_pending', shifts: shifts.slice(0, 1), count: 1 })];
    const { api } = fakeHub([answer()], (_, n) => answers[n]!);
    act(() => root.render(<StockApp api={api} />));
    await flush();

    await closeDay();
    const banner = bannerWith('2 cash difference sign-offs are still waiting — answer them first');
    expect(banner).toBeDefined();
    expect([...banner!.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Ali', 'Sara']);
    expect(container.textContent).not.toContain('void requests are still open');
    await closeDay();
    expect(container.textContent).toContain('1 cash difference sign-off is still waiting — answer it first');
    expect([...container.querySelectorAll('.pos-banner li')].map((li) => li.textContent)).toEqual(['Ali']);
  });

  it.each([
    ['an unknown reason', { reason: 'something_else', voids: [{ alert_id: 'A1', identifier: 'T1', item: 'Paye', requester_name: 'Ali' }], count: 1 }],
    ['shift_open without shifts', { reason: 'shift_open', count: 1 }],
    ['unbilled_orders with an empty list', { reason: 'unbilled_orders', orders: [], count: 1 }],
    ['variance_pending without shifts', { reason: 'variance_pending', count: 1 }],
  ])('[05 row A-5] DAY_CLOSE_BLOCKED with %s shows the generic error and no list', async (_, details) => {
    const { api } = fakeHub([answer()], () => blockedWith(details));
    act(() => root.render(<StockApp api={api} />));
    await flush();

    await closeDay();
    expect(container.textContent).toContain(t('errors.UNKNOWN'));
    expect(container.querySelectorAll('.pos-banner li')).toHaveLength(0);
  });

  describe('[05 row A-5, R-37] [01a v2.7.1 §6.18b / §6.19 / §8.2] Close day follows the sign-in permission close-business-day', () => {
    const stale = () => answer({ day_stale: true, hub_time: { now_ms: hubAt(26, 1, 1), utc_offset_ms: OFFSET } });
    const shown = async () => {
      await openMore();
      const menu = container.querySelector('[role="menu"]');
      const closeDay = menu === null ? 0 : buttons(menu as HTMLElement, t('admin_stock.day.close')).length;
      await openMore();
      return { closeDay, closeAndStart: container.querySelector('[data-stale-prompt]') !== null };
    };

    it('[05 #68 page part] close-business-day true → Close day and "Close it and start today" are shown', async () => {
      const { api } = fakeHub([stale()], () => ok({}));
      act(() => root.render(<StockApp api={api} />));
      await flush();
      expect(await shown()).toEqual({ closeDay: 1, closeAndStart: true });
    });

    it.each([
      ['false', '{"manage-devices":true,"manage-staff":true,"manage-fiscal-settings":false,"close-business-day":false}'],
      ['missing', '{"manage-devices":true,"manage-staff":true}'],
      ['not stored', null],
    ])('[05 #68 page part] close-business-day %s → no Close day and no "Close it and start today"', async (_, permissions) => {
      const { api } = fakeHub([stale()], () => ok({}), permissions);
      act(() => root.render(<StockApp api={api} />));
      await flush();
      expect(await shown()).toEqual({ closeDay: 0, closeAndStart: false });
      // the rows and Start day logic are untouched: the page still works
      expect(rowOf('I1')).not.toBeNull();
    });

    it('[05 #68 page part] a stored true but a hub 403 PERMISSION_DENIED (permissions changed mid-session) → the permission error text, day unchanged', async () => {
      const denied = json(403, {
        error: { code: 'PERMISSION_DENIED', message: 'x', details: { permission: 'close-business-day', grant: 'not_granted' }, request_id: 'R' },
      });
      const { api, sent } = fakeHub([answer()], () => denied);
      act(() => root.render(<StockApp api={api} />));
      await flush();
      await openMore();
      await tap(button(container.querySelector('[role="menu"]')!, t('admin_stock.day.close')));
      await tap(button(container.querySelector('[role="dialog"]')!, t('admin_stock.day.close')));
      expect(container.textContent).toContain(t('admin_stock.errors.PERMISSION_DENIED'));
      expect(commands(sent).map((c) => c.url)).toEqual(['/admin/commands/close-business-day']);
    });
  });

  it('[01a §10 #198, 04 §4.5 A-1] Close it and start today: a 409 DAY_CLOSE_BLOCKED on Close sends no OpenBusinessDay and shows the list', async () => {
    const stale = answer({ day_stale: true, hub_time: { now_ms: hubAt(26, 1, 1), utc_offset_ms: OFFSET } });
    const { api, sent } = fakeHub([stale], (name) =>
      name === 'open-business-day'
        ? ok(OPENED)
        : dayCloseBlocked(1, [{ alert_id: 'A1', identifier: 'T4 + T5', item: 'Paye', requester_name: 'Ali' }]),
    );
    act(() => root.render(<StockApp api={api} />));
    await flush();

    await tap(button(container.querySelector<HTMLElement>('[data-stale-prompt]')!, t('admin_stock.stale.close_and_start')));
    expect(commands(sent).map((c) => c.url)).toEqual(['/admin/commands/close-business-day']);
    // 04 v1.0.4 §8 Day close blocked (O9): the singular for count 1
    expect(container.textContent).toContain('1 void request is still open — answer it first');
    expect(container.textContent).not.toContain('1 void requests');
    expect([...container.querySelectorAll('.pos-banner li')].map((li) => li.textContent)).toEqual(['T4 + T5 · Paye · Ali']);
  });

  it('[01a S45] Add sends AddPrecookedStock for one row with the parsed quantity', async () => {
    const { api, sent } = fakeHub([answer()], () => ok({ items: [] }));
    act(() => root.render(<StockApp api={api} />));
    await flush();
    expect(field('I1', 'add')).not.toBeNull();

    typeInto(field('I2', 'add'), '1.5');
    typeInto(field('I1', 'add'), '3');
    await tap(button(rowOf('I2'), t('admin_stock.add')));
    const sentCommands = commands(sent);
    expect(sentCommands).toHaveLength(1);
    expect(sentCommands[0]?.url).toBe('/admin/commands/add-precooked-stock');
    expect(sentCommands[0]?.body).toMatchObject({
      command_type: 'AddPrecookedStock',
      payload: { entries: [{ stock_item_id: 'I2', quantity: 1500 }] },
    });
    expect(field('I2', 'add')?.value).toBe('');
    expect(field('I1', 'add')?.value).toBe('3');
  });

  it('[01a §8.2, S33] the day line turns warn only once the day is older than day_stale_after_hours, as day_stale does', async () => {
    // performance is frozen, so the hub clock stays at hub_time.
    vi.useFakeTimers({ toFake: ['performance'] });
    const dayLine = () =>
      // v1.1 (B11): the day line is the app bar's chip.
      [...container.querySelectorAll<HTMLElement>('.pos-chip')].find((b) => b.textContent?.startsWith('Day open'));
    const atExactly = answer({ hub_time: { now_ms: hubAt(26, 1), utc_offset_ms: OFFSET } });
    const { api } = fakeHub([atExactly], () => ok({ items: [] }));
    act(() => root.render(<StockApp api={api} />));
    await flush();
    expect(dayLine()?.textContent).toContain('(16 h)');
    expect(dayLine()?.classList.contains('pos-chip--ok')).toBe(true);
    act(() => root.unmount());

    root = createRoot(container);
    const later = answer({ hub_time: { now_ms: hubAt(26, 1, 1), utc_offset_ms: OFFSET } });
    const { api: api2 } = fakeHub([later], () => ok({ items: [] }));
    act(() => root.render(<StockApp api={api2} />));
    await flush();
    expect(dayLine()?.classList.contains('pos-chip--warn')).toBe(true);
  });

  it('[01a §8.2] an Add answered 409 BUSINESS_DAY_NOT_OPEN is re-sent with the same command_id after Start day', async () => {
    let refuse = true;
    const { api, sent } = fakeHub([closed(), answer()], (name) => {
      if (name === 'add-precooked-stock' && refuse) {
        refuse = false;
        return DAY_NOT_OPEN();
      }
      if (name === 'open-business-day') return ok(OPENED);
      return ok({ items: [] });
    });
    act(() => root.render(<StockApp api={api} />));
    await flush();

    typeInto(field('I2', 'add'), '1.5');
    await tap(button(rowOf('I2'), t('admin_stock.add')));
    expect(container.querySelector('[data-start-day="retry"]')).not.toBeNull();
    expect(field('I2', 'add')?.value).toBe('1.5');
    await tap(button(container.querySelector('[data-start-day="retry"]')!, t('admin_stock.day.start_and_save')));

    const sentCommands = commands(sent);
    expect(sentCommands.map((c) => c.url)).toEqual([
      '/admin/commands/add-precooked-stock',
      '/admin/commands/open-business-day',
      '/admin/commands/add-precooked-stock',
    ]);
    expect(sentCommands[2]?.body?.['command_id']).toBe(sentCommands[0]?.body?.['command_id']);
    expect(sentCommands[2]?.body?.['payload']).toEqual({ entries: [{ stock_item_id: 'I2', quantity: 1500 }] });
    expect(field('I2', 'add')?.value).toBe('');
  });

  it('[01a S33] after another device closes the day, the next refresh shows Start day and Available 0 for non-carrying rows, typed counts kept', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
    const { api } = fakeHub([answer(), closed()], () => ok({ items: [] }));
    act(() => root.render(<StockApp api={api} />));
    await flush();
    expect(container.querySelector('[data-start-day]')).toBeNull();
    typeInto(field('I1', 'on_hand'), '7');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    await flush();
    expect(container.querySelector('[data-start-day]')).not.toBeNull();
    expect(rowOf('I1').querySelector('.pos-list__num')?.textContent).toBe('0');
    expect(rowOf('I2').querySelector('.pos-list__num')?.textContent).toBe('0 kg');
    expect(rowOf('I3').querySelector('.pos-list__num')?.textContent).toBe('5');
    expect(field('I1', 'on_hand')?.value).toBe('7');
  });
});
