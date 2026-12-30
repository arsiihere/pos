import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CloudAdmin } from '../../../api/cloud-admin';
import todo08d from '../../../../../../docs/design/handoff/08d/urdu-todo.md?raw';
import { en } from '../../../i18n/en';
import { BranchNames } from '../branch';
import { GuardProvider } from '../guard';
import { button, click, fail, fakeApi, flush, mount, ok, setValue, type Call, type Mounted } from '../test-api';
import { StockItemForm } from './StockItemForm';
import { StockItemList } from './StockItemList';

let m: Mounted;
const B1 = 'B-GULBERG';
const B2 = 'B-JOHAR';
const B3 = 'B-DHA';
const BRANCHES = [B1, B2, B3];
const NAMES = new Map([
  [B1, 'Gulberg'],
  [B2, 'Johar Town'],
  [B3, 'DHA'],
]);

beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem('owner_access_token', 'A1');
  window.location.hash = '#/stock-items';
  m = mount();
});

afterEach(() => {
  m.unmount();
  sessionStorage.clear();
});

const station = (station_id: string, name: string, archived_at: number | null = null) => ({
  station_id,
  name,
  location_label: null,
  station_type: 'slot',
  capacity: 4,
  freshness_window_ms: null,
  completion_mode: 'single_tap',
  archived_at,
  programs: [],
});
const STATIONS: Record<string, unknown[]> = {
  [B1]: [station('S1', 'Karahi counter'), station('S2', 'BBQ')],
  [B2]: [station('S3', 'Karahi counter')],
  [B3]: [station('S4', 'Karahi counter')],
};
// [08d C-1 UI] the wire carries the two receiving fields (01c C-1; cl2)
const INVENTORY = { kind: 'prepared', code: null, cost_category: 'food', is_a_item: false, must_weigh_on_receipt: false, track_piece_count: false };
const POT = {
  stock_item_id: 'SI1',
  name: 'Karahi pot',
  stock_unit: 'g',
  carries_over: false,
  archived_at: null,
  // ⚠️ 08a C-7 / C-5: the wire is extended in place; the list adds menu_cost (08a §6.1)
  ...INVENTORY,
  menu_cost: { branch_id: null, price_id: 'P1', per_stock_unit: { num: '30', den: '1' }, display_per: { unit: 'kg', minor: '30000', below_one_minor: false } },
  version: 'v1',
  branches: [
    { branch_id: B1, station_id: 'S1', low_stock_threshold: 1000, version: 'r1' },
    { branch_id: B2, station_id: 'S3', low_stock_threshold: null, version: 'r2' },
    { branch_id: B3, station_id: null, low_stock_threshold: null, version: 'r3' },
  ],
  drawers: [
    { item_id: 'I1', name: 'Chicken Karahi — Half', variant_name: 'Half', quantity_per_sale_unit: 500 },
    { item_id: 'I2', name: 'Chicken Karahi — Full', variant_name: 'Full', quantity_per_sale_unit: 1000 },
  ],
};
const DRINK = {
  stock_item_id: 'SI2',
  name: 'Soft drink 1.5 L',
  stock_unit: 'piece',
  carries_over: true,
  archived_at: null,
  // ⚠️ 08a C-7 / C-5: the wire is extended in place; the list adds menu_cost (08a §6.1)
  ...INVENTORY,
  menu_cost: { branch_id: null, price_id: 'P2', per_stock_unit: { num: '12000', den: '1' }, display_per: { unit: 'piece', minor: '12000', below_one_minor: false } },
  version: 'v2',
  branches: BRANCHES.map((branch_id) => ({ branch_id, station_id: null, low_stock_threshold: null, version: `n-${branch_id}` })),
  drawers: [{ item_id: 'I9', name: 'Soft drink 1.5 L', variant_name: null, quantity_per_sale_unit: 1 }],
};
const OLD = { ...DRINK, stock_item_id: 'SI3', name: 'Old raita', archived_at: 1, drawers: [] };

// 15 v0.3 O-1, O-3: the form of a bought item also reads how it is ordered (its own tests: StockItemOrdering.test.tsx)
const noOrdering = (url: string): Response | undefined => {
  const at = /^\/v1\/admin\/stock-items\/([^/]+)\/branches\/([^/]+)\/ordering$/.exec(url);
  if (at === null) return undefined;
  return ok({ ordering: { stock_item_id: at[1], branch_id: at[2], stock_unit: 'g', typed_unit: null, unit_changed: false, min_qty: null, max_qty: null, safety_bp: null, suppliers: [], not_listed: [], version: 'o' } });
};

function handler(write: (call: Call) => Response | undefined = () => undefined, canEdit = true, items: unknown[] = [POT, DRINK]) {
  return (call: Call): Response => {
    const written = call.method === 'GET' ? undefined : write(call);
    if (written !== undefined) return written;
    // ⚠️ 08a §8.1: the list asks for its tab's kind (the form still reads every kind).
    if (call.url === '/v1/admin/stock-items' || call.url === '/v1/admin/stock-items?kind=prepared') return ok({ can_edit_tenant: canEdit, stock_items: items });
    if (call.url === '/v1/admin/stock-items?status=archived' || call.url === '/v1/admin/stock-items?status=archived&kind=prepared') {
      return ok({ can_edit_tenant: canEdit, stock_items: [OLD] });
    }
    const stations = /^\/v1\/admin\/branches\/([^/]+)\/stations$/.exec(call.url);
    if (stations !== null) return ok({ stations: STATIONS[decodeURIComponent(stations[1]!)] ?? [] });
    const ordering = noOrdering(call.url);
    if (ordering !== undefined) return ordering;
    throw new Error(`unexpected ${call.method} ${call.url}`);
  };
}

