import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { deviceFor, escapeRe, menuTile, rushOff, shiftOpen, signInOn, takeawayTab } from './02b-support';
import { closeAll, LANGS, screen, t1Run, t1RunsHere, tr } from './t1-support';

// 05 v1.0.49 QC-2 (R2-29): money staying LTR in Urdu is the rule; the bugs were the context title running under
// "Customer screen" and the rail's last bill row clipped by the stats. Checked in a real browser, en + ur, at
// 1456 × 816 and 1920 × 1080, on the cashier kiosk (the only device with the Customer screen button).

const SIZES = [
  { width: 1456, height: 816 },
  { width: 1920, height: 1080 },
];

async function payLater(page: Page, lang: Parameters<typeof tr>[0], item: string): Promise<void> {
  await takeawayTab(page);
  await menuTile(page, item).click();
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/submit-order'));
  await page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_later'))}`) }).click();
  await sent;
}

for (const lang of LANGS) {
  test(`[05 v1.0.49 QC-2, R2-29] the desk title never runs under "Customer screen"; the rail's last row is above the stats (${lang})`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'kiosk', 'the Customer screen button is on the cashier kiosk');
    const run = t1Run('bag', info, lang);
    const cash = await screen(browser, info.project.use.viewport!);
    try {
      const page = cash.page;
      await rushOff(page);
      await signInOn(page, deviceFor(info), lang, 'Owner');
      await shiftOpen(page, lang);
      // enough bills for the rail to scroll at 816 px
      for (let i = 0; i < 7; i++) await payLater(page, lang, run.items.main.name);
      await page.evaluate(() => (window.location.hash = '#/bills'));
      await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('.dk-list .dk-row').nth(6)).toBeAttached({ timeout: 15_000 });

      for (const size of SIZES) {
        await page.setViewportSize(size);
        await page.waitForTimeout(300);
        const at = `${size.width} px`;

        // the context title (and its shift line) never under the Customer screen button
        const btn = await page.locator('header.top .cd-open').boundingBox();
        expect(btn, at).not.toBeNull();
        const texts = page.locator('header.top .tk-ctx > div > :not(.cd-open)');
        const n = await texts.count();
        expect(n, at).toBeGreaterThan(0);
        // the title and its shift line (the drawer's name, R2-28) both show at every width
        expect(n, at).toBe(2);
        for (let i = 0; i < n; i++) {
          const box = await texts.nth(i).boundingBox();
          expect(box !== null && box.width >= 80, `${at} title ${i} shown`).toBe(true);
          if (box === null) continue;
          if (lang === 'ur') expect(box.x, `${at} title ${i}`).toBeGreaterThanOrEqual(btn!.x + btn!.width - 1);
          else expect(box.x + box.width, `${at} title ${i}`).toBeLessThanOrEqual(btn!.x + 1);
        }
        // its text is cut with an ellipsis, never drawn past its box
        const overflow = await texts.evaluateAll((els) =>
          els.some((el) => {
            const cs = getComputedStyle(el);
            return el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis';
          }),
        );
        expect(overflow, `${at} title overflows`).toBe(false);

        // the bill column keeps room for the bill's lines (the rail and the pay column narrow below 1600 px)
        const billCol = await page.locator('.dk-body > .dk-bill').boundingBox();
        expect(billCol!.width, `${at} bill column`).toBeGreaterThanOrEqual(440);

        // the rail list scrolled to its end: the last row is whole and above the stats
        await page.locator('.dk-list').evaluate((el) => el.scrollTo(0, el.scrollHeight));
        await page.waitForTimeout(150);
        const last = await page.locator('.dk-list .dk-row').last().boundingBox();
        const list = await page.locator('.dk-list').boundingBox();
        const stats = await page.locator('.dk-take').boundingBox();
        expect(last && list && stats, at).toBeTruthy();
        expect(list!.y + list!.height, `${at} list bottom`).toBeLessThanOrEqual(stats!.y + 1);
        expect(last!.y + last!.height, `${at} last row bottom`).toBeLessThanOrEqual(stats!.y + 1);
        expect(last!.y + last!.height, `${at} last row inside the list`).toBeLessThanOrEqual(list!.y + list!.height + 1);
      }
    } finally {
      await closeAll(info, lang, cash);
    }
  });
}

