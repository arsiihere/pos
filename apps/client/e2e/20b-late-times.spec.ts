import { expect, test } from '@playwright/test';
import { configPoller } from '../../hub/src/sync/config-poller';
import { branchConfig } from '../../hub/src/sync/branch-config-holder';
import type { StubConfigCloud } from '../../hub/test/helpers/stub-config-cloud';
import type { BranchConfig } from '@pos/events';
import { Api } from './03b-qa23-support';
import { bootDineHub, itemId, tableId, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';

// 23 v0.2 §5, §7 (E-7, E-10, E-11, E-13): one dish with late times of its own beside one on the usual ones, on the kitchen
// screen and the Pass; then new numbers reach the open screens without a reload, and "Back to usual" is today's picture.
// The owner page itself: owner-audit/rules.spec.ts. The hub's clock stands still: a test moves it and loads the screen again.

test.setTimeout(120_000);
const VIEW: Record<string, { width: number; height: number }> = { 'tablet-landscape': { width: 1280, height: 800 }, kiosk: { width: 1920, height: 1080 } };
test.beforeEach(() => {
  test.skip(VIEW[test.info().project.name] === undefined, 'the kitchen screen and the Pass: 1280 x 800 and 1920 x 1080');
});
let g: DineHub;
test.afterEach(async () => {
  await g?.close();
});

/** the cloud's next snapshot, applied as the hub applies every one */
async function save(order_rules: BranchConfig['order_rules']): Promise<void> {
  const cloud = g.hub.deps.configClient as StubConfigCloud;
  const provisioned = g.hub.deps.config.provisioned!;
  provisioned.confirmed_at ??= g.hub.clock.branchNow();
  const next: BranchConfig = { ...branchConfig()! };
  delete next.order_rules;
  cloud.respondWithSnapshot({ ...next, config_version: next.config_version + 1, ...(order_rules === undefined ? {} : { order_rules }) } as unknown as Record<string, unknown>);
  const result = await configPoller(g.hub.app).pollOnce();
  cloud.next = { kind: 'offline' };
  expect(result.outcome).toBe('applied');
}

test('[23 E-7, E-10, E-11, E-13] a dish with its own late times: kitchen screen and Pass say its number, new ones at once, back to usual', async ({ browser, request }) => {
  const own = itemId('Seekh Kabab ×6');
  g = await bootDineHub({ menu: (menu) => ({ ...menu, items: menu.items.map((i) => ({ ...i, max_early_ms: 0 })) }) });
  // 12 minutes both; the Seekh may take double its time and nobody is asked to press Start
  await save({ 'late.orange_pct': { items: { [own]: 200 } }, 'late.press_start_min': { items: { [own]: 'off' } } });
  const bilal = new Api(g, 'bilal', g.tablet1);
  await bilal.command(request, 'SubmitOrder', {
    order_id: 'LATE-T1', order_type: 'dine_in', open_table: { table_id: tableId('T1'), party_size: 2 },
    lines: ['Seekh Kabab ×6', 'Malai Boti'].map((name, i) => ({ order_item_id: `LATE-${i}`, item_id: itemId(name), quantity: 1 })),
  });
  const viewport = VIEW[test.info().project.name]!;
  const kitchen = await ui.screenOn(browser, g.baseURL, g.kds.bbq, { path: '/kds/', viewport });
  const pass = await ui.screenOn(browser, g.baseURL, g.pass, { viewport });
  await ui.signInLanded(pass.page, 'Kashif', '7777');
  const seekh = kitchen.page.locator('article.kl[data-id="LATE-0"]');
  const boti = kitchen.page.locator('article.kl[data-id="LATE-1"]');
  const card = ui.passCard(pass.page, 'T1');
  const late = card.locator('[data-late-mark="order"]');
  const reload = async () => {
    await Promise.all([kitchen.page.reload(), pass.page.reload()]);
    await expect(seekh).toBeVisible({ timeout: 20_000 });
    await expect(card.or(pass.page.locator('.who__t', { hasText: 'Kashif' }))).toBeVisible({ timeout: 20_000 });
    if ((await card.count()) === 0) await ui.signInLanded(pass.page, 'Kashif', '7777');
    await expect(card).toBeVisible({ timeout: 20_000 });
  };
  await expect(seekh).toBeVisible({ timeout: 20_000 });

  g.minutes(3);
  await reload();
  await expect(boti.locator('.kl__band')).toHaveText('Press Start');
  await expect(seekh.locator('.kl__band')).toHaveCount(0);

  // 16 minutes after the fire: the Boti is over 15, the Seekh has until 24
  g.minutes(13);
  await reload();
  await expect(boti.locator('.ring__in')).toHaveText(/^\+[45]min late$/);
  await expect(kitchen.page.locator('.kl.s-late')).toHaveCount(1);
  const minutes = /\d/.exec((await boti.locator('.ring__in').textContent())!)![0]; // one number on both screens
  await expect(late).toHaveAttribute('data-minutes', minutes);
  await expect(late).toContainText('Malai Boti');

  // new numbers: the Boti waits longer, the Seekh is late now; no reload
  await save({ 'late.orange_pct': { base: 200, items: { [own]: 110 } } });
  await expect(seekh.locator('.ring__in')).toHaveText(/^\+[45]min late$/);
  await expect(boti).not.toHaveClass(/s-late/);
  await expect(late).toContainText('Seekh Kabab');

  // back to usual: no row, no key, both as they always were
  await save(undefined);
  await expect(kitchen.page.locator('.kl.s-late .ring__in')).toHaveText([/^\+[45]min late$/, /^\+[45]min late$/]);
  await kitchen.context.close();
  await pass.context.close();
});
