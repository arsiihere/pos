import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Api } from './03b-qa23-support';
import { bootDineHub, itemId, tableId, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';

// 03b v1.0.55, the kitchen round on the kitchen screen (KR4-3, KR4-4, KR4-6, KR4-9), at 1280 x 800, 1920 x 1080 and upright
// 800 x 1280. SHOTS=<folder> keeps the pictures. The hub's clock stands still; a screen reads it on load, so a test moves
// the clock and loads the screen again.

test.describe.configure({ mode: 'default' });
test.setTimeout(180_000);
const VIEW: Record<string, { width: number; height: number }> = { 'tablet-landscape': { width: 1280, height: 800 }, 'tablet-portrait': { width: 800, height: 1280 }, kiosk: { width: 1920, height: 1080 } };
test.beforeEach(() => {
  test.skip(VIEW[test.info().project.name] === undefined, 'the kitchen screen: 1280 x 800, 1920 x 1080 and 800 x 1280');
});
let g: DineHub;
test.afterEach(async () => {
  await g?.close();
});

const boot = () =>
  bootDineHub({
    menu: (menu) => ({
      ...menu,
      stations: menu.stations.map((s) => (s.name === 'BBQ' || s.name === 'Karahi' ? { ...s, capacity: 20 } : s)),
      // no dish is taken early: one that waits keeps waiting when another order comes
      items: menu.items.map((i) => ({ ...i, max_early_ms: 0 })),
      engine_settings: { ...menu.engine_settings, dish_late_pct: 125 },
    }),
  });
const shot = async (page: Page, name: string) => {
  const dir = process.env['SHOTS'] ?? test.info().outputDir;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `kr4-${name}-${test.info().project.name}.png`) });
};
type Line = { item: string; n?: number; note?: string };
const send = (request: Parameters<Api['command']>[0], bilal: Api, table: string, lines: Line[], order_note?: string) =>
  bilal.command(request, 'SubmitOrder', {
    order_id: `KR4-${table}`,
    order_type: 'dine_in',
    open_table: { table_id: tableId(table), party_size: 2 },
    ...(order_note === undefined ? {} : { order_note }),
    lines: lines.map((l, i) => ({ order_item_id: `KR4-${table}-${i}`, item_id: itemId(l.item), quantity: l.n ?? 1, ...(l.note === undefined ? {} : { kitchen_note: l.note }) })),
  });

