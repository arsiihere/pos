import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';
import type { Lang } from '../02b-support';
import { hub, signInOn } from '../02b-support';
import { frameQrPng, lunch, Scene, settle, shoot, SHOTS, type LunchOptions } from './desk-scene';
import type { DeskDemo } from '../shots/demo-setup';

// 05-DESK build shots, U1 desk core (05 v1.0.43 DU-1 – DU-14, DU-27; owner proof, never the gate), PHASE 2: every
// frame drawn by the running client on the REAL api (data/live.ts) of a demo hub of its own whose bills are seeded
// through the hub's commands (desk-scene.ts `lunch`: the frames' lunch at 2:04 PM), Sana at Counter 1. Saved to
// docs/design/handoff/05-desk/build-shots/<Frame>.png at 1920 × 1080 with the pixel difference against
// design/screens/<Frame>.png (results-<lang>.json → REPORT.md). Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.desk-shots.config.ts desk-shots.spec --trace off

type Step = (page: Page, s: Scene) => Promise<void>;
interface Frame {
  name: string;
  lunch?: LunchOptions;
  desk?: DeskDemo & { qr?: boolean };
  /** set-up after the lunch, before the person signs in */
  seed?: (s: Scene) => Promise<void>;
  /** the receipt printer (default on: the Paid screen says it printed) */
  printer?: boolean;
  /** the hub socket goes through the test (`hubLink`), so a step can drop it */
  link?: boolean;
  steps?: Step;
}

const key = async (page: Page, k: string) => {
  await page.keyboard.press(k);
  await settle(page, 60);
};
const keys = async (page: Page, s: string) => {
  for (const ch of s) await key(page, ch);
};
const rowOf = (page: Page, id: string) => page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^#?${id.replace(/[+]/g, '\\+')}$`) }) }).first();
export const openRow = async (page: Page, id: string) => {
  await rowOf(page, id).click();
  await settle(page, 750); // past the 600 ms key lock
};
const note = (page: Page, label: string) => page.locator('.tk-notes button', { hasText: label }).first().click();

const T7 =
  (extra?: Step): Step =>
  async (page, s) => {
    await openRow(page, 'T7');
    if (extra) await extra(page, s);
  };
const cash =
  (gave: string, o: { enter?: boolean } = {}): Step =>
  async (page) => {
    await key(page, '/');
    await note(page, gave);
    if (o.enter) {
      await key(page, 'Enter');
      await settle(page, 900);
    }
  };
const typed =
  (digits: string, o: { enter?: boolean } = {}): Step =>
  async (page) => {
    await key(page, '/');
    await keys(page, digits);
    if (o.enter) await key(page, 'Enter');
  };
const token = (s: Scene, k: string) => String(s.bills[k]!.token);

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
const hubOffline: Step = async (page) => {
  link.down = true;
  await page.context().setOffline(true);
  for (const ws of link.open) await ws.close().catch(() => undefined);
  await settle(page, 3_000);
};
const fail500 = (r: Route) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'INTERNAL', message: 'INTERNAL', details: {} } }) });

/** the desk's AddPayment held while `before` changes the bill on another device (the hub then answers the real refusal) */
const onPayment =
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

