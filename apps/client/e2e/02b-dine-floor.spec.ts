import { expect, test, type Page } from '@playwright/test';
import { hub, LANGS, sheet, signInOn, signOut, tr, type Lang } from './02b-support';

// ⚠️ 02a-DINE lane U1a (hand-off 02a-dine frames Floor*, FloorRush*, FloorEmpty*, FloorOffline*, Floor__*__ur,
// FloorKiosk; CHANGES §1, GAPS G1 client half, G15, G17, G18): the Dine in floor on the tablet (portrait 800×1280,
// landscape 1280×800, en + ur) and the kiosk (1366, 1920). Read only: no table is seated here (a free table's sheet
// opens and closes; Seat a table sends nothing), so the run never takes a pair from the table pool.

const floor = (page: Page) => page.locator('main.dn-floor');
const floorChip = (page: Page, name: string) => page.locator('.dn-floors button', { hasText: name });

/** Every text the tile draws is ≥ 14 px (the frames' floor rule). */
async function smallestTileText(page: Page): Promise<number> {
  return page.locator('.dn-t').first().evaluate(() => {
    let min = Infinity;
    for (const el of document.querySelectorAll('.dn-t, .dn-t *')) {
      const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '');
      if (own) min = Math.min(min, parseFloat(getComputedStyle(el).fontSize));
    }
    return min;
  });
}

async function noSideScroll(page: Page): Promise<void> {
  const [scroll, width] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll, 'the page never scrolls sideways').toBeLessThanOrEqual(width);
}

