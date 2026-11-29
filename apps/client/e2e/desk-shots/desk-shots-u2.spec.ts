import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { Lang } from '../02b-support';
import { shiftOpen, signInOn, hub } from '../02b-support';
import { advanceHub } from '../shots/shots-support';

// 05-DESK build shots, lane U2 (05 v1.0.42 DU-4, DU-15 – DU-19; owner proof, never the gate): the desk-flows frames
// drawn by the running client on the demo hub, the data from the PHASE 1 flows fixture
// (window.__POS_DESK_FIXTURE__ { scenario, now, flows }; the manager's phone = window.__POS_DESK_FX__.approve), saved
// to docs/design/handoff/05-desk/build-shots/<Frame>.png with the pixel difference against design/screens/<Frame>.png
// (results-u2-<lang>.json). The same harness as desk-shots.spec.ts. Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.desk-shots.config.ts desk-shots-u2 --trace off

const HERE = dirname(fileURLToPath(import.meta.url));
const HANDOFF = process.env['POS_DESK_HANDOFF'] ?? join(HERE, '../../../../docs/design/handoff/05-desk');
const SHOTS = join(HERE, '../../../../docs/design/handoff/05-desk/build-shots');
const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT, the frames' clock

type Step = (page: Page) => Promise<void>;
interface Frame {
  name: string;
  scenario?: string;
  flows?: 'none' | 'paid_today' | 'mixed' | 'reopened' | 'returned';
  /** the page clock of this frame (MixedPay: 2:06:38 PM, "Undo · 1:22 left") */
  now?: number;
  steps?: Step;
}