async function render(node: ReactNode) {
  await m.render(
    <GuardProvider>
      <BranchNames.Provider value={NAMES}>{node}</BranchNames.Provider>
    </GuardProvider>,
  );
}
const form = (api: CloudAdmin, id: string) => render(<StockItemForm api={api} stockItemId={id} branchIds={BRANCHES} />);
const row = (name: string) => m.container.querySelector<HTMLElement>(`[data-branch-row="${name}"]`)!;

describe('[01c-S06] stock items list', () => {
  it('Stock item · Counted in · Used by · Counted at chips; a warn chip when no branch counts it; rows open', async () => {
    const { api } = fakeApi(handler());
    await render(<StockItemList api={api} branchIds={BRANCHES} />);
    const rows = [...m.container.querySelectorAll<HTMLElement>('.pos-list__row')];
    expect(rows.map((r) => r.querySelector('strong')?.textContent)).toEqual(['Karahi pot', 'Soft drink 1.5 L']);
    const pot = rows[0]!;
    expect(pot.querySelector('.pos-list__name span')?.textContent).toBe('Ready stock: count again each day');
    expect(pot.querySelector('.pos-c01unit')?.textContent).toBe('g');
    expect(pot.querySelector('.pos-list__muted')?.textContent).toBe('Half 0.5 kg, Full 1 kg');
    expect([...pot.querySelectorAll('.pos-chip')].map((c) => c.textContent)).toEqual(['Gulberg: Karahi counter', 'Johar Town: Karahi counter']);
    expect(pot.querySelector('a.pos-rowlink')?.getAttribute('href')).toBe('#/stock-items/SI1');
    const drink = rows[1]!;
    expect(drink.querySelector('.pos-list__name span')?.textContent).toBe('Keeps overnight');
    expect(drink.querySelector('.pos-c01unit')?.textContent).toBe('pieces');
    expect(drink.querySelector('.pos-chip--warn')?.textContent).toBe('Not counted anywhere yet');
  });

  it('search matches dish names too; ⋯ Show archived reads status=archived', async () => {
    const { api, calls } = fakeApi(handler());
    await render(<StockItemList api={api} branchIds={BRANCHES} />);
    setValue(m.container.querySelector<HTMLInputElement>('input[name="q"]'), 'full');
    expect([...m.container.querySelectorAll('.pos-list__row strong')].map((s) => s.textContent)).toEqual(['Karahi pot']);
    setValue(m.container.querySelector<HTMLInputElement>('input[name="q"]'), '');
    await click(m.container.querySelector<HTMLButtonElement>('.pos-appbar button.pos-more')!);
    await click(button(m.container, 'Show archived stock items'));
    expect(calls.some((c) => c.url === '/v1/admin/stock-items?status=archived&kind=prepared')).toBe(true); // ⚠️ 08a §8.1 (the tab's kind)
    expect([...m.container.querySelectorAll('.pos-list__row strong')].map((s) => s.textContent)).toEqual(['Old raita']);
  });

  it('empty: the empty card with New stock item; read-only hides New', async () => {
    const { api } = fakeApi(handler(undefined, true, []));
    await render(<StockItemList api={api} branchIds={BRANCHES} />);
    expect(m.container.querySelector('.pos-empty h3')?.textContent).toBe('No stock items yet');
    expect(m.container.querySelector('.pos-empty a.pos-btn--primary')?.getAttribute('href')).toBe('#/stock-items/new');
    m.unmount();
    m = mount();
    const readOnly = fakeApi(handler(undefined, false));
    await render(<StockItemList api={readOnly.api} branchIds={BRANCHES} />);
    expect(m.container.querySelector('.pos-btn--primary')).toBeNull();
  });
});