const FRAMES_EN: Frame[] = [
  { name: 'DeskNoShift', lunch: { shift: false }, steps: T7() },
  { name: 'DeskHome' },
  { name: 'DeskEmpty', lunch: { rows: false, t7: false } },
  { name: 'DeskBill', steps: T7() },
  { name: 'Main', steps: T7(cash('Rs 10,000')) },
  { name: 'DeskPayCash', steps: T7(cash('Rs 10,000')) },
  { name: 'DeskPayCashShort', steps: T7(typed('6000')) },
  { name: 'DeskPaid', steps: T7(cash('Rs 10,000', { enter: true })) },
  { name: 'DeskPrintFailed', printer: false, steps: T7(cash('Rs 10,000', { enter: true })) },
  { name: 'DeskPayCard', steps: T7(async (p) => (await key(p, '*'), await keys(p, '48K291'))) },
  { name: 'DeskCardBadCode', steps: T7(async (p) => (await key(p, '*'), await keys(p, '48291'))) },
  {
    name: 'DeskCardBusy',
    steps: async (p) => {
      await openRow(p, 'T9');
      await key(p, '*');
      await openRow(p, 'T11');
      await key(p, '*');
    },
  },
  { name: 'DeskBlocked', steps: async (p, s) => (await openRow(p, 'T2'), await cash('Rs 5,000')(p, s)) },
  {
    name: 'DeskTotalChanged',
    // a waiter adds a Lassi to T7 while Sana takes the cash: the hub refuses the payment (BILL_TOTAL_CHANGED)
    steps: T7(async (p, s) => {
      await onPayment((sc) => sc.addRound('T7', [['I_LASSI_S', 1]]))(p, s);
      await cash('Rs 10,000', { enter: true })(p, s);
    }),
  },
  // the merged T4 + T5 is "T4" on the hub (open-bills identifier = the primary table)
  { name: 'DeskRush', lunch: { rush: true }, steps: async (p, s) => (await openRow(p, 'T4'), await cash('Rs 2,500')(p, s)) },
  { name: 'DeskSearch', steps: T7(async (p) => keys(p, '7')) },
  {
    name: 'DeskSearchPhone',
    lunch: { phone: true },
    steps: async (p, s) => (await openRow(p, token(s, 'PH')), await keys(p, '8812')),
  },
  // the hub link drops: "as of", money actions off
  { name: 'DeskOffline', link: true, steps: T7(hubOffline) },
  {
    name: 'DeskError',
    // T7 open and the cash typed; then the rail's re-read fails (the hub answers 500 to open-bills after a bill frame)
    // and so does the payment: "Bills didn't load · as of" + "Not paid — nothing was taken"
    steps: T7(async (p, s) => {
      await cash('Rs 10,000')(p, s);
      await p.route('**/queries/open-bills*', fail500);
      await p.route('**/commands/add-payment', fail500);
      await s.checkBill('T9');
      await settle(p, 1_500);
      await key(p, 'Enter');
      await settle(p, 900);
    }),
  },
  { name: 'DeskPayQR', desk: { qr: true }, steps: T7(async (p) => (await key(p, '-'), await keys(p, 'TID 7041 3392 18'))) },
  { name: 'DeskServiceCharge', steps: T7(async (p) => (await p.locator('.dk-svc__b').click(), await settle(p, 500))) },
  { name: 'DeskScanOpened', steps: async (p, s) => (await keys(p, `POSB:S${s.bills['T7']!.seating_id!.slice(-8)}`), await key(p, 'Enter'), await settle(p, 900)) },
  { name: 'DeskCashDrop', desk: { dropLimitMinor: 100 }, steps: T7() },
  { name: 'DeskCashConfirm', steps: T7(typed('66240', { enter: true })) },
  // Zain holds Counter 1's drawer in his own open shift; Sana's shift is open without it
  { name: 'DeskDrawerOther', lunch: { shift: 'other_drawer' }, steps: T7() },
  {
    name: 'DeskPaidElsewhere',
    // the waiter's tablet takes T7 by card while Sana takes the cash: the hub refuses Sana's payment
    steps: T7(async (p, s) => {
      await onPayment((sc) => sc.pay('T7', 'card', 'all', { reference: 'X7Y8Z9' }))(p, s);
      await cash('Rs 10,000', { enter: true })(p, s);
    }),
  },
  { name: 'CardDeclinedCheck', steps: T7(async (p) => (await key(p, '*'), await keys(p, '48K291'), await p.locator('.dk-pay__f .tk-btn--lg').click())) },
];

const FRAMES_UR: Frame[] = [
  { name: 'DeskUrdu', steps: T7(cash('Rs 10,000')) },
  { name: 'DeskRushUrdu', lunch: { rush: true }, steps: async (p, s) => (await openRow(p, 'T4'), await cash('Rs 2,500')(p, s)) },
  { name: 'DeskCardUrdu', steps: T7(async (p) => (await key(p, '*'), await keys(p, '48K291'))) },
  { name: 'DeskPayQRUrdu', desk: { qr: true }, steps: T7(async (p) => (await key(p, '-'), await keys(p, 'TID 7041 3392 18'))) },
];

const only = process.env['POS_DESK_FRAMES']?.split(',') ?? null;

for (const lang of ['en', 'ur'] as const satisfies readonly Lang[]) {
  test(`05-DESK U1 build shots (${lang})`, async ({ browser, request }) => {
    test.setTimeout(1_800_000);
    const results: Record<string, string> = {};
    const qrPng = await frameQrPng(browser);
    for (const f of (lang === 'en' ? FRAMES_EN : FRAMES_UR).filter((x) => only === null || only.includes(x.name))) {
      const s = await Scene.start(request, { ...(f.desk?.dropLimitMinor === undefined ? {} : { dropLimitMinor: f.desk.dropLimitMinor }), ...(f.desk?.qr === true ? { qrPng } : {}) });
      const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'en-GB', timezoneId: 'Asia/Karachi' });
      try {
        if (f.link === true) await hubLink(ctx);
        if (f.printer !== false) s.receiptPrinter();
        await lunch(s, f.lunch);
        if (f.seed) await f.seed(s);
        const page = await ctx.newPage();
        await signInOn(page, hub().kiosk, lang, 'Sana');
        await page.evaluate(() => (window.location.hash = '#/bills'));
        await expect(page.locator('.dk-root')).toBeVisible({ timeout: 15_000 });
        await settle(page, 1_200);
        if (f.steps) await f.steps(page, s);
        // the shell's sign-in toasts leave before a capture
        await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
        results[f.name] = await shoot(browser, page, f.name, { ref: f.name === 'Main' ? 'DeskPayCash' : f.name, bar: true });
      } catch (e) {
        results[f.name] = `failed: ${(e as Error).message.split('\n')[0]}`;
      } finally {
        await ctx.close();
        await s.close();
      }
    }
    if (only === null) writeFileSync(join(SHOTS, `results-${lang}.json`), JSON.stringify(results, null, 2) + '\n');
    else console.log(JSON.stringify(results, null, 2));
  });
}
