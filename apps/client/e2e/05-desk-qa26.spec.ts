import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { bootGoldenHub, itemId, PEOPLE, tableId, type GoldenDevice, type GoldenHub, type Who } from './golden-fixture';
import * as ui from './helpers/dine-ui';
import { en as EN } from '../src/i18n/en';
import { ur as UR } from '../src/i18n/ur';

// ⚠️ 05 v1.0.91 QA26 desk rows (docs/reviews/00-qa26.md, lead rulings 13 Dec), each replayed on one golden hub at the
// counter (kiosk project; the QA's 1568 × 711 Chrome window):
//   QA26-1  T6 (14 lines, Reshmi Kabab ×6 comped): Split › By items › 2 people lists the comped line "Free", places it by
//           itself, and the hub accepts the split (was: 422 units_missing and nothing on the screen)
//   QA26-4  person 1's "Give change" block never moves person 2's buttons (Exact stays where it was)
//   QA26-10 the split pay panel shows the whole keypad, no inner scrollbar
//   QA26-11 a pay-later token of counter items only reads "Pay later · ready" in To pay
//   QA26-6  the "take over" PIN prompt takes keyboard digits after a tap on its message
// (QA26-7, Close the day keeps "Today so far": `day-close.test.tsx` — a golden hub's day is never all green here.)
// A new step: a test of its own at the end, the hub state built through commands (the Person helper); one shift.
// Fail-first (run each test alone with `-g "open the shift|<row>"` on dfc07568): QA26-1 no "Free" row; QA26-10
// "content 942 in 478"; QA26-11 "being made"; QA26-6 no dot after the tap.

test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);

const QA = { width: 1568, height: 711 };
let g: GoldenHub;
test.beforeAll(async () => {
  if (test.info().project.name !== 'kiosk') return;
  g = await bootGoldenHub();
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'kiosk', 'its own golden hub, at the counter');
});

let seq = 0;
class Person {
  token = '';
  constructor(
    readonly who: Who,
    readonly device: GoldenDevice,
  ) {}
  async signIn(request: APIRequestContext): Promise<this> {
    const r = await request.post(`${g.baseURL}/auth/pin`, { headers: { Authorization: `Bearer ${this.device.token}` }, data: { staff_id: PEOPLE[this.who].staff_id, pin: PEOPLE[this.who].pin, takeover: true } });
    expect(r.status(), await r.text()).toBe(200);
    this.token = ((await r.json()) as { data: { session_token: string } }).data.session_token;
    return this;
  }
  async ok<T = Record<string, unknown>>(request: APIRequestContext, type: string, payload: Record<string, unknown>): Promise<T> {
    seq += 1;
    const kebab = type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    const res = await request.post(`${g.baseURL}/commands/${kebab}`, {
      headers: { Authorization: `Bearer ${this.device.token}`, 'X-Session-Token': this.token },
      // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
      data: { command_id: `qa26-${process.pid}-${seq}`, tenant_id: g.tenant_id, branch_id: g.branch_id, command_type: type, payload, occurred_at: Date.now(), actor_id: PEOPLE[this.who].staff_id, device_id: this.device.device_id },
    });
    const body = (await res.json()) as { data?: { result?: unknown }; error?: unknown };
    expect(res.status(), `${type}: ${JSON.stringify(body.error)}`).toBe(200);
    return (body.data?.result ?? {}) as T;
  }
  async query<T>(request: APIRequestContext, path: string): Promise<T> {
    const res = await request.get(`${g.baseURL}/queries/${path}`, { headers: { Authorization: `Bearer ${this.device.token}`, 'X-Session-Token': this.token } });
    expect(res.status(), await res.text()).toBe(200);
    return ((await res.json()) as { data: T }).data;
  }
}

const deskRow = (page: Page, id: RegExp) => page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: id }) });
async function openOnDesk(page: Page, id: RegExp): Promise<void> {
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
  await expect(deskRow(page, id).first()).toBeVisible({ timeout: 15_000 });
  await deskRow(page, id).first().click();
  await expect(page.locator('.dk-bh .dk-id')).toHaveText(id, { timeout: 15_000 });
  await page.waitForTimeout(700); // DU-14: keys are ignored for 600 ms after a bill opens
}

test('open the shift', async ({ request }) => {
  const sana = await new Person('sana', g.counter1).signIn(request);
  await sana.ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
});

/** QA26 T6: 14 lines; Reshmi Kabab ×6 comped by Imran; the bill asked for */
const T6 = ['Chicken Karahi — Full', 'Seekh Kabab ×6', 'Reshmi Kabab ×6', 'Malai Boti', 'Daal Chana', 'Naan', 'Roghni Naan', 'Raita', 'Salad', 'Soft drink', 'Mineral water', 'Kheer', 'Chai', 'Gulab Jamun ×2'];

