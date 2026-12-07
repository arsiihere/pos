import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { en, fill } from '../src/i18n/en';
import { ur } from '../src/i18n/ur';
import { tablePair, type E2eDevice, type E2eHub, type Flow } from './global-setup';

// 02a flows (§12.1 "§8 flows pass on a tablet and a phone"): shared helpers. One hub serves the whole run, so every
// (flow, viewport, language) run takes its own two tables from the pool and signs its people out at the end.

export type Lang = 'en' | 'ur';
export const LANGS: readonly Lang[] = ['en', 'ur'];
export const PIN_ALI = '1234';

export function hub(): E2eHub {
  const file = process.env['POS_E2E_HUB'];
  if (file === undefined) throw new Error('POS_E2E_HUB is not set: run through playwright.config.ts (globalSetup)');
  return JSON.parse(readFileSync(file, 'utf8')) as E2eHub;
}

/** Text with the bidi isolates U+2066–U+2069 removed (for an assertion that reads a time, a token or a name on its own). */
export const plain = (text: string): string => text.replace(/[\u2066-\u2069]/g, '');

/** The app's own words, so a spec asserts on the language it runs in. */
export function tr(lang: Lang, key: keyof typeof en, values: Record<string, string> = {}): string {
  const text = lang === 'ur' ? (ur[key] ?? en[key]) : en[key];
  // the app's own fill (L-CLIENT-6b): an Urdu sentence isolates its Latin values (FSI … PDI), so the words match exactly
  return fill(text, values);
}

export type { Flow };

/** Two tables nobody else uses (see `tablePair`). */
export function myTables(flow: Flow, info: TestInfo, lang: Lang): [string, string] {
  return tablePair(flow, info.project.name, lang);
}

export const floorOfTable = (table: string): string => (table.startsWith('R') ? 'FL-R' : 'FL-G');

export const isPhone = (info: TestInfo): boolean => info.project.name.startsWith('phone');

/** The pairing store the hub's pair page writes (IndexedDB `pos-device` / `device`), then the app in `lang`. */
export async function pairAs(page: Page, device: E2eDevice, lang: Lang): Promise<void> {
  const base = hub().baseURL;
  await page.goto(`${base}/staff/?lang=${lang}`);
  await page.evaluate(
    (keys) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('pos-device', 1);
        open.onupgradeneeded = () => {
          if (!open.result.objectStoreNames.contains('device')) open.result.createObjectStore('device');
        };
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('device', 'readwrite');
          for (const [k, v] of Object.entries(keys)) tx.objectStore('device').put(v, k);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { token: device.token, device_id: device.device_id, device_type: device.device_type },
  );
  await page.goto(`${base}/staff/?lang=${lang}`);
  await page.reload();
}

/**
 * 05a §8 C-1: after a sign-in the shell lands on the last tab or the profile's first screen once the session read
 * answers, then reads the inbox (StaffApp `signedIn`: navigate, then `loadInbox`). A spec that moves the hash before
 * that landing is sent back by it; so the sign-in helpers wait for the inbox read. Arm it before the PIN is sent.
 */
export function landing(page: Page): Promise<unknown> {
  return page.waitForRequest((r) => r.method() === 'GET' && r.url().includes('/queries/alerts-inbox'), { timeout: 15_000 });
}

/** Name tile, then the PIN keys, then Sign in. Resolves when the sign-in screen is gone and the map is up. A session a
 * run left on this device asks for the PIN again to take over (DEVICE_SESSION_ACTIVE): it is typed once more. */
export async function signIn(page: Page, name: string, pin: string = PIN_ALI): Promise<void> {
  const enter = async () => {
    for (const digit of pin) await page.locator('.pin__keys .btn', { hasText: new RegExp(`^${digit}$`) }).click();
    await page.locator('.pin__keys .btn--primary').click();
  };
  await page.locator('.who__t', { hasText: name }).click();
  await enter();
  const gone = page.locator('.who__t').first();
  const taken = page.locator('.pin__err');
  await Promise.race([gone.waitFor({ state: 'detached' }), taken.waitFor({ state: 'visible' })]);
  if (await taken.isVisible()) await enter();
  await expect(page.locator('.who__t')).toHaveCount(0);
  await expect(page.locator('.tt, .dn-t').first()).toBeVisible();
}

/** Best effort: the person leaves, so the next run finds the name list (the hub keeps one session per device). */
export async function signOut(page: Page, info: TestInfo, lang: Lang): Promise<void> {
  try {
    if (isPhone(info)) {
      await page.evaluate(() => {
        window.location.hash = '#/me';
      });
      await page.getByRole('button', { name: tr(lang, 'alerts.sign_out_short') }).click({ timeout: 3000 });
    } else {
      // 02b-TK TK-SH02: the person chip opens the menu; Sign out is in it (never a one-tap sign out)
      await page.locator('header.top .me').click({ timeout: 3000 });
      await page.locator('[role="menu"] .tk-mi--danger').click({ timeout: 3000 });
    }
  } catch {
    // the page may already be closed or signed out
  }
}

/** Open the map at the table's floor (the hash the floor control writes), then the table's tile. */
export function tile(page: Page, table: string): Locator {
  // a joined party's tile is named "A + B"
  return page.getByRole('button', { name: new RegExp(`^(\\S+ \\+ )?${table}( \\+ \\S+)?(,|$)`) }).first();
}

export async function goFloorOf(page: Page, table: string): Promise<void> {
  // the map has drawn (its first tiles) before the floor is chosen, so the choice is not lost to the first load
  await page.locator('.tt, .dn-t').first().waitFor();
  await page.evaluate((id) => {
    window.location.hash = `#/tables?floor=${id}`;
  }, floorOfTable(table));
}

