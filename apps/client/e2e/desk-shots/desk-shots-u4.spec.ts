import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { Lang } from '../02b-support';
import { hub, signInOn } from '../02b-support';
import { frameQrPng, lunch, Scene, session, settle, shoot, SHOTS } from './desk-scene';
import { key, keys, openRow, runFrames, type Device, type Frame, type Step } from './desk-run';

// 05-DESK build shots, lane U4 (05 v1.0.43 DU-25, DU-26; 05a v1.0.11 CD-2, CD-3; owner proof, never the gate), PHASE 2:
// the other devices drawn by the running client on a demo hub per frame (desk-run.ts), the frames' lunch seeded through
// the hub's commands — the tablet desk at 1280 × 800 (Counter tablet, Sana), the approver's phone at 390 × 844 (Imran's
// own listed phone: Sana's 10 % discount on T7 and Zain's cash difference waiting), the customer display at 1920 × 1080
// next to the desk on Counter 1 (Sana picks QR / wallet on T7, then takes the payment). Saved to
// docs/design/handoff/05-desk/build-shots/<Frame>.png with the pixel difference against design/screens/<Frame>.png
// (results-u4-<lang>.json). Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.desk-shots.config.ts desk-shots-u4 --trace off

const TABLET: Device = { device: 'device', viewport: { width: 1280, height: 800 } };
const PHONE: Device = { device: 'phone', viewport: { width: 390, height: 844 }, mobile: true, phoneOf: 'S_IMRAN' };

const openT7: Step = async (page) => openRow(page, 'T7');
const pinKeys = async (page: Page, digits: string) => {
  for (const d of digits) await page.locator('.tk-keypad button', { hasText: new RegExp(`^${d}$`) }).click();
};

/** the approver's phone (PhoneApprove): Sana asks 10 % off T7 at 2:04 PM; a minute later Zain closes his shift Rs 550 short */
const requests = async (s: Scene) => {
  await s.asSana((sana) => sana.ok('ApplyDiscount', { bill_ref: s.bills['T7']!.ref, kind: 'percent', value: 1_000, reason_code: 'regular_customer' }));
  s.advance(60_000);
  // Zain's own drawer on Counter 2: Rs 742 taken in cash (token 61), Rs 192 counted
  const counter2 = s.device('Counter 2', 'cashier_kiosk');
  const zain = await session(s.request, s.demo, 'S_ZAIN', counter2);
  try {
    await zain.ok('OpenShift', { float_minor: 0, as_drawer: true });
    await s.pay('61', 'cash', 'all', { who: zain });
    const shift = await zain.query<{ shift_id: string }>('shift');
    await zain.ok('CountShift', { shift_id: shift.shift_id, counted_minor: Math.max(0, (s.drawer.get('S_ZAIN') ?? 0) - 55_000) });
    // ⚠️ 05 v1.0.46 DB-44: Zain says why (the frame's "Wrong change given" and note), as My shift sends it
    await zain.ok('ExplainDifference', { shift_id: shift.shift_id, reason_code: 'change', note: 'Gave 1000 instead of 500 at T6' });
  } finally {
    await zain.close();
  }
};

/** To verify (PhoneToVerify): Sana took T11 and token 50 by Easypaisa, T9 by JazzCash */
const wallets = async (s: Scene) => {
  await s.asSana(async (sana) => {
    await s.pay('T11', 'easypaisa', 'all', { who: sana, reference: 'TID 7041 3392 18' });
    await s.pay('50', 'easypaisa', 'all', { who: sana, reference: 'TID 7041 5518 02' });
    await s.pay('T9', 'jazzcash', 'all', { who: sana, reference: 'JC 88 1290 4471' });
  });
};

const TABLET_FRAMES: Frame[] = [
  { name: 'TabletDesk', root: '.dk-root--tablet', steps: openT7 },
  {
    name: 'TabletPayAtTable',
    root: '.dk-root--tablet',
    steps: async (page, s) => {
      await openT7(page, s);
      await page.locator('.dk-u4-bar .tk-btn--ok').click();
      await settle(page);
      await page.locator('.dk-method').first().click();
      await settle(page);
      await page.locator('.tk-tendered input').fill('10000');
    },
  },
];

