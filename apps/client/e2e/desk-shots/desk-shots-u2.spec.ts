import { test, type Page } from '@playwright/test';
import type { Lang } from '../02b-support';
import { settle } from './desk-scene';
import { click, fill, key, keys, KIOSK, nth, openRow, runFrames, type Frame, type Step } from './desk-run';

// 05-DESK build shots, lane U2 (05 v1.0.43 DU-4, DU-15 – DU-19; owner proof, never the gate), PHASE 2: the desk-flows
// frames drawn by the running client on the REAL api (data/flows-live.ts) of a demo hub per frame (desk-run.ts), the
// bills seeded through the hub's commands (desk-scene.ts `lunch`; Paid today, a reopen or a return asked by Sana and
// approved by the manager Imran on his phone with his PIN, an advance Sana gave), saved to
// docs/design/handoff/05-desk/build-shots/<Frame>.png with the pixel difference against design/screens/<Frame>.png
// (results-u2-<lang>.json). Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.desk-shots.config.ts desk-shots-u2 --trace off

// language-free selectors (the Urdu frames take the same steps)
const split3: Step = async (p) => {
  await openRow(p, 'T7');
  await key(p, 'S');
  await nth(p, '.tk-sheet .dk-chips button', 1);
};
const splitPay: Step = async (p, s) => {
  await split3(p, s);
  await click(p, '[data-split-go]');
  await settle(p, 500);
  await key(p, '/');
  await nth(p, '.tk-notes button', 0);
  await key(p, 'Enter');
  await settle(p, 900);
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
  await settle(p, 600);
  // ⚠️ 05 v1.0.47 (F23): the rail also lists the cashier's own waiting requests — open T7's paid row by its id
  await openRow(p, 'T7');
};
/** ⚠️ 05 v1.0.45 DU-39 (U-6): the return asked at THIS desk (Paye, "Cold / not fresh"), Imran approves on his phone
 *  (the hub's AnswerRequest), and the desk's give-back shows why and who from its own ask and the 01d answer */
const returnByDesk: Step = async (p, s) => {
  await paidT7(p, s);
  await nth(p, '.dk-pay__f .tk-btn', 1); // Return an item
  await settle(p, 500);
  await p.locator('.tk-sheet .dk-ln').nth(4).locator('button').nth(1).click();
  await nth(p, '.tk-sheet .dk-reasons button', 0);
  await p.locator('[data-ret-ask]').click();
  await settle(p, 800);
  await s.approveAll(/return/);
  await p.locator('.dk-pay .dk-why').waitFor({ state: 'visible', timeout: 15_000 });
  await settle(p, 600);
};
const petty: Step = async (p) => {
  await nth(p, '.dk-dock .tk-btn', 1);
  await settle(p, 400);
};
const field = (label: string) => `.tk-sheet input[aria-label="${label}"]`;
/** the invoice number of T7's receipt, as the hub numbered it (the frames' AC1-S000419) */
const t7Invoice = async (p: Page) => ((await p.locator('.dk-list .dk-row').first().locator('.mono, .dk-row__t').first().textContent()) ?? '').replace(/\D/g, '').slice(-3);

/** MixedPay / FixCardCode: Sana took Rs 3,000 by card (code 48K291) and Rs 1,000 in cash on T7 a moment ago */
const mixedSeed = async (s: Parameters<NonNullable<Frame['seed']>>[0]) => {
  await s.asSana(async (sana) => {
    await s.pay('T7', 'card', 300_000, { who: sana, reference: '48K291' });
    await s.pay('T7', 'cash', 100_000, { who: sana });
  });
};