test('[05 v1.0.91 QA26-1] T6 with a comped line: By items › 2 people lists it "Free", places it, and the hub splits the bill', async ({ browser, request }) => {
  const owais = await new Person('owais', g.tablet).signIn(request);
  const imran = await new Person('imran', g.imranPhone).signIn(request);
  const opened = await owais.ok<{ seating_id: string }>(request, 'OpenTable', { table_id: tableId('T6'), party_size: 6 });
  const order_id = 'QA26-T6';
  await owais.ok(request, 'SubmitOrder', { order_id, order_type: 'dine_in', table_id: tableId('T6'), seating_id: opened.seating_id, lines: T6.map((n, i) => ({ order_item_id: `${order_id}-L${i}`, item_id: itemId(n), quantity: 1 })) });
  const c = await imran.ok<{ pending?: boolean; alert_id?: string }>(request, 'CompLine', { order_item_id: `${order_id}-L2`, units: 1, reason_code: 'quality' });
  if (c.pending === true) await imran.ok(request, 'AnswerRequest', { alert_id: c.alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin });
  await owais.ok(request, 'RequestBill', { table_id: tableId('T6'), seating_id: opened.seating_id });
  const s = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: QA });
  try {
    await ui.signIn(s.page, PEOPLE.sana.name, PEOPLE.sana.pin);
    await openOnDesk(s.page, /^(Table )?(T)?6$/);
    await s.page.keyboard.press('s');
    const sheet = s.page.locator('.tk-sheet');
    await sheet.locator('.dk-seg button', { hasText: 'By items' }).click();
    const free = sheet.locator('[data-split-free]');
    await expect(free, 'QA26-1: the comped line is listed').toHaveCount(1);
    await expect(free).toContainText('Reshmi Kabab ×6');
    await expect(free).toContainText('Free');
    await expect(free).toContainText('With person 1');
    const picks = sheet.locator('.dk-ln:not([data-split-free])');
    expect(await picks.count(), 'the other 13 lines').toBe(13);
    for (let i = 0; i < 13; i++) await picks.nth(i).locator('button').nth(i % 2).click();
    const split = s.page.waitForResponse((r) => r.url().endsWith('/commands/set-splits'));
    await s.page.locator('[data-split-go]').click();
    const res = await split;
    expect(res.status(), `QA26-1: the hub accepts it — ${await res.text()}`).toBe(200);
    await expect(sheet).toHaveCount(0);
    await expect(s.page.locator('.dk-pay')).toContainText('2 people left', { timeout: 10_000 });
  } finally {
    await s.context.close();
  }
});

/** the pay panel's fit: inner scroll, the keypad's bottom, the space left under the last block */
async function payFit(page: Page): Promise<{ scroll: number; client: number; padBottom: number | null; slack: number; vh: number }> {
  return page.evaluate(() => {
    const b = document.querySelector<HTMLElement>('.dk-pay__b')!;
    const pad = document.querySelector<HTMLElement>('.dk-pay .dk-pad');
    const last = b.lastElementChild as HTMLElement;
    return { scroll: b.scrollHeight, client: b.clientHeight, padBottom: pad === null ? null : pad.getBoundingClientRect().bottom, slack: b.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom, vh: innerHeight };
  });
}
/** 05 v1.0.55 R5-30 on the pay panel: no text under 14 px, no target under 56 px (the size audit of 05-desk-qa5-guard) */
async function sizes(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const host = document.querySelector('.dk-pay')!;
    const seen = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.bottom <= 0 || r.top >= innerHeight) return false;
      for (let e: Element | null = el; e !== null; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0 || e.getAttribute('aria-hidden') === 'true') return false;
      }
      const hit = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)));
      return hit !== null && (hit === el || el.contains(hit) || hit.contains(el));
    };
    const name = (el: Element) => `${el.tagName.toLowerCase()}.${typeof el.className === 'string' ? el.className.split(' ')[0] : ''} "${(el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)}"`;
    for (const el of host.querySelectorAll('*')) {
      const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '');
      if (own && seen(el) && parseFloat(getComputedStyle(el).fontSize) < 14) out.push(`text ${getComputedStyle(el).fontSize} ${name(el)}`);
    }
    for (const el of host.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab]')) {
      if (seen(el) && el.getBoundingClientRect().height < 55.5) out.push(`target ${Math.round(el.getBoundingClientRect().height)} ${name(el)}`);
    }
    return out;
  });
}
async function fits(page: Page, what: string): Promise<void> {
  expect(await sizes(page), `QA26-10 ${what}: R5-30 sizes kept (never fitted by shrinking)`).toEqual([]);
  const f = await payFit(page);
  expect(f.scroll, `QA26-10 ${what}: no inner scrollbar (content ${f.scroll} in ${f.client})`).toBeLessThanOrEqual(f.client + 1);
  expect(f.slack, `QA26-10 ${what}: nothing cut at the bottom`).toBeGreaterThanOrEqual(0);
  if (f.padBottom !== null) expect(f.padBottom, `QA26-10 ${what}: the keypad's last row on screen`).toBeLessThanOrEqual(f.vh);
}