describe('[01c-S07] stock item form', () => {
  it('[S50 c] the back link goes through the unsaved-changes guard', async () => {
    const { api } = fakeApi(handler());
    window.location.hash = '#/stock-items/SI1';
    await form(api, 'SI1');
    setValue(m.container.querySelector<HTMLInputElement>('input[name="name"]'), 'Big pot');
    await click(m.container.querySelector<HTMLAnchorElement>('.pos-appbar a[href="#/stock-items"]')!);
    expect(window.location.hash).toBe('#/stock-items/SI1');
    expect(m.container.querySelector('[role="dialog"]')).not.toBeNull();
    await click(button(m.container.querySelector('[role="dialog"]')!, 'Discard changes'));
    expect(window.location.hash).toBe('#/stock-items');
  });

  it('an archived stock item shows its branch rows read-only', async () => {
    const { api } = fakeApi(handler());
    await form(api, 'SI3');
    await click(row('Gulberg').querySelector<HTMLButtonElement>('.pos-brow__toggle')!);
    expect(row('Gulberg').querySelector<HTMLButtonElement>('button[role="switch"]')?.disabled).toBe(true);
  });

  it('a page Reload with an unsaved branch row asks first', async () => {
    const { api } = fakeApi(handler((call) => (call.method === 'PATCH' ? fail(409, 'CONFIG_STALE', { entity: 'stock_item', id: 'SI1' }) : undefined)));
    await form(api, 'SI1');
    setValue(m.container.querySelector<HTMLInputElement>('input[name="name"]'), 'Big pot');
    await click(button(m.container.querySelector('.pos-appbar')!, 'Save'));
    // 01c v1.8 ST-5: the page Save sends the changed rows first, so the row is changed after the stale PATCH here
    await click(row('Johar Town').querySelector<HTMLButtonElement>('.pos-brow__toggle')!);
    setValue(row('Johar Town').querySelector<HTMLInputElement>('input[name="low_stock_threshold"]'), '3');
    await click(button(m.container.querySelector('[data-stale]')!, 'Reload'));
    expect(m.container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(row('Johar Town').querySelector<HTMLInputElement>('input[name="low_stock_threshold"]')?.value).toBe('3');
  });

  it('new: Counted in defaults to piece; POST with an Idempotency-Key; the new stock item opens for its branch rows', async () => {
    const created = { ...DRINK, stock_item_id: 'SI7', name: 'Raita', stock_unit: 'piece' };
    const { api, calls } = fakeApi(handler((call) => (call.method === 'POST' ? ok({ stock_item: created }) : undefined)));
    await form(api, 'new');
    expect(m.container.querySelector('.pos-seg__opt[aria-pressed="true"]')?.textContent).toBe('piece');
    expect(m.container.querySelector('[data-branches] .pos-note')?.textContent).toBe('Create the stock item first. Then choose where it is counted.');
    setValue(m.container.querySelector<HTMLInputElement>('input[name="name"]'), 'Raita');
    await click(m.container.querySelector<HTMLButtonElement>('button[role="switch"]')!);
    await click(button(m.container, 'Create stock item'));
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post).toMatchObject({ url: '/v1/admin/stock-items', body: { name: 'Raita', stock_unit: 'piece', carries_over: true } });
    expect(post.key).toMatch(/^[0-9A-Z]{26}$/);
    expect(window.location.hash).toBe('#/stock-items/SI7');
  });

  it('edit: a unit change shows the notice before Save; PATCH sends expected_version and the change', async () => {
    const { api, calls } = fakeApi(handler((call) => (call.method === 'PATCH' ? ok({ stock_item: POT }) : undefined)));
    await form(api, 'SI1');
    expect(m.container.querySelector('[data-unit-notice]')).toBeNull();
    await click(button(m.container, 'piece'));
    const notice = m.container.querySelector('[data-unit-notice]')!;
    expect(notice.querySelector('p')?.firstChild?.textContent).toBe("New unit starts at each branch's next day open.");
    expect(notice.querySelector('small')?.textContent).toBe("Today's counts stay in g; count in piece from tomorrow.");
    await click(button(m.container, 'Save'));
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
      url: '/v1/admin/stock-items/SI1',
      body: { expected_version: 'v1', stock_unit: 'piece' },
    });
  });

  it('422 unit_mismatch at stock_unit: the Counted in field error and one summary banner', async () => {
    const { api } = fakeApi(
      handler((call) => (call.method === 'PATCH' ? fail(422, 'CONFIG_REFERENCE_INVALID', { field: 'stock_unit', reason: 'unit_mismatch' }) : undefined)),
    );
    await form(api, 'SI1');
    await click(button(m.container, 'piece'));
    await click(button(m.container, 'Save'));
    const unit = m.container.querySelector('#si-unit')!;
    expect(unit.classList.contains('pos-field--error')).toBe(true);
    expect(unit.querySelector('.pos-field__error')?.textContent).toBe('Some dishes use this stock in the old unit. Change those dishes first.');
    const summary = m.container.querySelectorAll('[data-fix-summary]');
    expect(summary).toHaveLength(1);
    expect(summary[0]?.querySelector('a')?.textContent).toBe('Counted in');
    // Picking the old unit again clears the field error and the summary with it.
    await click(button(m.container, 'g'));
    expect(m.container.querySelector('#si-unit')?.classList.contains('pos-field--error')).toBe(false);
    expect(m.container.querySelector('[data-fix-summary]')).toBeNull();
  });

  it('branch rows: chips when collapsed; the row Save shows only after a change and PUTs that row with its version', async () => {
    const saved = { branch_id: B2, station_id: 'S3', low_stock_threshold: 1500, version: 'r2b' };
    const { api, calls } = fakeApi(handler((call) => (call.method === 'PUT' ? ok({ branch: saved }) : undefined)));
    await form(api, 'SI1');
    expect([...row('Gulberg').querySelectorAll('.pos-chip')].map((c) => c.textContent)).toEqual(['Counted at Karahi counter', 'Alert below 1 kg']);
    expect(row('DHA').querySelector('.pos-chip')?.textContent).toBe('Not counted here');
    expect(m.container.querySelector('.pos-btn--row')).toBeNull();
    await click(row('Johar Town').querySelector<HTMLButtonElement>('.pos-brow__toggle')!);
    setValue(row('Johar Town').querySelector<HTMLInputElement>('input[name="low_stock_threshold"]'), '1.5');
    expect(row('Johar Town').classList.contains('is-dirty')).toBe(true);
    expect(row('Johar Town').querySelector('.pos-input-affix span')?.textContent).toBe('kg');
    await click(button(m.container.querySelector('.pos-appbar')!, 'Save'));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put).toMatchObject({
      url: `/v1/admin/stock-items/SI1/branches/${B2}`,
      key: undefined,
      body: { expected_version: 'r2', station_id: 'S3', low_stock_threshold: 1500 },
    });
    expect(row('Johar Town').querySelector('[data-unsaved]')).toBeNull();
    expect(row('Johar Town').classList.contains('is-dirty')).toBe(false);
  });

  it('Counted here off sends station_id null and no threshold; the "no row" version is re-read', async () => {
    const { api, calls } = fakeApi(handler((call) => (call.method === 'PUT' ? ok({ branch: null }) : undefined)));
    await form(api, 'SI1');
    await click(row('Gulberg').querySelector<HTMLButtonElement>('.pos-brow__toggle')!);
    await click(row('Gulberg').querySelector<HTMLButtonElement>('button[role="switch"]')!);
    expect(row('Gulberg').querySelector('select')).toBeNull();
    const reads = calls.filter((c) => c.url === '/v1/admin/stock-items').length;
    await click(button(m.container.querySelector('.pos-appbar')!, 'Save'));
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ expected_version: 'r1', station_id: null });
    expect(calls.filter((c) => c.url === '/v1/admin/stock-items').length).toBe(reads + 1);
  });

  it('409 CONFIG_STALE on a row: the banner shows in that row only, the draft stays, the page Save stays enabled', async () => {
    const { api } = fakeApi(handler((call) => (call.method === 'PUT' ? fail(409, 'CONFIG_STALE', { entity: 'stock_item_branch', id: 'SI1' }) : undefined)));
    await form(api, 'SI1');
    await click(row('DHA').querySelector<HTMLButtonElement>('.pos-brow__toggle')!);
    await click(row('DHA').querySelector<HTMLButtonElement>('button[role="switch"]')!);
    setValue(row('DHA').querySelector<HTMLInputElement>('input[name="low_stock_threshold"]'), '2');
    await click(button(m.container.querySelector('.pos-appbar')!, 'Save'));
    expect(row('DHA').querySelector('[data-stale]')).not.toBeNull();
    expect(m.container.querySelectorAll('[data-stale]')).toHaveLength(1);
    expect(row('DHA').querySelector<HTMLInputElement>('input[name="low_stock_threshold"]')?.value).toBe('2');
    expect(button(m.container.querySelector('.pos-appbar')!, 'Save').disabled).toBe(false);
    await click(button(row('DHA'), 'Reload'));
    expect(row('DHA').querySelector('[data-stale]')).toBeNull();
    expect(row('DHA').querySelector('.pos-chip')?.textContent).toBe('Not counted here');
  });

  it('a row 422 station archived maps to the station field', async () => {
    const { api } = fakeApi(
      handler((call) => (call.method === 'PUT' ? fail(422, 'CONFIG_REFERENCE_INVALID', { field: 'station_id', reason: 'archived' }) : undefined)),
    );
    await form(api, 'SI1');
    await click(row('Gulberg').querySelector<HTMLButtonElement>('.pos-brow__toggle')!);
    setValue(row('Gulberg').querySelector<HTMLSelectElement>('select[name="station_id"]'), 'S2');
    await click(button(m.container.querySelector('.pos-appbar')!, 'Save'));
    expect(row('Gulberg').querySelector('.pos-field--error .pos-field__error')?.textContent).toBe('This was archived. Pick another one.');
  });

  it('dishes that use it, each with Open; Archive blocked → 01c-D04 naming the dishes', async () => {
    const { api } = fakeApi(
      handler((call) =>
        call.method === 'PATCH'
          ? fail(409, 'CONFIG_IN_USE', { entity: 'stock_item', id: 'SI1', used_by: { entity: 'menu_item', ids: ['I1', 'I2', 'I8'] } })
          : undefined,
      ),
    );
    await form(api, 'SI1');
    const dishes = [...m.container.querySelectorAll('[data-dishes] .pos-list__row')];
    expect(dishes.map((d) => d.querySelector('.pos-list__name span')?.textContent)).toEqual(['Uses 0.5 kg a sale', 'Uses 1 kg a sale']);
    expect(dishes[0]?.querySelector('a')?.getAttribute('href')).toBe('#/menu?item=I1');
    await click(m.container.querySelector<HTMLButtonElement>('.pos-appbar button.pos-more')!);
    await click(button(m.container, 'Archive stock item'));
    const dialog = m.container.querySelector('[role="alertdialog"]')!;
    expect(dialog.querySelector('h2')?.textContent).toBe("Karahi pot can't be archived yet");
    expect(dialog.querySelectorAll('.pos-inuse__row')).toHaveLength(2);
    expect(dialog.querySelector('.pos-note')?.textContent).toBe('and 1 more');
  });

  it('404 STOCK_ITEM_NOT_FOUND replaces the form; 409 CONFIG_STALE keeps the draft and disables Save', async () => {
    let answer = fail(409, 'CONFIG_STALE', { entity: 'stock_item', id: 'SI1' });
    const { api } = fakeApi(handler((call) => (call.method === 'PATCH' ? answer : undefined)));
    await form(api, 'SI1');
    setValue(m.container.querySelector<HTMLInputElement>('input[name="name"]'), 'Big pot');
    await click(button(m.container, 'Save'));
    expect(m.container.querySelector('[data-stale]')).not.toBeNull();
    expect(m.container.querySelector<HTMLInputElement>('input[name="name"]')?.value).toBe('Big pot');
    expect(button(m.container.querySelector('.pos-appbar')!, 'Save').disabled).toBe(true);
    m.unmount();
    m = mount();
    answer = fail(404, 'STOCK_ITEM_NOT_FOUND');
    await form(api, 'SI1');
    setValue(m.container.querySelector<HTMLInputElement>('input[name="name"]'), 'Big pot');
    await click(button(m.container, 'Save'));
    expect(m.container.querySelector('.pos-gone h2')?.textContent).toBe("This stock item isn't here any more");
    expect(button(m.container, 'Back to Stock items')).toBeTruthy();
  });

  it('read-only (can_edit_tenant false): own fields disabled; branch rows stay editable and the page Save saves them only (01c v1.8 ST-5)', async () => {
    const { api, calls } = fakeApi(handler((call) => (call.method === 'PUT' ? ok({ branch: { ...POT.branches[1], version: 'r2c', low_stock_threshold: 2000 } }) : undefined), false));
    await form(api, 'SI1');
    expect(m.container.querySelector<HTMLInputElement>('input[name="name"]')?.disabled).toBe(true);
    expect(m.container.querySelector('.pos-appbar .pos-btn--primary')?.textContent).toBe('Save');
    await click(row('Johar Town').querySelector<HTMLButtonElement>('.pos-brow__toggle')!);
    setValue(row('Johar Town').querySelector<HTMLInputElement>('input[name="low_stock_threshold"]'), '2');
    await click(button(m.container.querySelector('.pos-appbar')!, 'Save'));
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ expected_version: 'r2', station_id: 'S3', low_stock_threshold: 2000 });
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(0);
  });
});

