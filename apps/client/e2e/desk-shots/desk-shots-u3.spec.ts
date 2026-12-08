import { test, type Page } from '@playwright/test';
import type { Lang } from '../02b-support';
import { settle } from './desk-scene';
import { hubOffline, key, KIOSK, runFrames, type Device, type Frame, type Step } from './desk-run';

// 05-DESK build shots, lane U3 (05 v1.0.43 DU-20 – DU-24; owner proof, never the gate), PHASE 2: My shift and Manager
// tools drawn by the running client on a demo hub per frame (desk-run.ts) — My shift: Sana at Counter 1 with her drawer
// shift; Manager tools: the manager Imran at Counter 1 (the frames' person) —
// the frames' lunch seeded through the hub's commands (desk-scene.ts), card / QR payments of her shift waiting to be
// verified (MoneyTrail, ToVerify); Close the day on a hub whose bills are all paid and shifts counted (DayCloseReady /
// DayCloseDone close the real day). Saved to docs/design/handoff/05-desk/build-shots/<Frame>.png with the pixel
// difference against design/screens/<Frame>.png (results-u3-<lang>.json). Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.desk-shots.config.ts desk-shots-u3 --trace off

const k = async (page: Page, ch: string) => {
  await page.keyboard.press(ch);
  await settle(page, 40);
};
/** the frame's count (gen/frames_flows.py NOTES): each row picked, its count typed; then `sel` picked */
const count =
  (sel: number): Step =>
  async (page) => {
    const rows = page.locator('.dk-cnt');
    const counts = ['4', '23', '11', '47', '18', '12', '9', '70'];
    for (const [i, n] of counts.entries()) {
      if (i >= (await rows.count())) break;
      await rows.nth(i).click();
      for (const ch of n) await k(page, ch);
    }
    await rows.nth(sel).click();
  };
/**
 * ⚠️ 05 v1.0.71 QA13-6 (ENV row; DESK: a build shot at 1280×720): the count at a laptop's size — every denomination row is
 * its own top element at its centre (no panel over Rs 1,000 / Rs 100 / Rs 20, as at QA's 980×543), then the frame's count
 */
const countUncovered: Step = async (page, s) => {
  // each row and each of its − / + buttons is the top element at its centre
  const covered = await page.locator('.dk-cnt').evaluateAll((rows) =>
    rows
      .filter((r) =>
        [r, ...r.querySelectorAll('button')].some((el) => {
          const b = el.getBoundingClientRect();
          const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          return top === null || !el.contains(top);
        }),
      )
      .map((r) => r.textContent ?? ''),
  );
  if (covered.length > 0) throw new Error(`QA13-6: denomination rows covered at 1280×720: ${covered.join(' | ')}`);
  await count(3)(page, s);
};
const closeShift: Step = async (page, s) => {
  await count(3)(page, s);
  await key(page, 'Enter');
  await page.locator('.tk-dlg__acts .tk-btn--primary').click();
  await settle(page, 900);
  await page.locator('.dk-reasons button').first().click();
  await page.locator('.dk-fld input').fill('Gave 1000 instead of 500 at T6, I think');
};
const typeClose: Step = async (page) => {
  await page.locator('#dk-close-word').fill('CLOSE');
};

/** Sana took card and QR payments in her shift (T9 by card, T11 by Easypaisa), paid Rs 400 of petty cash out and gave
 *  Bilal a Rs 1,000 advance (approved by Imran): This shift / To verify / the money trail have rows; Imran's own shift
 *  (no drawer) is open, as a manager at the counter */
const takings = async (s: Parameters<NonNullable<Frame['seed']>>[0]) => {
  await s.asSana(async (sana) => {
    await s.pay('T9', 'card', 'all', { who: sana, reference: '48K291' });
    await s.pay('T11', 'easypaisa', 'all', { who: sana, reference: 'TID 7041 3392 18' });
    await s.pay('50', 'cash', 'all', { who: sana });
    await sana.ok('RecordPettyCash', { kind: 'out', amount_minor: 40_000, category_id: 'supplies', paid_to: 'Ice factory boy' });
    await sana.ok('RecordPettyCash', { kind: 'advance', amount_minor: 100_000, category_id: 'staff_advance', advance_staff_id: 'S_BILAL' });
  });
  await s.approveAll(/petty/);
  await s.openShift('S_IMRAN', s.device('Imran tablet'), 0, false);
};

