import { mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import { cryptoSecrets } from '../../hub/src/lib/secrets';
import { swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { useInventory } from '../../hub/test/inventory/fixtures/peak-day';
import { closeSheetDay, openNextSheetDay, sheetInventory, startSheetKit, SX, type SheetKit } from '../../hub/test/inventory/fixtures/sheet';
import { PIN } from '../../hub/test/helpers/fixtures';
import { pairDevice } from '../../hub/test/helpers/test-hub';
import { en, fill } from '../src/i18n/en';
import { ur } from '../src/i18n/ur';
import * as ui from './helpers/dine-ui';

// 08 v1.4.4 §8.3 (08e S-1a), test #42: the Inventory screen end to end, on the file's OWN fresh hub (the 08d sheet kit:
// startSheetKit, its real Close day). Run by one project (tablet-landscape), which sets the three sizes itself, in
// English and Urdu. The steps are real taps; the days are closed and opened with the hub's own commands.
// `INV_SHOTS=<folder>` also saves a picture of every page at every size and language (the lead's look, 08e-loop §1).

type Lang = 'en' | 'ur';
const SIZES = { tablet: { width: 1280, height: 800 }, portrait: { width: 800, height: 1280 }, phone: { width: 390, height: 844 } } as const;
const NAMES: Record<string, string> = { [SX.beef]: 'Beef mince', [SX.ghee]: 'Ghee', [SX.paye]: 'Chicken whole', [SX.anday]: 'Eggs', [SX.packet]: 'Spice packet', [SX.payeCooked]: 'Kebab mix', [SX.biryani]: 'Rice plate', [SX.rice]: 'Rice' };
const inventory = (names: Record<string, string> = {}) => {
  const inv = sheetInventory() as { items: { stock_item_id: string; name: string }[]; units: { stock_item_id: string; unit_name: string }[] };
  const tin = { ...inv.units.find((u) => u.stock_item_id === SX.packet)!, stock_item_id: SX.ghee, unit_name: 'canister' }; // QA P1-10: a long unit
  return { ...inv, units: [...inv.units, tin], items: inv.items.map((x) => ({ ...x, name: { ...NAMES, ...names }[x.stock_item_id] ?? x.name })) };
};
const tr = (lang: Lang, key: keyof typeof en, values: Record<string, string> = {}): string => fill(lang === 'ur' ? (ur[key] ?? en[key]) : en[key], values);

let kit: SheetKit;
let baseURL = '';
let device: { token: string; device_id: string; device_type: string };
let page: Page;

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 10_000 });
test.setTimeout(120_000);
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'the tablet-landscape project runs this file');
});
test.beforeAll(async ({ browser }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  const port = await new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const a = s.address();
      s.close(() => (typeof a === 'object' && a !== null ? resolve(a.port) : reject(new Error('no port'))));
    });
  });
  kit = await startSheetKit({ advertised_host: '127.0.0.1', http_port: port });
  Object.assign(kit.hub.deps.secrets, cryptoSecrets);
  useInventory(inventory());
  // Close sheet works only on a device with a list of people (05a D-1)
  const d = pairDevice(kit.hub, { type: 'tablet', name: 'Store tablet', profile: { access: 'listed', staff_ids: ['S_OWNER'], screens: ['inventory', 'takeaway'] } });
  device = { token: d.token, device_id: d.deviceId, device_type: 'tablet' };
  await kit.hub.app.listen({ host: '127.0.0.1', port });
  baseURL = `http://127.0.0.1:${port}`;
  page = (await ui.screenOn(browser, baseURL, device, { viewport: SIZES.tablet })).page;
  await open('en');
});
test.afterAll(async () => {
  await page?.context().close();
  swapBranchConfig(null);
  await kit?.hub.close();
});

