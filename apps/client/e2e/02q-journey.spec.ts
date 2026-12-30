import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { SnapshotTableQrSchema, type EventDraft } from '@pos/events';
import { startGuestDoor } from '../../hub/src/guest';
import { floorOf, tableId } from './02-dine-fixture';
import { bilal, g, goldenService, minutes, payAtHub, sana, screens, tickets, tileOf } from './02-golden-service-shared';
import * as ui from './helpers/dine-ui';

// 02q §10 T-19: the whole evening of a table that orders from its phones: two phones (English and Urdu), Bilal's tablet,
// the kitchen screens and the Pass of the golden service's hub (02-golden-service-shared.ts), with the real guest door on a
// port of its own. Each test takes its own table.

const CODES: Record<string, string> = { T1: 'AAAAAAAAAAA1', T2: 'AAAAAAAAAAA2' };
let door = '';
let server: Awaited<ReturnType<typeof startGuestDoor>> = null;
let ticking: ReturnType<typeof setInterval> | undefined;
let phones: BrowserContext[] = [];

goldenService({
  menu: (m) => ({ ...m, table_qr: SnapshotTableQrSchema.parse({ enabled: true, shortcuts: [{ shortcut_id: 'water', kind: 'call', name_en: 'Water', name_ur: 'پانی', icon: '' }], note_chips: [{ chip_id: 'mild', en: 'Less spicy', ur: 'کم مرچ', allergy: false }] }) }),
});
test.beforeAll(async ({ request }, info) => {
  void request;
  if (info.project.name !== 'tablet-landscape') return;
  g.hub.deps.writer.run((tx) =>
    void tx.append(Object.entries(CODES).map(([t, code]) => ({ stream_type: 'table', stream_id: tableId(t), event_type: 'TableQrCodeSet', schema_version: 1, payload: { table_id: tableId(t), code, by_staff_id: 'S_IMRAN' }, occurred_at: tx.clock.branchNow(), actor_id: 'S_IMRAN', device_id: 'hub-admin' }) as unknown as EventDraft)),
  );
  const port = 20_000 + (process.pid % 20_000);
  g.hub.deps.ownIPv4 = ['127.0.0.1'];
  g.hub.deps.config.guest = { enabled: true, address: '127.0.0.1', port };
  server = await startGuestDoor(g.hub.app, g.hub.deps);
  expect(server, 'the guest door is open').not.toBeNull();
  door = `http://127.0.0.1:${port}`;
  // five seconds to take an order back are five real seconds: the hub's clock goes with them
  ticking = setInterval(() => g.hub.clock.advance(250), 250);
});
test.afterAll(async () => {
  clearInterval(ticking);
  for (const c of phones) await c.close().catch(() => undefined);
  phones = [];
});