export async function tapTile(page: Page, table: string): Promise<void> {
  await goFloorOf(page, table);
  const t = tile(page, table);
  await t.scrollIntoViewIfNeeded();
  await t.click();
}

export const sheet = (page: Page): Locator => page.locator('section.tv[role="dialog"]');
export const dialog = (page: Page): Locator => page.locator('.dlg[role="dialog"]');

/**
 * ⚠️ 02a v1.1.14 §3.2 / 02b v1.0.42 DN-2 (DN-6, frame SeatParty): a FREE table's tap opens the seat sheet — the guest
 * count, then "Start order · n guests" (the order screen, nothing booked until the first Send) or "Seat now, order later"
 * (OpenTable { party_size }, back to the floor). No-op when the sheet is a seated table's.
 */
export async function seatParty(page: Page, lang: Lang, guests: number, how: 'start' | 'seat'): Promise<boolean> {
  const seat = sheet(page).locator('[data-seat-sheet]');
  if ((await seat.count()) === 0) return false;
  await seat.locator('.dn-guests').getByRole('button', { name: String(guests), exact: true }).click();
  if (how === 'start') {
    await seat.getByRole('button', { name: tr(lang, 'dn.seat.start', { g: String(guests) }) }).click();
    await expect(page).toHaveURL(/#\/order\/dine_in\//);
  } else {
    await seat.getByRole('button', { name: tr(lang, 'dn.seat.only') }).click();
    await expect(page).toHaveURL(/#\/tables(\?|$)/);
  }
  return true;
}

/** Seat the table as the signed-in person: tap, Seat now (a free table) — or Take order → the order screen and back. */
export async function takeOrder(page: Page, lang: Lang, table: string): Promise<void> {
  await tapTile(page, table);
  await expect(sheet(page)).toBeVisible();
  if (await seatParty(page, lang, 2, 'seat')) return;
  // ⚠️ 02a v1.1.15 DN-22 (#113): the Add slot opens the order screen
  await sheet(page).locator('[data-slot="add"] .dn-slot__main, button[data-slot="add"]').first().click();
  await expect(page).toHaveURL(/#\/order\/dine_in\//);
  await page.goBack();
  await expect(page).toHaveURL(/#\/tables/);
}

/** The order screen of the table, holding its lock: a free table is seated first (Seat now), then Take order. */
export async function seatAndTakeOrder(page: Page, lang: Lang, table: string): Promise<void> {
  await tapTile(page, table);
  await expect(sheet(page)).toBeVisible();
  if (await seatParty(page, lang, 2, 'seat')) {
    await tapTile(page, table);
    await expect(sheet(page).locator('[data-seat-sheet]')).toHaveCount(0);
  }
  // ⚠️ 02a v1.1.15 DN-22 (#113): the Add slot opens the order screen
  await sheet(page).locator('[data-slot="add"] .dn-slot__main, button[data-slot="add"]').first().click();
  await expect(page).toHaveURL(/#\/order\/dine_in\//);
}

/** ⚠️ 02a v1.1.16 DN-23 (frame SheetMore): a sheet frame drawn in place of the table sheet (More, the pickers, Give, CleanWarn) */
export const frame = (page: Page, name: 'SheetMore' | 'MovePick' | 'JoinPick' | 'GiveTable' | 'CleanWarn'): Locator => page.locator(`section[role="dialog"][data-frame="${name}"]`);

/** ⚠️ 02a v1.1.16 DN-23: the More row (`data-more`) each sheet action now lives under */
const MORE_ROW = {
  'sheet.act.hand': 'give',
  'sheet.act.move': 'move',
  'sheet.act.join': 'join',
  'sheet.act.split': 'split',
  'sheet.act.call': 'call',
  'sheet.mark_clean': 'guests_left',
} as const;

/**
 * One of the sheet's actions: straight from the sheet (a "To clean" table's Mark clean), else ⚠️ 02a v1.1.16 DN-23
 * through the More slot → More's own sheet (frame SheetMore) → the row (Give the table to… for Hand over, Move to another
 * table, Join a table, Split the party, Call a helper, Guests left — free the table).
 */
export async function sheetAct(page: Page, lang: Lang, key: keyof typeof MORE_ROW, values: Record<string, string> = {}): Promise<void> {
  const button = sheet(page).getByRole('button', { name: tr(lang, key, values) });
  if ((await button.count()) > 0) return button.click();
  await sheet(page).locator('button[data-slot="more"]').click();
  const more = frame(page, 'SheetMore');
  await expect(more).toBeVisible();
  // a greyed row (aria-disabled) still answers a tap with its reason: force past Playwright's enabled check
  await more.locator(`.tk-mi[data-more="${MORE_ROW[key]}"]`).click({ force: true });
}

/**
 * ⚠️ 02a v1.1.15 DN-22 / §3.13 DN-19c: the Bill slot opens the bill part; "Ask for bill" holds the ask 5 s with an Undo
 * toast (no confirm) — RequestBill goes when the 5 s end, or at once when the sheet closes.
 */
export async function askBill(page: Page, lang: Lang, code: string): Promise<void> {
  const slot = sheet(page).locator('button[data-slot="bill"]');
  if ((await slot.getAttribute('aria-expanded')) !== 'true') await slot.click();
  await sheet(page).locator('[data-ask-bill]').click();
  await expect(page.getByText(tr(lang, 'dn.bl.asked_toast', { c: code })).first()).toBeVisible();
}
