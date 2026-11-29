import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import type { Lang } from '../02b-support';
import { signInOn, hub } from '../02b-support';
import { advanceHub } from '../shots/shots-support';
import type {} from '../../src/features/desk/DeskRoute'; // window.__POS_DESK_FIXTURE__
import type {} from '../../src/features/desk/devices/PhoneRoute'; // window.__POS_DESK_U4_FIXTURE__

// 05-DESK build shots, lane U4 (05 v1.0.43 DU-25, DU-26; 05a v1.0.11 CD-2, CD-3; owner proof, never the gate): the
// other devices drawn by the running client on the demo hub (e2e/shots/demo-setup.ts) — the tablet desk at 1280 × 800
// (Counter tablet, Sana), the approver's phone at 390 × 844 (Sana's phone), the customer display at 1920 × 1080 — their
// data from the PHASE 1 fixtures (window.__POS_DESK_FIXTURE__ → data/fixture.ts, window.__POS_DESK_U4_FIXTURE__ →
// data/devices-fixture.ts), saved to docs/design/handoff/05-desk/build-shots/<Frame>.png with the pixel difference
// against design/screens/<Frame>.png (results-u4-<lang>.json). Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.desk-shots.config.ts desk-shots-u4 --trace off

const HERE = dirname(fileURLToPath(import.meta.url));
const HANDOFF = process.env['POS_DESK_HANDOFF'] ?? join(HERE, '../../../../docs/design/handoff/05-desk');
const SHOTS = join(HERE, '../../../../docs/design/handoff/05-desk/build-shots');
const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT, the frames' clock

type Step = (page: Page) => Promise<void>;
interface Frame {
  name: string;
  route: string;
  steps?: Step;
}

const settle = (page: Page, ms = 350) => page.waitForTimeout(ms);
const openT7: Step = async (page) => {
  await page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: /^T7$/ }) }).first().click();
  await settle(page, 750);
};
const pinKeys = async (page: Page, digits: string) => {
  for (const d of digits) await page.locator('.tk-keypad button', { hasText: new RegExp(`^${d}$`) }).click();
};

const TABLET: Frame[] = [
  { name: 'TabletDesk', route: '/bills', steps: openT7 },
  {
    name: 'TabletPayAtTable',
    route: '/bills',
    steps: async (page) => {
      await openT7(page);
      await page.locator('.dk-u4-bar .tk-btn--ok').click();
      await settle(page);
      await page.locator('.dk-method').first().click();
      await settle(page);
      await page.locator('.tk-tendered input').fill('10000');
    },
  },
];

const PHONE_EN: Frame[] = [
  { name: 'PhoneApprove', route: '/approve' },
  {
    name: 'PhoneApprovePin',
    route: '/approve',
    steps: async (page) => {
      await page.locator('.ph-acts .tk-btn--ok').click();
      await pinKeys(page, '12');
    },
  },
  {
    name: 'PhoneVariance',
    route: '/approve',
    steps: async (page) => {
      await page.locator('.ph-acts .tk-btn--ok').click();
      await pinKeys(page, '1234');
      await page.locator('.dk-u4-pinok').click();
      await settle(page, 600);
    },
  },
  { name: 'PhoneToVerify', route: '/to-verify' },
];
const PHONE_UR: Frame[] = [{ name: 'PhoneApproveUrdu', route: '/approve' }];

/** the share of pixels whose largest channel difference is over 24 (0 – 100), as desk-shots.spec.ts */
async function diffPct(browser: Browser, a: string, b: string): Promise<number> {
  const page = await browser.newPage();
  try {
    const da = `data:image/png;base64,${readFileSync(a).toString('base64')}`;
    const db = `data:image/png;base64,${readFileSync(b).toString('base64')}`;
    return await page.evaluate(
      async ([x, y]) => {
        const load = (src: string) =>
          new Promise<HTMLImageElement>((res, rej) => {
            const i = new Image();
            i.onload = () => res(i);
            i.onerror = rej;
            i.src = src;
          });
        const [ia, ib] = await Promise.all([load(x!), load(y!)]);
        const w = Math.min(ia.width, ib.width);
        const h = Math.min(ia.height, ib.height);
        const px = (img: HTMLImageElement) => {
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const g = c.getContext('2d')!;
          g.drawImage(img, 0, 0, w, h);
          return g.getImageData(0, 0, w, h).data;
        };
        const pa = px(ia);
        const pb = px(ib);
        let bad = 0;
        for (let i = 0; i < pa.length; i += 4) {
          const d = Math.max(Math.abs(pa[i]! - pb[i]!), Math.abs(pa[i + 1]! - pb[i + 1]!), Math.abs(pa[i + 2]! - pb[i + 2]!));
          if (d > 24) bad += 1;
        }
        return Math.round((bad / (w * h)) * 10_000) / 100;
      },
      [da, db] as const,
    );
  } finally {
    await page.close();
  }
}