async function scan(browser: Browser, table: string, locale: 'en-US' | 'ur-PK'): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale });
  phones.push(context);
  const page = await context.newPage();
  await page.goto(`${door}/q/${CODES[table]}`);
  return page;
}
/** names stand between marks that keep left and right apart */
const plain = (s: string): RegExp => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ \\u2066-\\u2069]+')}[\\u2066-\\u2069]*$`);
/** design C put on the open page (its looks only): the words that lie on a photo or its +, and the words broken in two */
const wrongInPlain = (page: Page, dir: 'ltr' | 'rtl', rows: '.gq__card' | '.gq__line') => page.evaluate(([dir, rows]) => {
  const root = document.querySelector<HTMLElement>('.gq')!;
  const was = root.getAttribute('dir');
  root.classList.add('gq--plain');
  root.setAttribute('dir', dir!);
  /** what is seen of it: a box may hide what does not fit */
  const seen = (e: Element, q: { left: number; right: number; top: number; bottom: number }): typeof q => {
    const c = e.getBoundingClientRect();
    const r = getComputedStyle(e).overflowX !== 'hidden' ? q : { left: Math.max(q.left, c.left), right: Math.min(q.right, c.right), top: Math.max(q.top, c.top), bottom: Math.min(q.bottom, c.bottom) };
    return e.matches('.gq__card, .gq__line') ? r : seen(e.parentElement!, r);
  };
  const wrong: string[] = [];
  const made: Element[] = [];
  const marked: Element[] = [];
  for (const row of document.querySelectorAll(rows!)) {
    if (rows === '.gq__card' && !row.classList.contains('gq__card--photo')) {
      row.classList.add('gq__card--photo');
      marked.push(row);
    }
    if (row.querySelector('img') === null) made.push(row.insertAdjacentElement('afterbegin', document.createElement('img'))!);
    if (rows === '.gq__card' && row.querySelector('.gq__about') === null) {
      const about = document.createElement('span');
      about.className = 'gq__about';
      about.textContent = 'Chicken on the bone in tomato, ginger and green chilli';
      made.push(row.querySelector('h3')!.insertAdjacentElement('afterend', about)!);
    }
    const things = [...row.querySelectorAll('img, .gq__plus, .gq__count')].map((x) => x.getBoundingClientRect()).filter((r) => r.width > 0);
    for (const box of row.querySelectorAll('h3, .gq__about, .gq__serves, .gq__buy > span, .gq__line > div:not(.gq__count)')) {
      const texts = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) for (const w of texts.currentNode.textContent!.matchAll(/[\p{L}\p{N},.]+/gu)) {
        const r = document.createRange();
        r.setStart(texts.currentNode, w.index);
        r.setEnd(texts.currentNode, w.index + w[0].length);
        const at = [...r.getClientRects()].map((q) => seen(texts.currentNode.parentElement!, q)).filter((q) => q.right - q.left > 1 && q.bottom - q.top > 1);
        if (new Set(at.map((q) => Math.round(q.top))).size > 1) wrong.push(`broken: ${w[0]}`);
        if (at.some((q) => things.some((t) => q.left < t.right - 1 && q.right > t.left + 1 && q.top < t.bottom - 1 && q.bottom > t.top + 1))) wrong.push(`covered: ${w[0]}`);
      }
    }
  }
  const wide = document.documentElement.scrollWidth - window.innerWidth;
  if (wide > 0) wrong.push(`slides sideways: ${wide}`);
  made.forEach((x) => x.remove());
  marked.forEach((x) => x.classList.remove('gq__card--photo'));
  root.classList.remove('gq--plain');
  if (was === null) root.removeAttribute('dir'); else root.setAttribute('dir', was);
  return wrong;
}, [dir, rows]);
const tap = (page: Page, name: string | RegExp) => page.getByRole('button', { name: typeof name === 'string' ? plain(name) : name }).first().click();
const plus = (page: Page, dish: string) => page.locator('.gq__card', { has: page.getByRole('heading', { name: dish, exact: true }) }).locator('.gq__plus').click();

