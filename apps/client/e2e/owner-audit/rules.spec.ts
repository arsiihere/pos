import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// 23 v0.2 §2, §5 (pictures 20 and 22): "Rules" and "Late times" at this config's four sizes, English and Urdu: nothing cut,
// nothing wider than the screen, no text under 14 px, every tap target 44 px high; read, change, own for a dish, back to
// usual. `RULES_SHOTS=<folder>` also saves the pictures.

const words = {
  en: { a: 'Saddar Branch', b: 'Clifton Branch', karahi: 'Karahi', drinks: 'Drinks', dish: 'Chicken Karahi', half: 'Half', full: 'Full', cola: 'Cola', roles: ['Waiter', 'Pass', 'Shift manager'] },
  ur: { a: 'صدر برانچ', b: 'کلفٹن برانچ', karahi: 'کڑاہی', drinks: 'مشروبات', dish: 'چکن کڑاہی', half: 'ہاف', full: 'فل', cola: 'کولا', roles: ['ویٹر', 'پاس', 'شفٹ مینیجر'] },
};
type Lang = keyof typeof words;
/** a name with no place to break */
const LONG = 'W'.repeat(40);
const PCT = 'late.orange_pct';

async function open(page: Page, lang: Lang, hash: string, old_hubs: string[] = []) {
  const w = words[lang];
  const puts: Array<{ branch_id: string | null; changes: Array<{ key: string; value: unknown }> }> = [];
  const item = (item_id: string, category_id: string, name: string, more: object = {}) => ({ item_id, category_id, name, variant_group_id: null, variant_name: null, cook_time_ms: 1_500_000, archived_at: null, routes: [{ branch_id: 'B1' }, { branch_id: 'B2' }], ...more });
  const menu = {
    can_edit_tenant: true, tax_classes: [], next_cursor: null,
    categories: [{ category_id: 'C1', name: w.karahi }, { category_id: 'C2', name: w.drinks }],
    variant_groups: [{ variant_group_id: 'G', name: w.dish, archived_at: null }],
    items: [item('H', 'C1', w.dish, { variant_group_id: 'G', variant_name: w.half }), item('F', 'C1', w.dish, { variant_group_id: 'G', variant_name: w.full }), item('COLA', 'C2', w.cola, { cook_time_ms: 120_000 }), item('LONG', 'C2', LONG)],
  };
  const row = (key: string, value: unknown, more: object = {}) => ({ key, branch_id: null, category_id: null, item_id: null, value, ...more });
  const rows = [row('late.stands_min', 2, { category_id: 'C2' }), row(PCT, 150, { item_id: 'H' }), row(PCT, 150, { item_id: 'F' }), row('late.alert_pct', 'off', { item_id: 'LONG' })];
  await page.addInitScript(() => {
    sessionStorage.setItem('owner_access_token', 'A1');
    sessionStorage.setItem('owner_refresh_token', 'R1');
    sessionStorage.setItem('owner_user', JSON.stringify({ user_id: 'U1', display_name: 'Owner', tenant_id: 'T1', allowed_branch_ids: ['B1', 'B2'] }));
  });
  await page.route('**/v1/**', (route) => {
    const request = route.request();
    const p = new URL(request.url()).pathname;
    let answer: unknown = null;
    if (p === '/v1/admin/branches') answer = { branches: [{ branch_id: 'B1', name: w.a, status: 'active' }, { branch_id: 'B2', name: w.b, status: 'active' }] };
    if (p === '/v1/admin/menu') answer = menu;
    if (p === '/v1/admin/roles') answer = { roles: [...w.roles, LONG].map((name, i) => ({ role_id: `R${i}`, name })) };
    if (p === '/v1/admin/rules') {
      if (request.method() === 'PUT') {
        puts.push(request.postDataJSON() as (typeof puts)[number]);
        answer = { version: `v${puts.length + 1}` };
      } else answer = { version: 'v1', rows, old_hubs };
    }
    return route.fulfill({ status: answer === null ? 404 : 200, contentType: 'application/json', body: JSON.stringify(answer === null ? { error: { code: 'ROUTE_NOT_FOUND', message: 'audit', details: {} } } : { data: answer }) });
  });
  await page.goto(`/owner/?lang=${lang}${hash}`);
  await expect(page.locator('[data-card]').first()).toBeVisible();
  return puts;
}

/** what is wrong with the look of the page */
const faults = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`page ${document.documentElement.scrollWidth} px wide`);
    for (const box of document.querySelectorAll<HTMLElement>('.pos-content, [role="dialog"], .rul-one')) if (box.scrollWidth > box.clientWidth + 1) out.push(`${box.className} scrolls sideways`);
    for (const el of document.querySelectorAll<HTMLElement>('.pos-content *, .pos-appbar *, [role="dialog"] *')) {
      const says = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim() !== '');
      const r = el.getBoundingClientRect();
      const what = (el.textContent ?? '').slice(0, 40);
      if (r.width === 0) continue;
      if (says && parseFloat(getComputedStyle(el).fontSize) < 14) out.push(`small: ${what}`);
      if (r.left < -1 || r.right > window.innerWidth + 1) out.push(`outside: ${what}`);
      if (el.matches('button, .pos-content input, [role="dialog"] input, .pos-content a') && (el.closest('label.tfo-when, label.tfo-check') ?? el).getBoundingClientRect().height < 44) out.push(`tap ${r.height}: ${what}`); // a round or square box: its whole line is the tap target
      const card = el.closest('.tfo-card')?.getBoundingClientRect();
      if (card !== undefined && (r.left < card.left - 1 || r.right > card.right + 1)) out.push(`outside its card: ${what}`);
    }
    return [...new Set(out)];
  });

