import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type APIRequestContext, type Browser, type BrowserContext, type Page, type Route } from '@playwright/test';
import type { Lang } from '../02b-support';
import { hub, signInOn } from '../02b-support';
import type { DeskDemo } from '../shots/demo-setup';
import { frameQrPng, lunch, Scene, settle, shoot, SHOTS, type LunchOptions } from './desk-scene';

// 05-DESK build shots (05 v1.0.43; owner proof, never the gate), PHASE 2: the frame runner of the desk-shots specs —
// per frame a demo hub of its own (desk-scene.ts `Scene`), the frames' lunch seeded through the hub's commands, the
// frame's own seeding, then the person signs in on the frame's device at the frame's size, the steps run and the page
// is saved and diffed against design/screens. No fixture hook of the app is set.

export type Step = (page: Page, s: Scene) => Promise<void>;

export interface Frame {
  name: string;
  /** the design/screens frame it is compared with (default: `name`) */
  ref?: string;
  lunch?: LunchOptions;
  desk?: DeskDemo & { qr?: boolean };
  /** set-up after the lunch, before the person signs in */
  seed?: (s: Scene) => Promise<void>;
  /** the receipt printer (default on) */
  printer?: boolean;
  /** the hub socket goes through the test (`hubLink`), so a step can drop it */
  link?: boolean;
  /** the screen opened after sign-in (default `/bills`) */
  route?: string;
  /** the element that says the screen is drawn (default `.dk-root`) */
  root?: string;
  /** the person who signs in (default the device's: Sana) */
  person?: string;
  /** ⚠️ 05 v1.0.45 DU-40: sign in on a Counter 1 kiosk listed for this staff id (a listed-only grant such as
   *  `view-audit-log` is masked on an `everyone` device, 05a §3.3a) */
  listedKioskOf?: string;
  steps?: Step;
}

export interface Device {
  /** the e2e hub device the person signs in on */
  device: 'kiosk' | 'device' | 'phone';
  viewport: { width: number; height: number };
  mobile?: boolean;
  /** the person (default Sana) */
  person?: string;
  /** compare the body under the shell bar too (the kiosk frames: build y 80 ↔ frame y 76) */
  bar?: boolean;
  /** a phone of this person's own (listed, 05a: money answers) paired for the frame instead of the demo hub's */
  phoneOf?: string;
}

export const KIOSK: Device = { device: 'kiosk', viewport: { width: 1920, height: 1080 }, bar: true };

export const key = async (page: Page, k: string) => {
  await page.keyboard.press(k);
  await settle(page, 60);
};
export const keys = async (page: Page, s: string) => {
  for (const ch of s) await key(page, ch);
};
const rowOf = (page: Page, id: string) => page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^#?${id.replace(/[+]/g, '\\+')}$`) }) }).first();
export const openRow = async (page: Page, id: string) => {
  await rowOf(page, id).click();
  await settle(page, 750); // past the 600 ms key lock
};
export const note = (page: Page, label: string) => page.locator('.tk-notes button', { hasText: label }).first().click();
export const click = async (page: Page, sel: string, text?: string) => {
  const l = text === undefined ? page.locator(sel) : page.locator(sel, { hasText: text });
  await l.first().click();
  await settle(page, 250);
};
export const nth = async (page: Page, sel: string, i: number) => {
  await page.locator(sel).nth(i).click();
  await settle(page, 250);
};
export const fill = async (page: Page, sel: string, value: string) => {
  await page.locator(sel).first().fill(value);
  await settle(page, 150);
};

export const T7 =
  (extra?: Step): Step =>
  async (page, s) => {
    await openRow(page, 'T7');
    if (extra) await extra(page, s);
  };
export const cash =
  (gave: string, o: { enter?: boolean } = {}): Step =>
  async (page) => {
    await key(page, '/');
    await note(page, gave);
    if (o.enter) {
      await key(page, 'Enter');
      await settle(page, 900);
    }
  };
export const typed =
  (digits: string, o: { enter?: boolean } = {}): Step =>
  async (page) => {
    await key(page, '/');
    await keys(page, digits);
    if (o.enter) await key(page, 'Enter');
  };
export const token = (s: Scene, k: string) => String(s.bills[k]!.token);