test('[02q T-19] two phones, one order, the kitchen, the waiter, the bill, Paid', async ({ browser, request }) => {
  const ali = await scan(browser, 'T1', 'en-US');
  await ali.getByLabel('Your name').fill('Ali');
  await tap(ali, 'Open the menu');
  const sara = await scan(browser, 'T1', 'en-US');
  await sara.getByLabel('Your name').fill('Sara');
  await tap(sara, 'Open the menu');
  await expect(sara.getByText(/Ali.? is choosing here/)).toBeVisible();
  await tap(sara, 'Yes, together');
  await tap(sara, 'اردو');
  await expect(sara.locator('html')).toHaveAttribute('dir', 'rtl');

  // each phone sees what the other one takes
  await plus(ali, 'Chicken Karahi — Half');
  await plus(sara, 'Garlic Naan');
  for (const p of [ali, sara]) await expect(p.getByRole('button', { name: /\(2\)/ })).toBeVisible();
  const map = async () => tileOf(request, bilal, 'T1');
  expect((await map()).state).toBe('FREE');

  // sent from the phone; the table is Bilal's, whose part of the hall it is
  const mark = g.mark();
  await tap(ali, /^Our order/);
  await expect(ali.getByText(/added by .?Sara/)).toBeVisible();
  // QA P5-8: somebody else's tap moves no button; QA P5-7: two lines never run into one block
  await tap(sara, /\(2\)/);
  const lines = ali.locator('.gq__line');
  await ali.setViewportSize({ width: 280, height: 640 }); // as narrow as beside a photo
  const heights = () => lines.locator('> div:first-of-type').evaluateAll((l) => l.map((x) => x.getBoundingClientRect().height));
  const before = await heights();
  await sara.locator('.gq__line').first().locator('.gq__count button').last().click();
  await expect(ali.getByText(/changed by .?Sara/)).toBeVisible();
  expect(await heights()).toEqual(before);
  // too narrow for both names: the last one who touched it, whole, and nothing of the other
  const by = () => lines.first().locator('.gq__by').evaluate((x) => { const box = x.getBoundingClientRect(); return [...x.children].filter((c) => { const r = c.getBoundingClientRect(); return r.top < box.bottom - 1 && r.bottom > box.top + 1 && c.scrollWidth <= c.clientWidth; }).map((c) => c.textContent!.replace(/[\u2066-\u2069\u00a0·]/g, '')); });
  expect(await by()).toEqual(['changed by Sara']);
  await ali.setViewportSize({ width: 560, height: 844 });
  expect(await by()).toEqual(['added by Ali', 'changed by Sara']);
  await ali.setViewportSize({ width: 280, height: 640 });
  await sara.locator('.gq__line').first().locator('.gq__count button').first().click();
  await expect(lines.first().locator('output')).toHaveText('1');
  // QA P5-35: a dish tapped away keeps its whole height: the next tap at that place adds nothing of the dish below
  await ali.setViewportSize({ width: 390, height: 844 });
  const tall = await lines.first().evaluate((x) => x.getBoundingClientRect().height);
  const minus = (await lines.first().locator('.gq__count button').first().boundingBox())!;
  const again = () => ali.mouse.click(minus.x + minus.width / 2, minus.y + minus.height / 2);
  await again();
  await expect(lines.first()).toContainText('Removed');
  expect(await lines.first().evaluate((x) => x.getBoundingClientRect().height)).toBe(tall);
  await again();
  await ali.waitForTimeout(300);
  await again();
  await expect(lines).toHaveCount(1, { timeout: 5000 });
  await expect(lines.first().locator('output')).toHaveText('1');
  await tap(ali, /^Menu/);
  await plus(ali, 'Chicken Karahi — Half');
  await tap(ali, /^Our order/);
  await expect(lines).toHaveCount(2);
  expect(await lines.nth(1).evaluate((x) => getComputedStyle(x).borderTopWidth)).toBe('2px');
  await tap(ali, 'Send to kitchen');
  // QA P6-18: the last line of the warning stands above "Yes", not under it
  expect(await ali.evaluate(() => {
    const words = document.querySelector('[role="dialog"] .gq__answers')!;
    return words.getBoundingClientRect().top - words.previousElementSibling!.getBoundingClientRect().bottom;
  })).toBeGreaterThanOrEqual(0);
  // QA P5-27: thirteen dishes: the total and the button stay on the screen, the dishes scroll between them
  await ali.setViewportSize({ width: 320, height: 640 });
  const thirteen = (list: string) => ali.evaluate((q) => { const ul = document.querySelector(q)!; for (let i = 0; i < 11; i += 1) ul.append(ul.firstElementChild!.cloneNode(true)); }, list);
  await thirteen('[role="dialog"] ul');
  await expect(ali.getByRole('button', { name: 'Yes, send it' })).toBeInViewport({ ratio: 1 });
  await expect(ali.locator('[role="dialog"] .gq__totals')).toBeInViewport({ ratio: 1 });
  // QA P6-15: the second tap of a double tap on "Yes", here or on the other phone, does not take the order back: "Stop"
  // takes a tap only after its first second
  for (const phone of [ali, sara]) await phone.evaluate(() => {
    const taps: boolean[] = [];
    Object.assign(window, { stopTakesTap: taps });
    const look = new MutationObserver(() => {
      const stop = document.querySelector('.gq__mind button');
      if (stop === null) return;
      look.disconnect();
      const hit = () => { const r = stop.getBoundingClientRect(); return stop.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); };
      taps.push(hit());
      setTimeout(() => taps.push(hit()), 2000);
    });
    look.observe(document.body, { childList: true, subtree: true });
  });
  await tap(ali, 'Yes, send it');
  await expect(ali.locator('.gq__going')).toBeVisible();
  for (const phone of [ali, sara]) await expect.poll(() => phone.evaluate(() => (window as unknown as { stopTakesTap: boolean[] }).stopTakesTap)).toEqual([false, true]);
  await ali.evaluate(() => window.scrollTo(0, 0));
  await thirteen('.gq__going ul');
  await expect(ali.getByRole('button', { name: 'Stop, take it back' })).toBeInViewport({ ratio: 1 });
  // QA P6-3: in design C it is a white button on the dark page
  const strip = await ali.getByRole('button', { name: 'Stop, take it back' }).evaluate((x) => {
    const root = document.querySelector('.gq')!;
    root.classList.add('gq--plain');
    const of = (e: Element) => { const c = getComputedStyle(e); return [c.backgroundColor, c.color]; };
    const out = [of(x), of(x.closest('.gq__mind')!)];
    root.classList.remove('gq--plain');
    return out;
  });
  expect(strip).toEqual([['rgb(255, 255, 255)', 'rgb(29, 11, 8)'], ['rgb(29, 11, 8)', 'rgb(255, 255, 255)']]);
  expect(await ali.locator('.gq__run').evaluate((x) => x.getBoundingClientRect().height)).toBe(7);
  await ali.setViewportSize({ width: 390, height: 844 });
  await expect(sara.getByText('کچن', { exact: false }).first()).toBeVisible();
  await expect.poll(async () => (await map()).state, { timeout: 15_000 }).toBe('ORDERED');
  await expect(ali.getByText('Order received')).toBeVisible();
  await expect.poll(() => tickets(mark, 'karahi').length).toBeGreaterThan(0); // the printer comes a moment after the word on the phone
  expect(tickets(mark, 'karahi')).toHaveLength(1);
  const t1 = screens['tablet1']!.page;
  await ui.openTable(t1, 'T1', floorOf('T1'));
  await expect(ui.sheet(t1)).toContainText('Your table');
  await expect(ui.sheet(t1)).toContainText('QR · Ali');

  // the kitchen cooks, the Pass has it ready, Bilal serves: the phones say so
  await ui.cook(screens['kds:karahi']!.page, 'T1', 'Chicken Karahi');
  for (let i = 0; i < 18; i += 1) await minutes(1);
  await ui.cook(screens['kds:tandoor']!.page, 'T1', 'Garlic Naan');
  await tap(ali, 'Our table');
  await expect(ali.getByText('Ready', { exact: true }).first()).toBeVisible();

  // water, seen by the waiter; the bill, asked for from the phone, paid at the counter
  await tap(ali, /^Water/);
  await expect(ali.getByText(/Called at/)).toBeVisible();
  // QA P5-21: beside the answer the button's word stays whole, also where there is little room
  await ali.setViewportSize({ width: 200, height: 640 });
  expect(await ali.locator('.gq__calls:not(.gq__calls--top) button bdi').first().evaluate((x) => x.getClientRects().length)).toBe(1);
  await ali.setViewportSize({ width: 390, height: 844 });
  await tap(ali, /See the bill|^Bill/);
  await expect(ali.getByRole('dialog', { name: 'Bill' })).toContainText('Garlic Naan');
  await expect(ali.getByRole('dialog', { name: 'Bill' })).toContainText('Rs 1,913'); // 1,450 + 120, service 5%, tax 16%
  await ali.getByRole('group', { name: 'Ask for the bill' }).getByRole('button', { name: /^Cash/ }).click();
  await expect(ali.getByText(/The bill is asked for: .?Cash/).first()).toBeVisible();
  await payAtHub(request, sana, 'T1');
  await expect(ali.getByText(/Paid\. Thank you|The bill is paid/).first()).toBeVisible({ timeout: 15_000 });
});

