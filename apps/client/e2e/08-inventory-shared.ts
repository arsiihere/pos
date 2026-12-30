import { mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { expect, type Page } from '@playwright/test';
import { cryptoSecrets } from '../../hub/src/lib/secrets';
import { useInventory } from '../../hub/test/inventory/fixtures/peak-day';
import { startSheetKit, type SheetKit } from '../../hub/test/inventory/fixtures/sheet';
import { PIN } from '../../hub/test/helpers/fixtures';
import { pairDevice } from '../../hub/test/helpers/test-hub';
import { en, fill } from '../src/i18n/en';
import { ur } from '../src/i18n/ur';
import * as ui from './helpers/dine-ui';

// 08 v1.4.4 §8.3, v1.4.6 §8.5 (08e): what the Inventory browser files share: the three sizes, the layout checks of
// S1a-8 / S1a-14 (each with the QA bug it guards), the wheel and the pictures.

export type Lang = 'en' | 'ur';
export const SIZES = { tablet: { width: 1280, height: 800 }, portrait: { width: 800, height: 1280 }, phone: { width: 390, height: 844 } } as const;
/** the window at a size, once the screen has taken that size's form: the shell and an open dialog turn (phone, bottom sheet) in a render after the window does */
export async function sizeTo(page: Page, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size);
  await page.waitForFunction(() => {
    const phone = matchMedia('(max-width: 760px)').matches;
    const sheet = phone || matchMedia('(orientation: portrait)').matches;
    const shell = document.querySelector('.pu.staff');
    const dialog = document.querySelector('.inv-dlg')?.closest('.scrim') ?? null;
    return (shell === null || shell.classList.contains('phone') === phone) && (dialog === null || dialog.classList.contains('scrim--sheet') === sheet);
  });
}
export const tr = (lang: Lang, key: keyof typeof en, values: Record<string, string> = {}): string => fill(lang === 'ur' ? (ur[key] ?? en[key]) : en[key], values);