/** a fresh load in that language: a reload ends the sign-in, what was typed stays on the device */
async function open(lang: Lang): Promise<void> {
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
const button = (key: keyof typeof en, lang: Lang = 'en', values: Record<string, string> = {}) => page.getByRole('button', { name: tr(lang, key, values), exact: true });
async function pick(i: number, text: string, name: string): Promise<void> {
  await page.locator(`[name="search.${i}"]`).fill(text);
  await page.locator(`[data-picker="${i}"] [data-pick]`, { hasText: name }).click();
}
const count = (id: string) => page.locator(`[name="count.${id}"]`);

/** S1a-8, S1a-14: no sideways scroll, no cut text, every target >= 44 px; `foot` in view without scrolling */
async function layout(what: string, foot?: string): Promise<void> {
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth) out.push(`page ${document.documentElement.scrollWidth} > ${window.innerWidth}`);
    for (const root of document.querySelectorAll('.inv, .inv-dlg')) {
      for (const el of root.querySelectorAll<HTMLElement>('button, a, input, select')) {
        const r = el.getBoundingClientRect();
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
      if (root.matches('.inv-dlg')) for (const el of root.querySelectorAll<HTMLElement>('.dlg__body')) if (el.scrollWidth > el.clientWidth + 1) out.push(`the dialog scrolls sideways: ${el.scrollWidth} > ${el.clientWidth}`);
      for (const el of root.querySelectorAll<HTMLElement>('button, h1, h2, h3, p, b, small, span')) {
        const s = getComputedStyle(el);
        if (s.clipPath === 'none' && s.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) out.push(`cut: ${el.textContent}`);
        if (el.scrollWidth > el.clientWidth + 2 && s.display !== 'inline' && s.clipPath === 'none' && el.clientWidth > 0) out.push(`wider than its box: ${el.className} ${el.textContent?.slice(0, 40)}`);
      }
    }
    return out;
  });
  expect(bad, what).toEqual([]);
  if (foot !== undefined) await expect(page.locator(foot), `${what}: ${foot} in view`).toBeInViewport({ ratio: 0.95 });
}
/** S1a-3, S1a-7 (QA P1-02): the person's own wheel over the page reaches its end, and the head again (Playwright's own
 *  scroll-to-tap also moves a box no person can scroll, so it proves nothing here) */
async function wheel(what: string): Promise<void> {
  const size = page.viewportSize()!;
  const below = () => page.evaluate(() => Math.round([...document.querySelectorAll('.inv')].at(-1)!.getBoundingClientRect().bottom - window.innerHeight));
  await page.mouse.move(size.width / 2, size.height * 0.6);
  await page.mouse.wheel(0, 20_000);
  await expect.poll(below, { message: `${what}: px of the page the wheel cannot reach`, timeout: 3_000 }).toBeLessThanOrEqual(1);
  await page.mouse.wheel(0, -20_000);
  await expect(page.locator('.inv-bar'), `${what}: back to the head`).toBeInViewport({ ratio: 0.95 });
}
async function shot(name: string): Promise<void> {
  const dir = process.env['INV_SHOTS'];
  if (dir === undefined) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: `${dir}/${name}.png`, scale: 'css' });
  // the whole page too: the shell scrolls inside itself, so the window is made tall for the picture
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: 2400 });
  await page.screenshot({ path: `${dir}/${name}-full.png`, scale: 'css' });
  await page.setViewportSize(size);
}
/** the page at the three sizes in both languages; `go` opens it */
async function everywhere(name: string, go: (lang: Lang) => Promise<void>, foot?: string): Promise<void> {
  for (const lang of ['en', 'ur'] as const) {
    await page.setViewportSize(SIZES.tablet);
    await open(lang);
    await go(lang);
    for (const [size, v] of Object.entries(SIZES)) {
      await page.setViewportSize(v);
      await layout(`${name} ${size} ${lang}`, foot);
      await wheel(`${name} ${size} ${lang}`);
      await shot(`${name}-${size}-${lang}`);
    }
  }
  await page.setViewportSize(SIZES.tablet);
  await open('en');
}

test('[08e #42] Receive three items at once by search, then a waste; both are in Today\'s entries', async () => {
  await button('inventory.action.receive').click();
  await pick(0, 'beef', 'Beef mince');
  await page.locator('[name="qty.0"]').fill('10');
  await page.locator('[name="price.0"]').fill('16,000');
  await pick(1, 'ghe', 'Ghee');
  await page.locator('[name="qty.1"]').fill('16');
  await pick(2, 'egg', 'Eggs');
  await page.locator('[name="qty.2"]').fill('90');
  await button('inventory.save').click();
  await expect(page.locator('.inv__msg')).toHaveText(tr('en', 'inventory.saved'));
  await expect(page.locator('.inv__entry').first()).toContainText('Beef mince 10 kg, Ghee 16 kg, Eggs 90 pieces');

  await button('inventory.action.waste').click();
  await pick(0, 'beef', 'Beef mince');
  await page.locator('[name="qty.0"]').fill('0.5');
  await button('inventory.reason.spoiled').click();
  await button('inventory.save').click();
  await expect(page.locator('.inv__entry').first()).toContainText('Beef mince 500 g');
});