// 08a §8.1, §8.2 (C-8): tabs by kind, the Menu cost column, the new form fields.
const cost = (unit: 'kg' | 'l' | 'piece', minor: string, below_one_minor = false) => ({
  branch_id: null,
  price_id: `P-${minor}`,
  per_stock_unit: { num: '1', den: '1' },
  display_per: { unit, minor, below_one_minor },
});
const BEEF = {
  ...POT,
  stock_item_id: 'SI-BEEF',
  name: 'Beef (raw)',
  kind: 'ingredient',
  code: 'BF-1',
  is_a_item: true,
  menu_cost: cost('kg', '150000'),
  branches: [],
  drawers: [],
};
const ANDAY = { ...BEEF, stock_item_id: 'SI-EGG', name: 'Anday', stock_unit: 'piece', code: null, is_a_item: false, menu_cost: cost('piece', '1', true) };
const ONION = { ...BEEF, stock_item_id: 'SI-ONION', name: 'Onion', code: null, is_a_item: false, menu_cost: null };
const TP1 = { ...BEEF, stock_item_id: 'SI-TP1', name: 'Tikka pack', kind: 'packet', code: 'TP-1', is_a_item: false, menu_cost: cost('kg', '90000') };

function byKind(calls: Call[]) {
  return (call: Call): Response => {
    calls.push(call);
    const stations = /^\/v1\/admin\/branches\/([^/]+)\/stations$/.exec(call.url);
    if (stations !== null) return ok({ stations: STATIONS[decodeURIComponent(stations[1]!)] ?? [] });
    const ordering = noOrdering(call.url);
    if (ordering !== undefined) return ordering;
    const query = new URLSearchParams(call.url.split('?')[1] ?? '');
    const kind = query.get('kind');
    const rows = kind === 'ingredient' ? [BEEF, ANDAY, ONION] : kind === 'packet' ? [TP1] : [POT, DRINK];
    return ok({ can_edit_tenant: true, stock_items: query.get('status') === 'archived' ? [] : rows });
  };
}