// ⚠️ 05 v1.0.50 QD-12 (F50, R3-28): at 1456 px "More" was clipped (en and ur) and the Urdu "تقسیم" label sat off its S
// key. With a bill open, every bill action button is whole inside its row, its label is not cut, and a key cap sits on
// its label's line.
for (const lang of LANGS) {
  test(`[05 v1.0.50 QD-12, F50 R3-28] every bill action button is whole inside its row, en + ur, 1456 and 1920 px (${lang})`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'kiosk', 'the cashier kiosk desk');
    const run = t1Run('bag', info, lang);
    const cash = await screen(browser, info.project.use.viewport!);
    try {
      const page = cash.page;
      await rushOff(page);
      await signInOn(page, deviceFor(info), lang, 'Owner');
      await shiftOpen(page, lang);
      await payLater(page, lang, run.items.main.name);
      await page.evaluate(() => (window.location.hash = '#/bills'));
      await expect(page.locator('.dk-list .dk-row').first()).toBeVisible({ timeout: 15_000 });
      await page.locator('.dk-list .dk-row').first().click();
      await expect(page.locator('.dk-acts .tk-btn')).toHaveCount(4, { timeout: 15_000 });

      for (const size of SIZES) {
        await page.setViewportSize(size);
        await page.waitForTimeout(300);
        const at = `${size.width} px ${lang}`;
        const row = (await page.locator('.dk-acts').boundingBox())!;
        const col = (await page.locator('.dk-body > .dk-bill').boundingBox())!;
        expect(row.x, `${at} row inside the bill column`).toBeGreaterThanOrEqual(col.x - 1);
        expect(row.x + row.width, `${at} row inside the bill column`).toBeLessThanOrEqual(col.x + col.width + 1);
        const btns = page.locator('.dk-acts .tk-btn');
        for (let i = 0; i < 4; i++) {
          const b = btns.nth(i);
          const box = (await b.boundingBox())!;
          const name = (await b.textContent()) ?? `#${i}`;
          expect(box.x, `${at} "${name}" left edge`).toBeGreaterThanOrEqual(row.x - 1);
          expect(box.x + box.width, `${at} "${name}" right edge`).toBeLessThanOrEqual(row.x + row.width + 1);
          // nothing inside it is cut: its content fits its box, every child inside it
          const cut = await b.evaluate((el) => {
            const r = el.getBoundingClientRect();
            if (el.scrollWidth > el.clientWidth + 1) return 'scroll';
            for (const c of el.children) {
              const k = c.getBoundingClientRect();
              if (k.width === 0) continue;
              if (k.left < r.left - 1 || k.right > r.right + 1 || k.top < r.top - 1 || k.bottom > r.bottom + 1) return c.className || c.tagName;
            }
            return null;
          });
          expect(cut, `${at} "${name}" cut`).toBeNull();
        }
        // the Split key cap sits on its label's line (its middle within the label's line box)
        const split = btns.first();
        const kbd = (await split.locator('.tk-kbd').boundingBox())!;
        const label = await split.evaluate((el) => {
          const range = document.createRange();
          const text = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '');
          if (text === undefined) return null;
          range.selectNode(text);
          const r = range.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom };
        });
        expect(label, `${at} Split label`).not.toBeNull();
        const mid = kbd.y + kbd.height / 2;
        expect(mid, `${at} S key on the label's line`).toBeGreaterThanOrEqual(label!.top - 2);
        expect(mid, `${at} S key on the label's line`).toBeLessThanOrEqual(label!.bottom + 2);
      }
    } finally {
      await closeAll(info, lang, cash);
    }
  });
}

// ⚠️ 05 v1.0.72 QA14-27 (MINOR): on Counter 2 opening a bill scrolled the whole page and cut the top bar. Opening any
// bill (the first, the last in a scrolled rail) leaves the page and every parent of the desk at the top: the shell's bar
// is whole at y 0, at 1366 × 768 (a small counter screen), 1456 × 816 and 1920 × 1080.
for (const lang of LANGS) {
  test(`[05 v1.0.72 QA14-27] opening a bill never scrolls the page or cuts the top bar (${lang})`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'kiosk' && info.project.name !== 'tablet-landscape', 'the counter desk (kiosk or a tablet counter)');
    const run = t1Run('bag', info, lang);
    const cash = await screen(browser, info.project.use.viewport!);
    try {
      const page = cash.page;
      await rushOff(page);
      await signInOn(page, deviceFor(info), lang, 'Owner');
      await shiftOpen(page, lang);
      for (let i = 0; i < 7; i++) await payLater(page, lang, run.items.main.name);
      await page.evaluate(() => (window.location.hash = '#/bills'));
      await expect(page.locator('.dk-list .dk-row').nth(6)).toBeAttached({ timeout: 15_000 });
      for (const size of [{ width: 1280, height: 720 }, { width: 1024, height: 768 }, { width: 1366, height: 768 }, ...SIZES]) {
        await page.setViewportSize(size);
        await page.waitForTimeout(300);
        for (const which of ['first', 'last'] as const) {
          const at = `${size.width} px ${lang} ${which}`;
          const row = which === 'first' ? page.locator('.dk-list .dk-row').first() : page.locator('.dk-list .dk-row').last();
          await row.click();
          await expect(page.locator('.dk-acts .tk-btn').first()).toBeVisible({ timeout: 15_000 });
          await page.waitForTimeout(300);
          const scrolled = await page.evaluate(() => {
            const out: string[] = [];
            if (window.scrollY !== 0) out.push(`window ${window.scrollY}`);
            // the page itself has nothing to scroll (a taller page lets any focus or key push the bar off)
            const doc = document.scrollingElement!;
            if (doc.scrollHeight > doc.clientHeight + 1) out.push(`page ${doc.scrollHeight} > ${doc.clientHeight}`);
            const root = document.querySelector('.dk-root');
            for (let el = root?.parentElement ?? null; el !== null; el = el.parentElement) if (el.scrollTop !== 0) out.push(`${el.tagName}.${el.className} ${el.scrollTop}`);
            return out;
          });
          expect(scrolled, `${at} scrolled`).toEqual([]);
          const bar = (await page.locator('header.top').boundingBox())!;
          expect(bar.y, `${at} top bar`).toBeGreaterThanOrEqual(0);
        }
      }
    } finally {
      await closeAll(info, lang, cash);
    }
  });
}