for (const lang of LANGS) {
  test(`[02a-DINE DN-G1, DN-G17, DN-2, DN-4] the Dine-in-only tablet: one screen, floor headings, tiles, Needs you, legend, density, Seat a table (${lang})`, async ({ page }, info) => {
    test.skip(!info.project.name.startsWith('tablet'), 'the one-screen floor runs on the tablet viewports');
    const portrait = info.project.name === 'tablet-portrait';
    await signInOn(page, hub().dine, lang);
    try {
      await expect(page).toHaveURL(/#\/tables/);
      await expect(floor(page)).toBeVisible();
      await expect(floor(page)).toHaveClass(portrait ? /dn-floor--p/ : /^(?!.*dn-floor--p)/);
      // G1: no tab bar; the context slot names the screen
      await expect(page.locator('header.top nav.tabs-top')).toHaveCount(0);
      const ctx = page.locator('header.top .tk-ctx');
      await expect(ctx).toContainText(tr(lang, 'dn.ctx.dine'));
      await expect(ctx).toContainText(tr(lang, 'dn.f.all'));
      // G17: All floors + each floor; headings are the floor's name, never "No zone"
      await expect(floorChip(page, tr(lang, 'dn.f.all'))).toHaveAttribute('aria-pressed', 'true');
      const heads = page.locator('.dn-zone__h');
      await expect(heads.first()).toBeVisible();
      const texts = await heads.allTextContents();
      expect(texts.some((x) => x.includes('Ground floor'))).toBe(true);
      expect(texts.some((x) => x.includes('Rooftop'))).toBe(true);
      expect(texts.join(' ')).not.toContain(tr(lang, 'zones.none'));
      // tiles: a free table is a solid white tile with "4 seats"; text ≥ 14 px
      const free = page.locator('.dn-t--free').first();
      await expect(free).toContainText(tr(lang, 'dn.st.free'));
      await expect(free).toContainText(tr(lang, 'dn.t.seats', { n: '4' }));
      expect(await smallestTileText(page)).toBeGreaterThanOrEqual(14);
      // Needs you: the strip (portrait) or the side column (landscape)
      await expect(page.locator(portrait ? '.dn-nys' : '.dn-side')).toBeVisible();
      if (portrait) await expect(page.locator('.dn-pbar')).toBeVisible();
      // the legend filters by state: Free keeps free tiles only; a second tap shows every tile again
      const all = await page.locator('.dn-t').count();
      const freeLegend = page.locator('.dn-lgd button.s-free');
      await freeLegend.click();
      await expect(freeLegend).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.dn-map .dn-t:not(.dn-t--free)')).toHaveCount(0);
      await freeLegend.click();
      await expect(page.locator('.dn-t')).toHaveCount(all);
      // density
      const dense = page.locator('.dn-icb[aria-pressed]');
      await dense.click();
      await expect(page.locator('.dn-tiles--dense').first()).toBeVisible();
      await dense.click();
      await expect(page.locator('.dn-tiles--dense')).toHaveCount(0);
      // a floor chip writes the floor into the route and keeps that floor's tables only
      await floorChip(page, 'Rooftop').click();
      await expect(page).toHaveURL(/#\/tables\?floor=FL-R$/);
      await expect(page.locator('.dn-t[data-table^="G"]')).toHaveCount(0);
      // Seat a table (the one primary action): the free tables by floor, a pick opens that table's sheet, nothing sent
      const sent: string[] = [];
      page.on('request', (r) => {
        if (r.method() === 'POST' && r.url().includes('/commands/')) sent.push(r.url());
      });
      await page.getByRole('button', { name: tr(lang, 'dn.f.seat') }).click();
      const picker = page.locator('.dlg[role="dialog"]');
      await expect(picker.getByRole('heading', { name: tr(lang, 'dn.f.seat') })).toBeVisible();
      const pick = picker.locator('.dn-pickt button').first();
      await expect(pick).toContainText(tr(lang, 'dn.t.seats', { n: '4' }));
      const id = (await pick.locator('b').textContent())!;
      await pick.click();
      await expect(page).toHaveURL(new RegExp(`#/tables/${id}\\?.*floor=FL-R`));
      await expect(sheet(page)).toBeVisible();
      expect(sent, 'Seat a table opens the sheet only (no OpenTable)').toEqual([]);
      await sheet(page).getByRole('button', { name: tr(lang, 'common.close') }).first().click();
      await expect(page).toHaveURL(/#\/tables\?floor=FL-R$/);
      await noSideScroll(page);
    } finally {
      await signOut(page, info, lang);
    }
  });
}

test('[02a-DINE DN-1] rotation: an open sheet stays the same table, the floor filter and the floor stay', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('tablet'), 'rotation is a tablet thing');
  const lang: Lang = 'en';
  const from = page.viewportSize()!;
  await signInOn(page, hub().dine, lang);
  try {
    await floorChip(page, 'Rooftop').click();
    await expect(page).toHaveURL(/floor=FL-R$/);
    // scroll the map a little, then open a free table's sheet (read only)
    const map = page.locator('.dn-map');
    await map.evaluate((el) => el.scrollTo(0, 120));
    const tile = page.locator('.dn-t--free').nth(2);
    const id = (await tile.getAttribute('data-table'))!;
    await tile.click();
    await expect(sheet(page)).toBeVisible();
    const url = page.url();
    expect(url).toMatch(new RegExp(`#/tables/${id}\\?.*floor=FL-R`));
    const scrolled = await map.evaluate((el) => el.scrollTop);
    // rotate
    await page.setViewportSize({ width: from.height, height: from.width });
    await expect(floor(page)).toHaveClass(from.width > from.height ? /dn-floor--p/ : /^(?!.*dn-floor--p)/);
    await expect(sheet(page)).toBeVisible();
    expect(page.url()).toBe(url);
    await expect(floorChip(page, 'Rooftop')).toHaveAttribute('aria-pressed', 'true');
    if (scrolled > 0) expect(await map.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    // and back: the same table still
    await page.setViewportSize(from);
    await expect(sheet(page)).toBeVisible();
    expect(page.url()).toBe(url);
    await sheet(page).getByRole('button', { name: tr(lang, 'common.close') }).first().click();
    await expect(page).toHaveURL(/#\/tables\?floor=FL-R$/);
    await expect(floorChip(page, 'Rooftop')).toHaveAttribute('aria-pressed', 'true');
  } finally {
    await signOut(page, info, lang);
  }
});

for (const size of [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
]) {
  test(`[02a-DINE DN-G18] the kiosk floor at ${size.width}: Floor now, the map, tabs kept (a many-screen profile)`, async ({ page }, info) => {
    test.skip(info.project.name !== 'kiosk', 'the kiosk viewport');
    const lang: Lang = 'en';
    await page.setViewportSize(size);
    await signInOn(page, hub().kiosk, lang);
    try {
      await page.evaluate(() => (window.location.hash = '#/tables'));
      await expect(floor(page)).toHaveClass(/dn-floor--k/);
      await expect(page.locator('.dn-side h2')).toHaveText(tr(lang, 'dn.ny.floor'));
      await expect(page.locator('.dn-side')).toContainText(tr(lang, 'dn.ny.floor_sub'));
      // a many-screen profile keeps its tabs and New order
      await expect(page.locator('header.top nav.tabs-top')).toBeVisible();
      await expect(floor(page).getByRole('button', { name: tr(lang, 'order.new') })).toBeVisible();
      await expect(floorChip(page, tr(lang, 'dn.f.all'))).toHaveAttribute('aria-pressed', 'true');
      expect(await smallestTileText(page)).toBeGreaterThanOrEqual(14);
      await noSideScroll(page);
    } finally {
      await signOut(page, info, lang);
    }
  });
}