test('[08e #42; QA P1-05] the focused search box has one ring, the round one', async () => {
  await button('inventory.action.receive').click();
  const search = page.locator('[name="search.0"]');
  await search.click();
  await search.pressSequentially('b');
  expect(await search.evaluate((e) => [getComputedStyle(e).outlineStyle, getComputedStyle(e.parentElement!).boxShadow !== 'none'])).toEqual(['none', true]);
  await button('common.cancel').click();
});

test('[08e #42] Android Back keeps a half-typed form; count what is there with 0 and Estimated', async () => {
  await button('inventory.action.receive').click();
  await pick(0, 'ghe', 'Ghee');
  await page.locator('[name="qty.0"]').fill('3');
  await page.keyboard.press('Escape');
  await expect(page.locator('.inv__count')).toBeVisible();
  await button('inventory.action.receive').click();
  await expect(page.locator('[name="qty.0"]')).toHaveValue('3');
  await button('common.cancel').click();

  await expect(page.locator('.inv__progress')).toHaveText('0 of 6 counted');
  await count(SX.beef).fill('1.9');
  await count(SX.ghee).fill('5.1');
  await page.locator(`[data-item="${SX.ghee}"] [role="switch"]`).click();
  await page.locator(`[data-item="${SX.packet}"] .inv__zero`).click();
  await count(SX.anday).fill('14');
  await page.locator('.inv__save').click();
  await expect(page.locator('.inv__progress')).toHaveText('4 of 6 counted');
  await expect(count(SX.beef)).toHaveAttribute('placeholder', '1.9 kg');
  await expect(count(SX.beef)).toHaveValue('');
});

test('[08e #42] every page at the three sizes, English and Urdu: Count, Receive, Transfer in, Waste', async () => {
  await count(SX.paye).fill('3.2');
  await everywhere('count', async () => {}, undefined);
  await everywhere(
    'receive',
    async (lang) => {
      await button('inventory.action.receive', lang).click();
      if (lang === 'ur') return; // the English draft is still there
      for (const [i, [text, name, qty]] of (
        [
          ['beef', 'Beef mince', '10'],
          ['chick', 'Chicken whole', '4'],
          ['egg', 'Eggs', '90'],
          ['ghe', 'Ghee', '16'],
        ] as const
      ).entries()) {
        await pick(i, text, name);
        await page.locator(`[name="qty.${i}"]`).fill(qty);
      }
    },
    '.inv-ft__s',
  );
  await everywhere('transfer', (lang) => button('inventory.action.transfer', lang).click(), '.inv-ft__s');
  await everywhere('waste', (lang) => button('inventory.action.waste', lang).click(), '.inv-ft__s');
  // leave no open form behind
  for (const key of ['inventory.action.receive', 'inventory.action.transfer', 'inventory.action.waste'] as const) {
    if ((await page.locator('.inv-form').count()) === 0) await button(key).click();
    await button('common.cancel').click();
  }
});

test('[08e #42] the Undo dialog on a short screen (1000 × 528): Save stays in view, with the correction open', async () => {
  await page.setViewportSize({ width: 1000, height: 528 });
  await button('inventory.entries.all', 'en', { n: '6' }).click(); // the counts are the last three entries
  await page.locator('.inv__undo').first().click();
  await layout('undo', '.inv-dlg .acts .btn--primary');
  await button('inventory.undo.correct').click();
  await layout('undo with the correction', '.inv-dlg .acts .btn--primary');
  await shot('undo-short-en');
  await page.locator('.inv-dlg').getByRole('button', { name: tr('en', 'common.cancel'), exact: true }).click();
  await page.setViewportSize(SIZES.tablet);
});

test('[08e #42; S1a-14; QA P1-08] Undo of a waste, the correct amount: quantity and unit side by side, readable, no sideways scroll', async () => {
  for (const [size, v] of Object.entries(SIZES)) {
    await page.setViewportSize(SIZES.tablet); // the phone's sign-in is another screen
    await open('en');
    await page.setViewportSize(v);
    await button('inventory.entries.all', 'en', { n: '6' }).click();
    await page.locator('.inv__entry', { hasText: 'Waste' }).first().locator('.inv__undo').click();
    if ((await page.locator('.inv-dlg [name="unit.0"]').count()) === 0) {
      await button('inventory.undo.correct').click();
      await page.locator('.inv-dlg [name="search.0"]').fill('beef');
      await page.locator('.inv-dlg [data-pick]', { hasText: 'Beef mince' }).click();
    }
    await page.locator('.inv-dlg [name="qty.0"]').fill('0.75');
    await layout(`undo of a waste ${size}`, '.inv-dlg .acts .btn--primary');
    const [q, u] = [(await page.locator('.inv-dlg [name="qty.0"]').boundingBox())!, (await page.locator('.inv-dlg [name="unit.0"]').boundingBox())!];
    expect(q.width, `${size}: the quantity box`).toBeGreaterThan(110);
    expect(Math.abs(q.y - u.y), `${size}: the unit beside it`).toBeLessThan(2);
    await shot(`undo-waste-${size}-en`);
    await page.locator('.inv-dlg').getByRole('button', { name: tr('en', 'common.cancel'), exact: true }).click();
  }
  await page.setViewportSize(SIZES.tablet);
});

