import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { riderPhone } from '../../hub/test/helpers/rider-device';
import { AREAS, bag, d, riderAppFile, deliveryTab, drawer, ids, keyOf, LANGS, PEOPLE, Person, placeDelivery, screen, trl } from './12-delivery-shared';

// 12r QA R-38, R-47, R-49, R-53: the delivery board on every size the restaurant has. Under 1,100 px (and on an upright
// tablet) one column at a time by its tab; from 1,100 to 1,500 px the three share the width; nothing lies over another.
// The number of items is whole next to a long name; a lost bag says so and can still be picked. Its own fresh hub.
// R38_PIC=<dir> keeps the pictures.

riderAppFile('kiosk');

const LONG = 'Muhammad Abdulrahman Siddiqui Chaudhry';
const o: { ready: string; long: string; lost: string; out: string } = { ready: '', long: '', lost: '', out: '' };

const ok = async (request: APIRequestContext, by: Person, type: string, payload: Record<string, unknown>) => {
  const r = await by.command(request, type, payload);
  expect(r.status, `${type}: ${JSON.stringify(r.body)}`).toBe(200);
};
const attach = async (page: Page, name: string) => {
  const dir = process.env['R38_PIC'];
  await test.info().attach(name, { body: await page.screenshot(dir === undefined ? {} : { path: `${dir}/${name}.png` }), contentType: 'image/png' });
};
/** the columns in view: inside the screen, wide enough to work in, none over another */
async function columns(page: Page): Promise<string[]> {
  await page.waitForTimeout(250); // a new size is drawn first
  const found = await page.locator('.dl-board>section').evaluateAll((all) =>
    all
      .filter((x) => getComputedStyle(x).display !== 'none')
      .map((x) => {
        const r = x.getBoundingClientRect();
        const bags = [...x.querySelectorAll<HTMLElement>('.dl-bag')].filter((c) => c.getBoundingClientRect().width < 170).length;
        const labels = [...x.querySelectorAll<HTMLElement>('.dl-axis i')].map((c) => c.getBoundingClientRect()).sort((p, q) => p.left - q.left);
        const over = labels.filter((l, i) => i > 0 && l.left < labels[i - 1]!.right).length;
        const chips = [...x.querySelectorAll<HTMLElement>('.dl-bag .tk-chip')].filter((c) => c.getBoundingClientRect().right > c.closest('.dl-bag')!.getBoundingClientRect().right).length;
        const box = (e: Element) => e.getBoundingClientRect();
        const hit = (p: DOMRect, q: DOMRect) => p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1;
        const legs = [...x.querySelectorAll('.dl-lane__t')].filter((l) => [...l.querySelectorAll('.dl-leg')].some((t) => [...l.querySelectorAll('.dl-stop, .dl-home')].some((m) => hit(box(t), box(m))))).length;
        const marks = [...x.querySelectorAll('.dl-lane__t')].filter((l) => [...l.querySelectorAll('.dl-stop, .dl-home')].some((p, i, all) => all.slice(i + 1).some((q) => hit(box(p), box(q))))).length;
        const lowAll = [...x.querySelectorAll<HTMLElement>('.dl-bag .dl-nm, .dl-bag .dl-addr, .dl-bag__t em, .dl-g__h b')].filter((e) => (e.tagName !== 'EM' && e.scrollHeight > e.clientHeight + 1) || box(e).right > box(e.closest('.dl-bag') ?? x).right);
        const low = lowAll.map((e) => `${e.className || e.tagName} ${e.scrollHeight}>${e.clientHeight} ${(e.textContent ?? '').slice(0, 30)}`);
        const cut = [...x.querySelectorAll<HTMLElement>('.dl-bag, .dl-k, .dl-lane')].filter((c) => {
          const b = c.getBoundingClientRect();
          return b.left < r.left - 1 || b.right > r.right + 1;
        }).length;
        return { name: x.className, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, cut, bags, over, chips, legs, marks, low };
      }),
  );
  const view = page.viewportSize()!;
  for (const c of found) {
    expect(c.width, `${c.name} is wide enough`).toBeGreaterThan(280);
    expect(c.left).toBeGreaterThanOrEqual(-1);
    expect(c.right).toBeLessThanOrEqual(view.width + 1);
    expect(c.bottom).toBeLessThanOrEqual(view.height + 1);
    expect(c.bottom - c.top, `${c.name} is high enough`).toBeGreaterThan(300);
    expect(c.cut, `cards of ${c.name} cut at its side`).toBe(0);
    expect({ narrowBags: c.bags, labelsOverEachOther: c.over, cutChips: c.chips, timesBehindAStop: c.legs, ordersOverEachOther: c.marks, cutLines: c.low }, `${c.name} at ${view.width}`).toEqual({ narrowBags: 0, labelsOverEachOther: 0, cutChips: 0, timesBehindAStop: 0, ordersOverEachOther: 0, cutLines: [] });
  }
  for (const a of found) for (const b of found) if (a !== b) expect(a.right <= b.left + 1 || b.right <= a.left + 1, `${a.name} over ${b.name}`).toBe(true);
  return found.map((x) => x.name);
}

