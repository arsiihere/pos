import { expect, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

export interface Screen { context: BrowserContext; page: Page }

/** a browser screen on a paired device (the pairing keys the hub's pair page writes), the app in English (`o.lang`: ⚠️ 02b v1.0.62 DN-B83, the layout gate's Urdu) */
export async function screenOn(browser: Browser, baseURL: string, device: { token: string; device_id: string; device_type: string }, o: { viewport?: { width: number; height: number }; path?: string; beforeLoad?: (context: BrowserContext) => Promise<void>; lang?: 'en' | 'ur' } = {}): Promise<Screen> {
  const context = await browser.newContext({ viewport: o.viewport ?? { width: 1280, height: 800 } });
  // ⚠️ QA19-33: a network helper (helpers/net.ts) is installed before the first page loads
  await o.beforeLoad?.(context);
  const page = await context.newPage();
  await page.goto(`${baseURL}/staff/?lang=en`);
  await page.evaluate(
    (keys) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('pos-device', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('device');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('device', 'readwrite');
          for (const [k, v] of Object.entries(keys)) tx.objectStore('device').put(v, k);
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    { token: device.token, device_id: device.device_id, device_type: device.device_type },
  );
  await page.goto(`${baseURL}${o.path ?? '/staff/'}?lang=${o.lang ?? 'en'}`);
  return { context, page };
}

/** name tile (not on a phone), PIN, Sign in */
export async function signIn(page: Page, name: string, pin: string, phone = false): Promise<string> {
  const pad = page.locator('.pin__keys');
  if (!phone) await page.locator('.who__t', { hasText: name }).click();
  const answer = page.waitForResponse((r) => r.url().endsWith('/auth/pin') && r.status() === 200);
  for (const digit of pin) await pad.locator('.btn', { hasText: new RegExp(`^${digit}$`) }).click();
  await pad.locator('.btn--primary').click();
  const token = ((await (await answer).json()) as { data: { session_token: string } }).data.session_token;
  await expect(pad).toHaveCount(0);
  return token;
}

/** lane-05 flaky-01: the sign-in's own landing done — after the PIN is taken the page reads the hub's session, clock and
 *  config, goes to its landing screen, then reads the roster. A hash set before that landing is undone by it (CI:
 *  QA25-11 "the desk rail never showed in 15 s"; QA7-27c the phone's request card found on #/approve, then the landing
 *  moved it to #/takeaway and the next action waited out the test; slower reads under load make it likelier). Call before the PIN is entered; await before the test goes on to a screen. */
export function untilSignInLanded(page: Page): Promise<unknown> {
  let pinTaken = false;
  const seen = (r: import('@playwright/test').Response) => {
    if (r.url().endsWith('/auth/pin') && r.status() === 200) {
      pinTaken = true;
      page.off('response', seen);
    }
  };
  page.on('response', seen);
  return page.waitForResponse((r) => pinTaken && r.url().includes('/queries/staff-roster'));
}
/** signIn, then the sign-in's landing done (`untilSignInLanded`) */
export async function signInLanded(page: Page, name: string, pin: string, phone = false): Promise<string> {
  const landed = untilSignInLanded(page);
  const token = await signIn(page, name, pin, phone);
  await landed;
  return token;
}

export const sheet = (page: Page) => page.locator('section.tv[role="dialog"]');
const dlg = (page: Page) => page.locator('.dlg[role="dialog"]');

/** the floor map, the table's tile, its sheet */
export async function openTable(page: Page, table: string, floor_id: string): Promise<void> {
  if (!/#\/tables/.test(page.url()) || !page.url().includes(floor_id)) await page.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floor_id);
  // the table's sheet already open (after Mark served the sheet stays): use it; the 02a-DINE floor's tiles sit under it
  const open = sheet(page);
  if (await open.isVisible()) {
    // a sheet still closing (a dismiss just before) can be gone by the read: then it is closed, open the table from its tile
    // (lane-05/ci-speed-2: the read waited 15 s on a sheet that had gone)
    const label = await open.getAttribute('aria-label', { timeout: 2_000 }).catch(() => null);
    // this table's sheet: keep it only if it stays — one closing after a dismiss (Escape) just before still reads this
    // table's name, then goes, and the Add slot never shows (lane-05/ci-speed-2: golden 29 waited 15 s on it)
    if (label !== null && new RegExp(`(^|\\+ )${table}( \\+|\\s·|$)`).test(label)) {
      const gone = await expect(open).toHaveCount(0, { timeout: 1_000 }).then(() => true, () => false);
      if (!gone) return;
    }
    // another table's sheet (route-based, #/tables/<id>): back to the floor's route closes it
    else if (label !== null) await page.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floor_id);
    await expect(open).toHaveCount(0);
  }
  await page.getByRole('button', { name: new RegExp(`^(\\S+ \\+ )?${table}( \\+ \\S+)?(,|$)`) }).filter({ visible: true }).first().click();
  await expect(sheet(page)).toBeVisible();
}

/**
 * the table's sheet: a free table's seat sheet (⚠️ 02a v1.1.14 DN-6: the guests, "Start order · n guests" — nothing is
 * booked until the first Send, which opens the table), else the Add slot (⚠️ 02a v1.1.15 DN-22: the order screen)
 */
export async function startRound(page: Page, guests = 2): Promise<void> {
  const seat = sheet(page).locator('[data-seat-sheet]');
  if ((await seat.count()) > 0) {
    await seat.locator('.dn-guests').getByRole('button', { name: String(guests), exact: true }).click();
    await seat.getByRole('button', { name: `Start order · ${guests} guests` }).click();
  } else await sheet(page).locator('[data-slot="add"] .dn-slot__main, button[data-slot="add"]').first().click(); // ⚠️ 02a v1.1.15 DN-22 (#113): the Add slot
  await expect(page).toHaveURL(/#\/order\/dine_in\//);
}

/** a free table's seat sheet: Seat now, order later (⚠️ 02a v1.1.14 DN-6: OpenTable with the guests, no order) */
export async function seatOnly(page: Page, guests = 2): Promise<void> {
  const seat = sheet(page).locator('[data-seat-sheet]');
  await seat.locator('.dn-guests').getByRole('button', { name: String(guests), exact: true }).click();
  await seat.getByRole('button', { name: 'Seat now, order later' }).click();
  await expect(page).toHaveURL(/#\/tables(\?|$)/);
}

/** search the menu, tap the item; on its sheet pick the options, the quantity, the kitchen note; Add to order */
export async function addItem(page: Page, name: string, qty = 1, o: { options?: string[]; note?: string } = {}): Promise<void> {
  await page.getByPlaceholder('Search the menu').fill(name);
  const tile = page.getByRole('button', { name, exact: true }).first();
  await tile.click();
  const d = dlg(page);
  const opened = await d.waitFor({ state: 'visible', timeout: 1_500 }).then(() => true, () => false);
  if (opened) {
    for (const opt of o.options ?? []) await d.getByRole('button', { name: new RegExp(`^${opt}`) }).click();
    for (let i = 1; i < qty; i += 1) await d.getByRole('button', { name: 'One more' }).click();
    if (o.note !== undefined) {
      await d.getByRole('button', { name: 'Kitchen note' }).click();
      await page.locator('textarea').last().fill(o.note);
      await page.getByRole('button', { name: 'Save note' }).click();
    }
    await d.getByRole('button', { name: /^Add to order/ }).click();
    await expect(d).toHaveCount(0);
  } else {
    // a plain item: each tap of its tile adds one
    for (let i = 1; i < qty; i += 1) await tile.click();
    await expect(tile.getByLabel(`${qty} in order`)).toBeVisible();
  }
  await page.getByPlaceholder('Search the menu').fill('');
}

/** Send to kitchen (or Hold the round), then close the sent card */
export async function send(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^(Send to kitchen|Send)/ }).first().click();
  const done = page.getByRole('button', { name: /^Done$/ });
  await done.first().click({ timeout: 10_000 }).catch(() => undefined);
}
/** Hold: a round on an open bill is held on the hub (02b v1.0.38 S6b), not sent to the kitchen */
export async function hold(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Hold/ }).first().click();
  await page.waitForTimeout(800);
}
/** a weighed item added with "Weigh later" (02b §3.6) */
export async function addWeighLater(page: Page, name: string): Promise<void> {
  await page.getByPlaceholder('Search the menu').fill(name);
  await page.getByRole('button', { name, exact: true }).first().click();
  const d = dlg(page);
  await d.getByRole('button', { name: 'Weigh later' }).click();
  await d.getByRole('button', { name: /^Add to order/ }).click();
  await expect(d).toHaveCount(0);
  await page.getByPlaceholder('Search the menu').fill('');
}
/** a table-sheet action; the ones under "More" open it first */
export async function sheetAct(page: Page, label: string | RegExp): Promise<void> {
  const s = sheet(page);
  const name = typeof label === 'string' ? new RegExp(`^${label}`) : label;
  const b = s.getByRole('button', { name }).first();
  if (!(await b.isVisible())) await s.locator('button[data-slot="more"]').click(); // ⚠️ 02a v1.1.15 DN-22: the More slot
  await b.click();
}

