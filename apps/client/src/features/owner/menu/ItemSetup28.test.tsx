import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCloudAdmin, type Category, type MenuItem } from '../../../api/cloud-admin';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { GuardProvider } from '../guard';
import { ItemForm } from './ItemForm';

// 01a v2.20 (QA28, QA27 bugs #2, #3, #13): ST-1 no cooking time for an item that is not cooked by its own time;
// ST-2 an item sold nowhere says so; ST-3 a batch recipe can be made from the item form.

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem('owner_access_token', 'A1');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  sessionStorage.clear();
});

interface Call { method: string; url: string; body: unknown }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const station = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  station_id: id, name, location_label: null, station_type: 'slot', capacity: 4, freshness_window_ms: null, completion_mode: 'two_tap',
  archived_at: null, is_counter: false, programs: [] as unknown[], ...extra,
});
const KITCHEN = station('S1', 'Karahi');
const COUNTER = station('S3', 'Drinks counter', { is_counter: true });
const TANDOOR = () => station('S4', 'Tandoor', { station_type: 'batch', freshness_window_ms: 0, programs: [...tandoorPrograms] });
let tandoorPrograms: Array<{ program_id: string; name: string; cook_time_ms: number; archived_at: number | null }> = [];

function fakeApi() {
  const calls: Call[] = [];
  const api = createCloudAdmin({
    onLoggedOut: () => {},
    fetch: async (url, init) => {
      const call: Call = { method: init?.method ?? 'GET', url, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) };
      calls.push(call);
      if (call.method === 'GET' && url.endsWith('/stations')) return json(200, { data: { stations: [KITCHEN, COUNTER, TANDOOR()] } });
      if (call.method === 'POST' && url.includes('/programs')) {
        const body = call.body as { name: string; cook_time_ms: number };
        const program = { program_id: 'P9', name: body.name, cook_time_ms: body.cook_time_ms, archived_at: null };
        tandoorPrograms.push(program);
        return json(201, { data: { program } });
      }
      if (call.method === 'GET') return json(200, { data: {} });
      return json(201, { data: { item: { item_id: 'I9' } } });
    },
  });
  return { api, calls };
}

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
function setValue(el: Element | null | undefined, value: string) {
  if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLSelectElement)) throw new Error('field missing');
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}
const click = (el: Element | null | undefined) => { if (!(el instanceof HTMLElement)) throw new Error('element missing'); act(() => el.click()); };
const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);
const field = (name: string) => container.querySelector<HTMLInputElement | HTMLSelectElement>(`form [name="${name}"]`);
const buttonWith = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text);
const stationSelect = () => container.querySelector<HTMLSelectElement>('[data-route-branch="B1"] select[name="station_id"]');
async function submit() {
  await act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await flush();
}
const posted = (calls: Call[]) => calls.find((c) => c.method === 'POST' && c.url === '/v1/admin/menu-items')?.body as Record<string, unknown> | undefined;
const CATEGORIES: Category[] = [{ category_id: 'C1', name: 'Drinks', sort_order: 0, archived_at: null, availability_windows: [], goes_with: [] }];

async function renderNew(api: ReturnType<typeof fakeApi>['api']) {
  act(() => root.render(<GuardProvider><ItemForm api={api} item={null} taxClasses={[]} categories={CATEGORIES} branchIds={['B1']} onSaved={() => {}} onCancel={() => {}} /></GuardProvider>));
  await flush();
  setValue(field('name'), 'Water');
  setValue(field('price'), '80');
}
const readySwitch = () => container.querySelector<HTMLElement>('[data-section="ready-item"] [role="switch"]');

beforeEach(() => { tandoorPrograms = []; });