describe('[08a §8.1] stock items by kind, Menu cost', () => {
  it('[08a #38] tabs Prepared · Ingredients · Packets send the kind query; branch rows and dishes stay on Prepared', async () => {
    const seen: Call[] = [];
    const { api } = fakeApi(byKind(seen));
    await render(<StockItemList api={api} branchIds={BRANCHES} />);
    const tabs = m.container.querySelector<HTMLElement>('[role="tablist"]')!;
    expect([...tabs.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).toEqual(['Prepared', 'Ingredients', 'Packets']);
    expect(tabs.querySelector('[aria-selected="true"]')?.textContent).toBe('Prepared');
    expect(seen.filter((c) => c.url.startsWith('/v1/admin/stock-items')).map((c) => c.url)).toEqual(['/v1/admin/stock-items?kind=prepared']);
    expect(m.container.querySelector('.pos-list__head')?.textContent).toContain('Counted at');

    await click(button(tabs, 'Ingredients'));
    expect(seen.at(-1)?.url).toBe('/v1/admin/stock-items?kind=ingredient');
    const rows = [...m.container.querySelectorAll<HTMLElement>('.pos-list__row')];
    expect(rows.map((r) => r.querySelector('strong')?.textContent)).toEqual(['Anday', 'Beef (raw)', 'Onion']);
    const head = m.container.querySelector('.pos-list__head')!.textContent;
    expect(head).toContain('Menu cost');
    expect(head).not.toContain('Counted at');
    expect(head).not.toContain('Used by');
    const beef = rows[1]!;
    expect(beef.querySelector('[data-code]')?.textContent).toBe('BF-1');
    expect(beef.querySelector('[data-a-item]')?.textContent).toBe('A-item');
    expect(rows[0]?.querySelector('[data-a-item]')).toBeNull();
    expect(beef.querySelector('a[href="#/stock-items/SI-BEEF/inventory"]')).not.toBeNull();

    expect(m.container.querySelector('.pos-appbar a.pos-btn--primary')?.getAttribute('href')).toBe('#/stock-items/new?kind=ingredient');
    await click(button(tabs, 'Packets'));
    expect(seen.at(-1)?.url).toBe('/v1/admin/stock-items?kind=packet');
    expect(m.container.querySelector('.pos-appbar a.pos-btn--primary')?.getAttribute('href')).toBe('#/stock-items/new?kind=packet');
    expect([...m.container.querySelectorAll('.pos-list__row strong')].map((s) => s.textContent)).toEqual(['Tikka pack']);
  });

  it('[08a #38] Menu cost: "Rs 1,500 / kg"; "< Rs 0.01 / piece"; no price → "No price" in the warning style, never "Rs 0"', async () => {
    const { api } = fakeApi(byKind([]));
    await render(<StockItemList api={api} branchIds={BRANCHES} />);
    await click(button(m.container.querySelector('[role="tablist"]')!, 'Ingredients'));
    const costs = [...m.container.querySelectorAll<HTMLElement>('.pos-list__row [data-menu-cost]')];
    expect(costs.map((c) => c.textContent)).toEqual(['< Rs 0.01 / piece', 'Rs 1,500 / kg', 'No price']);
    expect(costs[2]?.classList.contains('pos-chip--warn')).toBe(true);
    expect(costs[1]?.classList.contains('pos-chip--warn')).toBe(false);
    expect(m.container.textContent).not.toContain('Rs 0 ');
    expect(m.container.textContent).not.toMatch(/Rs 0(?!\.01)/);
  });

  it('[08a §6.1, §8.1] the picked branch drives branch_id; "Every branch" reads without it', async () => {
    const seen: Call[] = [];
    const { api } = fakeApi(byKind(seen));
    const picked: string[] = [];
    await render(<StockItemList api={api} branchIds={BRANCHES} branchId={B2} onBranch={(b) => picked.push(b)} />);
    expect(seen.find((c) => c.url.startsWith('/v1/admin/stock-items'))?.url).toBe(`/v1/admin/stock-items?kind=prepared&branch_id=${B2}`);
    const select = m.container.querySelector<HTMLSelectElement>('select[name="cost_branch"]')!;
    expect([...select.options].map((o) => o.textContent)).toEqual(['Every branch', 'Gulberg', 'Johar Town', 'DHA']);
    expect(select.value).toBe(B2);
    setValue(select, B1);
    await flush();
    expect(seen.at(-1)?.url).toBe(`/v1/admin/stock-items?kind=prepared&branch_id=${B1}`);
    expect(picked).toEqual([B1]);
    setValue(select, '');
    await flush();
    expect(seen.at(-1)?.url).toBe('/v1/admin/stock-items?kind=prepared');
  });
});

describe('[08a §8.2] stock item form: kind, code, cost category, A-item', () => {
  it('new: kind, code, cost category and A-item are sent; Keeps overnight only on Prepared; a packet is counted in g', async () => {
    const created = { ...DRINK, stock_item_id: 'SI8' };
    const { api, calls } = fakeApi(handler((call) => (call.method === 'POST' ? ok({ stock_item: created }) : undefined)));
    await form(api, 'new');
    const kind = m.container.querySelector<HTMLSelectElement>('select[name="kind"]')!;
    expect([...kind.options].map((o) => o.textContent)).toEqual(['Prepared', 'Ingredient', 'Packet']);
    expect(kind.value).toBe('prepared');
    expect(m.container.textContent).toContain('Keeps overnight');
    setValue(kind, 'ingredient');
    expect(m.container.textContent).not.toContain('Keeps overnight');
    expect(m.container.querySelector('[data-branches]')).toBeNull();
    setValue(m.container.querySelector<HTMLInputElement>('input[name="name"]'), 'Beef (raw)');
    setValue(m.container.querySelector<HTMLInputElement>('input[name="code"]'), ' bf-1 ');
    setValue(m.container.querySelector<HTMLSelectElement>('select[name="cost_category"]'), 'food');
    // ⚠️ 15 v0.3 O-2: three choices stand where the A-item switch was; "Every day" is is_a_item
    await click(button(m.container.querySelector<HTMLElement>('[data-count]')!, 'Every day'));
    await click(button(m.container, 'g'));
    await click(button(m.container, 'Create stock item'));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Beef (raw)',
      stock_unit: 'g',
      carries_over: false,
      kind: 'ingredient',
      code: 'BF-1',
      cost_category: 'food',
      is_a_item: true,
    });

    m.unmount();
    m = mount();
    // A New from the Packets tab opens with kind packet (the list's #/stock-items/new?kind=packet, App).
    await render(<StockItemForm api={fakeApi(handler()).api} stockItemId="new" branchIds={BRANCHES} initialKind="packet" />);
    expect(m.container.querySelector<HTMLSelectElement>('select[name="kind"]')?.value).toBe('packet');
    expect(m.container.querySelector('#si-unit .pos-seg__opt[aria-pressed="true"]')?.textContent).toBe('g');
    expect(button(m.container, 'piece').disabled).toBe(true);
  });

  it('edit: clearing the code sends code null (never ""); a taken code shows its own text on the code field', async () => {
    const coded = { ...POT, code: 'KP-1' };
    let answer = ok({ stock_item: POT });
    const { api, calls } = fakeApi(handler((call) => (call.method === 'PATCH' ? answer : undefined), true, [coded, DRINK]));
    await form(api, 'SI1');
    const code = () => m.container.querySelector<HTMLInputElement>('input[name="code"]')!;
    expect(code().value).toBe('KP-1');
    setValue(code(), '  ');
    await click(button(m.container.querySelector('.pos-appbar')!, 'Save'));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ expected_version: 'v1', code: null });

    m.unmount();
    m = mount();
    answer = fail(409, 'CONFIG_NAME_TAKEN', { entity: 'stock_item_code' });
    await form(api, 'SI1');
    setValue(code(), 'tp-1');
    await click(button(m.container.querySelector('.pos-appbar')!, 'Save'));
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toEqual({ expected_version: 'v1', code: 'TP-1' });
    expect(m.container.querySelector('#si-code')?.closest('.pos-field')?.querySelector('.pos-field__error')?.textContent).toBe(
      'Another stock item already has this code. Choose another code.',
    );
    setValue(code(), 'TP 1');
    await click(button(m.container.querySelector('.pos-appbar')!, 'Save'));
    expect(m.container.querySelector('#si-code')?.closest('.pos-field')?.querySelector('.pos-field__error')?.textContent).toBe(
      'Up to 16 letters, digits or dashes, e.g. TP-1.',
    );
  });

  it('edit: kind away from Prepared refused (R4) names the blocking branches or dishes; carries_over goes false with it', async () => {
    let answer = fail(409, 'CONFIG_IN_USE', { entity: 'stock_item', id: 'SI2', used_by: { entity: 'stock_item_branch', ids: [B1, B2] } });
    const { api, calls } = fakeApi(handler((call) => (call.method === 'PATCH' ? answer : undefined)));
    await form(api, 'SI2');
    setValue(m.container.querySelector<HTMLSelectElement>('select[name="kind"]'), 'ingredient');
    await click(button(m.container.querySelector('.pos-appbar')!, 'Save'));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ expected_version: 'v2', kind: 'ingredient', carries_over: false });
    expect(m.container.querySelector('[data-kind-blocked]')?.textContent).toBe(
      'Counted at Gulberg, Johar Town. Stop counting it there first, then change the kind.',
    );
    answer = fail(409, 'CONFIG_IN_USE', { entity: 'stock_item', id: 'SI2', used_by: { entity: 'menu_item', ids: ['I9'] } });
    await click(button(m.container.querySelector('.pos-appbar')!, 'Save'));
    expect(m.container.querySelector('[data-kind-blocked]')?.textContent).toBe(
      'Used by Soft drink 1.5 L. Remove it from these dishes first, then change the kind.',
    );
    expect(m.container.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it('[08a §9] 422 packet_unit shows its text on Counted in; the edit form links to the item page', async () => {
    const { api } = fakeApi(
      handler((call) => (call.method === 'PATCH' ? fail(422, 'CONFIG_REFERENCE_INVALID', { field: 'stock_unit', reason: 'packet_unit' }) : undefined)),
    );
    await form(api, 'SI1');
    expect(m.container.querySelector('a[href="#/stock-items/SI1/inventory"]')).not.toBeNull();
    setValue(m.container.querySelector<HTMLSelectElement>('select[name="kind"]'), 'packet');
    await click(button(m.container.querySelector('.pos-appbar')!, 'Save'));
    expect(m.container.querySelector('#si-unit .pos-field__error')?.textContent).toBe('A packet is counted in g. Change Counted in to g.');
  });
});

