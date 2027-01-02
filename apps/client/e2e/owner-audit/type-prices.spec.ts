import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { TypePricesData } from '@pos/events';
import { aMenu } from '../../src/features/owner/type-prices/test-data';

// 20 v0.4 §5 (pictures 01 to 03b): "Prices by order type" at this config's four sizes, English and Urdu: nothing cut,
// nothing wider than the screen, no text under 14 px, every tap target 44 px high. `TYPE_PRICES_SHOTS=<folder>` also
// saves the pictures.

const names = { en: { a: 'Saddar Branch', b: 'Clifton Branch' }, ur: { a: 'صدر برانچ', b: 'کلفٹن برانچ' } };
type Lang = keyof typeof names;
/** a name with no place to break */
const LONG = 'W'.repeat(40);

function branches(): Record<string, TypePricesData> {
  const base = aMenu();
  const things = base.things.map((x) => (x.ref_id === 'I_COLA' ? { ...x, name: LONG, size: '1.5 L' } : x));
  const set = {
    percents: [{ order_type: 'delivery' as const, category_id: null, percent_bp: 1_000 }, { order_type: 'delivery' as const, category_id: 'C_DRINKS', percent_bp: 0 }, { order_type: 'parking' as const, category_id: null, percent_bp: 500 }],
    fixed: [{ order_type: 'delivery' as const, kind: 'item' as const, ref_id: 'I_ROTI', price_minor: 2_000 }, { order_type: 'takeaway' as const, kind: 'item' as const, ref_id: 'I_KARAHI', price_minor: 12_000 }],
  };
  return {
    B1: { ...base, branch_id: 'B1', things, ...set },
    B2: { ...base, branch_id: 'B2', things: things.map((x) => (x.ref_id === 'I_KARAHI' ? { ...x, menu_minor: 130_000 } : x)), percents: [], fixed: [{ order_type: 'delivery', kind: 'item', ref_id: 'I_KARAHI', price_minor: 150_000 }], sleeping: [{ kind: 'item', ref_id: 'I_OLD' }], hub_ready: false },
  };
}

async function open(page: Page, lang: Lang) {
  const puts: Array<Record<string, unknown>> = [];
  const data = branches();
  await page.addInitScript(() => {
    sessionStorage.setItem('owner_access_token', 'A1');
    sessionStorage.setItem('owner_refresh_token', 'R1');
    sessionStorage.setItem('owner_user', JSON.stringify({ user_id: 'U1', display_name: 'Owner', tenant_id: 'T1', allowed_branch_ids: ['B1', 'B2'] }));
  });
  await page.route('**/v1/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    let answer: unknown = null;
    if (url.pathname === '/v1/admin/branches') answer = { branches: [{ branch_id: 'B1', name: names[lang].a, status: 'active' }, { branch_id: 'B2', name: names[lang].b, status: 'active' }] };
    if (url.pathname === '/v1/admin/type-prices') {
      if (request.method() === 'PUT') {
        puts.push(request.postDataJSON() as Record<string, unknown>);
        answer = { branch_id: 'B1', version: 'v2' };
      } else answer = data[url.searchParams.get('branch_id')!];
    }
    return route.fulfill({ status: answer === null ? 404 : 200, contentType: 'application/json', body: JSON.stringify(answer === null ? { error: { code: 'ROUTE_NOT_FOUND', message: 'audit', details: {} } } : { data: answer }) });
  });
  await page.goto(`/owner/?lang=${lang}#/type-prices`);
  // which branch: asked once
  await page.locator('[data-branch-id="B1"]').click();
  await page.locator('main .pos-btn--primary').click();
  await expect(page.locator('[data-row="item|I_KARAHI"]')).toBeVisible();
  return puts;
}

/** what is wrong with the look of the page */
const faults = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`page ${document.documentElement.scrollWidth} px wide`);
    for (const box of document.querySelectorAll<HTMLElement>('.pos-content, .tp-wrap, .pos-dialog, [role="dialog"]')) if (box.scrollWidth > box.clientWidth + 1) out.push(`${box.className} scrolls sideways`);
    for (const el of document.querySelectorAll<HTMLElement>('.pos-content *, .pos-appbar *, [role="dialog"] *')) {
      const says = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim() !== '');
      const r = el.getBoundingClientRect();
      const what = (el.textContent ?? '').slice(0, 40);
      if (r.width === 0) continue;
      if (says && parseFloat(getComputedStyle(el).fontSize) < 14) out.push(`small: ${what}`);
      if (r.left < -1 || r.right > window.innerWidth + 1) out.push(`outside: ${what}`);
      if (el.matches('.pos-content button, .pos-content input:not([type="radio"]), [role="dialog"] button, .tp-way') && r.height < 44) out.push(`tap ${r.height}: ${what}`);
      const cell = el.closest('td, th')?.getBoundingClientRect();
      if (cell !== undefined && (r.left < cell.left - 1 || r.right > cell.right + 1)) out.push(`outside its cell: ${what}`);
    }
    return [...new Set(out)];
  });