describe('[01a v2.20 ST-1] the cooking time is asked only when the item is cooked by its own time', () => {
  it('a ready item on a "Ready at once" station saves with no cooking time typed (QA27 #2)', async () => {
    const { api, calls } = fakeApi();
    await renderNew(api);
    click(readySwitch());
    expect(field('cook_minutes')).toBeNull();
    expect(q('[data-no-cook]')?.textContent).toContain(t('item.no_cook.ready'));
    setValue(stationSelect(), 'S3'); // ⚠️ 03b v1.0.55 KR4-3: on a station it is a dish on the Pass: "Ready in", may stay empty
    expect(field('cook_minutes')?.closest('.pos-field')?.textContent).toContain(t('item.ready_in'));
    await submit();
    expect(posted(calls)).toMatchObject({ is_ready_item: true, cook_time_ms: 60_000, routes: [expect.objectContaining({ station_id: 'S3' })] });
  });

  // ⚠️ 03b v1.0.55 KR4-3: was no box at all
  it('[03b v1.0.55 KR4-3] every chosen station "Ready at once": the box asks "Ready in", the time until it is served; empty = 1 minute', async () => {
    const { api, calls } = fakeApi();
    await renderNew(api);
    setValue(stationSelect(), 'S3');
    expect(q('[data-no-cook]')).toBeNull();
    const box = field('cook_minutes')!.closest('.pos-field')!;
    expect(box.textContent).toContain(t('item.ready_in'));
    expect(box.textContent).not.toContain(t('owner.item.cook_minutes'));
    await submit();
    expect(posted(calls)?.['cook_time_ms']).toBe(60_000);
  });

  it('[03b v1.0.55 KR4-3] the typed "Ready in" is sent; out of range is refused in its own words', async () => {
    const { api, calls } = fakeApi();
    await renderNew(api);
    setValue(stationSelect(), 'S3');
    setValue(field('cook_minutes'), '0');
    await submit();
    expect(posted(calls)).toBeUndefined();
    expect(container.textContent).toContain(t('item.need_ready_in'));
    setValue(field('cook_minutes'), '4');
    await submit();
    expect(posted(calls)?.['cook_time_ms']).toBe(240_000);
  });

  it('a batch station: the recipe sets the time', async () => {
    tandoorPrograms = [{ program_id: 'P1', name: 'Naan', cook_time_ms: 120_000, archived_at: null }];
    const { api } = fakeApi();
    await renderNew(api);
    setValue(stationSelect(), 'S4');
    expect(field('cook_minutes')).toBeNull();
    expect(q('[data-no-cook]')?.textContent).toContain(t('item.no_cook.batch'));
  });

  it('a kitchen station, or no station yet: the box is asked and required as before', async () => {
    const { api, calls } = fakeApi();
    await renderNew(api);
    expect(field('cook_minutes')).not.toBeNull();
    setValue(stationSelect(), 'S1');
    expect(field('cook_minutes')).not.toBeNull();
    await submit();
    expect(posted(calls)).toBeUndefined();
    expect(container.textContent).toContain(t('item.need_cook'));
  });

  it('an edit with the box not asked keeps the stored cooking time (no PATCH of it)', async () => {
    const { api, calls } = fakeApi();
    const item = {
      item_id: 'I1', category_id: 'C1', tax_class_id: null, name: 'Cola', variant_group_id: null, variant_name: null, description: null,
      sort_order: 0, price_minor: 15_000, serve_mode: 'immediate', prep_buffer_ms: 0, cook_time_ms: 420_000, stock_time_ms: null,
      out_of_stock_behaviour: 'cook_fresh', sale_unit: 'piece', requires_weighing: false, is_ready_item: false, stock_draws: [],
      availability_windows: [], weight_pct: 100, max_early_ms: 60_000, max_carry_ms: null, max_late_ms: null, adjust_time_ms: 180_000,
      max_delay_ms: null, max_delay_unlimited: false, goes_with: [], archived_at: null, routes: [],
    } satisfies MenuItem;
    act(() => root.render(<GuardProvider><ItemForm api={api} item={item} taxClasses={[]} categories={CATEGORIES} branchIds={['B1']} onSaved={() => {}} onCancel={() => {}} /></GuardProvider>));
    await flush();
    const full = buttonWith(t('owner.common.edit'));
    if (full !== undefined) { click(full); await flush(); }
    click(readySwitch());
    await submit();
    const patch = calls.find((c) => c.method === 'PATCH')?.body as Record<string, unknown>;
    expect(patch).toEqual({ is_ready_item: true });
  });
});

describe('[01a v2.20 ST-2] an item sold nowhere says so', () => {
  it('no station: a "Not on sale yet" line outside the fold; Choose a station opens it; the summary warns; Save still works', async () => {
    const { api, calls } = fakeApi();
    await renderNew(api);
    click(readySwitch());
    const note = q('[data-sold-nowhere]');
    expect(note?.textContent).toContain(t('item.sold_nowhere'));
    expect(container.textContent).toContain(t('item.sold_nowhere_short'));
    click(buttonWith(t('item.choose_station')));
    expect(document.activeElement).toBe(stationSelect());
    await submit();
    expect(posted(calls)).toMatchObject({ routes: [] });
  });

  it('with a station the line goes', async () => {
    const { api } = fakeApi();
    await renderNew(api);
    setValue(stationSelect(), 'S3');
    expect(q('[data-sold-nowhere]')).toBeNull();
  });
});

describe('[01a v2.20 ST-3] a batch recipe can be made from the item form', () => {
  it('a batch station with no recipe: "No batch recipe at Tandoor yet", New batch recipe makes one and chooses it', async () => {
    const { api, calls } = fakeApi();
    await renderNew(api);
    setValue(stationSelect(), 'S4');
    const row = container.querySelector('[data-route-branch="B1"]')!;
    expect(row.textContent).toContain(fill(t('item.no_program'), { station: 'Tandoor' }));
    await submit();
    expect(container.textContent).toContain(fill(t('item.need_program'), { station: 'Tandoor' }));
    click(buttonWith(t('item.new_program')));
    const dialog = q('[data-form="add-program"]')!;
    setValue(dialog.querySelector('[name="name"]'), 'Naan');
    setValue(dialog.querySelector('[name="cook_minutes"]'), '2');
    await act(async () => { dialog.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    await flush();
    await flush();
    expect(calls.some((c) => c.method === 'POST' && c.url === '/v1/admin/branches/B1/stations/S4/programs')).toBe(true);
    expect(q('[data-form="add-program"]')).toBeNull();
    expect(container.querySelector<HTMLSelectElement>('[data-route-branch="B1"] select[name="program_id"]')?.value).toBe('P9');
    expect(field('name')?.value).toBe('Water');
    await submit();
    expect(posted(calls)?.['routes']).toEqual([{ branch_id: 'B1', station_id: 'S4', program_id: 'P9', stock_program_id: null, price_minor_override: null }]);
  });

  it('Cancel in the recipe dialog never asks about the item form', async () => {
    const { api } = fakeApi();
    await renderNew(api);
    setValue(stationSelect(), 'S4');
    click(buttonWith(t('item.new_program')));
    click([...document.querySelectorAll('[data-form="add-program"] button')].find((b) => b.textContent === t('common.cancel')));
    await flush();
    expect(q('[data-form="add-program"]')).toBeNull();
    expect(document.body.textContent).not.toContain(fill(t('discard.title'), { name: 'Water' }));
    expect(field('name')?.value).toBe('Water');
  });
});