// 08d §8.4 (01c row C-1; 08 Part D S2, S4, S17): "Weigh on receipt" (g only), "Count pieces on receipt" (g / ml, not a
// packet), and is_a_item shown on a prepared item as "Count daily". A switch the cloud would refuse (its 400) is
// disabled and sent false, so a unit or kind change clears a stored flag in the same PATCH.
describe('[08d C-1 UI] stock item form: receiving fields, Count daily', () => {
  const MILK = { ...BEEF, stock_item_id: 'SI-MILK', name: 'Milk', stock_unit: 'ml', code: null, is_a_item: false, menu_cost: null };
  const WEIGHED = { ...ONION, stock_item_id: 'SI-W', name: 'Chicken', must_weigh_on_receipt: true, track_piece_count: true };
  const items = [POT, BEEF, ANDAY, TP1, MILK, WEIGHED];
  const sw = (attr: string) => m.container.querySelector<HTMLButtonElement>(`[data-${attr}] button[role="switch"]`);
  const help = (attr: string) => m.container.querySelector(`[data-${attr}] .pos-field__help`)?.textContent;
  const save = () => click(button(m.container.querySelector('.pos-appbar')!, 'Save'));

  it('[08d C-1 UI] Weigh on receipt: a g item ticks it and the PATCH sends must_weigh_on_receipt; a piece or ml item cannot', async () => {
    const { api, calls } = fakeApi(handler((call) => (call.method === 'PATCH' ? ok({ stock_item: BEEF }) : undefined), true, items));
    await form(api, 'SI-BEEF');
    expect(sw('weigh')).not.toBeNull();
    expect(sw('weigh')?.textContent).toBe(en['stock_item.f08d_weigh']);
    expect(sw('weigh')?.disabled).toBe(false);
    expect(sw('weigh')?.getAttribute('aria-checked')).toBe('false');
    expect(help('weigh')).toBe(en['stock_item.f08d_weigh_help']);
    await click(sw('weigh')!);
    await save();
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ expected_version: 'v1', must_weigh_on_receipt: true });

    for (const id of ['SI-EGG', 'SI-MILK']) {
      m.unmount();
      m = mount();
      await form(api, id);
      expect(sw('weigh')?.disabled, id).toBe(true);
      expect(help('weigh'), id).toBe(en['stock_item.f08d_weigh_g_only']);
    }
  });

  it('[08d C-1 UI] Count pieces on receipt: g and ml items tick it (PATCH track_piece_count); a piece item and a packet cannot', async () => {
    const { api, calls } = fakeApi(handler((call) => (call.method === 'PATCH' ? ok({ stock_item: MILK }) : undefined), true, items));
    await form(api, 'SI-MILK');
    expect(sw('pieces')?.textContent).toBe(en['stock_item.f08d_pieces']);
    expect(sw('pieces')?.disabled).toBe(false);
    expect(help('pieces')).toBe(en['stock_item.f08d_pieces_help']);
    await click(sw('pieces')!);
    await save();
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ expected_version: 'v1', track_piece_count: true });

    for (const id of ['SI-BEEF', 'SI1']) {
      m.unmount();
      m = mount();
      await form(api, id);
      expect(sw('pieces')?.disabled, id).toBe(false);
    }
    for (const id of ['SI-EGG', 'SI-TP1']) {
      m.unmount();
      m = mount();
      await form(api, id);
      expect(sw('pieces')?.disabled, id).toBe(true);
      expect(help('pieces'), id).toBe(en['stock_item.f08d_pieces_not_here']);
    }
  });

  it('[08d C-1 UI] stored flags show ticked; a unit change away from g clears Weigh, a change to packet clears Count pieces, in the same PATCH', async () => {
    const { api, calls } = fakeApi(handler((call) => (call.method === 'PATCH' ? ok({ stock_item: WEIGHED }) : undefined), true, items));
    await form(api, 'SI-W');
    expect(sw('weigh')?.getAttribute('aria-checked')).toBe('true');
    expect(sw('pieces')?.getAttribute('aria-checked')).toBe('true');
    await click(button(m.container, 'ml'));
    expect(sw('weigh')?.getAttribute('aria-checked')).toBe('false');
    expect(sw('weigh')?.disabled).toBe(true);
    expect(sw('pieces')?.getAttribute('aria-checked')).toBe('true');
    await save();
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toEqual({ expected_version: 'v1', stock_unit: 'ml', must_weigh_on_receipt: false });

    m.unmount();
    m = mount();
    await form(api, 'SI-W');
    setValue(m.container.querySelector<HTMLSelectElement>('select[name="kind"]'), 'packet');
    expect(sw('pieces')?.getAttribute('aria-checked')).toBe('false');
    expect(sw('weigh')?.getAttribute('aria-checked')).toBe('true');
    await save();
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toEqual({ expected_version: 'v1', kind: 'packet', track_piece_count: false });
  });

  it('[08d C-1 UI] a rename of a g item stored with Weigh on receipt sends only the name (stored flags are not re-sent)', async () => {
    const { api, calls } = fakeApi(handler((call) => (call.method === 'PATCH' ? ok({ stock_item: WEIGHED }) : undefined), true, items));
    await form(api, 'SI-W');
    expect(sw('weigh')?.getAttribute('aria-checked')).toBe('true');
    setValue(m.container.querySelector<HTMLInputElement>('input[name="name"]'), 'Chicken (whole)');
    await save();
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ expected_version: 'v1', name: 'Chicken (whole)' });
  });

  it('[08d C-1 UI] new: both receiving fields are sent on the POST when ticked', async () => {
    const { api, calls } = fakeApi(handler((call) => (call.method === 'POST' ? ok({ stock_item: { ...BEEF, stock_item_id: 'SI9' } }) : undefined), true, items));
    await form(api, 'new');
    setValue(m.container.querySelector<HTMLSelectElement>('select[name="kind"]'), 'ingredient');
    setValue(m.container.querySelector<HTMLInputElement>('input[name="name"]'), 'Chicken');
    await click(button(m.container, 'g'));
    await click(sw('weigh')!);
    await click(sw('pieces')!);
    await click(button(m.container, 'Create stock item'));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Chicken',
      stock_unit: 'g',
      carries_over: false,
      kind: 'ingredient',
      cost_category: 'food',
      is_a_item: false,
      must_weigh_on_receipt: true,
      track_piece_count: true,
    });
  });

  it('[08d C-1 UI] on a prepared item is_a_item reads "Count daily" (M-5) and is sent as is_a_item; an ingredient has three choices (15 v0.3 O-2)', async () => {
    const { api, calls } = fakeApi(handler((call) => (call.method === 'PATCH' ? ok({ stock_item: POT }) : undefined), true, items));
    await form(api, 'SI1');
    expect(sw('a-item')?.textContent).toBe(en['stock_item.f08d_count_daily']);
    expect(help('a-item')).toBe(en['stock_item.f08d_count_daily_help']);
    await click(sw('a-item')!);
    await save();
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ expected_version: 'v1', is_a_item: true });

    m.unmount();
    m = mount();
    await form(api, 'SI-BEEF');
    // ⚠️ 15 v0.3 O-2: an ingredient has the three choices of "How often is it counted?"
    expect(sw('a-item')).toBeNull();
    expect(m.container.querySelector('[data-count] .po-choice [aria-pressed="true"]')?.textContent).toBe('Every day');
  });

  it('[08d C-1 UI] every stock_item.f08d_* key has English and is listed in 08d/urdu-todo.md', () => {
    const ours = Object.keys(en).filter((k) => k.startsWith('stock_item.f08d_'));
    expect(ours.length).toBe(9);
    for (const key of ours) expect(todo08d.includes(`| \`${key}\` |`), key).toBe(true);
  });
});
