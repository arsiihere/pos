import { expect, test, type TestInfo } from '@playwright/test';
import { escapeRe, menuTile, rushOff, sentToken, shiftOpen, signInOn, signOut, takeawayTab } from './02b-support';
import { t1Hub } from './hub-driver';
import { apiSession, closeAll, deviceFor, LANGS, queueEntry, screen, t1Run, t1RunsHere, tr, type Lang } from './t1-support';

// ⚠️ 05 v1.0.40 DG-16 / 02b v1.0.35 DO-T4 (owner 2026-11-29 DESK-QA, Chrome QA of the cash desk on build ba2bced9):
//   B2 / D-3 — the Owner's shift is open on this counter; Usman, with no shift, takes cash on a token → refused "Open your
//              shift to take money", nothing booked (was: accepted into the Owner's shift).
//   B1 / D-1 — no advance to yourself; every advance waits for a manager; the recipient's day total is capped (Rs 5,000)
//              counting every entry (the answer on the requester's own device, 01d DN-1, is hub tests #64b / #64c).
// Runs at the kiosk and landscape tablet viewports (the counter), per language. ⚠️ 05 v1.0.51 QE-2: the recipient differs
// per project AND language — every project of a local run shares one hub and one business day, so a recipient shared by
// two projects had its per-day cap used up by the first (PETTY_ADVANCE_CAP used 4,900 at the second's first advance).
// No one else gives these people an advance.

const RECIPIENT: Record<string, Record<Lang, string>> = {
  kiosk: { en: 'S_BILAL', ur: 'S_COOK' },
  'tablet-landscape': { en: 'S_PASS', ur: 'S_USMAN' },
};
const recipientOf = (info: TestInfo, lang: Lang): string => {
  const r = RECIPIENT[info.project.name]?.[lang];
  if (r === undefined) throw new Error(`no advance recipient for project ${info.project.name}`);
  return r;
};

async function noShift(staff_id: string): Promise<void> {
  await t1Hub({ kind: 'closeShifts', staff_id });
}

for (const lang of LANGS) {
  test(`[05 DG-6, B2] a person with no shift is refused cash at a counter whose drawer is another person's — nothing booked (${lang})`, async ({ browser, request }, info: TestInfo) => {
    t1RunsHere(info);
    const run = t1Run('bag', info, lang);
    const cash = await screen(browser, info.project.use.viewport!);
    const api = await apiSession(request, 'S_OWNER');
    try {
      const page = cash.page;
      await rushOff(page);
      await signInOn(page, deviceFor(info), lang, 'Owner');
      await shiftOpen(page, lang);
      await takeawayTab(page);
      await menuTile(page, run.items.main.name).click();
      const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/commands/submit-order'));
      await page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_later'))}`) }).click();
      const order_id = ((await sent).postDataJSON() as { payload: { order_id: string } }).payload.order_id;
      const token = await sentToken(page);

      // Usman takes over the counter with no shift of his own
      await noShift('S_USMAN');
      await signOut(page, info, lang);
      await signInOn(page, deviceFor(info), lang, 'Usman');
      await takeawayTab(page);
      await (await queueEntry(page, token)).click();
      await page.locator('section.tk-drawer').getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'v.pay'))}`) }).click();
      const panel = page.locator('.cart .tk-paypanel');
      await panel.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'p.exact'))}`) }).click();
      await panel.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'p.done'))}`) }).click();
      await expect(page.getByText(tr(lang, 'errors.SHIFT_NOT_OPEN.no_shift')).first()).toBeVisible();

      const bill = await api.query<{ splits: Array<{ payments: unknown[] }> }>(`bill?order_id=${encodeURIComponent(order_id)}`);
      expect(bill.splits.flatMap((s) => s.payments)).toEqual([]);
    } finally {
      await api.close();
      await closeAll(info, lang, cash);
    }
  });

  test(`[05 DG-1–DG-4, B1] advances: never to yourself, always a manager, capped per person per day counting the open request (${lang})`, async ({ request }, info: TestInfo) => {
    t1RunsHere(info);
    // the default Cashier role holds no record-petty-cash (01b §6.15); the Manager records the advance here
    await noShift('S_MGR');
    const recorder = await apiSession(request, 'S_MGR', '0123');
    try {
      const opened = await recorder.command('OpenShift', { float_minor: 1_000_000, as_drawer: false });
      expect(opened.status, JSON.stringify(opened.body.error)).toBe(200);
      const advance = (to: string, amount_minor: number) =>
        recorder.command('RecordPettyCash', { kind: 'advance', amount_minor, category_id: 'staff_advance', advance_staff_id: to });

      // B1: Advance Rs 4,900 → the Manager (to the person recording)
      const self = await advance('S_MGR', 490_000);
      expect(self.status).toBe(422);
      expect(self.body.error?.code).toBe('PETTY_ADVANCE_SELF');

      // every advance waits for a manager (Rs 4,900 is under the petty-cash limit)
      const to = recipientOf(info, lang);
      const first = await advance(to, 490_000);
      expect(first.status, JSON.stringify(first.body.error)).toBe(200);
      expect(first.body.data?.result['pending']).toMatchObject({ alert_id: expect.any(String) });
      // Record ×2: the open request counts toward the day's cap
      const second = await advance(to, 490_000);
      expect(second.status).toBe(422);
      expect(second.body.error).toMatchObject({ code: 'PETTY_ADVANCE_CAP', details: { cap_minor: 500_000, left_minor: 10_000 } });

    } finally {
      await recorder.close();
      await noShift('S_MGR');
    }
  });
}