test('[02q T-19, S-3] the Wi-Fi goes while an order is sent: it goes once, and the phone finds out by itself', async ({ browser, request }) => {
  const ali = await scan(browser, 'T2', 'en-US');
  // QA P5-20: on a small phone too the guest sees that name and number can be skipped
  await tap(ali, 'اردو');
  await ali.setViewportSize({ width: 320, height: 640 });
  const urdu = await ali.getByText('دونوں چھوڑ سکتے ہیں').boundingBox();
  expect(urdu!.y + urdu!.height).toBeLessThanOrEqual((await ali.locator('.gq__go--foot').boundingBox())!.y);
  await tap(ali, 'English');
  const foot = await ali.getByRole('button', { name: 'Open the menu' }).boundingBox();
  const skip = await ali.getByText('You can skip both').boundingBox();
  expect(skip!.y + skip!.height).toBeLessThanOrEqual(foot!.y);
  await ali.setViewportSize({ width: 390, height: 844 });
  await tap(ali, 'Open the menu');
  // QA P5-1: a tapped category is the marked one, also the last and short one; by hand the marks go on as before
  const cats = ali.locator('.gq__cats button');
  const marked = ali.locator('.gq__cats [aria-current]');
  for (const n of [2, (await cats.count()) - 1, 1]) {
    const name = await cats.nth(n).innerText();
    await cats.nth(n).click();
    await ali.waitForTimeout(1200); // the page glides there
    await expect(marked).toHaveText(name);
  }
  // nothing of the category before stands under the bar
  expect(await ali.evaluate(() => Math.abs(Math.round(document.querySelectorAll('.gq__menu section')[1]!.getBoundingClientRect().top - document.querySelector('.gq__cats')!.getBoundingClientRect().bottom)))).toBe(0);
  await ali.evaluate(() => { window.dispatchEvent(new Event('touchmove')); window.scrollTo(0, 0); });
  await expect(marked).toHaveText(await cats.first().innerText());
  // QA P5-28: the phone's Back closes the dish, and the menu stands where it stood
  await ali.evaluate(() => window.scrollTo(0, 300));
  await ali.waitForTimeout(300);
  const stood = await ali.evaluate(() => window.scrollY);
  await ali.locator('.gq__open').nth(3).click();
  await expect(ali.getByRole('dialog')).toBeVisible();
  await ali.goBack();
  await expect(ali.getByRole('dialog')).toHaveCount(0);
  await expect(cats.first()).toBeVisible();
  expect(await ali.evaluate(() => window.scrollY)).toBe(stood);
  // QA P5-25: letters at 200 % leave half the width: a price is never a column of digits, nothing slides sideways
  await ali.setViewportSize({ width: 160, height: 320 });
  await ali.evaluate(() => document.querySelectorAll('.gq__card').forEach((c) => c.classList.add('gq__card--photo')));
  const broken = await ali.evaluate(() => [...document.querySelectorAll('.gq__buy > span')].filter((x) => {
    const r = document.createRange();
    r.selectNodeContents(x);
    return new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size > x.textContent!.trim().split(/\s+/).length;
  }).map((x) => x.textContent));
  expect(broken).toEqual([]);
  expect(await ali.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await ali.setViewportSize({ width: 390, height: 844 });
  await plus(ali, 'Malai Boti');
  // the same phone's page once more, to look at: its size and direction change under the hand of the test
  const again = await ali.context().newPage();
  await again.goto(ali.url());
  await expect(again.locator('.gq__card').first()).toBeVisible();
  // QA P6-1, P6-2: design C: no word on a plate or its +, none broken in two, in Urdu and with letters at 200 % too
  for (const width of [390, 320, 195, 180]) for (const dir of ['ltr', 'rtl'] as const) {
    await again.setViewportSize({ width, height: 640 });
    expect(await wrongInPlain(again, dir, '.gq__card'), `cards, ${width} ${dir}`).toEqual([]);
  }
  await tap(again, /^Our order/);
  // QA P6-5: a long name is cut at its end, the word beside it stays
  await again.setViewportSize({ width: 360, height: 740 });
  const cut = await again.locator('.gq__by').first().evaluate((x) => {
    const name = x.querySelector('bdi');
    if (name === null) return null;
    const was = [name.textContent, x.closest('.gq')!.getAttribute('dir')];
    name.textContent = 'Muhammad Hamza Abdul Rehman Chaudhry the Third';
    x.closest('.gq')!.setAttribute('dir', 'rtl');
    const word = document.createRange();
    word.selectNode([...name.parentElement!.childNodes].find((n) => n !== name && n.textContent!.trim() !== '')!);
    const [w, box, n] = [word.getBoundingClientRect(), x.getBoundingClientRect(), name.getBoundingClientRect()];
    const out = { cut: name.scrollWidth > name.clientWidth, from: getComputedStyle(name).direction, word: w.width > 10 && w.left >= box.left - 1 && w.right <= box.right + 1 && (w.right <= n.left + 1 || w.left >= n.right - 1) };
    name.textContent = was[0]!;
    if (was[1] === null) x.closest('.gq')!.removeAttribute('dir'); else x.closest('.gq')!.setAttribute('dir', was[1]!);
    return out;
  });
  expect(cut).toEqual({ cut: true, from: 'ltr', word: true });
  for (const width of [390, 320, 305, 195, 180]) for (const dir of ['ltr', 'rtl'] as const) {
    await again.setViewportSize({ width, height: 640 });
    // QA P6-11: a short name is whole on a small phone
    if (width > 200) expect(await again.evaluate((dir) => {
      const root = document.querySelector('.gq')!;
      const [name, was] = [root.querySelector('.gq__by bdi')!, root.getAttribute('dir')];
      const word = name.textContent;
      root.classList.add('gq--plain');
      root.setAttribute('dir', dir);
      name.textContent = 'Ammi';
      const img = document.createElement('img');
      name.closest('.gq__line')!.prepend(img);
      const whole = name.scrollWidth <= name.clientWidth;
      img.remove();
      name.textContent = word;
      root.classList.remove('gq--plain');
      if (was === null) root.removeAttribute('dir'); else root.setAttribute('dir', was);
      return whole;
    }, dir), `Ammi, ${width} ${dir}`).toBe(true);
    expect(await wrongInPlain(again, dir, '.gq__line'), `our order, ${width} ${dir}`).toEqual([]);
  }
  await again.close();
  await tap(ali, /^Our order/);
  const mark = g.mark();
  // QA P5-22: a double tap opens the popup and answers nothing in it
  await ali.setViewportSize({ width: 320, height: 640 });
  await ali.getByRole('button', { name: 'Send to kitchen' }).click();
  const yes = (await ali.getByRole('button', { name: 'Yes, send it' }).boundingBox())!;
  await ali.mouse.click(yes.x + yes.width / 2, yes.y + yes.height / 2);
  await ali.waitForTimeout(700);
  await expect(ali.getByRole('button', { name: 'Yes, send it' })).toBeVisible();
  // QA P6-15: a line that comes while the popup is open moves no button
  const stays = await ali.getByRole('dialog').evaluate((x) => {
    const at = () => [...x.querySelectorAll('button')].slice(-2).map((b) => Math.round(b.getBoundingClientRect().top));
    const [before, made] = [at(), document.createElement('p')];
    made.textContent = 'Muhammad Hamza Abdul Rehman is still choosing. '.repeat(3);
    x.querySelector('h2')!.after(made);
    const after = at();
    made.remove();
    return { before, after, seen: x.querySelectorAll('button')[x.querySelectorAll('button').length - 1]!.getBoundingClientRect().bottom <= window.innerHeight };
  });
  expect(stays.after).toEqual(stays.before);
  expect(stays.seen).toBe(true);
  await tap(ali, 'Go back');
  await ali.setViewportSize({ width: 390, height: 844 });
  await tap(ali, 'Send to kitchen');
  // the hub hears "yes"; its answer and the line are lost
  await ali.route('**/g/v1/send', async (route) => {
    await route.fetch();
    await ali.context().setOffline(true);
    server!.server.closeAllConnections();
    await route.abort();
  }, { times: 1 });
  await tap(ali, 'Yes, send it');
  await expect(ali.getByText('We do not know yet if it went', { exact: false }).or(ali.getByText('Reconnecting…')).first()).toBeVisible();
  await expect.poll(async () => (await tileOf(request, bilal, 'T2')).state, { timeout: 15_000 }).toBe('ORDERED');
  // QA P5-29: it is said wherever the guest stands, and lies over the page
  await expect(ali.getByText('Reconnecting…')).toBeVisible();
  expect(await ali.getByText('Reconnecting…').evaluate((x) => getComputedStyle(x.closest('.gq__lost') ?? x).position)).toBe('fixed');
  await ali.context().setOffline(false);
  await expect(ali.getByText('Order received')).toBeVisible({ timeout: 20_000 });
  await tap(ali, 'Our table');
  await expect(ali.getByText('Malai Boti').first()).toBeVisible();
  expect(tickets(mark, 'bbq')).toHaveLength(1);
  expect(Object.values(g.state().orders).filter((o) => o.table_id === tableId('T2'))).toHaveLength(1);
});