const settle = (page: Page, ms = 350) => page.waitForTimeout(ms);
const key = async (page: Page, k: string) => {
  await page.keyboard.press(k);
  await settle(page, 60);
};
const keys = async (page: Page, s: string) => {
  for (const ch of s) await key(page, ch);
};
const click = async (page: Page, sel: string, text?: string) => {
  const l = text === undefined ? page.locator(sel) : page.locator(sel, { hasText: text });
  await l.first().click();
  await settle(page, 250);
};
const nth = async (page: Page, sel: string, i: number) => {
  await page.locator(sel).nth(i).click();
  await settle(page, 250);
};
const fill = async (page: Page, sel: string, value: string) => {
  await page.locator(sel).first().fill(value);
  await settle(page, 150);
};
const openRow = async (page: Page, id: string) => {
  await page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^${id.replace(/[+]/g, '\\+')}$`) }) }).first().click();
  await settle(page, 750); // past the 600 ms key lock
};
const approve = async (page: Page) => {
  await page.evaluate(() => window.__POS_DESK_FX__?.approve());
  await settle(page, 700);
};

// language-free selectors (the Urdu frames take the same steps)
const split3: Step = async (p) => {
  await openRow(p, 'T7');
  await key(p, 'S');
  await nth(p, '.tk-sheet .dk-chips button', 1);
};
const splitPay: Step = async (p) => {
  await split3(p);
  await click(p, '[data-split-go]');
  await settle(p, 500);
  await key(p, '/');
  await nth(p, '.tk-notes button', 0);
  await key(p, 'Enter');
  await settle(p, 700);
  await key(p, '*');
  await keys(p, '73Q06');
};
const discount10: Step = async (p) => {
  await openRow(p, 'T7');
  await nth(p, '.dk-acts .tk-btn', 1);
  await nth(p, '.tk-sheet .dk-seg button', 1);
  await fill(p, '.tk-sheet .dk-in input', '10');
  await nth(p, '.tk-sheet .dk-reasons button', 0);
};
const paidT7: Step = async (p) => {
  await nth(p, '.dk-rail__top .dk-seg button', 1);
  await settle(p, 400);
  await nth(p, '.dk-list .dk-row', 0);
  await settle(p, 750);
};
const petty: Step = async (p) => {
  await nth(p, '.dk-dock .tk-btn', 1);
  await settle(p, 400);
};
const field = (label: string) => `.tk-sheet input[aria-label="${label}"]`;

const FRAMES_EN: Frame[] = [
  { name: 'SplitSheet', steps: split3 },
  {
    name: 'SplitItems',
    steps: async (p) => {
      await split3(p);
      await nth(p, '.tk-sheet .dk-seg button', 1);
      // frame: Karahi 1 · Seekh 2 · Naan 1 / 2 / – · Raita 1 / – · Paye 3 · Soft drink 3
      const plan = [0, 1, 0, 1, -1, 0, -1, 2, 2, 2];
      for (const [i, k] of plan.entries()) if (k >= 0) await p.locator('.tk-sheet .dk-ln').nth(i).locator('button').nth(k).click();
      await settle(p);
    },
  },
  { name: 'SplitPay', steps: splitPay },
  { name: 'DiscountSheet', steps: discount10 },
  { name: 'DiscountWaiting', steps: async (p) => (await discount10(p), await click(p, '[data-disc-ask]'), await settle(p, 700)) },
  { name: 'DiscountApproved', steps: async (p) => (await discount10(p), await click(p, '[data-disc-ask]'), await settle(p, 500), await approve(p), await openRow(p, 'T7')) },
  { name: 'PaidToday', flows: 'paid_today', steps: paidT7 },
  { name: 'PaidTodaySearch', flows: 'paid_today', steps: async (p) => (await paidT7(p), await keys(p, '419'), await settle(p, 500)) },
  {
    name: 'ReopenSheet',
    flows: 'paid_today',
    steps: async (p) => {
      await paidT7(p);
      await nth(p, '.dk-pay__f .tk-btn', 2);
      await nth(p, '.tk-sheet .dk-reasons button', 2);
      await fill(p, '.tk-sheet .dk-in input', 'Paye returned — too cold');
      await click(p, '.tk-sheet__f .tk-btn--primary');
      await settle(p, 500);
    },
  },
  { name: 'ReopenGiveBack', flows: 'reopened', steps: paidT7 },
  {
    name: 'ReturnItemSheet',
    flows: 'paid_today',
    steps: async (p) => {
      await paidT7(p);
      await nth(p, '.dk-pay__f .tk-btn', 1);
      await p.locator('.tk-sheet .dk-ln').nth(4).locator('button').nth(1).click();
      await nth(p, '.tk-sheet .dk-reasons button', 0);
      await click(p, '[data-ret-ask]');
      await settle(p, 500);
    },
  },
  { name: 'ReturnGiveBack', flows: 'returned', steps: paidT7 },
  { name: 'MixedPay', flows: 'mixed', now: NOW + 158_000, steps: async (p) => (await openRow(p, 'T7'), await key(p, '/'), await nth(p, '.tk-notes button', 0)) },
  {
    name: 'FixCardCode',
    flows: 'mixed',
    now: NOW + 158_000,
    steps: async (p) => {
      await openRow(p, 'T7');
      await key(p, '/');
      await nth(p, '.tk-notes button', 0);
      await nth(p, '.dk-pay .dk-person--done button', 0);
      await keys(p, '48K291');
    },
  },
  {
    name: 'PettySheet',
    steps: async (p) => {
      await petty(p);
      await nth(p, '.tk-sheet .dk-reasons button', 0);
      await fill(p, field('Amount'), '400');
      await fill(p, field('Paid to (optional)'), 'Ice factory boy');
    },
  },
  {
    name: 'PettyWaiting',
    steps: async (p) => {
      await petty(p);
      await nth(p, '.tk-sheet .dk-reasons button', 2);
      await fill(p, field('Amount'), '6500');
      await fill(p, field('Paid to (optional)'), 'Gas agency');
      await click(p, '.tk-sheet__f .tk-btn--primary');
      await settle(p, 500);
    },
  },
  {
    name: 'PettyAdvance',
    steps: async (p) => {
      await petty(p);
      await nth(p, '.tk-sheet .dk-seg button', 2);
      await settle(p, 500);
      await nth(p, '.tk-sheet .dk-reasons--5 button', 0);
      await fill(p, field('Amount'), '2000');
      await fill(p, field('Note (optional)'), 'Rickshaw fare, back tomorrow');
      await settle(p, 400);
    },
  },
  {
    name: 'AdvanceSettle',
    steps: async (p) => {
      await petty(p);
      await nth(p, '.tk-sheet .dk-seg button', 2);
      await settle(p, 500);
      await nth(p, '.tk-sheet .dk-reasons--5 button', 0);
      await settle(p, 400);
      await click(p, '.tk-sheet .dk-kv .tk-btn');
      await fill(p, '.tk-sheet .dk-grid2 input', '300');
      await fill(p, field('Note (optional)'), 'Rickshaw + lunch, 300 returned');
      await click(p, '.tk-sheet__f .tk-btn--primary');
      await settle(p, 500);
    },
  },
  { name: 'DrawerOpen', steps: async (p) => (await nth(p, '.dk-dock .tk-btn', 0), await nth(p, '.tk-dlg .dk-reasons button', 0)) },
  {
    name: 'CashDropSheet',
    scenario: 'drop_prompt',
    steps: async (p) => {
      await click(p, '.tk-banner .tk-btn--primary');
      await nth(p, '.tk-sheet .dk-chips button', 1);
      await fill(p, '.tk-sheet .dk-in input.mono', 'BAG-0412');
    },
  },
];

const FRAMES_UR: Frame[] = [
  { name: 'SplitUrdu', steps: splitPay },
  { name: 'DiscountUrdu', steps: discount10 },
  { name: 'ReturnGiveBackUrdu', flows: 'returned', steps: paidT7 },
];

/** the share of pixels whose largest channel difference is over 24 (0 – 100), drawn in a blank page's canvas */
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

async function frameAt(page: Page, f: Frame, lang: Lang) {
  await page.evaluate(
    ([scenario, now, flows]) => {
      window.__POS_DESK_FIXTURE__ = { scenario: scenario as never, now: Number(now), flows: flows as never };
      window.location.hash = '#/inbox';
    },
    [f.scenario ?? 'normal', String(f.now ?? NOW), f.flows ?? 'none'] as const,
  );
  await settle(page, 300);
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await expect(page.locator('.dk-root')).toBeVisible({ timeout: 15_000 });
  await settle(page, 700);
  if (f.steps) await f.steps(page);
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await settle(page);
  void lang;
}

for (const lang of ['en', 'ur'] as const) {
  test(`05-DESK U2 build shots (${lang})`, async ({ page, browser }) => {
    test.setTimeout(600_000);
    mkdirSync(SHOTS, { recursive: true });
    if (lang === 'en') await advanceHub(74 * 60_000); // 12:50 → 2:04 PM, the frames' clock
    await page.addInitScript(([now]) => (window.__POS_DESK_FIXTURE__ = { scenario: 'normal', now: Number(now) }), [String(NOW)] as const);
    await signInOn(page, hub().kiosk, lang, 'Sana');
    await shiftOpen(page, lang);
    const results: Record<string, number | string> = {};
    for (const f of lang === 'en' ? FRAMES_EN : FRAMES_UR) {
      try {
        await frameAt(page, f, lang);
        const out = join(SHOTS, `${f.name}.png`);
        await page.screenshot({ path: out });
        results[f.name] = await diffPct(browser, out, join(HANDOFF, 'design/screens', `${f.name}.png`));
      } catch (e) {
        results[f.name] = `failed: ${(e as Error).message.split('\n')[0]}`;
      }
    }
    writeFileSync(join(SHOTS, `results-u2-${lang}.json`), JSON.stringify(results, null, 2) + '\n');
  });
}