/** ⚠️ 02a v1.1.16 DN-23 (frame SheetMore): a sheet frame drawn in place of the table sheet (More, MovePick, JoinPick, …) */
export const frame = (page: Page, name: 'SheetMore' | 'MovePick' | 'JoinPick' | 'GiveTable' | 'CleanWarn') => page.locator(`section[role="dialog"][data-frame="${name}"]`);

/** ⚠️ 02a v1.1.16 DN-23: the More slot opens More's own sheet; returns the row (`data-more`) without tapping it */
export async function moreRow(page: Page, id: 'move' | 'join' | 'split' | 'give' | 'call' | 'guests_left' | 'cancel' | 'release_mine' | 'release_other') {
  const more = frame(page, 'SheetMore');
  if (!(await more.isVisible())) {
    await sheet(page).locator('button[data-slot="more"]').click();
    await expect(more).toBeVisible();
  }
  return more.locator(`.tk-mi[data-more="${id}"]`);
}

/** ⚠️ 02a v1.1.16 DN-23: a More row, tapped (live: More closes and the row's sheet / dialog opens) */
export async function more(page: Page, id: Parameters<typeof moreRow>[1]): Promise<void> {
  const row = await moreRow(page, id);
  await expect(row).not.toHaveAttribute('aria-disabled', 'true');
  await row.click();
  await expect(frame(page, 'SheetMore')).toHaveCount(0);
}