const approveRow = (page: Page) => page.locator('.ph-acts .tk-btn--ok').first();
const PHONE_EN: Frame[] = [
  { name: 'PhoneApprove', person: 'Imran', route: '/approve', root: '.dk-u4-phone', lunch: { requests: false }, seed: requests },
  {
    name: 'PhoneApprovePin',
    person: 'Imran',
    route: '/approve',
    root: '.dk-u4-phone',
    lunch: { requests: false },
    seed: requests,
    steps: async (page) => {
      await approveRow(page).click();
      await pinKeys(page, '12');
    },
  },
  {
    name: 'PhoneVariance',
    person: 'Imran',
    route: '/approve',
    root: '.dk-u4-phone',
    lunch: { requests: false },
    seed: requests,
    // the discount approved with Imran's PIN: the cash difference is left
    steps: async (page) => {
      await approveRow(page).click();
      await pinKeys(page, '1234');
      await page.locator('.dk-u4-pinok').click();
      await settle(page, 1_200);
    },
  },
  { name: 'PhoneToVerify', person: 'Imran', route: '/to-verify', root: '.dk-u4-phone', lunch: { requests: false }, seed: wallets },
];
const PHONE_UR: Frame[] = [{ name: 'PhoneApproveUrdu', person: 'Imran', route: '/approve', root: '.dk-u4-phone', lunch: { requests: false }, seed: requests }];

/** CD-2, CD-3: the customer display next to the desk on Counter 1 — the QR of the wallet Sana picks, then "Thank you" */
async function customerDisplay(browser: import('@playwright/test').Browser, request: import('@playwright/test').APIRequestContext, results: Record<string, string>) {
  const only = process.env['POS_DESK_FRAMES']?.split(',') ?? null;
  if (only !== null && !only.some((n) => n.startsWith('CustomerDisplay'))) return;
  const s = await Scene.start(request, { qrPng: await frameQrPng(browser) });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'en-GB', timezoneId: 'Asia/Karachi' });
  try {
    s.receiptPrinter();
    await lunch(s);
    const desk = await ctx.newPage();
    await signInOn(desk, hub().kiosk, 'en', 'Sana');
    const display = await ctx.newPage();
    await display.goto(`${hub().baseURL}/staff/?lang=en#/customer-display`);
    await expect(display.locator('.cd')).toBeVisible({ timeout: 15_000 });
    await desk.bringToFront();
    await desk.evaluate(() => (window.location.hash = '#/bills'));
    await expect(desk.locator('.dk-root')).toBeVisible({ timeout: 15_000 });
    await settle(desk, 1_200);
    await openRow(desk, 'T7');
    await key(desk, '-');
    await settle(desk, 1_500);
    await display.bringToFront();
    await expect(display.locator('.cd-u4-qr')).toBeVisible({ timeout: 15_000 });
    results['CustomerDisplayQR'] = await shoot(browser, display, 'CustomerDisplayQR');
    await desk.bringToFront();
    await keys(desk, 'TID 7041 3392 18');
    await key(desk, 'Enter');
    await settle(desk, 1_500);
    await display.bringToFront();
    await expect(display.locator('.cd-u4-thanks')).toBeVisible({ timeout: 15_000 });
    results['CustomerDisplayThanks'] = await shoot(browser, display, 'CustomerDisplayThanks');
  } catch (e) {
    results['CustomerDisplay'] = `failed: ${(e as Error).message.split('\n')[0]}`;
  } finally {
    await ctx.close();
    await s.close();
  }
}

for (const lang of ['en', 'ur'] as const satisfies readonly Lang[]) {
  test(`05-DESK U4 build shots (${lang})`, async ({ browser, request }) => {
    test.setTimeout(1_800_000);
    const file = `results-u4-${lang}.json`;
    const frames = [
      // DU-26: the tablet desk (en: the frames are English)
      ...(lang === 'en' ? TABLET_FRAMES.map((frame) => ({ frame, dev: TABLET })) : []),
      // DU-25: the approver's phone
      ...(lang === 'en' ? PHONE_EN : PHONE_UR).map((frame) => ({ frame, dev: PHONE })),
    ];
    await runFrames(browser, request, lang, frames, file);
    if (lang === 'en') {
      // CD-2, CD-3: the customer display (the screen draws both languages itself; en only)
      const path = join(SHOTS, file);
      const results = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>) : {};
      await customerDisplay(browser, request, results);
      writeFileSync(path, JSON.stringify(results, null, 2) + '\n');
    }
  });
}