test('[05 v1.0.91 QA26-10, QA26-4] a 2-person split at 1568 × 711 (en, ur): the whole keypad, no inner scrollbar; person 1\'s "Give change" never moves person 2\'s buttons', async ({ browser, request }) => {
  for (const lang of ['en', 'ur'] as const) {
    // each round's screen sign-in takes Sana's command session on the counter: a fresh one per round
    const sana = await new Person('sana', g.counter1).signIn(request);
    const order_id = `QA26-SP-${lang}`;
    const { token } = await sana.ok<{ token: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: ['Chai', 'Lassi — Sweet', 'Kheer'].map((n, i) => ({ order_item_id: `${order_id}-L${i}`, item_id: itemId(n), quantity: 1 })) });
    await sana.ok(request, 'SetSplits', { bill_ref: { order_id }, mode: 'items', splits: [{ split_no: 1, lines: [{ order_item_id: `${order_id}-L0`, units: 1 }, { order_item_id: `${order_id}-L2`, units: 1 }] }, { split_no: 2, lines: [{ order_item_id: `${order_id}-L1`, units: 1 }] }] });
    const s = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: QA, lang });
    try {
      const page = s.page;
      await ui.signIn(page, PEOPLE.sana.name, PEOPLE.sana.pin);
      await openOnDesk(page, new RegExp(`^${token}$`));
      await page.keyboard.press('/');
      const exact = page.locator('.dk-pay .tk-notes button').first();
      await expect(exact).toBeVisible();
      await fits(page, `${lang} cash, person 1`);
      const start = (await exact.boundingBox())!;
      // 12r QA R-54: a refusal of two lines in the slot: the letters are whole, above and below the line
      for (const height of [QA.height, 1080]) {
        await page.setViewportSize({ width: QA.width, height });
        const slot = await page.evaluate((words) => {
          const banner = document.createElement('div');
          banner.className = 'tk-banner tk-banner--danger';
          banner.innerHTML = '<span></span>';
          const span = banner.firstChild as HTMLElement;
          span.textContent = words;
          document.querySelector('.dk-pay [data-msgslot]')!.prepend(banner);
          const cs = getComputedStyle(span);
          const pen = document.createElement('canvas').getContext('2d')!;
          pen.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
          const ink = pen.measureText(words);
          const [box, text] = [banner.getBoundingClientRect(), span.getBoundingClientRect()];
          const [line, pad] = [parseFloat(cs.lineHeight), parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom)];
          return { ink: ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent, line, room: text.height, lines: Math.round((text.height - pad) / line), above: text.top - box.top, below: box.bottom - text.bottom };
        }, Array(lang === 'ur' ? 3 : 4).fill((lang === 'ur' ? UR : EN)['errors.bag_not_checked']).join(' '));
        await test.info().attach(`refusal-${lang}-${height}`, { body: await page.locator('.dk-pay').screenshot(process.env['R38_PIC'] === undefined ? {} : { path: `${process.env['R38_PIC']}/refusal_${lang}_${height}.png` }), contentType: 'image/png' });
        if (height === QA.height) await fits(page, `${lang} refusal`);
        await page.evaluate(() => document.querySelector('.dk-pay [data-msgslot] > .tk-banner')!.remove());
        expect(slot.ink + slot.line, `${lang} ${height}: the letters of two lines are cut`).toBeLessThanOrEqual(slot.room + 1);
        expect(slot.lines).toBe(2);
        expect(Math.min(slot.above, slot.below), `${lang} ${height}: the lines are cut by the banner`).toBeGreaterThanOrEqual(-0.5);
      }
      await page.setViewportSize(QA);
      // person 1 pays Rs 500 cash: the change block shows over the people row
      await page.locator('.dk-pay .tk-notes button', { hasText: '500' }).click();
      await page.keyboard.press('Enter');
      await expect(page.locator('.dk-pay .dk-done__change')).toBeVisible({ timeout: 10_000 });
      await page.keyboard.press('/');
      await expect(exact).toBeVisible();
      await expect(page.locator('.dk-pay .dk-done__change'), 'person 1\'s change still shown').toBeVisible();
      // QA26-4: person 2's buttons sit where person 1's did (the block overlays; it never pushes them; was 528 → 703)
      const p2 = (await exact.boundingBox())!;
      expect(Math.abs(p2.y - start.y), `QA26-4 ${lang}: Exact stays put (${start.y} → ${p2.y})`).toBeLessThanOrEqual(1);
      await fits(page, `${lang} cash, person 2 (change shown)`);
      for (const [i, m] of [[1, 'card'], [2, 'QR']] as const) {
        await page.locator('.dk-pay .dk-method').nth(i).click();
        await fits(page, `${lang} ${m}, person 2`);
      }
    } finally {
      await s.context.close();
    }
  }
});