test('[08e #42; S1a-3; QA P1-13] a dialog opened from the end of the page covers the whole screen: nothing behind it takes a tap', async () => {
  await page.setViewportSize(SIZES.tablet);
  await open('en');
  await button('inventory.entries.all', 'en', { n: '6' }).click(); // the newest three are counts, which have no Undo
  for (const [size, v] of Object.entries(SIZES)) {
    await page.setViewportSize(v);
    // the browser brings the focused box into view by itself, as it does for a person's tap
    await page.locator('.pu.staff').evaluate((root) => {
      const all = [...root.querySelectorAll<HTMLElement>('.inv button:enabled, .inv input:enabled')];
      all.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0]!.focus();
    });
    await page.locator('.inv__undo').first().evaluate((b) => (b as HTMLElement).click());
    await expect(page.locator('.inv-dlg')).toBeVisible();
    const open = await page.evaluate(() => {
      const at = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('.scrim') !== null;
      const [w, h] = [window.innerWidth, window.innerHeight];
      const c = document.querySelector('.inv-dlg')!.closest('.scrim')!.getBoundingClientRect();
      return { shell: document.querySelector('.pu.staff')!.scrollTop, cover: [c.top, c.bottom - h], points: [at(5, 5), at(w - 5, 5), at(5, h - 5), at(w / 2, h - 5), at(w - 5, h - 5)] };
    });
    expect(open, size).toEqual({ shell: 0, cover: [0, 0], points: [true, true, true, true, true] });
    await page.locator('.inv-dlg').getByRole('button', { name: tr('en', 'common.cancel'), exact: true }).click();
  }
  await page.setViewportSize(SIZES.tablet);
});

test('[08e #42; S1a-14; QA P1-09] an Urdu item name never turns its number round, in English and Urdu: the entries and the Undo line', async () => {
  const onion = 'پیاز';
  useInventory(inventory({ [SX.ghee]: onion }));
  /** the drawn order of a part, in the reading direction: [name, number, unit] by their boxes */
  const drawn = (sel: string, name: string, number: string, unit: string) =>
    page
      .locator(sel)
      .first()
      .evaluate(
        (root, [name, number, unit]) => {
          const all = root.textContent!;
          const start = all.indexOf(name!);
          const box = (from: number, length: number) => {
            const r = document.createRange();
            const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            let at = 0;
            for (let n = w.nextNode(); n !== null; n = w.nextNode()) {
              const l = n.textContent!.length;
              if (from >= at && from < at + l) r.setStart(n, from - at);
              if (from + length > at && from + length <= at + l) r.setEnd(n, from + length - at);
              at += l;
            }
            return r.getBoundingClientRect();
          };
          const n = all.indexOf(number!, start);
          const boxes = [box(start, name!.length), box(n, number!.length), box(all.indexOf(unit!, n), unit!.length)];
          return { rtl: document.querySelector('.pu')!.getAttribute('dir') === 'rtl', x: boxes.map((b) => b.left), w: boxes.map((b) => b.width) };
        },
        [name, number, unit],
      );
  await page.setViewportSize({ width: 1280, height: 800 });
  await open('en');
  await button('inventory.action.receive').click();
  await pick(0, 'beef', 'Beef mince');
  await page.locator('[name="qty.0"]').fill('21');
  await pick(1, onion, onion);
  await page.locator('[name="qty.1"]').fill('34');
  await page.locator('[name="unit.1"]').selectOption('kg');
  await button('inventory.save').click();
  await expect(page.locator('.inv__msg')).toHaveText(tr('en', 'inventory.saved'));
  for (const lang of ['en', 'ur'] as const) {
    await open(lang);
    const entry = page.locator('.inv__entry').first();
    await expect(entry).toContainText(`${onion} 34 kg`);
    const check = async (sel: string) => {
      for (const [name, number] of [['Beef mince', '21'], [onion, '34']] as const) {
        const d = await drawn(sel, name, number, 'kg');
        const [nameAt, numberAt, unitAt] = d.x as [number, number, number];
        expect(numberAt, `${lang} ${sel} ${name}: the number before its unit`).toBeLessThan(unitAt);
        if (d.rtl) expect(unitAt, `${lang} ${sel} ${name}: the amount after the name`).toBeLessThan(nameAt);
        else expect(nameAt, `${lang} ${sel} ${name}: the amount after the name`).toBeLessThan(numberAt);
      }
    };
    await check('.inv__entry .inv__summary');
    await shot(`urdu-name-${lang}`);
    await entry.locator('.inv__undo').click();
    await check('.inv-dlg .inv__summary');
    await page.locator('.inv-dlg').getByRole('button', { name: tr(lang, 'common.cancel'), exact: true }).click();
  }
  // take the entry back: the next day's sheet counts on the amounts before it
  await open('en');
  await page.locator('.inv__entry').first().locator('.inv__undo').click();
  await page.locator('.inv-dlg [name="undo-note"]').fill('a test entry');
  await page.locator('.inv-dlg .btn--primary').click();
  await expect(page.locator('.inv__msg')).toHaveText(tr('en', 'inventory.saved'));
  useInventory(inventory());
  await open('en');
});