/** S1a-8, S1a-14: no sideways scroll, no cut text, every target >= 44 px; `foot` in view without scrolling */
export async function layout(page: Page, what: string, foot?: string): Promise<void> {
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth) out.push(`page ${document.documentElement.scrollWidth} > ${window.innerWidth}`);
    for (const root of document.querySelectorAll('.inv, .inv-dlg')) {
      for (const el of root.querySelectorAll<HTMLElement>('button, a, input, select')) {
        // what the finger may hit: a choice's whole label (14 v0.3 picture 38), a row its button covers (picture 36)
        const cover = getComputedStyle(el, '::after');
        const covers = cover.content !== 'none' && cover.position === 'absolute' && cover.inset === '0px';
        let row: Element | null = covers ? el : null; // (offsetParent stops at a plain table cell)
        while (row !== null && getComputedStyle(row).position === 'static') row = row.parentElement;
        const r = ((el.matches('[type="radio"], [type="checkbox"]') ? el.closest('label') : row) ?? el).getBoundingClientRect();
        if (r.width > 0 && r.height < 44) out.push(`${el.className || el.getAttribute('name')} ${Math.round(r.height)} px high`);
        if (r.width > 0 && (r.left < -1 || r.right > window.innerWidth + 1)) out.push(`${el.className} outside`);
      }
      // QA P1-10: a unit list is as wide as its longest unit and the arrow
      for (const el of root.querySelectorAll<HTMLSelectElement>('select')) {
        const free = el.cloneNode(true) as HTMLSelectElement;
        free.style.cssText = 'position: absolute; width: max-content; min-width: 0;';
        el.parentElement!.append(free);
        if (el.offsetWidth > 0 && free.offsetWidth > el.offsetWidth + 1) out.push(`cut unit list ${el.name}: ${el.offsetWidth} of ${free.offsetWidth}`);
        free.remove();
      }
      // QA P1-23: a typed number stands as typed (".5", "-1") in Urdu too, at the box's right edge;
      // a form's number stands in the middle, between +/− and its unit (17 v0.4, approved picture 84)
      if (root.closest('[lang="ur"]') !== null) for (const el of root.querySelectorAll<HTMLInputElement>('input[inputmode]')) {
        const box = getComputedStyle(el);
        if (el.value !== '' && (box.direction !== 'ltr' || box.textAlign !== (el.closest('.tf-num') === null ? 'right' : 'center'))) out.push(`flips: ${el.name} ${box.direction} ${box.textAlign}`);
      }
      // QA P1-37: an input clips what stands above its line or before its start: Urdu words have room there
      if (root.closest('[lang="ur"]') !== null) for (const el of root.querySelectorAll<HTMLInputElement>('input.inp:not([inputmode]), [name^="search."]')) {
        const box = getComputedStyle(el);
        const pen = document.createElement('canvas').getContext('2d')!;
        pen.font = `${box.fontWeight} ${box.fontSize} ${box.fontFamily}`;
        const m = pen.measureText('ٹرے گر گئی');
        const above = (parseFloat(box.lineHeight) - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent - m.actualBoundingBoxAscent;
        if (el.offsetWidth > 0 && (above < 0 || parseFloat(box.textIndent) < 6)) out.push(`cuts Urdu words: ${el.name}, ${Math.round(above)} px above, ${box.textIndent} before`);
      }
      // QA P1-22: a saved count is whole in its box, its own and a four-digit one
      const ink = document.createElement('canvas').getContext('2d')!;
      const pieces = root.closest('[lang="ur"]') === null ? 'pieces' : 'عدد';
      for (const el of root.querySelectorAll<HTMLInputElement>('.inv-cr__q')) {
        const box = getComputedStyle(el);
        const hint = getComputedStyle(el, '::placeholder');
        ink.font = `${hint.fontWeight} ${hint.fontSize} ${hint.fontFamily}`;
        const room = el.offsetWidth - [box.paddingLeft, box.paddingRight, box.borderLeftWidth, box.borderRightWidth].reduce((sum, x) => sum + parseFloat(x), 0);
        if (el.offsetWidth > 0) for (const text of [el.placeholder, `1,250 ${pieces}`, '1,234.567 kg']) {
          const wide = Math.ceil(ink.measureText(text).width);
          if (wide > room) out.push(`cut count "${text}" in ${el.name}: ${wide} of ${room} px at ${hint.fontSize}`);
        }
      }
      // QA P5-08: a dialog with nothing hidden has no scrollbar (a few px of an Urdu line below its last line)
      if (root.matches('.inv-dlg')) for (const el of root.querySelectorAll<HTMLElement>('.dlg__body')) {
        const under = el.scrollHeight - el.clientHeight;
        if (under > 0 && under < 24) out.push(`a scrollbar for ${under} px in the dialog`);
      }
      if (root.matches('.inv-dlg')) for (const el of root.querySelectorAll<HTMLElement>('.dlg__body')) if (el.scrollWidth > el.clientWidth + 1) out.push(`the dialog scrolls sideways: ${el.scrollWidth} > ${el.clientWidth}`);
      for (const el of root.querySelectorAll<HTMLElement>('button, h1, h2, h3, p, b, small, span')) {
        const s = getComputedStyle(el);
        if (s.clipPath === 'none' && s.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) out.push(`cut: ${el.textContent}`);
        if (el.scrollWidth > el.clientWidth + 2 && s.display !== 'inline' && s.clipPath === 'none' && el.clientWidth > 0) out.push(`wider than its box: ${el.className} ${el.textContent?.slice(0, 40)}`);
      }
      // QA P1-24: a button's words stay inside it, on both sides
      for (const el of root.querySelectorAll<HTMLElement>('button')) {
        const words = document.createRange();
        words.selectNodeContents(el);
        const w = words.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        if (w.width > 0 && getComputedStyle(el).clipPath === 'none' && (w.left < r.left - 0.5 || w.right > r.right + 0.5)) out.push(`runs out of its button: ${el.textContent}, ${Math.round(w.width)} of ${Math.round(r.width)} px`);
        // QA P1-30: two lines have room above and below
        const text = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE);
        const own = document.createRange();
        if (text !== undefined) own.selectNode(text);
        const lines = text === undefined ? 0 : new Set([...own.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.bottom))).size;
        const spare = r.height - lines * parseFloat(getComputedStyle(el).lineHeight);
        if (el.matches('.btn, .inv-sbtn') && lines > 1 && spare < 12) out.push(`two lines touch the border of ${el.textContent}: ${Math.round(spare)} px to spare`);
      }
      // QA P1-15, P1-16: no word is broken over two lines
      const words = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = words.nextNode(); n !== null; n = words.nextNode()) {
        const at = n.parentElement!;
        if (at.closest('select, .pu:not(.staff)') !== null || getComputedStyle(at).clipPath !== 'none') continue;
        for (const m of n.textContent!.matchAll(/\S+/g)) {
          const w = document.createRange();
          w.setStart(n, m.index);
          w.setEnd(n, m.index + m[0].length);
          const b = [...w.getClientRects()].filter((x) => x.width > 0);
          if (b.some((x) => x.top >= b[0]!.bottom - 2)) out.push(`broken word: ${m[0]} in ${at.parentElement!.className || at.className}, ${Math.round(at.getBoundingClientRect().width)} px`);
        }
      }
    }
    return out;
  });
  expect(bad, what).toEqual([]);
  if (foot !== undefined) await expect(page.locator(foot), `${what}: ${foot} in view`).toBeInViewport({ ratio: 0.95 });
}
/** S1a-3, S1a-7 (QA P1-02): the person's own wheel over the page reaches its end, and the head again (Playwright's own
 *  scroll-to-tap also moves a box no person can scroll, so it proves nothing here) */