test('[05 v1.0.91 QA26-11] a pay-later token of counter items only (Chai, Lassi, Kheer) reads "Pay later · ready" in To pay; a kitchen one "being made"', async ({ browser, request }) => {
  const sana = await new Person('sana', g.counter1).signIn(request);
  const order = async (order_id: string, names: string[]) =>
    (await sana.ok<{ token: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: names.map((n, i) => ({ order_item_id: `${order_id}-L${i}`, item_id: itemId(n), quantity: 1 })) })).token;
  const counterOnly = await order('QA26-T14', ['Chai', 'Lassi — Sweet', 'Kheer']);
  const kitchen = await order('QA26-T12', ['Halwa Puri', 'Chai']);
  const s = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: QA });
  try {
    const page = s.page;
    await ui.signIn(page, PEOPLE.sana.name, PEOPLE.sana.pin);
    await page.evaluate(() => (window.location.hash = '#/bills'));
    await expect(deskRow(page, new RegExp(`^${counterOnly}$`))).toContainText('Pay later · ready', { timeout: 15_000 });
    await expect(deskRow(page, new RegExp(`^${counterOnly}$`)), 'QA26-11: never "being made"').not.toContainText('being made');
    await expect(deskRow(page, new RegExp(`^${kitchen}$`))).toContainText('Pay later · being made');
  } finally {
    await s.context.close();
  }
});

test('[05 v1.0.91 QA26-6] sign-in "take over": after a tap on its message the keyboard PIN still signs in', async ({ browser }) => {
  const s = await ui.screenOn(browser, g.baseURL, g.counter2, { viewport: QA });
  try {
    const page = s.page;
    await ui.signIn(page, PEOPLE.sana.name, PEOPLE.sana.pin);
    // the page is loaded again (Sana's session still holds the device); Ali picks his name and types his PIN
    await page.reload();
    await page.locator('.who__t', { hasText: PEOPLE.ali.name }).click();
    for (const d of PEOPLE.ali.pin) await page.keyboard.press(d);
    await page.keyboard.press('Enter');
    const err = page.locator('.pin__err');
    await expect(err).toContainText('Enter your PIN again to take over');
    // the QA's counter: a tap on the message (no button there) drops the focus to the page
    await err.click();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    for (const d of PEOPLE.ali.pin) await page.keyboard.press(d);
    await expect(page.locator('.pin__dots i.f'), 'QA26-6: the keyboard digits reach the pad').toHaveCount(PEOPLE.ali.pin.length);
    await page.keyboard.press('Enter');
    await expect(page.locator('.pin__err')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.locator('.who__t')).toHaveCount(0);
  } finally {
    await s.context.close();
  }
});

// Urdu round (lead, 31 Dec): a large "Customer gave" broke its label into three lines, over the box and the button above
test('a large amount given in cash (en, ur): its label and the amount stand in one line inside the box', async ({ browser, request }) => {
  for (const lang of ['en', 'ur'] as const) {
    const sana = await new Person('sana', g.counter1).signIn(request);
    const order_id = `QA26-GAVE-${lang}`;
    const { token } = await sana.ok<{ token: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: [{ order_item_id: `${order_id}-L0`, item_id: itemId('Chai'), quantity: 1 }] });
    const s = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: QA, lang });
    try {
      await ui.signIn(s.page, PEOPLE.sana.name, PEOPLE.sana.pin);
      await openOnDesk(s.page, new RegExp(`^${token}$`));
      await s.page.keyboard.press('/');
      const given = s.page.locator('.dk-pay .tk-tendered');
      await expect(given).toBeVisible();
      for (const d of '180000') await s.page.keyboard.press(d);
      await expect(given).toContainText('180,000');
      const box = await given.evaluate((b) => {
        const o = b.getBoundingClientRect();
        const rects = (x: Element) => { const r = document.createRange(); r.selectNodeContents(x); return [...r.getClientRects()].filter((q) => q.width > 1); };
        const label = b.children[0]!, all = [...rects(label), ...rects(b.children[1]!)];
        return { inside: all.every((q) => q.left >= o.left + 4 && q.right <= o.right - 4), oneLine: label.getBoundingClientRect().height <= o.height };
      });
      await s.page.locator('.dk-pay').screenshot({ path: test.info().outputPath(`gave-${lang}.png`) });
      expect.soft(box, lang).toEqual({ inside: true, oneLine: true });
    } finally {
      await s.context.close();
    }
  }
});