test('[12r R-38] the evening the board shows: ready, a long name, a lost bag, two riders out, the kitchen', async ({ request }) => {
  const owner = new Person('owner', d.counter).open();
  const place = async (n: number, name: string, area_id: string, cook = true) => {
    const id = await placeDelivery(request, owner, { phone: `0300888${String(n).padStart(4, '0')}`, name, area_id, address: `House ${n}, Street ${n + 3}` });
    if (cook) await d.ready(id);
    return id;
  };
  for (const who of ['rider', 'rider2'] as const) await ok(request, owner, 'SetRiderAttendance', { attendance_id: ids.next(), rider_staff_id: PEOPLE[who].staff_id, present: true });
  const [a, b, c] = [await place(1, 'Hina', AREAS.lake.area_id), await place(2, 'Saad', AREAS.lake.area_id), await place(3, 'Omar', AREAS.old.area_id)];
  const done = await place(9, 'Tariq', AREAS.lake.area_id);
  const trip = ids.next();
  await ok(request, owner, 'DispatchTrip', { trip_id: trip, rider_staff_id: PEOPLE.rider.staff_id, order_ids: [done, a, b] });
  await ok(request, owner, 'DispatchTrip', { trip_id: ids.next(), rider_staff_id: PEOPLE.rider2.staff_id, order_ids: [c] });
  // only a Came back from the rider's own phone leaves the bag to be looked for (RC-8)
  const p = riderPhone(d.hub, [PEOPLE.rider.staff_id]);
  const rider = new Person('rider', { token: p.token, device_id: p.deviceId, device_type: 'rider' }).open();
  await ok(request, rider, 'MarkDeliveryCameBack', { order_id: b, trip_id: trip, came_back_id: ids.next(), reason: 'refused' });
  await ok(request, rider, 'MarkDeliveryDelivered', { order_id: done, trip_id: trip });
  await ok(request, owner, 'ConfirmBag', { order_id: b, trip_id: trip, here: false, note: 'He lost it' });
  Object.assign(o, { out: a, lost: b, ready: await place(4, 'Rania', AREAS.old.area_id), long: await place(5, LONG, AREAS.lake.area_id) });
  await place(6, 'Zara', AREAS.lake.area_id);
  await place(7, 'Nida', AREAS.lake.area_id, false);
  await place(8, 'Kamran', AREAS.old.area_id, false);
});