export async function wheel(page: Page, what: string): Promise<void> {
  const size = page.viewportSize()!;
  const below = () => page.evaluate(() => Math.round([...document.querySelectorAll('.inv')].at(-1)!.getBoundingClientRect().bottom - window.innerHeight));
  await page.mouse.move(size.width / 2, size.height * 0.6);
  await page.mouse.wheel(0, 20_000);
  await expect.poll(below, { message: `${what}: px of the page the wheel cannot reach`, timeout: 3_000 }).toBeLessThanOrEqual(1);
  await page.mouse.wheel(0, -20_000);
  await expect(page.locator('.inv-bar'), `${what}: back to the head`).toBeInViewport({ ratio: 0.95 });
}
export async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env['INV_SHOTS'];
  if (dir === undefined) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: `${dir}/${name}.png`, scale: 'css' });
  // the whole page too: the shell scrolls inside itself, so the window is made tall for the picture
  const size = page.viewportSize()!;
  await sizeTo(page, { width: size.width, height: 2400 });
  await page.screenshot({ path: `${dir}/${name}-full.png`, scale: 'css' });
  await sizeTo(page, size);
}

export interface Station {
  kit: SheetKit;
  baseURL: string;
  device: { token: string; device_id: string; device_type: string };
}
/** a file's own fresh hub with this inventory key, and its Store tablet */
export async function station(inventory: unknown): Promise<Station> {
  const port = await new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const a = s.address();
      s.close(() => (typeof a === 'object' && a !== null ? resolve(a.port) : reject(new Error('no port'))));
    });
  });
  const kit = await startSheetKit({ advertised_host: '127.0.0.1', http_port: port });
  Object.assign(kit.hub.deps.secrets, cryptoSecrets);
  useInventory(inventory);
  // Close sheet works only on a device with a list of people (05a D-1)
  const d = pairDevice(kit.hub, { type: 'tablet', name: 'Store tablet', profile: { access: 'listed', staff_ids: ['S_OWNER'], screens: ['inventory', 'takeaway'] } });
  await kit.hub.app.listen({ host: '127.0.0.1', port });
  return { kit, baseURL: `http://127.0.0.1:${port}`, device: { token: d.token, device_id: d.deviceId, device_type: 'tablet' } };
}

/** a fresh load in that language: a reload ends the sign-in, what was typed stays on the device */
export async function open(page: Page, baseURL: string, lang: Lang): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`${baseURL}/staff/?lang=${lang}`);
  await ui.signInLanded(page, 'Owner', PIN.a);
  await page.evaluate(() => (window.location.hash = '#/inventory'));
  await expect(page.locator('.inv-bar')).toBeVisible();
  // an open form opens again with what was typed (S1a-4): back to the count, the draft stays
  await expect(page.locator('.inv__count, .inv-form')).toBeVisible();
  if ((await page.locator('.inv-form').count()) > 0) await page.locator('.inv-bar__back').click();
  await expect(page.locator('.inv__count')).toBeVisible();
}

/** the page at the three sizes in both languages; `go` opens it */
export async function everywhere(page: Page, baseURL: string, name: string, go: (lang: Lang) => Promise<void>, foot?: string): Promise<void> {
  for (const lang of ['en', 'ur'] as const) {
    await sizeTo(page, SIZES.tablet);
    await open(page, baseURL, lang);
    await go(lang);
    for (const [size, v] of Object.entries(SIZES)) {
      await sizeTo(page, v);
      await layout(page, `${name} ${size} ${lang}`, foot);
      await wheel(page, `${name} ${size} ${lang}`);
      await shot(page, `${name}-${size}-${lang}`);
    }
  }
  await sizeTo(page, SIZES.tablet);
  await open(page, baseURL, 'en');
}