/** the page's hub sockets, held by the test (Playwright routeWebSocket) so the link can drop */
const link = { open: [] as Array<{ close(): Promise<void> }>, down: false };
async function hubLink(ctx: BrowserContext) {
  link.open = [];
  link.down = false;
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (link.down) return void ws.close();
    ws.connectToServer();
    link.open.push(ws);
  });
}
/** the hub goes away: its sockets close, new ones are refused, and the page's requests fail */
export const hubOffline: Step = async (page) => {
  link.down = true;
  await page.context().setOffline(true);
  for (const ws of link.open) await ws.close().catch(() => undefined);
  await settle(page, 3_000);
};
export const fail500 = (r: Route) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'INTERNAL', message: 'INTERNAL', details: {} } }) });

/** the desk's AddPayment held while `before` changes the bill on another device (the hub then answers the real refusal) */
export const onPayment =
  (before: (s: Scene) => Promise<void>): Step =>
  async (page, s) => {
    let done = false;
    await page.route('**/commands/add-payment', async (route) => {
      if (!done) {
        done = true;
        await before(s).catch((e: unknown) => console.warn(`set-up on the payment: ${(e as Error).message.split('\n')[0]}`));
      }
      const res = await route.fetch();
      if (process.env['POS_DESK_DEBUG'] !== undefined) console.log(`add-payment → ${res.status()} ${await res.text()}`);
      await route.fulfill({ response: res });
    });
  };

const only = process.env['POS_DESK_FRAMES']?.split(',') ?? null;

/** one frame: its hub, its scene, the person signed in, the steps, the shot and its diff */
export async function runFrame(browser: Browser, request: APIRequestContext, lang: Lang, f: Frame, dev: Device, qrPng: Buffer | null): Promise<string> {
  const s = await Scene.start(request, { ...(f.desk?.dropLimitMinor === undefined ? {} : { dropLimitMinor: f.desk.dropLimitMinor }), ...(f.desk?.qr === true && qrPng !== null ? { qrPng } : {}) });
  const ctx = await browser.newContext({ viewport: dev.viewport, locale: 'en-GB', timezoneId: 'Asia/Karachi', ...(dev.mobile === true ? { isMobile: true, hasTouch: true } : {}) });
  try {
    if (f.link === true) await hubLink(ctx);
    if (f.printer !== false) s.receiptPrinter();
    await lunch(s, f.lunch);
    if (f.seed) await f.seed(s);
    const page = await ctx.newPage();
    const own = dev.phoneOf === undefined ? null : s.device(`${dev.phoneOf} phone`, 'phone', dev.phoneOf);
    const kiosk = f.listedKioskOf === undefined ? null : s.device('Counter 1', 'cashier_kiosk', f.listedKioskOf);
    const on = kiosk !== null ? { token: kiosk.token, device_id: kiosk.deviceId, device_type: 'cashier_kiosk' as const } : own === null ? hub()[dev.device] : { token: own.token, device_id: own.deviceId, device_type: 'phone' as const };
    await signInOn(page, on, lang, f.person ?? dev.person ?? 'Sana');
    await page.evaluate((r) => (window.location.hash = `#${r}`), f.route ?? '/bills');
    await expect(page.locator(f.root ?? '.dk-root').first()).toBeVisible({ timeout: 15_000 });
    await settle(page, 1_200);
    if (f.steps) await f.steps(page, s);
    // the shell's sign-in toasts leave before a capture
    await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
    return await shoot(browser, page, f.name, { ref: f.ref ?? f.name, ...(dev.bar === true ? { bar: true } : {}) });
  } catch (e) {
    return `failed: ${(e as Error).message.split('\n')[0]}`;
  } finally {
    await ctx.close();
    await s.close();
  }
}

/** the frames of one run (`POS_DESK_FRAMES=A,B` runs only those and merges them into the results file) */
export async function runFrames(browser: Browser, request: APIRequestContext, lang: Lang, frames: Array<{ frame: Frame; dev: Device }>, results: string): Promise<void> {
  const qrPng = frames.some((x) => x.frame.desk?.qr === true) ? await frameQrPng(browser) : null;
  const file = join(SHOTS, results);
  const out: Record<string, string> = only !== null && existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>) : {};
  for (const { frame, dev } of frames.filter((x) => only === null || only.includes(x.frame.name))) {
    out[frame.name] = await runFrame(browser, request, lang, frame, dev, qrPng);
    console.log(`${frame.name}: ${out[frame.name]}`);
  }
  writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
}
