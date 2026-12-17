import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { bootDineHub, PEOPLE, tableId, itemId, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { Api } from './03b-qa23-support';

// QA28 · Pass / KDS lane (03b v1.0.48), in the built client on a fresh dine hub, kiosk and tablet landscape (1333 × 728).
// (1) KQ28-1 / KQ28-6 (owner rulings 11 and 12, QA27 #48 #52 #28): a dine-in order of a Karahi + Kheer + Raita — the
//     Kheer and the Raita (Ready at once, the counter's) are on the Pass card with the Karahi, started at their fire
//     (03a v1.2.24 LN-10): a ring and ONE pill, "Ready" — never Start; the Pass person taps Ready (no "Done already?"),
//     the tile reads them as the Pass's food (ready_units 2, counter_ready_units 0) and the card's "Hand over" sends them
//     out (handed_units 2). Screenshots go to SHOTS (or the test's output folder).
// (2) KQ28-2 (QA27 #25): a KDS card with an option and a long kitchen note — every option and the note are inside the card,
//     and no element inside a card scrolls (no inner scroll bar).
// Fail first: proved by the unit / integration tests of each fix (hub qa28-counter-pass, client marks, css-qa28), each run
// red on the base; this file is the built-client check that what the tests compute is what the screen shows.
// To add a step: a new test with its own bootDineHub().

test.describe.configure({ mode: 'default' });
test.setTimeout(180_000);

const VIEW: Record<string, { width: number; height: number }> = { kiosk: { width: 1920, height: 1080 }, 'tablet-landscape': { width: 1333, height: 728 } };

test.beforeEach(() => {
  test.skip(VIEW[test.info().project.name] === undefined, 'the Pass / KDS screens: kiosk and tablet landscape');
});

let g: DineHub;
test.afterEach(async () => {
  await g?.close();
});

const shotDir = (): string => {
  const d = process.env['SHOTS'] ?? test.info().outputDir;
  mkdirSync(d, { recursive: true });
  return d;
};

type Tile = { name: string; ready_units?: number; counter_ready_units?: number; handed_units?: number };
async function tile(request: Parameters<Api['query']>[0], who: Api, table: string): Promise<Tile> {
  const body = await who.query<{ floors: Array<{ zones: Array<{ tables: Tile[] }> }> }>(request, 'table-map');
  return body.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)).find((x) => x.name === table)!;
}

test('[03b v1.0.48 KQ28-1, KQ28-6 · 03a v1.2.24 LN-10 · 02a v1.1.35 DN-105] the counter\'s Ready-at-once lines (Kheer, Raita) are on the Pass card with a Ready pill, never Start; Ready marks them done at once; they go out with the card\'s hand-over', async ({ browser, request }) => {
  const vp = VIEW[test.info().project.name]!;
  g = await bootDineHub();
  const bilal = new Api(g, 'bilal', g.tablet1);
  const order_id = 'QA28-T5';
  const names = ['Chicken Karahi — Half', 'Kheer', 'Raita'];
  await bilal.command(request, 'SubmitOrder', {
    order_id,
    order_type: 'dine_in',
    open_table: { table_id: tableId('T5'), party_size: 2 },
    lines: names.map((n, i) => ({ order_item_id: `${order_id}-${i}`, item_id: itemId(n), quantity: 1 })),
  });
  g.minutes(1);

  const s = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: vp });
  const page = s.page;
  await ui.signIn(page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  const card = page.locator(`article.pc[data-order="${order_id}"]`);
  await expect(card).toHaveCount(1, { timeout: 20_000 });
  const row = (i: number) => card.locator(`[data-id="${order_id}-${i}"]`);
  // the Karahi is the kitchen's: not started, a Start pill
  await expect(row(0), 'the Karahi waits for its Start').toHaveAttribute('data-end', 'start');
  for (const i of [1, 2]) {
    await expect(row(i), `KQ28-1: ${names[i]} is on the Pass card`).toBeVisible();
    await expect(row(i), `KQ28-6: ${names[i]} is to do — a ring, nothing cooks`).toHaveAttribute('data-state', 'ring');
    await expect(row(i), `KQ28-6: ${names[i]} shows one Ready pill`).toHaveAttribute('data-end', 'done');
    await expect(row(i).locator('.pl__ia button'), `KQ28-6: ${names[i]}'s one pill`).toHaveText([/^Ready$/]);
    await expect(row(i).getByRole('button', { name: /^Start/ }), `KQ28-1 (#28): ${names[i]} has no Start pill`).toHaveCount(0);
  }
  // the station strip never says "no screen" for the counter (it has none and needs none)
  await expect(page.locator('.pst', { hasText: 'Counter' }).filter({ hasText: 'no screen' })).toHaveCount(0);
  const before = await tile(request, bilal, 'T5');
  expect([before.ready_units ?? 0, before.counter_ready_units ?? 0], 'LN-10: not ready until the tap').toEqual([0, 0]);
  await page.screenshot({ path: join(shotDir(), `qa28-1-pass-counter-lines-${test.info().project.name}.png`) });
  await card.screenshot({ path: join(shotDir(), `qa28-1-pass-card-${test.info().project.name}.png`) });

  // the Pass person taps Ready: done at once (no "Done already? Tap again"), Undo m:ss in its place
  for (const i of [1, 2]) {
    await row(i).getByRole('button', { name: 'Ready' }).click();
    await expect(row(i), `KQ28-6: ${names[i]} done by one tap`).toHaveAttribute('data-state', 'tick', { timeout: 10_000 });
    await expect(page.locator('.btn--confirm'), 'KQ28-6: never "Done already?"').toHaveCount(0);
  }
  await expect.poll(async () => { const x = await tile(request, bilal, 'T5'); return [x.ready_units ?? 0, x.counter_ready_units ?? 0]; }, { timeout: 15_000 }).toEqual([2, 0]);
  await page.screenshot({ path: join(shotDir(), `qa28-1-pass-ready-${test.info().project.name}.png`) });

  // the hand-over sends the ready lines (Kheer, Raita) out with the card; the Karahi stays for the kitchen
  await ui.passHandOver(page, 'T5', 'Bilal');
  await expect.poll(async () => { const x = await tile(request, bilal, 'T5'); return [x.ready_units ?? 0, x.counter_ready_units ?? 0, x.handed_units ?? 0]; }, { timeout: 15_000 }).toEqual([0, 0, 2]);
  await page.screenshot({ path: join(shotDir(), `qa28-1-pass-handed-${test.info().project.name}.png`) });
  await s.context.close();
});