const FRAMES_EN: Frame[] = [
  { name: 'SplitSheet', steps: split3 },
  {
    name: 'SplitItems',
    steps: async (p, s) => {
      await split3(p, s);
      await nth(p, '.tk-sheet .dk-seg button', 1);
      // frame: Karahi 1 · Seekh 2 · Naan 1 / 2 / – · Raita 1 / – · Paye 3 · Soft drink 3 (the hub's lines: one row per unit)
      const lines = p.locator('.tk-sheet .dk-ln');
      const plan = [0, 1, 0, 1, 1, -1, -1, -1, 0, -1, 2, 2, 2, 2, 2];
      for (const [i, k] of plan.entries()) if (k >= 0 && i < (await lines.count())) await lines.nth(i).locator('button').nth(k).click();
      await settle(p);
    },
  },
  { name: 'SplitPay', steps: splitPay },
  { name: 'DiscountSheet', steps: discount10 },
  { name: 'DiscountWaiting', steps: async (p, s) => (await discount10(p, s), await click(p, '[data-disc-ask]'), await settle(p, 900)) },
  {
    name: 'DiscountApproved',
    // Imran approves on his phone (AnswerRequest, PIN): the desk hears the answer
    steps: async (p, s) => {
      await discount10(p, s);
      await click(p, '[data-disc-ask]');
      await settle(p, 900);
      await s.approveAll(/discount/, { newest: true });
      // the desk's own "moved to Waiting for a manager" toast leaves first
      await settle(p, 6_000);
      await openRow(p, 'T7');
    },
  },
  { name: 'PaidToday', lunch: { paid: true }, steps: paidT7 },
  { name: 'PaidTodaySearch', lunch: { paid: true }, steps: async (p, s) => (await paidT7(p, s), await keys(p, await t7Invoice(p)), await settle(p, 600)) },
  {
    name: 'ReopenSheet',
    lunch: { paid: true },
    steps: async (p, s) => {
      await paidT7(p, s);
      await nth(p, '.dk-pay__f .tk-btn', 2);
      await nth(p, '.tk-sheet .dk-reasons button', 2);
      await fill(p, '.tk-sheet .dk-in input', 'Paye returned — too cold');
      await click(p, '.tk-sheet__f .tk-btn--primary');
      await settle(p, 900);
    },
  },
  // a reopened bill is open again: the hub lists it under To pay (bills-today `paid` no longer has it)
  { name: 'ReopenGiveBack', lunch: { paid: 'reopened' }, steps: async (p) => openRow(p, 'T7') },
  {
    name: 'ReturnItemSheet',
    lunch: { paid: true },
    steps: async (p, s) => {
      await paidT7(p, s);
      await nth(p, '.dk-pay__f .tk-btn', 1);
      // the Paye line (the hub lists one row per unit: Karahi, Seekh, 6 Naan, 2 Raita, then Paye)
      await p.locator('.tk-sheet .dk-ln', { hasText: 'Paye' }).first().locator('button').nth(1).click();
      await nth(p, '.tk-sheet .dk-reasons button', 0);
      await click(p, '[data-ret-ask]');
      await settle(p, 900);
    },
  },
  { name: 'ReturnGiveBack', lunch: { paid: true }, steps: returnByDesk },
  { name: 'MixedPay', seed: mixedSeed, steps: async (p) => (await openRow(p, 'T7'), await key(p, '/'), await nth(p, '.tk-notes button', 0)) },
  {
    name: 'FixCardCode',
    seed: mixedSeed,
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
    steps: async (p, s) => {
      await petty(p, s);
      await nth(p, '.tk-sheet .dk-reasons button', 0);
      await fill(p, field('Amount'), '400');
      await fill(p, field('Paid to (optional)'), 'Ice factory boy');
    },
  },
  {
    name: 'PettyWaiting',
    steps: async (p, s) => {
      await petty(p, s);
      await nth(p, '.tk-sheet .dk-reasons button', 2);
      await fill(p, field('Amount'), '6500');
      await fill(p, field('Paid to (optional)'), 'Gas agency');
      await click(p, '.tk-sheet__f .tk-btn--primary');
      await settle(p, 900);
    },
  },
  {
    name: 'PettyAdvance',
    steps: async (p, s) => {
      await petty(p, s);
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
    // Sana gave Bilal a Rs 2,000 advance at 2:04 PM (RecordPettyCash advance, approved by Imran)
    seed: async (s) => {
      await s.asSana((sana) => sana.ok('RecordPettyCash', { kind: 'advance', amount_minor: 200_000, category_id: 'staff_advance', advance_staff_id: 'S_BILAL', note: 'Rickshaw fare, back tomorrow' }));
      // every advance waits for a manager on his own phone (DU-19): Imran approves it
      await s.approveAll(/petty/);
    },
    steps: async (p, s) => {
      await petty(p, s);
      await nth(p, '.tk-sheet .dk-seg button', 2);
      await settle(p, 500);
      await p.locator('.tk-sheet .dk-reasons--5 button', { hasText: 'Bilal' }).first().click();
      await settle(p, 600);
      await click(p, '.tk-sheet .dk-kv .tk-btn');
      await fill(p, '.tk-sheet .dk-grid2 input', '300');
      await fill(p, field('Note (optional)'), 'Rickshaw + lunch, 300 returned');
      await click(p, '.tk-sheet__f .tk-btn--primary');
      await settle(p, 900);
    },
  },
  { name: 'DrawerOpen', steps: async (p) => (await nth(p, '.dk-dock .tk-btn', 0), await nth(p, '.tk-dlg .dk-reasons button', 0)) },
  {
    name: 'CashDropSheet',
    desk: { dropLimitMinor: 100 },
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
  { name: 'ReturnGiveBackUrdu', lunch: { paid: true }, steps: returnByDesk },
];

for (const lang of ['en', 'ur'] as const satisfies readonly Lang[]) {
  test(`05-DESK U2 build shots (${lang})`, async ({ browser, request }) => {
    test.setTimeout(1_800_000);
    await runFrames(browser, request, lang, (lang === 'en' ? FRAMES_EN : FRAMES_UR).map((frame) => ({ frame, dev: KIOSK })), `results-u2-${lang}.json`);
  });
}
