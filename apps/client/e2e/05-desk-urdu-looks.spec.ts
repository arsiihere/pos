import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { deviceFor, escapeRe, menuTile, rushOff, shiftOpen, signInOn, takeawayTab } from './02b-support';
import { closeAll, LANGS, screen, t1Run, t1RunsHere, tr } from './t1-support';

// ⚠️ 08e QA P9-50: the counter's pages at 1280 × 800: the QR page's app tiles, a refused slip code, the advances.

/** the texts drawn past their own button / box, or under another one */
const spills = (page: Page, sel: string): Promise<string[]> =>
  page.evaluate((s) => {
    const out: string[] = [];
    for (const box of document.querySelectorAll<HTMLElement>(s)) {
      const b = box.getBoundingClientRect();
      if (b.width === 0) continue;
      const kids: Array<{ t: string; r: DOMRect }> = [];
      const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n !== null; n = w.nextNode()) {
        if ((n.textContent ?? '').trim() === '') continue;
        const g = document.createRange();
        g.selectNodeContents(n);
        kids.push({ t: n.textContent!.trim().slice(0, 30), r: g.getBoundingClientRect() });
      }
      for (const i of box.querySelectorAll('svg, .ico')) if (i.getBoundingClientRect().width > 0) kids.push({ t: 'icon', r: i.getBoundingClientRect() });
      for (const k of kids) if (k.r.left < b.left - 0.5 || k.r.right > b.right + 0.5) out.push(`"${k.t}" past ${s}`);
      for (const a of kids) for (const c of kids) if (a !== c && a.t === 'icon' && c.t !== 'icon' && a.r.left < c.r.right + 2 && a.r.right > c.r.left - 2 && a.r.top < c.r.bottom && a.r.bottom > c.r.top) out.push(`icon on "${c.t}"`);
    }
    return [...new Set(out)];
  }, sel);

for (const lang of LANGS) {
  test(`[QA P9-50] the desk at 1280 × 800: the QR page and a refused slip code are whole (${lang})`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'kiosk', 'the counter');
    const run = t1Run('bag', info, lang);
    const cash = await screen(browser, { width: 1280, height: 800 });
    try {
      const page = cash.page;
      await page.route('**/queries/payment-modes', async (route) => {
        const res = await route.fetch();
        const body = (await res.json()) as { data: { modes: Array<Record<string, unknown>> } };
        const qr = (mode_id: string, name: string, wallet: string) => ({ ...body.data.modes[0], mode_id, name, wallet, kind: 'static_qr' });
        body.data.modes = [...body.data.modes.filter((m) => m['kind'] !== 'static_qr'), qr('ep', 'Easypaisa', 'easypaisa'), qr('jc', 'JazzCash', 'jazzcash'), qr('bk', 'Raast', 'bank_raast')];
        await route.fulfill({ response: res, json: body });
      });
      await rushOff(page);
      await signInOn(page, deviceFor(info), lang, 'Owner');
      await shiftOpen(page, lang);
      await takeawayTab(page);
      await menuTile(page, run.items.main.name).click();
      const sent = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/submit-order'));
      await page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_later'))}`) }).click();
      await sent;
      await page.evaluate(() => (window.location.hash = '#/bills'));
      await page.locator('.dk-list .dk-row').first().click();
      await expect(page.locator('.dk-acts .tk-btn')).toHaveCount(4, { timeout: 15_000 });
      await page.waitForTimeout(800); // past the 600 ms key lock
      await page.keyboard.press('-');
      await expect(page.locator('.dk-qrbox')).toBeVisible();
      await page.screenshot({ path: info.outputPath(`qr-${lang}.png`) });
      expect.soft(await spills(page, '.dk-reasons--3 button'), 'the app tiles').toEqual([]);
      await page.keyboard.press('*');
      await page.keyboard.type('4829');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(400);
      await page.screenshot({ path: info.outputPath(`slip-${lang}.png`) });
      await page.keyboard.press('Escape');
      await page.locator('.dk-dock .tk-btn').nth(1).click();
      await page.locator('.tk-sheet .dk-seg button').nth(2).click();
      await page.waitForTimeout(500);
      await page.screenshot({ path: info.outputPath(`advance-${lang}.png`) });
      // the lines of the manager note and of a name's own note stand clear of each other
      const pressed = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.tk-sheet b, .tk-sheet .dk-reasons button')].flatMap((b) => {
          const small = b.matches('button') ? b.querySelector('small') : (b.parentElement?.querySelector(':scope > small') ?? null);
          const g = document.createRange();
          if (b.matches('button') && b.firstChild !== null) g.selectNode(b.firstChild);
          else g.selectNodeContents(b);
          if (small === null) return [];
          const gap = small.getBoundingClientRect().top - g.getBoundingClientRect().bottom;
          return gap < -4 ? [`${(b.textContent ?? '').slice(0, 30)}: ${Math.round(gap)}`] : [];
        }),
      );
      expect.soft(pressed, 'two lines over each other').toEqual([]);
    } finally {
      await closeAll(info, lang, cash);
    }
  });
}