// ⚠️ 05 v1.0.73 QA15 NIT (desk): "The header wraps and cuts off on the offline and inbox screens of Counter 1". The
// QC-2 header rules applied only while the desk was on screen (`:has(.dk-root)`). On the inbox and with the hub offline,
// at 1456 and 1920 px, en + ur: no text in the header runs onto a second line and nothing sits outside the bar.
async function headerFaults(page: Page): Promise<string[]> {
  return page.locator('header.top').evaluate((h) => {
    const bad: string[] = [];
    const hb = h.getBoundingClientRect();
    if (h.scrollWidth > h.clientWidth + 1) bad.push(`the bar overflows (${h.scrollWidth} > ${h.clientWidth})`);
    for (const el of Array.from(h.querySelectorAll<HTMLElement>('*'))) {
      if (el.closest('[role="menu"]') !== null) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const name = `${el.tagName.toLowerCase()}.${String(el.className).trim().replace(/\s+/g, '.')}`;
      if (r.top < hb.top - 1 || r.bottom > hb.bottom + 1) bad.push(`${name}: outside the bar [${Math.round(r.top)}–${Math.round(r.bottom)} vs ${Math.round(hb.top)}–${Math.round(hb.bottom)}] ${getComputedStyle(h).height} ${h.parentElement?.className}`);
      // a text leaf on two lines = wrapped
      if (el.children.length === 0 && (el.textContent ?? '').trim() !== '') {
        const range = document.createRange();
        range.selectNodeContents(el);
        const tops = new Set(Array.from(range.getClientRects()).filter((x) => x.width > 0).map((x) => Math.round(x.top)));
        if (tops.size > 1) bad.push(`${name} "${(el.textContent ?? '').trim()}": wraps`);
      }
    }
    return bad;
  });
}

for (const lang of LANGS) {
  test(`[05 v1.0.73 QA15-10, QA15 NIT] the person menu opens above the pay / done panel; the header never wraps or cuts off on the inbox and offline screens, 1456 and 1920 px (${lang})`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'kiosk', 'the cashier kiosk');
    const run = t1Run('bag', info, lang);
    const cash = await screen(browser, info.project.use.viewport!);
    try {
      const page = cash.page;
      await rushOff(page);
      await signInOn(page, deviceFor(info), lang, 'Owner');
      await shiftOpen(page, lang);
      const bad: string[] = [];
      const check = async (where: string) => {
        for (const size of SIZES) {
          await page.setViewportSize(size);
          await page.waitForTimeout(300);
          bad.push(...(await headerFaults(page)).map((x) => `${where} ${size.width} px: ${x}`));
        }
      };
      // ⚠️ 05 v1.0.73 QA15-10 (MINOR): the person menu opens ABOVE the counter's pay panel and its done panel (Switch
      // user reachable): the menu item is the element under its own centre
      const menuOnTop = async (where: string) => {
        await page.locator('header.top button.me').click();
        const item = page.locator('[role="menu"] [role="menuitem"]', { hasText: tr(lang, 'shell.me.switch') });
        await expect(item).toBeVisible();
        const top = await item.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return hit !== null && el.contains(hit);
        });
        if (!top) bad.push(`${where}: the person menu is under the panel`);
        await page.keyboard.press('Escape');
        await expect(page.locator('[role="menu"]')).toHaveCount(0);
      };
      await takeawayTab(page);
      await menuTile(page, run.items.main.name).click();
      await page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_pay'))}`) }).click();
      const panel = page.locator('.tk-paypanel');
      await expect(panel).toBeVisible();
      await menuOnTop('pay panel');
      await panel.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'p.exact'))}`) }).click();
      await panel.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'p.done'))}`) }).click();
      await expect(panel.getByText(tr(lang, 'p.next'))).toBeVisible();
      await menuOnTop('done panel');
      await page.evaluate(() => (window.location.hash = '#/requests'));
      await page.waitForTimeout(1_000);
      await check('inbox');
      await cash.context.setOffline(true);
      await expect(page.locator('header.top .tk-live--off')).toBeVisible({ timeout: 40_000 });
      await check('inbox offline');
      await page.evaluate(() => (window.location.hash = '#/bills'));
      await page.waitForTimeout(1_000);
      await check('desk offline');
      await cash.context.setOffline(false);
      expect(bad).toEqual([]);
    } finally {
      await closeAll(info, lang, cash);
    }
  });
}