test('[08e #42] the next day: Close last night\'s sheet, the missing items are named, count them, close; the first sheet says why once', async ({ browser }) => {
  await closeSheetDay(kit);
  await openNextSheetDay(kit);
  useInventory(inventory());
  // the hub's clock moved to the next noon: the person signs in again
  await page.context().close();
  const s = await ui.screenOn(browser, baseURL, device, { viewport: SIZES.tablet });
  page = s.page;
  await open('en');
  await everywhere('home-nextday', async () => {});
  // QA P1-02: a page opened from the bottom of the list starts at its own top
  await page.mouse.move(400, 600);
  await page.mouse.wheel(0, 20_000);
  await page.locator('.inv__showsheets').click();
  await expect(page.locator('.inv-bar')).toBeInViewport({ ratio: 0.95 });
  await page.locator('.inv-bar__back').click();
  await expect(page.locator('.inv__count')).toBeVisible();
  await page.locator('.inv__closeopen').click();
  await expect(page.locator('.inv__missingnames')).toHaveText('Not counted yet: Chicken whole, Kebab mix.');
  await page.locator('.inv__countmissing').click();
  await expect(count(SX.paye)).toBeFocused();
  await count(SX.paye).fill('3.2');
  await count(SX.payeCooked).fill('6');
  await page.locator('.inv__save').click();
  await expect(page.locator('.inv__progress')).toHaveText('6 of 6 counted');
  await button('inventory.back_today').click();
  await everywhere('close', async () => {
    await page.locator('.inv__closeopen').click();
    await expect(page.locator('.inv__closebtn')).toBeVisible();
  });
  await page.locator('.inv__closeopen').click();
  await page.locator('.inv__closebtn').click();
  await expect(page.locator('.inv__closed')).toBeVisible();
  await expect(page.locator('[data-shared="baseline"]')).toBeVisible();
  await layout('the closed sheet');
});

test('[08e #42] the second sheet reads as a table and as cards, English and Urdu, from Daily sheets', async () => {
  await open('en');
  await button('inventory.action.receive').click();
  await pick(0, 'beef', 'Beef mince');
  await page.locator('[name="qty.0"]').fill('5');
  await button('inventory.save').click();
  await expect(page.locator('.inv__msg')).toHaveText(tr('en', 'inventory.saved'));
  for (const [id, n] of [[SX.beef, '6.3'], [SX.ghee, '5.1'], [SX.paye, '3'], [SX.anday, '14'], [SX.packet, '0'], [SX.payeCooked, '6']] as const) await count(id).fill(n);
  await page.locator('.inv__save').click();
  await expect(page.locator('.inv__progress')).toHaveText('6 of 6 counted');
  await closeSheetDay(kit);
  await open('en');
  await page.locator('.inv__closeopen').click();
  await page.locator('.inv__closebtn').click();
  await expect(page.locator(`[data-sheet-item="${SX.beef}"] .inv__words`)).toContainText('0.6 kg more used than the recipes say, Rs ');
  await expect(page.locator(`[data-sheet-item="${SX.ghee}"] .inv__words`)).toHaveText('Used exactly what the recipes say');
  // the next day: the sheets of the last two nights are in the list
  await openNextSheetDay(kit);
  useInventory(inventory());
  await everywhere('list', () => page.locator('.inv__showsheets').click());
  await everywhere('sheet', async () => {
    await page.locator('.inv__showsheets').click();
    await page.locator('.inv__sheetbtn').first().click();
    await expect(page.locator('.inv-sheet')).toBeVisible();
  });
});
