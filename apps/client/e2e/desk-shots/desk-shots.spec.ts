import { test } from '@playwright/test';
import type { Lang } from '../02b-support';
import { settle } from './desk-scene';
import { cash, fail500, hubOffline, key, keys, KIOSK, onPayment, openRow, runFrames, T7, token, typed, type Frame } from './desk-run';

// 05-DESK build shots, U1 desk core (05 v1.0.43 DU-1 – DU-14, DU-27; owner proof, never the gate), PHASE 2: every
// frame drawn by the running client on the REAL api (data/live.ts) of a demo hub of its own whose bills are seeded
// through the hub's commands (desk-scene.ts `lunch`: the frames' lunch at 2:04 PM), Sana at Counter 1. Saved to
// docs/design/handoff/05-desk/build-shots/<Frame>.png at 1920 × 1080 with the pixel difference against
// design/screens/<Frame>.png (results-<lang>.json → REPORT.md). Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.desk-shots.config.ts desk-shots.spec --trace off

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
  { name: 'DeskRush', lunch: { rush: true }, steps: async (p, s) => (await openRow(p, 'T4 + T5'), await cash('Rs 2,500')(p, s)) },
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
  { name: 'DeskRushUrdu', lunch: { rush: true }, steps: async (p, s) => (await openRow(p, 'T4 + T5'), await cash('Rs 2,500')(p, s)) },
  { name: 'DeskCardUrdu', steps: T7(async (p) => (await key(p, '*'), await keys(p, '48K291'))) },
  { name: 'DeskPayQRUrdu', desk: { qr: true }, steps: T7(async (p) => (await key(p, '-'), await keys(p, 'TID 7041 3392 18'))) },
];

for (const lang of ['en', 'ur'] as const satisfies readonly Lang[]) {
  test(`05-DESK U1 build shots (${lang})`, async ({ browser, request }) => {
    test.setTimeout(1_800_000);
    const frames = (lang === 'en' ? FRAMES_EN : FRAMES_UR).map((frame) => ({ frame: frame.name === 'Main' ? { ...frame, ref: 'DeskPayCash' } : frame, dev: KIOSK }));
    await runFrames(browser, request, lang, frames, `results-${lang}.json`);
  });
}
