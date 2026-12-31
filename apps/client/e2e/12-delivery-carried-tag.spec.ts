import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import type { BranchConfig } from '@pos/events';
import { fixtureMenu, openDay } from '../../hub/test/orders/fixtures';
import { AREAS, d, deliveryFile, deliveryTab, DELIVERY, drawer, keyOf, markIn, outThenBack, Person, placeDelivery, screen } from './12-delivery-shared';

// ⚠️ 12 v1.6 (QA R3-26 re-check REOPENED, owner D-28; pre-pilot item 3, owner 2026-12-22 01:03): a carried delivery's
// tag "D1 · Carried · 21 Dec" — "D1" big, the carry line small under it — on the real kiosk (1568 × 711). QA saw the
// carry line run out of the kitchen card's 62 px number column over "Dropped by the kitchen — no tap for 4 h", stay
// ~20 px and cut on a bag, and big in the drawer head. This file lays every card kind out in a real browser and reads
// the boxes: the carry line is small (≤ 14 px), inside its card and its number column, never over the card's other
// text, never clipped. Screenshots are attached to the test report (carried-tag-*).
// Its OWN delivery hub (deliveryFile). Setup through commands and the hub's day fixture: the deliveries are placed,
// one is fired and left untapped past order_abandon_ms (4 h, 03a §3.3) → Needs a look, two are cooked (the kitchen
// fixture), one goes out and comes back through the board; then the day starts again (openDay, the hub's
// BusinessDayOpened as boot appends it) so every key placed before it is carried ("D1 2026-…"). No timing asserts.
// HOW TO ADD A STEP: append a test below (serial, the same hub). FAIL FIRST: DL_CARRY_FAIL_FIRST=1 marks the layout
// test as expected to fail on the base.
const DL_CARRY_FAIL_FIRST = process.env['DL_CARRY_FAIL_FIRST'] === '1';

deliveryFile('kiosk');

const KIOSK_QA = { width: 1568, height: 711 };
const ids: Record<'kit' | 'drop' | 'ready' | 'back', string> = { kit: '', drop: '', ready: '', back: '' };

type Box = { x: number; y: number; width: number; height: number };
const inside = (a: Box, b: Box) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.width <= b.x + b.width + 0.5 && a.y + a.height <= b.y + b.height + 0.5;

/** the carry line of a card: small, inside the card and its number, never over the card's other text, never clipped */
async function checkCarry(card: Locator, name: string): Promise<void> {
  const tok = card.locator('.tok, .tk-tv__tok').first();
  const carry = tok.locator('.tok-carry');
  await expect(carry, `${name}: the carry line`).toBeVisible();
  await expect(tok, `${name}: the tag text`).toHaveText(/^D\d+ · Carried · \d{1,2} [A-Z][a-z]{2}$/);
  const r = await carry.evaluate((el) => {
    const card = el.closest('.dl-k, .dl-bag, .tk-tv__h, .tk-tv') as HTMLElement;
    const tok = el.closest('.tok, .tk-tv__tok') as HTMLElement;
    const box = (e: Element) => {
      const b = e.getBoundingClientRect();
      return { x: b.x, y: b.y, width: b.width, height: b.height };
    };
    // every text box of the card outside the tag (a text node's own range, so a wide block parent never counts)
    const texts: Array<{ text: string; box: ReturnType<typeof box> }> = [];
    const walk = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
      if (tok.contains(n) || (n.textContent ?? '').trim() === '') continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const b of range.getClientRects()) if (b.width > 0 && b.height > 0) texts.push({ text: (n.textContent ?? '').trim(), box: { x: b.x, y: b.y, width: b.width, height: b.height } });
    }
    const lines: Array<ReturnType<typeof box>> = [];
    const range = document.createRange();
    range.selectNodeContents(el);
    for (const b of range.getClientRects()) if (b.width > 0 && b.height > 0) lines.push({ x: b.x, y: b.y, width: b.width, height: b.height });
    return {
      fontPx: parseFloat(getComputedStyle(el).fontSize),
      carry: box(el),
      lines,
      tok: box(tok),
      card: box(card),
      clipped: el.scrollWidth > el.clientWidth + 1 || tok.scrollWidth > tok.clientWidth + 1,
      texts,
    };
  });
  expect(r.fontPx, `${name}: the carry line is small`).toBeLessThanOrEqual(14);
  expect(r.clipped, `${name}: the carry line is never cut`).toBe(false);
  for (const l of r.lines) {
    expect(inside(l, r.card), `${name}: the carry line ${JSON.stringify(l)} inside its card ${JSON.stringify(r.card)}`).toBe(true);
    expect(inside(l, r.tok), `${name}: the carry line ${JSON.stringify(l)} inside its number ${JSON.stringify(r.tok)}`).toBe(true);
    for (const t of r.texts) {
      const hit = l.x < t.box.x + t.box.width - 0.5 && t.box.x < l.x + l.width - 0.5 && l.y < t.box.y + t.box.height - 0.5 && t.box.y < l.y + l.height - 0.5;
      expect(hit, `${name}: the carry line ${JSON.stringify(l)} over "${t.text}" ${JSON.stringify(t.box)}`).toBe(false);
    }
  }
}

