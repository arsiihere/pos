import { expect, test } from '@playwright/test';
import { bootDineHub, PEOPLE, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { cardsAsTallAsTheirDishes } from './helpers/pass-layout';
import { Api, dineOrder, paidToken } from './03b-qa23-support';
import { itemId } from './02-dine-fixture';
import { registeredTicks, registerTick } from '../../hub/src/alerts/tick';
import { loadDeviceMaps } from '../../hub/src/kds/device-roles';
import { kdsPresenceTick } from '../../hub/src/kds/presence';

// ⚠️ 03b v1.0.46 KR3-16 – KR3-21 (part 2; docs/design/pass-r3/Final.webp, FinalUrdu.webp): the rush on the Pass in
// layout (c) at the TCL tablet's 1333 × 728 and the e2e tablet's 1280 × 800, en and ur. As the part 1 rush (the Tandoor's
// screen dropped: the red strip, no panel; the Handi and Counter with none), but T6 is the design's 15-dish order: it
// spans 3 columns with its dishes in station groups and shows ALL 15 (no inner scroll, no "+n more"). Dishes cooking past
// 1.5 × their time are soft orange with ⏱ minutes (KR3-18). With R3B_SHOTS=<dir> each screen is saved there
// (docs/design/pass-r3/built/part2/ holds the committed set).

test.describe.configure({ mode: 'default' });
test.setTimeout(300_000);

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own dine hub; each screen sets its own window');
});

let g: DineHub;
test.afterEach(async () => {
  await g?.close();
});