/** what hangs out of the Next column's own box, or lies under its button; and the Next rows not wholly shown */
const column = (page: Page) =>
  page.locator('.knx').evaluate((knx) => {
    const box = (e: Element) => e.getBoundingClientRect();
    const inside = (e: Element, b: DOMRect) => box(e).top >= b.top - 0.5 && box(e).bottom <= b.bottom + 0.5;
    const list = knx.querySelector('.knx__l')!;
    const wait = knx.querySelector('.kwait');
    const shown = wait === null ? [] : [...wait.children].filter((e) => box(e).left < box(wait).right - 1);
    return {
      // without its clock time: the minute may turn between two reads
      hiddenNext: [...list.children].filter((e) => !inside(e, box(list))).map((e) => (e.textContent ?? '').replace(/\d+:\d\d/, '')),
      outside: [...knx.children].filter((e) => !inside(e, box(knx))).map((e) => e.className),
      cutWaits: wait === null ? [] : shown.filter((e) => !inside(e, box(wait))).map((e) => e.textContent),
      waits: shown.map((e) => e.textContent),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });

test('[03b v1.0.55 KR4-6] a kitchen with nothing to cook says why its dishes wait; the list hides no Next row and moves no card', async ({ browser, request }) => {
  g = await boot();
  const bilal = new Api(g, 'bilal', g.tablet1);
  const { page, context } = await ui.screenOn(browser, g.baseURL, g.kds.bbq, { path: '/kds/', viewport: VIEW[test.info().project.name]! });
  await expect(page.locator('.kfull')).toContainText('Nothing to cook right now');
  await expect(page.locator('.kwait')).toHaveCount(0);

  // Karahi 20 min, Seekh 12 min: the two Seekh start 8 minutes later
  await send(request, bilal, 'T1', [{ item: 'Chicken Karahi — Half' }, { item: 'Seekh Kabab ×6', n: 2 }]);
  const line = /^2 Seekh Kabab ×6, (waiting for the Chicken Karahi — Half, )?start \d{1,2}:\d\d$/;
  await expect(page.locator('.kfull .kwait > *')).toHaveText([line]);
  await expect(page.locator('.knx .kwait > *')).toHaveText([line]);
  await shot(page, 'why-empty');

  // six dishes waiting: four lines and "+ 2 more"
  await send(request, bilal, 'T2', [{ item: 'Mutton Karahi — Half' }, { item: 'Chicken Tikka' }, { item: 'Malai Boti', n: 3 }, { item: 'Chicken Wings ×6' }]);
  await send(request, bilal, 'T3', [{ item: 'Mutton Karahi — Half' }, { item: 'Chicken Tikka', n: 2 }, { item: 'Seekh Kabab ×6' }]);
  await expect(page.locator('.kfull .kwait > *')).toHaveCount(5);
  await expect(page.locator('.kfull .kwait__more')).toHaveText(/^\+ \d more$/);
  await shot(page, 'why-empty-many');
  expect(await column(page)).toMatchObject({ hiddenNext: [], outside: [], cutWaits: [], overflow: 0 });

  // cards come: they stand where they would without the list, and the list stays under Later
  await send(request, bilal, 'T4', [{ item: 'Chicken Tikka' }, { item: 'Chicken Tikka' }]);
  await expect(page.locator('.kcards > article.kl')).toHaveCount(2, { timeout: 20_000 });
  await expect(page.locator('.kfull')).toHaveCount(0);
  const cards = () => page.locator('.kcards > article.kl').evaluateAll((all) => all.map((c) => JSON.stringify(c.getBoundingClientRect())));
  const withList = await cards();
  await shot(page, 'why-cards');
  const seen = await column(page);
  expect(seen).toMatchObject({ hiddenNext: [], outside: [], cutWaits: [], overflow: 0 });
  expect(seen.waits.length, 'the list is under Later').toBeGreaterThan(0);

  const list = (show: boolean) => page.locator('.knx .kwait').evaluateAll((all, on) => all.forEach((e) => ((e as HTMLElement).style.display = on ? '' : 'none')), show);
  await list(false);
  expect(await cards()).toEqual(withList);
  await list(true);

  // the waiting dishes come near and fill Next: the list hides no row of it
  let most = 0;
  const full = VIEW[test.info().project.name]!;
  for (let i = 0; i < 4; i += 1) {
    g.minutes(3);
    await page.waitForTimeout(1_500);
    // the screen as it is, and one so low that the list has no room beside the Next rows
    for (const height of [full.height, 560]) {
      await page.setViewportSize({ width: full.width, height });
      const now = await column(page);
      await shot(page, `why-next-${i}-${height}`);
      await list(false);
      const without = await column(page);
      await list(true);
      expect(now.hiddenNext, 'the list hides no Next row').toEqual(without.hiddenNext);
      expect(now).toMatchObject({ outside: [], cutWaits: [] });
    }
    await page.setViewportSize(full);
    most = Math.max(most, await page.locator('.knx .knr').count());
  }
  expect(most, 'Next had rows beside the list').toBeGreaterThan(0);
  await context.close();
});

test('[03b v1.0.55 KR4-4, KR4-3, KR4-9] "Press Start" after 2 minutes, red with its minutes at 125 %; an allergy is large and purple, never under the buttons', async ({ browser, request }) => {
  g = await boot();
  const bilal = new Api(g, 'bilal', g.tablet1);
  await send(request, bilal, 'T1', [{ item: 'Seekh Kabab ×6', note: 'Nut allergy, please use a clean grill and no chutney' }, { item: 'Malai Boti', note: 'less spicy' }]);
  await send(request, bilal, 'T2', [{ item: 'Seekh Kabab ×6' }, { item: 'Malai Boti' }], 'Allergic to sesame');
  const { page, context } = await ui.screenOn(browser, g.baseURL, g.kds.bbq, { path: '/kds/', viewport: VIEW[test.info().project.name]! });
  const cards = page.locator('.kcards > article.kl');
  const one = page.locator('article.kl[data-id="KR4-T1-0"]');
  await expect(cards).toHaveCount(4, { timeout: 20_000 });
  const layout = () =>
    cards.evaluateAll((all) =>
      all.map((c) => {
        const acts = c.querySelector('.kl__acts')!.getBoundingClientRect();
        const card = c.getBoundingClientRect();
        return {
          under: [...c.querySelectorAll('.kl__body > *')].filter((e) => e.getBoundingClientRect().bottom > acts.top + 0.5).map((e) => e.textContent),
          wide: [...c.querySelectorAll('.kl__body > *, .kl__slot > *')].filter((e) => e.getBoundingClientRect().right > card.right + 0.5).map((e) => e.textContent),
          start: Math.round(acts.top),
        };
      }),
    );
  const fresh = await layout();
  expect(fresh.flatMap((c) => [...c.under, ...c.wide])).toEqual([]);
  // the words of a button stay inside it (upright: Start and Reprint one above the other)
  expect(await page.locator('.kl__acts .btn').evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent))).toEqual([]);

  // the allergy: a kitchen note on its dish, an order note on every dish of the order; any other note as before
  await expect(page.locator('[data-allergy]')).toHaveCount(3);
  await expect(one.locator('[data-allergy]')).toHaveText('ALLERGY Nut allergy, please use a clean grill and no chutney');
  const look = await one.locator('[data-allergy]').evaluate((e) => ({ bg: getComputedStyle(e).backgroundColor, ink: getComputedStyle(e).color, sign: e.querySelector('svg') !== null }));
  expect(look).toEqual({ bg: 'rgb(106, 27, 154)', ink: 'rgb(255, 255, 255)', sign: true });
  await expect(page.locator('article.kl[data-id="KR4-T1-1"] .kl__note')).toHaveText('“less spicy”');
  await expect(page.locator('.kl__band')).toHaveCount(0);
  await shot(page, 'allergy');

  // 2 minutes, nobody pressed Start
  g.minutes(2);
  await page.reload();
  await expect(cards).toHaveCount(4);
  await expect(page.locator('.kl.s-press .kl__band')).toHaveText(['Press Start', 'Press Start', 'Press Start', 'Press Start']);
  expect((await layout()).map((c) => c.start), 'Start stays where it was').toEqual(fresh.map((c) => c.start));
  await shot(page, 'press-start');
  await one.getByRole('button', { name: 'Start' }).click();
  await expect(one.locator('.btn--done')).toBeVisible();
  await expect(one.locator('.kl__band')).toHaveCount(0);

  // 16 minutes after the fire: 12 + 25 % = 15 is over for the three not started; the started one is at 14
  g.minutes(14);
  await page.reload();
  await expect(cards).toHaveCount(4);
  await expect(page.locator('.kl.s-late .ring__in')).toHaveText([/^\+[45]min late$/, /^\+[45]min late$/, /^\+[45]min late$/]);
  await expect(page.locator('.kl.s-late .kl__band')).toHaveText(['Press Start', 'Press Start', 'Press Start']);
  await expect(one.locator('.ring__in')).toContainText('cooking');
  const late = await layout();
  expect(late.flatMap((c) => [...c.under, ...c.wide])).toEqual([]);
  await shot(page, 'late');
  await context.close();
});

test('[03b v1.0.55 KR4-13] the tandoor holds 12: 15 Naan are one row, "3 cooking, 12 waiting", not again under Next', async ({ browser, request }) => {
  g = await boot();
  const bilal = new Api(g, 'bilal', g.tablet1);
  await send(request, bilal, 'T1', [{ item: 'Naan', n: 15 }]);
  const { page, context } = await ui.screenOn(browser, g.baseURL, g.kds.tandoor, { path: '/kds/', viewport: VIEW[test.info().project.name]! });
  const cards = page.locator('.kcards > article.kl');
  await expect(cards).toHaveCount(1, { timeout: 20_000 });
  // the hub sends the small load first; fired, its Start not pressed: its own row, the rest still to come
  await expect(cards.locator('.kl__it')).toHaveText('3\u00a0×Naan');
  await cards.getByRole('button', { name: 'Start' }).click();
  await expect(cards.locator('.kl__it')).toHaveText('15\u00a0×Naan');
  await expect(cards.locator('[data-split]')).toHaveText('3 cooking, 12 waiting');
  await expect(page.locator('.knx .knr')).toHaveCount(0);
  await expect(page.locator('.klater b')).toHaveText('0');
  await shot(page, 'split');
  await context.close();
});