// screenshots ride on the test report (CI artifact / local test-results), never a fixed path on one machine
async function shot(page: Page, name: string, testInfo: TestInfo): Promise<void> {
  await testInfo.attach(`carried-tag-${name}`, { body: await page.screenshot({ fullPage: false }), contentType: 'image/png' });
}

test('[12 v1.6 D-28; QA R3-26 re-check] setup: a kitchen card, a delivery the kitchen dropped, a ready bag and a came-back bag — all carried', async ({ browser, request }) => {
  const cashier = new Person('cashier', d.managerKiosk).open();
  const place = (n: string) => placeDelivery(request, cashier, { phone: `0300777000${n}`, name: `Carry ${n}`, area_id: AREAS.lake.area_id, address: `House ${n}, Street 9` });
  // the dropped one: fired, never tapped, past order_abandon_ms (4 h)
  ids.drop = await place('1');
  await d.ticketFor(keyOf(ids.drop).token_label);
  d.minutes(5 * 60);
  ids.kit = await place('2');
  ids.ready = await place('3');
  ids.back = await place('4');
  await d.ready(ids.ready);
  await d.ready(ids.back);
  const s = await screen(browser, d.counter, 'owner', { width: 1920, height: 1080 });
  try {
    const page = s.page;
    await deliveryTab(page);
    await markIn(page, 'rider');
    await outThenBack(page, ids.back, 'rider', keyOf(ids.back).token_label, 'customer_not_found', false);
  } finally {
    await s.context.close();
  }
  // the day starts again: every key placed before it is carried
  d.minutes(1);
  openDay(d.hub, { menu: { ...fixtureMenu(), delivery: DELIVERY } as BranchConfig });
});

test('[12 v1.6 D-28; QA R3-26 re-check] at 1568 × 711 the carry line is small, inside its card and never over its text — every card kind and the drawer head', async ({ browser }, testInfo) => {
  test.fail(DL_CARRY_FAIL_FIRST, 'QA R3-26 re-check: the carry line overflows / is big on the base (fail first)');
  const s = await screen(browser, d.counter, 'owner', KIOSK_QA);
  try {
    const page = s.page;
    await deliveryTab(page);
    const look = page.locator(`.dl-look .dl-k[data-dropped][data-order="${ids.drop}"]`);
    const kit = page.locator(`.dl-kit .dl-k[data-order="${ids.kit}"], .dl-look .dl-k[data-order="${ids.kit}"]`).first();
    const ready = page.locator(`.dl-bag[data-order="${ids.ready}"]`).first();
    const back = page.locator(`.dl-bag[data-order="${ids.back}"]`).first();
    await expect(look, 'the dropped delivery is in Needs a look').toBeVisible({ timeout: 15_000 });
    // the 1568 kiosk's 308 px ready column: the bags never lie over each other and stay inside the column
    const col = (await page.locator('.dl-rdy').boundingBox())!;
    const rb = (await ready.boundingBox())!;
    const bb = (await back.boundingBox())!;
    const overlap = rb.x < bb.x + bb.width && bb.x < rb.x + rb.width && rb.y < bb.y + bb.height && bb.y < rb.y + rb.height;
    expect(overlap, `the ready bag ${JSON.stringify(rb)} and the came-back bag ${JSON.stringify(bb)} never overlap`).toBe(false);
    for (const b of [rb, bb]) expect(b.x >= col.x && b.x + b.width <= col.x + col.width + 0.5, `a bag ${JSON.stringify(b)} inside the ready column ${JSON.stringify(col)}`).toBe(true);
    await shot(page, 'board', testInfo);
    await checkCarry(look, 'Needs a look');
    await look.scrollIntoViewIfNeeded();
    await kit.scrollIntoViewIfNeeded();
    await checkCarry(kit, 'kitchen card');
    await ready.scrollIntoViewIfNeeded();
    await checkCarry(ready, 'ready bag');
    await back.scrollIntoViewIfNeeded();
    await checkCarry(back, 'came-back bag');
    await expect(back.locator('[data-back-for]'), 'the came-back time is not cut').toBeVisible();
    const em = await back.locator('[data-back-for]').evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= (el.closest('.dl-bag') as HTMLElement).getBoundingClientRect().right + 0.5);
    expect(em, 'the came-back "Back for n min" fits its bag').toBe(true);
    await shot(page, 'bags', testInfo);

    // Find: "Where is my order?" — the found card
    await page.locator('.dl-find input[type="search"]').fill('Carry 2');
    const found = page.locator(`.dl-k[data-found="${ids.kit}"]`);
    await expect(found).toBeVisible();
    await checkCarry(found, 'found card');
    await shot(page, 'found', testInfo);
    await page.locator('.dl-find input[type="search"]').fill('');

    // the drawer head (opened from the kitchen card)
    await kit.click();
    await expect(drawer(page)).toBeVisible();
    const head = drawer(page).locator('.tk-tv__tok').first();
    await expect(head).toBeVisible();
    const f = await head.locator('.tok-carry').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(f, 'the drawer head carry line is small').toBeLessThanOrEqual(14);
    const hb = (await head.boundingBox())!;
    const cb = (await head.locator('.tok-carry').boundingBox())!;
    expect(inside(cb, hb), `the drawer head carry line ${JSON.stringify(cb)} inside its tag ${JSON.stringify(hb)}`).toBe(true);
    await shot(page, 'drawer', testInfo);
  } finally {
    await s.context.close();
  }
});