/** the day ready to close: every bill paid by Sana (no open bill), every shift counted, the card method's total typed */
const dayReady = async (s: Parameters<NonNullable<Frame['seed']>>[0]) => {
  await s.asSana(async (sana) => {
    await s.pay('T7', 'cash', 'all', { who: sana });
  });
  await s.closeShifts();
  // ⚠️ 05 v1.0.50 S1 (DB-28): the day-close guard wants every card METHOD's total typed: no card payments today, Rs 0
  await s.owner.ok('RecordCardSettlement', { mode_id: 'card', typed_total_minor: 0 });
};

const FRAMES_EN: Frame[] = [
  { name: 'ShiftClose', route: '/shift', seed: takings, steps: count(3) },
  { name: 'ShiftCloseConfirm', route: '/shift', seed: takings, steps: async (p, s) => (await count(3)(p, s), await key(p, 'Enter')) },
  { name: 'ShiftCloseResult', route: '/shift', seed: takings, steps: closeShift },
  {
    name: 'ShiftHandover',
    route: '/shift',
    seed: takings,
    steps: async (p, s) => {
      await p.locator('.dk-h .tk-btn--lg').last().click();
      await settle(p, 400);
      await p.locator('.dk-fld .dk-reasons button').first().click();
      await count(1)(p, s);
    },
  },
  { name: 'ManagerHome', person: 'Imran', route: '/manager', seed: takings },
  { name: 'ManagerOffline', person: 'Imran', route: '/manager', seed: takings, link: true, steps: hubOffline },
  { name: 'TodaySoFar', person: 'Imran', route: '/reports', seed: takings },
  {
    name: 'ClosedDays',
    person: 'Imran',
    route: '/days',
    // a closed day on the list: the lunch paid and counted, Imran closes the day (CloseBusinessDay, its Z report) and
    // the next day opens (OpenBusinessDay)
    lunch: { rows: false },
    seed: async (s) => {
      await dayReady(s);
      await s.closeDay();
    },
  },
  // ⚠️ 05 v1.0.45 DU-40: Imran reads the audit log; the lunch's waiting discount and void are approved, so the trail has the frame's rows
  { name: 'MoneyTrail', person: 'Imran', listedKioskOf: 'S_IMRAN', route: '/trail', seed: async (s) => (await takings(s), await s.approveAll(/discount|void/)) },
  { name: 'ToVerify', person: 'Imran', route: '/to-verify', seed: takings },
  { name: 'DayCloseChecklist', person: 'Imran', route: '/day-close', seed: takings },
  { name: 'DayCloseReady', person: 'Imran', route: '/day-close', lunch: { rows: false }, seed: dayReady, steps: typeClose },
  {
    name: 'DayCloseDone',
    person: 'Imran',
    route: '/day-close',
    lunch: { rows: false },
    seed: dayReady,
    steps: async (p, s) => (await typeClose(p, s), await p.locator('.dk-zone .tk-btn--danger').click(), await settle(p, 1_500)),
  },
];

const FRAMES_UR: Frame[] = [
  { name: 'ShiftCloseUrdu', route: '/shift', seed: takings, steps: count(3) },
  { name: 'ManagerHomeUrdu', person: 'Imran', route: '/manager', seed: takings },
  { name: 'DayCloseUrdu', person: 'Imran', route: '/day-close', seed: takings },
];

// ⚠️ 05 v1.0.71 QA13-6: the shift-close count at 1280×720 (its own size; the diff is against the 1920 frame, for the record)
const LAPTOP: Device = { ...KIOSK, viewport: { width: 1280, height: 720 }, bar: false };

for (const lang of ['en', 'ur'] as const satisfies readonly Lang[]) {
  test(`05-DESK U3 build shots (${lang})`, async ({ browser, request }) => {
    test.setTimeout(1_800_000);
    await runFrames(
      browser,
      request,
      lang,
      [
        ...(lang === 'en' ? FRAMES_EN : FRAMES_UR).map((frame) => ({ frame, dev: KIOSK })),
        ...(lang === 'en' ? [{ frame: { name: 'ShiftClose1280', ref: 'ShiftClose', route: '/shift', lunch: { rows: false }, steps: countUncovered } satisfies Frame, dev: LAPTOP }] : []),
      ],
      `results-u3-${lang}.json`,
    );
  });
}