for (const lang of ['en', 'ur'] as const) {
  const pick = (en: string, ur: string) => (lang === 'en' ? en : ur);
  const shot = async (page: Page, project: string, name: string) => {
    const dir = process.env['TYPE_PRICES_SHOTS'];
    if (dir === undefined) return;
    mkdirSync(dir, { recursive: true });
    const size = page.viewportSize()!;
    // the shell scrolls inside the window: a window as high as the page shows all of it
    const height = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.pos-content')].map((el) => el.scrollHeight + 160)));
    await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) });
    await page.screenshot({ path: `${dir}/${name}-${project}-${lang}.png` });
    await page.setViewportSize(size);
  };
  const shown = async (page: Page, project: string, name: string) => {
    await shot(page, project, name);
    expect(await faults(page)).toEqual([]);
  };
  const check = (page: Page) => page.getByRole('button', { name: pick('Check and save', 'دیکھیں اور محفوظ کریں') }).filter({ visible: true }).first();

  test(`pictures 01 to 03 the table, one price, check and save · ${lang}`, async ({ page }, info) => {
    const project = info.project.name;
    const puts = await open(page, lang);
    await shown(page, project, '01-table');
    await page.locator('[data-cell="delivery|item|I_KARAHI"]').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await shown(page, project, '02-one');
    await page.locator('input[name="fixed_price"]').fill('1350');
    await shown(page, project, '02-one-fixed');
    await page.getByRole('dialog').locator('.pos-btn--primary').click();
    await page.locator('input[name="percent|delivery|"]').fill('15');
    await page.locator('input[name="percent|delivery|"]').blur();
    await check(page).click();
    await expect(page.getByRole('dialog')).toContainText('1,350');
    await shown(page, project, '03-check');
    // [QA T-4] the biggest change stands at the top, and the X goes back
    expect(await page.locator('.tp-changes').evaluate((el) => el.scrollTop)).toBe(0);
    await page.getByRole('dialog').getByRole('button', { name: pick('Close', 'بند کریں') }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await check(page).click();
    await page.getByRole('dialog').locator('.pos-btn--primary').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(puts).toHaveLength(1);
    expect(puts[0]).toMatchObject({ branch_id: 'B1', version: 'v1' });
  });

  test(`[QA T-2] a wrong percentage or price: seen, in words, and the way to it · ${lang}`, async ({ page }, info) => {
    const project = info.project.name;
    await open(page, lang);
    const words = pick('A percentage goes from', '90');
    await page.locator('input[name="percent|delivery|"]').fill('250');
    await expect(page.locator('.tp-error')).toBeVisible();
    await expect(page.locator('.tp-error')).toContainText(words);
    await page.locator('input[name="percent|delivery|"]').fill('10');
    const last = page.locator('.tp-pct--cat[name^="percent|delivery|"]').last();
    await last.fill('300');
    await expect(page.locator('.tp-bad .tp-error')).toBeVisible();
    await shown(page, project, '05-wrong');
    await page.locator('.pos-content').first().evaluate((el) => el.scrollTo(0, 0));
    await check(page).click();
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.locator('[data-cell="delivery|item|I_KARAHI"]').click();
    await page.locator('input[name="fixed_price"]').fill('-5');
    await expect(page.getByRole('dialog').locator('.tp-error')).toBeVisible();
    await shown(page, project, '05-wrong-price');
  });

  test(`picture 03b copy to another branch · ${lang}`, async ({ page }, info) => {
    await open(page, lang);
    await page.locator('.tp-foot .pos-btn').last().click();
    await shown(page, info.project.name, '03b-pick');
    await page.locator('[data-copy-to="B2"]').click();
    await expect(page.locator('.tp-copied')).toBeVisible();
    await shown(page, info.project.name, '03b-copied');
  });
}