async function shoot(browser: Browser, page: Page, name: string, results: Record<string, number | string>) {
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await settle(page);
  const out = join(SHOTS, `${name}.png`);
  await page.screenshot({ path: out });
  results[name] = await diffPct(browser, out, join(HANDOFF, 'design/screens', `${name}.png`));
}

async function frameAt(page: Page, f: Frame, root: string) {
  await page.evaluate(() => (window.location.hash = '#/inbox'));
  await settle(page, 300);
  await page.evaluate((r) => (window.location.hash = `#${r}`), f.route);
  await expect(page.locator(root)).toBeVisible({ timeout: 15_000 });
  await settle(page, 700);
  if (f.steps) await f.steps(page);
}

async function device(browser: Browser, size: { width: number; height: number }, mobile: boolean): Promise<BrowserContext> {
  return browser.newContext({ viewport: size, isMobile: mobile, hasTouch: mobile, locale: 'en-GB', timezoneId: 'Asia/Karachi' });
}

/** the frame's QR (design/CustomerDisplayQR.dc.html) served as the owner's uploaded image of the fixture mode */
function frameQr(): string {
  const html = readFileSync(join(HANDOFF, 'design/CustomerDisplayQR.dc.html'), 'utf8');
  const svg = /<div class="tk-qr-img"[^>]*>(<svg[\s\S]*?<\/svg>)/.exec(html)?.[1] ?? '<svg xmlns="http://www.w3.org/2000/svg"/>';
  return svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
}

for (const lang of ['en', 'ur'] as const satisfies readonly Lang[]) {
  test(`05-DESK U4 build shots (${lang})`, async ({ browser }) => {
    test.setTimeout(600_000);
    mkdirSync(SHOTS, { recursive: true });
    if (lang === 'en') await advanceHub(74 * 60_000); // 12:50 → 2:04 PM, the frames' clock
    const results: Record<string, number | string> = {};
    const run = async (frames: Frame[], ctx: BrowserContext, who: 'tablet' | 'phone', root: string) => {
      const page = await ctx.newPage();
      await page.addInitScript(([now]) => {
        window.__POS_DESK_FIXTURE__ = { scenario: 'normal', now: Number(now) };
        window.__POS_DESK_U4_FIXTURE__ = { now: Number(now) };
      }, [String(NOW)] as const);
      await signInOn(page, who === 'tablet' ? hub().device : hub().phone, lang, 'Sana');
      for (const f of frames) {
        try {
          await frameAt(page, f, root);
          await shoot(browser, page, f.name, results);
        } catch (e) {
          results[f.name] = `failed: ${(e as Error).message.split('\n')[0]}`;
        }
      }
      await ctx.close();
    };

    // DU-26: the tablet desk (en: the frames are English)
    if (lang === 'en') await run(TABLET, await device(browser, { width: 1280, height: 800 }, false), 'tablet', '.dk-root--tablet');
    // DU-25: the approver's phone
    await run(lang === 'en' ? PHONE_EN : PHONE_UR, await device(browser, { width: 390, height: 844 }, true), 'phone', '.dk-u4-phone');

    // CD-2, CD-3: the customer display (the screen draws both languages itself; en only)
    if (lang === 'en') {
      const ctx = await device(browser, { width: 1920, height: 1080 }, false);
      await ctx.route('**/assets/payment-qr/**', (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: frameQr() }));
      const display = await ctx.newPage();
      await display.goto(`${hub().baseURL}/staff/?lang=en#/customer-display`);
      await expect(display.locator('.cd')).toBeVisible({ timeout: 15_000 });
      const desk = await ctx.newPage();
      await desk.goto(`${hub().baseURL}/staff/?lang=en#/customer-display`);
      const post = (msg: unknown) =>
        desk.evaluate((m) => {
          const c = new BroadcastChannel('pos-customer-display');
          c.postMessage(m);
          c.close();
        }, msg);
      const qr = { v: 1, kind: 'pay_qr', bill_ref: { seating_id: 'seat-T7' }, mode_id: 'easypaisa', mode_name: 'Easypaisa', amount_minor: 599_600, qr_url: '/assets/payment-qr/easypaisa?v=fixture', lang: 'en' };
      try {
        await post(qr);
        await expect(display.locator('.cd-u4-qr img')).toBeVisible();
        await shoot(browser, display, 'CustomerDisplayQR', results);
        await post({ v: 1, kind: 'paid', lines: [], total_minor: 599_600, ready_by_ms: null, lang: 'en' });
        await expect(display.locator('.cd-u4-thanks')).toBeVisible();
        await shoot(browser, display, 'CustomerDisplayThanks', results);
      } catch (e) {
        results['CustomerDisplay'] = `failed: ${(e as Error).message.split('\n')[0]}`;
      }
      await ctx.close();
    }
    writeFileSync(join(SHOTS, `results-u4-${lang}.json`), JSON.stringify(results, null, 2) + '\n');
  });
}
