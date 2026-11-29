import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { Lang } from '../02b-support';
import { shiftOpen, signInOn, hub } from '../02b-support';
import { advanceHub } from '../shots/shots-support';

// 05-DESK build shots (05 v1.0.43; owner proof, never the gate): every U1 frame drawn by the running client on the
// demo hub (e2e/shots/demo-setup.ts: Sana at Counter 1), the desk's data from the PHASE 1 fixture scenario of the frame
// (window.__POS_DESK_FIXTURE__), saved to docs/design/handoff/05-desk/build-shots/<Frame>.png at the frame's size, with
// the pixel difference against design/screens/<Frame>.png (results-<lang>.json → REPORT.md). Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.desk-shots.config.ts --trace off

const HERE = dirname(fileURLToPath(import.meta.url));
const HANDOFF = process.env['POS_DESK_HANDOFF'] ?? join(HERE, '../../../../docs/design/handoff/05-desk');
const SHOTS = join(HERE, '../../../../docs/design/handoff/05-desk/build-shots');
const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT, the frames' clock

type Step = (page: Page) => Promise<void>;
interface Frame {
  name: string;
  scenario?: string;
  open?: string;
  steps?: Step;
  /** a frame shot before the person's shift opens */
  noShift?: boolean;
}

const settle = (page: Page, ms = 350) => page.waitForTimeout(ms);
const key = async (page: Page, k: string) => {
  await page.keyboard.press(k);
  await settle(page, 60);
};
const keys = async (page: Page, s: string) => {
  for (const ch of s) await key(page, ch);
};
const openRow = async (page: Page, id: string) => {
  await page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^${id.replace(/[+]/g, '\\+')}$`) }) }).first().click();
  await settle(page, 750); // past the 600 ms key lock
};
const note = (page: Page, label: string) => page.locator('.tk-notes button', { hasText: label }).first().click();

const T7 = (extra?: Step): Step => async (page) => {
  await openRow(page, 'T7');
  if (extra) await extra(page);
};
const cash = (gave: string, o: { enter?: boolean } = {}): Step => async (page) => {
  await key(page, '/');
  await note(page, gave);
  if (o.enter) {
    await key(page, 'Enter');
    await settle(page, 600);
  }
};
const typed = (digits: string, o: { enter?: boolean } = {}): Step => async (page) => {
  await key(page, '/');
  await keys(page, digits);
  if (o.enter) await key(page, 'Enter');
};

const FRAMES_EN: Frame[] = [
  { name: 'DeskNoShift', scenario: 'no_shift', noShift: true, steps: T7() },
  { name: 'DeskHome' },
  { name: 'DeskEmpty', scenario: 'empty' },
  { name: 'DeskBill', steps: T7() },
  { name: 'Main', steps: T7(cash('Rs 10,000')) },
  { name: 'DeskPayCash', steps: T7(cash('Rs 10,000')) },
  { name: 'DeskPayCashShort', steps: T7(typed('6000')) },
  { name: 'DeskPaid', steps: T7(cash('Rs 10,000', { enter: true })) },
  { name: 'DeskPrintFailed', scenario: 'print_failed', steps: T7(cash('Rs 10,000', { enter: true })) },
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
  { name: 'DeskBlocked', steps: async (p) => (await openRow(p, 'T2'), await cash('Rs 5,000')(p)) },
  { name: 'DeskTotalChanged', scenario: 'total_changed', steps: T7(cash('Rs 10,000', { enter: true })) },
  { name: 'DeskRush', scenario: 'rush', steps: async (p) => (await openRow(p, 'T4+T5'), await cash('Rs 2,500')(p)) },
  { name: 'DeskSearch', scenario: 'search', steps: T7(async (p) => keys(p, '7')) },
  { name: 'DeskSearchPhone', scenario: 'search', steps: async (p) => (await openRow(p, '57'), await keys(p, '8812')) },
  { name: 'DeskOffline', scenario: 'offline', steps: T7() },
  { name: 'DeskError', scenario: 'error', open: 'T7', steps: async (p) => (await settle(p, 750), await cash('Rs 10,000', { enter: true })(p)) },
  { name: 'DeskPayQR', steps: T7(async (p) => (await key(p, '-'), await keys(p, 'TID 7041 3392 18'))) },
  { name: 'DeskServiceCharge', steps: T7(async (p) => (await p.locator('.dk-svc__b').click(), await settle(p, 500))) },
  { name: 'DeskScanOpened', steps: async (p) => (await keys(p, 'POSB:S-SEAT-T7'), await key(p, 'Enter'), await settle(p, 500)) },
  { name: 'DeskCashDrop', scenario: 'drop_prompt', steps: T7() },
  { name: 'DeskCashConfirm', steps: T7(typed('66240', { enter: true })) },
  { name: 'DeskDrawerOther', scenario: 'drawer_other', steps: T7() },
  { name: 'DeskPaidElsewhere', scenario: 'paid_elsewhere', steps: T7(cash('Rs 10,000', { enter: true })) },
  { name: 'CardDeclinedCheck', steps: T7(async (p) => (await key(p, '*'), await keys(p, '48K291'), await p.locator('.dk-pay__f .tk-btn--lg').click())) },
];

const FRAMES_UR: Frame[] = [
  { name: 'DeskUrdu', steps: T7(cash('Rs 10,000')) },
  { name: 'DeskRushUrdu', scenario: 'rush', steps: async (p) => (await openRow(p, 'T4+T5'), await cash('Rs 2,500')(p)) },
  { name: 'DeskCardUrdu', steps: T7(async (p) => (await key(p, '*'), await keys(p, '48K291'))) },
  { name: 'DeskPayQRUrdu', steps: T7(async (p) => (await key(p, '-'), await keys(p, 'TID 7041 3392 18'))) },
];

/** the share of pixels whose largest channel difference is over 24 (0 – 100), drawn in a blank page's canvas */
async function diffPct(browser: Browser, a: string, b: string, crop: { ay: number; by: number; h: number } | null = null): Promise<number> {
  const page = await browser.newPage();
  try {
    const da = `data:image/png;base64,${readFileSync(a).toString('base64')}`;
    const db = `data:image/png;base64,${readFileSync(b).toString('base64')}`;
    return await page.evaluate(
      async ([x, y, c]) => {
        const cut = c === '' ? null : (JSON.parse(c!) as { ay: number; by: number; h: number });
        const load = (src: string) =>
          new Promise<HTMLImageElement>((res, rej) => {
            const i = new Image();
            i.onload = () => res(i);
            i.onerror = rej;
            i.src = src;
          });
        const [ia, ib] = await Promise.all([load(x!), load(y!)]);
        const w = Math.min(ia.width, ib.width);
        const h = cut === null ? Math.min(ia.height, ib.height) : cut.h;
        const px = (img: HTMLImageElement, y0: number) => {
          const cv = document.createElement('canvas');
          cv.width = w;
          cv.height = h;
          const g = cv.getContext('2d')!;
          g.drawImage(img, 0, -y0);
          return g.getImageData(0, 0, w, h).data;
        };
        const pa = px(ia, cut?.ay ?? 0);
        const pb = px(ib, cut?.by ?? 0);
        let bad = 0;
        for (let i = 0; i < pa.length; i += 4) {
          const d = Math.max(Math.abs(pa[i]! - pb[i]!), Math.abs(pa[i + 1]! - pb[i + 1]!), Math.abs(pa[i + 2]! - pb[i + 2]!));
          if (d > 24) bad += 1;
        }
        return Math.round((bad / (w * h)) * 10_000) / 100;
      },
      [da, db, crop === null ? '' : JSON.stringify(crop)] as const,
    );
  } finally {
    await page.close();
  }
}

async function frameAt(page: Page, f: Frame, lang: Lang) {
  await page.evaluate(([scenario, now, open]) => {
    window.__POS_DESK_FIXTURE__ = { scenario: scenario as never, now: Number(now), ...(open ? { open } : {}) };
    window.location.hash = '#/inbox';
  }, [f.scenario ?? 'normal', String(NOW), f.open ?? ''] as const);
  await settle(page, 300);
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await expect(page.locator('.dk-root')).toBeVisible({ timeout: 15_000 });
  await settle(page, 700);
  if (f.steps) await f.steps(page);
  // the shell's sign-in / shift toasts leave before a capture
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await settle(page);
  void lang;
}

for (const lang of ['en', 'ur'] as const) {
  test(`05-DESK U1 build shots (${lang})`, async ({ page, browser }) => {
    test.setTimeout(600_000);
    mkdirSync(SHOTS, { recursive: true });
    if (lang === 'en') await advanceHub(74 * 60_000); // 12:50 → 2:04 PM, the frames' clock
    // the fixture is read at the desk's mount; set before any page script runs, too
    await page.addInitScript(([now]) => (window.__POS_DESK_FIXTURE__ = { scenario: 'normal', now: Number(now) }), [String(NOW)] as const);
    await signInOn(page, hub().kiosk, lang, 'Sana');
    const results: Record<string, string> = {};
    const frames = lang === 'en' ? FRAMES_EN : FRAMES_UR;
    let shiftIsOpen = false;
    for (const f of frames) {
      if (!f.noShift && !shiftIsOpen) {
        await shiftOpen(page, lang);
        shiftIsOpen = true;
      }
      try {
        await frameAt(page, f, lang);
        const out = join(SHOTS, `${f.name}.png`);
        await page.screenshot({ path: out });
        const ref = join(HANDOFF, 'design/screens', `${f.name === 'Main' ? 'DeskPayCash' : f.name}.png`);
        // full frame, and the desk body under the bar aligned (the shell bar is 02b-TK as built: 80 px here, 76 in the frames)
        results[f.name] = `${await diffPct(browser, out, ref)} / body ${await diffPct(browser, out, ref, { ay: 80, by: 76, h: 1000 })}`;
      } catch (e) {
        results[f.name] = `failed: ${(e as Error).message.split('\n')[0]}`;
      }
    }
    writeFileSync(join(SHOTS, `results-${lang}.json`), JSON.stringify(results, null, 2) + '\n');
  });
}
