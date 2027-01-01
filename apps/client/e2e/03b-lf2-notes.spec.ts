import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Api } from './03b-qa23-support';
import { bootDineHub, itemId, tableId, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';

// 03b v1.0.52 LF-2 (02q QA P5-38, an allergy): a kitchen card is as tall as its content also when the cards fill the
// screen. KQ28-2's own test has three cards, and there the rows had room to grow; with 16 the note lay under Start.
// One BBQ screen with 2, then 8, then 16 cards: the first two are a staff order with three options and "Nut allergy" and
// a guest's fish ("ABOUT 1 kg", "Weigh first", three options, "Nut allergy"), the rest plain.
// Two rows of cards at 1316 x 898 (QA's window; at 1333 x 728 one card fills the height and has room), three at 1920.
// Fail first: red on v1.0.51 at both sizes.

test.describe.configure({ mode: 'default' });
test.setTimeout(180_000);
const VIEW: Record<string, { width: number; height: number }> = { kiosk: { width: 1920, height: 1080 }, 'tablet-landscape': { width: 1316, height: 898 } };
test.beforeEach(() => {
  test.skip(VIEW[test.info().project.name] === undefined, 'the kitchen screen: kiosk and tablet landscape');
});
let g: DineHub;
test.afterEach(async () => {
  await g?.close();
});

test('[03b v1.0.52 LF-2] an allergy note is never under the buttons, however many cards the kitchen has', async ({ browser, request }) => {
  const vp = VIEW[test.info().project.name]!;
  g = await bootDineHub({
    menu: (menu) => ({
      ...menu,
      stations: menu.stations.map((s) => (s.name === 'BBQ' ? { ...s, capacity: 20 } : s)),
      items: menu.items.map((i) => (i.item_id === itemId('Fish (per kg)') ? { ...i, modifier_group_ids: ['GM_BBQ'] } : i)),
    }),
  });
  const bilal = new Api(g, 'bilal', g.tablet1);
  const options = ['EXTRA_CHUTNEY', 'EXTRA_ONIONS', 'LESS_SPICY'].map((o) => ({ option_id: `GM_BBQ_${o}`, quantity: 1 }));
  const order = async (table: string, lines: Array<Record<string, unknown>>) => {
    await bilal.command(request, 'SubmitOrder', { order_id: `LF2-${table}`, order_type: 'dine_in', open_table: { table_id: tableId(table), party_size: 2 }, lines: lines.map((l, i) => ({ order_item_id: `LF2-${table}-${i}`, quantity: 1, ...l })) });
    g.minutes(1);
  };
  const plain = (n: number) => Array.from({ length: n }, () => ({ item_id: itemId('Chicken Tikka') }));
  await order('T1', [{ item_id: itemId('Malai Boti'), options, kitchen_note: 'Nut allergy' }]);
  await order('T2', [{ item_id: itemId('Fish (per kg)'), options, kitchen_note: 'Nut allergy' }]);
  // the fish as a guest's phone sends it (02q §3.9): about 1 kg, to be weighed
  g.hub.deps.db.prepare("UPDATE order_lines SET wanted_g = 1000, line_total_minor = NULL WHERE order_id = 'LF2-T2'").run();

  const k = await ui.screenOn(browser, g.baseURL, g.kds.bbq, { path: '/kds/', viewport: vp });
  const cards = k.page.locator('.kcards > article.kl');
  const shots = process.env['SHOTS'] ?? test.info().outputDir;
  mkdirSync(shots, { recursive: true });
  const heights: number[] = [];
  for (const [n, table, more] of [[2, '', 0], [8, 'T3', 6], [16, 'T4', 8]] as const) {
    if (more > 0) await order(table, plain(more));
    await expect(cards).toHaveCount(n, { timeout: 20_000 });
    await expect(k.page.locator('.kl', { hasText: 'Fish (per kg)' })).toContainText(/about 1 kg/i);
    await k.page.waitForTimeout(500);
    const seen = await cards.evaluateAll((all) =>
      all.map((c) => {
        const box = (sel: string) => c.querySelector(sel)?.getBoundingClientRect();
        const acts = box('.kl__acts')!;
        const card = c.getBoundingClientRect();
        return {
          height: Math.round(card.height),
          over: [...c.querySelectorAll('.kl__body > *')].filter((el) => el.getBoundingClientRect().bottom > acts.top + 0.5).map((el) => el.textContent),
          outside: acts.bottom > card.bottom + 0.5,
          note: box('.allergy') !== undefined, // ⚠️ v1.0.55 KR4-9: was .kl__note,
        };
      }),
    );
    await k.page.screenshot({ path: join(shots, `lf2-${test.info().project.name}-${n}.png`) });
    expect(seen.filter((c) => c.note), 'both notes are on the screen').toHaveLength(2);
    expect(seen.filter((c) => c.over.length > 0 || c.outside), `${n} cards at ${vp.width}: nothing lies on a button`).toEqual([]);
    if (n > 2) heights.push(...seen.slice(-3).map((c) => c.height));
  }
  // a plain card keeps the screen's one height (KQ23-15), whatever the others hold
  expect(new Set(heights).size, `plain cards: ${heights.join(', ')}`).toBe(1);
  await k.context.close();
});