for (const lang of ['en', 'ur'] as const) {
  const w = words[lang];
  const pick = (en: string, ur: string) => (lang === 'en' ? en : ur);
  const press = (page: Page, en: string, ur: string) => page.getByRole('button', { name: pick(en, ur), exact: true }).click();
  const seen = async (page: Page, project: string, name: string) => {
    expect(await faults(page)).toEqual([]);
    const dir = process.env['RULES_SHOTS'];
    if (dir === undefined) return;
    mkdirSync(dir, { recursive: true });
    // the shell scrolls inside the window: a window as high as the page shows all of it
    const size = page.viewportSize()!;
    const height = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.pos-content')].map((el) => el.scrollHeight + 160)));
    await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) });
    await page.screenshot({ path: `${dir}/${name}-${project}-${lang}.png` });
    await page.setViewportSize(size);
  };

  test(`picture 20 how it works now · ${lang}`, async ({ page }, info) => {
    await open(page, lang, '#/rules');
    await expect(page.locator('[data-rule="orange"]')).toContainText(pick('2 own', '2 اپنے'));
    await seen(page, info.project.name, '20-rules');
    await page.locator('[data-rule="orange"] a').click();
    await expect(page.locator('[data-card="numbers"]')).toBeVisible();
  });

  test(`picture 22 late times: change, own for a dish, back to usual · ${lang}`, async ({ page }, info) => {
    const puts = await open(page, lang, '#/rules/late');
    const box = (key: string) => page.locator(`[data-card="numbers"] input[name="${key}"]`);
    await expect(page.locator('[data-target]')).toHaveCount(3);
    await seen(page, info.project.name, '22-late');
    await box(PCT).fill('99');
    await seen(page, info.project.name, '22-wrong');
    await box(PCT).fill('140');
    await expect(page.locator('[data-example]')).toContainText('28');
    await page.locator('input[name="rul-search"]').fill(w.cola);
    await expect(page.locator('[data-target="i|COLA"]')).toContainText(pick('Same as category', 'کیٹیگری جیسا'));
    await seen(page, info.project.name, '22-search');
    await page.locator('[data-target="i|COLA"] button').click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('[data-key="late.press_start_min"] button').click();
    await dialog.locator('input[name="late.stands_min"]').fill('9');
    await seen(page, info.project.name, '22-dish');
    await press(page, 'Use these', 'یہ استعمال کریں');
    await expect(page.locator('[data-target="i|COLA"] .rul-chip')).toHaveText(pick('Own', 'اپنا'));
    await press(page, 'Save', 'محفوظ کریں');
    await expect.poll(() => puts.length).toBe(1);
    expect(puts[0]).toMatchObject({ branch_id: null, changes: [{ key: PCT, value: 140 }, { key: 'late.press_start_min', value: 'off' }, { key: 'late.stands_min', value: 9 }] });
    await press(page, 'Back to usual', 'عام طریقے پر واپس');
    await expect(box(PCT)).toHaveValue('125');
    await press(page, 'Save', 'محفوظ کریں');
    await expect.poll(() => puts.length).toBe(2);
    expect(puts[1]).toMatchObject({ changes: [{ key: PCT, value: null }] });
  });

  test(`24 T-8, picture 28 giving out: the usual way, only some roles, paid bills · ${lang}`, async ({ page }, info) => {
    const puts = await open(page, lang, '#/rules');
    await page.locator('[data-rule="handover.back_who"] a').click();
    await expect(page.locator('.rul-choice')).toHaveCount(6);
    await seen(page, info.project.name, '28-giving-out');
    await page.locator('input[name="handover.back_who"]').nth(1).check();
    await seen(page, info.project.name, '28-no-role');
    for (const id of ['R1', 'R3']) await page.locator(`input[name="role"][value="${id}"]`).check();
    await page.locator('input[name="handover.back_ok"][value="yes"]').check();
    await page.locator('input[name="handover.back_paid"][value="no"]').check();
    await seen(page, info.project.name, '28-changed');
    await press(page, 'Save', 'محفوظ کریں');
    await expect.poll(() => puts.length).toBe(1);
    expect(puts[0]).toMatchObject({ branch_id: null, changes: [{ key: 'handover.back_who', value: ['R1', 'R3'] }, { key: 'handover.back_ok', value: 'yes' }, { key: 'handover.back_paid', value: 'no' }] });
  });

  test(`a branch whose hub needs the update · ${lang}`, async ({ page }, info) => {
    await open(page, lang, '#/rules/late/B1', ['B1']);
    await expect(page.locator('[data-card="numbers"] input:enabled')).toHaveCount(1);
    await seen(page, info.project.name, '22-old-hub');
  });
}