/** a picker's (MovePick / JoinPick) table by its code */
const pickT = (f: ReturnType<typeof frame>, code: string) => f.locator('.dn-pickt button', { has: f.page().locator('b', { hasText: new RegExp(`^${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });

/** Join: `other` (a free table or another party) joins the open table — ⚠️ 02a v1.1.16 DN-25: More → JoinPick */
export async function joinTable(page: Page, other: string): Promise<void> {
  await more(page, 'join');
  const f = frame(page, 'JoinPick');
  await expect(f).toBeVisible();
  await pickT(f, other).click();
  await expect(pickT(f, other)).toHaveAttribute('aria-pressed', 'true');
  const go = f.locator('.dn-sh__f button');
  await expect(go).toHaveText(new RegExp(` \\+ ${other} · \\d+ seats$`));
  await go.click();
  await expect(f).toHaveCount(0);
}
/** Split the party: tick the rounds (1-based) that go back to `to`; returns any refusal text left on screen (⚠️ 02a v1.1.16 DN-23: More → Split) */
export async function splitTo(page: Page, to: string, rounds: number[]): Promise<string> {
  await more(page, 'split');
  const d = dlg(page);
  await d.locator('button.mt', { has: page.locator('b', { hasText: new RegExp(`^${to}$`) }) }).first().click();
  for (const n of rounds) await d.getByRole('checkbox', { name: new RegExp(`^Round ${n}\\b`) }).click();
  await d.getByRole('button', { name: /^Split$/ }).click();
  await page.waitForTimeout(800);
  return (await page.locator('.dlg[role="dialog"], [role="alert"], .toast').allInnerTexts()).join(' ').replace(/\s+/g, ' ');
}
/** Call waiter (02a §3.13): one tap on a chip sends it; returns the toast */
export async function callWaiter(page: Page, chip = 'Come to the table'): Promise<string> {
  await more(page, 'call'); // ⚠️ 02a v1.1.16 DN-23: More → Call a helper
  await dlg(page).getByRole('button', { name: chip }).click();
  await page.waitForTimeout(600);
  return (await page.locator('.toast, [role="status"]').allInnerTexts()).join(' ').replace(/\s+/g, ' ');
}
/** the toasts / dialogs on screen now */
export const shown = async (page: Page): Promise<string> => (await page.locator('.dlg[role="dialog"], [role="alert"], .toast').allInnerTexts()).join(' ').replace(/\s+/g, ' ');
/** close any open dialog / sheet */
export async function dismiss(page: Page): Promise<void> {
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Escape');
}
export const kdsRow = (page: Page, table: string, item: string) => page.locator('article.kl', { hasText: table }).filter({ hasText: item });

/** Start then Done (with the "Done already?" confirm) on every Now row of the table's item */
/** the KDS row: Start only (the line is COOKING, not done) */
export async function startCooking(page: Page, table: string, item: string): Promise<void> {
  const row = kdsRow(page, table, item).first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.locator('.btn--start').click();
  await expect(row.locator('.btn--done')).toBeVisible();
}

export async function cook(page: Page, table: string, item: string): Promise<void> {
  const row = kdsRow(page, table, item).first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  const start = row.locator('.btn--start');
  if ((await start.count()) > 0) {
    await start.click();
    await expect(row.locator('.btn--done')).toBeVisible();
  }
  await row.locator('.btn--done').click();
  const confirm = row.locator('.btn--confirm');
  if (await confirm.waitFor({ state: 'visible', timeout: 1_500 }).then(() => true, () => false)) await confirm.click();
  await expect(row.locator('.btn--undo')).toBeVisible();
}

/** the table's sheet: tap a line (the line actions), Mark served, the ticked lines served */
export async function markServed(page: Page, item: string, o: { allReady?: boolean } = {}): Promise<void> {
  await sheet(page).getByText(item, { exact: true }).first().click();
  await page.getByRole('button', { name: /^Mark served/ }).first().click();
  // ⚠️ 02a v1.1.31 DN-96 (3): a dish done at the Pass, not handed over, is listed unticked — the waiter ticks it on purpose
  const box = page.getByRole('checkbox').filter({ hasText: item }).first();
  if ((await box.getAttribute('aria-checked')) !== 'true') await box.click();
  // `allReady`: the waiter also ticks every other dish reading Ready (took the whole round from the Pass)
  if (o.allReady === true)
    for (const c of await page.getByRole('checkbox').filter({ hasText: /Ready/ }).all()) if ((await c.getAttribute('aria-checked')) !== 'true') await c.click();
  await page.getByRole('button', { name: /^Mark \d+ served/ }).click();
  await expect(page.getByRole('button', { name: /^Mark \d+ served/ })).toHaveCount(0);
}

/** the cart's Order note */
export async function orderNote(page: Page, note: string): Promise<void> {
  await page.getByRole('button', { name: /^Order note/ }).click();
  await page.locator('.dlg[role="dialog"] textarea').fill(note);
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.locator('.dlg[role="dialog"]')).toHaveCount(0);
}

// ------------------------------------------------------------------------------------------- the Pass

/** the Pass card of a table */
/** ⚠️ 03b v1.0.45 KR3-15: a dish name as the Pass row shows it (the menu's " — " reads " · "; pass/cards/marks.ts dishName) */
export const passDish = (name: string): string => name.replace(/\s+—\s+/g, ' · ');

export const passCard = (page: Page, table: string) => page.locator('article.pc', { has: page.locator('.pc__n', { hasText: new RegExp(`^${table}$`) }) });

/** Ready to serve on the table's Pass card */
export async function passReady(page: Page, table: string): Promise<void> {
  const card = passCard(page, table);
  await card.getByRole('button', { name: 'Ready to serve' }).click();
  // a card with a line not done yet asks "What is ready?": the done lines are ticked; confirm them
  const pick = page.locator('.dlg[role="dialog"]', { hasText: 'What is ready?' });
  if (await pick.waitFor({ state: 'visible', timeout: 1_500 }).then(() => true, () => false)) {
    await pick.getByRole('button', { name: /^Ready to serve \(\d+\)/ }).click();
    await expect(pick).toHaveCount(0);
  }
  await expect(card.locator('.pc__rdy')).toBeVisible();
}

/**
 * ⚠️ 03b v1.0.48 KQ28-6 / 03a v1.2.24 LN-10 (owner ruling 17): the Pass person taps Ready on the card's counter row of
 * `dish` (started at its fire, never a Start; one tap, no "Done already?") — the row turns done
 */
export async function passCounterReady(card: Locator, dish: string): Promise<void> {
  const row = card.locator('.pl', { hasText: dish }).first();
  await row.getByRole('button', { name: 'Ready', exact: true }).click({ timeout: 20_000 });
  await expect(row).toHaveAttribute('data-state', 'tick', { timeout: 10_000 });
}

/** ⚠️ 02a v1.1.31 DN-94 (QA23-1): Hand over on the table's (only) Pass card, to `who` */
export async function passHandOver(page: Page, table: string, who: string): Promise<void> {
  await passCard(page, table).getByRole('button', { name: 'Hand over' }).click();
  await page.locator('[data-picker] .rcv', { hasText: who }).click();
  await expect(page.locator('[data-picker]')).toHaveCount(0);
}

// ------------------------------------------------------------------------------------------- the bill and the table

/**
 * the table's sheet: the Bill slot → "Ask for bill" (⚠️ 02a v1.1.15 §3.13 DN-19c: one tap, no confirm, the toast "Bill
 * asked for <table> · Undo"); RequestBill goes when the 5 s end — resolves once the hub took it
 */
export async function askForBill(page: Page): Promise<void> {
  const s = sheet(page);
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/request-bill'), { timeout: 20_000 });
  const slot = s.locator('button[data-slot="bill"]');
  if ((await slot.getAttribute('aria-expanded')) !== 'true') await slot.click();
  await s.locator('[data-ask-bill]').click();
  await expect(page.getByText(/^Bill asked for /).first()).toBeVisible();
  expect((await sent).status()).toBe(200);
  await expect(dlg(page)).toHaveCount(0);
}

/** the table's sheet: Mark clean, then its confirm; resolves with the text the screen answered (a refusal's message) */
export async function markClean(page: Page): Promise<string> {
  // ⚠️ 02a v1.1.15 DN-22: a seated (U3) seating's Clean is under the More slot ("Guests left — free the table").
  // ⚠️ 02a v1.1.18 DN-48: a paid seating keeps the U3 sheet: its fourth slot is Clean (no More); "Paid" also has Mark
  // clean on top, "Paid · N coming" only the slot. A sheet opened before the payment swaps More for Clean at the frame.
  await sheet(page).locator('.tv__hd').first().waitFor({ state: 'visible' }); // the loaded sheet, not its loading frame
  const markBtn = sheet(page).getByRole('button', { name: /^Mark clean/ });
  const cleanSlot = sheet(page).locator('button[data-slot="clean"]');
  const moreSlot = sheet(page).locator('button[data-slot="more"]');
  await expect(markBtn.or(cleanSlot).or(moreSlot).first()).toBeVisible({ timeout: 20_000 });
  if ((await cleanSlot.count()) > 0) {
    if (await markBtn.isVisible()) await markBtn.click();
    else await cleanSlot.click();
  } else if ((await moreSlot.count()) > 0) {
    const row = await moreRow(page, 'guests_left');
    if ((await row.getAttribute('aria-disabled')) === 'true') {
      // a table with orders cleans only once paid: the sheet was opened before the map read the payment (CI race).
      // Wait, without touching More, until More's Guests left turns enabled or the paid sheet (Clean slot) shows.
      const enabledRow = frame(page, 'SheetMore').locator('.tk-mi[data-more="guests_left"]:not([aria-disabled="true"])');
      await expect(markBtn.or(cleanSlot).or(enabledRow).first()).toBeVisible({ timeout: 20_000 });
      if (await enabledRow.isVisible()) await more(page, 'guests_left');
      else if (await markBtn.isVisible()) await markBtn.click();
      else await cleanSlot.click();
    } else await more(page, 'guests_left');
  } else await markBtn.click();
  const d = dlg(page);
  // ⚠️ 02a v1.1.19 DN-53 (QA13-14): food still coming → the one warning is CleanWarn (no plain confirm first); the caller
  // answers it
  const warn = frame(page, 'CleanWarn');
  await expect(d.or(warn).first()).toBeVisible({ timeout: 15_000 });
  if (await warn.isVisible()) return (await warn.innerText()).replace(/\s+/g, ' ');
  await expect(page.locator('[data-clean-asking]')).toHaveCount(0, { timeout: 15_000 });
  if (await warn.isVisible()) return (await warn.innerText()).replace(/\s+/g, ' ');
  if ((await d.count()) === 0) return '';
  const text = (await d.innerText()).replace(/\s+/g, ' ');
  await d.getByRole('button', { name: /^(Mark clean|Clean anyway|Clean)$/ }).last().click();
  await page.waitForTimeout(800);
  const after = (await page.locator('.dlg[role="dialog"], [role="alert"], .toast').allInnerTexts()).join(' ').replace(/\s+/g, ' ');
  return `${text} || ${after}`;
}

/** Counter 1's cash desk: open the table's bill, cash (/), Exact, Enter → paid in full */
export async function payAtCounter(page: Page, table: string): Promise<void> {
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
  const row = page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^${table}$`) }) });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.click();
  await expect(page.locator('.dk-bh .dk-id')).toHaveText(new RegExp(`^${table}$`), { timeout: 15_000 });
  await page.waitForTimeout(700);
  await page.keyboard.press('/');
  await expect(page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
  await page.locator('.tk-notes button').first().click();
  await page.keyboard.press('Enter');
  await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Escape');
}
/** Move party (02a §3.11): the open table's party moves to `to` — ⚠️ 02a v1.1.16 DN-24: More → MovePick, "Move to T5" */
export async function moveParty(page: Page, to: string): Promise<void> {
  await more(page, 'move');
  const f = frame(page, 'MovePick');
  await expect(f).toBeVisible();
  await pickT(f, to).click();
  await f.locator('.dn-sh__f button').filter({ hasText: `Move to ${to}` }).click();
  await expect(f).toHaveCount(0);
}