test('[03b v1.0.46 KR3-16 – KR3-21] layout (c): the rush at 1333 × 728 and 1280 × 800, en and ur; the 15-dish T6 shows all 15', async ({ browser, request }) => {
  g = await bootDineHub();
  // the dine hub pairs its kitchen screens after the hub loaded its device maps, and registers only the fires ticks:
  // load the maps (the screens are known: "own screens" / "offline", not "no screen") and the presence tick, as boot does
  loadDeviceMaps(g.hub.deps.db);
  if (!registeredTicks().some((r) => r.name === kdsPresenceTick.name)) registerTick(kdsPresenceTick);
  const bilal = new Api(g, 'bilal', g.tablet1);
  const sana = new Api(g, 'sana', g.counter1);
  const imran = new Api(g, 'imran', g.imranPhone);
  const kashif = new Api(g, 'kashif', g.pass);
  await sana.command(request, 'OpenShift', { float_minor: 5_000_00, as_drawer: true });
  // the screens that are on; the Tandoor's comes on, then drops (a screen never seen reads "no screen", one that went
  // away "offline")
  const kds = [];
  for (const k of ['karahi', 'bbq', 'drinks'] as const) kds.push(await ui.screenOn(browser, g.baseURL, g.kds[k], { path: '/kds/', viewport: { width: 800, height: 600 } }));
  const tandoor = await ui.screenOn(browser, g.baseURL, g.kds.tandoor, { path: '/kds/', viewport: { width: 800, height: 600 } });
  await tandoor.page.waitForTimeout(3_000);
  await tandoor.context.close();

  const t5 = await dineOrder(request, bilal, 'T5', ['Daal Mash', 'Raita']);
  const tk1 = await paidToken(request, sana, ['Kheer', 'Fresh Lime']);
  const t2 = await dineOrder(request, bilal, 'T2', ['Seekh Kabab ×6', 'Naan', 'Fresh Lime']);
  const t1 = await dineOrder(request, bilal, 'T1', ['Chicken Karahi — Half', 'Garlic Naan', 'Raita']);
  const t3 = await dineOrder(request, bilal, 'T3', ['Chicken Handi', 'Daal Mash']);
  // the design's T6: 15 dishes on the Pass over 6 stations
  // ⚠️ 03b v1.0.48 KQ28-1 (owner ruling 11): the Counter's Raita and Kheer are Pass dishes on a dine-in order too, as the
  // design drew them — the second Naan and second Seekh that made the 15 without them are gone
  const t6 = await dineOrder(request, bilal, 'T6', [
    'Chicken Karahi — Half', 'Mutton Karahi — Half', 'Seekh Kabab ×6', 'Chicken Tikka', 'Malai Boti', 'Chicken Wings ×6', 'Naan', 'Roghni Naan',
    'Garlic Naan', 'Fresh Lime', 'Mint Margarita', 'Raita', 'Kheer', 'Chicken Handi', 'Daal Mash',
  ]);
  // the unpaid takeaway: placed, not paid (Pays at counter)
  const tk2 = `R3B-TK-${process.pid}`;
  await sana.command(request, 'SubmitOrder', { order_id: tk2, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: [{ order_item_id: `${tk2}-0`, item_id: itemId('Mint Margarita'), quantity: 1 }, { order_item_id: `${tk2}-1`, item_id: itemId('Raita'), quantity: 1 }] });
  for (let i = 0; i < 4; i += 1) {
    g.minutes(1);
    await new Promise((r) => setTimeout(r, 300));
  }
  const firedAt = (id: string) => (g.state().lines[id] as unknown as { fired_at: number | null } | undefined)?.fired_at ?? null;
  const stage = (id: string) => (g.state().lines[id] as unknown as { stage: string } | undefined)?.stage;
  const start = async (id: string) => {
    if (firedAt(id) !== null && stage(id) === 'added') await imran.command(request, 'StartItem', { order_item_id: id });
  };
  // T2's Seekh and T1's Karahi cook from the start (past their ready-by later: b); T5 and Token 1 are done
  await start(t2.ids[0]!);
  await start(t1.ids[0]!);
  for (const id of [...t5.ids, ...tk1.ids]) {
    await start(id);
    // the Counter's dishes are done at fire (no screen, nothing to cook)
    if (stage(id) === 'cooking') await imran.command(request, 'DoneItem', { order_item_id: id, confirm: true });
  }
  await kashif.command(request, 'MarkReadyToServe', { order_id: t5.order_id, point_id: 'GP_PASS' });
  g.minutes(9);
  await start(t6.ids[1]!);
  await start(t6.ids[3]!);
  await start(t3.ids[0]!);
  g.minutes(18);
  await new Promise((r) => setTimeout(r, 1_000));

  const dir = process.env['R3B_SHOTS'];
  for (const lang of ['en', 'ur'] as const) {
    for (const vp of [{ width: 1333, height: 728 }, { width: 1280, height: 800 }]) {
      const s = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: vp, lang });
      const page = s.page;
      await ui.signIn(page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
      await expect(page.locator('article.pc')).toHaveCount(7, { timeout: 20_000 });
      // the Tandoor's screen is off: the strip says so (KR3-19: no panel); the Handi and Counter have none
      await expect(page.locator('.pstrip [data-offline]')).toHaveCount(1, { timeout: 20_000 });
      await expect(page.locator('.pstrip [data-no-screen]')).toBeVisible();
      await expect(page.locator('section.tko')).toHaveCount(0);
      if (lang === 'en' && vp.width === 1333) {
        const bag = page.locator(`article.pc[data-order="${tk1.order_id}"] .pc__f .btn--ready`);
        if (await bag.isVisible()) await bag.click();
      }
      await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
      await page.waitForTimeout(2_000);
      // KR3-16: four columns; every card as tall as its dishes (never cut, nothing scrolling inside, no "+n more")
      expect(await page.evaluate(() => Number(document.querySelector<HTMLElement>('.pcards')!.dataset['cols'])), 'KR3-16: four columns').toBe(4);
      await cardsAsTallAsTheirDishes(page);
      // T6: 3 columns wide, its dishes in station groups across 3 dish columns, all 15 rows drawn
      const t6card = page.locator(`article.pc[data-order="${t6.order_id}"]`);
      await expect(t6card).toHaveAttribute('data-span', '3');
      await expect(t6card.locator('.pc__dc')).toHaveCount(3);
      await expect(t6card.locator('.pl.pl--r3')).toHaveCount(15);
      // dishes wholly on the screen per card (the page scrolled to show the card: the page scrolls, never a card)
      const seen: string[] = [];
      for (const c of await page.locator('.pcards > .pslot > article.pc').all()) {
        await c.scrollIntoViewIfNeeded();
        seen.push(
          await c.evaluate((el) => {
            const rows = [...el.querySelectorAll('.pl')];
            const whole = rows.filter((r) => {
              const b = r.getBoundingClientRect();
              return b.height > 0 && b.top >= 0 && b.bottom <= window.innerHeight;
            });
            return `${el.querySelector('.pc__n')?.textContent ?? ''} ${whole.length}/${rows.length}`;
          }),
        );
      }
      const t6seen = await t6card.evaluate((el) => {
        el.scrollIntoView({ block: 'start' });
        return [...el.querySelectorAll('.pl')].filter((r) => {
          const b = r.getBoundingClientRect();
          return b.height > 0 && b.top >= 0 && b.bottom <= window.innerHeight;
        }).length;
      });
      expect(t6seen, 'KR3-16: the 15-dish order shows all 15 on one screen').toBe(15);
      // KR3-10 kept: every dish row is 48 px; KR3-21: the band stays reserved, 52 px
      const geo = await page.evaluate(() => ({
        // ⚠️ v1.0.55 KR4-2: but a late dish whose name or late words take two lines
          rows: [...new Set([...document.querySelectorAll('article.pc .pl')].filter((e) => !(e.querySelector('.pl__say') !== null && ((e.querySelector('.pl__t') as HTMLElement).offsetHeight > 34 || (e.querySelector('.pl__under') as HTMLElement).offsetHeight > 24))).map((e) => Math.round(e.getBoundingClientRect().height)).map((h) => (document.querySelector('.pu')!.getAttribute('lang') === 'ur' && h > 48 && h <= 54 ? 54 : h)))].sort(),
          tall: Math.max(0, ...[...document.querySelectorAll('article.pc .pl')].map((e) => Math.round(e.getBoundingClientRect().height))),
        band: Math.round(document.querySelector('.pbanners')!.getBoundingClientRect().height),
        late: document.querySelectorAll('.pl.pl--late').length,
      }));
      expect(geo.rows, 'KR3-10: one 48 px track per dish row').toEqual(lang === 'ur' ? [48, 54] : [48]); // ⚠️ v1.0.55 KR4-2: an Urdu late row
      expect(geo.tall, 'KR4-2: a late dish with a two-line name or two lines of late words').toBeLessThanOrEqual(74);
      expect(geo.band, 'KR3-21: the band stays reserved, 52 px (KQ26-2)').toBe(52);
      console.log(`[r3b] ${vp.width}x${vp.height} ${lang} T6 ${t6seen}/15 on one screen; late rows ${geo.late}; dishes seen / on card: ${seen.join(', ')}`);
      await page.evaluate(() => document.querySelector('.pscroll')?.scrollTo(0, 0));
      if (dir !== undefined) await page.screenshot({ path: `${dir}/rush-${vp.width}x${vp.height}-${lang}.png` });
      await s.context.close();
    }
  }
  for (const k of kds) await k.context.close();
  void t3;
});