for (const lang of LANGS) {
  test(`[12r R-38, R-47, R-49] (${lang}) the board at 800x1280, 1000, 1100, 1280, 1500 and 1920`, async ({ browser }) => {
    const t = new Person('owner', d.tablet);
    const s = await screen(browser, d.tablet, t.who, { width: 800, height: 1280 }, lang);
    try {
      const page = s.page;
      await deliveryTab(page, lang);
      const tab = (k: 'kitchen' | 'ready' | 'road') => page.getByRole('tab', { name: trl(lang, `dl.board.tab.${k}`) });
      for (const size of [{ width: 800, height: 1280 }, { width: 1000, height: 700 }]) {
        await page.setViewportSize(size);
        for (const [k, cls] of [['kitchen', 'dl-kit'], ['road', 'dl-road'], ['ready', 'dl-rdy']] as const) {
          await tab(k).click();
          await expect.poll(() => columns(page)).toEqual([cls]);
          await attach(page, `Board_${size.width}_${k}_${lang}`);
        }
      }
      for (const x of await page.getByRole('tab').all()) expect(await x.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1 && el.clientHeight >= 48), 'the tab’s word is whole').toBe(true);
      // the top bar: nothing over another; with four tabs or more its name stands in a row above them (08e QA P9-50); who has the
      // alerts stands in the person menu
      await page.setViewportSize({ width: 800, height: 1280 });
      const [mark, first] = [(await page.locator('.top .tk-ctx').boundingBox())!, (await page.locator('.tabs-top a').first().boundingBox())!];
      const rows = (await page.locator('.tabs-top > *').count()) >= 4;
      expect(rows ? mark.y + mark.height <= first.y + 1 : mark.x + mark.width <= first.x + 1 || first.x + first.width <= mark.x + 1, 'the mark and the first tab').toBe(true);
      if (rows) expect(await page.locator('.top .tk-ctx b').first().evaluate((el) => el.clientWidth >= 20 && el.scrollWidth <= el.clientWidth + 1), 'the name is whole').toBe(true);
      expect(await page.locator('.top .tk-ctx').evaluate((el) => [...el.querySelectorAll('*')].filter((c) => c.getClientRects().length > 0 && c.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).length)).toBe(0);
      // …in words that can be read on the menu's light ground
      await page.locator('.top .me').click();
      const words = await page.locator('.tk-pop__alerts').evaluate((el) => [...el.querySelectorAll('.bind, .bind b, .bind .num')].map((x) => getComputedStyle(x).color));
      const dark = await page.locator('.tk-pop__h b').evaluate((el) => getComputedStyle(el).color);
      expect(words.length).toBeGreaterThan(1);
      expect(new Set(words)).toEqual(new Set([dark]));
      await attach(page, `Board_800_menu_${lang}`);
      await page.keyboard.press('Escape');
      // the upright tablet can send: pick a bag, then the rider's button under Road
      await bag(page, o.ready).click();
      await expect(bag(page, o.ready)).toHaveAttribute('aria-pressed', 'true');
      for (const width of [800, 1280]) {
        await page.setViewportSize(width === 800 ? { width, height: 1280 } : { width, height: 800 });
        expect((await page.locator('.dl-sum').boundingBox())!.height, 'what is picked is one line').toBeLessThanOrEqual(66);
        expect(await page.locator('.dl-tools > *').evaluateAll((all) => all.filter((x) => x.scrollWidth > x.clientWidth + 1).length)).toBe(0);
        expect((await page.locator('.dl-find').boundingBox())!.width).toBeGreaterThan(165);
        await attach(page, `Board_${width}_picked_${lang}`);
      }
      await bag(page, o.ready).click();
      for (const size of [{ width: 1100, height: 800 }, { width: 1280, height: 800 }, { width: 1500, height: 900 }]) {
        await page.setViewportSize(size);
        await expect.poll(() => columns(page)).toEqual(['dl-kit', 'dl-rdy', 'dl-road']);
        await attach(page, `Board_${size.width}_tablet_${lang}`);
      }
      await page.setViewportSize({ width: 1280, height: 800 });
      // R-49: the number of items is whole beside the long name, the name ends in "…"
      const line = await bag(page, o.long).locator('.dl-nm').evaluate((el) => {
        const card = el.closest('.dl-bag')!.getBoundingClientRect();
        const [name, items] = [el.querySelector('bdi')!, el.querySelector('span')!];
        const i = items.getBoundingClientRect();
        return { cutName: name.scrollWidth > name.clientWidth, dots: getComputedStyle(name).textOverflow, whole: items.scrollWidth <= items.clientWidth + 1 && i.left >= card.left && i.right <= card.right, items: items.textContent };
      });
      expect(line).toMatchObject({ cutName: true, dots: 'ellipsis', whole: true });
      expect(line.items).toMatch(/1/);
      // R-47: on the card and in the window; it can still be picked
      await expect(bag(page, o.lost).locator('[data-bag-lost]')).toHaveText(trl(lang, 'ds.bag.is_lost'));
      await page.locator(`[data-open-bag="${o.lost}"]`).click();
      await expect(drawer(page).locator('[data-bag-lost]')).toHaveText(trl(lang, 'ds.bag.is_lost'));
      await page.keyboard.press('Escape');
      await bag(page, o.lost).click();
      await expect(bag(page, o.lost)).toHaveAttribute('aria-pressed', 'true');
    } finally {
      await s.context.close();
    }
  });
}

test('[12r R-38] the counter at 1280 and 1920', async ({ browser }) => {
  const s = await screen(browser, d.counter, 'owner', { width: 1280, height: 800 });
  try {
    await deliveryTab(s.page);
    for (const size of [{ width: 1280, height: 800 }, { width: 1920, height: 1080 }]) {
      await s.page.setViewportSize(size);
      await expect.poll(() => columns(s.page)).toEqual(['dl-kit', 'dl-rdy', 'dl-road']);
      await attach(s.page, `Board_${size.width}_counter_en`);
    }
    expect(keyOf(o.out).state).toBe('out');
  } finally {
    await s.context.close();
  }
});