test('[03b v1.0.48 KQ28-2] a KDS card shows every option and the kitchen note whole — nothing inside a card scrolls', async ({ browser, request }) => {
  const vp = VIEW[test.info().project.name]!;
  g = await bootDineHub();
  const bilal = new Api(g, 'bilal', g.tablet1);
  const note = 'Extra makhan, no green chilli, cut the ginger, well done, serve hot please';
  await bilal.command(request, 'SubmitOrder', {
    order_id: 'QA28-T6',
    order_type: 'dine_in',
    open_table: { table_id: tableId('T6'), party_size: 2 },
    lines: [
      { order_item_id: 'QA28-T6-0', item_id: itemId('Chicken Karahi — Half'), quantity: 2, options: [{ option_id: 'GM_SPICE_HOT', quantity: 1 }], kitchen_note: note },
      { order_item_id: 'QA28-T6-1', item_id: itemId('Mutton Karahi — Half'), quantity: 1, kitchen_note: 'less oil' },
      { order_item_id: 'QA28-T6-2', item_id: itemId('Chicken Karahi — Half'), quantity: 1, options: [{ option_id: 'GM_SPICE_MEDIUM', quantity: 1 }], kitchen_note: 'Extra makhan' },
    ],
  });
  g.minutes(1);
  const k = await ui.screenOn(browser, g.baseURL, g.kds.karahi, { path: '/kds/', viewport: vp });
  const kp = k.page;
  await expect(kp.locator('.kcards > article.kl').first()).toBeVisible({ timeout: 20_000 });
  await expect(kp.locator('.kl__note', { hasText: 'Extra makhan, no green chilli' })).toHaveCount(1);
  await kp.waitForTimeout(500);
  const report = await kp.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.kcards > article.kl')].map((c) => {
      const box = c.getBoundingClientRect();
      const inside = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5;
      };
      const scrolls = [c, ...c.querySelectorAll<HTMLElement>('*')].filter((el) => {
        const cs = getComputedStyle(el);
        return /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
      });
      const clipped = [c, ...c.querySelectorAll<HTMLElement>('*')].filter((el) => getComputedStyle(el).overflowY === 'hidden' && el.scrollHeight > el.clientHeight + 1 && el.querySelector('.kl__opts, .kl__note') !== null);
      return {
        opts: [...c.querySelectorAll('.kl__opts li, .kl__note')].map((el) => ({ text: el.textContent, whole: inside(el) })),
        scrolls: scrolls.map((el) => el.className),
        clipped: clipped.map((el) => el.className),
      };
    }),
  );
  const all = report.flatMap((r) => r.opts);
  expect(all.map((o) => o.text).join(' | '), 'every option and note is on a card').toContain('Hot');
  expect(all.map((o) => o.text).join(' | ')).toContain('Extra makhan, no green chilli');
  expect(all.filter((o) => !o.whole), `KQ28-2 (#25): every option and note whole on its card at ${vp.width}`).toEqual([]);
  expect(report.flatMap((r) => r.scrolls), 'KQ28-2: nothing inside a card scrolls').toEqual([]);
  expect(report.flatMap((r) => r.clipped), 'KQ28-2: nothing inside a card hides options').toEqual([]);
  await kp.screenshot({ path: join(shotDir(), `qa28-2-kds-${test.info().project.name}.png`) });
  await k.context.close();
});
