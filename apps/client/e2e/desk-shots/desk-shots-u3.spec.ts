import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { Lang } from '../02b-support';
import { signInOn, hub } from '../02b-support';
import { advanceHub } from '../shots/shots-support';
import type {} from '../../src/features/desk/manager/fixture-switch'; // window.__POS_DESK_U3_FIXTURE__

// 05-DESK build shots, lane U3 (05 v1.0.43 DU-20 – DU-24; owner proof, never the gate): My shift and Manager tools
// drawn by the running client on the demo hub (e2e/shots/demo-setup.ts: Sana, owner role, at Counter 1), their data
// from the PHASE 1 fixture (window.__POS_DESK_U3_FIXTURE__ → data/manager-fixture.ts), saved to
// docs/design/handoff/05-desk/build-shots/<Frame>.png with the pixel difference against design/screens/<Frame>.png
// (results-u3-<lang>.json). Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.desk-shots.config.ts desk-shots-u3 --trace off

const HERE = dirname(fileURLToPath(import.meta.url));
const HANDOFF = process.env['POS_DESK_HANDOFF'] ?? join(HERE, '../../../../docs/design/handoff/05-desk');
const SHOTS = join(HERE, '../../../../docs/design/handoff/05-desk/build-shots');
const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT, the frames' clock

type Step = (page: Page) => Promise<void>;
interface Frame {
  name: string;
  route: string;
  scenario?: 'normal' | 'ready' | 'offline';
  steps?: Step;
}

const settle = (page: Page, ms = 350) => page.waitForTimeout(ms);
const key = async (page: Page, k: string) => {
  await page.keyboard.press(k);
  await settle(page, 40);
};
/** the frame's count (gen/frames_flows.py NOTES): each row picked, its count typed; then `sel` picked */
const count =
  (sel: number): Step =>
  async (page) => {
    const rows = page.locator('.dk-cnt');
    const counts = ['4', '23', '11', '47', '18', '12', '9', '70'];
    for (const [i, n] of counts.entries()) {
      await rows.nth(i).click();
      for (const ch of n) await key(page, ch);
    }
    await rows.nth(sel).click();
  };
const closeShift: Step = async (page) => {
  await count(3)(page);
  await key(page, 'Enter');
  await page.locator('.tk-dlg__acts .tk-btn--primary').click();
  await settle(page, 500);
  await page.locator('.dk-reasons button').first().click();
  await page.locator('.dk-fld input').fill('Gave 1000 instead of 500 at T6, I think');
};
const typeClose: Step = async (page) => {
  await page.locator('#dk-close-word').fill('CLOSE');
};

const FRAMES_EN: Frame[] = [
  { name: 'ShiftClose', route: '/shift', steps: count(3) },
  { name: 'ShiftCloseConfirm', route: '/shift', steps: async (p) => (await count(3)(p), await key(p, 'Enter')) },
  { name: 'ShiftCloseResult', route: '/shift', steps: closeShift },
  {
    name: 'ShiftHandover',
    route: '/shift',
    steps: async (p) => {
      await p.locator('.dk-h .tk-btn--lg').last().click();
      await settle(p, 400);
      await p.locator('.dk-fld .dk-reasons button').first().click();
      await count(1)(p);
    },
  },
  { name: 'ManagerHome', route: '/manager' },
  { name: 'ManagerOffline', route: '/manager', scenario: 'offline' },
  { name: 'TodaySoFar', route: '/reports' },
  { name: 'ClosedDays', route: '/days' },
  { name: 'MoneyTrail', route: '/trail' },
  { name: 'ToVerify', route: '/to-verify' },
  { name: 'DayCloseChecklist', route: '/day-close' },
  { name: 'DayCloseReady', route: '/day-close', scenario: 'ready', steps: typeClose },
  { name: 'DayCloseDone', route: '/day-close', scenario: 'ready', steps: async (p) => (await typeClose(p), await p.locator('.dk-zone .tk-btn--danger').click(), await settle(p, 600)) },
];

const FRAMES_UR: Frame[] = [
  { name: 'ShiftCloseUrdu', route: '/shift', steps: count(3) },
  { name: 'ManagerHomeUrdu', route: '/manager' },
  { name: 'DayCloseUrdu', route: '/day-close' },
];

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

async function frameAt(page: Page, f: Frame) {
  await page.evaluate(([scenario, now]) => {
    window.__POS_DESK_U3_FIXTURE__ = { scenario: scenario as never, now: Number(now) };
    window.location.hash = '#/inbox';
  }, [f.scenario ?? 'normal', String(NOW)] as const);
  await settle(page, 300);
  await page.evaluate((r) => (window.location.hash = `#${r}`), f.route);
  await expect(page.locator('.dk-root')).toBeVisible({ timeout: 15_000 });
  await settle(page, 700);
  if (f.steps) await f.steps(page);
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await settle(page);
}

for (const lang of ['en', 'ur'] as const satisfies readonly Lang[]) {
  test(`05-DESK U3 build shots (${lang})`, async ({ page, browser }) => {
    test.setTimeout(600_000);
    mkdirSync(SHOTS, { recursive: true });
    if (lang === 'en') await advanceHub(74 * 60_000); // 12:50 → 2:04 PM, the frames' clock
    await page.addInitScript(([now]) => (window.__POS_DESK_U3_FIXTURE__ = { scenario: 'normal', now: Number(now) }), [String(NOW)] as const);
    await signInOn(page, hub().kiosk, lang, 'Sana');
    const results: Record<string, number | string> = {};
    for (const f of lang === 'en' ? FRAMES_EN : FRAMES_UR) {
      try {
        await frameAt(page, f);
        const out = join(SHOTS, `${f.name}.png`);
        await page.screenshot({ path: out });
        results[f.name] = await diffPct(browser, out, join(HANDOFF, 'design/screens', `${f.name}.png`));
      } catch (e) {
        results[f.name] = `failed: ${(e as Error).message.split('\n')[0]}`;
      }
    }
    writeFileSync(join(SHOTS, `results-u3-${lang}.json`), JSON.stringify(results, null, 2) + '\n');
  });
}
