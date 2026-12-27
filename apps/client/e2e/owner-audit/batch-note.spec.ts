import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// 08 v1.4.6 E3-20 (test #64): the owner app's recipe page of a prepared item says what publishing does to the next
// sheet, at this config's four sizes, English and Urdu. `INV_SHOTS=<folder>` also saves the pictures.

const T0 = 1_700_000_000_000;
const cost = { status: 'costed', minor: '55333', unknown_items: [] };
const DETAIL = {
  can_edit_tenant: true,
  recipe: { recipe_id: 'R1', owner_type: 'stock_item', owner_id: 'SI-1', owner_name: 'Kebab mix', owner_archived: false, archived: false, has_draft: true, published: null, plate_cost: cost, version: 'r1' },
  draft: {
    recipe_version_id: 'RV1',
    version_no: 1,
    status: 'draft',
    basis: 'per_batch',
    base_qty: null,
    measure_unit: null,
    batch_yield_qty: '160',
    batch_stock_unit: 'piece',
    misc_allowance_bp: 500,
    lines: [{ line_no: 1, stock_item_id: 'SI-2', stock_item_name: 'Beef mince', kind: 'ingredient', unit_name: 'g', qty: '2000', qty_basis: 'AP', line_cost: cost }],
    cost,
    warnings: [],
    created_by_name: 'Owner',
    published_by_name: null,
    published_at: null,
    version: 'v1',
  },
  published: null,
  history: [{ recipe_version_id: 'RV1', version_no: 1, status: 'draft', published_at: null, published_by_name: null }],
};
const item = (stock_item_id: string, name: string, kind: string, stock_unit: string) => ({ stock_item_id, name, kind, code: null, stock_unit, cost_category: 'food', is_a_item: true, archived_at: null, created_at: T0, version: 'v', branches: [], drawers: [], menu_cost: null });
const START = { en: 'If this item is counted daily and what it is made of changes', ur: 'اگر یہ چیز روز گنی جاتی ہے' } as const;

for (const lang of ['en', 'ur'] as const) {
  test(`owner app · recipe of a prepared item · ${lang}`, async ({ page }, info) => {
    await page.addInitScript(() => {
      sessionStorage.setItem('owner_access_token', 'A1');
      sessionStorage.setItem('owner_refresh_token', 'R1');
      sessionStorage.setItem('owner_user', JSON.stringify({ user_id: 'U1', display_name: 'Owner', tenant_id: 'T1', allowed_branch_ids: ['B1'] }));
    });
    await page.route('**/v1/**', (route) => {
      const p = new URL(route.request().url()).pathname;
      const data =
        p === '/v1/admin/branches' ? { branches: [{ branch_id: 'B1', name: 'Main', status: 'active' }] }
        : p.startsWith('/v1/admin/recipes/') ? DETAIL
        : p === '/v1/admin/stock-items' ? { can_edit_tenant: true, stock_items: [item('SI-1', 'Kebab mix', 'prepared', 'piece'), item('SI-2', 'Beef mince', 'ingredient', 'g')] }
        : null;
      const body = data === null ? { error: { code: 'ROUTE_NOT_FOUND', message: 'audit', details: {}, request_id: 'R' } } : { data };
      return route.fulfill({ status: data === null ? 404 : 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.goto(`/owner/?lang=${lang}#/recipes/R1`);
    const note = page.locator('[data-batch-note]');
    await expect(note).toContainText(START[lang]);
    await expect(note).toBeInViewport({ ratio: 1 });
    const cut = await note.evaluate((el) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight, document.documentElement.scrollWidth - window.innerWidth]);
    for (const px of cut) expect(px).toBeLessThanOrEqual(1);
    if (lang === 'ur') expect(await note.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight)), 'room for Urdu lines').toBeGreaterThan(28);
    const dir = process.env['INV_SHOTS'];
    if (dir !== undefined) {
      mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: `${dir}/owner-note-${info.project.name}-${lang}.png` });
    }
  });
}