// ⚠️ 08e QA P9-71: at the desk the chip held the whole name ("D1 · Carried · 21 Dec") and pushed the amount out of the row: Rs
// 13,430 stood as "3,430". The chip is the number with its day small under it; the amount and the bill's name are whole.
for (const lang of ['en', 'ur'] as const)
  for (const width of [1280, 1366])
    test(`[05 v1.0.114 TR-1; QA P9-71] the desk at ${width} (${lang}): a carried delivery's amount is whole in its row, its number whole in the open bill's head`, async ({ browser, request }, testInfo) => {
      const cashier = new Person('cashier', d.managerKiosk).open();
      if (lang === 'en' && width === 1280)
        expect((await cashier.command(request, 'SubmitOrder', { order_id: `BIGORDER_${process.pid}`, order_type: 'delivery', adds_to_order_id: ids.kit, lines: [{ order_item_id: `BIG_${ids.kit.slice(-8)}`, item_id: 'I_NAAN', quantity: 99 }] })).status).toBe(200);
      const s = await screen(browser, d.counter, 'owner', { width, height: 800 }, lang);
      try {
        const page = s.page;
        await page.goto(`${d.baseURL}/staff/?lang=${lang}#/bills`);
        const chips = page.locator('.dk-row .dk-id--day');
        await expect(chips.first()).toBeVisible({ timeout: 20_000 });
        const rows = await page.locator('.dk-row:has(.dk-id--day)').evaluateAll((els) =>
          els.map((row) => {
            const r = row.getBoundingClientRect();
            const m = row.querySelector('.dk-row__r .money')!;
            const b = m.getBoundingClientRect();
            const chip = row.querySelector('.dk-id')!;
            return { text: m.textContent, inside: b.left >= r.left && b.right <= r.right, cut: m.scrollWidth > m.clientWidth + 1 && getComputedStyle(m).display !== 'inline', chip: chip.textContent, chipCut: chip.scrollWidth > chip.clientWidth + 1 };
          }),
        );
        await testInfo.attach(`desk-${lang}-${width}`, { body: await page.screenshot({ path: testInfo.outputPath(`desk-${lang}-${width}.png`) }), contentType: 'image/png' });
        expect(rows.length).toBeGreaterThanOrEqual(1);
        for (const r of rows) expect(r, JSON.stringify(r)).toMatchObject({ inside: true, cut: false, chipCut: false });
        await page.locator('.dk-row:has(.dk-id--day)').last().click();
        const head = page.locator('.dk-bh');
        await expect(head.locator('.dk-id--day')).toBeVisible();
        const h = await head.evaluate((el) => {
          const col = el.closest('.dk-bill')!.getBoundingClientRect();
          return [...el.querySelectorAll('.dk-id, h1')].map((x) => {
            const b = x.getBoundingClientRect();
            return { inside: b.left >= col.left && b.right <= col.right, cut: x.scrollWidth > x.clientWidth + 1 };
          });
        });
        await page.screenshot({ path: testInfo.outputPath(`desk-bill-${lang}-${width}.png`) });
        for (const x of h) expect(x).toEqual({ inside: true, cut: false });
      } finally {
        await s.context.close();
      }
    });
